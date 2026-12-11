/** Shared ciphertext exchange transport. Identity and project owners remain the authorities. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const p = () => root.TrellisIdentityProtocol; // NEW
    const encode = value => p().b64(new TextEncoder().encode(JSON.stringify(value))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); // NEW
    const decode = value => JSON.parse(new TextDecoder().decode(p().un64(value.replace(/-/g, '+').replace(/_/g, '/')))); // NEW
    function origin(value, allowLoopback = false) { // NEW
        const url = new URL(value); // NEW
        if (url.username || url.password || url.search || url.hash || url.pathname !== '/' || url.protocol !== 'https:' && !(allowLoopback && url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname))) throw Error('Use the configured HTTPS connection service.'); // NEW
        return url.origin; // NEW
    } // NEW
    function link(session, baseUrl, exchangeKey, direction) { // NEW
        if (!['request', 'approve'].includes(direction)) throw Error('Invalid connection direction.'); // NEW
        return baseUrl + '/connect#' + encode({ version: 1, id: session.id, capability: session.guest, expiresAt: session.expiresAt, origin: baseUrl, exchangeKey, direction, kind: session.kind, ...(session.bootstrapKey ? { bootstrapKey: session.bootstrapKey } : {}) }); // CHANGE
    } // NEW
    function parseLink(text, baseUrl) { // NEW
        if (typeof text !== 'string' || text.length > 8192) throw Error('Invalid Trellis connection link.'); // NEW
        const url = new URL(text), base = new URL(baseUrl), custom = url.protocol === 'trellis:' && url.hostname === 'connect' && !url.pathname; // NEW
        if (!custom && (url.origin !== base.origin || url.pathname !== '/connect') || url.username || url.password || url.search) throw Error('This link belongs to another connection service.'); // NEW
        const value = decode(url.hash.slice(1)); // NEW
        if (value.version !== 1 || value.origin !== base.origin || !/^[A-Za-z0-9_-]{1,160}$/.test(value.id) || !/^[A-Za-z0-9_-]{43}$/.test(value.capability) || !Number.isSafeInteger(value.expiresAt) || !['request', 'approve'].includes(value.direction) || !value.exchangeKey) throw Error('Invalid Trellis connection link.'); // NEW
        if (value.expiresAt <= Date.now()) throw Error('This connection link has expired.'); // NEW
        return value; // NEW
    } // NEW
    /** Ephemeral encryption binds both keys, the exchange and the recipient; only ciphertext reaches the broker. */ // NEW
    async function seal(value, privateKey, publicKey, context) { // NEW
        const key = await p().sharedKey(privateKey, publicKey); // NEW
        try { return await p().seal(value, key, context); } finally { key.fill(0); } // NEW
    } // NEW
    async function open(envelope, privateKey, publicKey, context) { // NEW
        const key = await p().sharedKey(privateKey, publicKey); // NEW
        try { return await p().open(envelope, key, context); } finally { key.fill(0); } // NEW
    } // NEW
    async function code(transcript) { return (parseInt((await p().fingerprint(transcript)).slice(0, 12), 16) % 1000000).toString().padStart(6, '0'); } // NEW
    function client(baseUrl, { fetch: request = root.fetch.bind(root), allowLoopback = false } = {}) { // NEW
        baseUrl = origin(baseUrl, allowLoopback); // NEW
        const pending = new Set(); let stopped = false; // NEW
        async function send(method, id, capability, body, after) { // NEW
            if (stopped) throw Object.assign(Error('Connection service stopped.'), { code: 'ABORT_ERR' }); // NEW
            const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000); pending.add(controller); // NEW
            try { // NEW
            const url = baseUrl + '/v1/exchanges' + (id ? '/' + encodeURIComponent(id) : '') + (after == null ? '' : '?after=' + after); // NEW
            const response = await request(url, { method, headers: { ...(capability ? { Authorization: 'Bearer ' + capability } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: controller.signal }); // CHANGE
            const text = await response.text(); if (text.length > 24 * 1024 * 1024) throw Error('Connection service response is too large.'); // NEW
            let result; try { result = JSON.parse(text); } catch (_) { throw Error('Connection service returned an invalid response.'); } // NEW
            if (!response.ok) throw Object.assign(Error(result.error || 'Connection service unavailable.'), { status: response.status }); // NEW
            return result; // NEW
            } catch (error) { if (stopped) throw Object.assign(Error('Connection service stopped.'), { code: 'ABORT_ERR' }); throw error; } finally { clearTimeout(timer); pending.delete(controller); } // NEW
        } // NEW
        return { baseUrl, stop() { stopped = true; for (const controller of pending) controller.abort(); }, create: (kind, expiresIn) => send('POST', null, null, { kind, ...(expiresIn == null ? {} : { expiresIn }) }), publish: (id, capability, message) => send('POST', id, capability, message), read: (id, capability, after = 0) => send('GET', id, capability, undefined, after), revoke: (id, capability) => send('DELETE', id, capability) }; // CHANGE
    } // NEW
    root.TrellisExchangeProtocol = Object.freeze({ origin, link, parseLink, seal, open, code, client }); // NEW
})(globalThis); // NEW
