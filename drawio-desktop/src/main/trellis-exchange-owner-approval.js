import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Owner-approved local inventory results advance agreements without preparing or compensating remote stock. */ // CHANGE
import { canonical, digest } from './trellis-share-protocol.js'; // CHANGE
import { requireExchangePositionProgress, verifyExchangeGardenReceipt, receiptInventoryCommand } from './trellis-exchange-evidence.js'; // CHANGE
import { tradeTermsDigest } from './trellis-exchange-preparation.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // CHANGE
const E = globalThis.TrellisExchangeCore; // CHANGE
const requireThat = (condition, message) => { if (!condition) throw Object.assign(new Error(message), { code: 'EXCHANGE_COMMAND_REJECTED' }); }; // CHANGE
const gardenKey = garden => canonical([garden.diagramId, garden.pageId || '', garden.gardenId]); // CHANGE

/** Verify what the recognized source accepted; current permissions and stock are exclusively that source's responsibility. */ // CHANGE
export function verifyOwnerApprovalResult(certificate, source, trade, identityId, originAnchor) { // CHANGE
    const { proposal, receipt } = verifyExchangeGardenReceipt(certificate, source.anchor), command = receiptInventoryCommand(certificate, proposal); // CHANGE
    requireThat(command?.kind === 'approve' && command.actorIdentityId === identityId && originAnchor && canonical(command.originAnchor) === canonical(originAnchor) && command.agreementId === trade.id && command.termsDigest === tradeTermsDigest(trade) && E.sameGarden(command.garden, source.garden), 'The accepted owner approval belongs to different terms, identity or garden.'); // CHANGE
    const expected = trade.lines.flatMap((line, index) => E.sameGarden(line.from, source.garden) ? [{ lineId: 'line-' + index, line }] : []); // CHANGE
    requireThat(Array.isArray(command.commitments) && command.commitments.length === expected.length && expected.every(row => command.commitments.some(commitment => commitment.lineId === row.lineId && canonical(commitment.line) === canonical(row.line))), 'The garden must approve and reserve every whole outgoing line.'); // CHANGE
    requireThat(new Set(command.commitments.map(row => row.reservationId)).size === command.commitments.length, 'Each outgoing line requires a distinct local reservation.'); // CHANGE
    return { garden: structuredClone(source.garden), identityId, operationId: receipt.id, termsDigest: command.termsDigest, position: { epoch: receipt.epoch, sequence: receipt.sequence }, commitments: structuredClone(command.commitments) }; // CHANGE
} // CHANGE

/** Accept independent source results in the existing agreement transaction; failures leave the owner's local reservations pending. */ // CHANGE
export function applyOwnerTradeApproval(snapshot, operation, actor, agreement, context) { // CHANGE
    const trade = snapshot.state.trades[agreement.id], party = operation.data.party || actor.identityId, approvals = operation.data.approvals; // CHANGE
    requireThat(trade && operation.target === trade.id && operation.kind === 'trade.accept' && Array.isArray(approvals) && approvals.length > 0 && approvals.length <= 128 && Object.keys(operation.data).every(key => ['party', 'approvals'].includes(key)), 'Choose the accepted local garden approval results.'); // CHANGE
    requireThat(trade.parties.every(side => Array.isArray(trade.partyGardens?.[side]) && trade.partyGardens[side].length > 0) && Object.keys(trade.partyGardens).every(side => trade.parties.includes(side)), 'Review and bind each trade side to its garden sources before using owner approvals.'); // CHANGE
    const represented = trade.parties.flatMap(side => trade.partyGardens[side]); // CHANGE
    requireThat(represented.length === agreement.gardens.length && new Set(represented.map(gardenKey)).size === represented.length && agreement.gardens.every(source => represented.some(garden => E.sameGarden(garden, source.garden))), 'Each accepted agreement garden must belong to exactly one trade side.'); // CHANGE
    const gardens = trade.partyGardens[party]; // CHANGE
    requireThat(gardens?.length && approvals.length === gardens.length, 'Approve every garden represented by this trade side.'); // CHANGE
    const results = approvals.map(row => { // CHANGE
        const source = agreement.gardens.find(source => E.sameGarden(source.garden, row.garden)); // CHANGE
        requireThat(source && gardens.some(garden => E.sameGarden(garden, source.garden)) && actor.gardens.some(garden => E.sameGarden(garden, source.garden)), "A result cannot approve another owner's garden."); // CHANGE
        return verifyOwnerApprovalResult(row.certificate, source, trade, actor.identityId, agreement.originAnchor); // CHANGE
    }); // CHANGE
    requireThat(new Set(results.map(row => gardenKey(row.garden))).size === gardens.length, 'Approve each garden once.'); // CHANGE
    let state = E.apply(snapshot.state, { ...operation, data: { party } }, { ...context, identityId: actor.identityId, ownerApprovalVerified: () => true, canRepresent: (_trade, represented) => represented === party }); // CHANGE
    const next = state.trades[trade.id]; next.inventoryModel = 'owner'; next.localApprovals ||= {}; // CHANGE
    for (const result of results) next.localApprovals[gardenKey(result.garden)] = result; // CHANGE
    const terms = tradeTermsDigest(next), required = agreement.gardens.map(source => source.garden); // CHANGE
    if (state.trades[trade.id].status === 'awaiting-validation' && next.parties.every(side => next.approvals.includes(side)) && required.every(garden => next.localApprovals[gardenKey(garden)]?.termsDigest === terms)) { // CHANGE
        state = E.apply(state, { id: 'owner-commit-' + digest(canonical([trade.id, terms, next.localApprovals])), kind: 'trade.commit', target: trade.id, data: {}, at: operation.at }, { ...context, identityId: actor.identityId, reservationsVerified: () => true }); // CHANGE
    } // CHANGE
    return { ...snapshot, state, trade: state.trades[trade.id] }; // CHANGE
} // CHANGE

