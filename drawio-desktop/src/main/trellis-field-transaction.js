/** Coordinator-only field results retain signed worker requests and pass the ordinary project permission boundary. */ // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, inspectDiagram, verifyRecord } from './trellis-share-protocol.js'; // CHANGE
import { diffObjects, objects } from './trellis-collaboration-protocol.js'; // NEW
import { validatePermissionChanges } from './trellis-permission-policy.js'; // NEW
import { verifyCommunityIdentity } from './trellis-community-membership.js'; // NEW
import { verifyFieldObservationEffects } from './trellis-field-observation-effects.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-field-protocol.js'; // NEW
const protocol = globalThis.TrellisFieldProtocol, metadata = ['trellis_field_object_id', 'trellis_field_versions_json', 'trellis_field_acknowledgments_json']; // NEW
export function verifyFieldIdentity(proof, previous) { // NEW
    const verified = verifyCommunityIdentity(proof, previous), state = globalThis.TrellisIdentityProtocol.reduceEventsWithVerifier(verified.records, verified.identityId, verifyPersonalRecord); // NEW
    return { ...verified, identityDevices: state.devices }; // NEW
} // NEW
/** Public device authority is retained in accepted project state, so a replayed subscription cannot undo revocation. */ // NEW
export const fieldIdentityAuthority = binding => ({ version: 2, identityId: binding.identityId, genesisHash: binding.genesisHash, records: binding.records }); // CHANGE: signed device events define the revision; auxiliary root cross-signatures do not create new field revisions.
/** Checkpoint readers validate retained public device authority before accepting a cold state or handoff. */ // NEW
export function validateFieldState(state) { // NEW
    if (state.fieldProcessingProtocol === undefined && state.fieldIdentityAuthorities === undefined) return; // NEW
    const authorities = state.fieldIdentityAuthorities; if (state.fieldProcessingProtocol !== 1 || !authorities || typeof authorities !== 'object' || Array.isArray(authorities)) throw Error('Invalid field-processing checkpoint authority.'); // NEW
    for (const [identityId, proof] of Object.entries(authorities)) { const binding = verifyFieldIdentity(proof); if (binding.identityId !== identityId || canonical(proof) !== canonical(fieldIdentityAuthority(binding))) throw Error('Invalid retained field identity authority.'); } // NEW
} // NEW
export function verifyPersonalRecord(record, publicKey) { // NEW
    try { return crypto.verify('sha256', Buffer.from(globalThis.TrellisIdentityProtocol.canonical(record.payload)), { key: crypto.createPublicKey({ key: publicKey, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(record.signature, 'base64')); } catch (_) { return false; } // NEW
} // NEW
/** Current public identity evidence, rather than a claimed email or name, binds a subscription to its project worker. */ // NEW
export function verifyFieldSubscription(record, canvas, xml, previous) { // NEW
    const value = record?.payload, proof = value?.identityProof, binding = verifyFieldIdentity(proof, previous?.payload?.identityProof); // NEW
    const user = inspectDiagram(xml).store.users.find(user => user.id === value.workerId && user.portableIdentityId === binding.identityId && !user.disabled), signer = binding.identityDevices.find(device => device.id === value.author); // NEW
    const desktop = binding.devices.find(device => device.identityDeviceId === value.author), member = canvas.members.find(member => member.deviceId === desktop?.deviceId && member.publicKey === desktop?.publicKey && member.userId === value.workerId); // NEW
    const transport = record.transportProof, transportData = transport?.payload, requestHash = digest(canonical({ payload: record.payload, signature: record.signature })); // NEW
    if (value?.schema !== 1 || value.kind !== 'field-subscription' || value.shareId !== canvas.shareId || value.diagramId !== canvas.diagramId || value.identityId !== binding.identityId || value.genesisCoordinatorPublicKey !== (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) || !user || user.portableIdentityRoot && user.portableIdentityRoot !== binding.genesisHash || !signer || !member || !verifyPersonalRecord(record, signer.publicKey) || transportData?.kind !== 'field-subscription-identity' || transportData.version !== 1 || transportData.shareId !== canvas.shareId || transportData.identityId !== binding.identityId || transportData.authorDeviceId !== desktop.deviceId || transportData.identityDeviceId !== value.author || transportData.requestHash !== requestHash || !verifyRecord(transport, desktop.publicKey)) throw Error('Field subscription lacks an approved identity and project device.'); // CHANGE
    return { ...binding, workerId: user.id }; // NEW
} // NEW
/** Removed devices receive terminal permission outcomes, while forged signatures never enter processing. */ // NEW
export function verifiedFieldPackets(records, binding, diagramId, workerId) { // NEW
    if (!Array.isArray(records) || records.length > 256) throw Error('Field processing packet limit exceeded.'); // NEW
    const historical = new Map(binding.records.filter(record => record.payload.device).map(record => [record.payload.device.id, record.payload.device.publicKey])), active = new Set(binding.identityDevices.map(device => device.id)); // NEW
    const operations = new Map(); return records.map(record => { // CHANGE
        const value = record.payload, key = historical.get(value?.author); // NEW
        if (value?.kind !== 'task-updates' || value.identityId !== binding.identityId || !key || !verifyPersonalRecord(record, key)) throw Error('Field update identity signature is invalid.'); // NEW
        const updates = protocol.validateUpdates(value.updates); if (updates.diagramId !== diagramId || updates.workerId !== workerId) throw Error('Field updates belong to another project or worker.'); // NEW
        if (updates.operations.some(operation => !operation.version.deviceId.startsWith(value.author + ':') && operation.version.deviceId !== value.author)) throw Error('Field update version belongs to another device.'); // NEW
        for (const operation of updates.operations) { const previous = operations.get(operation.id), content = canonical(operation); if (previous && previous !== content) throw Error('A field operation identifier was reused with different contents.'); operations.set(operation.id, content); } // NEW
        return { ...updates, senderAuthorized: active.has(value.author) }; // NEW
    }); // NEW
} // NEW
function withoutMetadata(xml) { const parsed = inspectDiagram(xml); for (const cell of parsed.cells) for (const name of metadata) cell.node.removeAttribute(name); return parsed.document.serialize(); } // NEW
/** Durable receipts cannot be invented or rewritten by a renderer, even when the actor is an administrator. */ // NEW
function checkMetadata(previous, xml, work, packets) { // NEW
    const before = inspectDiagram(previous), after = inspectDiagram(xml), pageIds = parsed => new Map(parsed.document.pages.map(page => [page.doc, page.container?.getAttribute('id') || ''])), beforePages = pageIds(before), afterPages = pageIds(after); // CHANGE
    if (canonical(before.store) !== canonical(after.store)) throw Error('Field processing cannot change project identities or invitations.'); // NEW
    if (before.document.pages.length === 1 && after.document.pages.length === 1 && !beforePages.values().next().value) for (const document of afterPages.keys()) afterPages.set(document, ''); // NEW
    const prior = new Map(before.cells.map(cell => [canonical([beforePages.get(cell.node.ownerDocument), cell.id]), cell.node])), counts = new Map(); // NEW
    for (const cell of before.cells) { const id = cell.node.getAttribute(metadata[0]); if (id) counts.set(id, (counts.get(id) || 0) + 1); } // NEW
    const receipts = parsed => parsed.cells.flatMap(cell => JSON.parse(cell.node.getAttribute(metadata[2]) || '[]')); // NEW
    const old = new Map(receipts(before).map(record => [record.id, record])), expected = new Map(packets.flatMap(packet => packet.operations.map(operation => [operation.id, operation]))), unauthorized = new Set(packets.filter(packet => packet.senderAuthorized === false).flatMap(packet => packet.operations.map(operation => operation.id))); // CHANGE
    for (const receipt of receipts(after)) { // NEW
        if (old.has(receipt.id)) { if (canonical(old.get(receipt.id)) !== canonical(receipt)) throw Error('Field processing rewrote a durable receipt.'); old.delete(receipt.id); continue; } // NEW
        const operation = expected.get(receipt.id); if (!operation || receipt.taskId !== operation.taskId || receipt.field !== operation.field || canonical(receipt.version) !== canonical(operation.version)) throw Error('Field receipt has no original signed operation.'); // NEW
        if (unauthorized.has(receipt.id) && receipt.status === 'applied') throw Error('A removed device cannot receive an applied field receipt.'); // NEW
    } // NEW
    if (old.size) throw Error('Field processing removed durable receipts.'); // NEW
    const protectedAttribute = name => /^(?:trellis_(?:owner_|access_|role_|team_|garden_|users_|references_|reference_|personal_|profile_|material_plan_)|equipment_inventory_json$|task_type_registry_json$|equipment_capability_registry_json$|workload_model_json$|irrigation_catalog_json$|task_recipe_|scheduler_climate_model_)/.test(name); // NEW
    const protectedValues = node => Object.fromEntries(Array.from(node?.attributes || []).filter(attribute => protectedAttribute(attribute.name)).map(attribute => [attribute.name, attribute.value])); // NEW
    for (const cell of after.cells) { // CHANGE
        const original = prior.get(canonical([afterPages.get(cell.node.ownerDocument), cell.id])), id = original?.getAttribute(metadata[0]); // CHANGE
        if (id && counts.get(id) === 1 && id !== cell.node.getAttribute(metadata[0])) throw Error('Field processing replaced an installed object identity.'); // CHANGE
        const nextProtection = protectedValues(cell.node); if (!original) delete nextProtection.trellis_owner_user_id; // NEW: production task creation initializes its ordinary owner, which the permission policy independently checks.
        if (canonical(protectedValues(original)) !== canonical(nextProtection)) throw Error('Field processing cannot change project authorization or reference definitions.'); // CHANGE
    } // CHANGE
    const saved = new Map(after.cells.map(cell => [cell.node.getAttribute(metadata[0]), cell.node])); // NEW
    const durable = new Map(receipts(after).map(receipt => [receipt.id, canonical(receipt)])); // NEW
    if (work.acknowledgments.some(receipt => durable.get(receipt.id) !== canonical(receipt))) throw Error('Field acknowledgments are not present in the proposed project.'); // NEW
    verifyFieldObservationEffects(work, saved, new Set(receipts(before).map(receipt => receipt.id)), packets); // NEW
    for (const object of work.observations?.objects || []) if (!saved.has(object.id) || (saved.get(object.id).getAttribute('trellis_comments_json') || '') !== object.discussion) throw Error('Observation snapshot is not durably saved.'); // NEW
    for (const task of work.tasks) { // NEW
        const cell = saved.get(task.id); if (!cell) throw Error('A field task is absent from the proposed project.'); // NEW
        const versions = JSON.parse(cell.getAttribute(metadata[1]) || '{}'); if (['progress', 'annotation'].some(field => protocol.compareVersions(versions[field], task.versions[field]) !== 0)) throw Error('Field versions do not match the proposed result.'); // CHANGE: absent clocks and validated null clocks both mean an untouched field.
        if ((cell.getAttribute('card_note') || '') !== task.annotation) throw Error('Field annotation does not match the proposed result.'); // NEW
        if (cell.getAttribute('trellis_material_plan_json') || task.materials?.length) {
            const plan = protocol.materialLines(JSON.parse(cell.getAttribute('trellis_material_plan_json') || '[]'), true);
            const actual = protocol.materialLines(JSON.parse(cell.getAttribute('trellis_material_usage_json') || 'null') || plan);
            const applied = work.acknowledgments.find(ack => ack.taskId === task.id && ack.field === 'progress' &&
                ack.status === 'applied' && protocol.compareVersions(ack.version,versions.progress) === 0);
            const original = applied && expected.get(applied.id);
            if (original && canonical(original.value) !== canonical(task.progress))
                throw Error('The saved usage differs from the signed field update.');
            if (canonical(plan) !== canonical(task.materials || []) || !protocol.matchesMaterials(task, task.progress) ||
                task.progress.state === 'DONE' && canonical(actual) !== canonical(task.progress.usage))
                throw Error('Field material usage does not match the saved task.');
        }
        const state = cell.getAttribute('workflow_state') || (cell.getAttribute('completed') ? 'DONE' : 'TODO'); // NEW
        if ((state === 'STAGED' ? 'TODO' : state) !== task.progress.state || task.progress.state === 'DONE' && cell.getAttribute('completed') !== task.progress.completedDay) throw Error('Field progress does not match the proposed result.'); // NEW
    } // NEW
} // NEW
export function applyFieldTransaction(previous, proposal, canvas) { // NEW
    const result = proposal.field, work = protocol.validateWork(result?.work); // NEW
    if (proposal.deviceId !== canvas.coordinatorDeviceId || proposal.userId !== 'coordination' || proposal.kind !== 'field-transaction' || work.diagramId !== canvas.diagramId) throw Error('Field result requires the current coordinator authority.'); // CHANGE
    if (result.acceptedHash !== digest(previous.xml)) throw Object.assign(Error('Field result awaits the latest accepted coordinator snapshot.'), { code: 'FIELD_STALE' }); // NEW: overlapping providers discard stale proposals without losing the original signed edits.
    const retained = previous.fieldIdentityAuthorities?.[result.subscription?.payload?.identityId], binding = verifyFieldSubscription(result.subscription, canvas, previous.xml, { payload: { identityProof: retained } }), packets = verifiedFieldPackets(result.records, binding, canvas.diagramId, binding.workerId); // CHANGE
    if (result.identityAuthorityHash !== digest(canonical(fieldIdentityAuthority(binding)))) throw Object.assign(Error('Field processing awaits the latest accepted device authority.'), { code: 'FIELD_STALE' }); // NEW
    if (work.workerId !== binding.workerId || typeof result.xml !== 'string') throw Error('Field result changed its worker.'); // NEW
    checkMetadata(previous.xml, result.xml, work, packets); // NEW
    const before = withoutMetadata(previous.xml), after = withoutMetadata(result.xml), delta = diffObjects(before, after); // NEW
    const permission = validatePermissionChanges(before, after, binding.workerId, proposal.at); if (!permission.allowed) throw Error(permission.reason || 'Field operation no longer has project permission.'); // NEW
    if (previous.holds.some(hold => delta.targets.some(key => key === '*' || hold.key === '*' || key === hold.key))) throw Object.assign(Error('An editor holds this field operation’s objects. Retry the original operation.'), { code: 'EDITING_BUSY' }); // NEW
    const changed = diffObjects(previous.xml, result.xml), index = objects(result.xml), objectVersions = { ...previous.objectVersions }, attribution = { ...previous.attribution }; // NEW
    for (const key of Object.keys(objectVersions)) if (!index.has(key)) delete objectVersions[key]; // CHANGE: preserve the ordinary checkpoint invariant after page/envelope replacement and task deletion.
    for (const key of Object.keys(attribution)) if (!index.has(key) || delta.changes.some(change => change.key === '*')) delete attribution[key]; // CHANGE
    for (const key of changed.changes.some(change => change.key === '*') ? index.keys() : changed.changes.map(change => change.key)) if (index.has(key)) { objectVersions[key] = { version: previous.sequence + 1, hash: index.get(key).hash }; if (attribution[key]) attribution[key] = { ...attribution[key], hash: index.get(key).hash }; } // CHANGE: metadata-only receipts preserve the author while keeping checkpoint object hashes current.
    for (const key of delta.changes.some(change => change.key === '*') ? index.keys() : delta.changes.map(change => change.key)) if (index.has(key)) attribution[key] = { id: proposal.id, kind: 'edit', userId: binding.workerId, deviceId: proposal.deviceId, at: proposal.at, key, hash: index.get(key).hash, targets: delta.targets }; // CHANGE
    return { ...previous, xml: result.xml, objectVersions, attribution, fieldProcessingProtocol: 1, fieldIdentityAuthorities: { ...previous.fieldIdentityAuthorities, [binding.identityId]: fieldIdentityAuthority(binding) } }; // CHANGE: checkpoints, retries and coordinator handoff preserve the latest verified identity events.
} // NEW
