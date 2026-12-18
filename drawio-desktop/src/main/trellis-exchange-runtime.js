import { proofInputReferences } from './trellis-proof-input.js'; // NEW
import { cloneGardenEvidence, prepareGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW
import { communityFactsFromSelected } from './trellis-community-facts.js'; // NEW
import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Application-owned private source serving and agreement delivery run independently of community polling. */ // NEW
import path from 'node:path'; // NEW
import fs from 'node:fs/promises'; // NEW
import { AsyncLocalStorage } from 'node:async_hooks'; // NEW
import { canonical, digest, makeId, safeId, verifyRecord, SYNC_PROTOCOL } from './trellis-share-protocol.js'; // CHANGE
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { createExchangeRegistrations, cloneExchangeRegistration } from './trellis-exchange-registration.js'; // NEW
import { createExchangeSourcePort } from './trellis-exchange-source-port.js'; // NEW
import { createExchangeSourceService } from './trellis-exchange-source-service.js'; // NEW
import { createSeedChannelPolicy, verifySeedChannelPolicy, exchangeAgreementScope, seedChannelMembers } from './trellis-exchange-channel-policy.js'; // CHANGE
import { publishActivityViews } from './trellis-exchange-activity-transport.js'; // NEW
import { createExchangeOrigin } from './trellis-exchange-origin.js'; // NEW
import { createExchangeChannelOwner, exchangeIntentKey } from './trellis-exchange-channel-owner.js'; // CHANGE
import { applyOwnerTradeApproval, ownerCoverageDecision, verifyOwnerApprovalResult } from './trellis-exchange-owner-approval.js'; // CHANGE
import { requireExchangeAuthorityProgress, verifyExchangeCoordinatorEndpoint, verifyExchangeGardenReceipt, receiptInventoryCommand } from './trellis-exchange-evidence.js'; // CHANGE
import { amendmentCommandIdentity, amendmentGardenKey, amendmentPermit, amendmentPlans } from './trellis-trade-amendment.js'; // CHANGE
import { createTradePreparation, tradeTermsDigest } from './trellis-exchange-preparation.js'; // NEW
import { prepareSeedRequest, seedRequestApprovalId, seedRequestId, seedReservationId } from './trellis-seed-request.js'; // CHANGE
import { exchangeScope } from './trellis-exchange-discovery.js'; // CHANGE
import { verifyGardenEvidence } from './trellis-community-protocol.js'; // CHANGE
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // NEW
const E = globalThis.TrellisExchangeCore; // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW

/** All callbacks are trusted application services; this owner has no renderer or unauthenticated command surface. */ // NEW
export function createExchangeRuntime({ profile, canvases, storeFor, transport, deviceId, keys, isOnline, configureChannel, discoverReferences = async () => [], announceFiles = async () => {}, writeAtomic, writeImmutable, directoryFor = id => path.join(profile, 'exchange-channels', id), now = Date.now, sourcePollMs = 250, activitySourceConnected = () => true, onDiagnostic = () => {} }) { // CHANGE
    const channels = new Map(), tasks = new Set(); let generation = 0, sourceTask, refreshTask, discoveryTask, intakeTask, timer, restoreTimer, hints, lastError = '', discoveryError = '', intakeError = ''; // CHANGE
    const local = anchor => canvases().find(canvas => canvas.shareId === anchor.shareId && canvas.diagramId === anchor.diagramId && (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) === anchor.genesisCoordinatorPublicKey && canvas.coordinatorDeviceId === deviceId()); // NEW
    const available = canvas => isOnline() === true && canvas && !canvas.paused && !canvas.pending && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced; // NEW
    function track(task) { tasks.add(task); task.finally(() => tasks.delete(task)).catch(() => {}); return task; } // NEW
    function cancelChannel(channel) { channel.active = false; channel.port.cancel(); channel.owner?.cancel(); } // NEW
    /** Source serving never waits for a member command that may itself need a source reply. */ // NEW
    function processOwner(channel) { // NEW
        if (!channel.owner || channel.ownerTask || !channel.active) return; channel.lastAttempt = performance.now(); // NEW
        channel.ownerTask = track(channel.owner.process().then(diagnostics => { channel.status = diagnostics.length ? 'unavailable' : 'ready'; channel.reason = diagnostics[0]?.reason || ''; }, error => { channel.status = 'unavailable'; channel.reason = error.message; }).finally(() => { channel.ownerTask = null; })); // NEW
    } // NEW
    /** Resume only accepted preparation progress; member commands cannot invent bindings or invoke internal compensation. */ // NEW
    function recoverPreparation(channel) { // NEW
        if (!channel.origin || !channel.active || channel.settled || channel.preparationTask || performance.now() < (channel.nextPreparationCheck || 0)) return; // NEW
        channel.preparationTask = track((async () => { // NEW
            const snapshot = await channel.origin.read(channel.value.agreement.id), preparation = snapshot.preparation; // NEW
            channel.preparationState = snapshot.trade.amendmentWork?.stage || preparation?.phase || ''; // CHANGE: report the accepted owner amendment stage while its source work is pending.
            if (snapshot.trade.inventoryModel === 'owner') { // CHANGE
                if (snapshot.archived) { channel.settled = true; return; } // CHANGE: an archived trade already has every terminal source acknowledgement.
                if (snapshot.trade.handoverIntent) await recoverHandover(channel, snapshot); // CHANGE
                else if (snapshot.trade.amendmentWork) await recoverAmendment(channel, snapshot); // CHANGE
                else if (snapshot.trade.releasePending?.length) await releaseTerminalReservations(channel, snapshot); // CHANGE
                else if (['completed', 'cancelled', 'closed-partial'].includes(snapshot.trade.status)) { // CHANGE
                    if (snapshot.trade.handovers.every(line => snapshot.trade.receipts.includes(line))) await archiveSettledTrade(channel, snapshot); // CHANGE
                } else await reconcileOwnerCoverage(channel, snapshot); // CHANGE
                return; // CHANGE
            } // CHANGE
            if (!preparation || !['preparing', 'recovering', 'accepted'].includes(preparation.phase) || preparation.phase === 'accepted' && !['accepted', 'paused', 'handing-over'].includes(snapshot.trade.status)) return; // CHANGE
            const termsDigest = tradeTermsDigest(snapshot.trade); // NEW
            const sources = { inspect: binding => channel.port.request(binding, { kind: 'inspect', termsDigest, approvalId: binding.approvalId }), lookup: (binding, operationId) => channel.port.request(binding, { kind: 'lookup', termsDigest, operationId }), command: (binding, command, operationId) => channel.port.request(binding, { kind: 'command', termsDigest, operationId, command }) }; // NEW
            const controller = createTradePreparation({ origin: channel.origin, sources, now }), updated = preparation.phase === 'accepted' ? await controller.revalidate(channel.value.agreement.id) : await controller.advance(channel.value.agreement.id); // CHANGE
            channel.preparationState = updated.preparation.phase; // NEW
        })().then(() => { channel.preparationReason = ''; }, error => { channel.preparationReason = error.message; try { onDiagnostic(error); } catch (_) {} }).finally(() => { channel.nextPreparationCheck = performance.now() + 1000; channel.preparationTask = null; })); // NEW: source serving keeps running while a preparation awaits remote evidence.
    } // NEW
    /** Keep exact operations, evidence and private threads addressable after settlement. */ // CHANGE
    async function archiveSettledTrade(channel, snapshot) { // CHANGE
        const trade = snapshot.trade, termsDigest = tradeTermsDigest(trade); // CHANGE
        const permits = channel.value.agreement.gardens.map(source => ({ agreementId: trade.id, garden: source.garden, termsDigest, operationId: 'settle-source-' + digest(canonical([trade.id, source.garden])) })); // CHANGE
        const operationId = 'permit-settlement-' + digest(trade.id), requestHash = digest(canonical(permits)); // CHANGE
        if (!snapshot.accounting.settlement) { // CHANGE
            snapshot = await channel.origin.commit(trade.id, operationId, requestHash, current => { // CHANGE
                if (!['completed', 'cancelled', 'closed-partial'].includes(current.trade.status) || current.trade.releasePending?.length || !current.trade.handovers.every(line => current.trade.receipts.includes(line))) throw new Error('The trade still has outstanding source work.'); // CHANGE
                return { ...current, accounting: { ...current.accounting, settlement: permits } }; // CHANGE
            }); // CHANGE
        } // CHANGE
        const certificate = await channel.origin.certificate(operationId); // CHANGE
        await Promise.all(permits.map(async permit => { // CHANGE
            const source = sourceFor(channel, permit.garden), command = { kind: 'settle', agreementId: trade.id, termsDigest, garden: permit.garden, originAnchor: snapshot.originAnchor, certificate }; // CHANGE
            let result = await channel.port.request(source, { kind: 'lookup', operationId: permit.operationId, termsDigest }); // CHANGE
            if (result.state === 'unknown') result = await channel.port.request(source, { kind: 'command', operationId: permit.operationId, termsDigest, command }); // CHANGE
            if (result.state !== 'accepted') throw new Error('A source settlement is pending.'); // CHANGE
            const { proposal } = verifyExchangeGardenReceipt(result.certificate, source.anchor); // CHANGE
            if (proposal.id !== permit.operationId || !same(amendmentCommandIdentity(proposal.maintenance), amendmentCommandIdentity(command))) throw new Error('The source outcome belongs to another settlement.'); // CHANGE
        })); // CHANGE
        const archiveHash = digest(canonical(['archive-settled-trade', trade.id])); // CHANGE
        await channel.origin.commit(trade.id, 'archive-settled-' + archiveHash, archiveHash, current => ({ ...current, archived: true })); // CHANGE
        channel.settled = true; // CHANGE
    } // CHANGE
    function sourceFor(channel, garden) { // CHANGE
        const source = channel.value.agreement.gardens.find(row => E.sameGarden(row.garden, garden)); // CHANGE
        if (!source) throw new Error('The accepted agreement source is unavailable.'); // CHANGE
        return source; // CHANGE
    } // CHANGE
    function lineCommitment(trade, index) { // CHANGE
        const line = trade.lines[index]; // CHANGE
        if (!line) return null; // CHANGE
        const key = canonical([line.from.diagramId, line.from.pageId || '', line.from.gardenId]); // CHANGE
        return trade.localApprovals?.[key]?.commitments.find(commitment => commitment.lineId === 'line-' + index && same(commitment.line, line)); // CHANGE
    } // CHANGE
    function applyTradeProgress(snapshot, operation, context, agreement) { // CHANGE
        try { // CHANGE
            const before = snapshot.trade, termsDigest = tradeTermsDigest(before); // CHANGE
            if (before.amendmentWork && !['trade.amend.decline', 'trade.amend.withdraw'].includes(operation.kind)) throw new Error('Wait for the accepted amendment’s source decisions.'); // CHANGE
            if (operation.kind === 'trade.amend' && before.wantId && operation.data.lines && !same(operation.data.lines.map(({ seeds, ...line }) => line), before.lines.map(({ seeds, ...line }) => line))) throw new Error('An amendment to a wanted allocation must retain its original crop and line identities.'); // CHANGE
            if (operation.kind === 'trade.amend' && !['accepted', 'paused'].includes(before.status)) throw new Error('Both owners must approve the original request before proposing changes.'); // CHANGE
            const fields = { 'trade.amend.accept': ['proposalId'], 'trade.cancel': ['termsDigest'], 'trade.close.propose': [], 'trade.close.accept': ['proposalId', 'accept'], 'trade.amend.decline': ['proposalId'], 'trade.amend.withdraw': ['proposalId'] }[operation.kind]; // CHANGE
            if (fields && Object.keys(operation.data).some(key => !fields.includes(key))) throw new Error('This action cannot supply authority or change the agreement terms.'); // CHANGE
            if (operation.kind === 'trade.cancel' && operation.data.termsDigest !== termsDigest) throw new Error('Review the exact current terms before cancelling.'); // CHANGE
            let state = E.apply(snapshot.state, operation, { ...context, termsVerified: (_trade, selected) => selected === termsDigest }); // CHANGE
            let trade = state.trades[before.id], accounting = { ...snapshot.accounting }; // CHANGE
            if (operation.kind === 'trade.amend.accept' && trade.parties.every(party => trade.amendment.approvals.includes(party))) { // CHANGE
                if (before.amendmentWork) throw new Error('The amendment already has both approvals.'); // CHANGE
                const plans = amendmentPlans(trade, agreement.gardens); // CHANGE
                trade.amendmentWork = { stage: 'hold', plans, actor: context.identityId, intentId: operation.id }; // CHANGE
                accounting.amendment = plans.map(plan => amendmentPermit(plan, 'hold')); // CHANGE
            } // CHANGE
            if (before.amendmentWork && !trade.amendment) { // CHANGE
                if (before.amendmentWork.stage !== 'hold') throw new Error('The accepted revised terms are being applied at the sources.'); // CHANGE
                trade.amendmentWork = { stage: 'release', plans: before.amendmentWork.plans, actor: context.identityId, intentId: operation.id }; // CHANGE
                accounting.amendment = trade.amendmentWork.plans.map(plan => amendmentPermit(plan, 'release')); // CHANGE
            } // CHANGE
            if (operation.kind === 'trade.handover.intent') { // CHANGE
                const intent = trade.handoverIntent, commitment = lineCommitment(before, intent.line); // CHANGE
                if (!commitment) throw new Error('The whole line needs a current accepted source reservation.'); // CHANGE
                const operationId = 'handover-line-' + digest(canonical([trade.id, intent.id, commitment.reservationId])); // CHANGE
                accounting.handover = [{ agreementId: trade.id, garden: commitment.line.from, termsDigest, reservationId: commitment.reservationId, lineId: commitment.lineId, intentId: intent.id, operationId, lineDigest: digest(canonical(commitment.line)) }]; // CHANGE
                return { next: { ...snapshot, state, accounting }, result: { state: 'awaiting-validation', line: intent.line, termsDigest } }; // CHANGE
            } // CHANGE
            if (operation.kind === 'trade.close.accept' && trade.closure && trade.parties.every(party => trade.closure.approvals.includes(party))) { // CHANGE
                const close = { id: 'close-' + digest(operation.id), kind: 'trade.close.commit', target: trade.id, data: {}, at: operation.at }; // CHANGE
                state = E.apply(state, close, { ...context, releaseVerified: () => true }); trade = state.trades[trade.id]; // CHANGE: this accepted decision grants local release authority.
            } // CHANGE
            if (before.status !== trade.status && ['cancelled', 'closed-partial'].includes(trade.status)) { // CHANGE
                const releases = trade.lines.flatMap((line, index) => { // CHANGE
                    if (trade.handovers.includes(index) || trade.status === 'closed-partial' && !trade.closedLines.includes(index)) return []; // CHANGE
                    const commitment = lineCommitment(before, index); // CHANGE
                    if (!commitment && !trade.id.startsWith('seed-request-')) return []; // CHANGE
                    return [{ agreementId: trade.id, garden: line.from, termsDigest, reservationId: commitment?.reservationId || seedReservationId(trade.id, termsDigest, index) }]; // CHANGE
                }); // CHANGE
                accounting.release = releases; // CHANGE
                trade.releasePending = releases.map(row => ({ ...row, actor: context.identityId, intentId: operation.id })); // CHANGE
            } // CHANGE
            return { next: { ...snapshot, state, accounting }, result: { state: 'accepted' } }; // CHANGE
        } catch (error) { throw Object.assign(error, { code: 'EXCHANGE_COMMAND_REJECTED' }); } // CHANGE
    } // CHANGE
    /** A revision waits for every source’s exact hold result and resumes activation from the accepted origin decision. */ // CHANGE
    async function recoverAmendment(channel, snapshot) { // CHANGE
        const trade = snapshot.trade, work = trade.amendmentWork; // CHANGE
        const certificate = work.operationId ? await channel.origin.certificate(work.operationId) : await channel.origin.channelCertificate(trade.id, work.actor, exchangeIntentKey(work.intentId)); // CHANGE
        const results = await Promise.allSettled(work.plans.map(async plan => { // CHANGE
            const permit = amendmentPermit(plan, work.stage), source = sourceFor(channel, plan.garden); // CHANGE
            const command = { kind: 'amendment', stage: work.stage, garden: plan.garden, agreementId: trade.id, termsDigest: plan.termsDigest, plan, certificate }; // CHANGE
            let result = await channel.port.request(source, { kind: 'lookup', operationId: permit.operationId, termsDigest: plan.termsDigest }); // CHANGE
            if (result.state === 'unknown') result = await channel.port.request(source, { kind: 'command', operationId: permit.operationId, termsDigest: plan.termsDigest, command }); // CHANGE
            if (result.state === 'accepted') { // CHANGE
                const { proposal, receipt } = verifyExchangeGardenReceipt(result.certificate, source.anchor); // CHANGE
                const accepted = proposal.maintenance; // CHANGE
                if (proposal.id !== permit.operationId || accepted?.kind !== 'amendment' || accepted.stage !== work.stage || (accepted.planDigest || digest(canonical(accepted.plan))) !== permit.planDigest || !same(accepted.certificate.receipt, certificate.receipt)) throw new Error('The source outcome belongs to a different amendment.'); // CHANGE
                return { state: 'accepted', plan, position: { epoch: receipt.epoch, sequence: receipt.sequence }, operationId: proposal.id }; // CHANGE
            } // CHANGE
            return result; // CHANGE
        })); // CHANGE
        const outcomes = results.filter(result => result.status === 'fulfilled').map(result => result.value); // CHANGE
        const rejected = work.stage === 'hold' && outcomes.find(outcome => outcome.state === 'rejected'); // CHANGE
        if (!rejected && (outcomes.length !== work.plans.length || outcomes.some(result => result.state !== 'accepted'))) { // CHANGE
            const failure = results.find(result => result.status === 'rejected')?.reason; // CHANGE
            if (failure) throw failure; // CHANGE: retain the actual transient source failure for the next observation.
            const reason = outcomes.find(result => result.state === 'rejected')?.reason; // CHANGE
            if (reason) throw new Error(reason); // CHANGE
            throw new Error('Waiting for exact source results for amendment ' + work.stage + ' (' + outcomes.filter(result => result.state === 'accepted').length + ' of ' + work.plans.length + ' accepted).'); // CHANGE
        } // CHANGE // CHANGE
        const operationId = 'amendment-progress-' + digest(canonical([trade.id, work.stage, work.plans.map(plan => plan.proposalId), work.operationId || work.intentId, !!rejected])); // CHANGE
        await channel.origin.commit(trade.id, operationId, digest(operationId), current => { // CHANGE
            if (!same(current.trade.amendmentWork || null, work)) throw new Error('The accepted amendment action changed.'); // CHANGE
            const next = current.state.trades[trade.id]; let state = current.state, accounting = { ...current.accounting }; // CHANGE
            if (rejected) { // CHANGE
                next.amendmentReason = rejected.reason || 'A source could not hold the additional seed quantity.'; // CHANGE
                next.amendmentHistory ||= []; next.amendmentHistory.push({ id: next.amendment.id, terms: next.amendment.terms, decision: 'source-rejected', at: now() }); // CHANGE
                delete next.amendment; next.amendmentWork = { stage: 'release', plans: work.plans, operationId }; // CHANGE
                accounting.amendment = work.plans.map(plan => amendmentPermit(plan, 'release')); // CHANGE
            } else if (work.stage === 'hold') { // CHANGE
                state = E.apply(state, { id: operationId, kind: 'trade.amend.commit', target: trade.id, at: now(), data: { proposalId: trade.amendment.id } }, { identityId: 'coordination', amendmentReservationsVerified: () => true }); // CHANGE
                state.trades[trade.id].amendmentWork = { stage: 'activate', plans: work.plans, operationId }; // CHANGE
                delete state.trades[trade.id].amendmentReason; accounting.amendment = work.plans.map(plan => amendmentPermit(plan, 'activate')); // CHANGE
            } else { // CHANGE
                if (work.stage === 'activate') { // CHANGE
                    for (const result of outcomes) { // CHANGE
                        const key = amendmentGardenKey(result.plan.garden), previous = next.localApprovals[key]; // CHANGE
                        next.localApprovals[key] = { ...previous, termsDigest: result.plan.termsDigest, commitments: result.plan.after, operationId: result.operationId, position: result.position }; // CHANGE
                    } // CHANGE
                    delete next.sourceCoverage; // CHANGE
                } // CHANGE
                delete next.amendmentWork; delete accounting.amendment; // CHANGE
            } // CHANGE
            return { ...current, state, accounting }; // CHANGE
        }); // CHANGE
    } // CHANGE
    async function recoverHandover(channel, snapshot) { // CHANGE
        const trade = snapshot.trade, intent = trade.handoverIntent, line = trade.lines[intent.line], source = sourceFor(channel, line.from); // CHANGE
        const permit = snapshot.accounting?.handover?.find(row => row.intentId === intent.id); // CHANGE
        if (!permit) throw new Error('Waiting for the exact accepted handover permit.'); // CHANGE
        const certificate = await channel.origin.channelCertificate(trade.id, intent.actor, exchangeIntentKey(intent.id)); // CHANGE
        const command = { kind: 'handover', garden: source.garden, agreementId: trade.id, termsDigest: permit.termsDigest, reservationId: permit.reservationId, lineId: permit.lineId, intentId: permit.intentId, certificate }; // CHANGE
        let outcome = await channel.port.request(source, { kind: 'lookup', operationId: permit.operationId, termsDigest: permit.termsDigest }); // CHANGE
        if (outcome.state === 'unknown') outcome = await channel.port.request(source, { kind: 'command', operationId: permit.operationId, termsDigest: permit.termsDigest, command }); // CHANGE
        if (!['accepted', 'rejected'].includes(outcome.state)) return; // CHANGE
        if (outcome.state === 'accepted') { // CHANGE
            const { proposal } = verifyExchangeGardenReceipt(outcome.certificate, source.anchor); // CHANGE
            const { certificate: originalCertificate, ...original } = proposal.maintenance || {}; // CHANGE
            const { certificate: _currentCertificate, ...expected } = command; // CHANGE
            if (proposal.id !== permit.operationId || !same(original, expected) || !same(originalCertificate?.receipt, certificate.receipt)) throw new Error('The accepted source outcome belongs to another handover.'); // CHANGE
        } // CHANGE
        const operationId = 'resolve-handover-' + digest(canonical([trade.id, intent.id, outcome.state])); // CHANGE
        await channel.origin.commit(trade.id, operationId, digest(canonical([operationId, permit])), async current => { // CHANGE
            if (current.trade.handoverIntent?.id !== intent.id) return current; // CHANGE
            const operation = { id: operationId, kind: outcome.state === 'accepted' ? 'trade.handover' : 'trade.handover.abort', target: trade.id, at: now(), data: { line: intent.line, intentId: intent.id } }; // CHANGE
            const context = { identityId: intent.actor, can: garden => E.sameGarden(garden, line.from), requiresHandoverIntent: true, inventoryReceiptVerified: () => outcome.state === 'accepted', handoverRejectionVerified: () => outcome.state === 'rejected' }; // CHANGE
            const state = E.apply(current.state, operation, context); // CHANGE
            if (outcome.state === 'accepted') { // CHANGE
                state.trades[trade.id].transferEvidence ||= {}; // CHANGE
                state.trades[trade.id].transferEvidence[intent.line] = { intentId: intent.id, operationId: permit.operationId, reservationId: permit.reservationId, address: await channel.origin.saveTransfer(trade.id, intent.line, outcome.certificate) }; // CHANGE
            } else { // CHANGE
                state.trades[trade.id].rejectedHandover = { intentId: intent.id, line: intent.line, reason: outcome.reason || 'The source did not accept the handover.' }; // CHANGE
            } // CHANGE
            return { ...current, state, accounting: {} }; // CHANGE
        }); // CHANGE
    } // CHANGE
    function applyReceipt(snapshot, operation, actor, channel, certificate) { // CHANGE
        try { // CHANGE
            const trade = snapshot.trade, index = operation.data.line, line = trade.lines[index]; // CHANGE
            const source = line && sourceFor(channel, line.to); // CHANGE
            const termsDigest = tradeTermsDigest(trade); // CHANGE
            if (!source || !trade.handovers.includes(index) || operation.data.termsDigest !== termsDigest || !actor.gardens.some(garden => E.sameGarden(garden, line.to))) throw new Error('Choose a handed-over line for your receiving garden.'); // CHANGE
            const { proposal } = verifyExchangeGardenReceipt(certificate, source.anchor), command = receiptInventoryCommand(certificate, proposal); // CHANGE
            if (command.kind !== 'receive' || command.agreementId !== trade.id || command.termsDigest !== termsDigest || command.actorIdentityId !== actor.identityId || !E.sameGarden(command.garden, line.to) || command.source?.receipt?.payload?.id !== trade.transferEvidence?.[index]?.operationId || !same(command.source.line, line)) throw new Error('The local receipt belongs to another seed line.'); // CHANGE
            const state = E.apply(snapshot.state, operation, { identityId: actor.identityId, can: garden => E.sameGarden(garden, line.to), inventoryReceiptVerified: () => true }); // CHANGE
            state.trades[trade.id].receiptEvidence ||= {}; // CHANGE
            state.trades[trade.id].receiptEvidence[index] = { operationId: proposal.id }; // CHANGE
            return { next: { ...snapshot, state }, result: { state: 'accepted', line: index, termsDigest, cropRef: command.lines[0].cropRef, varietyRef: command.lines[0].varietyRef || '' } }; // CHANGE
        } catch (error) { throw Object.assign(error, { code: 'EXCHANGE_COMMAND_REJECTED' }); } // CHANGE
    } // CHANGE
    async function releaseTerminalReservations(channel, snapshot) { // CHANGE
        const trade = snapshot.trade; // CHANGE
        const outcomes = await Promise.allSettled(trade.releasePending.map(async permit => { // CHANGE
            const source = sourceFor(channel, permit.garden); // CHANGE
            const certificate = await channel.origin.channelCertificate(trade.id, permit.actor, exchangeIntentKey(permit.intentId)); // CHANGE
            const operationId = 'release-line-' + digest(canonical([trade.id, permit.termsDigest, permit.reservationId])); // CHANGE
            const command = { kind: 'release', garden: permit.garden, agreementId: trade.id, termsDigest: permit.termsDigest, reservationId: permit.reservationId, originAnchor: snapshot.originAnchor, certificate }; // CHANGE
            let outcome = await channel.port.request(source, { kind: 'lookup', termsDigest: permit.termsDigest, operationId }); // CHANGE
            if (outcome.state === 'unknown') outcome = await channel.port.request(source, { kind: 'command', termsDigest: permit.termsDigest, operationId, command }); // CHANGE
            return outcome.state === 'accepted' ? permit.reservationId : null; // CHANGE
        })); // CHANGE
        const completed = outcomes.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []); // CHANGE
        if (!completed.length) return; // CHANGE
        const operationId = 'resolve-releases-' + digest(canonical([trade.id, completed])); // CHANGE
        await channel.origin.commit(trade.id, operationId, digest(operationId), current => { // CHANGE
            current.state.trades[trade.id].releasePending = current.trade.releasePending.filter(row => !completed.includes(row.reservationId)); // CHANGE
            return { ...current, accounting: { release: (current.accounting?.release || []).filter(row => !completed.includes(row.reservationId)) } }; // CHANGE
        }); // CHANGE
    } // CHANGE
    /** Apply source coverage through the existing accepted origin; unchanged facts produce no writes. */ // CHANGE
    async function reconcileOwnerCoverage(channel, snapshot) { // CHANGE
        if (!['accepted', 'paused', 'handing-over'].includes(snapshot.trade.status)) return; // CHANGE
        const reports = [...(channel.coverageReports?.values() || [])].map(report => ({ ...structuredClone(report), evidence: cloneGardenEvidence(report.evidence) })), decision = ownerCoverageDecision(snapshot.trade, channel.value.agreement, reports); // CHANGE
        if (!decision.known && !decision.affectedLines.length) return; // CHANGE
        const requestHash = digest(canonical({ kind: 'owner-coverage', agreementId: snapshot.trade.id, termsDigest: tradeTermsDigest(snapshot.trade), decision })), operationId = 'owner-coverage-' + digest(canonical([requestHash, snapshot.position])); // CHANGE
        const change = current => { // CHANGE
            if (!['accepted', 'paused', 'handing-over'].includes(current.trade.status) || tradeTermsDigest(current.trade) !== tradeTermsDigest(snapshot.trade)) throw new Error('The agreement changed while source coverage was being read.'); // CHANGE
            const latest = ownerCoverageDecision(current.trade, channel.value.agreement, reports); // CHANGE
            if (!latest.known && !latest.affectedLines.length) return current; // CHANGE
            const state = E.apply(current.state, { id: operationId, kind: 'trade.coverage', target: current.trade.id, data: { affectedLines: latest.affectedLines, reason: latest.reason }, at: now() }, { identityId: 'coordination', coverageVerified: () => true }); // CHANGE
            state.trades[current.trade.id].sourceCoverage = latest.facts; return { ...current, state, trade: state.trades[current.trade.id] }; // CHANGE
        }; // CHANGE
        if (canonical(change(structuredClone(snapshot)).trade) === canonical(snapshot.trade)) return; // CHANGE
        await channel.origin.commit(snapshot.trade.id, operationId, requestHash, change); // CHANGE
    } // CHANGE
    /** Inspect only registered peer heads; a new command does not wait for the slower whole-application poll. */ // NEW
    async function wakeOwner(channel) { // NEW
        if (!channel.owner || channel.ownerTask || !channel.active) return; // NEW
        const heads = await Promise.all((channel.peerDevices || []).map(async device => { try { const stat = await fs.stat(path.join(directoryFor(channel.value.agreement.id), '.trellis', 'collaboration-v6', 'submissions', 'heads', device + '.json')); return [device, stat.size, stat.mtimeMs]; } catch (error) { if (error.code === 'ENOENT') return [device, null]; throw error; } })), stamp = digest(canonical(heads)); // NEW
        if (stamp !== channel.deliveryStamp || channel.status === 'unavailable' && performance.now() - channel.lastAttempt >= 1000) { channel.deliveryStamp = stamp; processOwner(channel); } // NEW
    } // NEW
    function registrationOwner(canvas, active = () => true) { return createExchangeRegistrations({ canvas, store: storeFor(canvas), transport, isOnline: () => active() && available(canvas) }); } // NEW
    async function consumeSeedRequest(canvas, submission, expected) { // CHANGE
        const store = storeFor(canvas), assertActive = () => { // CHANGE
            if (expected !== generation || !available(canvas) || canvas.coordinatorDeviceId !== deviceId()) throw Object.assign(new Error('Private request processing was interrupted.'), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
        }; // CHANGE
        assertActive(); // CHANGE
        const state = await store.snapshot(), intake = state.exchangeSubmissions?.[submission.deliveryId]; // CHANGE
        if (!intake) return; // CHANGE
        const author = canvas.members.find(member => member.deviceId === intake.deviceId && member.userId === intake.principalUserId); // CHANGE
        const acceptedIntake = await store.acceptedReceipt(seedRequestApprovalId(intake.agreementId)), approvalProposal = acceptedIntake?.payload.proposal?.payload; // CHANGE
        const acceptedRequest = approvalProposal?.kind === 'workspace-command' ? await store.workspaceOutcome(approvalProposal.workspace.scope, approvalProposal.id) : null; // CHANGE
        const opened = acceptedRequest?.signedSeedRequest ? { intent: acceptedRequest.signedSeedRequest } : await transport.open(intake.envelope, 'exchange-submission-' + canvas.shareId); // CHANGE
        const signed = opened?.intent, intent = signed?.payload; // CHANGE
        if (!opened) throw Object.assign(new Error('Waiting for the accepted request encryption keys.'), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // CHANGE
        const acceptedSigner = acceptedRequest?.signedSeedRequest && approvalProposal.deviceId === intake.deviceId && approvalProposal.userId === intake.principalUserId && approvalProposal.workspace.scope.ownerIdentityId === intake.principalIdentityId && approvalProposal.submission?.intentHash === intake.intentHash ? approvalProposal.submission.envelope.payload.sender.payload.publicKey : null; // CHANGE
        if (digest(canonical(signed)) !== intake.intentHash || !verifyRecord(signed, acceptedSigner || author?.publicKey) || intent?.kind !== 'exchange-member-intent' || intent.actorIdentityId !== intake.principalIdentityId || intent.agreementId !== intake.agreementId) throw new Error('The accepted request no longer has its original approved author.'); // CHANGE
        if (intent.operation?.kind !== 'trade.propose') return; // CHANGE: only request-first trade intake is in this phase.
        const id = seedRequestId(intent.actorIdentityId, intent.operation.id); // CHANGE
        if (id !== intake.agreementId || !E.sameGarden(intake.garden, intent.operation.data?.garden)) throw new Error('The signed request changed its receiving garden.'); // CHANGE
        const originEvidence = async () => (await transport.exchangeAuthority({ shareId: canvas.shareId, nonce: makeId(), gardens: [intake.garden], capabilities: ['manage_seed_exchange'] })).payload; // CHANGE
        const authority = await originEvidence(); // CHANGE
        const currentOwner = authority.evidence.payload.members.find(member => member.identityId === intent.actorIdentityId && member.userId === intake.principalUserId); // CHANGE
        if (!currentOwner?.devices.some(device => exchangeScope(authority.evidence, intent.actorIdentityId, intake.garden, 'manage_seed_exchange', device.deviceId))) throw new Error('The receiving garden no longer grants seed-request authority.'); // CHANGE: a revoked author cannot receive delivery, but another current device of the same owner can recover an already accepted intent.
        const current = await transport.seedRequestDirectory(canvas, state, intent); // CHANGE
        const origin = createExchangeOrigin({ canvas, store, transport, writeImmutable, gardenEvidence: async () => (await originEvidence()).evidence, isOnline: () => expected === generation && available(canvas) }); // CHANGE
        let publication; // CHANGE
        if (state.exchangeRecords?.[id]?.type === 'trade') { // CHANGE
            const existing = await origin.read(id); publication = existing.bootstrap; // CHANGE
            if (publication?.deliveryId !== intake.deliveryId || publication?.intentHash !== intake.intentHash) throw new Error('This request identity already has different accepted terms.'); // CHANGE
        } else { // CHANGE
            const originalProof = acceptedRequest?.intent.command.inventory.communityProof || opened.communityProof, reviewed = originalProof?.kind === 'record' ? communityFactsFromSelected(await readCommunityProof(originalProof, current.entry, { repository: store.proofRepository }), current.entry) : verifyCommunityAuthority(originalProof, current.entry).state; // CHANGE
            if (!(current.directory.member ? current.directory.member(intent.actorIdentityId) : current.directory.members.has(intent.actorIdentityId))) throw new Error('The receiving owner no longer belongs to this community.'); // CHANGE
            const request = prepareSeedRequest(reviewed, current.entry.id, intent.actorIdentityId, intent.operation, intent.at || now()); // CHANGE
            if (!same(request.agreement.originAnchor, { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey })) throw new Error('The receiving project must originate the request.'); // CHANGE
            const trade = request.state.trades[id], termsDigest = tradeTermsDigest(trade); // CHANGE
            const approval = await store.inventoryOutcome({ garden: intake.garden, agreementId: id, termsDigest, operationId: seedRequestApprovalId(id) }); // CHANGE
            if (approval.state !== 'accepted') throw Object.assign(new Error('Waiting for the receiving owner’s exact approval and local reservation.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
            const certificate = { receipt: approval.receipt, workspaceIntent: approval.workspaceIntent, gardenEvidence: authority.evidence }; // CHANGE
            // Planned handoff can put the reservation receipt on the predecessor's
            // branch. Resolve its exact signing epoch before the synchronous verifier.
            if (authority.evidence.payload.coordination?.version === 2) {
                await prepareGardenEvidence(authority.evidence, request.agreement.originAnchor, {
                    repository: store.proofRepository, requiredEpochs: [approval.receipt.payload.epoch]
                });
            }
            const acceptedApproval = verifyOwnerApprovalResult(certificate, request.agreement.gardens[0], trade, intent.actorIdentityId, request.agreement.originAnchor); // CHANGE
            trade.inventoryModel = 'owner'; // CHANGE
            trade.localApprovals = { [canonical([intake.garden.diagramId, intake.garden.pageId || '', intake.garden.gardenId])]: acceptedApproval }; // CHANGE
            const scope = exchangeAgreementScope(request.agreement); // CHANGE
            const sources = scope.sources.map(({ anchor }) => { // CHANGE
                const evidence = anchor.shareId === canvas.shareId ? authority.evidence : current.directory.evidence instanceof Map ? current.directory.evidence.get(anchor.shareId) : current.directory.evidence(anchor.shareId); // CHANGE
                const proof = verifyGardenEvidence(evidence, anchor), signer = projectAuthorityRecord(proof.coordination).payload.deviceId; // CHANGE
                const coordinatorEndpoint = anchor.shareId === canvas.shareId ? authority.coordinatorEndpoint : current.endpoints.get(signer); // CHANGE
                if (!coordinatorEndpoint) throw Object.assign(new Error('Waiting for the supplier coordinator to publish its encryption endpoint.'), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // CHANGE
                verifyExchangeCoordinatorEndpoint(coordinatorEndpoint, proof); // CHANGE
                return { anchor, evidence, coordinatorEndpoint }; // CHANGE
            }); // CHANGE
            const recipients = [...new Map(sources.map(source => [source.coordinatorEndpoint.payload.deviceId, source.coordinatorEndpoint])).values()]; // CHANGE
            const bootstrap = await transport.seal({ agreement: request.agreement, sources }, recipients, 'exchange-bootstrap-' + id, undefined, { anonymousRecipients: true }); // CHANGE
            const reference = { id, type: 'trade', originAnchor: request.agreement.originAnchor, originGarden: request.agreement.originGarden, bootstrapHash: digest(canonical(bootstrap)), generation: 1 }; // CHANGE
            publication = { reference, bootstrap, dependencies: proofInputReferences(sources), deliveryId: intake.deliveryId, intentHash: intake.intentHash }; // CHANGE
            await origin.initialize(id, intake.garden, request.state, 'seed-initialize-' + digest(intake.deliveryId), intake.intentHash, publication, assertActive); // CHANGE
            publication = (await origin.read(id)).bootstrap; // CHANGE: recover the originally accepted ciphertext if initialization was interrupted.
        } // CHANGE
        const sourceEvidence = (await transport.garden({ shareId: canvas.shareId })).proof; assertActive(); // CHANGE: directory publication must select the successor’s current full project authority.
        const proof = await transport.publishSeedReference({ entry: current.entry, ...publication, sourceEvidence, assertActive }); // CHANGE
        await registrationOwner(canvas, () => expected === generation).acceptReference({ entry: current.entry, proof, referenceId: id, bootstrap: publication.bootstrap, retainProof: (target, sources) => transport.retainDirectoryProof(current.entry, proof, target, sources) }); // CHANGE
        await store.finishExchangeSubmission(intake.deliveryId, assertActive); // CHANGE
    } // CHANGE

    function processIntake() { // CHANGE
        if (intakeTask || !transport.seedRequestDirectory || !isOnline()) return; // CHANGE
        const expected = generation; // CHANGE
        intakeTask = track((async () => { // CHANGE
            const errors = []; // CHANGE
            for (const canvas of canvases()) { // CHANGE
                if (expected !== generation || !available(canvas) || canvas.coordinatorDeviceId !== deviceId()) continue; // CHANGE
                const pending = Object.values(storeFor(canvas).peek()?.exchangeSubmissions || {}); // CHANGE
                for (const submission of pending) { // CHANGE
                    try { await consumeSeedRequest(canvas, submission, expected); } catch (error) { errors.push(error.message); if (error.message !== intakeError) { try { onDiagnostic(error); } catch (_) { /* Diagnostics preserve the original intake and retry identity. */ } } } // CHANGE
                } // CHANGE
            } // CHANGE
            intakeError = errors[0] || ''; // CHANGE
        })().finally(() => { intakeTask = null; })); // CHANGE
    } // CHANGE
    /** This signed local point cache schedules verification only; accepted garden heads remain the sole routing authority. */ // NEW
    async function sourceHints() { // NEW
        if (hints) return hints; const record = await readJson(path.join(profile, 'exchange-sources.json'), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (record && (record.payload?.schema !== 1 || record.payload.kind !== 'exchange-source-hints' || record.payload.contractRevision !== SYNC_PROTOCOL.contractRevision || record.payload.authorDeviceId !== deviceId() || !Array.isArray(record.payload.shareIds) || !verifyRecord(record, keys().publicKey))) throw new Error('Invalid local private-source scheduling hints.'); // NEW
        hints = new Set((record?.payload.shareIds || []).map(safeId)); return hints; // NEW
    } // NEW
    async function saveHints(next, expected) { // NEW
        if (expected !== generation || isOnline() !== true || same([...next].sort(), [...hints].sort())) return; // NEW
        const record = await transport.sign({ schema: 1, kind: 'exchange-source-hints', shareIds: [...next].sort() }); if (expected !== generation || isOnline() !== true) return; // NEW
        await writeAtomic(path.join(profile, 'exchange-sources.json'), JSON.stringify(record)); hints = next; // NEW
    } // NEW
    /** Accepted community references admit new channels; existing accepted registrations never need this dependency again. */ // NEW
    async function discover(expected) { // NEW
        let changed = false; // NEW
        for (const input of await discoverReferences()) { // NEW
            if (expected !== generation || isOnline() !== true) return; // NEW
            for (const source of input.agreement?.gardens || []) { const canvas = local(source.anchor); if (!available(canvas) || storeFor(canvas).peek()?.exchangeRecords?.['channel-' + digest(input.agreement.id)]) continue; await registrationOwner(canvas, () => expected === generation).acceptReference(input); changed = true; } // CHANGE
        } // NEW
        return changed; // NEW
    } // NEW
    function instantiate(value) { // NEW
        const agreement = value.agreement, expected = generation, directory = directoryFor(agreement.id), channel = { value: cloneExchangeRegistration(value), active: true, status: 'waiting', reason: '', ownerTask: null }; // NEW
        const online = () => expected === generation && channel.active && isOnline() === true; // NEW
        const provider = async anchor => { // NEW
            const canvas = local(anchor); if (!available(canvas)) return null; const services = new Map(); // NEW
            return { proofRepository: storeFor(canvas).proofRepository, retainProof: (ref, source, origins, budget) => storeFor(canvas).retainProof(ref, source, origins, budget), authority: nonce => transport.exchangeAuthority({ shareId: canvas.shareId, nonce, gardens: agreement.gardens.filter(source => same(source.anchor, anchor)).map(source => source.garden), capabilities: ['manage_seed_exchange'] }), operate: (garden, operation) => { // NEW
                const key = canonical(garden); if (!services.has(key)) services.set(key, createExchangeSourceService({ agreement, garden, canvas, store: storeFor(canvas), transport, writeImmutable, isOnline: () => online() && available(canvas) })); // NEW
                return services.get(key).operate(operation); // NEW
            } }; // NEW
        }; // NEW
        const originEvidence = async () => { const canvas = local(agreement.originAnchor); if (!available(canvas)) throw Object.assign(new Error('The originating garden coordinator is unavailable on this device.'), { code: 'EXCHANGE_OFFLINE' }); return (await storeFor(canvas).exchangeAuthority(agreement.gardens.filter(source => same(source.anchor, agreement.originAnchor)).map(source => source.garden), ['manage_seed_exchange'])).evidence; }; // NEW
        const proofCanvas = local(agreement.originAnchor) || agreement.gardens.map(source => local(source.anchor)).find(canvas => available(canvas)), proofOwner = proofCanvas && storeFor(proofCanvas); // NEW
        channel.port = createExchangeSourcePort({ agreement, directory, transport, proofRepository: proofOwner?.proofRepository, communityId: value.communityId, communityEntry: value.communityEntry, retainProof: proofOwner ? (ref, source, origins = [], budget) => proofOwner.retainProof(ref, source, [...agreement.gardens.map(source => ({ scope: { kind: 'project', id: source.anchor.shareId } })), ...origins], budget) : undefined, localSource: provider, originEvidence, sourceEvidence: async anchor => { // NEW
            const canvas = local(anchor); if (available(canvas)) { const nonce = makeId(), response = await transport.exchangeAuthority({ shareId: canvas.shareId, nonce, gardens: agreement.gardens.filter(source => same(source.anchor, anchor)).map(source => source.garden), capabilities: ['manage_seed_exchange'] }); return { evidence: response.payload.evidence, coordinatorEndpoint: response.payload.coordinatorEndpoint }; } // NEW
            return channel.value.sources.find(source => same(source.anchor, anchor)); // NEW
        }, rememberOriginAuthority: async ({ sourceAnchor, anchor, evidence, coordinatorEndpoint }) => { // NEW
            const canvas = local(sourceAnchor); if (!available(canvas) || !online()) throw Object.assign(new Error('The source routing owner is unavailable.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
            const registrations = registrationOwner(canvas, online), value = (await registrations.read(agreement.id))[0], prior = value?.sources.find(source => same(source.anchor, anchor)); // NEW
            if (!prior) throw new Error('The accepted channel no longer contains this originating authority.'); // NEW
            requireExchangeAuthorityProgress(prior.evidence, evidence, anchor); // NEW
            if (!same(prior.evidence, evidence) || !same(prior.coordinatorEndpoint, coordinatorEndpoint)) { const next = cloneExchangeRegistration(value); next.sources[next.sources.findIndex(source => same(source.anchor, anchor))] = { anchor, evidence, coordinatorEndpoint }; await registrations.update(next); channel.value = next; // CHANGE
 } // NEW
        }, writeAtomic, writeImmutable, isOnline: online, onPublish: filenames => announceFiles(agreement.id, directory, filenames) }); // NEW
        const originCanvas = local(agreement.originAnchor); // NEW
        if (originCanvas) { // NEW
            const authorization = new AsyncLocalStorage(), scope = exchangeAgreementScope(agreement); // NEW
            const policy = createSeedChannelPolicy({ agreement, transport, acceptedSource: async anchor => { // CHANGE
                const canvas = local(anchor); // CHANGE
                if (available(canvas)) { const nonce = makeId(), response = await transport.exchangeAuthority({ shareId: canvas.shareId, nonce, gardens: agreement.gardens.filter(source => same(source.anchor, anchor)).map(source => source.garden), capabilities: ['manage_seed_exchange'] }); return { evidence: response.payload.evidence, coordinatorEndpoint: response.payload.coordinatorEndpoint, position: projectAuthorityRecord(response.payload.evidence.payload.coordination).payload.parent }; } // CHANGE
                const accepted = channel.value.sources.find(source => same(source.anchor, anchor)); // CHANGE
                if (!accepted) throw new Error('The accepted source coordinator result is unavailable.'); // CHANGE
                return { ...accepted, position: projectAuthorityRecord(accepted.evidence.payload.coordination).payload.parent }; // CHANGE
            }, isOnline: () => online() && available(originCanvas) }); // CHANGE
            const readPolicy = async nonce => {
                const record = await policy.read(nonce);
                const sources = verifySeedChannelPolicy(record, agreement, nonce).sources;
                // Handoff can put several independent source ledgers on this device.
                // Each one owns its current proof. The origin retains remote proofs.
                for (const source of sources) {
                    const canvas = local(source.anchor);
                    await channel.port.publishEvidence(source.evidence, available(canvas) ? storeFor(canvas).proofRepository : undefined);
                }
                channel.routingSources = sources;
                return record;
            };
            channel.readPolicy = readPolicy; // NEW
            channel.policy = async () => { const nonce = makeId(); return verifySeedChannelPolicy(await readPolicy(nonce), agreement, nonce); }; // NEW
            const authorizedLive = async requested => (await channel.policy()).members.some(member => member.identityId === requested.identityId && (!requested.deviceId || member.deviceId === requested.deviceId)); // NEW
            /** Fresh remote challenges precede the transaction. Local accepted grants are checked synchronously inside it; delivery challenges run afterward. */ // NEW
            function authorizedSnapshot(requested) { // NEW
                const context = authorization.getStore(); if (!context || context.policy.scopeDigest !== scope.digest || context.identityId !== requested.identityId || requested.deviceId && requested.deviceId !== context.deviceId || !online() || !available(originCanvas)) return false; // NEW
                const proofs = scope.sources.map(source => { const canvas = local(source.anchor); return canvas ? storeFor(canvas).exchangePrincipals(source.gardens, ['manage_seed_exchange']) : context.policy.sources.find(row => same(row.anchor, source.anchor))?.evidence.payload; }); // NEW
                if (proofs.some(proof => !proof)) return false; return seedChannelMembers(scope.sources, proofs).some(member => member.identityId === context.identityId && member.deviceId === context.deviceId); // NEW
            } // NEW
            channel.origin = createExchangeOrigin({ canvas: originCanvas, store: storeFor(originCanvas), transport, writeImmutable, gardenEvidence: originEvidence, isOnline: () => online() && available(originCanvas), authorizeChannel: requested => authorization.getStore() ? authorizedSnapshot(requested) : authorizedLive(requested), authorizeHistory: requested => authorization.getStore() ? authorizedSnapshot(requested) : authorizedLive(requested) }); // CHANGE: member reads challenge sources before and after bounded decryption, outside the serialized acceptance callback.
            channel.owner = createExchangeChannelOwner({ agreement, directory, deviceId: deviceId(), keys: keys(), profile, origin: channel.origin, policy: readPolicy, withAuthorization: (context, operation) => authorization.run(context, operation), transport, writeAtomic, writeImmutable, isOnline: () => online() && available(originCanvas), onPublish: filenames => announceFiles(agreement.id, directory, filenames), now, prepareOperation: async (snapshot, operation, member) => { // CHANGE
                if (operation.kind === 'readTransfer') { // CHANGE
                    const index = operation.data.line, line = snapshot.trade.lines[index], result = snapshot.trade.transferEvidence?.[index]; // CHANGE
                    if (!line || !result || !member.gardens.some(ref => E.sameGarden(ref, line.to))) throw Object.assign(new Error('This receiving garden has no accepted handover for that line.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
                    const certificate = result.certificate || await channel.origin.readTransfer(snapshot.trade.id, index, result.address); // CHANGE
                    // A local handover can advance the origin after the last channel
                    // policy was published. Replicate its exact proof before the reply.
                    await channel.port.publishEvidence(certificate);
                    return { reservationId: result.reservationId, certificate }; // CHANGE
                } // CHANGE
                if (operation.kind === 'trade.receive') { // CHANGE
                    const line = snapshot.trade.lines[operation.data.line], termsDigest = tradeTermsDigest(snapshot.trade); // CHANGE
                    if (!line || operation.data.termsDigest !== termsDigest || !operation.data.receiptId) throw Object.assign(new Error('Choose the exact accepted receiving operation.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
                    const accepted = await channel.port.request(sourceFor(channel, line.to), { kind: 'lookup', termsDigest, operationId: operation.data.receiptId }); // CHANGE
                    if (accepted.state !== 'accepted') throw Object.assign(new Error('Waiting for the receiving owner’s accepted receipt.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
                    return accepted.certificate; // CHANGE
                } // CHANGE
                if (operation.kind !== 'trade.accept') return null; // CHANGE
                if (!Array.isArray(operation.data.approvals) || !operation.data.approvals.length || operation.data.approvals.length > 128) throw Object.assign(new Error('Choose the local owner approvals.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
                const termsDigest = tradeTermsDigest(snapshot.trade), approvals = []; let pickupAddress; // CHANGE
                for (const row of operation.data.approvals) { // CHANGE
                    const source = agreement.gardens.find(source => E.sameGarden(source.garden, row.garden)); // CHANGE
                    if (!source || !row.operationId || Object.keys(row).some(key => !['garden', 'operationId'].includes(key))) throw Object.assign(new Error('Choose an accepted agreement garden approval.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
                    const inspected = await channel.port.request(source, { kind: 'inspect', termsDigest, approvalId: row.operationId }); // CHANGE
                    if (!inspected.approvalReceipt) throw Object.assign(new Error('The local owner approval is unavailable.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
                    if (inspected.pickupAddress && snapshot.trade.fulfillment?.method === 'pickup' && inspected.workspaceIntent?.command.inventory.pickupRevision === snapshot.trade.fulfillment.revision) pickupAddress = inspected.pickupAddress;
                    approvals.push({ garden: source.garden, certificate: { receipt: inspected.approvalReceipt, gardenEvidence: inspected.gardenEvidence, ...(inspected.workspaceIntent ? { workspaceIntent: inspected.workspaceIntent } : {}) } }); // CHANGE
                } // CHANGE
                return { approvals, pickupAddress }; // CHANGE
            }, execute: async (snapshot, operation, actor, preparedOperation) => { // CHANGE
                const context = { identityId: actor.identityId, member: channel.value.sources.every(source => source.evidence.payload.binding?.communityId === channel.value.communityId), can: garden => actor.gardens.some(ref => E.sameGarden(ref, garden)), canRepresent: (trade, party) => party === actor.identityId && trade.partyGardens?.[party]?.every(garden => actor.gardens.some(ref => E.sameGarden(ref, garden))) === true }; // CHANGE
                if (operation.kind === 'trade.accept') { const next = applyOwnerTradeApproval(snapshot, { ...operation, data: { ...operation.data, approvals: preparedOperation.approvals } }, actor, agreement, context); if (preparedOperation.pickupAddress) next.trade.pickupAddress = next.state.trades[next.trade.id].pickupAddress = preparedOperation.pickupAddress; return { next, result: { state: next.trade.status === 'accepted' ? 'accepted' : 'awaiting-validation', party: operation.data.party || actor.identityId, termsDigest: tradeTermsDigest(next.trade) } }; } // CHANGE
                if (operation.kind === 'trade.receive') return applyReceipt(snapshot, operation, actor, channel, preparedOperation); // CHANGE
                if (['trade.handover.intent', 'trade.cancel', 'trade.close.propose', 'trade.close.accept', 'trade.amend', 'trade.amend.accept', 'trade.amend.decline', 'trade.amend.withdraw'].includes(operation.kind)) return applyTradeProgress(snapshot, operation, context, agreement); // CHANGE
                if (operation.kind !== 'message') throw Object.assign(new Error('This private workflow is awaiting source-effect integration.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // NEW
                try { return { next: { ...snapshot, state: E.apply(snapshot.state, operation, { identityId: actor.identityId, can: garden => actor.gardens.some(ref => E.sameGarden(ref, garden)) }) }, result: { state: 'accepted' } }; } // NEW
                catch (error) { throw Object.assign(error, { code: 'EXCHANGE_COMMAND_REJECTED' }); } // NEW
            } }); // NEW
        } // NEW
        return channel; // NEW
    } // NEW
    async function route(channel) { // NEW
        const devices = new Set([deviceId()]); // NEW
        // Folder membership permits encrypted transport only; current challenges still authorize every read, effect and reply. // NEW
        for (const source of channel.routingSources || channel.value.sources) { const proof = source.evidence.payload; devices.add(projectAuthorityRecord(proof.coordination).payload.deviceId); for (const member of proof.members) if (proof.exchangeScopes?.some(scope => scope.identityId === member.identityId && scope.capabilities.includes('manage_seed_exchange') && channel.value.agreement.gardens.some(row => row.anchor.shareId === source.anchor.shareId && row.garden.gardenId === scope.gardenId && (row.garden.pageId || '') === (scope.pageId || '')))) for (const device of member.devices) devices.add(device.deviceId); for (const candidate of projectAuthorityRecord(proof.coordination).payload.candidates || []) devices.add(candidate.deviceId); } // NEW
        const input = { kind: 'exchange', id: channel.value.agreement.id, directory: directoryFor(channel.value.agreement.id), devices: [...devices].sort() }; // NEW
        channel.peerDevices = input.devices; // NEW
        if (channel.routeHash !== digest(canonical(input))) { await configureChannel(input); channel.routeHash = digest(canonical(input)); } // NEW
    } // NEW
    async function restore(expected) { // NEW
        if (isOnline() !== true) return; const retained = await sourceHints(), nextHints = new Set([...retained].filter(id => canvases().some(canvas => canvas.shareId === id && !canvas.localRemoved && !canvas.revoked && !canvas.projectRetired))), restored = new Map(); // CHANGE
        for (const canvas of canvases()) { // NEW
            if (!available(canvas) || canvas.coordinatorDeviceId !== deviceId()) continue; const store = storeFor(canvas); if (!store.hasExchangeKeys() && retained.has(canvas.shareId)) await store.snapshot(); if (!store.hasExchangeKeys()) continue; // CHANGE
            const values = await registrationOwner(canvas).read(); if (expected !== generation) return; // NEW
            if (values.length) nextHints.add(canvas.shareId); else nextHints.delete(canvas.shareId); // NEW
            for (const value of values) { const prior = restored.get(value.agreement.id); if (prior && (!same(prior.agreement, value.agreement) || prior.referenceHash !== value.referenceHash)) throw new Error('Accepted source registrations disagree about private agreement routing.'); if (!prior) restored.set(value.agreement.id, value); } // NEW
        } // NEW
        await saveHints(nextHints, expected); if (expected !== generation) return; // NEW
        for (const [id, channel] of channels) if (!restored.has(id)) { cancelChannel(channel); channels.delete(id); } // NEW
        for (const [id, value] of restored) { // NEW
            let channel = channels.get(id); const shouldOwn = !!local(value.agreement.originAnchor); // NEW
            if (channel && (!!channel.owner !== shouldOwn || !same(channel.value.agreement, value.agreement))) { cancelChannel(channel); channels.delete(id); channel = null; } // NEW
            if (!channel) { channel = instantiate(value); channels.set(id, channel); } // NEW
            await route(channel); if (expected !== generation) return; // NEW
            processOwner(channel); // CHANGE
        } // NEW
    } // NEW
    function refreshExisting() { // CHANGE
        if (refreshTask) return refreshTask; const expected = generation; // NEW
        refreshTask = track(restore(expected).then(() => { lastError = ''; }, error => { lastError = error.message; }).finally(() => { refreshTask = null; })); return refreshTask; // CHANGE: private dependencies cannot block legitimate garden synchronization.
    } // NEW
    /** Discovery runs separately: neither a blocked directory queue nor a directory outage may delay existing private restoration. */ // NEW
    function refresh() { // NEW
        const expected = generation; processIntake(); // CHANGE
        if (!discoveryTask && isOnline() === true) discoveryTask = track(discover(expected).then(async changed => { discoveryError = ''; if (!changed) return; await refreshTask; if (expected === generation && isOnline() === true) await refreshExisting(); }, error => { discoveryError = error.message; }).finally(() => { discoveryTask = null; })); // CHANGE
        return refreshExisting(); // NEW
    } // NEW
    /** Publish a bounded encrypted policy head only when accepted authority, line coverage or its recipient changes. */ // CHANGE
    function publishTrustedSourcePolicy(channel) { // CHANGE
        if (!channel.active || channel.policyPublishTask || performance.now() < (channel.nextPolicyPublish || 0)) return; channel.nextPolicyPublish = performance.now() + 1000; // CHANGE
        channel.policyPublishTask = track((async () => { // CHANGE
            for (const source of channel.value.sources) { // CHANGE
                const canvas = local(source.anchor); if (!available(canvas)) continue; // CHANGE
                const gardens = channel.value.agreement.gardens.filter(row => same(row.anchor, source.anchor)).map(row => row.garden), coverage = await storeFor(canvas).inventoryCoverage(gardens, channel.value.agreement.id); // CHANGE
                const response = await transport.exchangeAuthority({ shareId: canvas.shareId, nonce: 'source-policy-' + digest(channel.value.agreement.id), gardens, capabilities: ['manage_seed_exchange'] }); // CHANGE
                if (!same(coverage.position, projectAuthorityRecord(response.payload.evidence.payload.coordination).payload.parent)) continue; // CHANGE: authority and stock coverage must describe the same accepted source revision.
                const value = { evidence: response.payload.evidence, coordinatorEndpoint: response.payload.coordinatorEndpoint, coverage }; // CHANGE
                channel.coverageReports ||= new Map(); channel.coverageReports.set(source.anchor.shareId, { shareId: source.anchor.shareId, coverage, evidence: value.evidence }); // CHANGE
                const origin = channel.value.sources.find(row => same(row.anchor, channel.value.agreement.originAnchor)), recipient = local(channel.value.agreement.originAnchor) ? await transport.endpoint() : origin.coordinatorEndpoint; // CHANGE
                const policyHash = digest(canonical({ proofProtocol: 1, members: value.evidence.payload.members, scopes: value.evidence.payload.exchangeScopes, binding: value.evidence.payload.binding, coverage: coverage.sources, endpoint: value.coordinatorEndpoint, recipient })); // CHANGE
                const filename = path.join(directoryFor(channel.value.agreement.id), 'source-policies', safeId(canvas.shareId) + '.json'); // CHANGE
                const previous = await readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
                if (previous?.payload.policyHash === policyHash && verifyRecord(previous, keys().publicKey)) continue; // CHANGE
                await channel.port.publishEvidence(value, storeFor(canvas).proofRepository); // NEW: immutable authority dependencies precede their encrypted source-policy head.
                const message = await transport.seal(value, [recipient], 'exchange-source-policy-' + channel.value.agreement.id); // CHANGE
                const record = await transport.sign({ schema: 1, kind: 'exchange-source-policy', agreementId: channel.value.agreement.id, shareId: canvas.shareId, policyHash, message }); // CHANGE
                if (!channel.active || !available(canvas) || canvas.coordinatorDeviceId !== deviceId()) return; // CHANGE
                await writeAtomic(filename, JSON.stringify(record)); await announceFiles(channel.value.agreement.id, directoryFor(channel.value.agreement.id), [filename]); // CHANGE
            } // CHANGE
        })().catch(error => { channel.sourceReason = error.message; }).finally(() => { channel.policyPublishTask = null; })); // CHANGE
    } // CHANGE
    /** Consume authenticated accepted source policy without issuing remote challenges or accumulating RPC history. */ // CHANGE
    function refreshTrustedSources(channel) { // CHANGE
        if (!channel.origin || !channel.active || channel.policyReadTask || performance.now() < (channel.nextPolicyRead || 0)) return; channel.nextPolicyRead = performance.now() + 1000; // CHANGE
        channel.policyReadTask = track((async () => { // CHANGE
            for (const source of channel.value.sources) { // CHANGE
                if (local(source.anchor)) continue; // CHANGE
                const filename = path.join(directoryFor(channel.value.agreement.id), 'source-policies', safeId(source.anchor.shareId) + '.json'); // CHANGE
                const record = await readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
                if (!record) continue; channel.policyHeads ||= new Map(); const stamp = digest(canonical(record)); if (channel.policyHeads.get(source.anchor.shareId) === stamp) continue; // CHANGE
                const p = record.payload; if (p?.kind !== 'exchange-source-policy' || p.agreementId !== channel.value.agreement.id || p.shareId !== source.anchor.shareId || p.contractRevision !== SYNC_PROTOCOL.contractRevision) throw new Error('Invalid accepted source policy scope.'); // CHANGE
                const current = await transport.open(p.message, 'exchange-source-policy-' + channel.value.agreement.id); // CHANGE
                if (!current) throw Object.assign(new Error('Waiting for the source-policy encryption key.'), { code: 'PROOF_PENDING' }); await channel.port.prepareEvidence(current, source.anchor); // NEW: serialized source roles are prepared before policy or coverage checks.
                const proof = requireExchangeAuthorityProgress(source.evidence, current.evidence, source.anchor); // CHANGE
                const observed = channel.coverageReports?.get(source.anchor.shareId)?.evidence; // CHANGE: an unchanged report still advances the observed source position.
                if (observed && !same(observed, source.evidence)) requireExchangeAuthorityProgress(observed, current.evidence, source.anchor); // CHANGE
                const endpoint = verifyExchangeCoordinatorEndpoint(current.coordinatorEndpoint, proof); // CHANGE
                if (p.authorDeviceId !== endpoint.deviceId || !verifyRecord(record, endpoint.publicKey) || !same(p.message.payload.sender, current.coordinatorEndpoint)) throw new Error('The source coordinator must authenticate its policy result.'); // CHANGE
                if (current.coverage) { // CHANGE
                    const gardens = channel.value.agreement.gardens.filter(row => same(row.anchor, source.anchor)).map(row => row.garden); // CHANGE
                    if (!same(current.coverage.position, projectAuthorityRecord(proof.coordination).payload.parent) || !Array.isArray(current.coverage.sources) || current.coverage.sources.length !== gardens.length || new Set(current.coverage.sources.map(row => canonical(row.garden))).size !== gardens.length || !current.coverage.sources.every(row => gardens.some(garden => E.sameGarden(garden, row.garden)))) throw new Error('Source coverage changed its accepted revision or garden scope.'); // CHANGE
                    channel.coverageReports ||= new Map(); channel.coverageReports.set(source.anchor.shareId, { shareId: source.anchor.shareId, coverage: current.coverage, evidence: current.evidence }); // CHANGE
                } // CHANGE
                const policy = row => canonical({ members: row.evidence.payload.members, scopes: row.evidence.payload.exchangeScopes, binding: row.evidence.payload.binding, endpoint: row.coordinatorEndpoint }); // CHANGE
                if (policy(source) !== policy(current)) { // CHANGE
                    const canvas = local(channel.value.agreement.originAnchor); if (!available(canvas) || !channel.active) return; // CHANGE
                    const registrations = registrationOwner(canvas, () => channel.active), value = (await registrations.read(channel.value.agreement.id))[0]; if (!value) return; const next = cloneExchangeRegistration(value); // CHANGE
                    next.sources[next.sources.findIndex(row => same(row.anchor, source.anchor))] = { anchor: source.anchor, evidence: current.evidence, coordinatorEndpoint: current.coordinatorEndpoint }; // CHANGE
                    await registrations.update(next); channel.value = next; // CHANGE
                } // CHANGE
                channel.policyHeads.set(source.anchor.shareId, stamp); // CHANGE
            } // CHANGE
        })().catch(error => { channel.sourceReason = error.message; }).finally(() => { channel.policyReadTask = null; })); // CHANGE
    } // CHANGE
    /** Refresh private Activity leases outside the garden acceptance queue. */ // NEW
    function publishActivity(channel) { // NEW
        if (!channel.owner || !channel.active || channel.activityTask || performance.now() < (channel.nextActivity || 0)) return; // NEW
        channel.nextActivity = performance.now() + 5000; const agreement = channel.value.agreement, directory = directoryFor(agreement.id); // NEW
        channel.activityTask = track(publishActivityViews({ directory, agreement, origin: channel.origin, readPolicy: channel.readPolicy, transport, writeAtomic, publish: filenames => announceFiles(agreement.id, directory, filenames), isOnline: () => channel.active && isOnline() === true && !!local(agreement.originAnchor) && available(local(agreement.originAnchor)), now, sourceConnected: activitySourceConnected }).catch(() => {}).finally(() => { channel.activityTask = null; })); // NEW
    } // NEW
    function serve() { // NEW
        if (sourceTask || isOnline() !== true) return sourceTask || Promise.resolve(); // NEW
        sourceTask = track(Promise.allSettled([...channels.values()].map(async channel => { const diagnostics = await channel.port.process(); channel.sourceReason = diagnostics[0]?.reason || ''; await wakeOwner(channel); publishTrustedSourcePolicy(channel); refreshTrustedSources(channel); recoverPreparation(channel); publishActivity(channel); return diagnostics; })).finally(() => { sourceTask = null; })); return sourceTask; // CHANGE
    } // NEW
    function cancel() { generation++; clearInterval(timer); clearInterval(restoreTimer); timer = null; restoreTimer = null; for (const channel of channels.values()) cancelChannel(channel); channels.clear(); } // CHANGE
    return { refresh, serve, processIntake, start() { if (!timer) { void refreshExisting(); timer = setInterval(() => { void serve().catch(() => {}); }, sourcePollMs); timer.unref(); restoreTimer = setInterval(() => { void refreshExisting(); }, 5000); restoreTimer.unref(); } }, cancel, drain: () => Promise.allSettled([...tasks]), status: () => [...(lastError || discoveryError || intakeError ? [{ state: 'unavailable', reason: lastError || discoveryError || intakeError }] : []), ...[...channels].map(([agreementId, channel]) => ({ agreementId, state: channel.status, reason: channel.reason, sourceReason: channel.sourceReason || '', preparationState: channel.preparationState || '', preparationReason: channel.preparationReason || '' }))], acceptReference: async (canvas, input) => { const expected = generation, result = await registrationOwner(canvas, () => expected === generation).acceptReference(input); await refreshExisting(); return result; } }; // CHANGE
} // NEW
