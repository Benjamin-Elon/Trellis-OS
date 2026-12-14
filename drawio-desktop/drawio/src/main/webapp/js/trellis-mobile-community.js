/** Portable community envelopes and photo manifests. The coordinator remains the domain authority. */ // NEW
(function(root) {
    'use strict';
    const p = root.TrellisIdentityProtocol, MAX_PHOTOS = 3, encoder = new TextEncoder();
    const id = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value)) throw Error('Invalid community identifier.'); return value; };
    const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(typeof value === 'string' ? value : p.canonical(value))))].map(byte => byte.toString(16).padStart(2, '0')).join(''); // CHANGE: match desktop digest(canonical(value)) without double encoding.
    const safeText = (value, maximum) => { if (typeof value !== 'string' || value.length > maximum) throw Error('Text exceeds its limit.'); return value; };

    /** Match desktop's canonical group/participant keys, keeping conversations scoped to their community. */ // NEW
    async function conversation(group, participants = null) {
        if (!['community', 'project', 'offer-inquiry'].includes(group.kind) || typeof group.anchor !== 'string') throw Error('Invalid conversation scope.');
        id(group.id); const groupKey = await hash(p.canonical([group.kind, group.id, group.anchor]));
        if (participants && (participants.length < 2 || participants.length > 128 || new Set(participants).size !== participants.length)) throw Error('Choose distinct conversation participants.');
        return { groupKey, conversationId: await hash(p.canonical([groupKey, participants ? participants.map(id).sort() : 'shared'])) };
    }
    /** Signed endpoint records bind the encryption key to the native signing device. */ // NEW
    async function endpoint({ deviceId, publicKey, exchangeKey, schema }, sign) {
        return sign({ schema, kind: 'community-endpoint', deviceId: id(deviceId), publicKey, exchangeKey });
    }
    async function seal(value, recipients, channelId, own, sign, schema) {
        if (!Array.isArray(recipients) || !recipients.length || recipients.length > 512) throw Error('Message recipients are unavailable.');
        const key = crypto.getRandomValues(new Uint8Array(32)), envelopes = [];
        try {
            for (const recipient of recipients) {
                const exchange = await p.keyPair('ECDH'), shared = await p.sharedKey(exchange.privateKey, recipient.payload.exchangeKey);
                try { envelopes.push({ deviceId: recipient.payload.deviceId, exchangeKey: exchange.publicKey, envelope: await p.seal({ key: p.b64(key) }, shared, channelId) }); } finally { shared.fill(0); }
            }
            return sign({ schema, kind: 'private-community-message', id: crypto.randomUUID(), channelId, sender: own, envelopes, body: await p.seal(value, key, channelId) });
        } finally { key.fill(0); }
    }
    async function open(record, channelId, deviceId, privateKey, verify, grant = null) {
        const value = record?.payload;
        if (value?.kind !== 'private-community-message' || value.channelId !== channelId || !await verify(value.sender, value.sender?.payload?.publicKey) || !await verify(record, value.sender.payload.publicKey)) throw Error('Invalid private community message.');
        const wrap = value.envelopes?.find(item => item.deviceId === deviceId);
        if (!wrap) {
            if (!grant) return null;
            const sourceHash = await hash(p.canonical(record)), shared = await open(grant, 'member-key-' + sourceHash, deviceId, privateKey, verify);
            if (shared?.sourceHash !== sourceHash) throw Error('Message history grant differs from its source.');
            const key = p.un64(shared.key); try { return await p.open(value.body, key, channelId); } finally { key.fill(0); }
        }
        const shared = await p.sharedKey(privateKey, wrap.exchangeKey);
        try { const key = p.un64((await p.open(wrap.envelope, shared, channelId)).key); try { return await p.open(value.body, key, channelId); } finally { key.fill(0); } } finally { shared.fill(0); }
    }
    /** Apply the same byte and pixel ceilings to outgoing and decrypted images. */ // NEW
    function checkPhoto(source, thumbnail) {
        const maximum = thumbnail ? 128 * 1024 : 2 * 1024 * 1024, edge = thumbnail ? 480 : 2048;
        const prefix = 'data:image/jpeg;base64,';
        if (typeof source !== 'string' || !source.startsWith(prefix) || source.length > prefix.length + 4 * Math.ceil(maximum / 3))
            throw Error('Normalize the photo before sending.');
        const encoded = source.slice(prefix.length);
        if (encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw Error('Invalid message photo.');
        const bytes = p.un64(encoded);
        if (bytes.length > maximum || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw Error('Invalid message photo.');
        const info = root.TrellisContentPolicy?.rasterInfo(bytes);
        if (info?.mime !== 'image/jpeg' || Math.max(info.width, info.height) > edge) throw Error('Invalid message photo.');
    }
    /** Large image ciphertext travels separately; the participant-encrypted body alone carries its keys. */ // NEW
    async function photoAssets(photos, channelId) {
        if (!Array.isArray(photos) || photos.length > MAX_PHOTOS) throw Error('Choose up to three photos.');
        const manifests = [], assets = [];
        for (const photo of photos) {
            const manifest = {};
            for (const name of ['dataUrl', 'thumbnail']) { // CHANGE
                const source = photo?.[name];
                checkPhoto(source, name === 'thumbnail');
                const key = crypto.getRandomValues(new Uint8Array(32)), context = channelId + ':photo:' + crypto.randomUUID();
                try {
                    const value = await p.seal({ dataUrl: source }, key, context), address = await hash(p.canonical(value));
                    manifest[name] = { hash: address, key: p.b64(key), context }; assets.push({ hash: address, value });
                } finally { key.fill(0); }
            }
            manifests.push(manifest);
        }
        return { manifests, assets };
    }
    async function openPhoto(reference, value, thumbnail = false) { // CHANGE
        if (!reference || !/^[a-f0-9]{64}$/.test(reference.hash) || await hash(p.canonical(value)) !== reference.hash) throw Error('Photo content differs from its signed message.');
        const key = p.un64(reference.key);
        try {
            const result = await p.open(value, key, reference.context);
            checkPhoto(result.dataUrl, thumbnail); // CHANGE
            return result.dataUrl;
        } finally { key.fill(0); }
    }
    function messageBody(value) {
        if (!value || typeof value !== 'object') throw Error('Invalid message.');
        const text = safeText(value.text || '', 16000), photos = value.photos || [], references = value.references || [];
        if (!text.trim() && !photos.length || !Array.isArray(photos) || photos.length > MAX_PHOTOS || !Array.isArray(references) || references.length > 8) throw Error('Add text or up to three photos.');
        for (const photo of photos) for (const name of ['dataUrl', 'thumbnail']) if (!photo[name] || !/^[a-f0-9]{64}$/.test(photo[name].hash) || p.un64(photo[name].key).length !== 32 || typeof photo[name].context !== 'string' || photo[name].context.length > 240) throw Error('Invalid photo manifest.');
        return { version: photos.length ? 2 : 1, text, ...(photos.length ? { photos } : {}), ...(references.length ? { references } : {}) };
    }
    /** Public projections deliberately exclude member identities, request secrets, exact addresses, and internal authority evidence. */ // NEW
    function publicEntry(value) {
        if (!value || !['community', 'seed', 'wanted', 'csa'].includes(value.type)) throw Error('Invalid public listing type.');
        const result = { id: id(value.id), communityId: id(value.communityId || value.id), type: value.type, title: safeText(value.title, 120).trim(), description: safeText(value.description || '', 1000), city: safeText(value.city || '', 160), revision: value.revision, listed: value.listed === true };
        if (!result.title || !Number.isSafeInteger(result.revision) || result.revision < 1) throw Error('Invalid public listing revision.');
        if (value.latitude != null || value.longitude != null) { if (!Number.isFinite(value.latitude) || Math.abs(value.latitude) > 90 || !Number.isFinite(value.longitude) || Math.abs(value.longitude) > 180) throw Error('Invalid listing city coordinates.'); result.latitude = value.latitude; result.longitude = value.longitude; }
        if (result.type === 'community') result.admission = ['approval', 'request', 'invitation', 'open'].includes(value.admission) ? value.admission : 'approval';
        else { result.publisherIdentityId = id(value.publisherIdentityId); result.offerId = id(value.offerId); result.summary = safeText(value.summary || '', 240); }
        return result;
    }
    root.TrellisMobileCommunity = Object.freeze({ id, hash, conversation, endpoint, seal, open, photoAssets, openPhoto, messageBody, publicEntry, MAX_PHOTOS });
})(globalThis); // NEW
