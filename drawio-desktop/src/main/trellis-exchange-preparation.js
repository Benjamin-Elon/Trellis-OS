import { gardenKey } from './trellis-garden-reference.js';
/** Cross-garden preparation advances accepted encrypted heads, using the existing garden receipts for every effect. */ // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { verifyExchangeGardenReceipt, verifySourceApproval, verifySourceInventory } from './trellis-exchange-evidence.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // NEW
const E = globalThis.TrellisExchangeCore; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW
const operationId = value => 'exchange-preparation-' + digest(canonical(value)); // NEW

/** Lifecycle, messages and delivery progress never change the approved seed and financial terms. */ // NEW
export function tradeTermsDigest(trade) { // NEW
    return digest(canonical({ id: trade.id, parties: trade.parties, partyGardens: trade.partyGardens, lines: trade.lines, price: trade.price || null, substitutions: trade.substitutions || [], communityId: trade.communityId || null, offerId: trade.offerId || null, ...(trade.listingQuotes ? { listingQuotes: trade.listingQuotes } : {}), wantId: trade.wantId || null, ...(trade.wantedLines ? { wantedLines: trade.wantedLines } : {}), ...(trade.fulfillment ? { fulfillment: trade.fulfillment } : {}), pickup: trade.pickup || null })); // NEW
} // NEW

function sourceExpectation(snapshot, binding, position) { // NEW
    return { anchor: binding.anchor, garden: binding.garden, originAnchor: snapshot.originAnchor, agreementId: snapshot.trade.id, termsDigest: tradeTermsDigest(snapshot.trade), position }; // NEW
} // NEW

function accounting(preparation) { // NEW
    const rows = preparation.sources.flatMap(source => source.commitments.map(commitment => ({ reservationId: commitment.reservationId, lineId: commitment.lineId, approvalId: source.approvalId, approvalDigest: source.approvalDigest, agreementId: preparation.agreementId, termsDigest: preparation.termsDigest, garden: source.garden }))); // NEW
    return ['recovering', 'recovered'].includes(preparation.phase) ? { release: rows.map(({ reservationId, agreementId, termsDigest, garden }) => ({ reservationId, agreementId, termsDigest, garden })) } : { prepare: rows }; // NEW
} // NEW

/** Each source group binds one represented side to that garden's original accepted approval. */ // NEW
function approvalFor(snapshot, binding, inspection) { // NEW
    const expected = sourceExpectation(snapshot, binding, inspection.position); // NEW
    const verified = verifySourceApproval({ receipt: inspection.approvalReceipt, gardenEvidence: inspection.gardenEvidence }, expected), approval = verified.approval; // NEW
    requireThat(approval.id === binding.approvalId && approval.principalIdentityId === snapshot.trade.approvalActors?.[binding.party], 'The source approval does not match this side\'s accepted representative.'); // NEW
    const outgoing = snapshot.trade.lines.flatMap((line, index) => gardenKey(line.from) === gardenKey(binding.garden) ? [{ lineId: 'line-' + index, line }] : []); // NEW
    requireThat(outgoing.length === approval.commitments.length && outgoing.every(line => approval.commitments.some(commitment => line.lineId === commitment.lineId && same(line.line, commitment.line))), 'Each whole outgoing trade line needs its exact accepted source approval.'); // NEW
    return verified; // NEW
} // NEW

/**
 * `origin` reads/commits the existing encrypted garden head and exports its exact accepted receipt. // NEW
 * `sources` uses authenticated live channels to inspect current evidence, look up exact IDs and submit internal commands. // NEW
 * A commit callback runs inside the originating garden queue. These interfaces are main-process only. // NEW
 * No command is queued offline, and this orchestrator owns no files, event log, replay or stock model. // NEW
 */ // NEW
