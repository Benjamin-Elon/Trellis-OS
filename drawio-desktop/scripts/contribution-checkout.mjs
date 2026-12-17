/** Standalone Stripe sandbox only. Run on loopback or behind a TLS reverse proxy. */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { checkoutIssue } from '../src/main/trellis-contribution-checkout.js';

// https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts
// These are settlement minimums in minor units. Stripe determines the equivalent
// minimum at checkout when conversion is required. Never estimate it from display FX.
const settlementMinimum = {
    USD: 50, AED: 200, ARS: 50, AUD: 50, BRL: 50, CAD: 50, CHF: 50, COP: 50,
    CZK: 1500, DKK: 250, EUR: 50, GBP: 30, HKD: 400, HUF: 17500, IDR: 50,
    ILS: 50, INR: 50, JPY: 50, KRW: 50, MXN: 1000, MYR: 200, NOK: 300, NZD: 50,
    PHP: 50, PLN: 200, RON: 200, RUB: 50, SEK: 300, SGD: 50, THB: 1000, ZAR: 50
};
const factor = code => ['ISK','UGX'].includes(code) ? 100 : 1;
function rules(account, spec) {
    const settlement = new Set([account.default_currency, ...(account.external_accounts?.data || [])
        .filter(a => a.object === 'bank_account' && a.default_for_currency).map(a => a.currency)]);
    const currencies = {};
    for (const value of spec.supported_payment_currencies) {
        const code = value.toUpperCase();
        ensure(/^[A-Z]{3}$/.test(code));
        // Never truncate a three-decimal amount or submit a different currency.
        if (['IQD', 'LYD'].includes(code)) continue;
        currencies[code] = {
            minimum: settlement.has(code.toLowerCase()) ? settlementMinimum[code] ?? null : null,
            increment: ['BHD','JOD','KWD','OMR','TND'].includes(code) ? 10 : 1,
            maximum: Math.floor(99999999 / factor(code))
        };
    }
    return currencies;
}

function ensure(condition) {
    if (!condition) throw Error('Invalid test checkout request.');
}
const hash = text => createHash('sha256').update(text).digest('hex');
const uuid = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
export function verified(body, signature, secret, now) {
    const parts = signature?.split(',') || [];
    const timestamp = parts.find(t => t.startsWith('t='))?.slice(2);
    ensure(/^\d+$/.test(timestamp) && Math.abs(now / 1000 - Number(timestamp)) <= 300);
    const digest = createHmac('sha256', secret).update(timestamp + '.').update(body).digest();
    ensure(parts.some(p => /^v1=[a-f0-9]{64}$/.test(p) && timingSafeEqual(digest, Buffer.from(p.slice(3), 'hex'))));
    return JSON.parse(body);
}

