import { randomUUID } from 'node:crypto';
import { applyContribution, decide, minor, newLedger, outstanding, reference, statements } from './trellis-contribution-ledger.js';
import { trades } from './trellis-development-trades.js';
import { requireThat } from './trellis-development-gardens.js';

const rule = { minimum: 1, increment: 1, maximum: 99999999 };
function sources(state) {
    const rows = [];
    for (const t of trades(state)) {
        if (t.status !== 'completed' || !(t.price?.amount > 0) || !t.partyGardens[state.identityId].some(g => g.diagramId === t.lines[0].from.diagramId)) continue;
        rows.push({ category: 'seeds', currency: t.price.currency, label: t.lines[0].name + ' · ' + t.name,
            total: minor(t.price.amount, t.price.currency), target: { type: 'seeds', agreementId: t.id } });
    }
    for (const s of state.seasons.filter(s => s.owner === state.identityId)) {
        for (const row of Object.values(s.enrollments).filter(r => r.status === 'accepted')) {
            rows.push({ category: 'csa', currency: s.currency, label: s.name, total: minor(row.quote.total, s.currency),
                target: { type: 'csa', seasonId: s.id, enrollmentId: row.id } });
        }
    }
    return rows.map(row => ({ ...row, key: reference(row.target) }));
}

function commit(state, cmd, at) {
    const ledger = state.ledger, source = sources(state).find(s => s.key === cmd.source);
    const event = decide(ledger, cmd, at, { source, rule, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    applyContribution(ledger, event, reference([ledger.head, event]));
    if (event.kind === 'checkout') {
        const settled = decide(ledger, { kind: 'settle', attempt: event.id, head: ledger.head, id: randomUUID() }, at,
            { checkout: { status: 'paid', reference: event.id, currency: event.currency, amount: event.amount } });
        applyContribution(ledger, settled, reference([ledger.head, settled]));
    }
}
export function seedContributions(state) {
    const l = state.ledger = newLedger('local');
    const start = state.created - 40 * 86400000;
    commit(state, { kind: 'rate', id: randomUUID(), head: l.head, rate: 300 }, start);
    for (const [i, s] of sources(state).slice(-2).entries()) commit(state, { kind: 'sale', head: l.head, id: randomUUID(), source: s.key,
        expectedTotal: s.total, gross: Math.floor(s.total / 2), fees: 100 }, i ? state.created : start);
}
export function contributions(state, method, input) {
    const l = state.ledger;
    if (method === 'command') {
        requireThat(['rate','sale','adjust','defer','checkout'].includes(input.command.kind), 'Choose a statement or payment action.');
        commit(state, input.command, Date.now());
        return { state: 'accepted', message: input.command.kind === 'checkout' ? 'Recorded locally. No money was transferred.' : '' };
    }
    const sales = sources(state).filter(row => !input.target || Object.entries(input.target).every(([k,v]) => row.target[k] === v))
        .map(row => ({ ...row, remaining: outstanding(l, row) })).filter(row => row.remaining > 0);
    return { currency: 'USD', online: true, local: true, writer: l.writer, updated: l.at, devices: [{ id: l.writer, name: 'This desktop', online: true }],
        head: l.head, zone: l.zone, rates: l.rates, statements: statements(l, Date.now()), payments: l.attempts, sales, currencies: { USD: rule } };
}
