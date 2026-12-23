import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW: validate explicitly reviewed project profiles.
/** Explicit standalone-to-managed setup; this is not a migration of historical per-garden accounts. */ // CHANGE
import './trellis-owner-workspace.js'; // CHANGE
const W = globalThis.TrellisOwnerWorkspaceCore; // CHANGE
export const LOCAL_WORKSPACE_ATTR = 'trellis_owner_workspaces_json', MANAGED_PROJECT_ATTR = 'trellis_managed_project_json'; // CHANGE
export function bindLocalOwner(parsed, owner, diagramId) { // CHANGE
    if (!owner?.userId || !owner.identityId) throw new Error('Verified project-owner setup is required.'); // CHANGE
    const records = parsed.cells.filter(cell => cell.node.hasAttribute(LOCAL_WORKSPACE_ATTR)); // CHANGE
    if (records.length > 1) throw new Error('The standalone file has conflicting workspace records.'); // CHANGE
    let workspace = records.length ? W.normalize(records[0].node.getAttribute(LOCAL_WORKSPACE_ATTR)) : W.empty({ projectId: 'standalone-project', ownerIdentityId: W.LOCAL_OWNER }); // CHANGE
    if (workspace.scope.ownerIdentityId !== W.LOCAL_OWNER) throw new Error('Import a standalone owner workspace through project setup.'); // CHANGE
    if (Object.keys(workspace.seeds.reservations).length || Object.keys(workspace.seeds.receipts).length) throw new Error('Standalone setup cannot import Exchange commitments or receipts.'); // CHANGE
    const user = { id: owner.userId, name: owner.projectProfile?.displayName || owner.name || 'Owner', ...(owner.projectProfile === undefined ? {} : { projectProfile: globalThis.TrellisPersonalProfile.snapshot(owner.projectProfile) }), ...(owner.projectProfileRevision === undefined ? {} : { projectProfileRevision: globalThis.TrellisPersonalProfile.revision(owner.projectProfileRevision) }), portableIdentityId: owner.identityId, admin: true, disabled: false, createdAt: 0 }; // CHANGE
    const layer = parsed.cells.find(cell => cell.parentId === '0') || parsed.cells[0]; if (!layer) throw new Error('The file has no project layer.'); // CHANGE
    for (const cell of parsed.cells) { // CHANGE
        cell.node.removeAttribute(LOCAL_WORKSPACE_ATTR); cell.node.removeAttribute('trellis_users_json'); // CHANGE
        if (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1' || cell.node.getAttribute('trellis_garden_module_id')) cell.node.removeAttribute('trellis_owner_user_id');
        else if (cell.node.hasAttribute('trellis_owner_user_id')) cell.node.setAttribute('trellis_owner_user_id', user.id); // CHANGE
        if (cell.node.hasAttribute('trellis_access_grants_json')) cell.node.setAttribute('trellis_access_grants_json', '[]'); // CHANGE: a local file cannot assert managed grants.
    } // CHANGE
    layer.node.setAttribute('trellis_users_json', JSON.stringify({ schemaVersion: 1, projectOwnership: 1, usersEnabled: true, users: [user], pendingUsers: [], invites: [], accessRequests: [], accessMessages: [] })); // CHANGE
    layer.node.setAttribute('trellis_history_id', diagramId); // CHANGE
    workspace = { ...workspace, scope: { projectId: diagramId, projectOwnership: 1 } }; // CHANGE
    workspace.procurement.catalogues = workspace.procurement.catalogues.map(catalogue => ({ ...catalogue, projectId: diagramId, owner: owner.identityId, scope: 'project' })); // NEW: standalone setup explicitly binds its own catalogue authorship to the verified project owner.
    return { user, workspace }; // CHANGE
} // CHANGE
/** Every managed portable projection retains provenance; recovery/duplicate operations must handle it explicitly. */ // CHANGE
export function markManagedProject(parsed, shareId, diagramId) { // CHANGE
    const layer = parsed.cells.find(cell => cell.parentId === '0') || parsed.cells[0]; if (!layer) throw new Error('The project has no layer.'); // CHANGE
    for (const cell of parsed.cells) cell.node.removeAttribute(MANAGED_PROJECT_ATTR); // CHANGE
    layer.node.setAttribute(MANAGED_PROJECT_ATTR, JSON.stringify({ version: 2, shareId, diagramId })); // CHANGE
} // CHANGE
