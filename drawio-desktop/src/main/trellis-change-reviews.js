/** Pure, coordinator-verified moderation of accepted diagram transactions. */ // NEW
import { canonical, digest, inspectDiagram, safeId } from './trellis-share-protocol.js'; // NEW
import { objects, diffObjects, applyChanges, targetsForObject } from './trellis-collaboration-protocol.js'; // NEW
import { permissionSnapshot, permissions, validatePermissionChanges } from './trellis-permission-policy.js'; // NEW
import { LIMITS, textLimit } from './trellis-input-policy.js'; // NEW

const overlap = (a, b) => a === '*' || b === '*' || a === b; // NEW
const intersects = (left, right) => left.some(a => right.some(b => overlap(a, b))); // NEW
const empty = () => ({ version: 1, entries: [], notifications: [], batches: [] }); // CHANGE
const reviewError = message => Object.assign(new Error(message), { code: 'REVIEW_CONFLICT' }); // NEW
const protectedAttribute = name => /^(?:trellis_(?:users_json|access_|role_|team_role_|team_(?:module_id|section|id|archived|unassigned)|garden_module_id|owner_workspaces|personal_profile)|equipment_inventory_json|trellis_seeds_json|plan_year_(?:json|drafts_json)|trellis_(?:exchange|csa|inventory|seed_request))/.test(name); // CHANGE: team membership and role wiring are access policy, not ordinary card content.

/** Object captions remain presentation only; no indexed label or signed hash is rewritten. */ // NEW
export function reviewPresentation(object, index, parents) { // NEW
    const parent = index.get(JSON.stringify([object.pageId, object.parent])); // NEW
    let type = 'Unnamed object'; // NEW
    if (object.model.getAttribute('edge') === '1') type = 'Unnamed connector'; // NEW
    else if (object.model.getAttribute('vertex') === '1') type = parents.has(object.key) ? 'Unnamed group' : 'Unnamed shape'; // NEW
    else if (!object.parent) type = 'Root'; // NEW
    else if (parent && !parent.parent) type = 'Layer'; // NEW
    return { label: object.node.getAttribute('label') || object.node.getAttribute('value') || '', html: /(?:^|;)html=1(?:;|$)/.test(object.model.getAttribute('style') || ''), fallback: type + ' (' + object.id + ')' }; // NEW
} // NEW

/** Include child identities so a new dependent cannot disappear through an old inverse patch. */ // NEW
function fingerprints(index, keys) { // NEW
    const children = new Map(); // NEW
    for (const cell of index.values()) if (cell.parent) { const key = JSON.stringify([cell.pageId, cell.parent]); if (!children.has(key)) children.set(key, []); children.get(key).push(cell.key); } // NEW
    return Object.fromEntries(keys.filter(key => key !== '*').map(key => [key, index.has(key) ? digest(canonical([index.get(key).hash, (children.get(key) || []).sort()])) : null])); // NEW
} // NEW

/** Retain ancestry needed to authorize a deletion, without retaining an old account store. */ // NEW
function scopeFacts(before, after, keys) { // NEW
    const facts = new Map(); // NEW
    for (const snapshot of [before, after]) for (const key of keys) { // NEW
        const visited = new Set(); // NEW
        for (let cell = snapshot.cells[key]; cell && !visited.has(cell.key); cell = snapshot.cells[cell.parent]) { // NEW
            visited.add(cell.key); const attributes = { ...cell.attributes }; // NEW
            for (const name of Object.keys(attributes)) if (name === 'trellis_users_json' || /password|secret|token|inventory|workspaces/.test(name)) delete attributes[name]; // NEW
            facts.set(cell.key, { key: cell.key, id: cell.id, pageId: cell.pageId, parent: cell.parent, root: cell.root, layer: cell.layer, vertex: cell.vertex, edge: cell.edge, style: cell.style, attributes }); // NEW
        } // NEW
    } // NEW
    return [...facts.values()]; // NEW
} // NEW

