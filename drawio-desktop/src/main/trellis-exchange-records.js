/** Encrypted Exchange heads are accepted by the existing garden state owner, never a second journal. */ // NEW
import { canonical, digest, inspectDiagram, safeId, verifyRecord, hasCanvasAccess } from './trellis-share-protocol.js'; // CHANGE
import { changeExchangeArchiveProof, verifyExchangeArchiveProof } from './trellis-exchange-archive.js'; // NEW
import { workspaceId } from './trellis-project-ownership.js';
import { coordinatorCandidates } from './trellis-coordinator-policy.js'; // NEW
import { validateExchangeRoute } from './trellis-exchange-routing.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW

import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';

/** Check the existing encrypted metadata wire shape without decrypting private content during replay. */ // NEW
function encryptedEnvelope(envelope, canvas, channelId) { // NEW
    const p = envelope?.payload, sender = p?.sender?.payload; // NEW
    const encrypted = value => value && Object.keys(value).every(key => ['iv', 'data'].includes(key)) && typeof value.iv === 'string' && Buffer.from(value.iv, 'base64').length === 12 && Buffer.from(value.iv, 'base64').toString('base64') === value.iv && typeof value.data === 'string' && Buffer.from(value.data, 'base64').length >= 16 && Buffer.from(value.data, 'base64').toString('base64') === value.data; // NEW
    if (p?.schema !== 3 || p.kind !== 'private-community-message' || p.channelId !== channelId || Object.keys(p).some(key => !['schema', 'kind', 'id', 'channelId', 'sender', 'envelopes', 'body'].includes(key)) || sender?.kind !== 'community-endpoint' || sender.deviceId !== canvas.coordinatorDeviceId || sender.publicKey !== canvas.coordinatorPublicKey || !verifyRecord(p.sender, canvas.coordinatorPublicKey) || !verifyRecord(envelope, canvas.coordinatorPublicKey) || !encrypted(p.body) || !Array.isArray(p.envelopes) || !p.envelopes.length || new Set(p.envelopes.map(recipient => recipient.deviceId)).size !== p.envelopes.length) throw new Error('Invalid encrypted Exchange head.'); // NEW
    safeId(p.id); // NEW
    for (const recipient of p.envelopes) { safeId(recipient.deviceId); if (Object.keys(recipient).some(key => !['deviceId', 'exchangeKey', 'envelope'].includes(key)) || recipient.exchangeKey?.kty !== 'EC' || recipient.exchangeKey.crv !== 'P-256' || !encrypted(recipient.envelope)) throw new Error('Invalid encrypted Exchange recipient.'); } // NEW
} // NEW

