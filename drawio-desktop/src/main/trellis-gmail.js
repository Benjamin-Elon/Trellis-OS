/** Google desktop OAuth and Gmail transport. Credentials and provider responses stay in the main process. */ // NEW
import { createHash, randomBytes } from 'node:crypto'; // NEW
import { once } from 'node:events'; // NEW
import { createServer } from 'node:http'; // NEW

const sendScope = 'https://www.googleapis.com/auth/gmail.send'; // NEW
const routes = { // NEW
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', // NEW
    token: 'https://oauth2.googleapis.com/token', // NEW
    userInfo: 'https://openidconnect.googleapis.com/v1/userinfo', // NEW
    revoke: 'https://oauth2.googleapis.com/revoke', // NEW
    send: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send' // NEW
}; // NEW

/** Accept a single mailbox address without MIME syntax or header delimiters. */ // NEW
export function isMailAddress(value) { // NEW
    return typeof value === 'string' && value.length <= 254 && /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value) && !/\s/.test(value); // NEW
} // NEW

/** Build the fixed Trellis message with UTF-8 text and the exact reviewed invitation block. */ // NEW
function encodeMessage({ from, to, subject, body, attachment, block }) { // NEW
    if (!attachment) return Buffer.from(['From: ' + from, 'Reply-To: ' + from, 'To: ' + to, 'Subject: ' + subject, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(body, 'utf8').toString('base64')].join('\r\n')).toString('base64url'); // NEW: link invitations contain no setup attachment.
    const boundary = 'trellis-' + randomBytes(16).toString('hex'); // NEW
    const base64Lines = value => Buffer.from(value, 'utf8').toString('base64').match(/.{1,76}/g).join('\r\n'); // NEW
    const lines = [ // NEW
        'From: ' + from, 'Reply-To: ' + from, 'To: ' + to, 'Subject: ' + subject, // NEW
        'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="' + boundary + '"', '', // NEW
        '--' + boundary, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', base64Lines(body), // NEW
        '--' + boundary, 'Content-Type: application/octet-stream; name="' + attachment + '"', // NEW
        'Content-Disposition: attachment; filename="' + attachment + '"', 'Content-Transfer-Encoding: base64', '', base64Lines(block), // NEW
        '--' + boundary + '--', '' // NEW
    ]; // NEW
    return Buffer.from(lines.join('\r\n')).toString('base64url'); // NEW
} // NEW

/** Receive one state-verified callback on a random loopback port. */ // NEW
async function authorizeInBrowser({ clientId, openBrowser, signal }) { // NEW
    const verifier = randomBytes(48).toString('base64url'), state = randomBytes(32).toString('base64url'); // NEW
    let finish, fail, redirect, completed = false; // NEW
    const result = new Promise((resolve, reject) => { finish = resolve; fail = reject; }); // NEW
    void result.catch(() => {}); // NEW: the browser launch may still be pending when the callback expires.
    const server = createServer((request, response) => { // NEW
        const failRequest = () => { response.writeHead(400, { 'Cache-Control': 'no-store' }); response.end('Invalid Trellis callback.'); }; // NEW
        if (completed || !redirect || request.method !== 'GET' || !request.url.startsWith('/oauth/callback?') || request.headers.host !== new URL(redirect).host) return failRequest(); // CHANGE
        const target = new URL(request.url, redirect); // NEW
        if (target.pathname !== '/oauth/callback' || target.searchParams.get('state') !== state) return failRequest(); // NEW
        completed = true; // NEW
        const code = target.searchParams.get('code'); // NEW
        const declined = target.searchParams.has('error') || !code; // NEW
        response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); // NEW
        response.end(declined ? 'Gmail connection canceled. You can return to Trellis.' : 'Sign-in received. You can return to Trellis.', () => { // CHANGE
            if (declined) fail(new Error('Gmail connection was canceled or denied.')); else finish(code); // NEW
        }); // NEW
    }); // NEW
    const stop = () => fail(new Error('Gmail connection was canceled or timed out.')); // NEW
    const timeout = setTimeout(stop, 180000); // NEW
    signal.addEventListener('abort', stop, { once: true }); // NEW
    try { // NEW
        server.listen(0, '127.0.0.1'); // NEW
        await once(server, 'listening'); // NEW
        redirect = 'http://127.0.0.1:' + server.address().port + '/oauth/callback'; // NEW
        const url = new URL(routes.authorize); // NEW
        url.search = new URLSearchParams({ // NEW
            client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email ' + sendScope, // NEW
            state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', // NEW
            access_type: 'offline', prompt: 'consent select_account' // NEW
        }).toString(); // NEW
        if (signal.aborted) stop(); // NEW
        else void Promise.resolve().then(() => openBrowser(url.href)).catch(() => fail(new Error('Trellis could not open the browser for Gmail sign-in.'))); // NEW
        return { code: await result, redirect, verifier }; // NEW
    } finally { // NEW
        clearTimeout(timeout); signal.removeEventListener('abort', stop); // NEW
        server.close(); server.closeAllConnections(); // NEW
    } // NEW
} // NEW