/** Current policy wins; retained facts only fill deleted objects and their deleted ancestry. */ // NEW
export function reviewPolicy(xml, userId, record, at = 0, currentPolicy = null) { // NEW
    const current = currentPolicy || permissionSnapshot(inspectDiagram(xml)), account = current.store.users?.find(user => user.id === userId && !user.disabled); // NEW
    if (!account) return { manual: false, canFinalize: false, reason: 'Log in as an active project user.' }; // NEW
    if (account.admin) return { manual: true, canFinalize: true }; // NEW
    const snapshot = { ...current, cells: { ...Object.fromEntries((record.facts || []).map(cell => [cell.key, cell])), ...current.cells }, memberships: { ...current.memberships, [userId]: permissions.activeTeams(current, userId) } }; // NEW
    const keys = [...new Set([...record.keys, ...record.targets])].filter(key => key !== '*' && (record.keys.includes(key) || !snapshot.cells[key]?.root && !snapshot.cells[key]?.layer)); // NEW
    const sources = keys.map(key => snapshot.cells[key] ? permissions.accessSources(snapshot, userId, key, at) : []); // NEW
    const manual = sources.some(items => items.some(source => source.kind === 'ownership' || ['gardener', 'coordinator'].includes(source.preset))); // NEW
    const canFinalize = !record.structural && keys.length > 0 && sources.every(items => items.some(source => source.kind === 'ownership')); // NEW
    return { manual, canFinalize, reason: canFinalize ? '' : record.structural ? 'Project/page structure requires a project administrator.' : 'An owner must control every affected scope; ask a project administrator for cross-owner changes.' }; // NEW
} // NEW

/** A generic inverse may not restore accounts, access grants, ownership transfers or business state. */ // NEW
function ordinaryContent(before, after, keys) { // NEW
    for (const key of keys) { // NEW
        const a = before.get(key), b = after.get(key); // NEW
        for (const nodeName of ['node', 'model']) { // NEW
            const attrs = object => Object.fromEntries(Array.from(object?.[nodeName]?.attributes || []).map(attr => [attr.name, attr.value])); // NEW
            const previous = attrs(a), next = attrs(b); // NEW
            if ([...new Set([...Object.keys(previous), ...Object.keys(next)])].some(name => previous[name] !== next[name] && (protectedAttribute(name) || name === 'trellis_owner_user_id' && a && b))) return false; // NEW
        } // NEW
    } // NEW
    return true; // NEW
} // NEW

/** Capture only explicitly versioned new edits; historical records are never reinterpreted. */ // NEW
export function captureReview(previous, next, proposal, reversal = false) { // NEW
    if (!previous.changeReviews && (proposal.changeReviewProtocol !== 1 || reversal)) return next; // NEW: historical events without this extension need no new parsing or evidence.
    const reviews = previous.changeReviews || empty(), before = objects(previous.xml), after = objects(next.xml), delta = diffObjects(previous.xml, next.xml); // NEW
    if (!delta.changes.length) return next; // NEW
    const keys = delta.changes.some(change => change.key === '*') ? [...new Set([...before.keys(), ...after.keys()])] : delta.changes.map(change => change.key); // NEW
    const dependencies = [...new Set([...keys, ...delta.targets, ...keys.flatMap(key => [...(before.has(key) ? targetsForObject(before, key) : []), ...(after.has(key) ? targetsForObject(after, key) : [])])])]; // NEW
    const entries = reviews.entries.map(entry => { // CHANGE
        if (!intersects(entry.dependencies, dependencies)) return entry; // NEW
        if (entry.status === 'pending' && (entry.userId !== proposal.userId || reversal)) return { ...entry, status: 'superseded', supersededBy: proposal.id, undo: [], changes: [], facts: [] }; // NEW
        return ['kept', 'reverted'].includes(entry.status) ? { ...entry, finalExpected: {} } : entry; // NEW: any later accepted edit invalidates old finalization evidence, including content that returns to an identical hash.
    }); // NEW
    if (proposal.changeReviewProtocol !== 1 || reversal) return previous.changeReviews ? { ...next, changeReviews: { ...reviews, entries } } : next; // NEW
    const oldPolicy = permissionSnapshot(inspectDiagram(previous.xml)), newPolicy = permissionSnapshot(inspectDiagram(next.xml)); // NEW
    const parents = new Set([...after.values(), ...before.values()].filter(cell => cell.parent).map(cell => JSON.stringify([cell.pageId, cell.parent]))); // NEW
    const record = { id: proposal.id, userId: proposal.userId, at: proposal.authoredAt ?? proposal.at, acceptedAt: proposal.at, sequence: (previous.sequence || 0) + 1, status: 'pending', keys, targets: delta.targets, dependencies, structural: delta.changes.some(change => change.key === '*'), reversible: ordinaryContent(before, after, keys), changes: delta.changes, undo: diffObjects(next.xml, previous.xml).changes, expected: fingerprints(after, dependencies), afterHash: digest(next.xml), facts: scopeFacts(oldPolicy, newPolicy, dependencies), items: keys.filter(key => before.get(key)?.hash !== after.get(key)?.hash).map(key => { const cell = after.get(key) || before.get(key), index = after.has(key) ? after : before; return { key, parent: cell.parent || '', label: cell.label, operation: !after.has(key) ? 'deleted' : !before.has(key) ? 'added' : 'modified', presentation: reviewPresentation(cell, index, parents) }; }) }; // NEW
    if (!record.reversible) { record.changes = []; record.undo = []; } // NEW: protected account/business preimages are never retained in generic review evidence.
    return { ...next, changeReviews: { ...reviews, revision: (previous.sequence || 0) + 1, entries: [...entries, record] } }; // NEW
} // NEW

