import { communityProofFacts } from './trellis-community-facts.js'; // NEW
import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Identity-scoped CSA entry points, encrypted contact recovery and retained collection intent. */ // NEW
import path from 'node:path';
import crypto from 'node:crypto';
import { canonical, digest, safeId } from './trellis-share-protocol.js';
import { readJson } from './trellis-input-policy.js';
import { writeAtomic } from './trellis-syncthing-service.js';
import { verifyCommunityAuthority } from './trellis-community-current-state.js';
const collectionCommands = new Set(['csa.collect', 'csa.missed', 'csa.collection.correct']);
const commands = new Set(['csa.availability', 'csa.publish', 'csa.withdraw', 'csa.republish', 'csa.correct', 'csa.capacity', 'csa.request', 'csa.request.withdraw', 'csa.decide', 'csa.increase', 'csa.apply', 'csa.message', 'csa.bulk', 'csa.pickup.change', 'csa.collect', 'csa.missed', 'csa.collection.correct', 'csa.end', 'csa.read', 'csa.unread']);
const optional = filename => readJson(filename).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
export function createCsaService({ identities, communities, now = Date.now }) {
    let queue = Promise.resolve(), catalogQueue = Promise.resolve(), refreshTask, pendingTask, cacheScope, expectedContacts = 0; const activityCache = new Map(); // NEW
    async function login() { const session = identities.session(); await identities.requireSession(); if (!session) throw new Error('Log in to use CSA.'); unchanged(session); return session; } // CHANGE
    function unchanged(session) { const current = identities.session(); if (current?.identityId !== session.identityId || current.generation !== session.generation) throw new Error('Your identity changed. Reopen CSA.'); }
    const context = (session, id) => 'trellis-community-request:csa:' + session.identityId + ':' + id;
    const file = (session, name) => path.join(identities.metadataRoot(session.identityId), 'csa', name + '.json');
    async function load(session, name, fallback) { const record = await optional(file(session, name)); if (!record) return fallback; const result = await identities.communityArchive('open', record, context(session, name)); unchanged(session); return result; }
    async function save(session, name, value) { unchanged(session); const record = await identities.communityArchive('seal', value, context(session, name)); unchanged(session); await writeAtomic(file(session, name), JSON.stringify(record)); unchanged(session); }
    async function saveContact(session, contact) { // CHANGE
        await save(session, 'contact-' + contact.seasonId, contact);
        const contacts = await load(session, 'active', []); if (!contacts.includes(contact.seasonId)) { contacts.push(contact.seasonId); await save(session, 'active', contacts); }
    }
    function remember(session, contact) { const task = catalogQueue.then(() => saveContact(session, contact)); catalogQueue = task.catch(() => {}); return task; } // NEW
    async function contactFor(session, input) {
        const seasonId = safeId(input.seasonId || input.target);
        let contact = await load(session, 'contact-' + seasonId, null);
        const communityId = input.communityId || contact?.communityId; // NEW
        if (communityId) { // CHANGE
            try {
                const directory = await communities.exchangeDirectory({ communityId, listingIds: [seasonId], includeSources: true }); unchanged(session);
                const state = directory.facts || communityProofFacts(directory.proof, directory.entry);
                const listing = directory.listings.find(row => row.type === 'program' && row.id === seasonId && row.csaRoute);
                if (listing && state.member(session.identityId)) contact = { seasonId, communityId, route: { ...listing.csaRoute, entry: directory.entry, evidence: state.evidence(listing.csaRoute.anchor.shareId) }, garden: listing.garden, name: listing.name }; // CHANGE
            } catch (error) { if (!contact || !['PROOF_PENDING', 'COMMUNITY_PENDING', 'COMMUNITY_ACCESS_UNAVAILABLE', 'EXCHANGE_OFFLINE', 'CSA_PENDING', 'ENOENT', 'REPLAY_TIMEOUT'].includes(error.code)) throw error; } // CHANGE: a retained contact never hides invalid signatures, contradictions, or a changed identity.
        }
        if (!contact) throw new Error('Open the CSA offer from its community before continuing.');
        await remember(session, contact); return contact;
    }
    async function send(session, contact, payload) {
        const daemon = await identities.transport(session.identityId); unchanged(session);
        if (!daemon.csa) throw new Error('CSA requires the current desktop coordinator.');
        return daemon.csa.request(contact.route, { ...payload, identityId: session.identityId, communityId: contact.communityId, seasonId: contact.seasonId, garden: contact.garden }, () => unchanged(session));
    }
    async function publicationContact(session, input) {
        const directory = await communities.exchangeDirectory({ communityId: input.communityId, listingIds: [], diagramIds: [input.data.garden?.diagramId].filter(Boolean), endpoints: true }); unchanged(session);
        const state = directory.facts || communityProofFacts(directory.proof, directory.entry);
        const garden = input.data.garden, source = state.gardenDiagram(garden?.diagramId);
        if (!source || !state.member(session.identityId)) throw new Error('Choose an owned garden in the selected community.'); // CHANGE
        const proof = state.evidence(source.anchor.shareId), authority = projectAuthorityRecord(proof.payload.coordination).payload; // CHANGE
        const candidates = [...directory.endpoints, ...(directory.listings || []).filter(row => row.type === 'program' && row.csaRoute?.anchor.shareId === source.anchor.shareId).map(row => row.csaRoute.endpoint)]; // NEW
        const endpoint = candidates.find(endpoint => endpoint.payload.deviceId === authority.deviceId && endpoint.payload.publicKey === proof.payload.descriptor.coordinatorPublicKey); // CHANGE
        if (!endpoint) throw new Error('The producer coordinator contact is still arriving.');
        return { seasonId: safeId(input.target || input.data.id || crypto.randomUUID()), communityId: input.communityId, name: input.data.name, garden, route: { anchor: source.anchor, entry: directory.entry, endpoint, evidence: proof, position: { ...authority.parent, deviceId: authority.deviceId } } }; // CHANGE
    }
    async function runCommand(input, session) {
        unchanged(session); if (!commands.has(input.kind)) throw new Error('Unsupported CSA command.');
        input = { ...input, operationId: input.operationId || crypto.randomUUID() }; // NEW
        if (input.kind === 'csa.publish') input.data = { ...input.data, id: input.data.id || 'csa-season-' + digest(canonical([session.identityId, input.operationId])) }; // NEW
        const daemon = await identities.transport(session.identityId); // NEW
        if (daemon.backgroundStatus().state !== 'syncing' && !collectionCommands.has(input.kind)) throw Object.assign(new Error('Connect before submitting a new CSA action.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
        const contact = input.kind === 'csa.publish' ? await publicationContact(session, input) : await contactFor(session, { seasonId: input.target, communityId: input.communityId });
        const operation = { id: safeId(input.operationId || crypto.randomUUID()), kind: input.kind, data: structuredClone(input.data || {}) };
        const pending = await load(session, 'pending', {}), key = operation.id;
        if (Object.values(pending).some(row => row.contact.seasonId === contact.seasonId && row.operation.id !== operation.id)) throw new Error('Resolve the pending CSA action before submitting another action for this season.');
        if (pending[key] && canonical(pending[key].operation) !== canonical(operation)) throw new Error('The CSA operation ID has different retained contents.');
        pending[key] ||= { contact, operation }; await save(session, 'pending', pending); await remember(session, contact);
        try {
            const result = await send(session, contact, { operation });
            if (['accepted', 'resolved'].includes(result.state)) { delete pending[key]; await save(session, 'pending', pending); }
            return { ...result, seasonId: contact.seasonId };
        } catch (error) {
            if (error.code === 'CSA_REJECTED') { delete pending[key]; await save(session, 'pending', pending); throw error; }
            if (collectionCommands.has(operation.kind)) return { state: 'awaiting-validation', operationId: operation.id, seasonId: contact.seasonId, reason: 'Your encrypted pickup action is retained. Check its outcome after reconnecting.' };
            throw Object.assign(error, { operationId: operation.id, seasonId: contact.seasonId });
        }
    }
    function command(input) {
        const captured = structuredClone(input), author = login(), task = queue.then(async () => { const session = await author; unchanged(session); return runCommand(captured, session); }); queue = task.catch(() => {}); return task;
    }
    async function read(input) {
        const session = await login(), contact = await contactFor(session, input), result = await send(session, contact, { method: input.method || 'read', ...(input.enrollmentId ? { enrollmentId: safeId(input.enrollmentId) } : {}), ...(input.before === undefined ? {} : { before: input.before }), ...(input.operationId ? { operationId: safeId(input.operationId) } : {}) });
        unchanged(session); return result;
    }
    async function list(input = {}) {
        const session = await login(), contacts = await load(session, 'active', []), enrollments = [], errors = [];
        for (const seasonId of contacts) {
            try { const result = await read({ seasonId }); if (result.season) enrollments.push({ ...result, seasonId }); else errors.push({ seasonId, reason: 'Waiting for the CSA coordinator.' }); }
            catch (error) { errors.push({ seasonId, reason: error.message }); }
        }
        let offers = [];
        if (input.communityId) { const directory = await communities.exchangeDirectory({ communityId: input.communityId }); offers = directory.listings.filter(row => row.type === 'program' && row.visible !== false && row.csaRoute).map(row => ({ ...row, pickupDates: row.pickupDates.filter(pickup => pickup.opensAt > now()) })); }
        unchanged(session); return { enrollments, offers, errors };
    }
    async function checkPending(session) { // CHANGE
        unchanged(session); const pending = await load(session, 'pending', {}), results = [];
        for (const [id, row] of Object.entries(pending)) {
            let outcome = { state: 'pending' };
            try { const response = await send(session, row.contact, { method: 'outcome', operationId: id }); outcome = response.outcome || outcome; } catch (_) { unchanged(session); }
            if (['accepted', 'resolved', 'rejected'].includes(outcome.state)) { delete pending[id]; continue; }
            let eligible = false, conflict = false, reason = 'Waiting for exact operation outcome.'; // CHANGE
            if (outcome.state === 'unknown') {
                try {
                    const result = row.operation.kind === 'csa.publish' ? {} : await send(session, row.contact, { method: 'read' }); // CHANGE
                    const season = result.season, pickup = season?.pickups.find(pickup => pickup.id === row.operation.data.pickupId);
                    const enrollments = result.owner ? Object.values(season?.enrollments || {}) : season?.enrollments || [], enrollment = enrollments.find(item => item.id === row.operation.data.enrollmentId), final = enrollment?.collections?.[pickup?.id]?.status; // NEW
                    eligible = !collectionCommands.has(row.operation.kind) || !!pickup && !pickup.cancelled && enrollment?.status === 'accepted' && now() >= pickup.window.opensAt && (row.operation.kind === 'csa.collection.correct' ? result.owner && ['confirmed', 'missed'].includes(final) : !['confirmed', 'missed'].includes(final) && (row.operation.kind !== 'csa.missed' || result.owner && now() > pickup.window.closesAt) && (row.operation.data.confirm !== true || result.owner)); // CHANGE
                    conflict = collectionCommands.has(row.operation.kind) && !!pickup && !!enrollment && !eligible && (pickup.cancelled || ['confirmed', 'missed'].includes(final)); // NEW
                    reason = conflict ? 'The current pickup is ' + (pickup.cancelled ? 'cancelled' : final) + '. Review its decision before retaining it.' : eligible ? 'The original action is available for explicit retry.' : 'Review the current pickup before resubmitting.'; // CHANGE
                } catch (_) { unchanged(session); }
            }
            results.push({ operationId: id, seasonId: row.contact.seasonId, kind: row.operation.kind, state: outcome.state, eligible, conflict, reason });
        }
        await save(session, 'pending', pending);
        return { actions: results };
    }
    function pendingActions() { // NEW
        const author = login(), task = queue.then(async () => { const session = await author; unchanged(session); return checkPending(session); }); queue = task.catch(() => {}); return task; // NEW
    } // NEW
    function retry(input) { // CHANGE
        const author = login(), task = queue.then(async () => { // NEW
            const session = await author; unchanged(session); const states = await checkPending(session), state = states.actions.find(row => row.operationId === input.operationId); // NEW
            const pending = await load(session, 'pending', {}), row = pending[input.operationId]; // NEW
            if (!row) throw new Error('The pending action was already resolved. Refresh CSA.'); // NEW
            if (input.reviewed === true && state?.state === 'unknown' && state.conflict) { // NEW
                await save(session, 'reviewed-' + safeId(input.operationId), { ...row, resolution: 'retained-current-decision', reviewedAt: now() }); // NEW
                delete pending[input.operationId]; await save(session, 'pending', pending); return { state: 'resolved', operationId: input.operationId }; // NEW
            } // NEW
            if (!state?.eligible || state.state !== 'unknown') throw new Error('Check and review the exact pending outcome before retrying.'); // NEW
            return runCommand({ kind: row.operation.kind, communityId: row.contact.communityId, target: row.contact.seasonId, operationId: row.operation.id, data: row.operation.data }, session); // NEW
        }); queue = task.catch(() => {}); return task; // NEW
    }
    /** Background reads populate a short-lived index. Inbox paging itself performs no remote requests. */ // NEW
    async function refreshActivity() { // NEW
        const session = await login(), scope = canonical([session.identityId, session.generation]); // NEW
        if (cacheScope !== scope) { activityCache.clear(); cacheScope = scope; } // NEW
        if (refreshTask) return refreshTask; // CHANGE
        if (!pendingTask) pendingTask = pendingActions().catch(() => {}).finally(() => { pendingTask = null; }); // NEW
        refreshTask = (async () => { // NEW
            const ids = await load(session, 'active', []), retained = new Set(ids); // NEW
            expectedContacts = ids.length; // NEW
            for (const id of activityCache.keys()) if (!retained.has(id)) activityCache.delete(id); // NEW
            for (let offset = 0; offset < ids.length; offset += 4) await Promise.all(ids.slice(offset, offset + 4).map(async seasonId => { // NEW
                try { // NEW
                    const response = await read({ seasonId, method: 'activity' }); unchanged(session); // NEW
                    if (response.rows) { const contact = await load(session, 'contact-' + seasonId, null); unchanged(session); activityCache.set(seasonId, { rows: response.rows.map(row => ({ ...row, ...(contact?.communityId ? { communityId: contact.communityId } : {}), ...(contact?.garden?.diagramId ? { diagramId: contact.garden.diagramId } : {}) })), expires: Date.now() + 15000 }); } else activityCache.delete(seasonId); // CHANGE: inbox grouping uses stable source IDs. // NEW
                } catch (_) { unchanged(session); activityCache.delete(seasonId); } // NEW
            })); // NEW
            return activityEntries(session); // NEW
        })().finally(() => { refreshTask = null; }); return refreshTask; // NEW
    } // NEW
    function activityEntries(session) { // NEW
        if (cacheScope !== canonical([session.identityId, session.generation])) return []; // NEW
        return [...activityCache.values()].flatMap(entry => entry.rows.map(row => ({ row, expires: entry.expires, authorized: () => { unchanged(session); return true; } }))); // NEW
    } // NEW
    return { activityComplete: session => cacheScope === canonical([session.identityId, session.generation]) && activityCache.size === expectedContacts && [...activityCache.values()].every(entry => entry.expires > Date.now()), activityEntries, refreshActivity, command, read, list, pendingActions, retry, supported: () => true };
}
