/** Seller-only accounting. Amounts are integer minor units, rates are basis points. */
import { createHash } from 'node:crypto';
import { checkoutIssue, checkoutMessages } from './trellis-contribution-checkout.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js';
const { currencyDigits } = globalThis.TrellisExchangeCore;

export function requireContribution(ok, message) {
    if (!ok) throw new Error(message);
}
const check = requireContribution;
export const reference = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const minor = (amount, currency) => {
    check(/^[A-Z]{3}$/.test(currency), 'Invalid currency.');
    const digits = currencyDigits(currency);
    // Decimal half-up, including ties such as 1.005 that are inexact in binary.
    const decimal = new Intl.NumberFormat('en', { useGrouping: false, minimumFractionDigits: digits,
        maximumFractionDigits: digits }).format(amount);
    return money(Number(decimal.replace('.', '')));
};
function money(value) {
    check(Number.isSafeInteger(value), 'Amount exceeds the supported range.');
    return value;
}
export function contribution(net, rate) {
    check(Number.isInteger(rate) && rate >= 0 && rate <= 1000 && rate % 10 === 0, 'Choose 0% to 10% in 0.1% steps.');
    return Number((BigInt(money(net)) * BigInt(rate) + 5000n) / 10000n);
}
export function period(at, timeZone) {
    const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(at);
    return ['year', 'month'].map(type => parts.find(p => p.type === type).value).join('-');
}
export function newLedger(writer) {
    return { writer, sequence: 0, head: '', at: 0, zone: null, rates: [], entries: [], attempts: [], deferred: [] };
}
export function outstanding(ledger, source) {
    const received = ledger.entries.reduce((sum, row) => sum + (source.key === row.source ? row.gross : 0), 0);
    return money(source.total - received);
}
export function statements(ledger, now) {
    if (!ledger.zone) return [];
    const month = period(Math.max(now, ledger.at), ledger.zone);
    const groups = new Map();
    for (const entry of ledger.entries) {
        const id = entry.month + '-' + entry.currency;
        if (!groups.has(id)) groups.set(id, { id, month: entry.month, currency: entry.currency, rows: [], gross: 0, fees: 0, net: 0, share: 0 });
        const group = groups.get(id);
        group.rows.push(entry);
        for (const key of ['gross', 'fees', 'net', 'share']) group[key] = money(group[key] + entry[key]);
    }
    const result = [...groups.values()].sort((a, b) => a.id.localeCompare(b.id));
    const credits = new Map();
    for (const group of result) {
        group.credit = credits.get(group.currency) || 0;
        group.amount = Math.max(0, money(group.share - group.credit));
        credits.set(group.currency, Math.max(0, group.credit - group.share));
        const attempt = ledger.attempts.find(a => a.status !== 'expired' && a.statements.includes(group.id));
        group.status = group.month === month ? 'current' : attempt?.status || (group.amount ? 'unpaid' : 'closed');
        group.deferred = ledger.deferred.includes(group.id);
        if (attempt) group.checkout = attempt.id;
    }
    return result.reverse();
}

/** Build an immutable journal event. Never accept a renderer-supplied rate for a receipt. */
export function decide(ledger, command, at, { source, zone, rule, devices, checkout } = {}) {
    check(Number.isSafeInteger(at) && at >= ledger.at, 'Check the desktop clock before continuing.');
    check(command.head === ledger.head, 'The contribution record changed. Refresh and review the current rate and amounts.');
    const { kind, id } = command;
    const event = { kind, id, at };
    if (kind === 'rate') {
        contribution(0, command.rate);
        check(ledger.rates.at(-1)?.rate !== command.rate, 'Choose a different rate.');
        event.zone = ledger.zone || zone;
        period(at, event.zone);
        return { ...event, rate: command.rate };
    }
    if (kind === 'transfer') {
        check(devices?.some(d => d.id === command.target && d.online && d.id !== ledger.writer), 'Choose another connected, approved desktop.');
        return { ...event, target: command.target };
    }
    check(ledger.zone, 'Choose a contribution rate first.');
    const month = period(at, ledger.zone);
    if (kind === 'sale') {
        check(source && source.key === command.source && source.total === command.expectedTotal, 'Review the latest agreement before confirming.');
        const gross = money(command.gross), fees = money(command.fees);
        check(gross > 0 && gross <= outstanding(ledger, source), 'The amount exceeds the remaining sale or has already been recorded.');
        check(fees >= 0 && fees <= gross, 'Fees must be between zero and the received amount.');
        const rate = ledger.rates.at(-1).rate, net = gross - fees;
        return { ...event, month, source: source.key, label: source.label, category: source.category,
            currency: source.currency, gross, fees, net, rate, share: contribution(net, rate) };
    }
    if (kind === 'adjust') {
        const original = ledger.entries.find(e => e.kind === 'sale' && e.id === command.sale);
        check(original, 'Choose a confirmed payment.');
        const { category, label, currency, rate, source } = original;
        const prior = ledger.entries.filter(e => e.sale === original.id);
        const left = key => prior.reduce((n, row) => n + row[key], original[key]);
        const gross = money(command.gross), fees = money(command.fees);
        check(gross > 0 && gross <= left('gross') && fees >= 0 && fees <= left('fees'), 'Review the remaining payment and returned fees.');
        const net = gross - fees;
        const kept = left('net') - net;
        // Recompute from the remaining net so successive partial refunds cannot create rounding credits.
        const share = contribution(Math.max(0, kept), rate) - left('share');
        check(net >= 0 && share <= 0, 'Returned fees cannot exceed the refund.');
        return { ...event, sale: original.id, month, source, category, label, currency, rate, gross: -gross, fees: -fees, net: -net, share };
    }
    if (kind === 'settle') {
        const pending = ledger.attempts.find(a => a.id === command.attempt && a.status === 'pending');
        check(pending && ['paid','expired'].includes(checkout?.status) && checkout.reference === pending.id &&
            checkout.currency === pending.currency && checkout.amount === pending.amount, 'Checkout does not match this contribution.');
        return { ...event, attempt: pending.id, status: checkout.status };
    }
    const list = statements(ledger, at);
    const selected = list.find(s => s.id === command.statement && s.status === 'unpaid');
    check(selected, 'Choose an unpaid statement.');
    if (kind === 'defer') return { ...event, statement: selected.id };
    check(kind === 'checkout', 'Unsupported contribution action.');
    const currency = selected.currency;
    const batch = command.combine ? list.filter(s => s.currency === currency && s.status === 'unpaid') : [selected];
    const amount = money(batch.reduce((sum, s) => sum + s.amount, 0));
    check(amount === command.amount && amount <= 99999999, 'Review the checkout total and currency minimum.');
    const issue = checkoutIssue(rule, amount);
    check(!issue, checkoutMessages[issue]);
    return { ...event, amount, currency, statements: batch.map(s => s.id) };
}
export function applyContribution(ledger, event, head) {
    switch (event.kind) {
    case 'rate': ledger.zone = event.zone; ledger.rates.push(event); break;
    case 'transfer': ledger.writer = event.target; break;
    case 'sale': case 'adjust': ledger.entries.push(event); break;
    case 'defer': ledger.deferred.push(event.statement); break;
    case 'checkout': ledger.attempts.push({ ...event, status: 'pending' }); break;
    case 'settle': Object.assign(ledger.attempts.find(a => a.id === event.attempt), { status: event.status, settledAt: event.at }); break;
    default: throw new Error('Unknown contribution record.');
    }
    ledger.sequence++;
    ledger.head = head;
    ledger.at = event.at;
    return ledger;
}
