// Presentation only. UI choices never decide project membership or location visibility.
(function (root) {
    'use strict';
    const roles = { owner: 'Project Owner', coordinator: 'Coordinator', gardener: 'Gardener', visitor: 'Visitor', none: 'No access' };
    const filters = { all: 'All projects', accessible: 'I can access', ...roles };
    const sorts = { access: 'Highest access first', nearest: 'Nearest first', name: 'Name A–Z' };
    const order = ['owner', 'coordinator', 'gardener', 'visitor', null, 'none'];

    function role(project) {
        if (project?.accessNotice) return null;
        if (project?.joined === false) return 'none';
        return Object.hasOwn(roles, project?.accessRole) ? project.accessRole : null;
    }
    function label(project) {
        return roles[role(project)] || (project?.projectOwnership === 1 ? 'Waiting for first sync' : '');
    }
    function matches(project, filter) {
        if (!filter || filter === 'all') return true;
        const value = role(project);
        if (filter === 'accessible') return !!project && !project.accessNotice && value !== 'none' &&
            (value !== null || project.projectOwnership !== 1);
        return value === filter;
    }
    function verified(project) {
        return project?.roleVerifiedAt && project.roleStale && role(project) && role(project) !== 'none'
            ? 'Last verified ' + new Date(project.roleVerifiedAt).toLocaleString() : '';
    }
    function select(name, choices) {
        const control = root.document.createElement('select');
        control.setAttribute('aria-label', name);
        control.title = name;
        for (const [key, label] of Object.entries(choices)) {
            const option = root.document.createElement('option');
            option.value = key;
            option.textContent = label;
            control.appendChild(option);
        }
        return control;
    }
    // Keep the raw, authorized editor dataset intact. This one projection feeds
    // both Explore and the location hierarchy, including the current document.
    function mapView(state, id) {
        // Removing a download or enrolling a replica does not revoke a person's membership.
        const revoked = key => state.accessRemoved?.has(key) || (state.revoked || state.blocked)?.has(key);
        const local = new Map(state.projects.filter(row => !row.departing && !revoked(row.diagramId))
            .map(row => [row.diagramId, row]));
        const entries = new Map([...local].map(([key, row]) => [key, state.mapOffline ? { ...row, roleStale: true } : row]));
        const communities = state.communities.map(community => {
            const gardens = community.gardens.map(garden => {
                const own = local.get(garden.diagramId);
                const joined = !revoked(garden.diagramId) && (garden.joined !== false || (garden.retained && !!own) ||
                    own?.roleMembership > garden.membershipVersion);
                const row = { ...garden, joined: joined ? (garden.joined === undefined ? undefined : true) : false };
                if (joined && own) Object.assign(row, { projectOwnership: own.projectOwnership || garden.projectOwnership,
                    accessRole: own.accessRole, roleVerifiedAt: own.roleVerifiedAt, roleStale: own.roleStale || state.mapOffline });
                if (community.joined !== false) entries.set(garden.diagramId, row);
                return row;
            }).filter(row => matches(row, state.accessFilter));
            return { ...community, gardens };
        }).filter(row => !state.accessFilter || state.accessFilter === 'all' || row.gardens.length);
        const visible = key => {
            const row = entries.get(key);
            return row?.joined !== false && !revoked(key) && matches(row || {}, state.accessFilter);
        };
        return { communities, projects: state.projects.filter(row => visible(row.diagramId)), entries,
            includeCurrent: visible(id) };
    }
    root.TrellisProjectAccess = Object.freeze({ mapView, filters, sorts, role, matches, label, verified, select,
        rank: project => order.indexOf(role(project)) });
})(typeof window !== 'undefined' ? window : globalThis);