/** Transactions and overlapping dependencies form indivisible review groups. */ // NEW
export function reviewGroups(state, selection = {}) { // NEW
    if (selection.reviewIds !== undefined && (!Array.isArray(selection.reviewIds) || new Set(selection.reviewIds).size !== selection.reviewIds.length)) throw reviewError('Choose a distinct list of review transactions.'); // NEW
    selection.reviewIds?.forEach(safeId); if (selection.authorUserId !== undefined) safeId(selection.authorUserId); // NEW
    const entries = state.changeReviews?.entries || [], selected = selection.reviewIds && new Set(selection.reviewIds); // NEW
    const candidates = entries.filter(entry => selected ? selected.has(entry.id) : entry.status === 'pending' || selection.authorUserId && entry.status === 'superseded').filter(entry => !selection.authorUserId || entry.userId === selection.authorUserId); // NEW
    if (selected && candidates.length !== selected.size) throw reviewError('A selected change is unavailable. Review the latest changes.'); // NEW
    const groups = []; // NEW
    for (const entry of candidates) { // NEW
        if (entry.status !== 'pending') { const decided = entry.decisionId && groups.find(group => group.every(item => item.decisionId === entry.decisionId)); if (decided) decided.push(entry); else groups.push([entry]); continue; } // CHANGE: terminal groups retain the same receipt identity on batch retries; superseded edits remain independent skips.
        const related = groups.filter(group => group.every(item => item.status === 'pending') && group.some(item => intersects(item.dependencies, entry.dependencies))); // NEW
        const merged = [entry, ...related.flat()]; for (const group of related) groups.splice(groups.indexOf(group), 1); groups.push(merged); // NEW
    } // NEW
    return groups.map(group => group.sort((a, b) => a.sequence - b.sequence)); // NEW
} // NEW

