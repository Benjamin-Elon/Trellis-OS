/** Signed, identity-scoped access-loss transitions. Display records never authorize access. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, safeId } from './trellis-share-protocol.js'; // NEW
import { atomicJson } from './trellis-project-trash.js'; // NEW
import { cityRecord, nearestDistance } from './trellis-project-summary.js'; // CHANGE

const entityKey = (type, id, deviceId = '') => JSON.stringify([type, id, deviceId]); // NEW
const cycleId = (identityId, key, previous = '') => digest(canonical([identityId, key, previous])); // NEW
const kinds = new Set(['garden', 'community']); // NEW
const requestStatuses = ['queued', 'pending', 'waiting', 'approved', 'denied', 'unavailable']; // NEW
/** Retain only public presentation fields, never paths, rosters, keys, or private request bodies. */ // NEW
export function accessNoticeDisplay(value = {}) { // NEW
    const result = {}; // NEW
    for (const key of ['name', 'description', 'classification', 'communityId', 'communityName']) if (typeof value[key] === 'string') result[key] = value[key].slice(0, key === 'description' ? 4000 : 300); // NEW
    if (value.homeLocation?.kind === 'city' && ['cityId', 'name', 'country'].every(key => typeof value.homeLocation[key] === 'string' && value.homeLocation[key].trim())) result.homeLocation = Object.fromEntries(['kind', 'cityId', 'name', 'region', 'country'].filter(key => typeof value.homeLocation[key] === 'string').map(key => [key, value.homeLocation[key].slice(0, 200)])); // NEW: retained communities keep their public city group after access removal.
    if (cityRecord(value.homeCity)) result.homeCity = cityRecord(value.homeCity); // NEW
    if (Array.isArray(value.moduleCities)) result.moduleCities = value.moduleCities.map(cityRecord).filter(Boolean); // CHANGE
    if (Array.isArray(value.gardenIds)) result.gardenIds = value.gardenIds.filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(id)); // CHANGE
    if (Array.isArray(value.gardenLossIds)) result.gardenLossIds = value.gardenLossIds.filter(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)); // NEW
    for (const key of ['gardenModuleCount', 'distanceKm']) if (Number.isFinite(value[key])) result[key] = value[key]; // NEW
    if (typeof value.locationsComplete === 'boolean') result.locationsComplete = value.locationsComplete; // NEW
    return result; // NEW
} // NEW

/** Compare accepted positions; clocks and repeated negative observations never create cycles. */ // NEW
export function newerAccessEvidence(next, prior) { // NEW
    if (!next || !prior) return false; // NEW
    if (next.source !== prior.source) return next.replacesSource === prior.source; // NEW
    if (Number.isSafeInteger(next.membershipVersion) && Number.isSafeInteger(prior.membershipVersion) && next.membershipVersion < prior.membershipVersion) return false; // NEW: an older membership attestation cannot override a newer device removal, even if its projection is ahead.
    if ((next.epoch === 'membership' || prior.epoch === 'membership') && (next.membershipVersion || 0) > (prior.membershipVersion || 0)) return true; // NEW
    if (next.epoch === prior.epoch) return next.sequence > prior.sequence || next.sequence === prior.sequence && (next.membershipVersion || 0) > (prior.membershipVersion || 0); // NEW
    return (next.ancestors || []).some(parent => parent.epoch === prior.epoch && parent.sequence >= prior.sequence); // NEW
} // NEW
function validEvidence(value) { return value && typeof value.source === 'string' && typeof value.epoch === 'string' && Number.isSafeInteger(value.sequence) && value.sequence >= 0; } // NEW

