/** Construct exact receiving-owner requests from accepted directory listings. */ // CHANGE
import { canonical, digest, safeId } from './trellis-share-protocol.js'; // CHANGE
import { exchangeScope } from './trellis-exchange-discovery.js'; // CHANGE
import { exchangeAgreementScope } from './trellis-exchange-channel-policy.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // CHANGE

import { F, farmFor } from './trellis-fulfillment-service.js';
const Exchange = globalThis.TrellisExchangeCore; // CHANGE
const requireThat = (condition, message) => { if (!condition) throw Object.assign(new Error(message), { code: 'EXCHANGE_COMMAND_REJECTED' }); }; // CHANGE
const same = (left, right) => canonical(left) === canonical(right); // CHANGE
export const seedRequestId = (identityId, operationId) => 'seed-request-' + digest(canonical([safeId(identityId), safeId(operationId)])); // CHANGE
export const seedReservationId = (id, termsDigest, index) => 'owner-reservation-' + digest(canonical([id, termsDigest, index])); // CHANGE
export const seedRequestDeliveryId = agreementId => 'seed-intake-' + digest(safeId(agreementId)); // CHANGE
export const seedRequestWithdrawalId = agreementId => 'seed-request-withdrawal-' + digest(safeId(agreementId)); // CHANGE
export const seedRequestApprovalId = agreementId => 'seed-request-approval-' + digest(safeId(agreementId)); // CHANGE

function gardenScope(directory, garden, owner) { // CHANGE
    const registered = directory.gardenDiagram ? directory.gardenDiagram(garden?.diagramId) : directory.gardens.find(row => row.anchor.diagramId === garden?.diagramId); // CHANGE
    requireThat(registered && exchangeScope(directory.evidence instanceof Map ? directory.evidence.get(registered.anchor.shareId) : directory.evidence(registered.anchor.shareId), owner, garden, 'manage_seed_exchange'), 'Choose a garden with current owner authority in this community.'); // CHANGE
    return { anchor: registered.anchor, garden: { diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId } }; // CHANGE
} // CHANGE

