/** Project coordination metadata. The same reducer runs at acceptance and signed-tail replay. */ // NEW
import { canonical, digest, inspectDiagram, safeId, verifyRecord, hasCanvasAccess } from './trellis-share-protocol.js'; // NEW
import { hostingScope, verifyHosting, updateHosting } from './trellis-hosting-policy.js'; // NEW

export const UPTIME_WINDOW = 30 * 86400000; // NEW
export const ESTABLISHED_HISTORY = 7 * 86400000; // NEW
export const COORDINATION_PRESETS = ['availability', 'project-first', 'community-first']; // NEW
const HOUR = 3600000; // NEW

/** Existing community consent remains the default until an administrator saves explicit policy. */ // NEW
export function coordinationPolicy(state) { // NEW
    if ((state.coordination?.policyRevision || 0) > 0) return state.coordination.policy; // CHANGE: only an explicit administrator setting freezes participation preferences.
    return { ...(state.coordination?.policy || { hosted: false, preset: 'availability' }), community: (state.backupConsents || []).some(item => item.eligible === true) }; // NEW
} // NEW

/** Uptime is a claim, not proof of current reachability. Coverage makes gaps and probation visible. */ // NEW
export function uptimeSummary(report, at) { // NEW
    const buckets = (report?.payload?.buckets || []).filter(item => item.hour + HOUR > at - UPTIME_WINDOW && item.hour <= at); // NEW
    let up = 0, covered = 0; // NEW
    for (const bucket of buckets) { // NEW
        const weight = Math.max(0, Math.min(1, (bucket.hour + HOUR - Math.max(bucket.hour, at - UPTIME_WINDOW)) / HOUR)); // NEW
        up += bucket.up * weight; covered += bucket.covered * weight; // NEW
    } // NEW
    return { percent: covered ? 100 * up / covered : null, covered, up, provisional: covered < ESTABLISHED_HISTORY, reportedAt: report?.payload?.at || null }; // NEW
} // NEW

/** Project roles authorize candidacy; source preference and reported availability determine order. */ // NEW
export function rankCoordinationCandidates(candidates, state, at) { // NEW
    if (!state.coordination) return candidates; // NEW: retained legacy evidence keeps its original role ordering.
    at = state.coordination.at; // NEW: every replica ranks the same frozen accepted window.
    const policy = coordinationPolicy(state), withdrawn = state.coordination.withdrawn || {}; // NEW
    const rows = candidates.filter(item => !withdrawn[item.deviceId] && (item.source !== 'community' || policy.community) && (item.source !== 'hosted' || policy.hosted)).map(item => ({ ...item, uptime: uptimeSummary(state.coordination.reports?.[item.deviceId], at) })); // CHANGE
    const sourceRank = item => policy.preset === 'project-first' ? Number(item.source !== 'project') : policy.preset === 'community-first' ? Number(item.source !== 'community') : 0; // CHANGE
    rows.sort((a, b) => sourceRank(a) - sourceRank(b) || Number(a.uptime.provisional) - Number(b.uptime.provisional) || (b.uptime.percent ?? -1) - (a.uptime.percent ?? -1) || (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0)); // NEW
    return rows.map((item, order) => ({ ...item, successionOrder: order })); // NEW
} // NEW

/** Reject malformed report histories before either recording them or trusting a checkpoint. */ // NEW
export function validateUptimeReport(report, canvas, key, at) { // NEW
    const p = report?.payload; // NEW
    if (!p || p.version !== 1 || p.kind !== 'coordination-uptime' || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || !verifyRecord(report, key) || !Number.isSafeInteger(p.sequence) || p.sequence < 1 || !Number.isSafeInteger(p.at) || p.at > at + 300000 || !Array.isArray(p.buckets) || p.buckets.length > 721) throw new Error('Invalid signed coordination uptime report.'); // NEW
    safeId(p.deviceId); let previous = -1; // NEW
    for (const item of p.buckets) { // NEW
        if (!Number.isSafeInteger(item.hour) || item.hour % HOUR || item.hour <= previous || item.hour < p.at - UPTIME_WINDOW - HOUR || item.hour > p.at || !Number.isSafeInteger(item.up) || !Number.isSafeInteger(item.covered) || item.up < 0 || item.covered < item.up || item.covered > Math.min(HOUR, p.at - item.hour)) throw new Error('Invalid uptime interval.'); // NEW
        previous = item.hour; // NEW
    } // NEW
    return p; // NEW
} // NEW

/** Reject one invalid source before it can hold up ingestion of other computers' reports. */ // NEW
export function validateUptimeProgress(previous, report) { // NEW
    const p = report.payload, old = previous?.payload; if (!old) return true; // NEW
    if (p.sequence < old.sequence || p.sequence === old.sequence && canonical(report) !== canonical(previous) || p.at < old.at) throw new Error('Uptime report regressed or diverged.'); // NEW
    if (p.sequence === old.sequence) return false; // NEW
    for (const bucket of p.buckets) { const prior = old.buckets.find(item => item.hour === bucket.hour); if (prior && (bucket.up < prior.up || bucket.covered < prior.covered)) throw new Error('Uptime history cannot be rewritten.'); } // NEW
    for (const prior of old.buckets) if (prior.hour + HOUR > p.at - UPTIME_WINDOW && !p.buckets.some(item => item.hour === prior.hour)) throw new Error('Uptime history cannot omit an accounted interval.'); // NEW
    return true; // NEW
} // NEW

