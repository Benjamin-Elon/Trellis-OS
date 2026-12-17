/** Check every batch in original ledger units before reserving its statements. */
export function checkoutIssue(rule, amount) {
    if (!rule) return 'unsupported';
    if (amount < (rule.minimum ?? 1)) return 'minimum';
    if (amount > rule.maximum) return 'maximum';
    if (amount % rule.increment) return 'precision';
    return null;
}

export const checkoutMessages = {
    unsupported: 'This currency is unavailable for test checkout. Your statements remain unpaid.',
    minimum: 'The total is below the Stripe minimum. Combine unpaid statements in this currency or pay later.',
    maximum: 'The total exceeds the test checkout limit.',
    precision: 'Stripe cannot accept this exact total. Combine statements in this currency or pay later.',
    rejected: 'Stripe declined to create a test checkout. Your statements remain unpaid.'
};

export function contributionCheckout(origin, open) {
    if (!origin) return null;
    const url = new URL(origin);
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) ||
        url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('Invalid contribution service origin.');
    return {
        open,
        async currencies() {
            const response = await fetch(new URL('/currencies', url), {
                redirect: 'error', signal: AbortSignal.timeout(12000)
            });
            if (!response.ok) throw Error('Test checkout currencies are unavailable.');
            const { currencies } = await response.json();
            for (const [code, rule] of Object.entries(currencies)) {
                const positive = value => Number.isSafeInteger(value) && value > 0;
                if (!/^[A-Z]{3}$/.test(code) || !(rule.minimum === null || positive(rule.minimum)) ||
                    !positive(rule.increment) || !positive(rule.maximum)) throw Error('Invalid test checkout currency rules.');
            }
            return currencies;
        },
        async request({ id, amount, currency, secret }) {
            const response = await fetch(new URL('/checkout', url), {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reference: id, amount, currency, secret })
            }).catch(() => null);
            if (!response?.ok) throw Error('Test checkout could not be reached. Refresh and resume the same payment.');
            return response.json();
        }
    };
}
