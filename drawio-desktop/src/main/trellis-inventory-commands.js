import { verifyCommunityProofAuthorization } from './trellis-community-proof-authorization.js'; // NEW
import { communityProofFacts } from './trellis-community-facts.js'; // NEW
/** Typed inventory decisions share the garden's accepted state, author checks and durable receipts. */ // NEW
import { canonical, digest, inspectDiagram, safeId, verifyRecord, hasCanvasAccess } from './trellis-share-protocol.js'; // NEW
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // NEW
import { verifyGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { diffObjects, objects } from './trellis-collaboration-protocol.js'; // NEW
import { amendmentDeltas, amendmentPermit } from './trellis-trade-amendment.js'; // CHANGE
import { verifyExchangeGardenReceipt, receiptInventoryCommand } from './trellis-exchange-evidence.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW
const S = globalThis.TrellisSeedsCore; // NEW
const same = (a, b) => canonical(a) === canonical(b); // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const refKey = ref => JSON.stringify([ref.pageId || '', ref.gardenId]); // NEW
const authorizationKey = command => 'authorization-' + digest(canonical([command.agreementId, command.termsDigest])); // NEW

/** Inventory-only decisions use the same current-object hashes and attribution as accepted content edits. */ // NEW
function inventoryResult(previous, xml, proposal) { // NEW
    if (!previous.objectVersions || !previous.attribution || xml === previous.xml) return { ...previous, xml, inventoryProtocol: 1, ...(proposal.ownerInventoryProtocol === 1 ? { ownerInventoryProtocol: 1 } : {}) }; // CHANGE
    const delta = diffObjects(previous.xml, xml), index = objects(xml), objectVersions = { ...previous.objectVersions }, attribution = { ...previous.attribution }; // NEW
    const changed = delta.changes.some(change => change.key === '*') ? [...index.keys()] : delta.changes.map(change => change.key); // NEW
    for (const key of Object.keys(objectVersions)) if (!index.has(key)) { delete objectVersions[key]; delete attribution[key]; } // NEW
    for (const key of changed) { // NEW
        const object = index.get(key); if (!object) continue; // NEW
        objectVersions[key] = { version: previous.sequence + 1, hash: object.hash }; // NEW
        attribution[key] = { id: proposal.id, kind: 'edit', userId: proposal.userId, deviceId: proposal.deviceId, at: proposal.authoredAt ?? proposal.at, key, hash: object.hash, targets: delta.targets }; // NEW
    } // NEW
    return { ...previous, xml, inventoryProtocol: 1, ...(proposal.ownerInventoryProtocol === 1 ? { ownerInventoryProtocol: 1 } : {}), attribution, objectVersions, lastEditId: proposal.id }; // CHANGE
} // NEW

/** Resolve exactly one module; a document grant never becomes authority over every garden. */ // NEW
export function inventoryContext(xml, ref, userId, at, legacyInventoryAuthority = false) { // NEW
    const parsed = inspectDiagram(xml), snapshot = permissionSnapshot(parsed); // NEW
    const page = parsed.document.pages.find(page => (page.container?.getAttribute('id') || '') === (ref.pageId || '')); // NEW
    const cells = parsed.cells.filter(cell => cell.id === ref.gardenId && cell.node.ownerDocument === page?.doc && (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')); // NEW
    const user = parsed.store.users?.find(user => user.id === userId && !user.disabled); // NEW
    requireThat(cells.length === 1 && (userId === null || user && hasCanvasAccess(parsed, userId, at)), 'Current garden access is required.'); // CHANGE: only coordinator-only maintenance resolves a module without borrowing a human account.
    const cell = cells[0], parse = (name, fallback) => JSON.parse(cell.node.getAttribute(name) || JSON.stringify(fallback)); // NEW
    const inventory = S.normalize(parse(S.ATTR, null)), plans = parse('plan_year_json', {}), references = parse('trellis_references_json', null); // NEW
    const can = (principal, capability = 'manage_seed_exchange') => !!parsed.store.users?.some(row => row.id === principal && !row.disabled) && permissions.authorize(snapshot, principal, capability, refKey(ref), at, legacyInventoryAuthority).allowed; // NEW
    return { parsed, cell, inventory, plans, references, user, can }; // NEW
} // NEW

/** A device may coordinate acceptance while the approving person is logged out; its grant must still exist. */ // NEW
export function principalAuthorized(context, row, at, canvas) { // CHANGE
    return context.can(row.principalUserId) && hasCanvasAccess(context.parsed, row.principalUserId, at) && context.parsed.store.users.some(user => user.id === row.principalUserId && user.portableIdentityId === row.principalIdentityId) && (!row.approvalDeviceId || canvas?.members.some(member => member.deviceId === row.approvalDeviceId && member.userId === row.principalUserId)); // CHANGE: recorded approvals cannot authorize new effects after their source device is removed.
} // NEW

/** Accepted origin decisions attest only an exact source obligation, using the source's pinned coordinator ancestry. */ // NEW
function originDecision(maintenance, row) { // NEW
    const certificate = maintenance.certificate, anchor = row.originAnchor; // NEW
    requireThat(anchor && certificate?.gardenEvidence && certificate.receipt, 'Accepted originating-garden evidence is required.'); // CHANGE
    let accepted; try { accepted = verifyExchangeGardenReceipt(certificate, anchor); } catch (error) { if (error.code) throw error; throw new Error('Invalid originating-garden receipt: ' + error.message); } // CHANGE
    const { receipt, proposal, coordinatorPublicKey } = accepted, submitted = proposal.exchangeRecord; // NEW
    const record = submitted?.type === 'batch' ? submitted.records?.find(record => record.type === 'trade' && record.id === row.agreementId) : submitted; // NEW: related source heads share a single accepted garden receipt.
    requireThat(verifyRecord(receipt.proposal, coordinatorPublicKey) && proposal.kind === 'exchange-record' && proposal.deviceId === receipt.deviceId && proposal.userId === 'coordination' && record?.type === 'trade' && record.id === row.agreementId && record.garden?.diagramId === anchor.diagramId, 'The originating decision belongs to a different agreement.'); // CHANGE
    return record; // NEW
} // NEW

/** An origin may compensate only the exact untransferred commitment pinned by its source garden. */ // NEW
function verifyReleaseCertificate(maintenance, row) { // NEW
    const record = originDecision(maintenance, row); // NEW
    requireThat(Array.isArray(record.release), 'The originating decision does not authorize reservation release.'); // NEW
    requireThat(record.release.some(release => release.reservationId === maintenance.reservationId && release.agreementId === row.agreementId && release.termsDigest === row.termsDigest && same(release.garden, maintenance.garden)), 'The accepted release belongs to a different obligation.'); // NEW
} // NEW

function handoverReservation(inventory, maintenance, context, proposal, canvas) { // CHANGE
    const row = inventory.reservations[maintenance.reservationId]; // CHANGE
    requireThat(row && row.agreementId === maintenance.agreementId && row.termsDigest === maintenance.termsDigest && row.lineId === maintenance.lineId, 'Choose the exact accepted whole-line reservation.'); // CHANGE
    const origin = originDecision(maintenance, row); // CHANGE
    requireThat(origin.handover?.some(intent => intent.operationId === proposal.id && intent.intentId === maintenance.intentId && intent.reservationId === maintenance.reservationId && intent.lineId === row.lineId && intent.termsDigest === row.termsDigest && row.transferLines?.length === 1 && intent.lineDigest === digest(canonical(row.transferLines[0])) && same(intent.garden, maintenance.garden)), 'The originating decision does not authorize this exact handover.'); // CHANGE
    requireThat(principalAuthorized(context, row, proposal.at, canvas), 'The original owner approval needs current authority before handover.'); // CHANGE
    return S.handover(inventory, maintenance.reservationId); // CHANGE
} // CHANGE

const cancellationKey = row => 'cancelled-' + digest(row.reservationId); // NEW: reservation identity stays immutable even when an obsolete message supplies different agreement terms.

/** The coordinator chooses an accepted approval by ID; quantities and principals never come from its maintenance payload. */ // NEW
function approvedObligation(inventory, maintenance) { // NEW
    safeId(maintenance.agreementId); safeId(maintenance.approvalId); safeId(maintenance.lineId); // NEW
    const pin = inventory.receipts[authorizationKey(maintenance)], approval = pin?.approvals?.[maintenance.approvalId]; // NEW
    const commitment = approval?.commitments.find(row => row.lineId === maintenance.lineId && row.reservationId === maintenance.reservationId); // NEW
    requireThat(pin?.kind === 'agreement-authorization' && approval && commitment, 'An accepted source approval for this exact agreement line is required.'); // NEW
    return { pin, approval, commitment }; // NEW
} // NEW

/** Prepare only a whole line authorized by its original person and the accepted originating decision. */ // NEW
function prepareReservation(previous, inventory, maintenance, context, proposal, canvas) { // NEW
    const { pin, approval, commitment } = approvedObligation(inventory, maintenance), approvalDigest = digest(canonical(approval)); // NEW
    const evidence = { agreementId: pin.agreementId, termsDigest: pin.termsDigest, originAnchor: pin.originAnchor, lineId: commitment.lineId, principalUserId: approval.principalUserId, principalIdentityId: approval.principalIdentityId, approvalDeviceId: approval.deviceId, approvalId: approval.id, approvalDigest, transferLines: [commitment.line], approvalPosition: approval.acceptedPosition }; // NEW
    const origin = originDecision(maintenance, evidence); // NEW
    requireThat(origin.prepare?.some(row => row.agreementId === pin.agreementId && row.termsDigest === pin.termsDigest && row.reservationId === commitment.reservationId && row.lineId === commitment.lineId && row.approvalId === approval.id && row.approvalDigest === approvalDigest && same(row.garden, maintenance.garden)), 'The accepted origin preparation does not match this source approval.'); // NEW
    requireThat(principalAuthorized(context, evidence, proposal.at, canvas), 'The original approving principal or device no longer has seed-trading authority.'); // NEW
    requireThat(!inventory.receipts[cancellationKey(maintenance)], 'This reservation was cancelled before preparation completed.'); // NEW
    const prior = inventory.reservations[maintenance.reservationId]; // NEW
    if (prior) { // NEW
        requireThat(Object.entries(evidence).every(([key, value]) => same(prior[key], value)), 'An existing reservation cannot change its accepted source approval.'); // NEW
        requireThat(prior.status !== 'released', 'This reservation was cancelled.'); return inventory; // NEW: uncertain retries resolve the original effect even if garden work has since paused it.
    } // NEW
    return S.reserve(inventory, maintenance.reservationId, evidence.transferLines, S.requirements(context.plans, inventory, context.references), { ...evidence, acceptedPosition: { epoch: previous.epoch, sequence: previous.sequence + 1 } }); // NEW
} // NEW

/** A release that overtakes preparation leaves a durable fence without inventing a stock effect or garden priority. */ // NEW
function releaseReservation(inventory, maintenance) { // NEW
    const prior = inventory.reservations[maintenance.reservationId]; // NEW
    const pin = inventory.receipts[authorizationKey(maintenance)]; // CHANGE
    const commitment = Object.values(pin?.approvals || {}).flatMap(approval => approval.commitments).find(row => row.reservationId === maintenance.reservationId); // CHANGE
    const row = prior || { agreementId: maintenance.agreementId, termsDigest: maintenance.termsDigest, originAnchor: pin?.originAnchor || maintenance.originAnchor, lineId: commitment?.lineId || null }; // CHANGE
    requireThat((maintenance.agreementId === undefined || row.agreementId === maintenance.agreementId) && (maintenance.termsDigest === undefined || row.termsDigest === maintenance.termsDigest), 'The accepted release belongs to a different obligation.'); // CHANGE
    verifyReleaseCertificate(maintenance, row); // NEW
    if (prior) inventory = S.release(inventory, maintenance.reservationId); // NEW
    const key = cancellationKey({ ...row, reservationId: maintenance.reservationId }); // NEW
    const cancelled = { kind: 'cancelled-reservation', agreementId: row.agreementId, termsDigest: row.termsDigest, reservationId: maintenance.reservationId, lineId: row.lineId }; // NEW
    requireThat(!inventory.receipts[key] || same(inventory.receipts[key], cancelled), 'A cancelled reservation identity cannot change its original obligation.'); // NEW
    inventory.receipts[key] = cancelled; // CHANGE
    return inventory; // NEW
} // NEW

/** An accepted origin permit names a bounded source plan. Only the source owner’s stock can satisfy it. */ // CHANGE
function maintainAmendment(previous, inventory, command, context, proposal, canvas) { // CHANGE
    const { stage, plan } = command, allowed = ['hold', 'activate', 'release']; // CHANGE
    requireThat(allowed.includes(stage) && plan?.agreementId === command.agreementId && plan.termsDigest === command.termsDigest && same(plan.garden, command.garden) && Array.isArray(plan.before) && Array.isArray(plan.after) && plan.before.length <= 128 && plan.after.length <= 128, 'Choose an exact amendment source plan.'); // CHANGE
    const pin = inventory.receipts[authorizationKey({ ...command, termsDigest: plan.baseTermsDigest })], approved = pin?.approvals?.[plan.approvalId]; // CHANGE
    requireThat(pin?.kind === 'agreement-authorization' && approved && same(approved.commitments, plan.before), 'The amendment must use this source’s accepted original commitments.'); // CHANGE
    const permit = amendmentPermit(plan, stage), origin = originDecision(command, pin); // CHANGE
    requireThat(permit.operationId === proposal.id && origin.amendment?.some(row => same(row, permit)), 'The origin has not accepted this exact amendment action.'); // CHANGE
    const needs = () => S.requirements(context.plans, inventory, context.references), authority = { ...approved, approvalDeviceId: approved.deviceId }; // CHANGE
    const evidence = { agreementId: command.agreementId, termsDigest: plan.termsDigest, originAnchor: pin.originAnchor, principalUserId: approved.principalUserId, principalIdentityId: approved.principalIdentityId, approvalDeviceId: approved.deviceId, acceptedPosition: { epoch: previous.epoch, sequence: previous.sequence + 1 } }; // CHANGE
    const holdKey = 'amendment-hold-' + permit.planDigest, hold = inventory.receipts[holdKey], deltas = amendmentDeltas(plan); // CHANGE
    if (stage === 'release') { // CHANGE
        requireThat(hold?.status !== 'activated', 'An accepted replacement cannot release its previous amendment hold.'); // CHANGE
        for (const row of deltas) inventory = S.release(inventory, row.reservationId); // CHANGE
        inventory.receipts[holdKey] = { kind: 'amendment-hold', agreementId: command.agreementId, status: 'released' }; return inventory; // CHANGE
    } // CHANGE
    requireThat(hold?.status !== 'released', 'This amendment was declined or withdrawn.'); // CHANGE
    const commitments = approvedCommitments({ garden: command.garden, commitments: plan.after }, context); // CHANGE
    if (stage === 'hold') requireThat(principalAuthorized(context, authority, proposal.at, canvas), 'The original approving device needs current authority for amendment.'); // CHANGE: once the revision is accepted, activate its lines with the original principal and pause unauthorized coverage.
    inventory = S.rebalanceReservations(inventory, needs(), { resume: true, authorized: row => principalAuthorized(context, row, proposal.at, canvas) }); // CHANGE
    const before = plan.before.map(row => inventory.reservations[row.reservationId]); // CHANGE
    const preservePaused = stage === 'activate' || !deltas.length; // CHANGE: reducing a paused obligation needs no additional coverage.
    requireThat(before.every(row => row && (row.status === 'reserved' || preservePaused && row.status === 'paused')) && !commitments.some(row => inventory.receipts[cancellationKey(row)]), 'Original commitments or revised quantities are unavailable.'); // CHANGE
    if (stage === 'hold') { // CHANGE
        for (const { reservationId, line } of deltas) inventory = S.reserve(inventory, reservationId, [line], needs(), { ...evidence, lineId: reservationId, transferLines: [line] }); // CHANGE
        requireThat(deltas.every(row => inventory.reservations[row.reservationId]?.status === 'reserved'), 'Garden work has paused the additional quantities.'); // CHANGE
        inventory.receipts[holdKey] = { kind: 'amendment-hold', agreementId: command.agreementId, status: 'held' }; return inventory; // CHANGE
    } // CHANGE
    requireThat(hold?.status === 'held' && deltas.every(row => ['reserved', 'paused'].includes(inventory.reservations[row.reservationId]?.status)), 'Wait for the accepted additional source coverage.'); // CHANGE
    for (const row of [...plan.before, ...deltas]) inventory = S.release(inventory, row.reservationId); // CHANGE
    const oldOrders = new Map(plan.before.map((row, index) => [S.key(row.line), before[index].order])); // CHANGE
    for (const row of commitments) { // CHANGE
        const line = { cropRef: row.line.cropRef, varietyRef: row.line.varietyRef || '', seeds: row.line.seeds }; // CHANGE
        const order = oldOrders.get(S.key(row.line)) || Math.max(0, ...Object.values(inventory.reservations).map(record => record.order || 0)) + 1; // CHANGE
        requireThat(!inventory.reservations[row.reservationId], 'The replacement reservation already has a different accepted identity.'); // CHANGE
        inventory.reservations[row.reservationId] = { ...evidence, lineId: row.lineId, transferLines: [row.line], lines: [line], status: 'paused', generation: 1, order }; // CHANGE
    } // CHANGE
    const { approvals, ...basePin } = pin, key = authorizationKey(command); // CHANGE
    const previousPin = inventory.receipts[key]; // CHANGE
    const revisedPin = { ...basePin, termsDigest: command.termsDigest }; // CHANGE
    if (previousPin) { const { approvals: _historic, ...previousScope } = previousPin; requireThat(same(previousScope, revisedPin), 'Revised source terms already have a different trust anchor.'); } // CHANGE
    inventory.receipts[key] = { ...revisedPin, approvals: { ...(previousPin?.approvals || {}), [proposal.id]: { ...approved, id: proposal.id, commitments, acceptedPosition: evidence.acceptedPosition } } }; // CHANGE
    inventory.receipts[holdKey] = { kind: 'amendment-hold', agreementId: command.agreementId, status: 'activated' }; return S.rebalanceReservations(inventory, needs(), { resume: true, authorized: row => principalAuthorized(context, row, proposal.at, canvas) }); // CHANGE
} // CHANGE

/** Only an exact terminal origin permit can retire active source obligations; all evidence is archived by the owner adapter. */ // CHANGE
function settleAgreement(inventory, maintenance, proposal) { // CHANGE
    const pins = Object.values(inventory.receipts).filter(row => row.kind === 'agreement-authorization' && row.agreementId === maintenance.agreementId); // CHANGE
    const originAnchor = pins[0]?.originAnchor || maintenance.originAnchor; // CHANGE
    requireThat(pins.every(row => same(row.originAnchor, originAnchor)), 'The source agreement changed its pinned origin.'); // CHANGE
    const record = originDecision(maintenance, { agreementId: maintenance.agreementId, originAnchor }); // CHANGE
    requireThat(record.settlement?.some(row => row.operationId === proposal.id && row.agreementId === maintenance.agreementId && row.termsDigest === maintenance.termsDigest && same(row.garden, maintenance.garden)), 'The origin has not accepted this exact source settlement.'); // CHANGE
    const next = S.normalize(inventory); // CHANGE
    requireThat(!Object.values(next.reservations).some(row => row.agreementId === maintenance.agreementId && ['reserved', 'paused'].includes(row.status)), 'Release all remaining local reservations before settling.'); // CHANGE
    for (const ledger of [next.reservations, next.receipts]) for (const [id, row] of Object.entries(ledger)) if (row.agreementId === maintenance.agreementId) delete ledger[id]; // CHANGE
    return next; // CHANGE
} // CHANGE

/** Only the existing coordinator may derive background coverage or apply an accepted compensation certificate. */ // NEW
export function inventoryMaintenanceState(previous, proposal, canvas, context) { // CHANGE: automatic maintenance can reduce a private owner account without a public XML write.
    const maintenance = proposal.maintenance; // NEW
    requireThat(proposal.deviceId === canvas.coordinatorDeviceId && proposal.userId === 'coordination' && maintenance?.garden?.diagramId === canvas.diagramId && ['revalidate', 'release', 'prepare', 'handover', 'amendment', 'settle'].includes(maintenance.kind), 'Only the current garden coordinator may maintain inventory commitments.'); // CHANGE
    requireThat(Object.keys(maintenance).every(key => ['kind', 'garden', 'reservationId', 'agreementId', 'termsDigest', 'approvalId', 'lineId', 'intentId', 'certificate', 'originAnchor', 'stage', 'plan'].includes(key)), 'Inventory maintenance cannot supply principals, quantities or accounting effects.'); // CHANGE
    let inventory = context.inventory; // NEW
    if (!['revalidate', 'amendment', 'settle'].includes(maintenance.kind)) safeId(maintenance.reservationId); // NEW
    if (maintenance.kind === 'settle') { requireThat(previous.ownerWorkspaceProtocol === 2, 'Source settlement requires the private owner accounting archive.'); return settleAgreement(inventory, maintenance, proposal); } // CHANGE
    if (maintenance.kind === 'amendment') return maintainAmendment(previous, inventory, maintenance, context, proposal, canvas); // CHANGE
    if (maintenance.kind === 'release') inventory = releaseReservation(inventory, maintenance); // CHANGE: safe cleanup needs no missing planning definitions and cannot reverse a physical transfer.
    else { // NEW
        inventory = S.rebalanceReservations(inventory, S.requirements(context.plans, inventory, context.references), { resume: true, authorized: row => principalAuthorized(context, row, proposal.at, canvas) }); // NEW
        if (maintenance.kind === 'prepare') inventory = prepareReservation(previous, inventory, maintenance, context, proposal, canvas); // NEW
        if (maintenance.kind === 'handover') inventory = handoverReservation(inventory, maintenance, context, proposal, canvas); // CHANGE
    } // NEW
    return inventory; // CHANGE
} // CHANGE
export function applyInventoryMaintenance(previous, proposal, canvas, legacyInventoryAuthority = false) { // CHANGE
    const context = inventoryContext(previous.xml, proposal.maintenance?.garden || {}, null, proposal.at, legacyInventoryAuthority); // CHANGE
    context.cell.node.setAttribute(S.ATTR, JSON.stringify(inventoryMaintenanceState(previous, proposal, canvas, context))); // CHANGE
    return inventoryResult(previous, context.parsed.document.serialize(), proposal); // CHANGE
} // CHANGE

/** Renew an unchanged garden obligation after its original approving delegate loses authority. */ // NEW
function replaceReservation(input, command, context, at, acceptedPosition, canvas, proposal) { // CHANGE
    safeId(command.replacesReservationId); // NEW
    const inventory = S.normalize(input), previous = inventory.reservations[command.replacesReservationId], existing = inventory.reservations[command.reservationId]; // NEW
    requireThat(previous && command.replacesReservationId !== command.reservationId, 'Choose the previous source reservation for authority renewal.'); // NEW
    requireThat(previous.agreementId === command.agreementId && previous.termsDigest === command.termsDigest && previous.lineId === command.lineId && same(previous.transferLines, command.lines) && same(previous.originAnchor || null, command.originAnchor || null), 'Authority renewal cannot change approved terms or line identity.'); // CHANGE
    if (existing) { requireThat(previous.replacedBy === command.reservationId && existing.replacesReservationId === command.replacesReservationId && existing.status !== 'released', 'The renewed reservation changed or was released.'); return inventory; } // NEW
    requireThat(previous.status === 'paused' && !previous.replacedBy && !principalAuthorized(context, previous, at, canvas), 'Only a paused obligation with revoked original authority may renew its approving principal.'); // CHANGE
    previous.status = 'released'; previous.replacedBy = command.reservationId; // NEW
    const renewed = { ...structuredClone(previous), status: 'paused', principalUserId: context.user.id, principalIdentityId: context.user.portableIdentityId, lineId: command.lineId || command.reservationId, generation: (previous.generation || 1) + 1, replacesReservationId: command.replacesReservationId, authorizationPosition: acceptedPosition }; // NEW
    if (previous.approvalDeviceId) { renewed.approvalDeviceId = proposal.deviceId; renewed.authorizationOperationId = proposal.id; delete renewed.approvalId; delete renewed.approvalDigest; delete renewed.approvalPosition; } // NEW: a newly signed source approval must not retain a removed delegate's proof identity.
    delete renewed.replacedBy; inventory.reservations[command.reservationId] = renewed; // NEW
    return S.rebalanceReservations(inventory, S.requirements(context.plans, inventory, context.references), { resume: true, authorized: row => principalAuthorized(context, row, at, canvas) }); // CHANGE
} // NEW

/** Source receipt trust starts at the recipient garden's accepted community bootstrap. */ // NEW
function receivedLines(previous, command, inventory) { // CHANGE
    const source = command.source, pin = inventory.receipts[authorizationKey(command)]; // CHANGE
    if (source?.receipt?.payload?.proposal?.payload?.kind === 'workspace-maintenance') return receivedOwnerLine(command, pin); // CHANGE
    const bootstrap = pin ? source?.communityEntry || previous.community?.bootstrap?.payload?.data?.entry : previous.community?.bootstrap?.payload?.data?.entry; // NEW
    requireThat(bootstrap && source?.communityProof && source.receipt, 'Verified source handover evidence is required.'); // NEW
    if (pin) requireThat(pin.kind === 'agreement-authorization' && pin.communityId === bootstrap.id && pin.genesisHash === bootstrap.genesisHash, 'The private agreement has a different pinned community trust anchor.'); // NEW
    const authority = communityProofFacts(source.communityProof, bootstrap); // NEW
    const receipt = source.receipt.payload, request = receipt?.proposal?.payload, handover = receiptInventoryCommand(source, request); // CHANGE: disclose and verify only this encrypted source command.
    const garden = authority.garden(receipt?.shareId); // NEW
    requireThat(garden, 'The source garden has no trusted community registration.'); // NEW
    if (pin) requireThat(pin.sources.some(approved => same(approved.anchor, garden.anchor) && approved.garden.diagramId === handover?.garden?.diagramId && refKey(approved.garden) === refKey(handover.garden)), 'This source garden was not approved for the private agreement.'); // CHANGE
    const evidence = source.gardenEvidence || authority.evidence(garden.anchor.shareId); // CHANGE: a physical handover retains its valid source epoch after coordinator handoff.
    const verified = verifyGardenEvidence(evidence, garden.anchor); // NEW
    verifyExchangeGardenReceipt({ receipt: source.receipt, gardenEvidence: evidence }, garden.anchor); // CHANGE: the source's acknowledged successor can attest an earlier accepted handover receipt.
    requireThat(receipt.diagramId === garden.anchor.diagramId && request.shareId === receipt.shareId && request.diagramId === receipt.diagramId && request.id === receipt.id && Number.isSafeInteger(receipt.sequence) && receipt.sequence > 0, 'Source receipt scope does not match its registered garden.'); // NEW
    requireThat(handover?.kind === 'handover' && handover.agreementId === command.agreementId && handover.termsDigest === command.termsDigest, 'Source handover belongs to different agreement terms.'); // CHANGE
    requireThat(handover.garden?.diagramId === receipt.diagramId && handover.lines.every(line => line.from?.diagramId === receipt.diagramId && refKey(line.from) === refKey(handover.garden)), 'Source handover lines do not belong to the attested garden.'); // NEW
    const lines = handover.lines.filter(line => line.to?.diagramId === command.garden.diagramId && refKey(line.to) === refKey(command.garden)); // NEW
    requireThat(lines.length > 0 && Array.isArray(command.lines) && command.lines.length === lines.length, 'Map every incoming handover line exactly once.'); // NEW
    return { receiptId: 'source-' + digest(canonical({ shareId: receipt.shareId, reservationId: handover.reservationId, agreementId: handover.agreementId, termsDigest: handover.termsDigest, garden: command.garden })), lines: lines.map((line, index) => { // CHANGE: one physical transfer cannot be received twice under different retry IDs.
        const mapped = command.lines[index]; // NEW
        requireThat(mapped.seeds === line.seeds && mapped.sourceIndex === index, 'An incoming mapping cannot alter the transferred quantity.'); // NEW
        S.key(mapped); return { cropRef: mapped.cropRef, varietyRef: mapped.varietyRef || '', seeds: line.seeds }; // NEW
    }) }; // CHANGE
} // NEW

/** Receive one whole line from a pinned project using its accepted debit and origin permit. */ // CHANGE
function receivedOwnerLine(command, pin) { // CHANGE
    const source = command.source, line = source.line; // CHANGE
    const binding = pin?.sources?.find(row => row.anchor.shareId === source.receipt.payload.shareId && line?.from?.diagramId === row.garden.diagramId && refKey(line.from) === refKey(row.garden)); // CHANGE
    requireThat(binding && line.to?.diagramId === command.garden.diagramId && refKey(line.to) === refKey(command.garden), 'Choose a pinned whole-line transfer to this receiving garden.'); // CHANGE
    const { proposal } = verifyExchangeGardenReceipt(source, binding.anchor), handover = proposal.maintenance; // CHANGE
    requireThat(handover?.kind === 'handover' && handover.agreementId === command.agreementId && handover.termsDigest === command.termsDigest && same(handover.garden, binding.garden), 'The source debit belongs to different agreement terms.'); // CHANGE
    const origin = originDecision(handover, pin); // CHANGE
    requireThat(origin.handover?.some(row => row.operationId === proposal.id && row.intentId === handover.intentId && row.reservationId === handover.reservationId && row.lineDigest === digest(canonical(line))), 'The received line differs from the originating handover.'); // CHANGE
    const mapped = command.lines?.[0]; // CHANGE
    requireThat(command.lines?.length === 1 && mapped?.sourceIndex === 0 && mapped.seeds === line.seeds, 'Receive the entire line and map it to an accepted crop.'); // CHANGE
    return { receiptId: 'source-' + digest(canonical([binding.anchor.shareId, handover.reservationId, command.agreementId, command.termsDigest, command.garden])), lines: [{ cropRef: mapped.cropRef, varietyRef: mapped.varietyRef || '', seeds: line.seeds }] }; // CHANGE
} // CHANGE

/** Restrict approvals to inventory effects; private prices, pickup details and messages remain encrypted. */ // NEW
function approvedCommitments(command, context) { // NEW
    requireThat(Array.isArray(command.commitments) && command.commitments.length <= 128, 'Approve a bounded set of whole source lines.'); // NEW
    const gardenReference = garden => { // NEW
        requireThat(garden && Object.keys(garden).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)) && typeof garden.gardenId === 'string' && garden.gardenId.length > 0 && garden.gardenId.length <= 1000 && typeof (garden.pageId || '') === 'string' && (garden.pageId || '').length <= 1000, 'Choose an exact garden reference for each approved line.'); safeId(garden.diagramId); // NEW
    }; // NEW
    const commitments = command.commitments.map(commitment => { // NEW
        requireThat(commitment && Object.keys(commitment).every(key => ['lineId', 'reservationId', 'line'].includes(key)), 'Only source-line accounting belongs in approval evidence.'); // NEW
        safeId(commitment.lineId); safeId(commitment.reservationId); const line = commitment.line; // NEW
        requireThat(line && Object.keys(line).every(key => ['cropRef', 'varietyRef', 'seeds', 'from', 'to'].includes(key)) && Number.isSafeInteger(line.seeds) && line.seeds > 0, 'Approve a positive whole seed count without private terms.'); // NEW
        gardenReference(line.from); gardenReference(line.to); // NEW
        requireThat(line.from.diagramId === command.garden.diagramId && refKey(line.from) === refKey(command.garden) && (line.to.diagramId !== line.from.diagramId || refKey(line.to) !== refKey(line.from)), 'Approve only lines leaving this source garden.'); // NEW
        S.validateDefinitions([line], context.references); // NEW
        return { lineId: commitment.lineId, reservationId: commitment.reservationId, line: structuredClone(line) }; // NEW
    }).sort((left, right) => left.lineId.localeCompare(right.lineId, 'en')); // NEW
    requireThat(new Set(commitments.map(row => row.lineId)).size === commitments.length && new Set(commitments.map(row => row.reservationId)).size === commitments.length, 'Approve each source line and reservation identity once.'); // NEW
    return commitments; // NEW
} // NEW

/** Pin public trust and explicitly approved source effects in the existing protected inventory receipt ledger. */ // NEW
function authorizeAgreement(previous, inventory, command, context, proposal, canvas) { // CHANGE
    requireThat(Object.keys(command).every(key => ['kind', 'garden', 'actorIdentityId', 'agreementId', 'termsDigest', 'communityProof', 'authorization', 'originAnchor', 'sources', 'commitments', 'pickupRevision'].includes(key)), 'Agreement authorization cannot store private terms or supplied authority.'); // NEW
    const key = authorizationKey(command), prior = inventory.receipts[key], bootstrap = previous.community?.bootstrap?.payload?.data?.entry; // CHANGE
    requireThat(command.originAnchor && Array.isArray(command.sources) && command.sources.length > 0 && command.sources.length <= 128, 'Choose the pinned originating and source gardens.'); // CHANGE
    // Existing pins retain discovery provenance. Renewing current garden approval never reopens or expands that discovery decision. // NEW
    let authority; // NEW
    if (!prior) { // NEW
        requireThat(bootstrap && command.communityProof, 'Current community evidence and the approved source gardens are required.'); // CHANGE
        authority = communityProofFacts(command.communityProof, bootstrap); // CHANGE
        if (command.authorization) verifyCommunityProofAuthorization(command.authorization, command.communityProof, bootstrap, command.authorization.intent); // NEW // CHANGE
        requireThat(authority.member(context.user.portableIdentityId), 'Current community membership is required for a new agreement authorization.'); // CHANGE
        requireThat(same(authority.garden(command.originAnchor.shareId)?.anchor, command.originAnchor), 'The originating garden has no trusted community registration.'); // CHANGE
    } // NEW
    const sources = command.sources.map(source => { // NEW
        requireThat(source && Object.keys(source).every(key => ['anchor', 'garden'].includes(key)) && source.garden && Object.keys(source.garden).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)), 'Only public garden references belong in agreement authorization evidence.'); // NEW
        const registered = (prior ? prior.sources.find(garden => same(garden.anchor, source.anchor)) : authority.garden(source.anchor.shareId, source.anchor.diagramId)), proof = authority && registered && authority.evidence(registered.anchor.shareId); // CHANGE
        requireThat(registered && source.garden?.diagramId === registered.anchor.diagramId && typeof source.garden.gardenId === 'string' && source.garden.gardenId && (!authority || proof.payload.exchangeScopes?.some(scope => scope.gardenId === source.garden.gardenId && (scope.pageId || '') === (source.garden.pageId || '') && scope.capabilities.includes('manage_seed_exchange'))), 'Each private source needs coordinator-attested seed-trading authority.'); // CHANGE
        return { anchor: structuredClone(registered.anchor), garden: { diagramId: source.garden.diagramId, pageId: source.garden.pageId || '', gardenId: source.garden.gardenId } }; // NEW
    }).sort((left, right) => canonical(left).localeCompare(canonical(right), 'en')); // NEW
    requireThat(new Set(sources.map(source => canonical(source))).size === sources.length, 'Authorize each source garden once.'); // NEW
    const pinned = { kind: 'agreement-authorization', agreementId: command.agreementId, termsDigest: command.termsDigest, communityId: prior?.communityId || bootstrap.id, genesisHash: prior?.genesisHash || bootstrap.genesisHash, originAnchor: structuredClone(command.originAnchor), sources }; // CHANGE
    const { approvals, ...priorPin } = prior || {}; // NEW
    requireThat(!prior || same(priorPin, pinned), 'An authorized agreement cannot change its pinned sources or terms.'); // CHANGE
    if (approvals) pinned.approvals = structuredClone(approvals); // NEW
    if (command.commitments !== undefined) { // NEW
        requireThat(canvas?.members.some(member => member.deviceId === proposal.deviceId && member.userId === proposal.userId), 'A currently approved garden device must record source approval.'); // NEW
        const commitments = approvedCommitments(command, context); // NEW
        const approval = { id: proposal.id, principalUserId: proposal.userId, principalIdentityId: context.user.portableIdentityId, deviceId: proposal.deviceId, commitments, acceptedPosition: { epoch: previous.epoch, sequence: previous.sequence + 1 } }; // NEW
        const existing = pinned.approvals?.[proposal.id]; // NEW
        requireThat(!existing || same({ ...existing, acceptedPosition: approval.acceptedPosition }, approval), 'An approval ID cannot change its principal or whole source lines.'); // NEW
        pinned.approvals ||= {}; pinned.approvals[proposal.id] = existing || approval; // NEW
    } // NEW
    inventory.receipts[key] = pinned; return inventory; // CHANGE
} // NEW