export function createTradePreparation({ origin, sources, now = Date.now }) { // NEW
    let queue = Promise.resolve(); // NEW
    const serialized = operation => { const next = queue.then(operation); queue = next.catch(() => {}); return next; }; // NEW
    async function read(agreementId) { // NEW
        safeId(agreementId); const snapshot = await origin.read(agreementId); // NEW
        requireThat(snapshot?.trade?.id === agreementId && snapshot.state?.trades?.[agreementId] && same(snapshot.trade, snapshot.state.trades[agreementId]) && snapshot.originAnchor && snapshot.position, 'The accepted originating agreement is unavailable.'); // NEW
        return snapshot; // NEW
    } // NEW
    async function update(snapshot, tag, change) { // NEW
        const before = digest(canonical(snapshot.preparation || null)), termsDigest = tradeTermsDigest(snapshot.trade); // NEW
        const id = operationId([snapshot.trade.id, termsDigest, before, snapshot.position, tag]), requestHash = digest(canonical({ agreementId: snapshot.trade.id, termsDigest, before, position: snapshot.position, tag })); // CHANGE: a definitively unaccepted stale garden snapshot cannot trap later recovery behind its immutable signed intent.
        return origin.commit(snapshot.trade.id, id, requestHash, current => { // NEW
            requireThat(tradeTermsDigest(current.trade) === termsDigest && digest(canonical(current.preparation || null)) === before, 'The originating preparation changed; refresh its durable outcome.'); // NEW
            const next = change(structuredClone(current), id); next.accounting = accounting(next.preparation); return next; // NEW
        }); // NEW
    } // NEW
    async function begin(agreementId, bindings) { // NEW
        const snapshot = await read(agreementId), trade = snapshot.trade; // NEW
        requireThat(trade.status === 'awaiting-validation' && !trade.handovers?.length && trade.parties.every(party => trade.approvals.includes(party)), 'Both sides must approve these unchanged terms before preparation.'); // NEW
        if (snapshot.preparation && snapshot.preparation.phase !== 'recovered') { // NEW
            requireThat(snapshot.preparation.termsDigest === tradeTermsDigest(trade) && same(snapshot.preparation.sources.map(({ party, garden, anchor, approvalId }) => ({ party, garden, anchor, approvalId })), bindings), 'An active preparation cannot replace its approved source bindings.'); return snapshot; // NEW
        } // NEW
        requireThat(Array.isArray(bindings) && bindings.length >= 2 && bindings.length <= 128 && new Set(bindings.map(binding => gardenKey(binding.garden))).size === bindings.length, 'Choose distinct approved gardens for both trade sides.'); // NEW
        requireThat(bindings.every(binding => Object.keys(binding).every(key => ['party', 'anchor', 'garden', 'approvalId'].includes(key)) && trade.parties.includes(binding.party) && trade.partyGardens?.[binding.party]?.some(garden => gardenKey(garden) === gardenKey(binding.garden))) && trade.parties.every(party => bindings.some(binding => binding.party === party)) && trade.lines.every(line => [line.from, line.to].every(garden => bindings.some(binding => gardenKey(binding.garden) === gardenKey(garden)))), 'Each source and receiving garden needs its represented side\'s approval.'); // NEW
        const groups = []; // NEW
        for (const binding of bindings) { // NEW
            const inspection = await sources.inspect(binding), verified = approvalFor(snapshot, binding, inspection); // NEW
            groups.push({ ...structuredClone(binding), approvalDigest: verified.approvalDigest, commitments: verified.approval.commitments, steps: verified.approval.commitments.map(commitment => ({ lineId: commitment.lineId, reservationId: commitment.reservationId, status: 'pending', delivery: 'unsubmitted' })) }); // NEW
        } // NEW
        const preparation = { version: 1, agreementId, termsDigest: tradeTermsDigest(trade), generation: (snapshot.preparation?.generation || 0) + 1, phase: 'preparing', sources: groups }; // NEW
        return update(snapshot, ['begin', bindings], (current, id) => ({ ...current, preparation: { ...preparation, prepareOriginId: id } })); // NEW
    } // NEW
    function maintenance(snapshot, source, step, releasing) { // NEW
        return { kind: releasing ? 'release' : 'prepare', garden: source.garden, agreementId: snapshot.trade.id, termsDigest: snapshot.preparation.termsDigest, approvalId: source.approvalId, lineId: step.lineId, reservationId: step.reservationId, certificate: snapshot.preparation[releasing ? 'releaseCertificate' : 'prepareCertificate'] }; // NEW
    } // NEW
    function sourceOperation(snapshot, source, step, releasing) { // NEW
        return operationId([snapshot.trade.id, snapshot.preparation.termsDigest, snapshot.preparation.generation, gardenKey(source.garden), step.reservationId, releasing ? 'release' : 'prepare']); // NEW
    } // NEW
    function acceptedSource(result, source, command, id) { // NEW
        const verified = verifyExchangeGardenReceipt(result.certificate, source.anchor), proposal = verified.proposal; // NEW
        requireThat(proposal.id === id && proposal.kind === 'inventory-maintenance' && proposal.userId === 'coordination' && proposal.deviceId === verified.receipt.deviceId && verifyRecord(verified.receipt.proposal, verified.coordinatorPublicKey) && same(proposal.maintenance, command), 'The source receipt belongs to a different immutable preparation command.'); // NEW
        return verified.receipt; // NEW
    } // NEW
    async function recover(snapshot, reason) { // NEW
        return update(snapshot, ['recover', reason], (current, id) => { current.preparation.phase = 'recovering'; current.preparation.failure = reason; current.preparation.releaseOriginId = id; return current; }); // NEW
    } // NEW
    async function rememberCertificate(snapshot, releasing) { // NEW
        const field = releasing ? 'releaseCertificate' : 'prepareCertificate', originId = snapshot.preparation[releasing ? 'releaseOriginId' : 'prepareOriginId']; // NEW
        const certificate = await origin.certificate(originId), verified = verifyExchangeGardenReceipt(certificate, snapshot.originAnchor); // NEW
        requireThat(verified.receipt.id === originId && verified.proposal.kind === 'exchange-record', 'The originating preparation receipt is unavailable.'); // NEW
        return update(snapshot, ['certificate', releasing ? 'release' : 'prepare', digest(canonical(certificate))], current => { current.preparation[field] = structuredClone(certificate); return current; }); // NEW: freeze the exact certificate before source delivery; succession cannot alter a retry payload.
    } // NEW
    async function recordStep(snapshot, sourceIndex, stepIndex, values) { // NEW
        if (Object.entries(values).every(([key, value]) => same(snapshot.preparation.sources[sourceIndex].steps[stepIndex][key], value))) return snapshot; // NEW: an unavailable or unresolved source cannot create an accepted write on every poll.
        return update(snapshot, ['source', sourceIndex, stepIndex, values], current => { Object.assign(current.preparation.sources[sourceIndex].steps[stepIndex], values); return current; }); // NEW
    } // NEW
    async function sourceStep(snapshot, sourceIndex, stepIndex, releasing) { // NEW
        const source = snapshot.preparation.sources[sourceIndex], step = source.steps[stepIndex], command = maintenance(snapshot, source, step, releasing), id = sourceOperation(snapshot, source, step, releasing); // NEW
        let outcome = await sources.lookup(source, id); // NEW
        if (outcome.state === 'pending') return snapshot; // NEW: never retry or advance cleanup past an unresolved exact outcome.
        if (releasing) { // NEW
            const preparing = await sources.lookup(source, sourceOperation(snapshot, source, step, false)); // NEW
            if (preparing.state === 'pending') return snapshot; // NEW
            requireThat(['accepted', 'unknown', 'rejected'].includes(preparing.state), 'Resolve the exact preparation outcome before compensation.'); // NEW
            if (preparing.state === 'accepted') acceptedSource(preparing, source, maintenance(snapshot, source, step, false), sourceOperation(snapshot, source, step, false)); // NEW
        } // NEW
        if (outcome.state === 'unknown') { // NEW
            try { outcome = await sources.command(source, command, id); } // NEW
            catch (_) { return recordStep(snapshot, sourceIndex, stepIndex, { delivery: 'uncertain', reason: 'Resolve the exact source operation before retrying.' }); } // NEW
        } // NEW
        if (outcome.state === 'pending') return recordStep(snapshot, sourceIndex, stepIndex, { delivery: 'uncertain', reason: 'Waiting for the durable source outcome.' }); // NEW
        if (outcome.state === 'rejected') { // NEW
            if (releasing) return recordStep(snapshot, sourceIndex, stepIndex, { delivery: 'rejected', reason: outcome.reason || 'Source cleanup requires resolution.' }); // NEW: a physical transfer or unreachable cleanup must remain visible, never reported as recovered.
            return recover(snapshot, outcome.reason || 'A source garden could not prepare this trade.'); // NEW
        } // NEW
        requireThat(outcome.state === 'accepted', 'The source returned no durable inventory outcome.'); // NEW
        const receipt = acceptedSource(outcome, source, command, id); // NEW
        return recordStep(snapshot, sourceIndex, stepIndex, { status: releasing ? 'released' : 'reserved', delivery: 'accepted', receiptId: receipt.id, acceptedPosition: { epoch: receipt.epoch, sequence: receipt.sequence }, reason: null }); // NEW
    } // NEW
    async function finish(snapshot) { // NEW
        for (const source of snapshot.preparation.sources) { // NEW
            const inspection = await sources.inspect(source); // NEW: transport failure does not imply authoritative rejection and must remain pending.
            try { // NEW
                const verified = approvalFor(snapshot, source, inspection); // NEW
                requireThat(verified.approvalDigest === source.approvalDigest, 'The accepted source approval changed during preparation.'); // NEW
                const obligations = source.commitments.map(commitment => ({ ...commitment, approvalId: source.approvalId, approvalDigest: source.approvalDigest })); // NEW
                const current = verifySourceInventory({ record: inspection.inventoryRecord, gardenEvidence: inspection.gardenEvidence }, { ...sourceExpectation(snapshot, source, inspection.position), obligations }); // NEW
                requireThat(obligations.every(obligation => current.reservations.find(row => row.reservationId === obligation.reservationId)?.status === 'reserved'), 'Garden work or authority changes prevented complete source coverage.'); // NEW
            } catch (error) { return recover(snapshot, error.message); } // NEW
        } // NEW
        try { E.apply(snapshot.state, { id: operationId(['validate', snapshot.trade.id, snapshot.preparation.generation]), at: now(), kind: 'trade.commit', target: snapshot.trade.id, data: {} }, { identityId: 'coordination', reservationsVerified: () => true }); } // NEW
        catch (error) { return recover(snapshot, error.message); } // NEW: a competing wanted-capacity decision must clean up provisional reservations before retrying acceptance.
        return update(snapshot, ['accept'], (current, id) => { // NEW
            const state = E.apply(current.state, { id, at: now(), kind: 'trade.commit', target: current.trade.id, data: {} }, { identityId: 'coordination', reservationsVerified: () => true, acceptedOrder: current.position.sequence + 1 }); // NEW
            return { ...current, state, trade: state.trades[current.trade.id], preparation: { ...current.preparation, phase: 'accepted' } }; // NEW
        }); // NEW
    } // NEW
    async function advance(agreementId) { // NEW
        const snapshot = await read(agreementId), preparation = snapshot.preparation; // NEW
        requireThat(preparation && preparation.termsDigest === tradeTermsDigest(snapshot.trade), 'Choose the accepted unchanged trade preparation.'); // NEW
        if (['accepted', 'recovered'].includes(preparation.phase)) return snapshot; // NEW
        const releasing = preparation.phase === 'recovering'; requireThat(releasing || preparation.phase === 'preparing', 'Unsupported trade preparation phase.'); // NEW
        if (!preparation[releasing ? 'releaseCertificate' : 'prepareCertificate']) return rememberCertificate(snapshot, releasing); // NEW
        for (let sourceIndex = 0; sourceIndex < preparation.sources.length; sourceIndex++) { // NEW
            const steps = preparation.sources[sourceIndex].steps; // NEW
            for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) if (steps[stepIndex].status !== (releasing ? 'released' : 'reserved')) return sourceStep(snapshot, sourceIndex, stepIndex, releasing); // NEW
        } // NEW
        if (releasing) return update(snapshot, ['recovered'], current => { current.preparation.phase = 'recovered'; return current; }); // NEW
        return finish(snapshot); // NEW
    } // NEW
    /** Source acceptance decides garden-first coverage. This projection preserves terms, transfer permanence and the origin's acceptance order. */ // NEW
    async function revalidate(agreementId) { // NEW
        const snapshot = await read(agreementId), trade = snapshot.trade; // NEW
        requireThat(snapshot.preparation?.phase === 'accepted' && snapshot.preparation.termsDigest === tradeTermsDigest(trade) && ['accepted', 'paused', 'handing-over'].includes(trade.status), 'Choose an accepted unchanged trade for current coverage.'); // NEW
        const affected = new Set(); let authorityLost = false; // NEW
        for (const source of snapshot.preparation.sources) { // NEW
            const inspection = await sources.inspect(source), obligations = source.commitments.map(commitment => ({ ...commitment, approvalId: source.approvalId, approvalDigest: source.approvalDigest })); // NEW
            const coverage = verifySourceInventory({ record: inspection.inventoryRecord, gardenEvidence: inspection.gardenEvidence }, { ...sourceExpectation(snapshot, source, inspection.position), obligations }); // NEW
            try { const verified = approvalFor(snapshot, source, inspection); requireThat(verified.approvalDigest === source.approvalDigest, 'An accepted source approval changed its immutable contents.'); } // NEW
            catch (error) { if (error.code !== 'EXCHANGE_SOURCE_AUTHORITY_CHANGED') throw error; authorityLost = true; } // NEW
            for (const obligation of obligations) { // NEW
                const index = trade.lines.findIndex((line, index) => obligation.lineId === 'line-' + index && same(line, obligation.line)); // NEW
                requireThat(index >= 0, 'Source coverage changed its approved agreement line.'); // NEW
                if (!trade.handovers.includes(index) && coverage.reservations.find(row => row.reservationId === obligation.reservationId).status !== 'reserved') affected.add(index); // NEW
            } // NEW
        } // NEW
        if (authorityLost) trade.lines.forEach((_, index) => { if (!trade.handovers.includes(index)) affected.add(index); }); // NEW: receiving-only approval must also remain current before any further handover.
        const affectedLines = [...affected].sort((left, right) => left - right); // NEW
        const reason = authorityLost ? 'authority' : 'garden-work', authorityReason = 'A seed-trading approval is no longer authorized. A current garden representative must approve again.'; // NEW
        if (same(trade.affectedLines || [], affectedLines) && (trade.status === 'paused') === (affectedLines.length > 0) && (!affectedLines.length || (trade.pauseReason === authorityReason) === authorityLost)) return snapshot; // NEW: repeated unchanged coverage never grows accepted history.
        return update(snapshot, ['coverage', affectedLines, reason], (current, id) => { // CHANGE
            requireThat(current.trade.status === trade.status && same(current.trade.handovers, trade.handovers), 'Trade fulfillment changed while current coverage was being checked.'); // NEW
            const state = E.apply(current.state, { id, at: now(), kind: 'trade.coverage', target: agreementId, data: { affectedLines, reason } }, { identityId: 'coordination', coverageVerified: () => true }); // CHANGE
            return { ...current, state, trade: state.trades[agreementId] }; // NEW
        }); // NEW
    } // NEW
    return { begin: (agreementId, bindings) => { const captured = structuredClone(bindings); return serialized(() => begin(agreementId, captured)); }, advance: agreementId => serialized(() => advance(agreementId)), revalidate: agreementId => serialized(() => revalidate(agreementId)) }; // CHANGE
} // NEW
