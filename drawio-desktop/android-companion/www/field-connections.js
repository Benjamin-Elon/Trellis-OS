/** Phone-only enrollment: scanning cannot administer identities or approve another device. */ // NEW
export function createPhoneConnections({ db, nativeCall, createRequest, installSetup, receipt, onProgress, fetch }) { // NEW
    const p = globalThis.TrellisIdentityProtocol, exchange = globalThis.TrellisExchangeProtocol; let working = false; // NEW
    async function save(value) { await db.put('active-connection', await nativeCall('protectPending', { text: JSON.stringify(value) })); } // NEW
    async function load() { const saved = await db.get('active-connection'); return saved ? JSON.parse((await nativeCall('unprotectPending', saved)).text) : null; } // NEW
    function client(origin) { // NEW
        return exchange.client(origin, { fetch: fetch || (async (url, init) => { const endpoint = new URL(url), result = await nativeCall('exchangeRequest', { method: init.method, exchangeId: endpoint.pathname.split('/').pop(), capability: init.headers.Authorization.replace(/^Bearer /, ''), after: Number(endpoint.searchParams.get('after') || 0), ...(init.body ? { text: init.body } : {}) }); return { ok: result.status >= 200 && result.status < 300, status: result.status, text: async () => result.text }; }) }); // NEW
    } // NEW
    async function publish(value, type, content) { // NEW
        const id = type + '-' + value.request.payload.requestId; value.outgoing ||= {}; // NEW
        if (!value.outgoing[id]) { const sealed = await exchange.seal({ type, ...content }, value.keys.privateKey, value.peer, value.id + ':' + id); value.outgoing[id] = { id, envelope: { exchangeKey: value.keys.publicKey, ...sealed } }; await save(value); } // NEW
        await client(value.origin).publish(value.id, value.capability, value.outgoing[id]); // NEW
    } // NEW
    return { // NEW
        async scan() { // NEW
            if (working) return; working = true; // NEW
            try { // NEW
                const config = await nativeCall('connectionService'), scanned = await nativeCall('scanConnection'); if (scanned.canceled) return; // NEW
                const link = exchange.parseLink(scanned.text, config.origin); if (link.kind !== 'pairing' || link.direction !== 'request') throw Error('Scan a device connection code from your signed-in desktop.'); // NEW
                const request = await createRequest(), value = { ...link, peer: link.exchangeKey, keys: await p.keyPair('ECDH'), request, cursor: 0, phase: 'waiting-approval' }; // NEW
                value.code = await exchange.code({ id: value.id, request, authorKey: value.peer, requesterKey: value.keys.publicKey }); await save(value); // NEW
                onProgress({ phase: value.phase, code: value.code }); await publish(value, 'request', { request }); // NEW
            } finally { working = false; } // NEW
        }, // NEW
        async poll() { // NEW
            if (working) return; working = true; // NEW
            try { // NEW
                const value = await load(); if (!value || value.phase === 'complete') return; // NEW
                if (value.expiresAt <= Date.now()) throw Error('The device connection expired. Scan a new code.'); // NEW
                onProgress({ phase: value.phase, code: value.code }); await publish(value, 'request', { request: value.request }); // NEW
                const incoming = await client(value.origin).read(value.id, value.capability, value.cursor); // NEW
                for (const message of incoming.messages) { // NEW
                    if (p.canonical(message.envelope.exchangeKey) === p.canonical(value.keys.publicKey)) { value.cursor = message.sequence; continue; } // NEW: the shared mailbox also contains this phone's own signed request.
                    if (p.canonical(message.envelope.exchangeKey) !== p.canonical(value.peer)) throw Error('The authorizing device changed. Scan a new code.'); // NEW
                    const content = await exchange.open(message.envelope, value.keys.privateKey, value.peer, value.id + ':' + message.id); // NEW
                    if (content.type !== 'setup' || content.setup?.payload?.requestId !== value.request.payload.requestId) throw Error('Unexpected device setup response.'); // NEW
                    value.setup = content.setup; value.phase = 'installing'; value.cursor = message.sequence; await save(value); // NEW
                } // NEW
                if (value.phase === 'installing') { // CHANGE
                    if (!value.receipt) { await installSetup(value.setup); const signed = await receipt(value.request.payload.requestId); if (signed.payload?.requestId !== value.request.payload.requestId || signed.payload.identityId !== value.setup.payload.identityId || !await p.verify(signed, value.request.payload.device.publicKey)) throw Error('The selected identity changed during device setup.'); value.receipt = signed; await save(value); } // NEW
                    await publish(value, 'connected', { receipt: value.receipt }); // CHANGE
                    await db.put('request:' + value.request.payload.requestId, null); // NEW: the durable signed receipt suffices for any further retries.
                    await save({ phase: 'complete' }); onProgress({ phase: 'complete', code: value.code }); // CHANGE
                } // CHANGE
            } finally { working = false; } // NEW
        }, // NEW
        async cancel() { if (working) throw Error('Wait for the current connection operation.'); await db.put('active-connection', null); onProgress(null); }, // NEW
    }; // NEW
} // NEW
