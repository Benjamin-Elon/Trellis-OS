/** Authenticated community client. Public discovery is separate from signed coordinator decisions. */ // NEW
import { communityStorage } from './field-community-store.js'; // NEW
const identity = globalThis.TrellisIdentityProtocol, wire = globalThis.TrellisMobileCommunity, contract = globalThis.TrellisSyncContract;
const cancelled = () => Error('The signed-in identity changed.');
const conversationKey = /^[a-f0-9]{64}$/; // NEW

/** Same monotonic read position and logical-clock/device tie break as the desktop member hub. */ // NEW
export function mergePreferences(local, payload) {
    if (!Number.isSafeInteger(payload.clock) || payload.clock < 0 || payload.clock >= Number.MAX_SAFE_INTEGER) return;
    local.preferenceClock = Math.max(local.preferenceClock || 0, payload.clock);
    local.muteVersions ||= {};
    for (const [id, n] of Object.entries(payload.read || {})) {
        if (conversationKey.test(id) && Number.isSafeInteger(n) && n >= 0) local.read[id] = Math.max(local.read[id] || 0, n);
    }
    for (const [id, row] of Object.entries(payload.muteVersions || {})) {
        if (!conversationKey.test(id) || !Number.isSafeInteger(row?.clock) || row.clock < 0 || row.clock > payload.clock ||
            typeof row.deviceId !== 'string' || typeof row.value !== 'boolean') continue;
        const prior = local.muteVersions[id];
        if (!prior || row.clock > prior.clock || row.clock === prior.clock && row.deviceId > prior.deviceId) {
            local.muteVersions[id] = row; local.muted[id] = row.value;
        }
    }
}

/** Desktop transport records use Ed25519, while identity authority continues to use P-256. */ // NEW
export async function verifyCommunityRecord(record, pem) {
    try {
        const bytes = identity.un64(pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''));
        const key = await crypto.subtle.importKey('spki', bytes, 'Ed25519', false, ['verify']);
        return await crypto.subtle.verify('Ed25519', key, identity.un64(record.signature), new TextEncoder().encode(identity.canonical(record.payload)));
    } catch (_) { return false; }
}