/** Source certificates expose accounting identities only; private terms remain inside the encrypted trade head. */ // NEW
function sourceCertificates(record, kind) { // NEW
    const rows = record[kind]; if (rows === undefined) return; // NEW
    if (kind === 'settlement') { // CHANGE
        const fields = ['agreementId', 'garden', 'termsDigest', 'operationId']; // CHANGE
        if (record.type !== 'trade' || !Array.isArray(rows) || rows.length > 128 || rows.some(row => !row || Object.keys(row).some(key => !fields.includes(key)) || row.agreementId !== record.id || !/^[a-f0-9]{64}$/.test(row.termsDigest) || !row.garden || Object.keys(row.garden).some(key => !['diagramId', 'pageId', 'gardenId'].includes(key)))) throw new Error('Invalid source settlement permit.'); // CHANGE
        const identities = new Set(); // CHANGE
        for (const row of rows) { safeId(row.operationId); safeId(row.garden.diagramId); if (!row.garden.gardenId || identities.has(canonical(row.garden))) throw new Error('Settle each source once.'); identities.add(canonical(row.garden)); } return; // CHANGE
    } // CHANGE
    if (kind === 'amendment') { // CHANGE
        const fields = ['agreementId', 'garden', 'proposalId', 'baseTermsDigest', 'termsDigest', 'planDigest', 'operationId', 'stage']; // CHANGE
        if (record.type !== 'trade' || !Array.isArray(rows) || rows.length > 128 || rows.some(row => !row || Object.keys(row).some(key => !fields.includes(key)) || row.agreementId !== record.id || !row.garden?.diagramId || !row.garden?.gardenId || !['hold', 'activate', 'release'].includes(row.stage) || ![row.baseTermsDigest, row.termsDigest, row.planDigest].every(hash => /^[a-f0-9]{64}$/.test(hash)))) throw new Error('Invalid private amendment source permit.'); // CHANGE
        for (const row of rows) { safeId(row.operationId); safeId(row.proposalId); } return; // CHANGE
    } // CHANGE
    const fields = ['reservationId', 'agreementId', 'termsDigest', 'garden', ...(kind === 'prepare' ? ['lineId', 'approvalId', 'approvalDigest'] : kind === 'handover' ? ['lineId', 'intentId', 'operationId', 'lineDigest'] : [])]; // CHANGE
    if (record.type !== 'trade' || !Array.isArray(rows) || rows.length > 128 || rows.some(row => !row || Object.keys(row).some(key => !fields.includes(key)) || row.agreementId !== record.id || !/^[a-f0-9]{64}$/.test(row.termsDigest) || !row.garden || Object.keys(row.garden).some(key => !['diagramId', 'pageId', 'gardenId'].includes(key)))) throw new Error('Invalid Exchange reservation-' + kind + ' certificate.'); // NEW
    const seen = new Set(); // NEW
    for (const row of rows) { // NEW
        safeId(row.reservationId); safeId(row.garden.diagramId); // NEW
        if (typeof row.garden.gardenId !== 'string' || !row.garden.gardenId || typeof (row.garden.pageId || '') !== 'string') throw new Error('Choose the exact source garden for ' + kind + '.'); // NEW
        if (kind === 'prepare') { safeId(row.lineId); safeId(row.approvalId); if (!/^[a-f0-9]{64}$/.test(row.approvalDigest)) throw new Error('Pin the accepted source approval before preparation.'); } // NEW
        if (kind === 'handover') { safeId(row.lineId); safeId(row.intentId); safeId(row.operationId); if (!/^[a-f0-9]{64}$/.test(row.lineDigest)) throw new Error('Pin the exact whole line before handover.'); } // CHANGE
        const key = canonical([row.garden, row.reservationId]); if (seen.has(key)) throw new Error('Each source obligation needs one ' + kind + ' certificate.'); seen.add(key); // NEW
    } // NEW
} // NEW

/** Several related encrypted heads may share one garden decision; they still use its ordinary exact receipt. */ // NEW
function applyBatch(previous, proposal, canvas) { // NEW
    const batch = proposal.exchangeRecord, position = batch.preparedPosition; // NEW
    if (Object.keys(batch).some(key => !['type', 'requestHash', 'preparedPosition', 'records'].includes(key)) || !/^[a-f0-9]{64}$/.test(batch.requestHash) || !position || Object.keys(position).some(key => !['epoch', 'sequence', 'hash'].includes(key)) || position.epoch !== previous.epoch || position.sequence !== previous.sequence || position.hash !== previous.headHash) throw new Error('Exchange batch changed while this command was being prepared.'); // NEW
    if (!Array.isArray(batch.records) || batch.records.length < 1 || batch.records.length > 64 || new Set(batch.records.map(record => record?.id)).size !== batch.records.length || batch.records.some(record => !record || record.type === 'batch' || record.requestHash !== batch.requestHash || canonical(record.preparedPosition) !== canonical(position))) throw new Error('An Exchange batch needs distinct heads bound to one immutable command and garden position.'); // NEW
    let next = previous; // NEW
    for (const record of batch.records) next = applyExchangeRecord(next, { ...proposal, exchangeRecord: record }, canvas); // NEW: a later validation failure publishes none of the preceding derived heads.
    return next; // NEW
} // NEW