/** Preview re-evaluates exact inverses, scope authority, later edits, and active holds. */ // NEW
export function previewReviews(state, userId, selection = {}, at = 0) { // NEW
    const policy = permissionSnapshot(inspectDiagram(state.xml)); // NEW
    const groups = reviewGroups(state, selection).map(entries => { // NEW
        const record = { keys: [...new Set(entries.flatMap(entry => entry.keys))], targets: [...new Set(entries.flatMap(entry => entry.targets))], facts: entries.flatMap(entry => entry.facts), structural: entries.some(entry => entry.structural) }; // NEW
        const access = reviewPolicy(state.xml, userId, record, at, policy), ids = entries.map(entry => entry.id), dependencies = [...new Set(entries.flatMap(entry => entry.dependencies))]; // NEW
        let reason = !access.canFinalize ? access.reason : entries.some(entry => entry.status !== 'pending') ? 'Another editor changed an affected object or dependency, or this change was already reviewed.' : entries.some(entry => !entry.reversible) ? 'Accounts, access, ownership and business records require their dedicated workflows.' : ''; // NEW
        let xml = state.xml; // NEW
        if (!reason && (state.holds || []).some(hold => intersects(dependencies, [hold.key]))) reason = 'An affected object is currently being edited. Finish that edit before rejecting the change.'; // NEW
        if (!reason && (state.reservations || []).some(hold => intersects(dependencies, [hold.key]))) reason = 'An affected object has a reserved editing turn.'; // NEW
        for (const entry of [...entries].reverse()) { // NEW
            if (reason) break; // NEW
            const actual = fingerprints(objects(xml), entry.dependencies); // NEW
            if (entry.structural ? digest(xml) !== entry.afterHash : canonical(actual) !== canonical(entry.expected)) { reason = 'An affected object or dependency has newer changes. The earlier change is skipped.'; break; } // NEW
            try { xml = applyChanges(xml, entry.undo); } catch (_) { reason = 'The original dependency-complete content can no longer be restored safely.'; } // NEW
        } // NEW
        if (!reason) { const permission = validatePermissionChanges(state.xml, xml, userId, at, { reviewStructural: record.structural }); if (!permission.allowed) reason = permission.reason; } // CHANGE
        const items = new Map(entries.flatMap(entry => entry.items).map(item => [item.key, item])); // NEW
        const inverse = reason ? { changes: [], targets: [] } : diffObjects(state.xml, xml); // NEW
        return { id: digest(canonical(ids)), reviewIds: ids, authorUserIds: [...new Set(entries.map(entry => entry.userId))], keys: record.keys, targets: [...new Set([...record.targets, ...inverse.targets])], structural: record.structural, items: [...items.values()], manual: access.manual, canKeep: access.canFinalize && entries.every(entry => entry.status === 'pending'), eligible: !reason, reason, changes: inverse.changes }; // NEW
    }); // NEW
    const token = digest(canonical({ userId, groups: groups.map(({ changes, ...group }) => group), xml: digest(state.xml) })); // NEW
    return { token, groups }; // NEW
} // NEW

