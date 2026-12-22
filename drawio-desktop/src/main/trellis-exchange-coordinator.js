/** Production Exchange orchestration uses the authenticated community owner and accepted garden inventory. */ // NEW
import { canonical, digest, safeId, SYNC_PROTOCOL } from './trellis-share-protocol.js'; // CHANGE
import crypto from 'node:crypto';
import { tradeTermsDigest } from './trellis-exchange-preparation.js'; // CHANGE // NEW
import { createExchangeActivityIndex } from './trellis-exchange-activity-index.js'; // NEW
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // NEW
import { validatePublicListing } from './trellis-exchange-discovery.js'; // NEW
import { prepareSeedRequest, seedListingDigest, seedRequestApprovalId, seedRequestDeliveryId, seedRequestId, seedRequestWithdrawalId, seedReservationId } from './trellis-seed-request.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW

const PUBLIC_COMMANDS = new Set(['offer.publish', 'offer.withdraw', 'want.publish', 'want.withdraw']); // NEW
const PRIVATE_COMMANDS = new Set(['trade.accept', 'trade.handover', 'trade.receive', 'trade.cancel', 'trade.close.propose', 'trade.close.accept', 'trade.amend', 'trade.amend.accept', 'trade.amend.decline', 'trade.amend.withdraw', 'message', 'readAgreement', 'readThread', 'readActivity', 'markRead', 'ackActivity']); // CHANGE
const LISTING_FIELDS = new Set(['id', 'garden', 'cropRef', 'varietyRef', 'seeds', 'area', 'name', 'description', 'terms', 'currencyConfirmed', 'wantId']); // NEW
const WORKFLOWS = Object.freeze({ seedDiscovery: true, seedTrading: false, csa: false, activity: false }); // NEW
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); }; // NEW