/** Reduce by causal cycle links rather than publication time, including out-of-order paired sync. */ // NEW
export function reduceAccessNotices(records, identityId) { // NEW
    const losses = new Map(), restores = new Map(), dismissed = new Set(), requests = new Map(), placements = new Map(); // NEW
    for (const record of records) { // NEW
        const p = record.payload; if (p?.kind !== 'access-notice' || !p.notice) continue; const n = p.notice; // NEW
        if (n.operation === 'loss' && kinds.has(n.entityType) && typeof n.entityId === 'string' && validEvidence(n.evidence)) { // NEW
            const key = entityKey(n.entityType, n.entityId, n.deviceId); if (n.lossId !== cycleId(identityId, key, n.previousLossId)) continue; // NEW
            const previous = losses.get(n.lossId); // NEW
            if (!previous || newerAccessEvidence(previous.evidence, n.evidence) || !newerAccessEvidence(n.evidence, previous.evidence) && canonical(n) < canonical(previous)) losses.set(n.lossId, { ...n, key }); // NEW
        } else if (n.operation === 'restore' && validEvidence(n.evidence)) { // NEW
            const list = restores.get(n.lossId) || []; list.push(n.evidence); restores.set(n.lossId, list); // NEW
        } else if (n.operation === 'dismiss') for (const id of n.lossIds || []) dismissed.add(id); // NEW
        else if (n.operation === 'placement') { const prior = placements.get(n.lossId); if (!prior || canonical(n.display) < canonical(prior)) placements.set(n.lossId, accessNoticeDisplay(n.display)); } // NEW
        else if (n.operation === 'request') { const list = requests.get(n.lossId) || []; list.push(n); requests.set(n.lossId, list); } // NEW
        else if (n.operation === 'delivered' || n.operation === 'status') { const list = requests.get(n.lossId) || []; list.push(n); requests.set(n.lossId, list); } // NEW
    } // NEW
    const result = new Map(), children = new Map(); // NEW
    for (const loss of losses.values()) { const list = children.get(loss.previousLossId || '') || []; list.push(loss); children.set(loss.previousLossId || '', list); } // NEW
    function visit(previous = '', depth = 0) { // NEW
        if (depth > losses.size) return; // NEW
        for (const loss of (children.get(previous) || []).sort((a, b) => a.key.localeCompare(b.key))) { // NEW
            const restored = (restores.get(loss.lossId) || []).filter(e => newerAccessEvidence(e, loss.evidence)); // NEW
            const requestRecords = requests.get(loss.lossId) || [], intents = requestRecords.filter(n => n.operation === 'request').sort((a, b) => canonical(a) < canonical(b) ? -1 : 1); // NEW
            const request = intents[0] || null, conflict = new Set(intents.map(n => n.intentHash || n.requestId)).size > 1; // NEW
            const statuses = requestRecords.filter(n => n.operation === 'status' && n.requestId === request?.requestId).map(n => n.status); // NEW
            const status = ['unavailable', 'denied', 'approved', 'waiting', 'pending', 'queued'].find(s => statuses.includes(s)) || 'queued'; // NEW
            result.set(loss.key, { ...loss, cycle: depth + 1, display: { ...loss.display, ...placements.get(loss.lossId) }, restored: restored.length > 0, restoration: restored.find(e => !restored.some(other => newerAccessEvidence(other, e))), dismissed: dismissed.has(loss.lossId), request: request && { ...request, status: conflict ? 'unavailable' : status, conflict, delivered: requestRecords.some(n => n.operation === 'delivered' && n.requestId === request.requestId) } }); // NEW
            if (restored.length) visit(loss.lossId, depth + 1); // NEW
        } // NEW
    } // NEW
    visit(); return result; // NEW
} // NEW

