import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Community advertisements contain deliberately public fields and coordinator-attested garden authority. */ // NEW
import { verifyExchangeCoordinatorEndpoint, requireExchangePositionProgress } from './trellis-exchange-evidence.js'; // NEW
import { canonical, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW

import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';
const PUBLIC_FIELDS = Object.freeze({ // NEW
    catalogue: ['id', 'communityId', 'garden', 'owner', 'name', 'catalogue'], // NEW
    offer: ['id', 'communityId', 'garden', 'cropRef', 'varietyRef', 'seeds', 'area', 'owner', 'name', 'description', 'terms', 'wantId'], // CHANGE
    want: ['id', 'communityId', 'garden', 'cropRef', 'varietyRef', 'seeds', 'area', 'owner', 'name', 'description'], // NEW
    program: ['id', 'communityId', 'garden', 'name', 'year', 'start', 'end', 'weekday', 'currency', 'timeZone', 'sizes', 'capacity', 'area', 'operator', 'offerRevision', 'visible', 'pickupDates', 'recurrence', 'csaRoute', 'cropAvailability', 'fulfillment'] // NEW
}); // NEW
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0; // NEW
const currency = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value); // NEW
const text = (value, maximum, required = false) => value === undefined ? !required : typeof value === 'string' && value.length <= maximum && (!required || value.trim().length > 0); // NEW

/** Validate public values independently of the caller that prepared the publication preview. */ // NEW
export function validatePublicListing(type, listing, proof) { // CHANGE: producers validate before signing or writing any public transport bytes.
    if (type === 'catalogue') { // NEW
        if (!listing.garden || Object.keys(listing.garden).some(key => !['diagramId', 'pageId', 'gardenId'].includes(key)) || !text(listing.garden.diagramId, 160, true) || !text(listing.garden.gardenId, 1024, true) || !text(listing.name, 120, true)) throw new Error('Invalid public catalogue source.'); // NEW
        const value = globalThis.TrellisProcurementCore.catalogue(listing.catalogue); // NEW
        if (canonical(value) !== canonical(listing.catalogue) || value.id !== listing.id || value.owner !== listing.owner || value.projectId !== listing.garden?.diagramId) throw new Error('Invalid published supplier catalogue.'); // NEW
        return; // NEW
    } // NEW
    if (!text(listing.area, 200) || !text(listing.name, 120) || !text(listing.description, 1000) || !listing.garden || Object.keys(listing.garden).some(field => !['diagramId', 'pageId', 'gardenId'].includes(field)) || !text(listing.garden.diagramId, 160, true) || !text(listing.garden.gardenId, 1024, true) || !text(listing.garden.pageId, 1024)) throw new Error('Invalid public Exchange description or garden.'); // NEW
    if (type !== 'program') { // NEW
        if (!text(listing.cropRef, 160, true) || !text(listing.varietyRef, 160) || !Number.isSafeInteger(listing.seeds) || listing.seeds <= 0) throw new Error('Publish a positive whole seed count and portable crop identity.'); // NEW
        if (type === 'offer') { // NEW
            if (listing.wantId !== undefined) safeId(listing.wantId); // CHANGE
            const terms = listing.terms, price = terms?.price; // NEW
            if (!terms || Object.keys(terms).some(field => !['kind', 'price'].includes(field)) || !['gift', 'sale', 'barter'].includes(terms.kind)) throw new Error('Only advertised trading terms may be public.'); // NEW
            if (terms.kind === 'sale' && (!price || !currency(price.currency) || typeof price.amount !== 'number' || !Number.isFinite(price.amount) || price.amount < 0 || Object.keys(price).some(field => !['currency', 'amount'].includes(field)))) throw new Error('Confirm an explicit advertised price and currency.'); // NEW
            if (terms.kind !== 'sale' && price !== undefined) throw new Error('Only sale listings advertise a price.'); // NEW
        } // NEW
        return; // NEW
    } // NEW
    const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value; // NEW
    if (!Number.isSafeInteger(listing.year) || listing.year < 1900 || listing.year > 9999 || !validDate(listing.start) || !validDate(listing.end) || listing.start > listing.end || Number(listing.start.slice(0, 4)) !== listing.year || !Number.isInteger(listing.weekday) || listing.weekday < 0 || listing.weekday > 6 || !positive(listing.capacity) || !currency(listing.currency)) throw new Error('Invalid advertised CSA calendar, capacity or currency.'); // NEW
    if (listing.cropAvailability !== undefined) { // NEW
        const summary = globalThis.TrellisProcurementCore.availability(listing.cropAvailability); // NEW
        if (canonical(summary) !== canonical(listing.cropAvailability) || summary.some(row => row.periods.some(period => period.from < listing.start || period.to > listing.end))) throw new Error('Invalid public crop availability summary.'); // NEW
    } // NEW
    if (typeof listing.timeZone !== 'string' || !listing.timeZone) throw new Error('Confirm the pickup timezone before publication.'); // NEW
    new Intl.DateTimeFormat('en', { timeZone: listing.timeZone }); // NEW
    if (!proof.payload.members.some(member => member.identityId === listing.operator)) throw new Error('The advertised CSA operator needs current garden access.'); // NEW
    if (listing.offerRevision !== undefined) { // NEW
        if (!Number.isSafeInteger(listing.offerRevision) || listing.offerRevision < 1 || typeof listing.visible !== 'boolean' || !Array.isArray(listing.pickupDates) || new Set(listing.pickupDates.map(row => row.id)).size !== listing.pickupDates.length || listing.pickupDates.some(row => Object.keys(row).some(key => !['id', 'date', 'opensAt', 'closesAt'].includes(key)) || !validDate(row.date) || !Number.isFinite(row.opensAt) || !Number.isFinite(row.closesAt) || row.opensAt >= row.closesAt)) throw new Error('Invalid public CSA pickup schedule.'); // NEW
        if (listing.fulfillment !== undefined && globalThis.TrellisFulfillmentCore.policy(listing.fulfillment).ship) throw Error('Farm shares must use local distribution.');
        for (const pickup of listing.pickupDates) safeId(pickup.id); // NEW
        if (!listing.recurrence || Object.keys(listing.recurrence).some(key => !['frequency', 'weekday', 'ordinal'].includes(key)) || !['weekly', 'biweekly', 'monthly'].includes(listing.recurrence.frequency) || listing.recurrence.weekday !== listing.weekday) throw new Error('Invalid public CSA recurrence.'); // NEW
        const route = listing.csaRoute; // NEW
        if (!route || Object.keys(route).some(key => !['anchor', 'endpoint', 'position'].includes(key)) || Object.keys(route.anchor || {}).some(key => !['shareId', 'diagramId', 'genesisCoordinatorPublicKey'].includes(key)) || Object.keys(route.position || {}).some(key => !['epoch', 'sequence', 'hash', 'deviceId'].includes(key))) throw new Error('Invalid public CSA contact route.'); // NEW
        if (proof) { verifyExchangeCoordinatorEndpoint(route.endpoint, proof.payload); requireExchangePositionProgress(route.position, proof, route.anchor); } // NEW
    } // NEW
    if (!Array.isArray(listing.sizes) || !listing.sizes.length || new Set(listing.sizes.map(size => size.id)).size !== listing.sizes.length || listing.sizes.some(size => !text(size.id, 160, true) || !text(size.name, 120) || !positive(size.multiplier) || typeof size.price !== 'number' || !Number.isFinite(size.price) || size.price < 0 || Object.keys(size).some(field => !['id', 'name', 'multiplier', 'price'].includes(field)))) throw new Error('Only valid advertised share sizes and prices may be public.'); // NEW
} // NEW