/** The reducer runs identically during acceptance and bounded-tail verification; it has no I/O. */ // NEW
export function inventoryCommandState(previous, proposal, canvas, context) { // CHANGE: reuse the existing domain rules for an encrypted owner account.
    const command = proposal.inventory; // NEW
    requireThat(command && ['approve', 'authorize', 'reserve', 'release', 'handover', 'receive', 'revalidate'].includes(command.kind) && command.garden?.diagramId === proposal.diagramId, 'Unsupported garden inventory command.'); // CHANGE
    requireThat(context.user.portableIdentityId && context.user.portableIdentityId === command.actorIdentityId && context.can(proposal.userId), 'Current authenticated seed-trading authority is required.'); // NEW
    let inventory = context.inventory; // NEW
    const needs = S.requirements(context.plans, inventory, context.references); // NEW
    const authorized = row => principalAuthorized(context, row, proposal.at, canvas); // CHANGE
    inventory = S.rebalanceReservations(inventory, needs, { resume: true, authorized }); // NEW
    if (command.kind !== 'revalidate') { // NEW
        safeId(command.agreementId); // NEW
        requireThat(typeof command.termsDigest === 'string' && /^[a-f0-9]{64}$/.test(command.termsDigest), 'Immutable agreement terms are required.'); // NEW
        if (!['approve', 'authorize'].includes(command.kind)) safeId(command.reservationId); // CHANGE
        const prior = ['approve', 'authorize'].includes(command.kind) ? null : inventory.reservations[command.reservationId]; // CHANGE
        if (prior) requireThat(prior.agreementId === command.agreementId && prior.termsDigest === command.termsDigest, 'Reservation terms cannot change.'); // NEW
        if (command.kind === 'approve' || command.kind === 'authorize') { // CHANGE
            inventory = authorizeAgreement(previous, inventory, command, context, proposal, canvas); // CHANGE
            if (command.kind === 'approve') for (const commitment of approvedCommitments(command, context)) { // CHANGE: owner approval and every outgoing reservation share one accepted local transaction.
                const reservation = inventory.reservations[commitment.reservationId]; // CHANGE
                const activeLine = Object.entries(inventory.reservations).find(([, row]) => row.agreementId === command.agreementId && row.termsDigest === command.termsDigest && row.lineId === commitment.lineId && row.status !== 'released' && !row.replacedBy); // CHANGE
                requireThat(!activeLine || activeLine[0] === commitment.reservationId || activeLine[1].status === 'paused' && !principalAuthorized(context, activeLine[1], proposal.at, canvas), 'An existing line commitment must be reused; completed physical transfers cannot acquire a new reservation identity.'); // CHANGE
                requireThat(!inventory.receipts[cancellationKey(commitment)] && (!reservation || reservation.agreementId === command.agreementId && reservation.termsDigest === command.termsDigest && same(reservation.transferLines, [commitment.line]) && (reservation.status === 'handed-over' || reservation.principalIdentityId === command.actorIdentityId)), 'An existing commitment cannot be rebound or restored after cancellation.'); // CHANGE
                if (reservation?.status === 'handed-over') continue; // CHANGE: review preserves a completed physical transfer and its original author.
                const replaced = Object.entries(inventory.reservations).find(([id, row]) => id !== commitment.reservationId && row.agreementId === command.agreementId && row.termsDigest === command.termsDigest && row.lineId === commitment.lineId && row.status === 'paused' && !row.replacedBy && !principalAuthorized(context, row, proposal.at, canvas)); // CHANGE
                if (!reservation && replaced) { // CHANGE
                    inventory = replaceReservation(inventory, { ...command, reservationId: commitment.reservationId, replacesReservationId: replaced[0], lineId: commitment.lineId, lines: [commitment.line] }, context, proposal.at, { epoch: previous.epoch, sequence: previous.sequence + 1 }, canvas, proposal); // CHANGE
                    requireThat(inventory.reservations[commitment.reservationId].status === 'reserved', 'Garden work has paused this commitment.'); continue; // CHANGE
                } // CHANGE
                inventory = S.reserve(inventory, commitment.reservationId, [commitment.line], needs, { agreementId: command.agreementId, termsDigest: command.termsDigest, lineId: commitment.lineId, principalUserId: proposal.userId, principalIdentityId: command.actorIdentityId, approvalDeviceId: proposal.deviceId, originAnchor: command.originAnchor, transferLines: [commitment.line], acceptedPosition: { epoch: previous.epoch, sequence: previous.sequence + 1 } }); // CHANGE
                requireThat(inventory.reservations[commitment.reservationId].status === 'reserved', 'Garden work has paused this commitment.'); // CHANGE
            } // CHANGE
        } // CHANGE
        else if (command.kind === 'reserve') { // CHANGE
            requireThat(!inventory.receipts[cancellationKey(command)], 'This reservation was cancelled before preparation completed.'); // NEW
            requireThat(Array.isArray(command.lines) && command.lines.length === 1, 'Reserve each whole agreement line separately.'); // NEW
            safeId(command.lineId || command.reservationId); // NEW
            if (command.originAnchor) { safeId(command.originAnchor.shareId); safeId(command.originAnchor.diagramId); requireThat(typeof command.originAnchor.genesisCoordinatorPublicKey === 'string' && command.originAnchor.genesisCoordinatorPublicKey, 'Pin the originating garden coordinator before reserving seeds.'); } // NEW
            if (prior) requireThat(same(prior.transferLines, command.lines) && prior.principalIdentityId === command.actorIdentityId && prior.lineId === (command.lineId || command.reservationId) && same(prior.originAnchor || null, command.originAnchor || null) && (prior.replacesReservationId || null) === (command.replacesReservationId || null), 'An existing reservation cannot change its line, destinations, coordinator or approval identity.'); // CHANGE
            requireThat(Array.isArray(command.lines) && command.lines.length > 0 && command.lines.every(line => line.from?.diagramId === proposal.diagramId && refKey(line.from) === refKey(command.garden) && line.to && line.to.diagramId && line.to.gardenId && (line.to.diagramId !== proposal.diagramId || refKey(line.to) !== refKey(command.garden))), 'Each reserved line must transfer from the authorized source to a different receiving garden.'); // CHANGE
            S.validateDefinitions(command.lines, context.references); // NEW
            if (command.replacesReservationId) { inventory = replaceReservation(inventory, command, context, proposal.at, { epoch: previous.epoch, sequence: previous.sequence + 1 }, canvas, proposal); } // CHANGE
            else { // NEW
                inventory = S.reserve(inventory, command.reservationId, command.lines, needs, { agreementId: command.agreementId, termsDigest: command.termsDigest, lineId: command.lineId || command.reservationId, ...(command.originAnchor ? { originAnchor: command.originAnchor } : {}), principalUserId: proposal.userId, principalIdentityId: command.actorIdentityId, transferLines: command.lines, acceptedPosition: { epoch: previous.epoch, sequence: previous.sequence + 1 } }); // CHANGE
                requireThat(inventory.reservations[command.reservationId].status === 'reserved', 'Garden work has paused this reservation.'); // NEW
            } // NEW
        } else if (command.kind === 'release') { // NEW
            inventory = S.release(inventory, command.reservationId); // NEW
        } else if (command.kind === 'handover') { // NEW
            requireThat(prior && prior.generation === command.expectedGeneration && same(command.lines, prior.transferLines), 'Reservation evidence changed; revalidate before handover.'); // NEW
            requireThat(command.lines.every(line => line.from?.diagramId === proposal.diagramId && refKey(line.from) === refKey(command.garden)), 'Handover lines do not belong to this source garden.'); // NEW
            requireThat(command.expectedPosition?.epoch === previous.epoch && command.expectedPosition.sequence === previous.sequence, 'Garden state changed; revalidate before handover.'); // NEW
            inventory = S.handover(inventory, command.reservationId); // NEW
        } else { // NEW
            const incoming = receivedLines(previous, command, inventory); S.validateDefinitions(incoming.lines, context.references); // CHANGE
            for (const line of incoming.lines) if (!inventory.items.some(item => S.key(item) === S.key(line))) inventory.items.push({ cropRef: line.cropRef, varietyRef: line.varietyRef, seeds: 0, unit: 'seed', seedsPerUnit: 1 }); // NEW: an approved receipt may initialize a previously unstocked accepted variety.
            inventory = S.receive(inventory, incoming.receiptId, incoming.lines); // CHANGE
            if (previous.ownerWorkspaceProtocol === 2) inventory.receipts[incoming.receiptId].agreementId = command.agreementId; // CHANGE: terminal settlement archives the receipt fence with its agreement.
        } // NEW
    } // NEW
    return inventory; // CHANGE
} // CHANGE

/** Existing garden-record callers remain isolated from the new encrypted account adapter. */ // CHANGE
export function applyInventoryCommand(previous, proposal, canvas, legacyInventoryAuthority = false) { // CHANGE
    const command = proposal.inventory, context = inventoryContext(previous.xml, command?.garden || {}, proposal.userId, proposal.at, command?.kind === 'approve' ? false : legacyInventoryAuthority); // CHANGE
    context.cell.node.setAttribute(S.ATTR, JSON.stringify(inventoryCommandState(previous, proposal, canvas, context))); // CHANGE
    return inventoryResult(previous, context.parsed.document.serialize(), proposal); // CHANGE
} // CHANGE