/** Use only Google's fixed HTTPS endpoints, with bounded request times and sanitized errors. */ // NEW
export function createGmailTransport({ clientId, clientSecret, openBrowser, request = globalThis.fetch }) { // NEW
    function call(url, init = {}, signal) { // NEW
        const timeout = AbortSignal.timeout(15000); // NEW
        return request(url, { ...init, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout }); // NEW
    } // NEW
    async function tokens(fields, signal) { // NEW
        const body = new URLSearchParams({ client_id: clientId, ...fields }); // NEW
        if (clientSecret) body.set('client_secret', clientSecret); // NEW
        let response, data; // NEW
        try { response = await call(routes.token, { method: 'POST', body }, signal); data = await response.json(); } // NEW
        catch (_) { throw new Error('Trellis could not reach Gmail. Try again or use your mail app.'); } // NEW
        if (!response.ok || !data?.access_token || (data.scope && !data.scope.split(/\s+/).includes(sendScope))) { // NEW
            if (data?.error === 'invalid_grant' || data?.access_token && data.scope) throw Object.assign(new Error('Gmail authorization expired or lacks send permission. Reconnect Gmail.'), { code: 'GMAIL_RECONNECT' }); // NEW
            throw new Error('Google could not authorize Trellis to send mail. Check your account permissions.'); // NEW
        } // NEW
        return data; // NEW
    } // NEW
    async function connect(signal) { // NEW
        const { code, redirect, verifier } = await authorizeInBrowser({ clientId, openBrowser, signal }); // NEW
        const token = await tokens({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier }, signal); // NEW
        if (!token.refresh_token) throw new Error('Google did not grant remembered access. Reconnect Gmail and allow send access.'); // NEW
        let response, account; // NEW
        try { // NEW
            response = await call(routes.userInfo, { headers: { Authorization: 'Bearer ' + token.access_token } }, signal); // NEW
            account = await response.json(); // NEW
        } catch (_) { throw new Error('Trellis could not verify the Gmail address. Try connecting again.'); } // NEW
        if (!response.ok || account?.email_verified !== true || !isMailAddress(account.email)) throw new Error('Google did not return a verified email address for this account.'); // NEW
        return { email: account.email, refreshToken: token.refresh_token }; // NEW
    } // NEW
    async function refresh(refreshToken, signal) { // NEW
        const token = await tokens({ grant_type: 'refresh_token', refresh_token: refreshToken }, signal); // NEW
        return token.access_token; // NEW
    } // NEW
    async function send(token, message) { // NEW
        const body = JSON.stringify({ raw: encodeMessage(message) }); // NEW
        let response; // NEW
        try { response = await call(routes.send, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body }); } // NEW
        catch (_) { return { state: 'unknown' }; } // NEW: transport failure after submission can mean Gmail already accepted it.
        if (response.ok) return { state: 'sent' }; // NEW
        if (response.status >= 500 || response.status === 408) return { state: 'unknown' }; // NEW
        if (response.status === 401) return { state: 'reconnect' }; // NEW
        throw new Error('Gmail rejected the invitation. Check your account permissions or try again later.'); // NEW
    } // NEW
    async function revoke(refreshToken) { // NEW
        try { return (await call(routes.revoke, { method: 'POST', body: new URLSearchParams({ token: refreshToken }) })).ok; } // NEW
        catch (_) { return false; } // NEW
    } // NEW
    return { connect, refresh, send, revoke }; // NEW
} // NEW