export function exchangeScope(proof, identityId, garden, capability, deviceId) { // NEW
    if (proof?.payload?.deleted || proof?.payload?.descriptor?.diagramId !== garden?.diagramId) return false; // NEW
    const member = proof.payload.members.find(member => member.identityId === identityId); // NEW
    return !!member && (!deviceId || member.devices.some(device => device.deviceId === deviceId)) && (proof.payload.exchangeScopes || []).some(scope => scope.identityId === identityId && scope.gardenId === garden.gardenId && (scope.pageId || '') === (garden.pageId || '') && scope.capabilities.includes(capability)); // NEW
} // NEW

/** Unknown properties, exact pickup details and private agreements are rejected at authoritative acceptance. */ // NEW
export function applyExchangeAdvertisement(listings, data, record, gardens, evidence) { // NEW
    const p = record.payload, garden = data.garden; safeId(data.id); // NEW
    const source = gardens.find(source => source.anchor.diagramId === garden?.diagramId), proof = source && evidence.get(source.anchor.shareId); // NEW
    const systemCsa = data.type === 'program' && p.actorIdentityId === null && p.authorDeviceId === projectAuthorityRecord(proof?.payload?.coordination)?.payload?.deviceId && verifyRecord(record, proof?.payload?.descriptor?.coordinatorPublicKey); // NEW
    const member = proof?.payload?.members.find(member => member.identityId === p.actorIdentityId), device = member?.devices.find(device => device.deviceId === p.authorDeviceId); // NEW
    const capability = data.type === 'program' ? 'publish_csa' : 'manage_seed_exchange'; // NEW
    if (!systemCsa && (!device || proof.payload.binding?.communityId !== p.communityId || proof.payload.binding.generation !== source.bindingGeneration || !verifyRecord(record, device.publicKey) || !exchangeScope(proof, p.actorIdentityId, garden, capability, p.authorDeviceId))) throw new Error('Current source-garden Exchange authority is required.'); // CHANGE
    if (Object.keys(data).some(field => !['id', 'type', 'garden', 'listing', 'withdraw'].includes(field))) throw new Error('Unsupported public Exchange field.'); // NEW
    const next = structuredClone(listings || {}), previous = next[data.id]; // NEW
    if (previous?.type === 'catalogue' && previous.owner !== p.actorIdentityId) throw new Error('Only the original catalogue publisher may change or withdraw it.'); // NEW
    if (previous && (previous.type !== data.type || canonical(previous.garden) !== canonical(garden))) throw new Error('A published Exchange identity cannot change its source garden.'); // NEW
    if (previous?.offerRevision && !systemCsa) throw new Error('An accepted CSA offer requires its project coordinator publication path.'); // NEW
    if (systemCsa) { // NEW
        const listing = data.listing, route = listing?.csaRoute; // NEW
        if (!proof || proof.payload.binding?.communityId !== p.communityId || proof.payload.binding.generation !== source.bindingGeneration || !Number.isSafeInteger(listing?.offerRevision) || listing.offerRevision < 1 || !route || route.anchor?.shareId !== source.anchor.shareId || canonical(route.anchor) !== canonical(source.anchor) || route.endpoint?.payload?.deviceId !== p.authorDeviceId || !verifyRecord(route.endpoint, proof.payload.descriptor.coordinatorPublicKey) || !exchangeScope(proof, listing.operator, garden, 'publish_csa')) throw new Error('Invalid coordinator-attested CSA publication.'); // NEW
        validatePublicListing('program', listing, proof); // NEW
        if (previous?.offerRevision >= listing.offerRevision) { const { csaRoute: priorRoute, type, ...priorTerms } = previous; const { csaRoute: incomingRoute, ...incomingTerms } = listing; if (previous.offerRevision === listing.offerRevision && canonical(priorTerms) === canonical(incomingTerms)) { next[data.id] = { ...listing, type: 'program' }; return next; } throw new Error('CSA publication revision is stale.'); } // NEW
    } // NEW
    if (data.withdraw === true) { delete next[data.id]; return next; } // NEW
    const fields = Object.hasOwn(PUBLIC_FIELDS, data.type) ? PUBLIC_FIELDS[data.type] : null; // CHANGE
    if (!fields || !data.listing || data.listing.id !== data.id || data.listing.communityId !== p.communityId || canonical(data.listing.garden) !== canonical(garden) || Object.keys(data.listing).some(field => !fields.includes(field))) throw new Error('Invalid public Exchange advertisement.'); // NEW
    validatePublicListing(data.type, data.listing, proof); // CHANGE
    if (data.type === 'catalogue' && data.listing.owner !== p.actorIdentityId) throw new Error('Only the original catalogue publisher may publish its revisions.'); // NEW
    if (previous?.type === 'catalogue' && (data.listing.catalogue.revision < previous.catalogue.revision || data.listing.catalogue.revision === previous.catalogue.revision && canonical(data.listing.catalogue) !== canonical(previous.catalogue))) throw new Error('Catalogue publication revision is stale or conflicting.'); // NEW
    if (previous?.type === 'want' && ['cropRef', 'varietyRef', 'seeds'].some(field => (previous[field] ?? '') !== (data.listing[field] ?? ''))) throw new Error('Publish a new wanted listing to change its variety or quantity.'); // CHANGE
    if (data.listing.wantId !== undefined && (data.type !== 'offer' || next[data.listing.wantId]?.type !== 'want' || next[data.listing.wantId].owner === p.actorIdentityId)) throw new Error('Choose another owner’s active wanted listing for a nonbinding availability response.'); // CHANGE // CHANGE
    if (data.type !== 'program' && data.listing.owner !== (previous?.owner || p.actorIdentityId)) throw new Error('Public attribution must retain the original authorized publisher.'); // NEW
    next[data.id] = { ...structuredClone(data.listing), type: data.type }; return next; // NEW
} // NEW
