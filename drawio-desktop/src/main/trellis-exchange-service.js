/** Authenticated Exchange facade. The qualified coordinator owns transport and durable domain receipts. */ // NEW
import crypto from 'node:crypto'; // NEW
import { SYNC_PROTOCOL } from './trellis-share-protocol.js'; // NEW
import { countryCurrency } from './trellis-exchange-rates.js'; // NEW
const METHODS = new Set(['offer.publish', 'offer.withdraw', 'want.publish', 'want.withdraw', 'trade.propose', 'trade.request.withdraw', 'trade.accept', 'trade.amend', 'trade.amend.accept', 'trade.amend.decline', 'trade.amend.withdraw', 'trade.cancel', 'trade.close.propose', 'trade.close.accept', 'trade.handover', 'trade.receive', 'csa.availability', 'csa.publish', 'csa.review', 'csa.withdraw', 'csa.update', 'csa.request', 'csa.decide', 'csa.amend', 'csa.amend.accept', 'csa.revise', 'csa.collect', 'csa.end', 'csa.republish', 'csa.correct', 'csa.capacity', 'csa.request.withdraw', 'csa.increase', 'csa.apply', 'csa.message', 'csa.bulk', 'csa.pickup.change', 'csa.missed', 'csa.collection.correct', 'csa.read', 'csa.unread', 'message']); // CHANGE: completion and compensation commands remain internal to the coordinator.
const ADAPTER = ['qualified', 'readExchange', 'commitExchange', 'refreshExchange', 'onExchangeStatus', 'availability', 'lookupOperation', 'readInbox', 'readThread', 'markRead', 'notificationPreferences']; // CHANGE: readiness requires the complete member-facing contract.
const CLOSED = 'The Grand Exchange is awaiting qualified coordinator peer and community synchronization, garden authorization, and durable inventory reservation receipts.'; // NEW
const empty = () => ({ discovery: { offers: [], wants: [], programs: [] }, trades: [], agreements: [], programs: [], enrollments: [], threads: {}, inbox: [] }); // CHANGE
const id = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value) || ['__proto__', 'constructor', 'prototype'].includes(value)) throw new Error('Invalid Exchange identity.'); return value; }; // NEW
/** There is deliberately no parallel metadata journal or renderer-controlled readiness flag. */ // NEW
export function createExchangeService({ identities, library, communities, rates, coordinator, csa }) { // NEW
    let queue = Promise.resolve(); // NEW
    async function own() { // NEW
        const original = identities.session(); await identities.requireSession(); const session = identities.session(); if (original && (original.identityId !== session?.identityId || original.generation !== session?.generation)) throw new Error('Your identity changed. Reopen The Grand Exchange.'); if (!session) throw new Error('Log in to use The Grand Exchange.'); // NEW
        return { identityId: session.identityId, generation: session.generation }; // NEW
    } // NEW
    function unchanged(session) { // NEW
        const current = identities.session(); if (current?.identityId !== session.identityId || current.generation !== session.generation) throw new Error('Your identity changed. Reopen The Grand Exchange.'); // NEW
    } // NEW
    async function readiness(session, input = {}) { // CHANGE
        const supported = SYNC_PROTOCOL.garden === 6 && SYNC_PROTOCOL.community === 3 && SYNC_PROTOCOL.coordinatorExtensions?.ownerInventories === 1 && SYNC_PROTOCOL.coordinatorExtensions.inventory === 1 && SYNC_PROTOCOL.capabilities.peerProposals === true && SYNC_PROTOCOL.capabilities.communities === true; // CHANGE
        const implemented = supported && !!coordinator && ADAPTER.every(name => typeof coordinator[name] === 'function'); // NEW
        const qualified = implemented && await coordinator.qualified() === true; // NEW
        unchanged(session); // NEW
        const availability = qualified ? await coordinator.availability({ ...input, session }) : { online: false, reason: CLOSED }; // CHANGE
        unchanged(session); // NEW
        const releaseQualified = qualified && typeof coordinator.releaseQualified === 'function' && await coordinator.releaseQualified() === true; // NEW: implementation readiness never certifies the final candidate or its packages.
        unchanged(session); // NEW
        return { supported, implemented, authenticated: true, authorized: availability.authorized !== false, qualified, releaseQualified, operationSupported: availability.supported !== false, ...(availability.workflows ? { workflows: availability.workflows } : {}), online: availability.online === true, available: qualified && availability.authorized !== false && availability.supported !== false && availability.online === true, reason: qualified ? availability.reason || (availability.online ? '' : 'Connect to The Grand Exchange to continue.') : CLOSED }; // CHANGE
    } // NEW
    async function status(input = {}) { // CHANGE
        const session = await own(), location = await library.getReferenceCity(), current = await readiness(session, input); unchanged(session); // NEW
        return { identityId: session.identityId, currency: countryCurrency(location?.city?.country), ...current }; // CHANGE
    } // NEW
    async function list(input = {}) { // NEW
        const session = await own(), current = await status(input.agreementId ? { operation: { kind: 'readAgreement', target: id(input.agreementId) } } : input.communityId ? { communityId: id(input.communityId) } : {}); unchanged(session); // CHANGE
        if (!current.available) { const accessible = input.communityId ? {} : await communities.list({ scope: 'accessible' }); unchanged(session); return { ...empty(), ...current, ...accessible }; } // CHANGE
        if (input.agreementId) { const result = await coordinator.readExchange({ agreementId: id(input.agreementId), session }); unchanged(session); return { ...empty(), ...result, ...current }; } // NEW
        if (!input.communityId) { const result = await communities.list({ scope: 'accessible' }), privateState = current.workflows?.privateCoordination ? await coordinator.readExchange({ session }) : {}; unchanged(session); return { ...empty(), ...result, ...privateState, ...current }; } // CHANGE
        const result = await coordinator.readExchange({ communityId: id(input.communityId), cursor: input.cursor, session }); unchanged(session); // NEW
        return { ...result, ...current }; // NEW
    } // NEW
    async function execute(input, session) { // CHANGE
        unchanged(session); // NEW
        if (!METHODS.has(input.kind)) throw new Error('Unsupported Exchange command.'); // NEW
        if (input.kind.startsWith('csa.') && csa) { // NEW
            if (['actorIdentityId', 'authorization', 'receipts', 'session', 'at'].some(name => Object.hasOwn(input, name))) throw new Error('Exchange authority is derived from the authenticated session.'); // NEW
            const result = await csa.command(input); unchanged(session); return result; // NEW
        } // NEW
        const current = await readiness(session, { communityId: input.communityId, operation: input }); // CHANGE
        if (!current.qualified) throw Object.assign(new Error(current.reason), { code: 'EXCHANGE_NOT_QUALIFIED' }); // NEW
        if (!current.operationSupported) throw Object.assign(new Error(current.reason), { code: 'EXCHANGE_UNSUPPORTED' }); // NEW
        if (!current.authorized) throw Object.assign(new Error(current.reason), { code: 'EXCHANGE_ACCESS_DENIED' }); // NEW
        if (!current.online) throw Object.assign(new Error(current.reason), { code: 'EXCHANGE_OFFLINE' }); // NEW
        if (['actorIdentityId', 'authorization', 'receipts', 'session', 'at'].some(name => Object.hasOwn(input, name))) throw new Error('Exchange authority is derived from the authenticated session.'); // NEW
        const operation = { id: input.operationId ? id(input.operationId) : crypto.randomUUID(), kind: input.kind, ...(input.target ? { target: id(input.target) } : {}), data: structuredClone(input.data || {}) }; // NEW
        unchanged(session); // NEW
        // commitExchange rechecks current community/garden authority and returns durable validation states. // NEW
        const result = await coordinator.commitExchange({ ...(input.communityId ? { communityId: id(input.communityId) } : {}), session, operation }); // CHANGE
        unchanged(session); // NEW
        if (!result || !['queued', 'delivered', 'awaiting-validation', 'accepted', 'resolved'].includes(result.state)) throw new Error('The coordinator did not return a validated Exchange result.'); // NEW
        return result; // NEW
    } // NEW
    function command(input) { // CHANGE: reject disconnected calls at submission time as well as at execution time.
        const captured = structuredClone(input); // NEW
        const author = own().then(async session => { // NEW
            if (!METHODS.has(captured.kind)) throw new Error('Unsupported Exchange command.'); // NEW
            const current = await readiness(session, { communityId: captured.communityId, operation: captured }); // NEW
            if (!current.available) throw Object.assign(new Error(current.reason), { code: !current.qualified ? 'EXCHANGE_NOT_QUALIFIED' : !current.operationSupported ? 'EXCHANGE_UNSUPPORTED' : !current.authorized ? 'EXCHANGE_ACCESS_DENIED' : 'EXCHANGE_OFFLINE' }); // CHANGE
            return session; // NEW
        }); // NEW
        const run = queue.then(async () => execute(captured, await author)); queue = run.catch(() => {}); // NEW
        return author.then(() => run); // NEW: an offline caller gets its rejection without waiting for a prior online command.
    } // NEW
    async function estimate(input) { // CHANGE: Exchange estimates obey the same online boundary as its other member-facing reads.
        const session = await own(), current = await readiness(session); // NEW
        if (!current.available) throw Object.assign(new Error(current.reason), { code: current.qualified ? 'EXCHANGE_OFFLINE' : 'EXCHANGE_NOT_QUALIFIED' }); // NEW
        const result = await rates.estimate(structuredClone(input)); unchanged(session); return result; // NEW
    } // NEW
    async function refresh() { // CHANGE
        if (!identities.session()) return; const session = await own(), current = await readiness(session); // NEW
        if (current.available) { const result = await coordinator.refreshExchange({ session }); unchanged(session); return result; } // NEW
    } // NEW
    /** Resolve an uncertain submitted operation by exact ID before any resubmission. */ // NEW
    async function operationStatus(input) { // NEW
        const session = await own(), current = await readiness(session, { communityId: input.communityId, operation: { kind: 'lookupOperation', ...(input.garden ? { data: { garden: input.garden } } : {}), ...(!input.garden && input.agreementId ? { target: id(input.agreementId) } : {}) } }); // CHANGE
        if (!current.available) throw Object.assign(new Error(current.reason), { code: 'EXCHANGE_OFFLINE' }); // NEW
        if (!input.communityId && !input.agreementId && !input.garden) throw new Error('Choose the community publication or private agreement for this operation.'); // NEW
        const result = await coordinator.lookupOperation({ ...(input.communityId ? { communityId: id(input.communityId) } : {}), ...(input.agreementId ? { agreementId: id(input.agreementId) } : {}), ...(input.garden ? { garden: structuredClone(input.garden) } : {}), operationId: id(input.operationId), session }); unchanged(session); return result; // CHANGE
    } // NEW
    async function privateRead(method, input) { // NEW
        input ||= {}; // NEW
        const session = await own(); // CHANGE
        if (input.expectedIdentityId != null && id(input.expectedIdentityId) !== session.identityId) throw Object.assign(new Error('Your identity changed. Reopen The Grand Exchange.'), { code: 'EXCHANGE_IDENTITY_CHANGED' }); // NEW
        const current = await readiness(session, { communityId: input.communityId, operation: { kind: method, ...(input.agreementId ? { target: id(input.agreementId) } : {}) } }); // CHANGE
        if (!current.available) throw Object.assign(new Error(current.reason), { code: current.operationSupported ? 'EXCHANGE_OFFLINE' : 'EXCHANGE_UNSUPPORTED' }); // CHANGE
        if (typeof coordinator[method] !== 'function') throw new Error('This Exchange operation is unavailable.'); // NEW
        const request = { session, ...(input.communityId ? { communityId: id(input.communityId) } : {}) }; // CHANGE
        if (input.agreementId) request.agreementId = id(input.agreementId); // NEW
        if (method === 'readInbox') { // NEW
            if (input.filter != null && !['inbox', 'closed'].includes(input.filter)) throw new Error('Invalid Activity filter.'); // NEW
            request.filter = input.filter || 'inbox'; if (input.focus != null) request.focus = id(input.focus); // CHANGE
            if (input.refresh === true) void coordinator.refreshActivity?.(session).catch(() => {}); // NEW // NEW
        } // NEW
        if (method === 'ackActivity') request.operationId = input.operationId == null ? crypto.randomUUID() : id(input.operationId); // NEW
        for (const name of ['after', 'through']) if (input[name] != null) { if (typeof input[name] !== 'string' || input[name].length > 1000) throw new Error('Invalid Exchange cursor.'); request[name] = input[name]; } // NEW
        if (input.limit != null) { if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) throw new Error('Choose an Exchange page size from 1 to 100.'); request.limit = method === 'readInbox' ? Math.min(30, input.limit) : input.limit; } // NEW
        if (method === 'notificationPreferences' && Object.hasOwn(input, 'desktop')) { if (typeof input.desktop !== 'boolean') throw new Error('Desktop notification preference must be true or false.'); request.desktop = input.desktop; } // NEW
        const result = await coordinator[method](request); unchanged(session); return result; // CHANGE
    } // NEW
    async function csaReadCall(method, input = {}) { // NEW
        const session = await own(); if (!csa) throw new Error('CSA is unavailable in this build.'); // NEW
        const result = await csa[method](structuredClone(input)); unchanged(session); return result; // NEW
    } // NEW
    return { csaList: input => csaReadCall('list', input), csaRead: input => csaReadCall('read', input), csaPending: input => csaReadCall('pendingActions', input), csaRetry: input => csaReadCall('retry', input), status, list, command, estimate, refresh, operationStatus, inbox: input => privateRead('readInbox', input), thread: input => privateRead('readThread', input), activityHistory: input => privateRead('readActivity', input), markRead: input => privateRead('markRead', input), ackActivity: input => privateRead('ackActivity', input), refreshActivity: async () => { const session = await own(); const result = await coordinator?.refreshActivity?.(session); unchanged(session); return { session, ...result }; }, notifications: input => privateRead('notificationPreferences', input), onStatus: listener => coordinator?.onExchangeStatus?.(listener) || (() => {}) }; // CHANGE
} // NEW
