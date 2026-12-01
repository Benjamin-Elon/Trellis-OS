import { cloneGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { projectAuthorityRecord, projectAuthorityParent } from './trellis-coordinator-policy.js'; // NEW
/** Verify source accounting across the existing coordinator ancestry without disclosing a private canvas. */ // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, safeId, verifyRecord, hasCanvasAccess, signRecord, SYNC_PROTOCOL } from './trellis-share-protocol.js'; // CHANGE
import { verifyGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { permissions, permissionSnapshot } from './trellis-permission-policy.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW
const sameGarden = (left, right) => left?.diagramId === right?.diagramId && (left?.pageId || '') === (right?.pageId || '') && left?.gardenId === right?.gardenId; // NEW

/** Shared with discovery: current accepted Users policy grants capabilities, and membership binds approved devices. */ // NEW
export function exchangeGardenPrincipals(parsed, canvas, at, gardens, capabilities = ['manage_seed_exchange', 'manage_csa', 'publish_csa']) { // CHANGE
    requireThat(Array.isArray(capabilities) && capabilities.length > 0 && capabilities.every(capability => ['manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(capability)), 'Choose supported source authority capabilities.'); // NEW
    let selected = null; // NEW
    if (gardens !== undefined) { // NEW
        requireThat(Array.isArray(gardens) && gardens.length > 0 && gardens.length <= 128 && gardens.every(garden => garden?.diagramId === canvas.diagramId && Object.keys(garden).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)) && typeof garden.gardenId === 'string' && garden.gardenId && typeof (garden.pageId || '') === 'string'), 'Choose exact current source gardens for private authority.'); // NEW
        selected = new Set(gardens.map(garden => canonical([garden.pageId || '', garden.gardenId]))); requireThat(selected.size === gardens.length, 'Private authority scopes cannot repeat a garden.'); // NEW
    } // NEW
    const members = (parsed.store.users || []).filter(user => user.portableIdentityId && !user.disabled && hasCanvasAccess(parsed, user.id)).map(user => ({ identityId: user.portableIdentityId, userId: user.id, admin: !!user.admin, devices: canvas.members.filter(device => device.userId === user.id).map(device => ({ deviceId: device.deviceId, publicKey: device.publicKey })) })); // NEW
    const policy = permissionSnapshot(parsed), exchangeScopes = []; // NEW
    for (const cell of parsed.cells.filter(cell => cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')) { // NEW
        const pageId = parsed.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || '', key = JSON.stringify([pageId, cell.id]); // NEW
        if (selected && !selected.has(key)) continue; // NEW
        for (const member of members) { // NEW
            const granted = capabilities.filter(capability => permissions.authorize(policy, member.userId, capability, key, at).allowed); // CHANGE
            if (granted.length) exchangeScopes.push({ identityId: member.identityId, pageId, gardenId: cell.id, capabilities: granted }); // CHANGE
        } // NEW
    } // NEW
    return { members: selected ? members.filter(member => exchangeScopes.some(scope => scope.identityId === member.identityId)) : members, exchangeScopes }; // CHANGE: private challenges omit unrelated garden grants and portable identities.
} // NEW

/** Source owners attest a single accepted position; neither canvas contents nor seed balances enter the response. */ // NEW
export function attestExchangeAuthority({ parsed, canvas, state, coordination, deviceId, privateKey, at, gardens, capabilities }) { // CHANGE
    const position = { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }; // NEW
    requireThat(deviceId === canvas.coordinatorDeviceId && same(projectAuthorityRecord(coordination)?.payload?.parent, position) && projectAuthorityRecord(coordination).payload.deviceId === deviceId && same(projectAuthorityRecord(coordination).payload.members, canvas.members) && projectAuthorityRecord(coordination).payload.candidates.some(candidate => candidate.deviceId === deviceId && candidate.publicKey === canvas.coordinatorPublicKey), 'The source authority changed while its proof was prepared.'); // NEW
    const descriptor = { ...(canvas.protocolVersion >= 6 ? { genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey } : {}), shareId: canvas.shareId, diagramId: canvas.diagramId, membershipVersion: canvas.membershipVersion || 0, coordinatorPublicKey: canvas.coordinatorPublicKey }; // NEW
    const evidence = signRecord({ schema: SYNC_PROTOCOL.community, kind: 'garden-evidence', descriptor, revision: state.sequence + 1, coordination, ...exchangeGardenPrincipals(parsed, canvas, at, gardens, capabilities), ...(gardens !== undefined || capabilities !== undefined ? { privateAuthority: true } : {}), binding: state.community?.binding || null, deleted: false }, privateKey); // CHANGE
    verifyGardenEvidence(evidence, { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }); // NEW
    return { evidence, position }; // NEW
} // NEW

/** Bind an encryption endpoint to the selected coordinator; its signature alone does not establish current authority. */ // NEW
export function verifyExchangeCoordinatorEndpoint(endpoint, authority) { // NEW
    const value = endpoint?.payload, coordinator = projectAuthorityRecord(authority.coordination).payload; // NEW
    requireThat(value?.schema === SYNC_PROTOCOL.community && value.kind === 'community-endpoint' && value.deviceId === coordinator.deviceId && value.publicKey === authority.descriptor.coordinatorPublicKey && verifyRecord(endpoint, value.publicKey), 'The private endpoint does not belong to the current originating coordinator.'); // NEW
    try { // NEW
        const key = value.exchangeKey; requireThat(key?.kty === 'EC' && key.crv === 'P-256' && !Object.hasOwn(key, 'd'), 'Invalid coordinator encryption key.'); // NEW
        requireThat(crypto.createPublicKey({ key, format: 'jwk' }).asymmetricKeyDetails?.namedCurve === 'prime256v1', 'Invalid coordinator encryption curve.'); // NEW
    } catch (_) { requireThat(false, 'Invalid coordinator encryption key.'); } // NEW
    return value; // NEW
} // NEW

/** A caller-generated nonce binds live source authority, its exact accepted position and the current reply endpoint. */ // NEW
export function verifyExchangeAuthorityResponse(record, { anchor, nonce }) { // NEW
    safeId(nonce); const value = record?.payload, proof = verifyGardenEvidence(value?.evidence, anchor); // NEW
    const endpoint = verifyExchangeCoordinatorEndpoint(value.coordinatorEndpoint, proof); // NEW
    requireThat(value.schema === 1 && value.kind === 'exchange-authority-response' && value.contractRevision === SYNC_PROTOCOL.contractRevision && value.nonce === nonce && value.shareId === anchor.shareId && value.diagramId === anchor.diagramId && value.authorDeviceId === endpoint.deviceId && same(value.position, projectAuthorityRecord(proof.coordination).payload.parent) && verifyRecord(record, endpoint.publicKey), 'The source response does not match this live authority challenge.'); // NEW
    requireThat(Object.keys(value).every(key => ['schema', 'kind', 'contractRevision', 'authorDeviceId', 'shareId', 'diagramId', 'nonce', 'evidence', 'position', 'coordinatorEndpoint'].includes(key)), 'Source authority responses contain routing and permission evidence only.'); // NEW
    return { evidence: cloneGardenEvidence(value.evidence), position: structuredClone(value.position), coordinatorEndpoint: structuredClone(value.coordinatorEndpoint) }; // NEW
} // NEW

/** A newly delivered proof cannot replace a known selected epoch with its predecessor or a sibling. */ // NEW
export function requireExchangeAuthorityProgress(previousRecord, nextRecord, anchor) { // NEW
    const next = verifyGardenEvidence(nextRecord, anchor); if (!previousRecord) return next; // NEW
    const previous = projectAuthorityRecord(verifyGardenEvidence(previousRecord, anchor).coordination).payload; checkPositionProgress({ ...previous.parent, deviceId: previous.deviceId }, next); // NEW
    return next; // NEW
} // NEW
/** Compare an accepted minimal contact position with a fully verified current origin, without publishing the private source policy. */ // NEW
export function requireExchangePositionProgress(previous, nextRecord, anchor) { // NEW
    safeId(previous?.epoch); safeId(previous?.deviceId); requireThat(Number.isSafeInteger(previous.sequence) && previous.sequence >= 0 && /^[a-f0-9]{64}$/.test(previous.hash), 'Invalid accepted Exchange contact position.'); // NEW
    const next = verifyGardenEvidence(nextRecord, anchor); checkPositionProgress(previous, next); return next; // NEW
} // NEW
/** A successor must retain the known epoch and its accepted prefix, including the exact boundary hash. */ // NEW
function checkPositionProgress(previous, next) { // NEW
    const current = projectAuthorityRecord(next.coordination).payload, boundary = current.parent.epoch === previous.epoch ? current : projectAuthorityParent(next.coordination, previous.epoch); // CHANGE
    requireThat(boundary && boundary.deviceId === previous.deviceId && boundary.parent.sequence >= previous.sequence && (boundary.parent.sequence !== previous.sequence || boundary.parent.hash === previous.hash), 'Exchange source authority regressed or selected an unrelated coordinator branch.'); // NEW
} // NEW

/** The already verified ancestry selects each epoch's signer and accepted cutoff; no historical decision replay is needed. */ // NEW
function receiptAuthority(evidence, anchor, receipt) { // NEW
    if (evidence.coordination.version === 2) { const parent = projectAuthorityParent(evidence.coordination, receipt.epoch); requireThat(parent && parent.deviceId === receipt.deviceId && receipt.sequence <= parent.parent.sequence, 'Receipt is outside the verified source authority.'); return parent.coordinatorPublicKey || evidence.descriptor.coordinatorPublicKey; } // NEW
    let key = anchor.genesisCoordinatorPublicKey || anchor.coordinatorPublicKey; // NEW
    for (const frame of evidence.coordination.ancestry || []) { // NEW
        const authority = frame.authority.payload; // NEW
        if (authority.parent.epoch === receipt.epoch && authority.deviceId === receipt.deviceId && receipt.sequence <= authority.parent.sequence) return key; // NEW
        key = frame.transition.payload.successorPublicKey; // NEW
    } // NEW
    const authority = projectAuthorityRecord(evidence.coordination).payload; // NEW
    return authority.parent.epoch === receipt.epoch && authority.deviceId === receipt.deviceId && receipt.sequence <= authority.parent.sequence ? key : null; // NEW
} // NEW

/** An exact durable receipt stays valid after succession only inside the successor's verified accepted prefix. */ // NEW
export function verifyExchangeGardenReceipt(certificate, anchor) { // NEW
    requireThat(certificate?.gardenEvidence && certificate.receipt && anchor, 'Accepted garden receipt evidence is required.'); // NEW
    const evidence = verifyGardenEvidence(certificate.gardenEvidence, anchor), receipt = certificate.receipt.payload, proposal = receipt?.proposal?.payload; // NEW
    const key = receipt && Number.isSafeInteger(receipt.sequence) && receipt.sequence > 0 && receiptAuthority(evidence, anchor, receipt); // NEW
    requireThat(key && verifyRecord(certificate.receipt, key) && receipt.schema === SYNC_PROTOCOL.garden && receipt.kind === 'receipt' && receipt.result?.accepted === true && receipt.shareId === anchor.shareId && receipt.diagramId === anchor.diagramId && receipt.payloadHash === digest(canonical(proposal)), 'Invalid accepted garden receipt or coordinator ancestry.'); // NEW
    requireThat(proposal?.schema === SYNC_PROTOCOL.garden && proposal.id === receipt.id && proposal.shareId === receipt.shareId && proposal.diagramId === receipt.diagramId, 'Accepted garden receipt scope changed.'); // NEW
    return { evidence, receipt, proposal, coordinatorPublicKey: key }; // NEW
} // NEW

/** A scoped disclosure proves the original encrypted owner intent without revealing its account or other operations. */ // CHANGE
export function receiptInventoryCommand(certificate, proposal) { // CHANGE
    if (proposal?.kind === 'inventory-command') return proposal.inventory; // CHANGE
    const intent = certificate?.workspaceIntent; // CHANGE
    requireThat(proposal?.kind === 'workspace-command' && intent?.version === 2 && intent.command?.kind === 'inventory' && digest(canonical(intent)) === proposal.workspace?.intentHash && same(intent.scope, proposal.workspace.scope) && intent.command.inventory?.actorIdentityId === intent.scope.ownerIdentityId, 'The source receipt needs its exact authenticated private stock intent.'); // CHANGE
    return intent.command.inventory; // CHANGE
} // CHANGE

/** Live transport must supply its challenged position separately; a signed but stale public proof cannot claim freshness. */ // NEW
function currentSource(evidence, expected) { // NEW
    safeId(expected.agreementId); // NEW
    requireThat(/^[a-f0-9]{64}$/.test(expected.termsDigest) && expected.garden?.diagramId === expected.anchor?.diagramId && expected.position && same(projectAuthorityRecord(evidence.coordination).payload.parent, expected.position), 'Current source evidence does not match the challenged garden position.'); // NEW
    return evidence.members; // NEW
} // NEW

/** Reconstruct the exact approval stored by the source reducer, then recheck its original principal and device. */ // NEW
export function verifySourceApproval(certificate, expected) { // NEW
    const { evidence, receipt, proposal } = verifyExchangeGardenReceipt(certificate, expected.anchor), members = currentSource(evidence, expected), command = proposal.inventory; // NEW
    requireThat(proposal.kind === 'inventory-command' && command?.kind === 'authorize' && command.agreementId === expected.agreementId && command.termsDigest === expected.termsDigest && sameGarden(command.garden, expected.garden) && same(command.originAnchor, expected.originAnchor), 'Accepted source approval belongs to different agreement terms or gardens.'); // NEW
    const principal = members.find(member => member.userId === proposal.userId && member.identityId === command.actorIdentityId), device = principal?.devices.find(device => device.deviceId === proposal.deviceId); // NEW
    if (!device || !verifyRecord(receipt.proposal, device.publicKey) || !evidence.exchangeScopes?.some(scope => scope.identityId === principal.identityId && (scope.pageId || '') === (expected.garden.pageId || '') && scope.gardenId === expected.garden.gardenId && scope.capabilities.includes('manage_seed_exchange'))) throw Object.assign(new Error('The approving source principal or device no longer has seed-trading authority.'), { code: 'EXCHANGE_SOURCE_AUTHORITY_CHANGED' }); // CHANGE: accepted provenance and current authority are separate; only a current-authority loss can conservatively pause an otherwise verified obligation.
    requireThat(Array.isArray(command.commitments) && command.commitments.length <= 128 && command.commitments.every(row => row && sameGarden(row.line?.from, expected.garden) && Number.isSafeInteger(row.line?.seeds) && row.line.seeds > 0), 'Accepted source approval lacks whole-line accounting commitments.'); // NEW
    const commitments = command.commitments.map(row => { safeId(row.lineId); safeId(row.reservationId); return structuredClone(row); }).sort((left, right) => left.lineId.localeCompare(right.lineId, 'en')); // NEW
    requireThat(new Set(commitments.map(row => row.lineId)).size === commitments.length && new Set(commitments.map(row => row.reservationId)).size === commitments.length, 'Source approval contains duplicate obligation identities.'); // NEW
    const approval = { id: receipt.id, principalUserId: principal.userId, principalIdentityId: principal.identityId, deviceId: device.deviceId, commitments, acceptedPosition: { epoch: receipt.epoch, sequence: receipt.sequence } }; // NEW
    return { approval, approvalDigest: digest(canonical(approval)), sources: structuredClone(command.sources) }; // NEW
} // NEW

/** Verify current accepted coverage; source quantities, generations and positions cannot be renderer assertions. */ // NEW
export function verifySourceInventory(certificate, expected) { // NEW
    const evidence = verifyGardenEvidence(certificate?.gardenEvidence, expected.anchor); currentSource(evidence, expected); // NEW
    const record = certificate.record, value = record?.payload; // NEW
    requireThat(verifyRecord(record, evidence.descriptor.coordinatorPublicKey) && value?.schema === 1 && value.kind === 'exchange-inventory-evidence' && value.shareId === expected.anchor.shareId && value.diagramId === expected.anchor.diagramId && sameGarden(value.garden, expected.garden) && value.agreementId === expected.agreementId && value.termsDigest === expected.termsDigest && same(value.position, expected.position) && Array.isArray(value.reservations), 'Invalid current source inventory evidence.'); // NEW
    const seen = new Set(); // NEW
    for (const row of value.reservations) { // NEW
        safeId(row.reservationId); safeId(row.lineId); // NEW
        requireThat(!seen.has(row.reservationId) && ['reserved', 'paused', 'handed-over', 'released'].includes(row.status) && Number.isSafeInteger(row.generation) && row.generation > 0 && Number.isSafeInteger(row.order) && row.order > 0 && row.acceptedPosition && typeof row.acceptedPosition.epoch === 'string' && Number.isSafeInteger(row.acceptedPosition.sequence) && row.acceptedPosition.sequence > 0 && row.transferLines?.length === 1 && sameGarden(row.transferLines[0].from, expected.garden), 'Invalid source obligation generation, line or accepted position.'); // NEW
        const principal = evidence.members.find(member => member.identityId === row.principalIdentityId && member.userId === row.principalUserId); // NEW
        const authorized = principal && evidence.exchangeScopes?.some(scope => scope.identityId === principal.identityId && (scope.pageId || '') === (expected.garden.pageId || '') && scope.gardenId === expected.garden.gardenId && scope.capabilities.includes('manage_seed_exchange')) && (!row.approvalDeviceId || principal.devices.some(device => device.deviceId === row.approvalDeviceId)); // NEW
        requireThat(row.status !== 'reserved' || authorized, 'Current source evidence contains an unauthorized live reservation.'); seen.add(row.reservationId); // NEW
    } // NEW
    requireThat(Array.isArray(expected.obligations), 'Choose the approved source obligations before verifying coverage.'); // NEW
    for (const obligation of expected.obligations) { // NEW
        const row = value.reservations.find(row => row.reservationId === obligation.reservationId); // NEW
        requireThat(row && row.lineId === obligation.lineId && same(row.transferLines, [obligation.line]) && row.approvalId === obligation.approvalId && row.approvalDigest === obligation.approvalDigest, 'Current source evidence does not cover the approved whole agreement line.'); // NEW
    } // NEW
    return structuredClone(value); // NEW
} // NEW
