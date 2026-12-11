/** Read-only directory projections from accepted state; no renderer claims or discovery canvases. */ // NEW
import { inspectDiagram, hasCanvasAccess, canonical, digest, safeId } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW

const profileCore = globalThis.TrellisPersonalProfile; // NEW
const attr = (cell, name) => cell.node.getAttribute(name) || ''; // NEW
const plain = value => profileCore.plainLabel(String(value || '')); // NEW
const pageId = (document, cell) => document.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // NEW
const identity = user => user.portableIdentityId || 'local-' + user.id; // NEW
const activeUsers = (document, at) => (document.store.users || []).filter(user => !user.disabled && hasCanvasAccess(document, user.id, at)); // NEW

/** The existing People & Access scope taxonomy, excluding ordinary planting groups. */ // NEW
export function directoryScopeType(cell) { // NEW
    if (['garden_bed', 'gardenBed', 'is_garden_bed'].some(key => attr(cell, key) === '1')) return 'Garden bed'; // NEW
    if (attr(cell, 'roadmap_type') === 'board') return 'Roadmap board'; // NEW
    if (['KANBAN_BOARD', 'MAIN_KANBAN_BOARD'].includes(attr(cell, 'board_key'))) return 'Task board'; // NEW
    const model = cell.node.nodeName === 'mxCell' ? cell.node : cell.node.getElementsByTagName('mxCell')[0]; // NEW
    if (['garden_module', 'team_module', 'task_module'].some(key => attr(cell, key) === '1') || /(?:^|;)module=1(?:;|$)/.test(model?.getAttribute('style') || '')) return 'Module'; // CHANGE
    return ''; // NEW
} // NEW
export const isDirectoryPlanting = cell => attr(cell, 'tiler_group') === '1'; // NEW

/** Count logical objects once; parent traversal matches the dashboard's garden descendants. */ // NEW
export function projectDirectory(state, project, at = Date.now()) { // NEW
    const document = inspectDiagram(state.xml), members = activeUsers(document, at), byUser = new Map(members.map(user => [user.id, user])); // NEW
    const people = new Map(), modules = new Map(), cellKeys = new Set(); // NEW
    for (const user of members) { // NEW
        const id = identity(user), old = people.get(id), profile = user.projectProfile === undefined ? null : profileCore.snapshot(user.projectProfile); // NEW
        if (!old) people.set(id, { id, name: profile?.displayName || user.name || id, identityLinked: !!user.portableIdentityId, profile, profileRevision: profileCore.revision(user.projectProfileRevision), plantings: 0, ownership: [], since: state.memberDirectoryMemberships?.[id]?.since ?? null }); // NEW
        else if (profile && profileCore.compareRevisions(user.projectProfileRevision, old.profileRevision) > 0) Object.assign(old, { profile, profileRevision: profileCore.revision(user.projectProfileRevision), name: profile.displayName || user.name || id }); // NEW
    } // NEW
    for (const cell of document.cells) if (attr(cell, 'garden_module') === '1') { // NEW
        const key = canonical([pageId(document, cell), cell.id]); // NEW
        modules.set(key, { id: cell.id, pageId: pageId(document, cell), label: plain(attr(cell, 'garden_name') || attr(cell, 'label') || cell.id), beds: 0, plantings: 0, diagramId: project.id }); // NEW
    } // NEW
    let plantings = 0, unattributedPlantings = 0; // NEW
    for (const cell of document.cells) { // NEW
        const key = canonical([pageId(document, cell), cell.id]); if (cellKeys.has(key)) continue; cellKeys.add(key); // NEW
        const planting = isDirectoryPlanting(cell), type = directoryScopeType(cell); // NEW
        if (planting) { // NEW
            plantings++; const creator = byUser.get(attr(cell, 'createdByUserId')); // NEW
            if (creator) people.get(identity(creator)).plantings++; else if (!attr(cell, 'createdByUserId')) unattributedPlantings++; // NEW
        } // NEW
        const owner = byUser.get(attr(cell, 'trellis_owner_user_id')); // NEW
        if (type && owner) people.get(identity(owner)).ownership.push({ id: cell.id, pageId: pageId(document, cell), diagramId: project.id, projectName: project.name, type, label: plain(attr(cell, 'garden_name') || attr(cell, 'label') || cell.id) }); // NEW
        if (!planting && type !== 'Garden bed') continue; // NEW
        const seen = new Set(); // NEW
        for (let parent = cell.page.get(cell.parentId); parent && !seen.has(parent.id); parent = parent.page.get(parent.parentId)) { // NEW
            seen.add(parent.id); const module = modules.get(canonical([pageId(document, parent), parent.id])); // NEW
            if (module) { if (planting) module.plantings++; else module.beds++; } // NEW
        } // NEW
    } // NEW
    return { ...project, members: [...people.values()], modules: [...modules.values()], plantings, unattributedPlantings }; // NEW
} // NEW

