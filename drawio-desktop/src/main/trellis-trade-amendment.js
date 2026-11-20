/** Source-local stock plans for the exact proposed revision of an accepted agreement. */ // CHANGE
import { canonical, digest } from './trellis-share-protocol.js'; // CHANGE
import { tradeTermsDigest } from './trellis-exchange-preparation.js'; // CHANGE
import { seedReservationId } from './trellis-seed-request.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // CHANGE

const sameGarden = (a, b) => a?.diagramId === b?.diagramId && (a?.pageId || '') === (b?.pageId || '') && a?.gardenId === b?.gardenId; // CHANGE
export const amendmentGardenKey = garden => canonical([garden.diagramId, garden.pageId || '', garden.gardenId]); // CHANGE

export function amendmentPlans(trade, gardens) { // CHANGE
    const amendment = trade.amendment, candidate = { ...trade, ...amendment.terms }, baseTermsDigest = tradeTermsDigest(trade), termsDigest = tradeTermsDigest(candidate); // CHANGE
    return gardens.map(({ garden }) => { // CHANGE
        const approved = trade.localApprovals?.[amendmentGardenKey(garden)]; // CHANGE
        if (!approved || approved.termsDigest !== baseTermsDigest) throw new Error('Both sources need current approval for the original terms.'); // CHANGE
        const commitments = candidate.lines.flatMap((line, index) => sameGarden(line.from, garden) ? [{ lineId: 'line-' + index, reservationId: seedReservationId(trade.id, digest(canonical([termsDigest, amendment.id])), index), line }] : []); // CHANGE
        return { agreementId: trade.id, garden, proposalId: amendment.id, baseTermsDigest, termsDigest, approvalId: approved.operationId, before: approved.commitments.slice().sort((a, b) => a.lineId.localeCompare(b.lineId, 'en')), after: commitments }; // CHANGE
    }); // CHANGE
} // CHANGE

/** Keep original coverage in place and reserve only positive growth by verified variety identity. */ // CHANGE
export function amendmentDeltas(plan) { // CHANGE
    const seedKey = globalThis.TrellisSeedsCore.key, totals = new Map(); // CHANGE
    for (const { line } of plan.before) totals.set(seedKey(line), (totals.get(seedKey(line)) || 0) - line.seeds); // CHANGE
    const choices = new Map(); // CHANGE
    for (const { line } of plan.after) { const key = seedKey(line); totals.set(key, (totals.get(key) || 0) + line.seeds); choices.set(key, line); } // CHANGE
    return [...choices].flatMap(([key, line]) => { // CHANGE
        const seeds = totals.get(key); // CHANGE
        return seeds > 0 ? [{ reservationId: 'amendment-delta-' + digest(canonical([plan.agreementId, plan.proposalId, plan.garden, key])), line: { ...line, seeds } }] : []; // CHANGE
    }); // CHANGE
} // CHANGE

/** Bind source retry identity without disclosing the source's complete stock or private terms. */ // CHANGE
export function amendmentCommandIdentity(command) { // CHANGE
    if (!command) return command; // CHANGE
    const { plan, planEnvelope, ...wire } = command, identity = command.kind === 'amendment' ? { ...wire, planDigest: wire.planDigest || digest(canonical(plan)) } : { ...command }; // CHANGE
    if (command.certificate) identity.certificate = { receipt: command.certificate.receipt }; // CHANGE: refreshed coordinator ancestry attests the same immutable accepted decision.
    return identity; // CHANGE
} // CHANGE

export function amendmentPermit(plan, kind) { // CHANGE
    const { garden, agreementId, proposalId, baseTermsDigest, termsDigest } = plan, planDigest = digest(canonical(plan)); // CHANGE
    return { garden, agreementId, proposalId, baseTermsDigest, termsDigest, planDigest, operationId: 'amendment-' + kind + '-' + planDigest, stage: kind }; // CHANGE
} // CHANGE