/** A vault envelope may reach only currently eligible project coordinators, including an approved backup. */ // NEW
function applyVault(previous, record, canvas, archiveChange) { // NEW
    const fields = ['id', 'type', 'revision', 'previousDigest', 'requestHash', 'preparedPosition', 'keyId', 'generation', 'recipients', 'envelope', 'keyFormat']; // CHANGE
    if (archiveChange !== undefined || record.id !== 'coordinator-vault' || Object.keys(record).some(key => !fields.includes(key)) || !/^[a-f0-9]{64}$/.test(record.keyId) || !/^[a-f0-9]{64}$/.test(record.requestHash) || !Number.isSafeInteger(record.generation) || record.generation < 1 || !Number.isSafeInteger(record.revision) || record.revision < 1 || !record.preparedPosition || Object.keys(record.preparedPosition).some(key => !['epoch', 'sequence', 'hash'].includes(key))) throw new Error('Invalid encrypted Exchange coordinator vault.'); // NEW
    if (record.preparedPosition.epoch !== previous.epoch || record.preparedPosition.sequence !== previous.sequence || record.preparedPosition.hash !== previous.headHash) throw new Error('Exchange state changed while coordinator keys were being prepared.'); // NEW
    if (record.keyFormat !== undefined && record.keyFormat !== 2 || previous.exchangeVault?.keyFormat === 2 && record.keyFormat !== 2) throw new Error('Invalid Exchange key format.'); // CHANGE
    const prior = previous.exchangeVault, candidates = coordinatorCandidates(canvas, previous.xml, previous.backupConsents || [], previous); // NEW
    if (record.previousDigest !== digest(canonical(prior || null)) || record.revision !== (prior?.revision || 0) + 1 || !Array.isArray(record.recipients) || !record.recipients.length) throw new Error('Exchange coordinator key history changed during preparation.'); // NEW
    const ids = record.recipients.map(endpoint => endpoint?.payload?.deviceId); // NEW
    if (new Set(ids).size !== ids.length || !ids.includes(canvas.coordinatorDeviceId) || ids.some((id, index) => index > 0 && ids[index - 1] >= id)) throw new Error('Exchange coordinator recipients must be distinct, sorted and include the incumbent.'); // NEW
    for (const endpoint of record.recipients) { // NEW
        const p = endpoint?.payload, candidate = candidates.find(candidate => candidate.deviceId === p?.deviceId); // NEW
        if (!candidate || candidate.publicKey !== p.publicKey || p.schema !== 3 || p.kind !== 'community-endpoint' || Object.keys(p).some(key => !['schema', 'kind', 'deviceId', 'publicKey', 'exchangeKey'].includes(key)) || p.exchangeKey?.kty !== 'EC' || p.exchangeKey.crv !== 'P-256' || !verifyRecord(endpoint, candidate.publicKey)) throw new Error('Only current eligible coordinator endpoints may receive the Exchange vault.'); // NEW
    } // NEW
    encryptedEnvelope(record.envelope, canvas, 'exchange-vault-' + canvas.shareId); // NEW
    if (canonical([...record.envelope.payload.envelopes.map(recipient => recipient.deviceId)].sort()) !== canonical(ids)) throw new Error('Exchange vault wrapping does not match its eligible recipients.'); // NEW
    if (!prior && record.generation !== 1 || prior && ![prior.generation, prior.generation + 1].includes(record.generation) || prior && (record.generation === prior.generation) !== (record.keyId === prior.keyId)) throw new Error('Invalid Exchange coordinator key generation.'); // NEW
    const recipientKey = endpoint => canonical([endpoint.payload.deviceId, endpoint.payload.publicKey, endpoint.payload.exchangeKey]); // NEW
    if (prior?.recipients.some(endpoint => !record.recipients.some(next => recipientKey(endpoint) === recipientKey(next))) && record.generation !== prior.generation + 1) throw new Error('Removed Exchange coordinator keys require a new encryption generation.'); // NEW
    return { ...previous, exchangeProtocol: 1, exchangeVault: structuredClone(record) }; // NEW
} // NEW