/** Match the desktop calculation. A user's own sends never advance their incoming position. */ // NEW
export function incomingPosition(row, id) {
    return Math.max(row.incoming?.[id] || 0, ...Object.entries(row.activity || {}).filter(([author]) => author !== id).map(([, version]) => version));
}
/** Count each active, unmuted conversation once, using the same read boundary as desktop. */ // NEW
export function attentionCount(local, identityId) {
    const unread = new Set();
    for (const source of Object.values(local.inquiries || {})) for (const row of source.rows || []) { // NEW
        if (row.status === 'pending' && row.publisher === identityId) unread.add('inquiry:' + row.id);
        if (row.head && !local.muted?.[row.head.id] && incomingPosition(row.head, identityId) > (local.read?.[row.head.id] || 0)) unread.add(row.head.id);
    }
    for (const community of Object.values(local.communities)) {
        if (community.status !== 'joined' || !community.context?.member) continue;
        for (const row of community.inbox?.rows || []) if (!local.muted?.[row.id] && incomingPosition(row, identityId) > (local.read?.[row.id] || 0)) unread.add(row.id);
    }
    return unread.size;
}
export function createCommunityClient({ db, nativeCall, session, changed = () => {}, notifications, attention }) { // CHANGE
    let owner = null, data = null, loading = null, pending = Promise.resolve(), polling = null; // CHANGE
    const current = value => { if (!value?.account || !value.credentials || session().account !== value.account || session().credentials !== value.credentials) throw cancelled(); return value; };
    const capture = () => current({ ...session() }); // CHANGE: retain the originating account and credentials even if a caller reuses its session object.
    let storage; // CHANGE
    async function state(value = capture()) {
        current(value);
        if (owner?.credentials !== value.credentials || owner?.account !== value.account) { // CHANGE
            owner = { account: value.account, credentials: value.credentials }; data = null; // CHANGE
            storage = communityStorage(db, nativeCall, value); // CHANGE
            loading = storage.load().then(next => { current(value); data = next; attention?.(attentionCount(next, value.account.identityId)); }); // CHANGE
        }
        await loading; current(value); return data;
    }
    /** Serialize protected snapshots so a late encryption operation cannot overwrite a newer draft. */ // NEW
    function save(value, mutate, assets) { // CHANGE
        const job = pending.then(async () => { // CHANGE: do not expose a draft or queue mutation until committed.
            const previous = await state(value), next = structuredClone(previous);
            current(value);
            const result = mutate(next);
            await storage.commit(previous, next, () => current(value), assets); // CHANGE
            current(value); data = next;
            attention?.(attentionCount(next, value.account.identityId)); // NEW
            return result;
        });
        pending = job.catch(() => {}); return job;
    }
    let resumeAt = 0; // NEW: scope-specific storage limits have no retryAfter and do not block other communities.
    async function http(path, method = 'GET', body, capability) {
        if (performance.now() < resumeAt) throw Object.assign(Error('Waiting for community service capacity.'), { status: 429 });
        const result = await nativeCall('communityRequest', { path, method, ...(body ? { text: JSON.stringify(body) } : {}), ...(capability ? { capability } : {}) });
        let value; try { value = JSON.parse(result.text); } catch (_) { throw Error('The community service returned an invalid response.'); }
        if (result.status === 429 && Number.isInteger(value.retryAfter)) resumeAt = performance.now() + 1000 * Math.min(60, Math.max(1, value.retryAfter)); // NEW
        if (result.status < 200 || result.status >= 300) throw Object.assign(Error(value.error || value.message || 'Community service unavailable. Try again later.'), { status: result.status }); // CHANGE
        return value;
    }
    /** Older paired phones add an approved signing device without replacing their field-work device. */ // NEW
    async function ready(value = capture()) {
        const { account, credentials } = current(value);
        if (!credentials.vaultKey || !credentials.fieldPrivateKey) throw Error('Connect this phone again with a current Trellis desktop to enable community participation.');
        let reduced = await identity.reduceEvents(account.events, account.identityId), own = reduced.devices.find(device => device.id === account.deviceId);
        if (!own?.syncthingId || !own.fieldExchangeKey) throw Error('Connect this phone again with a current Trellis desktop to enable community participation.');
        const keyRequest = { identityId: account.identityId, wrapKey: identity.b64(credentials.vaultKey) };
        let publicKey;
        try { publicKey = (await nativeCall('communityCrypto', { ...keyRequest, operation: 'public' })).publicKey; }
        catch (error) {
            if (!/unavailable/.test(error.message)) throw error;
            publicKey = (await nativeCall('communityCrypto', { ...keyRequest, operation: 'create', deviceId: own.syncthingId })).publicKey;
        }
        current(value);
        let approved = reduced.devices.find(device => device.sharingPublicKey === publicKey && device.syncthingId === own.syncthingId);
        if (!approved && reduced.records.some(record => record.payload.device?.sharingPublicKey === publicKey)) throw Error('This phone’s community signing device was removed. Connect it again from an approved device.'); // NEW: automatic capability setup cannot revive a revoked device.
        if (!approved) {
            const event = account.communityEnrollment || await identity.sign({ schema: 1, id: crypto.randomUUID(), identityId: account.identityId, kind: 'add-device', author: account.deviceId, parents: reduced.heads, device: { ...own, id: crypto.randomUUID(), sharingPublicKey: publicKey, name: 'Android community participant' }, time: Date.now() }, credentials.privateKey);
            account.communityEnrollment = event; await db.put('account:' + account.identityId, account); current(value);
            reduced = await identity.reduceEvents([...account.events, event], account.identityId); approved = reduced.devices.find(device => device.sharingPublicKey === publicKey);
            const authority = await identity.sign(identity.authorityPayload(event, await identity.fingerprint(event)), credentials.privateKey);
            account.events = reduced.records; account.authorityRecords = [...(account.authorityRecords || []).filter(record => record.payload.id !== authority.payload.id), authority]; // CHANGE
            await db.put('account:' + account.identityId, account); current(value);
        }
        if (account.communityEnrollment) { // NEW: repair either immutable publication after an interrupted capability upgrade.
            const event = account.communityEnrollment, authority = account.authorityRecords.find(record => record.payload.id === event.payload.id);
            await nativeCall('writeRecord', { identityId: account.identityId, relative: 'events/' + event.payload.id + '.json', text: JSON.stringify(event) });
            await nativeCall('writeRecord', { identityId: account.identityId, relative: 'authority-events/' + event.payload.id + '.json', text: JSON.stringify(authority) });
            current(value); delete account.communityEnrollment; await db.put('account:' + account.identityId, account);
        } // NEW
        if (!approved) throw Error('This community device was removed.');
        const sign = async payload => { current(value); const body = { ...payload, contractRevision: contract.contractRevision, authorDeviceId: own.syncthingId }; const result = await nativeCall('communityCrypto', { ...keyRequest, operation: 'sign', payload: body, canonical: identity.canonical(body) }); current(value); return { payload: body, signature: result.signature }; };
        const endpoint = await wire.endpoint({ deviceId: own.syncthingId, publicKey, exchangeKey: own.fieldExchangeKey, schema: contract.community }, sign);
        return { sign, endpoint, deviceId: own.syncthingId, value };
    }
    async function proof(value) {
        const records = value.account.authorityRecords;
        if (!records?.length) throw Error('This identity is missing its public device authority. Reconnect it using a current desktop.');
        const reduced = await identity.reduceEvents(records, value.account.identityId);
        return { version: 2, identityId: reduced.identityId, genesisHash: await wire.hash(identity.canonical(reduced.genesis.payload)), records: reduced.records, attestations: value.account.authorityBindings || [] };
    }
    async function discovery(type, query = '', after = '', filters = {}) { // CHANGE
        const value = capture(), city = value.account.homeCity?.payload?.city;
        const params = new URLSearchParams({ type, query, after, city: filters.city || '', communityId: filters.communityId || '' });
        if (Number.isFinite(city?.latitude) && Number.isFinite(city?.longitude)) { params.set('latitude', city.latitude); params.set('longitude', city.longitude); }
        const result = await http('/v1/catalog?' + params); current(value); return result;
    }
    async function detail(id) {
        const value = capture(), result = await http('/v1/catalog/' + wire.id(id)); current(value);
        if (result.entry.id !== id || !await verifyCommunityRecord(result.route, result.route?.payload?.publicKey)) throw Error('Invalid public community route.');
        return result;
    }
    /** The configured HTTPS broker verifies the directory succession proof. Check the signed scope before releasing ciphertext. */ // NEW
    async function deliveryRoute(listing) {
        const scopeId = 'delivery-' + await wire.hash([wire.id(listing.entry.communityId), wire.id(listing.anchor)]);
        const { route, ownership } = await http('/v1/catalog/' + scopeId + '/route');
        const claim = ownership?.payload, key = route?.payload?.publicKey;
        if (claim?.kind !== 'mobile-delivery-owner' || claim.version !== 1 || claim.publicationId !== scopeId ||
            route?.payload?.kind !== 'community-endpoint' || claim.authorDeviceId !== route.payload.deviceId ||
            claim.routeHash !== await wire.hash(route) || !await verifyCommunityRecord(route, key) || !await verifyCommunityRecord(ownership, key))
            throw Error('Unable to verify community delivery.');
        return { ...listing, route, scopeId };
    }
    /** Resolve an invitation or paired directory without making a public catalog query. */ // NEW
    function pinnedListing(entry) { // CHANGE
        const id = wire.id(entry.id);
        return { entry: { id, communityId: id, type: 'community', title: entry.name || 'Community' }, anchor: wire.id(entry.genesisHash) };
    }
    function privateCommunity(entry) { return deliveryRoute(pinnedListing(entry)); } // CHANGE
    /** Pairing is a discovery hint only. Resolve the route and obtain current membership before opening any views. */ // NEW
    async function importPins(pins) {
        const value = capture();
        await save(value, data => {
            for (const pin of pins) {
                const listing = pinnedListing(pin), id = listing.entry.communityId;
                if (Object.hasOwn(data.communities, id)) {
                    if (data.communities[id].listing.anchor !== listing.anchor) throw Error('Community identity changed.');
                    continue;
                }
                data.communities[id] = { listing, status: 'checking' };
            }
        });
    }
    /** QR and pasted links use the desktop's encrypted invitation exchange. Review never submits a join. */ // NEW
    async function invitation(text) {
        const value = capture();
        if (text === undefined) {
            const scan = await nativeCall('scanConnection');
            current(value);
            if (scan.canceled) return null;
            text = scan.text;
        }
        const config = await nativeCall('connectionService');
        current(value);
        const link = globalThis.TrellisExchangeProtocol.parseLink(text.trim(), config.origin);
        if (!['community-invitation', 'community-public'].includes(link.kind) || link.direction !== 'approve' || !link.bootstrapKey)
            throw Error('Use a community invitation from Trellis.');
        const result = await nativeCall('exchangeRequest', { method: 'GET', exchangeId: link.id, capability: link.capability, after: 0 });
        current(value);
        if (result.status !== 200) throw Error('The invitation is unavailable. Check the link or ask for a new one.');
        const message = JSON.parse(result.text).messages.find(item => item.id === 'invitation');
        if (!message || identity.canonical(message.envelope.exchangeKey) !== identity.canonical(link.exchangeKey)) throw Error('Unable to verify this invitation.');
        const key = identity.un64(link.bootstrapKey);
        let invite;
        try { invite = await identity.open(message.envelope, key, link.id + ':invitation'); }
        finally { key.fill(0); }
        current(value);
        if (invite.version !== 1 || invite.kind !== link.kind || !Number.isSafeInteger(invite.expiresAt) || invite.expiresAt <= Date.now() ||
            typeof invite.label !== 'string' || invite.label.length > 120 || !/^[a-f0-9]{64}$/.test(invite.entry?.genesisHash) ||
            invite.kind === 'community-invitation' && (!invite.invitationId || !/^[A-Za-z0-9_-]{43}$/.test(invite.invitationSecret)))
            throw Error('This invitation is invalid or expired.');
        const listing = await privateCommunity({ ...invite.entry, name: invite.label });
        const existing = (await state(value)).communities[listing.entry.communityId];
        if (existing && existing.listing.anchor !== listing.anchor) throw Error('Community identity changed.');
        return { listing, invitation: invite, status: null };
    }
    /** Only the carrier is replaced. Signed message and admission intents retain their exact original bytes. */ // NEW
    async function prepareDelivery(job, value) {
        if (!job.body) return; // Previously queued v1 ciphertext stays deliverable through its original scope.
        const listing = await deliveryRoute(job.listing);
        current(value);
        if (job.record && job.record.payload.routeHash === await wire.hash(listing.route)) return;
        const auth = await ready(value);
        const envelope = await wire.seal(job.body, [listing.route], 'mobile-request-' + job.id, auth.endpoint, auth.sign, contract.community);
        const record = await auth.sign({ version: 2, kind: 'mobile-community-request', id: job.id, scopeId: listing.scopeId,
            deviceId: auth.deviceId, replyEndpoint: auth.endpoint, envelope, operationHash: await wire.hash(job.body), routeHash: await wire.hash(listing.route) });
        const update = { listing, record, reply: null, status: 'queued' };
        await save(value, data => {
            Object.assign(data.requests[job.id], update);
            const community = data.communities[listing.entry.communityId];
            if (!job.inquiry && community && community.listing.anchor === listing.anchor) community.listing = listing; // CHANGE
        });
        Object.assign(job, update);
    }
    const mailbox = job => '/v1/catalog/' + (job.record?.payload?.scopeId || job.listing.entry.id) + '/requests';
    const objectKey = (value, hash) => 'message-photo:' + value.account.identityId + ':' + hash; // NEW
    /** Stage only independently encrypted objects. The draft holds their keys inside the identity vault. */ // NEW
    async function addPhotos(conversationId, photos) {
        const value = capture(), { manifests, assets } = await wire.photoAssets(photos, conversationId);
        await save(value, () => {}, assets.map(asset => ({ ...asset, staging: true }))); // CHANGE
        current(value); return manifests;
    }
    async function photo(reference, thumbnail, community, item) {
        const value = capture(), local = await state(value);
        const object = await db.get(objectKey(value, reference.hash)); current(value);
        if (object) {
            const url = await wire.openPhoto(reference, object, thumbnail);
            current(value); return url;
        }
        if (!item || item.deleted || !item.attachments?.includes(reference.hash)) throw Error('Photo unavailable.');
        const pending = Object.values(local.requests).some(job => job.operation === 'photo-download' && job.body?.input.hash === reference.hash);
        if (!pending) await request(community.listing, 'photo-download', { hash: reference.hash, messageId: item.id, conversationId: item.conversationId });
        return null;
    }
    /** A fresh authorization request can replace an expired grant without replacing the signed message. */ // NEW
    function stageUpload(data, job, sent = []) { // CHANGE
        const id = crypto.randomUUID(), operation = 'photo-upload', hashes = job.body.input.intent.payload.attachments;
        job.upload = id;
        data.requests[id] = { id, operation, listing: job.listing, membershipId: job.membershipId, parent: job.id, sent, inquiry: !!job.inquiry, // CHANGE
            status: 'queued', delivery: 'queued', at: Date.now(),
            body: { ...job.body, requestId: id, operation, input: { hashes, ...(job.listing.inquiryId ? { inquiryId: job.listing.inquiryId } : {}) } } }; // CHANGE
    }
    async function transferPhotos(job, result, value) {
        const input = job.body.input, base = '/v1/catalog/' + job.record.payload.scopeId + '/blobs/';
        if (job.operation === 'photo-download') {
            const object = await http(base + input.hash, 'GET', null, result.token);
            if (await wire.hash(object) !== input.hash) throw Error('Photo content differs from the signed message.');
            await save(value, () => {}, [{ hash: input.hash, value: object }]); // CHANGE
        } else {
            for (const [index, hash] of input.hashes.entries()) {
                if (job.sent?.includes(hash)) continue;
                const object = await db.get(objectKey(value, hash)); current(value);
                if (!object || await wire.hash(object) !== hash) throw Error('The saved photo is unavailable.');
                const receipt = await http(base + hash, 'POST', object, result.transfers[index].token);
                if (receipt.hash !== hash) throw Error('The photo receipt does not match.');
                await save(value, data => { (data.requests[job.id].sent ||= []).push(hash); });
            }
        }
    }
    /** Retain the original intent in the identity-encrypted queue before any network access. */ // CHANGE
    async function request(listing, operation, input = {}, actionId) {
        const auth = await ready(), value = auth.value, id = actionId || crypto.randomUUID(), local = await state(value);
        if (local.requests[id]) return id;
        if (operation === 'inbox') input = { ...input, previews: 1 }; // NEW
        const inquiry = operation.startsWith('inquiry') || !!listing.inquiryId; // NEW
        if (listing.inquiryId) input = { ...input, inquiryId: listing.inquiryId };
        const body = { version: 1, requestId: id, communityId: listing.entry.communityId, anchor: listing.anchor, operation, input, identityProof: await proof(value) }; // CHANGE
        await save(value, data => { // CHANGE: bind every response to the membership that requested it.
            if (Object.values(data.requests).filter(job => !job.acknowledged).length >= 128) throw Error('Let queued requests finish before adding more.');
            if (['context', 'refresh-device'].includes(operation) && data.communities[listing.entry.communityId]?.status === 'checking') { // CHANGE
                data.communities[listing.entry.communityId].checkedAt = Date.now();
            }
            if (operation === 'join' && actionId) { // NEW: publish the membership and the durable operation in one encrypted transaction.
                const previous = data.communities[listing.entry.communityId];
                if (previous && previous.listing.anchor !== listing.anchor) throw Error('Community identity changed.');
                if (previous && ['queued', 'waiting', 'pending', 'admitted', 'joined'].includes(previous.status)) throw Error('This community already has a membership or request.');
                data.communities[listing.entry.communityId] = { listing, status: 'queued', membershipRequest: input.request };
            }
            const community = inquiry ? null : data.communities[listing.entry.communityId]; // CHANGE
            if (['removed', 'left'].includes(community?.status)) { // NEW: recheck a private pin without granting any local access.
                if (operation !== 'context' || community.listing.anchor !== listing.anchor) throw Error('Membership no longer available.');
                community.status = 'checking'; community.deviceChecked = true; community.checkedAt = Date.now();
                community.accessId = id;
            }
            if (operation === 'leave' && (community?.status !== 'joined' || community.leaving || community.context?.membershipEpoch !== input.request.payload.membershipEpoch))
                throw Error('Refresh membership before leaving.');
            if (operation === 'leave') community.leaving = id;
            data.requests[id] = { id, operation, listing, body, status: 'queued', delivery: 'queued', at: Date.now(), membershipId: community?.accessId || community?.membershipRequest?.payload?.id || null }; // CHANGE
            if (inquiry) data.requests[id].inquiry = true; // NEW
            if (operation === 'message') { // CHANGE: keep operation metadata for pending edits and deletion cleanup.
                const { conversationId, action, messageId } = input.intent.payload;
                Object.assign(data.requests[id], { conversationId, action, messageId });
                if (input.intent.payload.version === 4) { // CHANGE
                    data.requests[id].photoHashes = input.intent.payload.attachments;
                    stageUpload(data, data.requests[id]);
                }
            }
        });
        void poll().catch(() => {}); return id;
    }
    /** Sign decisions independently of membership. The encrypted introduction never enters discovery. */ // NEW
    async function inquire(listing, action, row, text) {
        const auth = await ready(), id = crypto.randomUUID(), { communityId } = listing.entry;
        const requester = action === 'introduce' ? auth.value.account.identityId : row.requester;
        const publisher = action === 'introduce' ? listing.entry.publisherIdentityId : row.publisher;
        const offerId = action === 'introduce' ? listing.entry.offerId : row.offerId;
        const intent = { version: 1, kind: 'offer-inquiry', anchor: listing.anchor, communityId, offerId, requester, publisher,
            id, action, endpoint: auth.endpoint };
        if (action === 'introduce') {
            const target = row.endpoint;
            text = text?.trim();
            if (!text || text.length > 1000) throw Error('Introduce yourself in 1 to 1,000 characters.');
            if (row.revision !== (listing.entry.offerRevision ?? listing.entry.revision) || !await verifyCommunityRecord(target, target?.payload?.publicKey))
                throw Error('The public offer changed. Refresh the offer.');
            const thread = await wire.hash(['offer-inquiry', communityId, offerId, requester, publisher]);
            intent.introduction = await wire.seal({ text }, [auth.endpoint, target], 'inquiry-' + thread + '-' + id, auth.endpoint, auth.sign, contract.community);
            Object.assign(intent, { revision: row.revision, identityProof: await proof(auth.value), publisherEndpoint: target, textLength: text.length });
        } else intent.requestId = row.requestId;
        const signed = await auth.sign(intent);
        current(auth.value); return request(listing, 'inquiry', { intent: signed }, id);
    }
    async function join(listing, invitation = null) {
        if (invitation?.expiresAt <= Date.now()) throw Error('This invitation expired. Ask for a new one.'); // NEW
        const auth = await ready(), identityProof = await proof(auth.value);
        const signed = await auth.sign({ version: 1, id: crypto.randomUUID(), kind: 'community-member-request', communityId: listing.entry.communityId, communityAnchor: listing.anchor, identityProof, ...(invitation?.invitationId ? { invitationId: invitation.invitationId, invitationSecret: invitation.invitationSecret } : {}) }); // CHANGE
        current(auth.value);
        return request(listing, 'join', { request: signed }, signed.payload.id);
    }
    /** The accepted epoch prevents a delayed departure from removing a subsequent membership. */ // NEW
    async function leave(community) {
        const { listing, context } = community, auth = await ready();
        if (!Number.isSafeInteger(context?.membershipEpoch)) throw Error('Refresh membership with an updated coordinator before leaving.');
        const requestRecord = await auth.sign({ version: 1, id: crypto.randomUUID(), kind: 'community-departure',
            communityId: listing.entry.communityId, communityAnchor: listing.anchor,
            identityId: auth.value.account.identityId, membershipEpoch: context.membershipEpoch });
        current(auth.value);
        return request(listing, 'leave', { request: requestRecord }, requestRecord.payload.id);
    }
    /** Bind a newly paired transport to an existing identity. This cannot issue a join request. */ // NEW
    async function refreshDevice(listing) {
        const auth = await ready(), identityProof = await proof(auth.value);
        const signed = await auth.sign({ version: 1, id: crypto.randomUUID(), kind: 'community-member-request',
            purpose: 'device-refresh', communityId: listing.entry.communityId, communityAnchor: listing.anchor, identityProof });
        current(auth.value);
        return request(listing, 'refresh-device', { request: signed }, signed.payload.id);
    }
    function poll() { // CHANGE: callers await the same delivery pass instead of racing a boolean guard.
        if (!session().credentials) return Promise.resolve();
        if (!polling) polling = flush().finally(() => { polling = null; });
        return polling;
    }
    async function flush() {
        if (performance.now() < resumeAt) return; // NEW: leave queued operations and pending acknowledgments intact.
        const value = capture();
        { // CHANGE
            const local = await state(value);
            const failures = []; // NEW: receipt failures never hold up another operation.
            for (const job of Object.values(local.requests).filter(job => !job.acknowledged).map(job => structuredClone(job))) { // CHANGE
              if (performance.now() < resumeAt) break; // NEW
              try {
                current(value);
                if (['complete', 'failed'].includes(job.status)) { await http(mailbox(job) + '/' + job.id, 'DELETE', null, job.reply); await save(value, data => { data.requests[job.id].acknowledged = true; }); continue; } // CHANGE
                if (job.upload) { // CHANGE: membership invalidation must not strand the parent behind a lost child.
                    const child = local.requests[job.upload];
                    if (!child || child.status === 'failed') await save(value, data => {
                        const parent = data.requests[job.id];
                        Object.assign(parent, { acknowledged: true, status: 'failed', delivery: 'rejected',
                            failedEnvelope: parent.body.input.intent.payload.envelope, error: child?.error || 'Photo transfer unavailable.' });
                        delete parent.body;
                    });
                    continue;
                }
                await prepareDelivery(job, value);
                if (!job.reply) {
                    const receipt = await http(mailbox(job), 'POST', job.record); current(value);
                    await save(value, data => { // CHANGE
                        Object.assign(data.requests[job.id], { reply: receipt.reply, status: 'waiting', delivery: 'delivered' }); // CHANGE
                        const community = data.communities[job.listing.entry.communityId];
                        if (job.operation === 'join' && community?.status === 'queued' && community.membershipRequest?.payload?.id === job.id) community.status = 'waiting';
                    });
                    job.reply = receipt.reply; // NEW: this delivery pass retains its committed receipt after immutable cache replacement.
                }
                const reply = await http(mailbox(job) + '/' + job.id, 'GET', null, job.reply); current(value);
                if (!reply.response) continue;
                const body = await wire.open(reply.response, 'mobile-reply-' + job.id, job.record.payload.deviceId, value.credentials.fieldPrivateKey, verifyCommunityRecord);
                if (reply.response.payload.sender.payload.publicKey !== job.listing.route.payload.publicKey || body?.requestId !== job.id || body.anchor !== job.listing.anchor || body.communityId !== job.listing.entry.communityId) throw Error('The community response differs from its request.');
                let expired = false; // NEW
                if (!body.error && ['photo-upload', 'photo-download'].includes(job.operation)) { // NEW
                    try { await transferPhotos(job, body.result, value); } catch (error) {
                        if (error.status !== 403) throw error;
                        expired = true;
                    }
                    body.result = { transferred: !expired }; // NEW: never cache transfer credentials.
                }
                const previews = {}; // NEW: retain only short, authenticated previews in the encrypted community snapshot.
                if (job.operation === 'inbox' && body.result?.previews) {
                    for (const item of body.result.previews.slice(0, 16)) {
                        const id = item.conversationId;
                        if (!conversationKey.test(id)) continue;
                        if (item.deleted) previews[id] = { id: item.id, deleted: true };
                        else {
                            const opened = await wire.open(item.envelope, 'member-chat-' + id, job.record.payload.deviceId, value.credentials.fieldPrivateKey, verifyCommunityRecord).catch(() => null);
                            current(value);
                            if (typeof opened?.text === 'string') previews[id] = { id: item.id, text: Array.from(opened.text.trim().replace(/\s+/g, ' ')).slice(0, 100).join('') };
                        }
                    }
                    delete body.result.previews;
                }
                await save(value, data => {
                    const community = job.inquiry ? null : data.communities[body.communityId]; // CHANGE
                    const request = data.requests[job.id]; // CHANGE: late reads cannot restore a removed or replaced membership.
                    request.delivery = body.error ? 'rejected' : 'accepted';
                    if (body.error && job.operation === 'message' && ['send','edit'].includes(job.action)) {
                        request.failedEnvelope = job.body?.input.intent.payload.envelope; // NEW: recover a failed draft without overwriting newer typing.
                    }
                    const refreshed = job.operation === 'refresh-device' && job.body?.input?.request?.payload?.identityProof; // NEW
                    delete request.body;
                    if (['removed','left'].includes(community?.status) || (job.membershipId || null) !== (community?.accessId || community?.membershipRequest?.payload?.id || null)) { // CHANGE
                        Object.assign(request, { status: 'failed', delivery: 'rejected', error: 'This membership changed.' }); // CHANGE
                        return;
                    }
                    Object.assign(request, { status: body.error ? 'failed' : 'complete', error: body.error || '', ...(body.error ? {} : { result: body.result }) });
                    if (job.inquiry && !body.error) { // NEW: pin routes separately. Membership changes cannot grant or remove inquiry access.
                        const sources = data.inquiries ||= {}, source = sources[body.communityId] ||= { listing: job.listing, rows: [] };
                        if (source.listing.anchor !== job.listing.anchor) throw Error('Offer community identity changed.');
                        if (job.operation === 'inquiry-inbox') {
                            if (job.at >= Math.max(source.checkedAt || 0, source.refreshAfter || 0)) {
                                source.rows = body.result.rows; source.checkedAt = job.at;
                                delete source.refreshAfter;
                            }
                            delete request.result;
                        }
                        if (job.operation === 'inquiry' || job.operation === 'message') {
                            source.checkedAt = 0;
                            source.refreshAfter = Date.now();
                        }
                    }
                    if (job.operation === 'photo-upload') { // NEW
                        const parent = data.requests[job.parent];
                        if (parent?.upload === job.id) {
                            if (expired) stageUpload(data, parent, request.sent); // CHANGE: a renewed grant does not invalidate confirmed objects.
                            else if (body.error) Object.assign(parent, { status: 'failed', delivery: 'rejected', acknowledged: true,
                                failedEnvelope: parent.body.input.intent.payload.envelope, error: body.error });
                            else delete parent.upload;
                        }
                    }
                    if (job.operation === 'leave' && community) delete community.leaving; // NEW
                    const left = job.operation === 'leave' && body.result?.state === 'left';
                    if (body.error || left) { // CHANGE: an authenticated removal is distinct from a network outage.
                        if (community) {
                            community.lastError = body.error || '';
                            if (job.operation === 'join') community.status = 'rejected'; // NEW
                            if (left || body.code === 'MEMBERSHIP_REMOVED') { // CHANGE
                                community.status = left ? 'left' : 'removed';
                                if (data.lastConversation?.communityId === body.communityId) delete data.lastConversation; // NEW
                                delete community.leaving;
                                delete community.context; delete community.inbox; delete community.offers; delete community.previews; // CHANGE
                                for (const old of Object.values(data.requests)) {
                                    if (!old.inquiry && old.listing.entry.communityId === body.communityId && ['conversation','context','exchange','inbox'].includes(old.operation)) delete old.result; // CHANGE
                                }
                            }
                        }
                        return;
                    }
                    if (community) delete community.lastError;
                    if (job.operation === 'message' && job.action === 'delete') { // NEW: invalidate every cached copy immediately upon acceptance.
                        if (community?.previews?.[job.conversationId]?.id === job.messageId) delete community.previews[job.conversationId]; // NEW
                        for (const old of Object.values(data.requests)) {
                            if (old.listing.entry.communityId !== body.communityId) continue;
                            if (old.messageId === job.messageId) delete old.failedEnvelope;
                            for (const message of old.result?.messages || []) if (message.id === job.messageId) {
                                message.deleted = true; delete message.envelope; delete message.grant;
                            }
                        }
                    }
                    if (community && job.operation === 'join') {
                        community.status = body.result?.state || 'pending';
                        community.checkedAt = Date.now();
                    } // CHANGE
                    if (community && job.operation === 'context') { community.context = body.result; community.status = body.result.member ? 'joined' : 'removed'; community.checkedAt = Date.now(); } // CHANGE
                    if (community && job.operation === 'refresh-device') { // NEW
                        community.deviceChecked = body.result.state === 'admitted';
                        community.checkedAt = community.deviceChecked ? 0 : Date.now();
                        if (community.deviceChecked && refreshed) community.revocations = revocations(refreshed.records); // NEW
                    }
                    if (community && job.operation === 'inbox' && (community.inboxRequestedAt || 0) <= job.at) { // CHANGE: older responses cannot replace a newer inbox.
                        community.inbox = body.result; community.inboxAt = Date.now(); community.inboxRequestedAt = job.at; community.previews = previews;
                    }
                    if (community && job.operation === 'exchange') { community.offers = body.result.rows; community.offersAt = Date.now(); } // CHANGE
                });
                const invalidated = body.code === 'MEMBERSHIP_REMOVED' || job.operation === 'leave' && body.result?.state === 'left'; // CHANGE
                changed(invalidated ? 'MEMBERSHIP_REMOVED' : body.code);
                if (notifications && (invalidated || ['inbox','inquiry-inbox'].includes(job.operation) && !body.error))
                    await updateNotifications(value).catch(() => {}); // NEW: OS permission failures cannot prevent acknowledgment.
                await http(mailbox(job) + '/' + job.id, 'DELETE', null, job.reply);
                await save(value, data => { data.requests[job.id].acknowledged = true; });
              } catch (error) { // CHANGE: keep the intent, including after expiry or a lost reply token.
                  current(value); failures.push(error);
                  await save(value, data => {
                      const row = data.requests[job.id];
                      if (!row || ['complete','failed'].includes(row.status)) return;
                      row.delivery = 'retryable';
                      if ([403, 409, 410].includes(error.status)) delete row.reply;
                  }).catch(failure => failures.push(failure));
              }
            }
            if (failures.length) throw failures[0];
        } // CHANGE: single-flight ownership is released by poll().
    }
    /** Existing message validation still owns audience, identity epochs and durable acceptance. */ // NEW
    async function messageAction(community, participants, action, options = {}) { // CHANGE
        const auth = await ready(), context = community.context, own = context?.members.find(person => person.id === auth.value.account.identityId);
        if (!own) throw Error('Refresh community membership before sending.');
        const revoked = new Set(auth.value.account.events.filter(event => event.payload.kind === 'remove-device').map(event => event.payload.deviceId)); // NEW
        if (auth.value.account.events.some(({ payload }) => revoked.has(payload.device?.id) && own.devices.some(device => device.deviceId === payload.device.syncthingId)))
            throw Error('Wait for device removal to sync with this community.');
        const scope = await wire.conversation(context.group, participants);
        const operationId = crypto.randomUUID(), item = options.item;
        const edit = ['begin-edit','renew-edit','end-edit','edit'].includes(action);
        const named = options.name !== undefined;
        if (participants && !participants.includes(own.id)) throw Error('Choose a conversation you belong to.');
        if (action !== 'send' && action !== 'rename' && (!item || item.author !== own.id || item.deleted || item.conversationId !== scope.conversationId))
            throw Error('Only the author can change an available message.');
        if (named && (!participants || !['rename','send'].includes(action) || typeof options.name !== 'string' ||
            options.name.length > 120 || /[\u0000-\u001f\u007f]/.test(options.name))) throw Error('Choose a one-line conversation name of up to 120 characters.');
        const selected = context.members.filter(person => !participants || participants.includes(person.id));
        if (['send','edit','rename'].includes(action) && (participants && selected.length !== participants.length ||
            selected.some(person => !person.devices.length))) throw Error('Refresh the participants and their encryption keys before sending.');
        const recipients = selected.flatMap(person => person.devices.map(device => device.endpoint));
        const payload = { version: named ? 3 : edit ? 2 : 1, kind: 'member-message-intent', action, ...scope,
            messageId: item?.id || crypto.randomUUID(), operationId, identityId: own.id, participants, membershipEpoch: own.membershipEpoch || 0,
            deviceMembershipEpoch: own.devices.find(device => device.deviceId === auth.deviceId)?.membershipEpoch || 0 };
        if (action === 'send') payload.newConversation = !!participants;
        if (edit) Object.assign(payload, { expectedVersion: item.version, sessionId: action === 'begin-edit' ? operationId : options.sessionId, windowId: options.windowId });
        if (action === 'send' || action === 'edit') {
            const previous = action === 'edit' ? await wire.open(item.envelope, 'member-chat-' + scope.conversationId, auth.deviceId,
                auth.value.credentials.fieldPrivateKey, verifyCommunityRecord, item.grant) : {};
            if (!previous) throw Error('Wait for the original message before editing it.');
            const body = wire.messageBody({ ...previous, text: options.text, photos: action === 'edit' ? previous.photos : options.photos }); // CHANGE
            if (body.photos) { // NEW
                if (action === 'send') payload.version = 4;
                payload.attachments = body.photos.flatMap(photo => [photo.dataUrl.hash, photo.thumbnail.hash]);
            }
            payload.envelope = await wire.seal(body, recipients, 'member-chat-' + scope.conversationId, auth.endpoint, auth.sign, contract.community);
        }
        if (named) {
            payload.nameEnvelope = await wire.seal({ name: options.name.trim() }, recipients, 'member-name-' + scope.conversationId, auth.endpoint, auth.sign, contract.community);
            payload.expectedNameVersion = options.expectedNameVersion || 0;
        }
        const intent = await auth.sign(payload);
        current(auth.value);
        return request(community.listing, 'message', { intent }, operationId);
    } // NEW
    async function draft(key, text) { const value = capture(); return save(value, data => { data.drafts[key] = text; }); }
    async function view() { return structuredClone(await state()); }
    const target = (value, id) => wire.hash(['member-notification', value.account.identityId, id]); // NEW
    function* notificationThreads(local, identityId) {
        for (const community of Object.values(local.communities)) if (community.status === 'joined' && community.context?.member) {
            for (const row of community.inbox?.rows || []) if (conversationKey.test(row.id)) yield { community, row };
        }
        for (const source of Object.values(local.inquiries || {})) for (const inquiry of source.rows || []) {
            if (inquiry.status !== 'accepted' || !inquiry.endpoints || !conversationKey.test(inquiry.head?.id) ||
                ![inquiry.publisher, inquiry.requester].includes(identityId)) continue;
            yield { source, inquiry, row: inquiry.head };
        }
    }
    async function setNotifications(enabled) {
        const value = capture();
        if (enabled && !(await notifications?.enable())?.allowed) throw Error('Allow notifications for Trellis Field in Android settings.');
        await save(value, local => {
            local.notifications = enabled;
            local.notified = {};
            for (const { row } of notificationThreads(local, value.account.identityId))
                local.notified[row.id] = incomingPosition(row, value.account.identityId);
        });
        if (!enabled) await notifications?.clear();
    }
    /** Reconcile only accepted inboxes, after successful signature, membership, response and session checks. */ // NEW
    async function updateNotifications(value) {
        const local = await state(value);
        if (!local.notifications || !notifications) return;
        const live = new Map();
        for (const { row } of notificationThreads(local, value.account.identityId))
            live.set(row.id, incomingPosition(row, value.account.identityId));
        const notified = { ...local.notified };
        for (const id of Object.keys(notified)) if (!live.has(id)) {
            const key = await target(value, id); current(value);
            await notifications.clear({ target: key }); delete notified[id];
        }
        for (const [id, version] of live) {
            if (version <= (notified[id] || 0)) continue;
            const key = await target(value, id), latest = await state(value);
            if (!latest.notifications) return;
            if (!latest.muted[id] && version > (latest.read[id] || 0)) {
                const result = await notifications.show({ target: key });
                if (!result.posted) continue;
            }
            notified[id] = version;
        }
        if (identity.canonical(notified) !== identity.canonical(local.notified || {})) await save(value, next => {
            if (next.notifications) next.notified = notified;
        });
    }
    async function notificationTarget(key) {
        const value = capture(), local = await state(value);
        if (!local.notifications || !conversationKey.test(key)) return null;
        for (const thread of notificationThreads(local, value.account.identityId)) {
            if (await target(value, thread.row.id) === key) {
                current(value); return thread;
            }
        }
        return null;
    }
    async function preference(key, id, next) { // NEW
        if (!conversationKey.test(id) || (key === 'read' ? !Number.isSafeInteger(next) || next < 0 : key !== 'muted' || typeof next !== 'boolean')) throw Error('Invalid message preference.');
        const value = capture(), { account } = value;
        const device = account.events.find(event => event.payload.device?.id === account.deviceId)?.payload.device;
        if (!device?.syncthingId) throw Error('This phone is unavailable.');
        await save(value, local => {
            if (key === 'read') local.read[id] = Math.max(local.read[id] || 0, next);
            else {
                local.preferenceClock = (local.preferenceClock || 0) + 1;
                local.muteVersions ||= {};
                local.muteVersions[id] = { clock: local.preferenceClock, deviceId: device.syncthingId, value: next };
                local.muted[id] = next;
            }
            local.preferenceRevision = crypto.randomUUID();
        });
        if (notifications && (key === 'read' || next)) await notifications.clear({ target: await target(value, id) }).catch(() => {}); // NEW
    }
    /** Listen only to currently approved identity devices. Leave dirty local changes protected until native persistence succeeds. */ // NEW
    async function syncPreferences(records, authority) {
        const value = capture(), accepted = [];
        if (authority.identityId !== value.account.identityId) throw cancelled();
        for (const { relative, value: record } of records) {
            if (!relative.startsWith('member-preferences/')) continue;
            const device = authority.devices.find(item => relative === 'member-preferences/' + item.syncthingId + '.json');
            if (device?.sharingPublicKey && record?.payload?.identityId === authority.identityId && record.payload.kind === 'member-preferences' &&
                record.payload.authorDeviceId === device.syncthingId && await verifyCommunityRecord(record, device.sharingPublicKey)) accepted.push(record.payload);
        }
        const local = await state(value);
        if (accepted.length) {
            const before = { read: local.read, muted: local.muted, muteVersions: local.muteVersions || {}, preferenceClock: local.preferenceClock || 0 };
            const merged = structuredClone(before);
            for (const payload of accepted) mergePreferences(merged, payload);
            if (identity.canonical(merged) !== identity.canonical(before)) await save(value, latest => { for (const payload of accepted) mergePreferences(latest, payload); });
        }
        const snapshot = await state(value), revision = snapshot.preferenceRevision;
        if (!revision) return;
        const auth = await ready(value);
        const signed = await auth.sign({ kind: 'member-preferences', identityId: authority.identityId, clock: snapshot.preferenceClock || 0,
            read: snapshot.read, muteVersions: snapshot.muteVersions || {} });
        current(value);
        await nativeCall('writeMemberPreferences', { identityId: authority.identityId, text: JSON.stringify(signed) });
        await save(value, latest => { if (latest.preferenceRevision === revision) delete latest.preferenceRevision; });
    }
    /** Only a confirmed relay can mark revocations as delivered. Ordinary reads carry no authority changes. */ // NEW
    function revocations(records) {
        return records.filter(event => ['remove-device', 'recover-device'].includes(event.payload.kind)).map(event => event.payload.id).sort().join(',');
    }
    /** Reuse the signed admission intent. Only the lookup gets a fresh delivery ID. */ // NEW
    async function refreshPending() {
        const value = capture(), local = await state(value);
        const removed = revocations(value.account.authorityRecords || []);
        if (removed) for (const community of Object.values(local.communities)) {
            if (!['joined','admitted'].includes(community.status) || community.revocations === removed) continue;
            if (Object.values(local.requests).some(job => job.operation === 'refresh-device' && job.listing.entry.communityId === community.listing.entry.communityId &&
                (!job.acknowledged || job.error && Date.now() - job.at < 60000))) continue;
            current(value); await refreshDevice(community.listing); return;
        }
        // An empty periodic publisher check is not a subscription after departure.
        const sources = new Map(Object.entries(local.inquiries || {}).filter(([, source]) => source.rows?.length || source.refreshAfter));
        for (const [id, item] of Object.entries(local.communities)) if (item.status === 'joined' && !sources.has(id)) sources.set(id, item);
        for (const [id, source] of sources) {
            const membership = local.communities[id];
            if (removed && ['joined','admitted'].includes(membership?.status) && membership.revocations !== removed) continue;
            if (Date.now() - (local.inquiries?.[id]?.checkedAt || 0) < 60000) continue;
            if (Object.values(local.requests).some(job => job.operation === 'inquiry-inbox' && job.listing.entry.communityId === id && (!job.acknowledged || Date.now() - job.at < 30000))) continue;
            current(value); await request(source.listing, 'inquiry-inbox'); break;
        }
        for (const community of Object.values(local.communities)) {
            if (community.status === 'checking' && Date.now() - (community.checkedAt || 0) >= 60000) { // NEW
                const id = community.listing.entry.communityId;
                if (Object.values(local.requests).some(job => ['refresh-device', 'context'].includes(job.operation) && job.listing.entry.communityId === id && !job.acknowledged)) continue;
                current(value);
                if (community.deviceChecked) await request(community.listing, 'context');
                else await refreshDevice(community.listing);
                break;
            }
            if (['joined','admitted'].includes(community.status)) { // NEW: one background check per pass, without creating repeated reads during outages.
                if (removed && community.revocations !== removed) continue;
                const id = community.listing.entry.communityId, age = key => Date.now() - (community[key] || 0);
                const operation = !community.context || age('checkedAt') >= 300000 ? 'context' :
                    age('inboxAt') >= 60000 ? 'inbox' : age('offersAt') >= 300000 ? 'exchange' : null;
                if (!operation || Object.values(local.requests).some(job => job.listing.entry.communityId === id && job.operation === operation && !job.acknowledged)) continue;
                current(value); await request(community.listing, operation); break;
            }
            if (community.status !== 'pending' || !community.membershipRequest || Date.now() - (community.checkedAt || 0) < 60000) continue;
            if (Object.values(local.requests).some(job => job.operation === 'join' && job.membershipId === community.membershipRequest.payload.id && !job.acknowledged)) continue;
            current(value);
            await request(community.listing, 'join', { request: community.membershipRequest });
            break;
        }
    }
    return { discovery, detail, privateCommunity, importPins, invitation, refreshPending, refreshDevice, join, leave, request, ready, poll, view, draft, messageAction, inquire, // CHANGE
        addPhotos, photo, // NEW
        send(community, participants, text, name, photos) { return messageAction(community, participants, 'send', { text, name, photos }); }, // CHANGE
        reset() { owner = null; data = null; loading = null; storage = null; },
        preference, syncPreferences, setNotifications, notificationTarget, // CHANGE
        rememberConversation(thread) { // NEW: store navigation only inside this identity's encrypted library.
            return save(capture(), local => {
                if (!thread) delete local.lastConversation;
                else if (local.communities[thread.communityId]?.context?.member) local.lastConversation = { ...thread };
            });
        },
        async decrypt(message, grant) { const value = capture(), auth = await ready(value); const result = await wire.open(message, message.payload.channelId, auth.deviceId, value.credentials.fieldPrivateKey, verifyCommunityRecord, grant); current(value); return result; }
    };
} // NEW