/** Derive all supplier, price, and crop identities on the trusted side of the submission. */ // CHANGE
export function prepareSeedRequest(directory, communityId, identityId, operation, at) { // CHANGE
    const data = operation?.data, id = seedRequestId(identityId, operation?.id); // CHANGE
    requireThat((directory.metadata || directory).community?.id === communityId && !(directory.metadata || directory).archived && (directory.member ? directory.member(identityId) : directory.members.has(identityId)), 'Current community membership is required for a seed request.'); // CHANGE
    requireThat(operation.kind === 'trade.propose' && (operation.communityId === undefined || operation.communityId === communityId) && !operation.target && data && Object.keys(data).every(key => ['garden', 'offers', 'barter', 'wantId', 'fulfillment'].includes(key)), 'Choose available seeds and a receiving garden.'); // CHANGE
    requireThat(Array.isArray(data.offers) && data.offers.length > 0 && data.offers.length <= 32 && new Set(data.offers.map(row => row?.id)).size === data.offers.length, 'Choose distinct availability listings for the request.'); // CHANGE
    const receiver = gardenScope(directory, data.garden, identityId); // CHANGE
    const offers = data.offers.map(row => { // CHANGE
        requireThat(row && Object.keys(row).every(key => ['id', 'seeds', 'listingDigest'].includes(key)), 'Review the exact listing and whole seed count.'); // CHANGE
        const source = directory.listing ? directory.listing(safeId(row.id)) : directory.exchangeListings?.[safeId(row.id)];
        const listing = source && { ...source, fulfillment: farmFor(directory, source.garden.diagramId) }; // CHANGE
        requireThat(listing?.type === 'offer' && listing.owner !== identityId && row.listingDigest === seedListingDigest(listing), 'The availability listing changed or belongs to your own inventory.'); // CHANGE
        requireThat(Number.isSafeInteger(row.seeds) && row.seeds > 0 && row.seeds <= listing.seeds, 'Request a positive whole quantity within the advertised availability.'); // CHANGE
        return { listing, seeds: row.seeds }; // CHANGE
    }); // CHANGE
    const first = offers[0].listing, supplier = gardenScope(directory, first.garden, first.owner); // CHANGE
    requireThat(offers.every(({ listing }) => listing.owner === first.owner && listing.garden.diagramId === first.garden.diagramId && listing.terms.kind === first.terms.kind), 'A request combines one supplier inventory and one kind of trading terms.'); // CHANGE
    offers.forEach(({ listing }) => gardenScope(directory, listing.garden, listing.owner)); // CHANGE
    const lines = offers.map(({ listing, seeds }) => ({ from: supplier.garden, to: receiver.garden, cropRef: listing.cropRef, varietyRef: listing.varietyRef || '', seeds })); // CHANGE
    const seedKey = line => globalThis.TrellisSeedsCore.key(line); // CHANGE
    requireThat(new Set(lines.map(seedKey)).size === lines.length, 'Select one availability listing per variety from this inventory.'); // CHANGE
    const barter = data.barter || []; // CHANGE
    requireThat(Array.isArray(barter) && barter.length <= 32 && (first.terms.kind === 'barter') === (barter.length > 0), 'Include your outgoing seed lines only for a barter request.'); // CHANGE
    for (const row of barter) { // CHANGE
        requireThat(row && Object.keys(row).every(key => ['cropRef', 'varietyRef', 'seeds'].includes(key)) && Number.isSafeInteger(row.seeds) && row.seeds > 0, 'Offer positive whole seed counts for barter.'); // CHANGE
        lines.push({ from: receiver.garden, to: supplier.garden, cropRef: row.cropRef, varietyRef: row.varietyRef || '', seeds: row.seeds }); // CHANGE
    } // CHANGE
    const want = data.wantId ? directory.listing ? directory.listing(safeId(data.wantId)) : directory.exchangeListings?.[safeId(data.wantId)] : null; // CHANGE
    const matchesWant = listing => want && (listing.wantId === want.id || listing.cropRef === want.cropRef && (!want.varietyRef || listing.varietyRef === want.varietyRef)); // CHANGE
    const wantedLines = offers.flatMap(({ listing }, index) => matchesWant(listing) ? [index] : []); // CHANGE
    requireThat(offers.every(({ listing }) => !listing.wantId || listing.wantId === want?.id), 'A response to a wanted listing belongs to that requester and allocation.'); // CHANGE
    requireThat(!data.wantId || want?.type === 'want' && want.owner === identityId && Exchange.sameGarden(want.garden, receiver.garden) && wantedLines.length > 0, 'Choose your active wanted listing and a matching variety.'); // CHANGE
    let price; // CHANGE
    if (first.terms.kind === 'sale') { // CHANGE
        const currency = first.terms.price.currency; // CHANGE
        requireThat(offers.every(({ listing, seeds }) => listing.terms.price.currency === currency && seeds === listing.seeds), 'Request the full quoted quantity for each sale line in its advertised currency.'); // CHANGE
        price = { currency, amount: offers.reduce((total, { listing }) => total + listing.terms.price.amount, 0) }; // CHANGE
    } // CHANGE
    let fulfillment;
    if (first.fulfillment) {
        const review = data.fulfillment;
        requireThat(review, 'Review shipping, delivery or pickup first.');
        try {
            fulfillment = F.price(first.fulfillment, review.method, price?.amount || 0, price?.currency || first.fulfillment.currency, review.country);
            if (fulfillment.fee === null) fulfillment = F.quoted(fulfillment, review.fee, review.messageId);
        } catch (error) { requireThat(false, error.message); }
    }
    requireThat(canonical(fulfillment || null) === canonical(data.fulfillment || null), 'The fulfillment terms changed. Review a new request.');
    const agreement = { id, originAnchor: receiver.anchor, originGarden: receiver.garden, gardens: [receiver, supplier] }; // CHANGE
    exchangeAgreementScope(agreement); // CHANGE
    const partyGardens = { [identityId]: [receiver.garden], [first.owner]: [supplier.garden] }; // CHANGE
    const state = Exchange.empty(); // CHANGE
    if (want) state.wants[want.id] = { ...want, garden: receiver.garden }; // CHANGE
    const listingQuotes = offers.map(({ listing, seeds }) => ({ // CHANGE: immutable reviewed quotes remain available after a listing or agreement changes.
        id: listing.id, digest: seedListingDigest(listing), ...(fulfillment ? { arrangements:F.summary({...first.fulfillment,ship:false,pickup:false,delivery:false,[fulfillment.method]:true}) } : {}), name: listing.name || '', area: listing.area || '', garden: listing.garden, advertisedSeeds: listing.seeds, requestedSeeds: seeds, terms: listing.terms // CHANGE
    })); // CHANGE
    const terms = { id, listingQuotes, ...(fulfillment ? { fulfillment } : {}), parties: [identityId, first.owner], partyGardens, lines, communityId, offerId: first.id, ...(want ? { wantId: want.id, wantedLines } : {}), ...(price ? { price } : {}) }; // CHANGE
    return { agreement, state: Exchange.apply(state, { id: operation.id, kind: 'trade.propose', at, data: terms }, { identityId, member: true, can: garden => same(garden, receiver.garden) }) }; // CHANGE
} // CHANGE

/** Review tokens cover the public quote and source identity, independent of display decoration. */ // CHANGE
export function seedListingDigest(listing) { // CHANGE
    const { type, id, owner, garden, cropRef, varietyRef = '', seeds, terms, wantId, area = '', name = '' } = listing; // CHANGE
    return digest(canonical({ type, id, owner, garden, cropRef, varietyRef, seeds, ...(listing.fulfillment ? { fulfillment: listing.fulfillment } : {}), ...(terms ? { terms } : {}), ...(wantId ? { wantId } : {}), area, name })); // CHANGE
} // CHANGE