export function createContributionServer({ file, origin, key, webhook, request = fetch, clock = Date.now }) {
    ensure(key?.startsWith('sk_test_') && webhook?.startsWith('whsec_') && file);
    const endpoint = new URL(origin);
    ensure(endpoint.origin === origin && (endpoint.protocol === 'https:' || endpoint.hostname === '127.0.0.1'));
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE IF NOT EXISTS attempts (
        ref TEXT PRIMARY KEY, auth TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
        created INTEGER NOT NULL, session TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'pending')`);
    const get = ref => db.prepare('SELECT * FROM attempts WHERE ref=?').get(ref);
    async function stripe(path, options, ref) {
        const response = await request('https://api.stripe.com/v1' + path, {
            ...options, headers: { Authorization: 'Bearer ' + key, ...(ref ? { 'Idempotency-Key': 'trellis/' + ref } : {}) },
            redirect: 'error', signal: AbortSignal.timeout(10000)
        });
        if (ref && response.status === 400) {
            const { error } = await response.json();
            // Only a definite validation failure on creation can release a reservation.
            if (error?.type === 'invalid_request_error') {
                const reasons = { amount_too_small: 'minimum', amount_too_large: 'maximum', currency_not_supported: 'unsupported' };
                return { declined: reasons[error.code] || 'rejected' };
            }
        }
        ensure(response.ok);
        return response.json();
    }
    let cached, loading;
    async function currencies() {
        if (cached?.until > clock()) return cached.value;
        if (!loading) loading = (async () => {
            const account = await stripe('/account');
            ensure(/^[A-Z]{2}$/.test(account.country) && account.charges_enabled === true);
            const spec = await stripe('/country_specs/' + account.country);
            ensure(spec.id === account.country && Array.isArray(spec.supported_payment_currencies));
            const value = rules(account, spec);
            cached = { value, until: clock() + 300000 };
            return value;
        })().finally(() => { loading = null; });
        return loading;
    }
    function reconcile(row, session) {
        ensure(session.livemode === false && /^cs_test_[a-zA-Z0-9]+$/.test(session.id) &&
            session.mode === 'payment' && session.client_reference_id === row.ref &&
            session.amount_total === row.amount * factor(row.currency) && session.currency === row.currency.toLowerCase());
        const status = session.payment_status === 'paid' ? 'paid' : session.status === 'expired' ? 'expired' : 'pending';
        ensure(db.prepare(`UPDATE attempts SET session=?, status=CASE WHEN status='pending' THEN ? ELSE status END
            WHERE ref=? AND (session IS NULL OR session=?)`).run(session.id, status, row.ref, session.id).changes === 1);
        return session.url;
    }
    async function checkout({ reference, secret, amount, currency }) {
        ensure(uuid(reference) && uuid(secret) && typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) &&
            Number.isSafeInteger(amount) && amount > 0 && amount <= 99999999);
        // A changed country spec must never strand a previously issued session.
        if (!get(reference)) {
            const issue = checkoutIssue((await currencies())[currency], amount);
            db.prepare('INSERT OR IGNORE INTO attempts (ref,auth,amount,currency,created,status) VALUES (?,?,?,?,?,?)')
                .run(reference, hash(secret), amount, currency, clock(), issue || 'pending');
        }
        const row = get(reference);
        ensure(row.auth === hash(secret) && row.amount === amount && row.currency === currency);
        let url;
        if (row.status === 'pending') {
            if (row.session) url = reconcile(row, await stripe('/checkout/sessions/' + row.session));
            else {
                // Do not re-create an uncertain charge after Stripe's idempotency window.
                ensure(clock() - row.created < 23 * 3600000);
                const body = new URLSearchParams({
                    mode: 'payment', client_reference_id: reference, 'payment_method_types[0]': 'card',
                    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': currency.toLowerCase(),
                    'line_items[0][price_data][product_data][name]': 'TrellisOS voluntary contribution',
                    'line_items[0][price_data][unit_amount]': String(amount * factor(currency)),
                    'adaptive_pricing[enabled]': 'false',
                    success_url: origin + '/return', cancel_url: origin + '/return'
                });
                const session = await stripe('/checkout/sessions', { method: 'POST', body }, reference);
                if (session.declined) {
                    db.prepare("UPDATE attempts SET status=? WHERE ref=? AND session IS NULL AND status='pending'")
                        .run(session.declined, reference);
                } else url = reconcile(row, session);
            }
        }
        const { status } = get(reference);
        if (!['pending','expired','paid'].includes(status)) return { reference, amount, currency, status: 'expired', reason: status };
        return { reference, amount, currency, status, url: status === 'pending' ? url || null : null };
    }
    const server = createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        try {
            if (req.method === 'GET' && req.url === '/return') {
                res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
                return res.end('Return to Contributions in TrellisOS and select Check payment to verify your test checkout.');
            }
            if (req.method === 'GET' && req.url === '/currencies') {
                const result = await currencies();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ currencies: result }));
            }
            ensure(req.method === 'POST' && ['/checkout','/webhook'].includes(req.url));
            const chunks = [];
            let size = 0;
            for await (const part of req) {
                size += part.length;
                ensure(size <= (req.url === '/checkout' ? 2048 : 262144));
                chunks.push(part);
            }
            const body = Buffer.concat(chunks);
            let result = {};
            if (req.url === '/checkout') result = await checkout(JSON.parse(body));
            else {
                const event = verified(body, req.headers['stripe-signature'], webhook, clock());
                ensure(event.livemode === false);
                if (['checkout.session.completed','checkout.session.expired'].includes(event.type)) {
                    const session = event.data.object;
                    const row = uuid(session.client_reference_id) && get(session.client_reference_id);
                    if (row) reconcile(row, session);
                }
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result));
        } catch {
            res.writeHead(400);
            res.end('Test checkout was not verified.');
        }
    });
    server.once('close', () => db.close());
    return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const env = process.env;
    const server = createContributionServer({ file: env.TRELLIS_CHECKOUT_DB, origin: env.TRELLIS_CONTRIBUTION_ORIGIN,
        key: env.STRIPE_TEST_SECRET_KEY, webhook: env.STRIPE_TEST_WEBHOOK_SECRET });
    server.listen(Number(env.TRELLIS_CHECKOUT_PORT || 8791), '127.0.0.1');
}