/** Requests, decisions and participation never modify XML or human editing permissions. */ // NEW
export function applyCoordinationCommand(previous, proposal, canvas) { // NEW
    const command = proposal.coordination, parsed = inspectDiagram(previous.xml), roster = parsed.store.users || []; // NEW
    const actor = roster.find(item => item.id === proposal.userId && !item.disabled); // NEW
    const member = canvas.members.find(item => item.deviceId === proposal.deviceId && item.userId === proposal.userId); // NEW
    const relay = proposal.deviceId === canvas.coordinatorDeviceId && proposal.userId === 'coordination' && command?.operation === 'report'; // NEW
    if (!command || (!actor || !member || !hasCanvasAccess(parsed, actor.id, proposal.at)) && !relay) throw new Error('An active member on an approved computer is required.'); // NEW
    const before = previous.coordination || { version: 1, revision: 0, policy: coordinationPolicy(previous), approvals: {}, requests: {}, withdrawn: {}, reports: {}, at: proposal.at }; // NEW
    const next = structuredClone(before), admin = actor?.admin === true; // NEW
    const target = command.deviceId || proposal.deviceId; safeId(target); // NEW
    if (command.operation === 'policy') { // NEW
        if (!admin) throw new Error('Only project admins may change coordination settings.'); // NEW
        const policy = command.policy; // NEW
        if (!policy || typeof policy.community !== 'boolean' || typeof policy.hosted !== 'boolean' || policy.hosted && !before.hosting?.enabled || !COORDINATION_PRESETS.includes(policy.preset) || Object.keys(policy).some(key => !['community', 'hosted', 'preset'].includes(key)) || !policy.community && policy.preset === 'community-first') throw new Error('Invalid coordination policy. Hosted backup requires administrator-approved coverage.'); // CHANGE
        if (command.revision !== (before.policyRevision || 0)) throw new Error('Coordination settings changed. Reload them before saving.'); // NEW
        if (!policy.hosted && before.hosting?.offer.payload.deviceId === canvas.coordinatorDeviceId) throw new Error('Hand off coordination before disabling the active hosted layer.'); // NEW
        next.policy = { ...policy }; next.policyRevision = (before.policyRevision || 0) + 1; // NEW
    } else if (command.operation === 'hosting') { // NEW
        if (!admin || command.revision !== (before.policyRevision || 0)) throw new Error('Current project-administrator approval and coordination revision are required.'); // NEW
        const incoming = command.hosting?.enabled === false && before.hosting ? { ...before.hosting, enabled: false, disabledAt: proposal.at } : command.hosting; // NEW
        if (before.hosting?.offer.payload.deviceId === canvas.coordinatorDeviceId && (!incoming?.enabled || incoming.offer?.payload.deviceId !== before.hosting.offer.payload.deviceId || incoming.offer?.payload.operatorPublicKey !== before.hosting.offer.payload.operatorPublicKey)) throw new Error('Hand off coordination before replacing or disabling active hosting.'); // NEW
        next.hosting = { ...updateHosting(before.hosting, incoming, hostingScope(canvas), proposal.at), approvedBy: actor.id }; // CHANGE // NEW
        if (canvas.members.some(device => device.deviceId === next.hosting.offer.payload.deviceId || device.publicKey === next.hosting.offer.payload.publicKey)) throw new Error('A hosted computer must have an independent service identity.'); // NEW
        next.policy = { ...coordinationPolicy(previous), hosted: next.hosting.enabled }; next.policyRevision = (before.policyRevision || 0) + 1; // NEW
    } else if (command.operation === 'request') { // NEW
        if (target !== proposal.deviceId) throw new Error('Request coordination for this computer.'); // NEW
        if (next.requests[target]?.status === 'pending') return previous; // NEW
        next.requests[target] = { id: proposal.id, deviceId: target, userId: actor.id, status: 'pending', at: proposal.at }; // NEW
    } else if (['approve', 'deny'].includes(command.operation)) { // NEW
        if (!admin) throw new Error('Only project admins may decide backup requests.'); // NEW
        const request = next.requests[target]; // NEW
        if (!request || request.status !== 'pending' || request.id !== command.requestId || !canvas.members.some(item => item.deviceId === target && item.userId === request.userId) || !roster.some(item => item.id === request.userId && !item.disabled) || !hasCanvasAccess(parsed, request.userId, proposal.at)) throw new Error('This backup request is no longer current.'); // NEW
        request.status = command.operation === 'approve' ? 'approved' : 'denied'; request.decidedAt = proposal.at; // NEW
        if (command.operation === 'approve') { next.approvals[target] = { userId: request.userId, approvedBy: actor.id, at: proposal.at }; delete next.withdrawn[target]; } // NEW
    } else if (['withdraw', 'volunteer'].includes(command.operation)) { // NEW
        if (target !== proposal.deviceId) throw new Error('Participation belongs to this computer.'); // NEW
        if (command.operation === 'withdraw' && target === canvas.coordinatorDeviceId) throw new Error('Hand off coordination before withdrawing this computer.'); // NEW
        if (command.operation === 'withdraw') next.withdrawn[target] = true; else delete next.withdrawn[target]; // NEW
    } else if (command.operation === 'report') { // NEW
        const report = command.report, source = canvas.members.find(item => item.deviceId === target && roster.some(user => user.id === item.userId && !user.disabled)); // NEW
        const backup = (previous.backupConsents || []).find(item => item.eligible && item.role?.deviceId === target); // NEW
        const hosted = before.hosting?.offer.payload; const key = source?.publicKey || backup?.role?.publicKey || (hosted?.deviceId === target ? hosted.publicKey : null); // CHANGE
        const p = validateUptimeReport(report, canvas, key, proposal.at); // NEW
        if (p.deviceId !== target || !relay && target !== proposal.deviceId) throw new Error('Uptime report belongs to another computer.'); // NEW
        if (!validateUptimeProgress(before.reports[target], report)) return previous; // NEW
        next.reports[target] = report; // NEW
    } else throw new Error('Unsupported coordination operation.'); // NEW
    for (const [id, report] of Object.entries(next.reports)) if (report.payload.at < proposal.at - UPTIME_WINDOW) delete next.reports[id]; // NEW: old inactive devices cannot retain expired telemetry indefinitely.
    next.revision++; next.at = proposal.at; // NEW
    return { ...previous, coordination: next }; // NEW
} // NEW

