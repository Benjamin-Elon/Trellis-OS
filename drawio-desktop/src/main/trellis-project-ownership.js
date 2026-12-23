import { canonical, digest } from './trellis-share-protocol.js';

// Versions 1/2 use individual accounts. Version 3 has one account and many
// signers. A signed command still identifies the real person who submitted it.
export function accountScope(state, actorScope) {
    return state.ownerWorkspaceProtocol === 3
        ? { projectId: actorScope.projectId, projectOwnership: 1 }
        : actorScope;
}

export function workspaceId(scope) {
    return scope.projectOwnership === 1
        ? 'project-workspace-' + digest(canonical([scope.projectId]))
        : 'owner-workspace-' + digest(canonical([scope.projectId, scope.ownerIdentityId]));
}

export function managesGarden(store, user, node) {
    return !!user && !user.disabled && (store.projectOwnership === 1
        ? user.admin === true
        : node.getAttribute('trellis_owner_user_id') === user.id);
}

export function projectVersion(store) {
    if (store.projectOwnership === undefined) return undefined;
    if (store.projectOwnership !== 1 || !store.usersEnabled ||
        !store.users?.some(user => user.admin === true && !user.disabled && user.portableIdentityId))
        throw new Error('Unsupported project ownership or missing active Project Owner.');
    return 3;
}
