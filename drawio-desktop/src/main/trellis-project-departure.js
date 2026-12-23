/** A coordinator applies an original signed departure; it does not impersonate a human editor. */ // NEW
import { inspectDiagram, hasCanvasAccess, verifyRecord } from './trellis-share-protocol.js'; // CHANGE
import { diffObjects, objects } from './trellis-collaboration-protocol.js'; // NEW

export function applyProjectDeparture(previous, proposal, canvas) { // NEW
    const request = proposal.departure?.payload, binding = member => member.deviceId === request?.deviceId && member.userId === request?.userId; // CHANGE
    const author = canvas.members.find(binding) || canvas.retiredMembers?.find(member => binding(member) && member.epoch === previous.epoch && member.acceptedThrough >= previous.sequence + 1), parsed = inspectDiagram(previous.xml); // CHANGE: removed authors remain valid only inside their signed accepted cutoff.
    if (proposal.kind !== 'project-departure' || proposal.deviceId !== canvas.coordinatorDeviceId || !author || !verifyRecord(proposal.departure, author.publicKey) || request.type !== 'departure' || request.version !== 1 || !Number.isFinite(request.at) || request.shareId !== canvas.shareId || request.diagramId !== canvas.diagramId || !['promote', 'depart'].includes(proposal.stage)) throw new Error('Invalid signed project departure authority.'); // CHANGE
    const user = parsed.store.users?.find(user => user.id === request.userId && !user.disabled && hasCanvasAccess(parsed, user.id, proposal.at)); // NEW
    if (!user || request.identityId && user.portableIdentityId !== request.identityId) throw new Error('The departure no longer belongs to an active linked account.'); // NEW
    if (parsed.store.projectOwnership !== 1 && parsed.cells.some(cell => (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1') && cell.node.getAttribute('trellis_owner_user_id') === user.id)) throw new Error('Remove your owned gardens before leaving this project. Community departure remains available.'); // CHANGE: voluntary departure cannot abandon fixed garden ownership.
    const remaining = parsed.store.users.filter(candidate => candidate.id !== user.id && !candidate.disabled && hasCanvasAccess(parsed, candidate.id, proposal.at)), successor = remaining.find(candidate => candidate.id === request.successorUserId); // NEW
    const witness = canvas.members.find(member => member.deviceId === request.witnessDeviceId && remaining.some(candidate => candidate.id === member.userId)); // NEW
    if (!remaining.length || !witness || successor && successor.id !== witness.userId) throw new Error('An approved remaining member must witness departure.'); // NEW
    if (!remaining.some(candidate => candidate.admin)) { if (!user.admin || !successor) throw new Error('The departing last administrator must explicitly choose a successor.'); successor.admin = true; } // NEW
    if (proposal.stage === 'promote') { if (!user.admin || !successor) throw new Error('Only the departing administrator may appoint its explicit successor.'); successor.admin = true; } // NEW
    if (proposal.stage === 'depart') { // NEW
        if (canvas.members.some(member => member.deviceId === canvas.coordinatorDeviceId && member.userId === user.id)) throw new Error('Complete verified coordinator handoff before permanent departure.'); // NEW
        user.disabled = true; for (const invite of parsed.store.invites || []) if (invite.status === 'pending' && (invite.createdBy === user.id || invite.pendingUserId === user.id)) invite.status = 'revoked'; // NEW
    } // NEW
    for (const cell of parsed.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); // NEW
    const xml = parsed.document.serialize(), delta = diffObjects(previous.xml, xml), index = objects(xml), attribution = { ...previous.attribution }, objectVersions = { ...previous.objectVersions }; // NEW
    if (previous.holds.some(hold => hold.userId !== user.id && delta.targets.some(key => hold.key === '*' || key === '*' || key === hold.key))) throw Object.assign(new Error('Another editor is changing departure policy.'), { code: 'EDITING_BUSY' }); // NEW
    for (const change of delta.changes) { const object = index.get(change.key); if (object) { objectVersions[change.key] = { version: previous.sequence + 1, hash: object.hash }; attribution[change.key] = { id: proposal.id, kind: 'edit', userId: user.id, deviceId: author.deviceId, at: request.at, key: change.key, hash: object.hash, targets: delta.targets }; } } // NEW
    return { ...previous, xml, attribution, objectVersions }; // NEW
} // NEW