/** A signed review command can select evidence, never provide replacement XML or authority. */ // NEW
export function prepareReviewDecision(state, proposal) { // NEW
    if (!['keep', 'reject', 'read', 'begin'].includes(proposal.action)) throw reviewError('Unsupported review decision.'); // CHANGE
    if (proposal.action === 'read') { // NEW
        const notice = state.changeReviews?.notifications.find(item => item.id === proposal.notificationId && item.userId === proposal.userId); // NEW
        if (!notice || proposal.notificationVersion !== digest(canonical(notice.decisionIds)) || !inspectDiagram(state.xml).store.users?.some(user => user.id === proposal.userId && !user.disabled)) throw reviewError('This notification is unavailable or has newer results.'); // NEW
        return { read: notice.id }; // NEW
    } // NEW
    if (!Array.isArray(proposal.reviewIds) || !proposal.reviewIds.length || new Set(proposal.reviewIds).size !== proposal.reviewIds.length) throw reviewError('Choose the changes to review.'); // NEW
    proposal.reviewIds.forEach(safeId); // NEW
    if (typeof proposal.reason !== 'string') throw reviewError('The rejection reason must be text.'); textLimit(proposal.reason, LIMITS.invitation); // NEW
    if (proposal.action === 'begin') { // NEW: bind one actor/operation ID to the complete original batch before any independent group commits.
        safeId(proposal.batchId); if (!['keep', 'reject'].includes(proposal.decisionAction)) throw reviewError('Invalid review batch action.'); // NEW
        const expected = digest(canonical({ userId: proposal.userId, action: proposal.decisionAction, reviewIds: [...proposal.reviewIds].sort(), token: proposal.token, reason: proposal.reason })); // NEW
        const preview = previewReviews(state, proposal.userId, { reviewIds: proposal.reviewIds }, proposal.at); // NEW
        if (expected !== proposal.batchRequestHash || preview.token !== proposal.token || !preview.groups.some(group => proposal.decisionAction === 'keep' ? group.canKeep : group.eligible)) throw reviewError('The review batch changed or contains no authorized eligible groups.'); // NEW
        if (state.changeReviews?.batches?.some(batch => batch.id === proposal.batchId && batch.userId === proposal.userId)) throw reviewError('This batch operation was already registered.'); // NEW
        return { batch: { id: proposal.batchId, userId: proposal.userId, requestHash: expected, action: proposal.decisionAction, reviewIds: proposal.reviewIds, at: proposal.at } }; // NEW
    } // NEW
    if (proposal.batchId !== undefined) { safeId(proposal.batchId); if (state.changeReviews?.notifications.some(item => item.id === proposal.batchId && (item.reviewerUserId !== proposal.userId || item.reason !== proposal.reason.trim()))) throw reviewError('This batch belongs to a different review decision.'); } // NEW
    if (proposal.batchId !== undefined) { const batch = state.changeReviews?.batches?.find(batch => batch.id === proposal.batchId && batch.userId === proposal.userId); if (!batch || batch.requestHash !== proposal.batchRequestHash || batch.action !== proposal.action || proposal.reviewIds.some(id => !batch.reviewIds.includes(id))) throw reviewError('This decision does not match the original registered batch.'); } // NEW
    const preview = previewReviews(state, proposal.userId, { reviewIds: proposal.reviewIds }, proposal.at); // NEW
    if (preview.token !== proposal.token) throw reviewError('The available changes changed. Review the latest preview.'); // NEW
    if (preview.groups.some(group => proposal.action === 'keep' ? !group.canKeep : !group.eligible)) throw reviewError(preview.groups.find(group => proposal.action === 'keep' ? !group.canKeep : !group.eligible)?.reason || 'You cannot finalize these changes.'); // NEW
    const changes = preview.groups.flatMap(group => group.changes); // NEW
    const existing = objects(state.xml); // NEW
    return { preview, changes: proposal.action === 'reject' ? changes : [], targets: [...new Set(preview.groups.flatMap(group => group.targets))].filter(key => key === '*' || existing.has(key)) }; // CHANGE: restoring a deleted object claims its surviving parent, never a nonexistent cell.
} // NEW

/** Finalization and author notices are part of the same accepted decision as the inverse edit. */ // NEW
export function finishReviewDecision(previous, next, proposal, prepared) { // NEW
    const reviews = next.changeReviews || previous.changeReviews || empty(); // NEW
    if (prepared.batch) return { ...next, changeReviews: { ...reviews, revision: (previous.sequence || 0) + 1, batches: [...(reviews.batches || []), prepared.batch] } }; // NEW
    if (prepared.read) return { ...next, changeReviews: { ...reviews, revision: (previous.sequence || 0) + 1, notifications: reviews.notifications.map(item => item.id === prepared.read && item.userId === proposal.userId ? { ...item, readAt: proposal.at } : item) } }; // NEW
    const selected = new Set(proposal.reviewIds), index = objects(next.xml), entries = reviews.entries.map(entry => selected.has(entry.id) ? { ...entry, status: proposal.action === 'keep' ? 'kept' : 'reverted', decisionId: proposal.id, decidedBy: proposal.userId, decidedAt: proposal.at, finalExpected: fingerprints(index, entry.dependencies), undo: [], changes: [], facts: [], items: [] } : entry); // CHANGE: terminal receipts retain identity and finalization proofs, without historical label payloads or preimages.
    const notifications = [...reviews.notifications], users = inspectDiagram(next.xml).store.users || []; // NEW
    if (proposal.action === 'reject') { // NEW
        const sources = previous.changeReviews.entries.filter(entry => selected.has(entry.id)); // NEW
        for (const userId of new Set(sources.map(entry => entry.userId))) { // NEW
            const id = proposal.batchId || proposal.id, prior = notifications.find(item => item.id === id && item.userId === userId), owned = sources.filter(entry => entry.userId === userId); // NEW
            const scopes = owned.flatMap(entry => entry.facts).filter(cell => cell.attributes.trellis_owner_user_id || ['bed', 'board', 'module'].some(type => permissions.type(cell, type))).map(cell => ({ key: cell.key, label: cell.attributes.label || cell.id, presentation: { label: cell.attributes.label || '', html: /(?:^|;)html=1(?:;|$)/.test(cell.style), fallback: 'Scope (' + cell.id + ')' } })); // NEW
            const values = { id, userId, projectId: proposal.diagramId || '', reviewerUserId: proposal.userId, reviewerName: users.find(user => user.id === proposal.userId)?.name || proposal.userId, at: proposal.at, reason: proposal.reason.trim(), reviewIds: [...new Set([...(prior?.reviewIds || []), ...owned.map(entry => entry.id)])], decisionIds: [...new Set([...(prior?.decisionIds || []), proposal.id])], items: [...new Map([...(prior?.items || []), ...owned.flatMap(entry => entry.items)].map(item => [item.key, item])).values()], scopeItems: [...new Map([...(prior?.scopeItems || []), ...scopes].map(item => [item.key, item])).values()], readAt: 0 }; // CHANGE: notices preserve project/scope context even if the original objects were removed.
            if (prior) notifications[notifications.indexOf(prior)] = values; else notifications.push(values); // NEW
        } // NEW
    } // NEW
    return { ...next, changeReviews: { ...reviews, version: 1, revision: (previous.sequence || 0) + 1, entries, notifications } }; // CHANGE
} // NEW

