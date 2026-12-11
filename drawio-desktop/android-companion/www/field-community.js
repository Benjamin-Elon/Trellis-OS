/** Authenticated community client. Public discovery is separate from signed coordinator decisions. */ // NEW
const identity = globalThis.TrellisIdentityProtocol, wire = globalThis.TrellisMobileCommunity, contract = globalThis.TrellisSyncContract;
const cancelled = () => Error('The signed-in identity changed.');

/** Desktop transport records use Ed25519, while identity authority continues to use P-256. */ // NEW
export async function verifyCommunityRecord(record, pem) {
    try {
        const bytes = identity.un64(pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''));
        const key = await crypto.subtle.importKey('spki', bytes, 'Ed25519', false, ['verify']);
        return await crypto.subtle.verify('Ed25519', key, identity.un64(record.signature), new TextEncoder().encode(identity.canonical(record.payload)));
    } catch (_) { return false; }
}

export function createCommunityClient({ db, nativeCall, session, changed = () => {} }) {
    let owner = null, data = null, loading = null, pending = Promise.resolve(), polling = null; // CHANGE
    const current = value => { if (!value?.account || !value.credentials || session().account !== value.account || session().credentials !== value.credentials) throw cancelled(); return value; };
    const capture = () => current({ ...session() }); // CHANGE: retain the originating account and credentials even if a caller reuses its session object.
    const storageKey = id => 'community:' + id;
    async function state(value = capture()) {
        current(value);
        if (owner?.credentials !== value.credentials || owner?.account !== value.account) { // CHANGE
            owner = { account: value.account, credentials: value.credentials }; data = null; // CHANGE
            loading = (async () => {
                const saved = await db.get(storageKey(value.account.identityId));
                let next = { version: 1, communities: {}, requests: {}, drafts: {}, read: {}, muted: {} }; // CHANGE
                if (saved) { const protectedState = JSON.parse((await nativeCall('unprotectPending', saved)).text); if (protectedState.version !== 2 || protectedState.identityId !== value.account.identityId) throw Error('This community library belongs to another identity or app version.'); next = await identity.open(protectedState.envelope, value.credentials.vaultKey, 'mobile-cache:' + value.account.identityId); } // NEW: bind drafts and private caches to the identity vault as well as the device keystore.
                current(value); if (next.version !== 1) throw Error('Upgrade Trellis to open this community library.'); data = next;
            })();
        }
        await loading; current(value); return data;
    }
    /** Serialize protected snapshots so a late encryption operation cannot overwrite a newer draft. */ // NEW
    function save(value, mutate) {
        const job = pending.then(async () => { const next = structuredClone(await state(value)); current(value); const result = mutate(next); const envelope = await identity.seal(next, value.credentials.vaultKey, 'mobile-cache:' + value.account.identityId); const sealed = await nativeCall('protectPending', { text: JSON.stringify({ version: 2, identityId: value.account.identityId, envelope }) }); current(value); await db.put(storageKey(value.account.identityId), sealed); current(value); data = next; return result; }); // CHANGE: an encryption or storage failure cannot expose an uncommitted draft or queue mutation.
        pending = job.catch(() => {}); return job;
    }
    async function http(path, method = 'GET', body, capability) {
        const result = await nativeCall('communityRequest', { path, method, ...(body ? { text: JSON.stringify(body) } : {}), ...(capability ? { capability } : {}) });
        let value; try { value = JSON.parse(result.text); } catch (_) { throw Error('The community service returned an invalid response.'); }
        if (result.status < 200 || result.status >= 300) throw Error(value.error || value.message || 'Community service unavailable. Try again later.');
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
    async function discovery(type, query = '', after = '') {
        const value = capture(), city = value.account.homeCity?.payload?.city;
        const params = new URLSearchParams({ type, query, after });
        if (Number.isFinite(city?.latitude) && Number.isFinite(city?.longitude)) { params.set('latitude', city.latitude); params.set('longitude', city.longitude); }
        const result = await http('/v1/catalog?' + params); current(value); return result;
    }
    async function detail(id) {
        const value = capture(), result = await http('/v1/catalog/' + wire.id(id)); current(value);
        if (result.entry.id !== id || !await verifyCommunityRecord(result.route, result.route?.payload?.publicKey)) throw Error('Invalid public community route.');
        return result;
    }
    /** Save the original signed ciphertext before the first delivery attempt. */ // NEW
    async function request(listing, operation, input = {}, actionId) {
        const auth = await ready(), value = auth.value, id = actionId || crypto.randomUUID(), local = await state(value);
        if (local.requests[id]) return id;
        const identityProof = await proof(value), envelope = await wire.seal({ version: 1, requestId: id, communityId: listing.entry.communityId, anchor: listing.anchor, operation, input, identityProof }, [listing.route], 'mobile-request-' + id, auth.endpoint, auth.sign, contract.community);
        const record = await auth.sign({ version: 1, kind: 'mobile-community-request', id, scopeId: listing.entry.id, deviceId: auth.deviceId, replyEndpoint: auth.endpoint, envelope });
        await save(value, data => { for (const old of Object.values(data.requests).filter(job => job.acknowledged && ['complete', 'failed'].includes(job.status)).sort((a, b) => b.at - a.at).slice(64)) delete data.requests[old.id]; if (Object.keys(data.requests).length >= 128) throw Error('Let queued requests finish before adding more.'); data.requests[id] = { id, operation, listing, record, status: 'queued', at: Date.now() }; }); // CHANGE: completed query receipts cannot exhaust the live outbox.
        void poll().catch(() => {}); return id;
    }
    async function join(listing, invitation = null) {
        const auth = await ready(), identityProof = await proof(auth.value);
        const signed = await auth.sign({ version: 1, id: crypto.randomUUID(), kind: 'community-member-request', communityId: listing.entry.communityId, communityAnchor: listing.anchor, identityProof, ...(invitation ? { invitationId: invitation.invitationId, invitationSecret: invitation.invitationSecret } : {}) });
        await save(auth.value, data => { data.communities[listing.entry.communityId] = { listing, status: 'queued', membershipRequest: signed }; });
        return request(listing, 'join', { request: signed }, signed.payload.id);
    }
    function poll() { // CHANGE: callers await the same delivery pass instead of racing a boolean guard.
        if (!session().credentials) return Promise.resolve();
        if (!polling) polling = flush().finally(() => { polling = null; });
        return polling;
    }
    async function flush() {
        const value = capture();
        { // CHANGE
            const local = await state(value);
            for (const job of Object.values(local.requests).filter(job => !job.acknowledged)) { // CHANGE: acknowledgement retries survive a lost DELETE response.
                current(value);
                if (['complete', 'failed'].includes(job.status)) { await http('/v1/catalog/' + job.listing.entry.id + '/requests/' + job.id, 'DELETE', null, job.reply); await save(value, data => { data.requests[job.id].acknowledged = true; }); continue; } // NEW
                if (!job.reply) {
                    const receipt = await http('/v1/catalog/' + job.listing.entry.id + '/requests', 'POST', job.record); current(value);
                    await save(value, data => { Object.assign(data.requests[job.id], { reply: receipt.reply, status: 'waiting' }); });
                    job.reply = receipt.reply; // NEW: this delivery pass retains its committed receipt after immutable cache replacement.
                }
                const reply = await http('/v1/catalog/' + job.listing.entry.id + '/requests/' + job.id, 'GET', null, job.reply); current(value);
                if (!reply.response) continue;
                const body = await wire.open(reply.response, 'mobile-reply-' + job.id, job.record.payload.deviceId, value.credentials.fieldPrivateKey, verifyCommunityRecord);
                if (reply.response.payload.sender.payload.publicKey !== job.listing.route.payload.publicKey || body?.requestId !== job.id || body.anchor !== job.listing.anchor || body.communityId !== job.listing.entry.communityId) throw Error('The community response differs from its request.');
                await save(value, data => {
                    Object.assign(data.requests[job.id], { status: body.error ? 'failed' : 'complete', error: body.error || '', result: body.result });
                    const community = data.communities[body.communityId];
                    if (body.error) { if (community) community.lastError = body.error; return; } // NEW
                    if (community && job.operation === 'join') community.status = body.result?.state || 'pending';
                    if (community && job.operation === 'context') { community.context = body.result; community.status = body.result.member ? 'joined' : 'removed'; }
                    if (community && job.operation === 'inbox') community.inbox = body.result;
                    if (community && job.operation === 'conversation') (community.conversations ||= {})[job.record.payload.id] = body.result;
                });
                await http('/v1/catalog/' + job.listing.entry.id + '/requests/' + job.id, 'DELETE', null, job.reply); current(value); await save(value, data => { data.requests[job.id].acknowledged = true; }); changed(); // CHANGE
            }
        } // CHANGE: single-flight ownership is released by poll().
    }
    /** Existing message validation still owns audience, identity epochs and durable acceptance. */ // NEW
    async function send(community, participants, text) {
        const auth = await ready(), context = community.context, own = context?.members.find(person => person.id === auth.value.account.identityId);
        if (!own) throw Error('Refresh community membership before sending.');
        const selected = context.members.filter(person => !participants || participants.includes(person.id));
        if (selected.some(person => !person.devices.length)) throw Error('A participant has not published a current message encryption key. Retry after synchronization.');
        const recipients = selected.flatMap(person => person.devices.map(device => device.endpoint));
        const scope = await wire.conversation(context.group, participants), body = wire.messageBody({ text });
        const envelope = await wire.seal(body, recipients, 'member-chat-' + scope.conversationId, auth.endpoint, auth.sign, contract.community);
        const operationId = crypto.randomUUID(), intent = await auth.sign({ version: 1, kind: 'member-message-intent', action: 'send', groupKey: scope.groupKey, conversationId: scope.conversationId, messageId: crypto.randomUUID(), operationId, identityId: auth.value.account.identityId, participants, membershipEpoch: own.membershipEpoch || 0, deviceMembershipEpoch: own.devices.find(device => device.deviceId === auth.deviceId)?.membershipEpoch || 0, newConversation: !!participants, envelope });
        return request(community.listing, 'message', { intent }, operationId);
    } // NEW
    async function draft(key, text) { const value = capture(); return save(value, data => { data.drafts[key] = text; }); }
    async function view() { return structuredClone(await state()); }
    return { discovery, detail, join, request, ready, poll, view, draft, send, reset() { owner = null; data = null; loading = null; }, // CHANGE
        async preference(key, conversationId, value) { if (!['read', 'muted'].includes(key)) throw Error('Invalid message preference.'); const captured = capture(); await save(captured, data => { data[key][conversationId] = value; }); },
        async decrypt(message, grant) { const value = capture(), auth = await ready(value); const result = await wire.open(message, message.payload.channelId, auth.deviceId, value.credentials.fieldPrivateKey, verifyCommunityRecord, grant); current(value); return result; }
    };
} // NEW