/** Reconcile independent accepted source reports; unknown reports can never manufacture resumption. */ // CHANGE
export function ownerCoverageDecision(trade, agreement, reports) { // CHANGE
    const termsDigest = tradeTermsDigest(trade), facts = { ...(trade.sourceCoverage || {}) }; // CHANGE
    for (const report of reports) { // CHANGE
        const allowed = agreement.gardens.filter(source => source.anchor.shareId === report.shareId); // CHANGE
        for (const row of report.coverage.sources) { // CHANGE
            requireThat(allowed.some(source => E.sameGarden(source.garden, row.garden)) && Array.isArray(row.terms), 'A source report cannot change another garden coverage.'); // CHANGE
            const approved = trade.localApprovals?.[gardenKey(row.garden)], position = report.coverage.position; // CHANGE
            if (approved?.position.epoch === position.epoch && approved.position.sequence > position.sequence) continue; // CHANGE: an older policy head cannot invalidate a later accepted owner approval.
            const previous = facts[gardenKey(row.garden)]; // CHANGE
            if (previous?.position) { try { requireExchangePositionProgress(previous.position, report.evidence, allowed.find(source => E.sameGarden(source.garden, row.garden)).anchor); } catch (_) { continue; } } // CHANGE: delayed or predecessor reports cannot undo an accepted coverage decision after restart.
            const term = row.terms.find(term => term.termsDigest === termsDigest); // CHANGE
            const fact = { termsDigest, ownerIdentityId: term?.ownerIdentityId || null, authorityValid: term?.authorityValid === true, lines: (term?.lines || []).map(line => ({ lineId: line.lineId, covered: line.covered === true })) }; // CHANGE
            const { position: previousPosition, ...previousFact } = previous || {}; // CHANGE
            facts[gardenKey(row.garden)] = canonical(previousFact) === canonical(fact) ? previous : { ...fact, position: { ...position, deviceId: projectAuthorityRecord(report.evidence.payload.coordination).payload.deviceId } }; // CHANGE: record a verified floor only when coverage changes, avoiding writes for unrelated source edits.
        } // CHANGE
    } // CHANGE
    let unknown = false, authority = false; const affected = new Set(); // CHANGE
    for (const source of agreement.gardens) { // CHANGE
        const fact = facts[gardenKey(source.garden)], approved = trade.localApprovals?.[gardenKey(source.garden)]; // CHANGE
        if (!fact || fact.termsDigest !== termsDigest) { unknown = true; continue; } // CHANGE
        if (!fact.authorityValid || !approved || fact.ownerIdentityId !== approved.identityId) authority = true; // CHANGE
        trade.lines.forEach((line, index) => { if (!trade.handovers.includes(index) && E.sameGarden(line.from, source.garden) && !fact.lines.some(row => row.lineId === 'line-' + index && row.covered)) affected.add(index); }); // CHANGE
    } // CHANGE
    if (authority) trade.lines.forEach((_line, index) => { if (!trade.handovers.includes(index)) affected.add(index); }); // CHANGE
    return { facts, known: !unknown, affectedLines: [...affected].sort((left, right) => left - right), reason: authority ? 'authority' : 'garden-work' }; // CHANGE
} // CHANGE