/** A shared decision only auto-adopts the exact object state that was finalized. */ // NEW
export function reviewedObjects(state, keys) { // NEW
    const actual = fingerprints(objects(state.xml), keys); // NEW
    return keys.every(key => state.changeReviews?.entries.some(entry => ['kept', 'reverted'].includes(entry.status) && entry.keys.includes(key) && Object.hasOwn(entry.finalExpected || {}, key) && entry.finalExpected[key] === actual[key])); // NEW
} // NEW

/** Reject malformed extension checkpoints before exposing evidence or notification content. */ // NEW
export function validateReviewState(state) { // NEW
    const value = state.changeReviews; if (value === undefined) return; // NEW
    if (value?.version !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 1 || value.revision > state.sequence || !Array.isArray(value.entries) || !Array.isArray(value.notifications)) throw new Error('Invalid change-review checkpoint.'); // CHANGE
    const ids = new Set(); // NEW
    for (const entry of value.entries) { // NEW
        safeId(entry.id); safeId(entry.userId); // NEW
        if (ids.has(entry.id) || !['pending', 'superseded', 'kept', 'reverted'].includes(entry.status) || !Number.isSafeInteger(entry.sequence) || entry.sequence < 1 || entry.sequence > state.sequence || !['keys', 'targets', 'dependencies', 'facts', 'items', 'changes', 'undo'].every(name => Array.isArray(entry[name])) || typeof entry.reversible !== 'boolean' || typeof entry.structural !== 'boolean' || typeof entry.expected !== 'object') throw new Error('Invalid change-review evidence.'); // NEW
        ids.add(entry.id); // NEW
    } // NEW
    const notices = new Set(); // NEW
    for (const item of value.notifications) { safeId(item.id); safeId(item.userId); const key = canonical([item.id, item.userId]); if (notices.has(key) || typeof item.reason !== 'string' || !Array.isArray(item.items) || !Array.isArray(item.reviewIds) || !Array.isArray(item.decisionIds) || !Number.isFinite(item.at) || !Number.isFinite(item.readAt)) throw new Error('Invalid change-review notification.'); notices.add(key); } // NEW
    if (value.batches !== undefined && !Array.isArray(value.batches)) throw new Error('Invalid change-review batch index.'); const batches = new Set(); // NEW
    for (const batch of value.batches || []) { safeId(batch.id); safeId(batch.userId); const key = canonical([batch.id, batch.userId]); if (batches.has(key) || !/^[a-f0-9]{64}$/.test(batch.requestHash) || !['keep', 'reject'].includes(batch.action) || !Array.isArray(batch.reviewIds) || !Number.isFinite(batch.at)) throw new Error('Invalid registered review batch.'); batch.reviewIds.forEach(safeId); batches.add(key); } // NEW
} // NEW
