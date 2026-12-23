import { minor, reference, requireContribution as check } from './trellis-contribution-ledger.js';

function source(target, currency, value, label) {
    const total = minor(value, currency);
    if (!Number.isSafeInteger(total) || total <= 0) return null;
    return { key: reference([target.type, target.agreementId || target.seasonId, target.enrollmentId || '', currency]),
        target, category: target.type, currency, total, label: String(label).slice(0, 240) };
}
function seed(trade, identityId) {
    if (trade?.status !== 'completed' || !(trade.price?.amount > 0) || !trade.listingQuotes?.length ||
        !trade.listingQuotes.every(row => row.terms.kind === 'sale') || !trade.lines?.length) return null;
    const gardens = trade.partyGardens?.[identityId] || [];
    if (!trade.lines.every(line => gardens.some(g => g.diagramId === line.from.diagramId &&
        g.gardenId === line.from.gardenId && (g.pageId || '') === (line.from.pageId || '')))) return null;
    return source({ type: 'seeds', agreementId: trade.id }, trade.price.currency, trade.price.amount,
        trade.listingQuotes.map(q => q.name || q.id).join(', '));
}
function farmShares(result, seasonId, identityId) {
    if (!result?.owner || result.season?.owner && result.season.owner !== identityId) return [];
    const { season } = result;
    return Object.values(season.enrollments).filter(row => row.status === 'accepted').map(row => {
        // Later increases replace only their remaining pickups.
        const prices = new Map();
        for (const terms of [row, ...(row.changes || [])]) {
            for (const id of terms.quote.pickupIds) prices.set(id, terms.quote.perPickup);
        }
        const total = season.pickups.reduce((sum, p) => sum + (p.cancelled ? 0 : (prices.get(p.id) || 0)), 0);
        return source({ type: 'csa', seasonId, enrollmentId: row.id }, row.quote.currency, total,
            season.name + ' · ' + row.member);
    }).filter(Boolean);
}

export function contributionSources(exchange) {
    async function current(target, identityId) {
        let result;
        if (target?.type === 'seeds') {
            const { trades } = await exchange.list({ agreementId: target.agreementId });
            result = seed(trades?.find(row => row.id === target.agreementId), identityId);
        } else if (target?.type === 'csa') {
            const season = await exchange.csaRead({ seasonId: target.seasonId });
            result = farmShares(season, target.seasonId, identityId).find(s => s.target.enrollmentId === target.enrollmentId);
        }
        check(result, 'Reconnect to a completed seed sale or accepted farm share that you manage.');
        return result;
    }
    async function list(identityId) {
        const items = [];
        let incomplete = false;
        try {
            const overview = await exchange.list();
            if (overview.available === false) incomplete = true;
            for (const { id } of overview.agreements || []) {
                try {
                    const { trades } = await exchange.list({ agreementId: id });
                    const row = seed(trades?.[0], identityId);
                    if (row) items.push(row);
                } catch { incomplete = true; }
            }
        } catch { incomplete = true; }
        try {
            const result = await exchange.csaList();
            if (result.errors?.length) incomplete = true;
            for (const record of result.enrollments) items.push(...farmShares(record, record.seasonId, identityId));
        } catch { incomplete = true; }
        return { items, incomplete };
    }
    return { current, list };
}