/** A successful voluntary transition carries the predecessor's exclusion into the successor checkpoint. */ // NEW
export function coordinationAfterTransition(state, record) { // NEW
    if (!record.payload.withdraw) return state; // NEW
    if (record.payload.mode !== 'planned') throw new Error('Only a planned handoff may withdraw its predecessor.'); // NEW
    const coordination = structuredClone(state.coordination || { version: 1, revision: 0, policy: coordinationPolicy(state), approvals: {}, requests: {}, withdrawn: {}, reports: {}, at: record.payload.at || 0 }); // NEW
    coordination.withdrawn[record.payload.authorDeviceId] = true; coordination.revision++; // NEW
    return { ...state, coordination }; // NEW
} // NEW

/** Snapshot structure is checked independently of the signed checkpoint's transport envelope. */ // NEW
export function validateCoordinationState(state, canvas) { // NEW
    const value = state.coordination; if (value === undefined) return; // NEW
    if (!value || value.policyRevision !== undefined && (!Number.isSafeInteger(value.policyRevision) || value.policyRevision < 0) || value.version !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Number.isFinite(value.at) || typeof value.policy?.community !== 'boolean' || typeof value.policy.hosted !== 'boolean' || value.policy.hosted && !value.hosting?.enabled || !COORDINATION_PRESETS.includes(value.policy.preset)) throw new Error('Invalid coordination checkpoint.'); // CHANGE
    if (value.hosting) verifyHosting(value.hosting, canvas.hostingScope || hostingScope(canvas)); // NEW
    for (const key of ['approvals', 'requests', 'withdrawn', 'reports']) if (!value[key] || typeof value[key] !== 'object' || Array.isArray(value[key])) throw new Error('Invalid coordination checkpoint map.'); // NEW
    for (const [id, approved] of Object.entries(value.approvals)) { safeId(id); safeId(approved.userId); safeId(approved.approvedBy); if (!Number.isFinite(approved.at)) throw new Error('Invalid coordination approval.'); } // NEW
    for (const [id, request] of Object.entries(value.requests)) { safeId(id); safeId(request.id); safeId(request.userId); if (request.deviceId !== id || !['pending', 'approved', 'denied'].includes(request.status) || !Number.isFinite(request.at)) throw new Error('Invalid coordination request.'); } // NEW
    for (const [id, withdrawn] of Object.entries(value.withdrawn)) { safeId(id); if (withdrawn !== true) throw new Error('Invalid coordination withdrawal.'); } // NEW
    for (const [id, report] of Object.entries(value.reports)) { // NEW
        const key = canvas.members.find(item => item.deviceId === id)?.publicKey || canvas.retiredMembers?.find(item => item.deviceId === id)?.publicKey || state.backupConsents?.find(item => item.role?.deviceId === id)?.role.publicKey || (value.hosting?.offer.payload.deviceId === id ? value.hosting.offer.payload.publicKey : null); // CHANGE
        if (key) validateUptimeReport(report, canvas, key, value.at); // NEW: retired reports without retained keys are inert and cannot authorize a candidate.
        if (report?.payload?.deviceId !== id) throw new Error('Invalid coordination report identity.'); // NEW
    } // NEW
} // NEW

/** Hash binds the selector to one accepted policy/statistics snapshot, including absence of statistics. */ // NEW
export function coordinationSnapshotHash(state) { return state.coordination ? digest(canonical(state.coordination)) : null; } // NEW