/** Compatibility is implementation readiness; exact frozen-candidate release qualification remains separate. */ // NEW
import { farmFor, requestQuote } from './trellis-fulfillment-service.js';
export function createExchangeCoordinator({ memberHub, identities, communities, inventories, preferences, csa }) { // NEW
    const activity = createExchangeActivityIndex(), listeners = new Set(); let refreshTask; // NEW
    function unchanged(session) { // NEW
        const current = identities.session(); // NEW
        if (!current || current.identityId !== session?.identityId || current.generation !== session.generation) fail('EXCHANGE_IDENTITY_CHANGED', 'Your identity changed. Reopen The Grand Exchange.'); // NEW
    } // NEW
    async function authenticate(session) { unchanged(session); await identities.requireSession(); unchanged(session); } // NEW
    const privateSupported = () => SYNC_PROTOCOL.coordinatorExtensions?.privateCoordination === 1 && typeof inventories.privateRoutes === 'function' && typeof inventories.privateRequest === 'function' && typeof inventories.list === 'function'; // NEW
    const requestsSupported = () => SYNC_PROTOCOL.coordinatorExtensions?.seedRequests === 1 && privateSupported() && typeof inventories.agreementSubmission === 'function' && typeof inventories.exchangeCommand === 'function'; // CHANGE
    const workflows = () => { const ready = requestsSupported(); return { ...WORKFLOWS, csa: !!csa?.supported(), seedTrading: ready, seedRequests: ready, privateCoordination: privateSupported(), activity: activitySupported() }; }; // CHANGE
    const activitySupported = () => privateSupported() && typeof inventories.activityRow === 'function' && !!preferences; // NEW
    /** Inspect only currently authorized local source registrations; no community lookup is needed for existing agreements. */ // NEW
    async function privateReferences(session, agreementId, onUnavailable = () => {}, activityOnly = false) { // CHANGE
        if (!privateSupported()) return []; const available = await inventories.list(), references = new Map(); unchanged(session); // NEW
        if (available.errors?.length) onUnavailable(); // NEW
        for (const garden of available.gardens.filter(garden => garden.canTrade)) { // NEW
            try { // CHANGE
                const source = await inventories.privateRoutes({ garden, agreementId, ...(activityOnly ? { activityOnly: true } : {}) }); unchanged(session); // CHANGE
                for (const route of source.routes) { // CHANGE
                    const previous = references.get(route.agreementId); // CHANGE
                    if (previous && (previous.availabilityReason !== 'sharing-paused' || source.availabilityReason === 'sharing-paused')) continue; // CHANGE: prefer a healthy route when one agreement has multiple source projects.
                    references.set(route.agreementId, { id: route.agreementId, garden: { diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId }, name: garden.name, route, ...(activityOnly && source.availabilityReason ? { availabilityReason: source.availabilityReason } : {}) }); // CHANGE
                } // CHANGE
            } // CHANGE
            catch (_) { unchanged(session); onUnavailable(); /* One unavailable project does not close another currently authorized source. */ } // NEW
        } // NEW
        return [...references.values()]; // NEW
    } // NEW
    async function privateRequest(agreementId, kind, data, session, operationId = crypto.randomUUID(), resolved) { // NEW
        safeId(agreementId); const reference = resolved || (await privateReferences(session, agreementId))[0]; // NEW
        if (!reference) fail('EXCHANGE_ACCESS_UNAVAILABLE', 'The current authorized garden route is unavailable.'); // NEW
        const operation = { id: operationId, kind, target: agreementId, data }, deliveryId = 'member-' + digest(canonical([session.identityId, agreementId, operationId])); // NEW
        const result = await inventories.privateRequest({ garden: reference.garden, agreementId, operation, deliveryId }); unchanged(session); // NEW
        if (result.state === 'rejected') fail(result.code || 'EXCHANGE_COMMAND_REJECTED', result.reason || 'The private request was rejected.'); // NEW
        return result; // NEW
    } // NEW
    function qualified() { // NEW
        return SYNC_PROTOCOL.garden === 6 && SYNC_PROTOCOL.community === 3 && SYNC_PROTOCOL.coordinatorExtensions?.ownerInventories === 1 && SYNC_PROTOCOL.coordinatorExtensions.inventory === 1 && SYNC_PROTOCOL.coordinatorExtensions.exchangeDiscovery === 1 && ['exchangeDirectory', 'exchangeAvailability', 'exchangeOperation', 'publishExchange'].every(name => typeof communities[name] === 'function') && typeof inventories.access === 'function'; // CHANGE
    } // NEW
    async function availability({ session, communityId, operation } = {}) { // NEW
        await authenticate(session); // NEW
        if (operation?.kind?.startsWith('csa.') && csa?.supported()) return { supported: true, authorized: true, online: true, workflows: workflows() }; // NEW
        if (['readInbox', 'notificationPreferences'].includes(operation?.kind) && activitySupported()) return { supported: true, authorized: true, online: true, workflows: workflows() }; // NEW
        if (operation?.kind === 'ackActivity' && !activitySupported()) return { supported: false, authorized: false, online: false, workflows: workflows(), reason: 'Activity is unavailable in this build.' }; // NEW
        if (operation?.target && (PRIVATE_COMMANDS.has(operation.kind) || operation.kind === 'lookupOperation')) { // NEW
            const supported = privateSupported() && (operation.kind !== 'trade.accept' || typeof inventories.exchangeCommand === 'function');
            let unavailable = false;
            const authorized = supported && (await privateReferences(session, safeId(operation.target), () => { unavailable = true; })).length > 0;
            // An incomplete catalog cannot establish a denial. Keep the command
            // blocked and report the same unresolved route as privateRequest.
            if (!authorized && unavailable) fail('EXCHANGE_ACCESS_UNAVAILABLE', 'The current authorized garden route is unavailable.');
            return { supported, authorized, online: authorized, workflows: workflows(), reason: authorized ? '' : 'The current authorized agreement garden is unavailable.' }; // NEW
        } // NEW
        if ((operation?.kind === 'lookupOperation' || operation?.kind === 'trade.request.withdraw') && operation.data?.garden && requestsSupported()) { // CHANGE
            const result = await inventories.access(operation.data.garden, context => ({ authorized: context.can('manage_seed_exchange'), online: context.daemon.backgroundStatus().state === 'syncing' })); // CHANGE
            unchanged(session); return { ...result, supported: true, workflows: workflows() }; // CHANGE
        } // CHANGE
        const supported = !operation || PUBLIC_COMMANDS.has(operation.kind) || operation.kind === 'lookupOperation' || operation.kind === 'trade.propose' && requestsSupported(); // CHANGE
        const result = await communities.exchangeAvailability({ communityId }); unchanged(session); // NEW
        if (supported && result.online && operation && PUBLIC_COMMANDS.has(operation.kind)) { // NEW
            let garden = operation.data?.garden; // NEW
            if (!garden && operation.target && communityId) garden = (await directory(communityId, session, { listingIds: [operation.target] })).listings.find(row => row.id === operation.target)?.garden; // NEW
            if (garden) { // NEW
                try { const source = await inventories.access(garden, context => sourceAvailability(context)); unchanged(session); if (!source.online || !source.authorized) return { ...result, ...source, supported, workflows: WORKFLOWS }; } // NEW
                catch (error) { unchanged(session); return { ...result, online: false, authorized: false, supported, workflows: WORKFLOWS, reason: error.message }; } // NEW
            } // NEW
        } // NEW
        if (!operation && !communityId && !result.online && (activitySupported() ? activity.page(session, { limit: 1 }).rows.length : (await privateReferences(session)).length)) return { online: true, authorized: true, supported: true, workflows: workflows(), discoveryOnline: false, reason: 'Public discovery is unavailable. Existing private agreements use their own garden authorities.' }; // NEW
        return { ...result, supported, workflows: workflows(), reason: !supported ? 'This Exchange workflow is awaiting production integration.' : result.reason }; // CHANGE
    } // NEW
    async function directory(communityId, session, selection = {}) { // NEW
        const result = await communities.exchangeDirectory({ communityId: safeId(communityId), ...selection }); unchanged(session); // NEW
        if (result.facts) { if (result.entry.id !== communityId || result.facts.metadata.archived || !result.facts.member(session.identityId)) fail('EXCHANGE_ACCESS_DENIED', 'Current community membership is required for discovery.'); return { ...result, current: result.facts }; } // NEW
        const verified = verifyCommunityAuthority(result.proof, result.entry); // NEW
        if (result.entry.id !== communityId || verified.state.archived || !verified.state.members.has(session.identityId)) fail('EXCHANGE_ACCESS_DENIED', 'Current community membership is required for discovery.'); // NEW
        return { ...result, current: verified.state }; // NEW
    } // NEW
    /** Reuse the authenticated routes for this refresh. Each private read still rechecks garden authority. */
    async function readSeedTrades({ session }) {
        await authenticate(session);
        let incomplete = false;
        const routes = await privateReferences(session, undefined, () => { incomplete = true; });
        const trades = [];
        // Bounded independent reads avoid an all-gardens route scan for every agreement.
        let next = 0;
        async function read() {
            while (next < routes.length) {
                const route = routes[next++];
                try {
                    const result = await privateRequest(route.id, 'readAgreement', {}, session, undefined, route);
                    if (result.agreement) trades.push(result.agreement); else incomplete = true;
                } catch (_) { unchanged(session); incomplete = true; }
            }
        }
        await Promise.all(Array.from({length:Math.min(3,routes.length)},read)); unchanged(session);
        return { trades, incomplete };
    }
    async function readExchange({ communityId, agreementId, session, cursor, directoryOnly }) { // CHANGE
        await authenticate(session); // NEW
        if (agreementId) { const result = await privateRequest(agreementId, 'readAgreement', {}, session); return { trades: result.agreement ? [{ ...result.agreement, termsDigest: tradeTermsDigest(result.agreement) }] : [], state: result.state, operationId: result.operationId, activity: result.activity, workflows: workflows() }; } // NEW
        const agreements = directoryOnly && communityId ? [] : await privateReferences(session); if (!communityId) return { agreements, workflows: workflows() }; // NEW
        const source = await directory(communityId, session, { cursor }), state = globalThis.TrellisExchangeCore.empty(); // CHANGE
        for (const listing of source.listings || Object.values(source.current.exchangeListings || {})) { // NEW
            const collection = listing.type === 'offer' ? state.offers : listing.type === 'want' ? state.wants : state.programs; // NEW
            if (listing.type === 'program' && listing.visible === false) continue; // NEW
            collection[listing.id] = { ...listing, visible: true, ...(listing.type === 'program' ? { status: 'active' } : {}) }; // NEW
        } // NEW
        const discovery = globalThis.TrellisExchangeCore.discovery(state); // CHANGE
        const inventoryNames = source.sourceNames || new Map(source.current.gardens.map(garden => [garden.anchor.diagramId, source.current.evidence.get(garden.anchor.shareId)?.payload.name || garden.name])); // CHANGE
        for (const listing of [...discovery.offers, ...discovery.wants]) {
            const farm = farmFor(source.current, listing.garden.diagramId);
            if (farm) listing.fulfillment = farm;
        }
        for (const listing of discovery.offers) { // CHANGE
            listing.listingDigest = seedListingDigest({ ...listing, type: 'offer' }); // CHANGE: the request is bound to the exact quote the owner reviewed.
            listing.sourceName = inventoryNames.get(listing.garden.diagramId) || ''; // CHANGE: display only the public project name from the accepted directory.
        } // CHANGE
        unchanged(session); // CHANGE
        return { discovery, agreements, next: source.next || null, workflows: workflows() }; // CHANGE
    } // NEW
    function publication(operation, communityId, session, source) { // NEW
        const type = operation.kind.startsWith('offer.') ? 'offer' : 'want', data = operation.data || {}; // NEW
        if (Object.keys(data).some(name => !LISTING_FIELDS.has(name)) || type === 'want' && (data.terms !== undefined || data.wantId !== undefined)) fail('EXCHANGE_INVALID_LISTING', 'Unsupported listing field.'); // NEW
        if (operation.kind.endsWith('.withdraw')) { // NEW
            if (Object.keys(data).length) fail('EXCHANGE_INVALID_LISTING', 'Withdraw the original listing without changing its contents.'); // NEW
            const previous = source.current.listing ? source.current.listing(safeId(operation.target)) : source.current.exchangeListings?.[safeId(operation.target)]; // NEW
            if (!previous || previous.type !== type) fail('EXCHANGE_LISTING_UNAVAILABLE', 'This listing is no longer advertised.'); // NEW
            return { id: previous.id, type, garden: previous.garden, withdraw: true }; // NEW
        } // NEW
        if (operation.target || !data.id || !data.garden) fail('EXCHANGE_INVALID_LISTING', 'Choose a stable listing identity and source garden.'); // NEW
        safeId(data.id); // NEW
        if (globalThis.TrellisExchangeCore.seedTermsKind(data.terms) === 'sale' && data.currencyConfirmed !== true) fail('EXCHANGE_CURRENCY_CONFIRMATION', 'Confirm the advertised currency before publishing this price.'); // NEW
        const previous = source.current.listing ? source.current.listing(data.id) : source.current.exchangeListings?.[data.id], { currencyConfirmed, ...values } = structuredClone(data); // NEW
        const listing = { ...values, communityId, owner: previous?.owner || session.identityId }; // NEW
        validatePublicListing(type, listing); // NEW: private nested fields are rejected before signed publication, including proposals that a coordinator would later reject.
        return { id: data.id, type, garden: listing.garden, listing }; // NEW
    } // NEW
    /** The original principal and source authority are checked again immediately before signed publication. */ // NEW
    function sourceAvailability(context) { // NEW
        const authorized = context.can('manage_seed_exchange'), status = context.daemon.listStatus(context.caller).find(row => row.shareId === context.canvas.shareId); // NEW
        const online = status?.exchangeAvailability?.newBusiness === true && context.daemon.backgroundStatus().state === 'syncing' && !!status && !status.paused && status.editingAvailability?.available === true && !status.revoked && !status.retired && !status.fenced && !status.pending && !status.localRemoved; // NEW
        return { authorized, online, reason: !authorized ? 'Current seed-trading authority is required.' : online ? '' : status?.exchangeAvailability?.reason || status?.editingAvailability?.reason || 'The source garden authority is unavailable.' }; // NEW
    } // NEW
    async function authorizeSource(advertisement, session) { // NEW
        return inventories.access(advertisement.garden, async context => { // NEW
            unchanged(session); // NEW
            const status = sourceAvailability(context); // CHANGE: idle activity and paused transport have distinct meanings.
            if (!status.authorized) fail('EXCHANGE_ACCESS_DENIED', status.reason); if (!status.online) fail('EXCHANGE_OFFLINE', status.reason); // NEW
            if (!advertisement.withdraw) { // NEW
                const listing = advertisement.listing, seeds = globalThis.TrellisSeedsCore, definitions = context.workspaceReferences || context.references; // CHANGE: use the same shared definitions as inventory management.
                seeds.validateDefinitions([{ cropRef: listing.cropRef, varietyRef: listing.varietyRef || '', seeds: 0, unit: 'seed', seedsPerUnit: 1 }], definitions); // CHANGE
                if (advertisement.type === 'offer') { // NEW
                    const stock = seeds.normalize(context.workspace.value.seeds); // NEW
                    const plans = context.workspace.value.plans, coverage = seeds.planningStatus(stock, plans, definitions); // CHANGE
                    const item = coverage.availability.find(item => seeds.key(item) === seeds.key(listing)); // NEW
                    if (!coverage.protectionKnown || !item || listing.seeds > item.available) fail('EXCHANGE_STOCK_UNAVAILABLE', 'Only current uncommitted surplus may be advertised.'); // NEW
                } // NEW
            } // NEW
            unchanged(session); // NEW
        }); // NEW
    } // NEW
    /** Reserve each owner's outgoing seeds locally before delivering their immutable agreement approval. */ // CHANGE
    async function approveTrade(operation, communityId, session) { // CHANGE
        if (Object.keys(operation.data || {}).some(key => !['party', 'termsDigest'].includes(key))) fail('EXCHANGE_INVALID_APPROVAL', 'Choose the trade side without supplying inventory evidence.'); // CHANGE
        const party = operation.data.party || session.identityId; // CHANGE
        if (!/^[a-f0-9]{64}$/.test(operation.data.termsDigest || '')) fail('EXCHANGE_TERMS_CHANGED', 'Review the current agreement terms before approving.'); // CHANGE
        const previous = await privateRequest(operation.target, 'lookupOperation', { operationId: operation.id }, session); // CHANGE
        if (!previous.lookup) fail('EXCHANGE_UNCERTAIN', 'Wait for the agreement to resolve the earlier approval before reserving stock.'); // CHANGE
        if (previous.lookup.state !== 'unknown') { // CHANGE
            const result = previous.lookup.result; // CHANGE
            if (result?.party !== party || result?.termsDigest !== operation.data.termsDigest) fail('EXCHANGE_OPERATION_COLLISION', 'This approval ID already has a different or rejected outcome.'); // CHANGE
            return result; // CHANGE: recovery returns the original result before attempting any local stock effect.
        } // CHANGE
        const reference = (await privateReferences(session, operation.target))[0]; // CHANGE
        if (!reference) fail('EXCHANGE_ACCESS_UNAVAILABLE', 'The current owner garden route is unavailable.'); // CHANGE
        const trade = previous.agreement || (await privateRequest(operation.target, 'readAgreement', {}, session)).agreement; // CHANGE: older coordinators return only the exact outcome.
        if (!trade) fail('EXCHANGE_UNCERTAIN', 'Read the current agreement before approving it.'); // CHANGE
        const gardens = trade.partyGardens?.[party], termsDigest = tradeTermsDigest(trade); // CHANGE
        if (operation.data.termsDigest !== termsDigest) fail('EXCHANGE_TERMS_CHANGED', 'Review the current agreement terms before approving. Use operation lookup to resolve an earlier submission.'); // CHANGE
        if (!['delivered', 'awaiting-validation', 'accepted', 'paused'].includes(trade.status)) fail('EXCHANGE_INVALID_APPROVAL', 'This agreement cannot accept new approvals. Look up the original operation to recover an earlier outcome.'); // CHANGE
        if (!trade.parties.includes(party) || !Array.isArray(gardens) || !gardens.length) fail('EXCHANGE_INVALID_APPROVAL', 'Choose a represented side and its garden sources.'); // CHANGE
        const approvals = []; let directoryState; // CHANGE
        for (const garden of gardens) { // CHANGE
            const local = await inventories.access(garden, context => { // CHANGE
                if (!context.can('manage_seed_exchange')) fail('EXCHANGE_ACCESS_DENIED', 'Only the current garden owner may approve this source.'); // CHANGE
                const inventory = globalThis.TrellisSeedsCore.normalize(context.workspace.value.seeds); // CHANGE
                const prior = Object.values(inventory.receipts).find(row => row.kind === 'agreement-authorization' && row.agreementId === trade.id && row.termsDigest === termsDigest); // CHANGE
                if (!['accepted', 'paused', 'handing-over'].includes(trade.status)) { // CHANGE: a pre-existing proposal does not become a settlement obligation merely because its source was pinned.
                    if (!prior && party === trade.parties[1] && (context.workspace.farm?.revision || 0) !== (trade.fulfillment?.revision || 0)) fail('EXCHANGE_TERMS_CHANGED', 'Farm terms changed. Ask the buyer to review a new request.');
                    const availability = sourceAvailability(context), status = context.daemon.listStatus(context.caller).find(row => row.shareId === context.canvas.shareId); // CHANGE
                    if (!availability.online || status?.exchangeAvailability?.communityId !== (trade.communityId || communityId)) fail('EXCHANGE_OFFLINE', availability.reason || 'New approvals require the original community and its ready backup.'); // CHANGE
                } // CHANGE
                return { pinned: prior, reservations: inventory.reservations, userId: context.user.id, members: context.canvas.members || [] }; // CHANGE
            }); // CHANGE
            const pinned = local.pinned; // CHANGE
            if (!pinned && !directoryState) directoryState = await directory(communityId || trade.communityId, session, { listingIds: [], diagramIds: [...new Set(trade.lines.flatMap(line => [line.from.diagramId, line.to.diagramId]))] }); // CHANGE
            let sources = pinned?.sources; // CHANGE
            if (!sources) { // CHANGE
                const refs = [...new Map(trade.lines.flatMap(line => [line.from, line.to]).map(ref => [canonical([ref.diagramId, ref.pageId || '', ref.gardenId]), ref])).values()]; // CHANGE
                sources = refs.map(ref => { const registered = directoryState.current.gardenDiagram ? directoryState.current.gardenDiagram(ref.diagramId) : directoryState.current.gardens.find(source => source.anchor.diagramId === ref.diagramId); if (!registered) fail('EXCHANGE_ACCESS_DENIED', 'Every new trade source must belong to the community.'); return { anchor: registered.anchor, garden: ref }; }); // CHANGE
            } // CHANGE
            const commitments = trade.lines.flatMap((line, index) => { // CHANGE
                if (!globalThis.TrellisExchangeCore.sameGarden(line.from, garden)) return []; // CHANGE
                const existing = Object.entries(local.reservations).find(([, row]) => row.agreementId === trade.id && row.termsDigest === termsDigest && row.lineId === 'line-' + index && canonical(row.transferLines) === canonical([line]) && !row.replacedBy && (row.status === 'handed-over' || ['reserved', 'paused'].includes(row.status) && row.principalUserId === local.userId && row.principalIdentityId === session.identityId && (!row.approvalDeviceId || local.members.some(member => member.deviceId === row.approvalDeviceId && member.userId === local.userId)))); // CHANGE
                return [{ lineId: 'line-' + index, reservationId: existing?.[0] || (trade.id.startsWith('seed-request-') && !['accepted', 'paused', 'handing-over'].includes(trade.status) ? seedReservationId(trade.id, termsDigest, index) : 'owner-reservation-' + digest(canonical([trade.id, termsDigest, operation.id, session.identityId, garden, index]))), line }]; // CHANGE
            }); // CHANGE
            const operationId = 'owner-approval-' + digest(canonical([operation.id, garden, termsDigest, session.identityId])); // CHANGE
            const command = { kind: 'approve', agreementId: trade.id, termsDigest, originAnchor: reference.route.originAnchor,
                ...(party === trade.parties[1] && trade.fulfillment?.method === 'pickup' && !['accepted','paused'].includes(trade.status) ? { pickupRevision:trade.fulfillment.revision } : {}), sources, commitments, ...(!pinned ? { communityProof: directoryState.proof, ...(directoryState.authorization ? { authorization: directoryState.authorization } : {}) } : {}) }; // CHANGE
            await inventories.exchangeCommand({ garden, operationId, command }); unchanged(session); approvals.push({ garden, operationId }); // CHANGE
        } // CHANGE
        return privateRequest(trade.id, 'trade.accept', { party, approvals }, session, operation.id); // CHANGE
    } // CHANGE
    async function requestTrade(input, communityId, session) { // CHANGE
        const operation = { ...input, communityId: safeId(communityId) }; // CHANGE
        const id = seedRequestId(session.identityId, operation.id); // CHANGE
        const garden = operation.data?.garden; // CHANGE
        const deliveryId = seedRequestDeliveryId(id); // CHANGE
        const existing = await inventories.agreementSubmission?.({ garden, agreementId: id, deliveryId, operation }); // CHANGE
        unchanged(session); // CHANGE
        if (existing?.state === 'rejected') fail(existing.code || 'EXCHANGE_COMMAND_REJECTED', existing.reason || 'The original request was rejected.'); // CHANGE
        if (existing?.state === 'pending') return { state: 'awaiting-validation', agreementId: id, operationId: operation.id }; // CHANGE
        if (existing?.state === 'accepted') return { state: existing.delivered ? 'delivered' : 'awaiting-validation', agreementId: id, operationId: operation.id }; // CHANGE
        const directoryState = await directory(communityId, session, { listingIds: [...(operation.data?.offers || []).map(row => row.id), ...(operation.data?.wantId ? [operation.data.wantId] : [])], diagramIds: [operation.data?.garden?.diagramId].filter(Boolean), includeSources: true }); // CHANGE
        const { agreement, state } = prepareSeedRequest(directoryState.current, communityId, session.identityId, operation, Date.now()); // CHANGE
        const reviewed = operation.data.fulfillment;
        if (reviewed?.messageId) {
            const reply = await requestQuote(memberHub, directoryState, session, operation.data.offers, reviewed.country, false);
            if (!reply.quote || canonical(reply.quote) !== canonical(reviewed)) fail('EXCHANGE_TERMS_CHANGED', 'Review the latest private shipping quote before sending.');
            unchanged(session);
        }
        await inventories.access(agreement.originGarden, context => { // CHANGE
            const available = sourceAvailability(context); // CHANGE
            if (!available.authorized || !available.online) fail(available.authorized ? 'EXCHANGE_OFFLINE' : 'EXCHANGE_ACCESS_DENIED', available.reason); // CHANGE
        }); // CHANGE
        const trade = state.trades[id], termsDigest = tradeTermsDigest(trade); // CHANGE
        const commitments = trade.lines.flatMap((line, index) => globalThis.TrellisExchangeCore.sameGarden(line.from, agreement.originGarden) ? [{ lineId: 'line-' + index, reservationId: seedReservationId(id, termsDigest, index), line }] : []); // CHANGE
        await inventories.exchangeCommand({ garden: agreement.originGarden, operationId: seedRequestApprovalId(id), command: { kind: 'approve', agreementId: id, termsDigest, originAnchor: agreement.originAnchor, sources: agreement.gardens, commitments, communityProof: directoryState.proof, ...(directoryState.authorization ? { authorization: directoryState.authorization } : {}) }, seedRequest: operation }); // CHANGE
        unchanged(session); // CHANGE
        return { state: 'awaiting-validation', agreementId: id, operationId: operation.id }; // CHANGE
    } // CHANGE

    async function commitExchange({ communityId, session, operation }) { // NEW
        await authenticate(session); // NEW
        if (operation.kind === 'trade.propose' && requestsSupported()) return requestTrade(operation, communityId, session); // CHANGE
        if (operation.kind === 'trade.request.withdraw' && requestsSupported() && typeof inventories.withdrawAgreementSubmission === 'function') { // CHANGE
            if (operation.target || Object.keys(operation.data).some(key => !['garden', 'requestOperationId'].includes(key))) fail('EXCHANGE_COMMAND_REJECTED', 'Choose your locally accepted seed request to withdraw.'); // CHANGE
            const agreementId = seedRequestId(session.identityId, operation.data.requestOperationId); // CHANGE
            const outcome = await inventories.withdrawAgreementSubmission({ garden: operation.data.garden, agreementId, deliveryId: seedRequestDeliveryId(agreementId), operationId: seedRequestWithdrawalId(agreementId) }); // CHANGE
            unchanged(session); // CHANGE
            return { state: outcome.state, agreementId, operationId: operation.id }; // CHANGE
        } // CHANGE
        if (operation.kind === 'trade.accept' && operation.target && privateSupported() && typeof inventories.exchangeCommand === 'function') return approveTrade(operation, communityId, session); // CHANGE
        if (operation.kind === 'trade.receive' && operation.target && privateSupported()) return receiveTradeLine(operation, session); // CHANGE
        if (operation.kind === 'trade.handover' && operation.target && privateSupported()) { // CHANGE
            if (!Number.isSafeInteger(operation.data.line) || !/^[a-f0-9]{64}$/.test(operation.data.termsDigest) || Object.keys(operation.data).some(key => !['line', 'termsDigest'].includes(key))) fail('EXCHANGE_INVALID_HANDOVER', 'Review the exact whole line and current terms before handover.'); // CHANGE
            return privateRequest(operation.target, 'trade.handover.intent', operation.data, session, operation.id); // CHANGE
        } // CHANGE
        if (operation.target && privateSupported() && ['trade.cancel', 'trade.close.propose', 'trade.close.accept', 'trade.amend', 'trade.amend.accept', 'trade.amend.decline', 'trade.amend.withdraw'].includes(operation.kind)) return privateRequest(operation.target, operation.kind, operation.data, session, operation.id); // CHANGE
        if (operation.kind === 'message' && operation.target && privateSupported()) { // NEW
            if (Object.keys(operation.data).some(key => key !== 'text') || typeof operation.data.text !== 'string' || !operation.data.text.trim() || operation.data.text.length > 10000) fail('EXCHANGE_INVALID_MESSAGE', 'Enter a private message of at most 10,000 characters.'); // NEW
            return privateRequest(operation.target, operation.kind, operation.data, session, operation.id); // NEW
        } // NEW
        if (!PUBLIC_COMMANDS.has(operation.kind)) fail('EXCHANGE_UNSUPPORTED', 'This Exchange workflow is awaiting production integration.'); // NEW
        const online = await availability({ communityId, session, operation }); // NEW
        if (!online.online) fail('EXCHANGE_OFFLINE', online.reason); // NEW
        const source = await directory(communityId, session, { listingIds: [operation.target || operation.data?.id].filter(Boolean) }), prior = await communities.exchangeOperation({ communityId, operationId: operation.id }); unchanged(session); // NEW
        if (['rejected', 'conflict'].includes(prior.state)) fail(prior.code || 'EXCHANGE_REJECTED', prior.reason || 'The submitted publication was not accepted.'); // NEW
        let advertisement; // NEW
        if (prior.state === 'accepted' && operation.kind.endsWith('.withdraw')) { // NEW
            if (Object.keys(operation.data || {}).length || prior.advertisement.id !== operation.target || prior.advertisement.type !== operation.kind.split('.')[0] || !prior.advertisement.withdraw) fail('EXCHANGE_OPERATION_COLLISION', 'Exchange operation ID was reused with different contents.'); // NEW
            return { state: 'accepted', operationId: operation.id, sequence: prior.sequence }; // NEW
        } // NEW
        advertisement = publication(operation, communityId, session, source); // NEW
        if (prior.state !== 'unknown') { // NEW
            if (canonical(advertisement) !== canonical(prior.advertisement)) fail('EXCHANGE_OPERATION_COLLISION', 'Exchange operation ID was reused with different contents.'); // NEW
            if (prior.state === 'accepted') return { state: 'accepted', operationId: operation.id, sequence: prior.sequence }; // NEW
        } // NEW
        await authorizeSource(advertisement, session); // NEW
        const fresh = await availability({ communityId, session, operation }); // NEW
        if (!fresh.online) fail('EXCHANGE_OFFLINE', fresh.reason); // NEW
        try { await communities.publishExchange({ communityId, operationId: operation.id, advertisement }); } // NEW
        catch (error) { if (error.code !== 'COMMUNITY_PENDING') throw error; unchanged(session); return { state: 'awaiting-validation', operationId: operation.id }; } // NEW
        const outcome = await communities.exchangeOperation({ communityId, operationId: operation.id }); unchanged(session); // NEW
        return { state: outcome.state === 'accepted' ? 'accepted' : 'awaiting-validation', operationId: operation.id, ...(outcome.sequence ? { sequence: outcome.sequence } : {}) }; // NEW
    } // NEW
    async function receiveTradeLine(operation, session) { // CHANGE
        const { line: index, termsDigest, cropRef, varietyRef } = operation.data; // CHANGE
        if (!Number.isSafeInteger(index) || !/^[a-f0-9]{64}$/.test(termsDigest) || typeof cropRef !== 'string' || Object.keys(operation.data).some(key => !['line', 'termsDigest', 'cropRef', 'varietyRef'].includes(key))) fail('EXCHANGE_INVALID_RECEIPT', 'Choose the exact handed-over line and receiving crop.'); // CHANGE
        const previous = await privateRequest(operation.target, 'lookupOperation', { operationId: operation.id }, session); // CHANGE
        if (!previous.lookup) fail('EXCHANGE_UNCERTAIN', 'Wait for the agreement to resolve the earlier receipt before crediting stock.'); // CHANGE
        if (previous.lookup.state !== 'unknown') { // CHANGE
            const result = previous.lookup.result; // CHANGE
            if (result?.line !== index || result?.termsDigest !== termsDigest || result?.cropRef !== cropRef || (result?.varietyRef || '') !== (varietyRef || '')) fail('EXCHANGE_OPERATION_COLLISION', 'The receipt ID already has different terms or a rejected outcome.'); // CHANGE
            return result; // CHANGE
        } // CHANGE
        const trade = previous.agreement || (await privateRequest(operation.target, 'readAgreement', {}, session)).agreement; // CHANGE: reuse the authenticated view attached to an unknown outcome.
        const line = trade?.lines[index]; // CHANGE
        if (!line || !trade.handovers?.includes(index) || tradeTermsDigest(trade) !== termsDigest || !trade.partyGardens?.[session.identityId]?.some(garden => globalThis.TrellisExchangeCore.sameGarden(garden, line.to))) fail('EXCHANGE_INVALID_RECEIPT', 'The line is unavailable for receipt by your garden.'); // CHANGE
        const { transfer: transferred } = await privateRequest(operation.target, 'readTransfer', { line: index }, session); // CHANGE
        if (!transferred) fail('EXCHANGE_UNCERTAIN', 'The exact source handover evidence is still arriving.'); // CHANGE
        const receiptId = 'receive-line-' + digest(canonical([trade.id, index, operation.id, session.identityId])); // CHANGE
        const command = { kind: 'receive', agreementId: trade.id, termsDigest, reservationId: transferred.reservationId, source: { ...transferred.certificate, line }, lines: [{ sourceIndex: 0, seeds: line.seeds, cropRef, varietyRef: varietyRef || '' }] }; // CHANGE
        await inventories.exchangeCommand({ garden: line.to, operationId: receiptId, command }); unchanged(session); // CHANGE
        return privateRequest(trade.id, 'trade.receive', { line: index, termsDigest, receiptId }, session, operation.id); // CHANGE
    } // CHANGE
    async function lookupOperation({ communityId, agreementId, operationId, garden, session }) { // CHANGE
        await authenticate(session); // CHANGE
        if (garden && requestsSupported()) { // CHANGE
            const id = seedRequestId(session.identityId, operationId); // CHANGE
            const result = await inventories.agreementSubmission({ garden, agreementId: id, deliveryId: seedRequestDeliveryId(id) }); // CHANGE
            unchanged(session); // CHANGE
            return { state: result.state === 'accepted' ? result.delivered ? 'delivered' : 'pending' : result.state, agreementId: id, operationId, ...(result.code ? { code: result.code } : {}), ...(result.reason ? { reason: result.reason } : {}), ...(result.withdrawable ? { withdrawable: true } : {}) }; // CHANGE
        } // CHANGE
        if (agreementId && privateSupported()) { const result = await privateRequest(agreementId, 'lookupOperation', { operationId }, session); return result.lookup ? { ...result.lookup, operationId } : { state: 'pending', operationId }; } // NEW
        const result = await communities.exchangeOperation({ communityId, operationId }); unchanged(session); return result; // CHANGE
    } // NEW
    async function readThread({ agreementId, session, after, limit }) { // NEW
        await authenticate(session); const result = await privateRequest(agreementId, 'readThread', { ...(after ? { after } : {}), ...(limit ? { limit: Math.min(limit, 30) } : {}) }, session); // NEW
        if (!result.page) fail('EXCHANGE_UNCERTAIN', 'The private thread read is incomplete. Reconnect and read it again.'); return result.page; // NEW
    } // NEW
    async function readActivity({ agreementId, session, after, limit }) { // NEW
        await authenticate(session); const result = await privateRequest(agreementId, 'readActivity', { ...(after ? { after } : {}), ...(limit ? { limit: Math.min(limit, 30) } : {}) }, session); // NEW
        if (!result.page) fail('EXCHANGE_UNCERTAIN', 'Waiting for the private activity history.'); return result.page; // NEW
    } // NEW
    async function markRead({ agreementId, session, through }) { // NEW
        await authenticate(session); const result = await privateRequest(agreementId, 'markRead', { history: 'thread', through }, session); // NEW
        if (!result.readProgress) fail('EXCHANGE_UNCERTAIN', 'Read progress is awaiting its durable outcome.'); return result.readProgress; // NEW
    } // NEW
    async function refreshExchange({ session }) { await authenticate(session); await communities.refresh(session.identityId); unchanged(session); } // NEW
    /** Background transport intake. Foreground paging reads the verified index. */ // NEW
    function refreshActivity(session) { // NEW
        if (!activitySupported()) return Promise.resolve({ rows: [], complete: false }); // NEW
        if (refreshTask) return refreshTask; // NEW
        refreshTask = (async () => { // NEW
            await authenticate(session); let complete = true; // NEW
            const prior = activity.previous(session), references = await privateReferences(session, undefined, () => { complete = false; }, true), next = new Map(); // CHANGE
            for (let offset = 0; offset < references.length; offset += 8) { // NEW
                await Promise.all(references.slice(offset, offset + 8).map(async reference => { // NEW
                    const previous = prior.get(reference.id); // NEW
                    if (reference.availabilityReason === 'sharing-paused') { if (previous) next.set(reference.id, previous); return; } // CHANGE: only previously verified activity is retained; a paused source adds no new rows or failure.
                    try { // NEW
                        const result = await inventories.activityRow({ garden: reference.garden, route: reference.route, previous }); unchanged(session); // NEW
                        if (result) { next.set(reference.id, { ...result, row: { ...result.row, garden: reference.name, diagramId: reference.garden.diagramId } }); return; } // NEW
                    } catch (_) { unchanged(session); } // NEW
                    complete = false; // NEW
                    if (previous) next.set(reference.id, { ...previous, expires: 0 }); // NEW
                })); // NEW
            } // NEW
            if (csa) { // NEW
                void csa.refreshActivity().catch(() => {}); // NEW
                for (const entry of csa.activityEntries(session)) next.set(entry.row.id, entry); // NEW
                complete &&= csa.activityComplete(session); // NEW
            } // NEW
            unchanged(session); if (activity.replace(session, next, complete)) for (const listener of listeners) listener(); // NEW
            return { rows: activity.snapshot(session), complete }; // NEW
        })().finally(() => { refreshTask = null; }); // NEW
        return refreshTask; // NEW
    } // NEW
    async function readInbox({ session, after, limit, filter, focus }) { // NEW
        await authenticate(session); if (!activitySupported()) return unavailable({ session }); // NEW
        return activity.page(session, { after, limit, filter, focus }); // NEW
    } // NEW
    async function ackActivity({ agreementId, session, operationId, through }) { // NEW
        await authenticate(session); const result = await privateRequest(agreementId, 'ackActivity', through === undefined ? {} : { through }, session, operationId); // NEW
        return { state: result.state, operationId: result.operationId }; // NEW
    } // NEW
    async function notificationPreferences({ session, desktop }) { // NEW
        await authenticate(session); if (!activitySupported()) return unavailable({ session }); // NEW
        return preferences(session.identityId, desktop); // NEW
    } // NEW
    function onExchangeStatus(listener) { // NEW
        listeners.add(listener); const unsubscribe = communities.onStatus(listener); // NEW
        return () => { listeners.delete(listener); unsubscribe?.(); }; // NEW
    } // NEW
    const unavailable = async ({ session }) => { await authenticate(session); fail('EXCHANGE_UNSUPPORTED', 'Private agreement and Activity services are awaiting production integration.'); }; // NEW
    return { qualified, releaseQualified: () => false, availability, readSeedTrades, readExchange, commitExchange, refreshExchange, lookupOperation, readInbox, readThread, readActivity, markRead, ackActivity, notificationPreferences, refreshActivity, onExchangeStatus }; // CHANGE
} // NEW