export function createAccessNoticeStore({ identities, verifiedRecords }) { // NEW
    let queue = Promise.resolve(); const known = new Map(), observed = new Map(); // CHANGE
    const run = fn => { const task = queue.then(fn); queue = task.catch(() => {}); return task; }; // NEW
    const directory = identityId => path.join(identities.metadataRoot(identityId), 'access-notices'); // NEW
    function assertSession(session) { const current = identities.session(); if (!current || current.identityId !== session.identityId || current.generation !== session.generation) throw new Error('The active identity changed while updating access notices.'); } // NEW
    async function read(session, trust) { // NEW
        assertSession(session); const records = await verifiedRecords(session.identityId, directory(session.identityId), undefined, trust); assertSession(session); // NEW
        return { records, notices: reduceAccessNotices(records, session.identityId) }; // NEW
    } // NEW
    async function publish(session, snapshot, notice) { // NEW
        assertSession(session); const record = await identities.signAction('access-notice', { notice }); assertSession(session); // NEW
        await atomicJson(path.join(directory(session.identityId), safeId(record.payload.id) + '.json'), record); // NEW
        snapshot.records.push(record); snapshot.notices = reduceAccessNotices(snapshot.records, session.identityId); // NEW
    } // NEW
    /** Batch verified observations under the same publication queue; successful unchanged reads write nothing. */ // NEW
    async function observe(session, observations, trust) { return run(async () => { // NEW
        const snapshot = await read(session, trust); // NEW
        for (const observation of observations) { // NEW
            const { entityType, entityId, deviceId = '', accessible, evidence } = observation; // NEW
            if (!kinds.has(entityType) || !validEvidence(evidence)) continue; safeId(entityId); // NEW
            const key = entityKey(entityType, entityId, deviceId), knownKey = session.identityId + ':' + key, previous = snapshot.notices.get(key); // NEW
            const latest = observed.get(knownKey); // NEW
            if (latest && !newerAccessEvidence(evidence, latest.evidence) && (newerAccessEvidence(latest.evidence, evidence) || latest.accessible !== accessible)) continue; // NEW: an in-flight older read cannot undo a more recent verified observation.
            observed.set(knownKey, { accessible, evidence }); // NEW
            if (accessible) { // NEW
                known.set(knownKey, accessNoticeDisplay(observation.display)); // NEW
                if (previous && !previous.restored && newerAccessEvidence(evidence, previous.evidence)) await publish(session, snapshot, { operation: 'restore', lossId: previous.lossId, evidence }); // NEW
            } else if (accessible === false) { // NEW
                if (previous && !previous.restored) { // NEW
                    if (!previous.display.communityId && observation.display?.communityId) await publish(session, snapshot, { operation: 'placement', lossId: previous.lossId, display: accessNoticeDisplay(observation.display) }); // NEW
                    continue; // NEW
                } // NEW
                if (previous && !newerAccessEvidence(evidence, previous.restoration)) continue; // NEW
                const previousLossId = previous?.lossId || '', lossId = cycleId(session.identityId, key, previousLossId); // NEW
                const display = accessNoticeDisplay({ ...observation.display, ...known.get(knownKey) }); // CHANGE: a loss changing the remaining roster must not move a formerly shared entry into Private.
                if (entityType === 'community') { display.gardenIds = accessNoticeDisplay(observation.display).gardenIds || []; display.gardenLossIds = [...snapshot.notices.values()].filter(n => n.entityType === 'garden' && !n.restored && display.gardenIds.includes(n.entityId)).map(n => n.lossId); } // CHANGE
                await publish(session, snapshot, { operation: 'loss', entityType, entityId, deviceId, previousLossId, lossId, display, evidence }); // CHANGE
            } // NEW
        } // NEW
        return snapshot; // NEW
    }); } // NEW
    function publicNotices(snapshot, { deviceId, exclude = new Set(), referenceCity } = {}) { // CHANGE
        return [...snapshot.notices.values()].filter(n => !n.deviceId || n.deviceId === deviceId).map(n => ({ entityType: n.entityType, entityId: n.entityId, lossId: n.lossId, cycle: n.cycle, display: referenceCity === undefined ? n.display : { ...n.display, distanceKm: nearestDistance(referenceCity, n.entityType === 'community' ? [n.display.homeCity] : n.display.moduleCities) }, restored: n.restored, inactive: exclude.has(n.entityType + ':' + n.entityId), dismissed: n.dismissed, deviceOnly: !!n.deviceId, request: n.request ? { id: n.request.requestId, status: n.request.status } : null })); // CHANGE: derive current distances without writing records; restoration tombstones fence older renderer responses.
    } // NEW
    async function dismiss(session, input) { return run(async () => { // NEW
        const snapshot = await read(session), selected = [...snapshot.notices.values()].find(n => n.entityType === input.entityType && n.entityId === input.entityId && n.lossId === input.lossId && !n.restored); // NEW
        if (!selected) throw new Error('Access status changed. Reload the library before removing this entry.'); // NEW
        const targets = [...snapshot.notices.values()].filter(n => !n.restored && (n.lossId === selected.lossId || selected.entityType === 'community' && n.entityType === 'garden' && (n.display.communityId === selected.entityId || selected.display.gardenIds?.includes(n.entityId)))); // NEW
        const all = [...new Set([...targets.map(n => n.lossId), ...(selected.display.gardenLossIds || [])])], recorded = new Set(snapshot.records.flatMap(r => r.payload.notice?.operation === 'dismiss' ? r.payload.notice.lossIds : [])); // NEW
        const lossIds = all.filter(id => !recorded.has(id)); if (lossIds.length) await publish(session, snapshot, { operation: 'dismiss', lossIds }); // CHANGE
        return { ok: true, dismissedLossIds: all }; // CHANGE
    }); } // NEW
    async function current(session, entityType, entityId, deviceId = '') { const snapshot = await read(session); return snapshot.notices.get(entityKey(entityType, entityId, deviceId)); } // NEW
    /** Freeze private operation intent before any delivery. Every caller, including old bridges, shares the cycle. */ // NEW
    async function queueRequest(session, { entityId, lossId, intent, requestId, status = 'queued' }) { return run(async () => { // NEW
        const snapshot = await read(session), notice = snapshot.notices.get(entityKey('garden', entityId)); // NEW
        if (!notice || notice.restored || notice.dismissed || notice.lossId !== lossId) throw new Error('Access status changed. Reload before requesting access.'); // NEW
        if (notice.request) return notice.request; // NEW
        const intentHash = intent ? digest(canonical(intent)) : null, envelope = intent ? await identities.communityArchive('seal', intent, 'trellis-community-request:access-notice:' + lossId + ':intent') : null; // NEW
        await publish(session, snapshot, { operation: 'request', lossId, requestId, intentHash, envelope }); // NEW
        if (status !== 'queued') await publish(session, snapshot, { operation: 'status', lossId, requestId, status }); // NEW
        return snapshot.notices.get(notice.key).request; // NEW
    }); } // NEW
    async function requestTransition(session, lossId, requestId, status) { return run(async () => { // NEW
        const snapshot = await read(session), notice = [...snapshot.notices.values()].find(n => n.lossId === lossId); // NEW
        if (!notice?.request || notice.request.requestId !== requestId) return; // NEW
        if (status === 'delivered' ? notice.request.delivered : requestStatuses.indexOf(status) <= requestStatuses.indexOf(notice.request.status)) return; // NEW
        await publish(session, snapshot, { operation: status === 'delivered' ? 'delivered' : 'status', lossId, requestId, ...(status === 'delivered' ? {} : { status }) }); // NEW
    }); } // NEW
    async function pending(session) { const snapshot = await read(session); return [...snapshot.notices.values()].filter(n => n.request?.envelope && !n.request.delivered && !n.request.conflict); } // NEW
    async function openIntent(session, notice) { assertSession(session); return identities.communityArchive('open', notice.request.envelope, 'trellis-community-request:access-notice:' + notice.lossId + ':intent'); } // NEW
    return { read, observe, publicNotices, dismiss, current, queueRequest, requestTransition, pending, openIntent }; // NEW
} // NEW