/** The already trusted project coordinator attests a domain-validated encrypted head. */ // NEW
export function applyExchangeRecord(previous, proposal, canvas) { // NEW
    const submitted = proposal.exchangeRecord; // CHANGE
    if (proposal.deviceId !== canvas.coordinatorDeviceId || proposal.userId !== 'coordination' || !submitted) throw new Error('Only the current garden coordinator may attest Exchange state.'); // CHANGE
    if (submitted.type === 'batch') return applyBatch(previous, proposal, canvas); // NEW
    const { archiveChange, ...record } = submitted; // NEW: archive proofs are decision evidence, never recursively embedded in an encrypted head.
    if (record.type === 'vault') return applyVault(previous, record, canvas, archiveChange); // NEW
    safeId(record.id); // NEW
    const workspace = record.type === 'owner-workspace'; // CHANGE: private project-owner accounts are not attached to a physical garden.
    if ((!workspace && (!record.garden || Object.keys(record.garden).some(key => !['diagramId', 'pageId', 'gardenId'].includes(key)))) || !record.preparedPosition || Object.keys(record.preparedPosition).some(key => !['epoch', 'sequence', 'hash'].includes(key))) throw new Error('Invalid encrypted Exchange scope.'); // CHANGE
    if (!['trade', 'program', 'listing', 'source-outcome', 'channel', 'owner-workspace', 'wanted-capacity', 'farm-settings'].includes(record.type) || (workspace ? record.workspace?.projectId !== canvas.diagramId : record.garden?.diagramId !== canvas.diagramId) || !Number.isSafeInteger(record.revision) || record.revision < 1 || !/^[a-f0-9]{64}$/.test(record.requestHash) || Object.keys(record).some(key => !['id', 'type', 'garden', 'workspace', 'ownerEndpoints', 'ownerView', 'farm', 'farmView', 'procurement', 'csaCalendar', 'csa', 'intake', 'revision', 'previousDigest', 'requestHash', 'preparedPosition', 'prepare', 'release', 'handover', 'amendment', 'settlement', 'envelope', 'vaultKeyId', 'route'].includes(key))) throw new Error('Invalid encrypted Exchange head.'); // CHANGE
    if (record.type === 'farm-settings') {
        if (record.id !== 'farm-settings' || record.farm?.revision !== record.revision || Object.keys(record.garden).length !== 1 || archiveChange?.archived || proposal.kind !== 'workspace-command') throw new Error('Invalid project fulfillment settings.');
        globalThis.TrellisFulfillmentCore.policy(record.farm);
        encryptedEnvelope(record.farmView, canvas, 'farm-view-' + canvas.shareId);
        const parsed = inspectDiagram(previous.xml);
        for (const { deviceId } of record.farmView.payload.envelopes) {
            const device = canvas.members.find(m => m.deviceId === deviceId) || canvas.retiredMembers?.find(m => m.deviceId === deviceId && m.epoch === previous.epoch && m.acceptedThrough >= previous.sequence + 1);
            if (!parsed.store.users.some(u => u.id === device?.userId && u.admin && !u.disabled && hasCanvasAccess(parsed, u.id, proposal.at))) throw new Error('Only project administrators can receive the pickup address.');
        }
    } else if (record.farm !== undefined || record.farmView !== undefined) throw new Error('Unexpected project terms.');
    if (record.csa !== undefined) { // NEW
        const value = record.csa; // NEW
        if (record.type !== 'program' || value.version !== 1 || typeof value.owner !== 'string' || !value.owner || !Number.isSafeInteger(value.year) || typeof value.active !== 'boolean' || Object.keys(value).some(key => !['version', 'owner', 'year', 'active', 'lock', 'budget', 'contacts', 'availability'].includes(key)) || value.lock !== undefined && !/^[a-f0-9]{64}$/.test(value.lock)) throw new Error('Invalid CSA accepted metadata.'); // NEW
        if (['budget', 'contacts', 'availability'].some(key => value[key] !== undefined && value[key] !== true) || (value.budget || value.contacts) && value.active || value.budget && value.contacts) throw new Error('Invalid CSA index metadata.'); // CHANGE
        if (previous.exchangeRecords?.[record.id]?.csa?.owner && previous.exchangeRecords[record.id].csa.owner !== value.owner) throw new Error('A CSA season cannot change its owner.'); // NEW
    } // NEW
    if (record.intake !== undefined) { // CHANGE
        const { deliveryId, intentHash } = record.intake, pending = previous.exchangeSubmissions?.[safeId(deliveryId)]; // CHANGE
        if (record.type !== 'trade' || record.revision !== 1 || Object.keys(record.intake).length !== 2 || !/^[a-f0-9]{64}$/.test(intentHash) || pending?.agreementId !== record.id || pending.intentHash !== intentHash) throw new Error('The locally accepted request was withdrawn before initialization.'); // CHANGE
    } // CHANGE
    if (record.csaCalendar !== undefined && (!workspace || record.csaCalendar !== 1)) throw new Error('Invalid CSA calendar workspace extension.'); // CHANGE
    if (workspace) validateWorkspaceHead(record, previous, canvas, proposal.at); // CHANGE
    else if (record.workspace !== undefined || record.ownerEndpoints !== undefined || record.ownerView !== undefined || record.procurement !== undefined) throw new Error('Owner workspace delivery and catalogue projections are scoped to owner records.'); // CHANGE
    if (record.type === 'channel') { // NEW
        validateExchangeRoute(record.route); if (record.id !== 'channel-' + digest(record.route.agreementId) || record.route.localGardens.some(garden => garden.diagramId !== canvas.diagramId) || !record.route.localGardens.some(garden => canonical([garden.diagramId, garden.pageId || '', garden.gardenId]) === canonical([record.garden.diagramId, record.garden.pageId || '', record.garden.gardenId]))) throw new Error('Private contact routing changed its local source scope.'); // NEW
    } else if (record.route !== undefined) throw new Error('Only private channel registrations may carry contact routing.'); // NEW
    if (record.vaultKeyId !== undefined && !/^[a-f0-9]{64}$/.test(record.vaultKeyId) || previous.exchangeVault && record.vaultKeyId !== previous.exchangeVault.keyId) throw new Error('New Exchange heads require the current accepted encryption generation.'); // NEW
    if (previous.exchangeVault) { // NEW: authority changes fence new private content until excluded coordinator devices lose the active data key.
        const eligible = coordinatorCandidates(canvas, previous.xml, previous.backupConsents || [], previous); // NEW
        if (previous.exchangeVault.recipients.some(endpoint => !eligible.some(candidate => candidate.deviceId === endpoint.payload.deviceId && candidate.publicKey === endpoint.payload.publicKey))) throw new Error('Rotate Exchange coordinator keys before accepting new private content.'); // NEW
    } // NEW
    sourceCertificates(record, 'prepare'); sourceCertificates(record, 'release'); sourceCertificates(record, 'handover'); sourceCertificates(record, 'amendment'); sourceCertificates(record, 'settlement'); // CHANGE
    if (record.handover?.length > 1) throw new Error('Accept one whole-line handover intent at a time.'); // CHANGE
    if (record.prepare?.some(row => record.release?.some(release => row.reservationId === release.reservationId && canonical(row.garden) === canonical(release.garden)))) throw new Error('An origin decision cannot prepare and release the same source obligation.'); // NEW
    if (record.preparedPosition?.epoch !== previous.epoch || record.preparedPosition.sequence !== previous.sequence || record.preparedPosition.hash !== previous.headHash) throw new Error('Exchange state changed while this command was being prepared.'); // NEW
    encryptedEnvelope(record.envelope, canvas, 'exchange-' + record.id); // NEW
    const records = { ...(previous.exchangeRecords || {}) }; let prior = records[record.id], archiveRoot = previous.exchangeArchiveRoot || null; // CHANGE
    if (archiveRoot || archiveChange !== undefined) { // NEW
        if (!archiveChange || Object.keys(archiveChange).some(key => !['beforeRoot', 'afterRoot', 'proof', 'priorHead', 'archived'].includes(key)) || archiveChange.beforeRoot !== archiveRoot || typeof archiveChange.archived !== 'boolean') throw new Error('The encrypted Exchange archive root changed during preparation.'); // NEW
        const address = verifyExchangeArchiveProof(archiveRoot, record.id, archiveChange.proof); // NEW
        if (address) { // NEW
            if (prior || !archiveChange.archived || !archiveChange.priorHead || Object.hasOwn(archiveChange.priorHead, 'archiveChange') || archiveChange.priorHead.id !== record.id || digest(canonical(archiveChange.priorHead)) !== address) throw new Error('Archived Exchange identities cannot be recreated or rebound.'); // NEW
            prior = archiveChange.priorHead; // NEW
        } else if (archiveChange.priorHead !== undefined) throw new Error('The prior archived Exchange head is not in the accepted index.'); // NEW
        const change = changeExchangeArchiveProof(archiveRoot, record.id, archiveChange.archived ? digest(canonical(record)) : null, archiveChange.proof); // NEW
        if (change.root !== archiveChange.afterRoot) throw new Error('Encrypted Exchange archive update does not match its accepted predecessor.'); // NEW
        archiveRoot = change.root; // NEW
    } // NEW
    if (!prior && !workspace && record.type !== 'farm-settings') { // CHANGE: owner accounts survive removal of their last physical garden.
        const parsed = inspectDiagram(previous.xml), page = parsed.document.pages.find(page => (page.container?.getAttribute('id') || '') === (record.garden.pageId || '')); // NEW
        if (!parsed.cells.some(cell => cell.id === record.garden.gardenId && cell.node.ownerDocument === page?.doc && (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1'))) throw new Error('The originating garden no longer exists.'); // NEW
    } // NEW
    if (record.previousDigest !== digest(canonical(prior || null)) || record.revision !== (prior?.revision || 0) + 1 || prior && (prior.type !== record.type || canonical(prior.garden || prior.workspace) !== canonical(record.garden || record.workspace))) throw new Error('Exchange state changed while this command was being prepared.'); // CHANGE
    if (prior?.route && (canonical(prior.route.originAnchor) !== canonical(record.route.originAnchor) || canonical(prior.route.originGarden) !== canonical(record.route.originGarden) || canonical(prior.route.localGardens) !== canonical(record.route.localGardens) || prior.route.agreementId !== record.route.agreementId)) throw new Error('Private contact routing cannot change its accepted agreement identity.'); // NEW
    if (archiveChange?.archived) delete records[record.id]; else records[record.id] = structuredClone(record); // CHANGE
    return { ...previous, exchangeProtocol: 1, ...(record.csa ? { csaSeasonProtocol: 1 } : {}), ...(record.settlement ? { ownerSettlementProtocol: 1 } : {}), ...(record.intake ? { seedRequestWithdrawalProtocol: 1 } : {}), ...(workspace ? { ownerWorkspaceProtocol: previous.ownerWorkspaceProtocol || 2 } : {}), ...(record.csaCalendar === 1 ? { csaCalendarProtocol: 1 } : {}), exchangeRecords: records, ...(archiveRoot ? { exchangeArchiveRoot: archiveRoot } : {}) }; // CHANGE: lifetime agreement heads occupy a bounded point index rather than every current checkpoint.
} // NEW

/** Only approved devices of the current linked owner receive the member view; coordinators use the existing trusted vault. */ // CHANGE
function validateWorkspaceHead(record, previous, canvas, at) { // CHANGE
    const selected = record.workspace, parsed = inspectDiagram(previous.xml), users = parsed.store.users || []; // CHANGE
    const shared = previous.ownerWorkspaceProtocol === 3;
    const validScope = shared ? selected?.projectOwnership === 1 && Object.keys(selected).length === 2 :
        selected && Object.keys(selected).sort().join(',') === 'ownerIdentityId,projectId' && typeof selected.ownerIdentityId === 'string' && !!selected.ownerIdentityId;
    if (!validScope || record.id !== workspaceId(selected) || !Array.isArray(record.ownerEndpoints) || new Set(record.ownerEndpoints.map(endpoint => endpoint?.payload?.deviceId)).size !== record.ownerEndpoints.length) throw new Error('Invalid owner workspace identity.'); // CHANGE
    for (const endpoint of record.ownerEndpoints) { // CHANGE
        const value = endpoint?.payload, member = canvas.members.find(member => member.deviceId === value?.deviceId && member.publicKey === value?.publicKey) || canvas.retiredMembers?.find(member => member.deviceId === value?.deviceId && member.publicKey === value?.publicKey && member.epoch === previous.epoch && member.acceptedThrough >= previous.sequence + 1), user = member && users.find(user => user.id === member.userId && (shared ? user.admin && user.portableIdentityId : user.portableIdentityId === selected.ownerIdentityId) && !user.disabled); // CHANGE
        if (!user || !hasCanvasAccess(parsed, user.id, at) || value?.kind !== 'community-endpoint' || !verifyRecord(endpoint, member.publicKey)) throw new Error('Workspace delivery requires an approved owner device.'); // CHANGE
    } // CHANGE
    if (record.procurement !== undefined) { // CHANGE: public owner metadata never carries orders, stock or private mappings.
        const publication = globalThis.TrellisProcurementCore.validatePublication(record.procurement, selected); // NEW
        const others = Object.values(previous.exchangeRecords || {}).filter(head => head.type === 'owner-workspace' && head.workspace.ownerIdentityId !== selected.ownerIdentityId).flatMap(head => head.procurement?.catalogues || []); // NEW
        if (publication.catalogues.some(catalogue => others.some(other => other.id === catalogue.id))) throw new Error('Catalogue identity belongs to another publisher.'); // NEW
    } // NEW
    if (record.ownerView) { // CHANGE
        encryptedEnvelope(record.ownerView, canvas, 'owner-workspace-' + record.id); // CHANGE
        if (canonical(record.ownerView.payload.envelopes.map(recipient => recipient.deviceId).sort()) !== canonical(record.ownerEndpoints.map(endpoint => endpoint.payload.deviceId).sort())) throw new Error('Workspace delivery changed its owner recipients.'); // CHANGE
    } else if (record.ownerEndpoints.length) throw new Error('Workspace delivery is missing its encrypted owner view.'); // CHANGE
} // CHANGE
