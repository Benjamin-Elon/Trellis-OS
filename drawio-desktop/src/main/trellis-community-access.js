import { projectAuthorityParent } from './trellis-coordinator-policy.js'; // NEW
import { independentRequestSource, verifyRequestSource, requestSourceSigner } from './trellis-community-request-source.js'; // NEW
import { verifyCommunityProofAuthorization } from './trellis-community-proof-authorization.js'; // NEW
import { communityProofFacts } from './trellis-community-facts.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW: validate explicitly reviewed project profiles.
/** Garden managers authorize access; the coordinator only validates and publishes their signed decision. */ // NEW
import { SYNC_PROTOCOL, canonical, digest, inspectDiagram, verifyRecord, safeId, hasCanvasAccess, activeAccessTeams } from './trellis-share-protocol.js'; // NEW
import { COMMUNITY_PRESETS, communityHash, verifyGardenEvidence, evidenceSigner } from './trellis-community-protocol.js'; // NEW
import { verifyCommunityEvidence } from './trellis-community-current-state.js'; // NEW
import { diffObjects, objects } from './trellis-collaboration-protocol.js'; // NEW
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // CHANGE

/** Reuse the same nearest-owner and access-manager rules for UI scopes and accepted decisions. */ // NEW
export function managesCommunityScope(state, user, cell) { // NEW
    if (user.admin) return true; const teams = activeAccessTeams(state, user.id), seen = new Set(); let ownerSeen = false; // NEW
    for (let scope = cell; scope && !seen.has(scope.id); scope = scope.page.get(scope.parentId)) { // NEW
        seen.add(scope.id); const owner = scope.node.getAttribute('trellis_owner_user_id'); // NEW
        if (owner && !ownerSeen) { ownerSeen = true; if (owner === user.id) return true; } // NEW
        const grants = JSON.parse(scope.node.getAttribute('trellis_access_grants_json') || '[]'); // NEW
        if (grants.some(grant => (grant.userId === user.id || grant.subjectType === 'team' && teams.has(grant.teamId)) && grant.capabilities?.includes('manage_access'))) return true; // NEW
    } return false; // NEW
} // NEW
function associationEntry(receipt, canvas, state, authority) { // NEW
    const p = receipt?.payload, signer = p?.epoch === state.epoch && p.deviceId === canvas.coordinatorDeviceId ? canvas.coordinatorPublicKey : canvas.coordinatorHistory?.find(item => item.epoch === p?.epoch && item.deviceId === p.deviceId && item.sequence >= p.sequence)?.publicKey; // NEW
    const parent = authority?.version === 2 ? projectAuthorityParent(authority, p.epoch) : null, retainedSigner = parent?.deviceId === p.deviceId && parent.parent.sequence >= p.sequence ? parent.coordinatorPublicKey || parent.members.find(member => member.deviceId === p.deviceId)?.publicKey : null; // NEW
    const proposal = p?.proposal?.payload, command = proposal?.command?.payload; // NEW
    if (p?.schema !== canvas.protocolVersion || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || p.kind !== 'receipt' || !Number.isSafeInteger(p.sequence) || p.sequence < 1 || p.sequence > state.sequence || !verifyRecord(receipt, signer || retainedSigner) || p.payloadHash !== digest(canonical(proposal)) || proposal.kind !== 'community-command' || command.kind !== 'bootstrap' || command.shareId !== canvas.shareId || command.diagramId !== canvas.diagramId || command.data.entry.id !== command.data.communityId) throw new Error('Access request has no accepted project association.'); // NEW
    return command.data.entry; // NEW
} // NEW
/** Called only after request/manager verification; keep the unique owner binding and Users suspension boundary. */ // NEW
export function communityRequestAccount(state, request, manager, at) { // NEW
    const user = state.store.users.find(user => user.portableIdentityId === request.actorIdentityId); // NEW
    if (user?.disabled && !manager.admin) throw new Error('Only a project administrator may restore a suspended account.'); // NEW
    if ((!user || user.disabled) && state.store.invites?.some(invite => invite.status === 'pending' && invite.pendingUserId === (user?.id || request.data.workerId))) throw new Error('This account has a pending project invitation. Complete or revoke it first.'); // NEW
    if (user?.disabled) throw new Error('Review and reactivate this suspended member in People & Access before approving the request.'); // NEW: one reviewed restoration path preserves the original account and its obligations.
    if (user) { if (user.projectProfile === undefined && request.data.projectProfile !== undefined) user.projectProfile = globalThis.TrellisPersonalProfile.snapshot(request.data.projectProfile); return user; } // CHANGE
    const created = { id: request.data.workerId, portableIdentityId: request.actorIdentityId, name: request.data.name, ...(request.data.projectProfile === undefined ? {} : { projectProfile: globalThis.TrellisPersonalProfile.snapshot(request.data.projectProfile) }), admin: false, disabled: false, createdAt: at }; state.store.users.push(created); return created; // NEW
} // NEW
export function applyCommunityAccess(previous, proposal, canvas) { // NEW
    const grant = proposal.grant, request = grant?.request, decision = grant?.decision, r = request?.payload, d = decision?.payload?.data; // NEW
    if (proposal.deviceId !== canvas.coordinatorDeviceId || proposal.kind !== 'community-access' || r?.schema !== SYNC_PROTOCOL.community || r.kind !== 'access-request' || r.data?.shareId !== canvas.shareId || r.data.diagramId !== canvas.diagramId || decision?.payload?.kind !== 'access-decision' || d?.approved !== true || d.requestId !== r.id || d.requestHash !== communityHash(request) || d.shareId !== canvas.shareId || !Object.hasOwn(COMMUNITY_PRESETS, d.preset) || !Array.isArray(d.scopes) || !d.scopes.length) throw new Error('Invalid immutable access-manager decision.'); // NEW
    const entry = associationEntry(grant.associationReceipt, canvas, previous, grant.associationAuthority), community = communityProofFacts(grant.communityProof, entry); // NEW
    if (grant.authorization) verifyCommunityProofAuthorization(grant.authorization, grant.communityProof, entry, grant.authorization.intent); // NEW
    if (r.communityId !== entry.id || !community.member(r.actorIdentityId) || !community.garden(canvas.shareId) || !independentRequestSource(grant.sourceEvidence) && community.garden(grant.sourceAnchor?.shareId)?.anchor.genesisCoordinatorPublicKey !== grant.sourceAnchor.genesisCoordinatorPublicKey) throw new Error('The requester lacks verified source community membership.'); // CHANGE
    verifyRequestSource(grant.sourceEvidence, grant.sourceAnchor, entry.id); const requester = requestSourceSigner(grant.sourceEvidence, request); // CHANGE
    if (!requester || !Array.isArray(r.data.devices) || !r.data.devices.length || r.data.devices.some(device => !requester.devices.some(approved => approved.deviceId === device.deviceId && approved.publicKey === device.publicKey))) throw new Error('Unapproved requester device.'); // NEW
    if (independentRequestSource(grant.sourceEvidence) && r.data.devices.some(device => { const approved = community.device(device.deviceId); return !approved || approved.identityId !== r.actorIdentityId || approved.publicKey !== device.publicKey; })) throw Error('The requester device is not in the accepted community membership.'); // NEW
    const state = inspectDiagram(previous.xml), manager = state.store.users?.find(user => user.portableIdentityId === decision.payload.actorIdentityId && !user.disabled && hasCanvasAccess(state, user.id, proposal.at)), device = canvas.members.find(device => device.deviceId === decision.payload.authorDeviceId && device.userId === manager?.id); // NEW
    if (!manager || !device || !verifyRecord(decision, device.publicKey)) throw new Error('The approving manager no longer has an authenticated project device.'); // NEW
    const selected = d.scopes.map(scope => state.cells.find(cell => cell.id === scope.id && (state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || '') === (scope.pageId || ''))); // NEW
    if (selected.some(cell => !cell || !managesCommunityScope(state, manager, cell))) throw new Error('The approving manager cannot grant these scopes.'); // NEW
    safeId(r.data.workerId); if (typeof r.data.name !== 'string' || !r.data.name.trim() || r.data.name.length > 120 || state.store.users.some(user => user.id === r.data.workerId && user.portableIdentityId !== r.actorIdentityId)) throw new Error('Invalid requester account.'); // NEW
    for (const incoming of r.data.devices) { const bound = canvas.members.find(member => member.deviceId === incoming.deviceId), owner = state.store.users.find(user => user.id === bound?.userId); if (owner && !owner.disabled && owner.portableIdentityId !== r.actorIdentityId) throw new Error('The requester device belongs to another account.'); } // NEW
    const user = communityRequestAccount(state, r, manager, proposal.at); // CHANGE
    const policy = permissionSnapshot(state); // CHANGE: community requests can change personal garden grants too.
    for (const [index, cell] of selected.entries()) { // CHANGE
        const key = JSON.stringify([d.scopes[index].pageId || '', cell.id]); // CHANGE
        const priorGrants = JSON.parse(cell.node.getAttribute('trellis_access_grants_json') || '[]'); // CHANGE
        const prior = priorGrants.find(grant => grant.userId === user.id && grant.subjectType !== 'team' && !grant.derived); // CHANGE
        const next = { subjectType: 'user', userId: user.id, preset: d.preset, capabilities: permissions.grantCapabilities(d.preset, prior?.capabilities?.filter(cap => cap === permissions.COORDINATE)) }; // CHANGE: a repeat Gardener approval preserves an explicit appointment.
        if (permissions.wholeGarden(policy.cells[key]) && permissions.coordinatingGrant(prior) !== permissions.coordinatingGrant(next) && !permissions.canManageCoordination(policy, manager.id, key, proposal.at)) throw new Error('Only the garden owner or a project admin may change collaboration coordination.'); // CHANGE
        const grants = priorGrants.filter(grant => grant.userId !== user.id); // CHANGE
        grants.push(next); cell.node.setAttribute('trellis_access_grants_json', JSON.stringify(grants)); // CHANGE
        const ids = JSON.parse(cell.node.getAttribute('trellis_access_user_ids_json') || '[]'); // CHANGE
        if (!ids.includes(user.id)) ids.push(user.id); // CHANGE
        cell.node.setAttribute('trellis_access_user_ids_json', JSON.stringify(ids)); // CHANGE
    } // CHANGE
    for (const cell of state.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // NEW
    const xml = state.document.serialize(), delta = diffObjects(previous.xml, xml), index = objects(xml), attribution = { ...previous.attribution }, objectVersions = { ...previous.objectVersions }; // NEW
    if (previous.holds.some(hold => delta.targets.some(key => key === '*' || hold.key === '*' || key === hold.key))) throw Object.assign(new Error('Another editor is changing access policy.'), { code: 'EDITING_BUSY' }); // NEW
    for (const change of delta.changes) { const object = index.get(change.key); if (object) { objectVersions[change.key] = { version: previous.sequence + 1, hash: object.hash }; attribution[change.key] = { id: proposal.id, kind: 'edit', userId: manager.id, deviceId: device.deviceId, at: proposal.at, key: change.key, hash: object.hash, targets: delta.targets }; } } // NEW
    return { ...previous, xml, attribution, objectVersions }; // NEW
} // NEW