/** Signed transitions retain only current membership; importing old state never invents tenure. */ // NEW
export function directoryMembershipTransition(previous, next, at, kind, protocol) { // NEW
    if (protocol === undefined) { if (previous?.memberDirectoryProtocol) throw new Error('Directory membership support cannot be removed.'); return next; } // NEW
    if (protocol !== 1 || !Number.isFinite(at) || at < 0) throw new Error('Invalid directory membership transition.'); // NEW
    if (kind === 'project' && previous?.memberDirectoryProtocol === 1 && previous.xml === next.xml) return { ...next, memberDirectoryProtocol: 1, memberDirectoryMemberships: previous.memberDirectoryMemberships }; // NEW: messages and other non-document events reuse the accepted roster projection.
    const ids = state => !state ? [] : kind === 'community' ? [...state.members] : activeUsers(inspectDiagram(state.xml), at).map(identity); // NEW
    const before = new Set(ids(previous)), after = new Set(ids(next)), memberships = {}; // NEW
    for (const id of after) { // NEW
        safeId(id); memberships[id] = { since: before.has(id) ? previous?.memberDirectoryMemberships?.[id]?.since ?? null : at }; // NEW
    } // NEW
    return { ...next, memberDirectoryProtocol: 1, memberDirectoryMemberships: memberships }; // NEW
} // NEW

/** Checkpoints cannot turn invalid or invented roster keys into directory dates. */ // NEW
export function validateDirectoryMemberships(state) { // NEW
    if (state?.memberDirectoryProtocol === undefined) return; // NEW
    if (state.memberDirectoryProtocol !== 1 || !state.memberDirectoryMemberships || typeof state.memberDirectoryMemberships !== 'object' || Array.isArray(state.memberDirectoryMemberships)) throw new Error('Invalid directory membership checkpoint.'); // NEW
    for (const [id, value] of Object.entries(state.memberDirectoryMemberships)) { // NEW
        safeId(id); if (!value || Object.keys(value).some(key => key !== 'since') || value.since !== null && (!Number.isFinite(value.since) || value.since < 0)) throw new Error('Invalid directory membership date.'); // NEW
    } // NEW
} // NEW

