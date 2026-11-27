/** Publish identity-owned personal fields without touching project authority or authored notes. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW
import { inspectDiagram, canonical, hasCanvasAccess, verifyRecord } from './trellis-share-protocol.js'; // CHANGE
const core = globalThis.TrellisPersonalProfile; // NEW
const model = cell => cell.node.nodeName === 'mxCell' ? cell.node : cell.node.getElementsByTagName('mxCell')[0]; // NEW
const style = cell => model(cell).getAttribute('style') || ''; // NEW
const flag = (cell, name) => new RegExp('(?:^|;)' + name + '=1(?:;|$)').test(style(cell)); // NEW
const rawLabel = cell => cell.node.getAttribute(cell.node.nodeName === 'mxCell' ? 'value' : 'label') || ''; // NEW
const setLabel = (cell, value) => { if (rawLabel(cell) === value) return false; cell.node.setAttribute(cell.node.nodeName === 'mxCell' ? 'value' : 'label', value); return true; }; // NEW
/** A separate signed announcement adds feature negotiation without invalidating retained project contracts. */ // NEW
export function profileSupport(canvas, records) { // NEW
    return canvas.members.filter(member => { const record = records.get(member.deviceId), value = record?.payload; return !value || value.schema !== 1 || value.kind !== 'personal-profile-support' || value.version !== 1 || value.shareId !== canvas.shareId || value.diagramId !== canvas.diagramId || value.deviceId !== member.deviceId || !verifyRecord(record, member.publicKey); }).map(member => member.userId); // NEW
} // NEW
/** A deterministic patch is shared by closed-project publication and its regression tests. */ // NEW
export function withMemberProfile(xml, identityId, input, inputRevision, expectedUserId) { // NEW
    const state = inspectDiagram(xml), members = (state.store.users || []).filter(user => user.portableIdentityId === identityId && !user.disabled); // NEW
    if (members.length !== 1 || expectedUserId && members[0].id !== expectedUserId || !hasCanvasAccess(state, members[0]?.id)) throw new Error('This identity is not linked to one active project membership.'); // NEW
    const member = members[0], profile = core.snapshot(input || {}), revision = core.revision(inputRevision); // NEW
    if (core.compareRevisions(revision, member.projectProfileRevision) < 0) throw new Error('This project already has a newer profile revision.'); // NEW
    if (member.projectProfileRevision !== undefined && core.compareRevisions(revision, member.projectProfileRevision) === 0 && canonical(member.projectProfile || core.snapshot({})) !== canonical(profile)) throw new Error('The same profile revision cannot contain different details.'); // NEW
    let changed = member.projectProfileRevision === undefined || core.compareRevisions(revision, member.projectProfileRevision) !== 0 || canonical(member.projectProfile || null) !== canonical(profile); // NEW
    member.projectProfile = profile; member.projectProfileRevision = revision; // NEW
    for (const cell of state.cells) if (changed && cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // NEW
    for (const role of state.cells.filter(cell => flag(cell, 'role_card') && cell.node.getAttribute('trellis_role_user_id') === member.id)) { // NEW
        const children = state.cells.filter(cell => cell.page === role.page && cell.parentId === role.id); // NEW
        for (const child of children) for (const [field, key] of Object.entries(core.fields)) if (flag(child, field)) changed = setLabel(child, core.label(profile[key])) || changed; // NEW
        const title = children.find(cell => flag(cell, 'role_title')); changed = setLabel(role, core.roleSummary(profile.displayName, title ? core.plainLabel(rawLabel(title)) : '')) || changed; // NEW
    } // NEW
    return { xml: changed ? state.document.serialize() : xml, changed, userId: member.id }; // NEW
} // NEW