/** Assemble community people only from current associated evidence; private details come from joined projects. */ // NEW
export function memberDirectorySnapshot(ctx, projects, viewerId) { // NEW
    const isCommunity = ctx.group.kind === 'community', state = ctx.state.state || ctx.state, rows = new Map(); // NEW
    const overview = [], coverage = { total: 1, joined: 1, available: 1, unattributedPlantings: 0 }; // NEW
    if (isCommunity) { // NEW
        coverage.total = state.gardens.length; coverage.joined = 0; coverage.available = 0; // NEW
        for (const garden of state.gardens) { // NEW
            const proof = state.evidence.get(garden.anchor.shareId)?.payload; // NEW
            if (!proof || proof.binding?.communityId !== state.community.id || proof.binding.generation !== garden.bindingGeneration) continue; // NEW
            const joined = proof.members.some(person => person.identityId === viewerId), project = projects.get(garden.anchor.diagramId); // NEW
            if (joined) { coverage.joined++; if (project) coverage.available++; } // NEW
            overview.push({ id: garden.anchor.diagramId, name: proof.name || garden.name, joined, members: proof.userCount ?? proof.members.length, plantings: proof.plantingCount ?? null, communityId: state.community.id }); // NEW
            for (const person of proof.members) { // NEW
                if (!state.members.has(person.identityId)) continue; // NEW
                let row = rows.get(person.identityId); // NEW
                if (!row) { row = { id: person.identityId, name: person.name || person.identityId, identityLinked: true, since: state.memberDirectoryMemberships?.[person.identityId]?.since ?? null, projects: [], plantings: null, ownership: [], profile: null, profileRevision: null }; rows.set(row.id, row); } // NEW
                row.projects.push({ id: garden.anchor.diagramId, name: proof.name || garden.name, joined }); // NEW
                const detail = joined && project?.members.find(member => member.id === row.id); // NEW
                if (detail) { // NEW
                    row.plantings = (row.plantings ?? 0) + detail.plantings; row.ownership.push(...detail.ownership); // NEW
                    if (detail.profile && (!row.profile || profileCore.compareRevisions(detail.profileRevision, row.profileRevision) > 0)) Object.assign(row, { profile: detail.profile, profileRevision: detail.profileRevision, name: detail.name }); // NEW
                } // NEW
            } // NEW
            if (joined && project) coverage.unattributedPlantings += project.unattributedPlantings; // NEW
        } // NEW
        for (const [id, person] of Object.entries(state.explicitMembers || {})) if (state.members.has(id) && !rows.has(id)) rows.set(id, { id, name: person.name || person.username || id, identityLinked: true, since: state.memberDirectoryMemberships?.[id]?.since ?? null, projects: [], plantings: null, ownership: [], profile: null, profileRevision: null }); // NEW
    } else { // NEW
        const project = projects.get(ctx.group.id); if (!project) throw new Error('Project details are unavailable.'); // NEW
        for (const person of project.members) rows.set(person.id, { ...person, projects: [{ id: project.id, name: project.name, joined: true }] }); // NEW
        overview.push(...project.modules); coverage.unattributedPlantings = project.unattributedPlantings; // NEW
    } // NEW
    for (const row of rows.values()) { row.scopes = row.plantings === null ? null : row.ownership.length; row.canMessage = row.identityLinked && row.id !== viewerId && ctx.members.some(person => person.id === row.id); } // NEW
    const value = { groupKey: ctx.key, group: { ...ctx.group, name: ctx.name }, rows: [...rows.values()], overview, coverage, complete: coverage.available === coverage.joined }; // NEW
    value.revision = digest(canonical(value)); return value; // NEW
} // NEW

/** Stable sorting keeps unavailable values last in either direction. */ // NEW
export function filterDirectory(snapshot, input) { // NEW
    const sort = input.sort || 'name', direction = input.direction === 'desc' ? -1 : 1, query = String(input.query || '').trim().toLocaleLowerCase(); // NEW
    if (!['name', 'plantings', 'scopes', 'since'].includes(sort) || input.direction && !['asc', 'desc'].includes(input.direction) || query.length > 120) throw new Error('Invalid member directory filter.'); // NEW
    return snapshot.rows.filter(row => (!query || row.name.toLocaleLowerCase().includes(query)) && (!input.projectId || row.projects.some(project => project.id === input.projectId))).sort((a, b) => { // NEW
        const x = a[sort], y = b[sort]; if (x == null || y == null) { if (x == null && y != null) return 1; if (y == null && x != null) return -1; } // NEW
        const difference = sort === 'name' ? a.name.localeCompare(b.name) : x == null ? 0 : x - y; // NEW
        return direction * difference || a.name.localeCompare(b.name) || a.id.localeCompare(b.id); // NEW
    }); // NEW
} // NEW
