/** Accepted CSA decisions. All inputs come from authenticated coordinator adapters. */ // NEW
import { canonical, digest, safeId } from './trellis-share-protocol.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Allocation_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW
import { F } from './trellis-fulfillment-service.js';
const A = globalThis.TrellisAllocationCore;
export const csaFailure = message => { throw Object.assign(new Error(message), { code: 'CSA_REJECTED' }); };
const requireThat = (condition, message) => { if (!condition) csaFailure(message); };
const text = (value, maximum, name) => { requireThat(typeof value === 'string' && value.trim() && value.length <= maximum, 'Enter ' + name + '.'); return value.trim(); };
const amount = value => Math.round(value * 1e8) / 1e8;
export const csaPlanLock = plan => digest(canonical({ csa: { enabled: !!plan.csa.enabled, start: plan.csa.start, end: plan.csa.end, recurrence: plan.csa.recurrence || { frequency: 'weekly', weekday: plan.weekStartDow ?? 1 }, components: plan.csa.components.map(row => ({ cropId: row.cropId, qty: Number(row.qty), unit: row.unit, start: row.start || '', end: row.end || '', everyNWeeks: Math.max(1, Number(row.everyNWeeks) || 1) })) }, crops: plan.crops.map(crop => ({ id: crop.id, plantId: crop.plantId || '', cropRef: crop.cropRef || '', varietyRef: crop.varietyRef || crop.varietyId || '', packages: (crop.packages || []).map(pkg => ({ unit: pkg.unit || '', baseType: pkg.baseType || '', baseQty: pkg.baseQty ?? null })) })) })); // CHANGE
const currentTerms = (enrollment, date) => (enrollment.changes || []).filter(change => change.from <= date && change.quote.pickupIds.includes('pickup-' + date)).reduce((terms, change) => ({ ...terms, ...change }), enrollment);
const eligible = (season, enrollment, pickup) => enrollment.status === 'accepted' && enrollment.quote.pickupIds.includes(pickup.id) && pickup.plannedDate >= enrollment.from && !pickup.cancelled && (!season.endedAt || pickup.window.opensAt <= season.endedAt);
function sizeOf(season, id) { const size = season.sizes.find(row => row.id === id); requireThat(size, 'Choose a published share size.'); return size; }
export function csaQuote(season, enrollment, at = -Infinity) { // CHANGE
    const size = sizeOf(season, enrollment.sizeId);
    requireThat(Number.isSafeInteger(enrollment.count) && enrollment.count > 0, 'Choose a positive whole share count.');
    const dates = season.pickups.filter(pickup => pickup.plannedDate >= enrollment.from && pickup.window.opensAt > at && !pickup.cancelled && (!season.endedAt || pickup.window.opensAt <= season.endedAt)).map(pickup => pickup.id);
    requireThat(dates.length > 0, 'Choose a remaining pickup.');
    const fulfillment = season.fulfillment && F.price(season.fulfillment,enrollment.method,amount(size.price * enrollment.count),season.currency,'',dates.length);
    return { ...(fulfillment ? {fulfillment}:{}), sizeId: size.id, count: enrollment.count, from: enrollment.from, pickupIds: dates, perPickup: amount(size.price * enrollment.count), total: fulfillment?.total ?? amount(size.price * enrollment.count * dates.length), currency: season.currency };
}
function capacity(season) {
    for (const pickup of season.pickups) {
        const used = Object.values(season.enrollments).filter(row => eligible(season, row, pickup)).reduce((sum, row) => { const terms = currentTerms(row, pickup.plannedDate); return sum + sizeOf(season, terms.sizeId).multiplier * terms.count; }, 0);
        requireThat(used <= season.capacity + 1e-8, 'The dated CSA capacity is already committed.');
    }
}
/** Acceptance establishes the fixed offered recipe; forecasts change it only through explicit application. */ // NEW
function commitRecipe(season, enrollment, from) { // NEW
    for (const pickup of season.pickups) { // NEW
        if (!eligible(season, enrollment, pickup) || pickup.frozen || pickup.plannedDate < from) continue; // CHANGE // NEW
        const terms = currentTerms(enrollment, pickup.plannedDate); // NEW
        const allocations = season.allocations[pickup.id] ||= pickup.recipe.map(component => ({ ...component, rows: [] })); // NEW
        for (const item of allocations) { // NEW
            const demand = A.memberQuantity(item.qty, sizeOf(season, terms.sizeId).multiplier, terms.count, item.unit), row = item.rows.find(row => row.id === enrollment.id); // NEW
            if (row) { row.allocated = amount(row.allocated + Math.max(0, demand - row.demand)); row.demand = demand; } // NEW
            else item.rows.push({ id: enrollment.id, demand, allocated: demand, level: 1 }); // NEW
        } // NEW
    } // NEW
} // NEW
function notice(output, season, actor, operation, message, recipients) {
    output.messages.push(...[...new Set(recipients)].map(identityId => ({ identityId, enrollmentId: operation.data.enrollmentId || (operation.kind === 'csa.request' ? operation.data.id : Object.values(season.enrollments).find(row => row.member === identityId && row.status === 'accepted')?.id), id: operation.id, kind: operation.kind, actor, text: message, at: operation.at })));
}
const subscribers = season => [...new Set(Object.values(season.enrollments).filter(row => row.status === 'accepted').map(row => row.member))];
function resolvePickup(season, id) { const pickup = season.pickups.find(row => row.id === id); requireThat(pickup, 'Choose a scheduled pickup.'); return pickup; }
function ownerRequired(context) { requireThat(context.owner === true, 'Only the verified producer owner may perform this action.'); }
function futurePickup(season, id, now) { const pickup = resolvePickup(season, id); requireThat(pickup.window.opensAt > now && !pickup.frozen && !pickup.cancelled, 'Choose an unfrozen future pickup.'); return pickup; }
function enrollmentRequired(season, id, context) { const row = season.enrollments[id]; requireThat(row && (context.owner || row.member === context.identityId), 'This enrollment is unavailable.'); return row; }

/** Fixed offer creation uses materialized accepted-plan pickups, never renderer recipes. */ // NEW
export function createCsaSeason(data, source, context, now, farm) {
    ownerRequired(context); requireThat(context.member, 'Current community membership is required.');
    safeId(data.id); requireThat(source.pickups?.length, 'Save a CSA plan with a pickup calendar first.');
    requireThat(Number.isFinite(data.capacity) && data.capacity > 0, 'Choose a positive base-share capacity.');
    requireThat(/^[A-Z]{3}$/.test(data.currency || ''), 'Confirm the original three-letter currency.');
    new Intl.DateTimeFormat('en', { timeZone: data.timeZone });
    const location = farm && !farm.pickup ? '' : text(data.location, 1000, 'the private pickup address');
    requireThat(Array.isArray(data.sizes) && data.sizes.length > 0 && new Set(data.sizes.map(size => size.id)).size === data.sizes.length, 'Choose distinct published sizes.');
    const sizes = data.sizes.map(size => { safeId(size.id); requireThat(Number.isFinite(size.multiplier) && size.multiplier > 0 && Number.isFinite(size.price) && size.price >= 0, 'Choose positive size multipliers and nonnegative prices.'); return { id: size.id, name: text(size.name, 120, 'a size name'), multiplier: size.multiplier, price: size.price }; });
    const pickups = source.pickups.map(pickup => ({ ...structuredClone(pickup), date: pickup.plannedDate, location, start: data.startTime, end: data.endTime, window: A.pickupWindow(pickup.plannedDate, data.timeZone, data.startTime, data.endTime), cancelled: false }));
    requireThat(pickups.some(pickup => pickup.window.opensAt > now), 'Publish a season with a remaining pickup.');
    return { version: 1, ...(farm ? {fulfillment:F.policy({...farm,ship:false,groups:[]})}:{}), id: data.id, garden: context.garden, communityId: context.communityId, owner: context.identityId, resources: Object.fromEntries(source.plan.crops.map(crop => [crop.id, { key: canonical([crop.cropRef || crop.plantId, crop.varietyRef || crop.varietyId || '']), kgPerPlant: Number(crop.kgPerPlant) || 1 }])), year: source.year, name: text(data.name, 120, 'a season name'), area: typeof data.area === 'string' ? data.area.slice(0, 200) : '', timeZone: data.timeZone, currency: data.currency, capacity: data.capacity, sizes, pickups, recurrence: source.plan.csa.recurrence || { frequency: 'weekly', weekday: source.plan.weekStartDow ?? 1 }, lock: source.lock || csaPlanLock(source.plan), revision: 1, offerRevision: 1, visible: true, state: 'active', acceptedEver: false, enrollments: {}, allocations: {}, activity: {}, history: {}, publication: { revision: 1, visible: true }, createdAt: now };
}

// A separate, authenticated projection. Never spread resources, recipes or allocation rows
// into a member response. Split components retain their individual whole-plant rounding.
export function expectedBasket(season, labels = season.basketLabels) {
    if (!labels || season.state !== 'active') return null;
    return {
        seasonId: season.id, offerRevision: season.offerRevision,
        pickups: season.pickups.filter(pickup => !pickup.cancelled).map(pickup => ({
            id: pickup.id, date: pickup.date, plannedDate: pickup.plannedDate,
            items: pickup.recipe.map(({ cropKey, qty, unit }) => {
                const label = labels.find(row => row.key === cropKey);
                requireThat(label?.cropRef && Number.isFinite(qty) && qty > 0 && ['kg', 'plant'].includes(unit), 'Review the basket crop references and units.');
                return { cropRef: label.cropRef, name: label.name, qty, unit };
            })
        }))
    };
}

export function basketLabels(season, plan) {
    return [...new Set(season.pickups.flatMap(pickup => pickup.recipe.map(item => item.cropKey)))].map(key => {
        const crop = plan.crops.find(row => String(row.id) === key);
        requireThat(crop?.cropRef && crop.cropRef === JSON.parse(season.resources[key].key)[0], 'Save a plan with accepted crop references before sharing quantities.');
        return { key, cropRef: crop.cropRef, name: String(crop.plant || crop.plantName || crop.cropRef).slice(0, 120) };
    });
}

/** One pure transition is accepted with its history and any publication obligation. */ // NEW
export function applyCsaOperation(input, operation, context, trusted = {}) {
    const season = structuredClone(input), data = operation.data || {}, now = operation.at;
    const output = { season, messages: [], evidence: [], result: { state: 'accepted', seasonId: season.id } };
    requireThat(context.owner || context.enrolled || context.member, 'Current CSA access is required.');
    const active = () => requireThat(season.state === 'active', 'This season is closed.');
    switch (operation.kind) {
    case 'csa.basket.share': {
        ownerRequired(context); active();
        requireThat(typeof data.enabled === 'boolean' && season.offerRevision === data.offerRevision, 'The season changed. Review the basket again.');
        if (data.enabled) {
            requireThat(context.member && trusted.labels, 'Current community membership is required to share baskets.');
            const preview = expectedBasket(season, trusted.labels);
            requireThat(data.previewDigest === digest(canonical(preview)), 'The basket changed. Review the contents again.');
            season.basketLabels = trusted.labels;
        } else delete season.basketLabels;
        season.offerRevision++;
        season.publication = { revision: season.offerRevision, visible: season.visible };
        break;
    }
    case 'csa.availability': { // NEW: publication is explicitly reviewed and independent of private recipe or yield projections.
        ownerRequired(context); active(); requireThat(context.member, 'Current community membership is required to publish crop availability.'); // NEW
        let rows; try { rows = globalThis.TrellisProcurementCore.availability(data.rows || []); } catch (error) { csaFailure(error.message); } // CHANGE: malformed public data receives an exact rejected outcome.
        const known = new Set(season.pickups.flatMap(pickup => pickup.recipe.map(component => JSON.parse(season.resources[component.cropKey].key)[0]))); // CHANGE: a CSA summary advertises offered crops rather than unrelated crops in the producer's private plan.
        requireThat(rows.every(row => known.has(row.cropRef) && row.periods.every(period => period.from >= season.pickups[0].plannedDate && period.to <= season.pickups.at(-1).plannedDate)), 'Choose season crops and availability periods within its calendar.'); // NEW
        season.cropAvailability = rows; season.offerRevision++; season.publication = { revision: season.offerRevision, visible: season.visible }; break; // NEW
    } // NEW
    case 'csa.withdraw': case 'csa.republish':
        ownerRequired(context); active(); requireThat(operation.kind !== 'csa.republish' || context.member, 'Rejoin the community before republishing.');
        season.visible = operation.kind === 'csa.republish'; season.offerRevision++; season.publication = { revision: season.offerRevision, visible: season.visible }; break;
    case 'csa.correct': {
        ownerRequired(context); active(); requireThat(!season.visible && !season.acceptedEver, 'Unpublish before correcting a season with no accepted-enrollment history.');
        requireThat(trusted.correctedSource, 'A verified corrected saved plan is required.');
        const corrected = createCsaSeason({ ...data, ...(season.fulfillment ? {location:season.pickups[0].location,area:season.area}:{}), id: season.id }, trusted.correctedSource, context, now, season.fulfillment);
        delete season.basketLabels; // A new recipe needs fresh producer approval.
        for (const row of Object.values(season.enrollments)) if (row.status === 'requested') row.status = 'superseded';
        Object.assign(season, corrected, { visible: false, revision: input.revision, offerRevision: input.offerRevision + 1, enrollments: season.enrollments, activity: season.activity, history: season.history });
        season.publication = { revision: season.offerRevision, visible: false }; break;
    }
    case 'csa.capacity':
        ownerRequired(context); active(); requireThat(Number.isFinite(data.capacity) && data.capacity > 0, 'Choose a positive capacity.');
        season.capacity = data.capacity; capacity(season); season.offerRevision++; season.publication = { revision: season.offerRevision, visible: season.visible }; break;
    case 'csa.request': {
        active(); requireThat(context.member && season.visible && data.offerRevision === season.offerRevision, 'The public offer changed or is unavailable. Review it again.');
        safeId(data.id); requireThat(!season.enrollments[data.id] && !Object.values(season.enrollments).some(row => row.member === context.identityId && ['requested', 'accepted'].includes(row.status)), 'Resolve your existing request or enrollment.');
        const pickup = futurePickup(season, data.pickupId, now), row = { id: data.id, member: context.identityId, sizeId: data.sizeId, count: data.count, from: pickup.plannedDate, status: 'requested', offerRevision: season.offerRevision, changes: [] };
        if (season.fulfillment) {
            row.method=data.fulfillment?.method;
            requireThat(['pickup','delivery'].includes(row.method) && data.reviewedPickupIds, 'Review pickup or delivery for this season.');
        }
        row.quote = csaQuote(season, row, now);
        if (season.fulfillment) requireThat(canonical(row.quote.fulfillment) === canonical(data.fulfillment), 'Review the updated distribution fees.');
        if (data.reviewedPickupIds) {
            requireThat(canonical(row.quote.pickupIds) === canonical(data.reviewedPickupIds), 'Pickup availability changed. Review the season again.');
            // Validate the reviewed choice without reserving capacity for a pending request.
            capacity({ ...season, enrollments: { ...season.enrollments, [row.id]: { ...row, status: 'accepted' } } });
        }
        season.enrollments[row.id] = row; notice(output, season, context.identityId, operation, 'CSA share requested', [season.owner]); output.result.enrollmentId = row.id; break; // CHANGE
    }
    case 'csa.request.withdraw': {
        const row = enrollmentRequired(season, data.enrollmentId, context); requireThat(row.member === context.identityId && row.status === 'requested', 'Only your pending request may be withdrawn.');
        row.status = 'withdrawn'; break;
    }
    case 'csa.decide': {
        ownerRequired(context); active(); const row = enrollmentRequired(season, data.enrollmentId, context);
        requireThat(row.status === 'requested', 'This request has already been decided.');
        requireThat(typeof data.accept === 'boolean', 'Choose accept or decline.');
        if (data.accept) { requireThat(context.member && context.memberIdentities?.includes(row.member), 'Current community membership is required for both parties to accept a new enrollment.'); for (const id of row.quote.pickupIds) futurePickup(season, id, now); row.status = 'accepted'; capacity(season); commitRecipe(season, row, row.from); season.acceptedEver = true; row.originalQuote = structuredClone(row.quote); }
        else row.status = 'denied';
        notice(output, season, context.identityId, operation, data.accept ? 'CSA enrollment accepted' : 'CSA request declined', [row.member]); break;
    }
    case 'csa.increase': {
        ownerRequired(context); active(); requireThat(context.member, 'Current community membership is required for increases.');
        const row = enrollmentRequired(season, data.enrollmentId, context); requireThat(row.status === 'accepted', 'Choose an accepted enrollment.'); // CHANGE
        requireThat(context.memberIdentities?.includes(row.member), 'The subscriber must be a current community member for an increase.'); // NEW
        const pickup = futurePickup(season, data.pickupId, now), before = currentTerms(row, pickup.plannedDate), oldSize = sizeOf(season, before.sizeId), nextSize = sizeOf(season, data.sizeId);
        requireThat(Number.isSafeInteger(data.count) && data.count > 0 && nextSize.multiplier * data.count > oldSize.multiplier * before.count && data.count * nextSize.price >= before.count * oldSize.price, 'Only prospective increases using published sizes and prices are supported.');
        requireThat(!row.changes.length || row.changes.at(-1).from < pickup.plannedDate, 'Apply increases in future pickup order.');
        const change = { sizeId: data.sizeId, count: data.count, from: pickup.plannedDate, quote: csaQuote(season, { method:row.method, sizeId: data.sizeId, count: data.count, from: pickup.plannedDate }, now) };
        row.changes.push(change); capacity(season); commitRecipe(season, row, change.from); notice(output, season, context.identityId, operation, 'Future CSA commitment increased', [row.member]); break;
    }
    case 'csa.apply': {
        ownerRequired(context); active(); requireThat(trusted.forecast && data.previewDigest === trusted.previewDigest, 'The forecast preview is stale. Preview the current plan again.');
        const serviceHistory = {}; // NEW
        for (const pickup of [...season.pickups].sort((a, b) => a.window.opensAt - b.window.opensAt)) { // CHANGE
            if (pickup.cancelled) continue; // NEW
            if (pickup.frozen || pickup.window.closesAt < now) { // NEW
                for (const item of season.allocations[pickup.id] || []) { // NEW
                    const key = canonical([item.cropKey, item.unit]), history = serviceHistory[key] ||= {}; // NEW
                    for (const row of item.rows) { const previous = history[row.id] || { requested: 0, received: 0 }; history[row.id] = { requested: previous.requested + row.demand, received: previous.received + row.allocated }; } // NEW
                } // NEW
                continue; // NEW
            } // NEW
            const supply = trusted.forecast.supplyByDate[pickup.date] || {}, eligibleRows = Object.values(season.enrollments).filter(row => eligible(season, row, pickup));
            season.allocations[pickup.id] = pickup.recipe.map(component => {
                const requests = eligibleRows.map(row => { const terms = currentTerms(row, pickup.plannedDate); return { id: row.id, demand: A.memberQuantity(component.qty, sizeOf(season, terms.sizeId).multiplier, terms.count, component.unit), level: 1 }; });
                const allocation = component.unit === 'plant' ? A.fairWhole(supply[component.cropKey] || 0, requests, serviceHistory[canonical([component.cropKey, component.unit])] || {}) : A.allocate(supply[component.cropKey] || 0, requests);
                if (allocation.history) serviceHistory[canonical([component.cropKey, component.unit])] = allocation.history; // NEW
                return { ...component, rows: allocation.rows };
            });
        }
        season.forecastRevision = trusted.forecast.sourceRevision; break;
    }
    case 'csa.message': case 'csa.bulk': {
        const message = text(data.text, 10000, 'a private message');
        if (operation.kind === 'csa.bulk') { ownerRequired(context); notice(output, season, context.identityId, operation, message, subscribers(season)); }
        else { const row = enrollmentRequired(season, data.enrollmentId, context); requireThat(row.status !== 'superseded', 'This request was superseded.'); notice(output, season, context.identityId, operation, message, [row.member, season.owner]); }
        break;
    }
    case 'csa.pickup.change': {
        ownerRequired(context); active(); const pickup = futurePickup(season, data.pickupId, now), announcement = text(data.announcement, 10000, 'the announcement');
        requireThat(typeof data.cancelled === 'boolean', 'Choose whether this pickup is cancelled.');
        const day = data.date || pickup.date, start = data.startTime || pickup.start, end = data.endTime || pickup.end;
        const window = A.pickupWindow(day, season.timeZone, start, end); requireThat(window.opensAt > now, 'Choose a future pickup window.');
        const occupied = season.pickups.some(row => row.id !== pickup.id && !row.cancelled && row.window.opensAt < window.closesAt && row.window.closesAt > window.opensAt);
        requireThat(!occupied, 'Pickup windows cannot overlap.');
        Object.assign(pickup, { date: day, start, end, location: season.fulfillment || data.location === undefined ? pickup.location : text(data.location, 1000, 'a pickup address'), window, cancelled: data.cancelled });
        season.offerRevision++; season.publication = { revision: season.offerRevision, visible: season.visible }; // NEW
        notice(output, season, context.identityId, operation, announcement, subscribers(season)); break;
    }
    case 'csa.collect': case 'csa.missed': case 'csa.collection.correct': {
        const row = enrollmentRequired(season, data.enrollmentId, context), pickup = resolvePickup(season, data.pickupId);
        requireThat(eligible(season, row, pickup), 'This enrollment has no eligible pickup.');
        requireThat(now >= pickup.window.opensAt, 'The pickup window has not opened.');
        row.collections ||= {}; const previous = row.collections[pickup.id];
        if (operation.kind === 'csa.collection.correct') {
            ownerRequired(context); requireThat(previous && ['confirmed', 'missed'].includes(previous.status) && ['confirmed', 'missed'].includes(data.status), 'Correct an existing final collection decision.');
            const reason = text(data.reason, 2000, 'a correction reason');
            output.evidence.push({ enrollmentId: row.id, pickupId: pickup.id, previous, correctedStatus: data.status, reason, actor: context.identityId, at: now, id: operation.id });
            row.collections[pickup.id] = { status: data.status, id: operation.id, corrects: previous.id, at: now };
        } else {
            requireThat(!previous || previous.status === 'reported', 'This pickup already has a final decision. Review it before correcting.');
            if (operation.kind === 'csa.missed') { ownerRequired(context); requireThat(now > pickup.window.closesAt, 'Record a missed pickup after its window closes.'); }
            else requireThat(data.confirm !== true || context.owner, 'Only the owner confirms collection.');
            const status = operation.kind === 'csa.missed' ? 'missed' : data.confirm === true ? 'confirmed' : 'reported';
            row.collections[pickup.id] = { status, id: operation.id, actor: context.identityId, at: now };
            output.evidence.push({ enrollmentId: row.id, pickupId: pickup.id, previous: previous || null, ...row.collections[pickup.id] });
        }
        if (row.collections[pickup.id].status === 'confirmed' && !pickup.frozen) {
            requireThat(season.allocations[pickup.id], 'Apply the owner forecast before confirming this pickup.');
            pickup.frozen = true; pickup.frozenAt = now;
        }
        notice(output, season, context.identityId, operation, 'CSA pickup ' + row.collections[pickup.id].status + (operation.kind === 'csa.collection.correct' ? ' · Corrected from ' + previous.status + ' · ' + data.reason.trim() : ''), [row.member, season.owner]); break;
    }
    case 'csa.end':
        ownerRequired(context); active(); season.reason = text(data.reason, 2000, 'a closure reason');
        notice(output, season, context.identityId, operation, text(data.announcement, 10000, 'the closure announcement'), subscribers(season));
        season.state = 'ended'; season.endedAt = now; season.visible = false; season.offerRevision++;
        for (const pickup of season.pickups) if (pickup.window.opensAt > now && !pickup.frozen) { pickup.cancelled = true; delete season.allocations[pickup.id]; }
        season.publication = { revision: season.offerRevision, visible: false }; break;
    case 'csa.read': { // CHANGE
        enrollmentRequired(season, data.enrollmentId, context); // NEW
        const progress = season.activityByEnrollment?.[data.enrollmentId]?.[context.identityId] || { count: 0, read: 0 }; // NEW
        requireThat(Number.isSafeInteger(data.through) && data.through >= 0 && data.through <= progress.count && Number.isSafeInteger(data.reminderVersion || 0) && (data.reminderVersion || 0) <= (progress.reminderVersion || 0), 'Read the current enrollment update first.'); // NEW
        progress.read = Math.max(progress.read || 0, data.through); progress.clearedVersion = Math.max(progress.clearedVersion || 0, data.reminderVersion || 0); // NEW
        season.activityByEnrollment ||= {}; season.activityByEnrollment[data.enrollmentId] ||= {}; season.activityByEnrollment[data.enrollmentId][context.identityId] = progress; break; // NEW
    } // NEW
    case 'csa.unread': { // CHANGE
        enrollmentRequired(season, data.enrollmentId, context); // NEW
        season.activityByEnrollment ||= {}; season.activityByEnrollment[data.enrollmentId] ||= {}; const progress = season.activityByEnrollment[data.enrollmentId][context.identityId] ||= { count: 0, read: 0 }; // NEW
        progress.reminderVersion = (progress.reminderVersion || 0) + 1; break; // NEW
    }
    default: csaFailure('Unsupported CSA command.');
    }
    season.revision++;
    return output;
}

/** Subscriber projection deliberately omits recipes, allocations, forecasts and the roster. */ // NEW
export function csaMemberView(season, identityId, owner = false) {
    if (owner) return structuredClone(season);
    const enrollments = Object.values(season.enrollments).filter(row => row.member === identityId);
    const accepted = enrollments.some(row => row.status === 'accepted');
    return { id: season.id, owner: season.owner, garden: season.garden, communityId: season.communityId, name: season.name, year: season.year, state: season.state, visible: season.visible, offerRevision: season.offerRevision, sizes: season.sizes, currency: season.currency, timeZone: season.timeZone, reason: season.reason, enrollments, pickups: season.pickups.map(({ id, plannedDate, date, window, cancelled, frozen, location, start, end }) => ({ id, plannedDate, date, window, cancelled, frozen, ...(accepted ? { ...(enrollments.some(row=>row.status==='accepted' && row.method!=='delivery') ? {location}:{}), start, end } : {}) })), activity: season.activity[identityId] || { count: 0, read: 0 }, activityByEnrollment: Object.fromEntries(enrollments.map(row => [row.id, { [identityId]: season.activityByEnrollment?.[row.id]?.[identityId] || { count: 0, read: 0 } }])) };
}

/** One Activity row per authorized enrollment, with only the recipient's next step. */ // NEW
export function csaActivityRows(season, identityId, owner, now) {
    return Object.values(season.enrollments).filter(row => owner || row.member === identityId).map(row => {
        const progress = season.activityByEnrollment?.[row.id]?.[identityId] || { count: 0, read: 0 };
        let status = row.status, action = '', pickupId;
        if (row.status === 'requested' && season.state === 'active') { status = owner ? 'Review this CSA enrollment request.' : 'Waiting for the CSA owner’s decision.'; if (owner) action = 'csa.decide'; }
        if (row.status === 'requested' && season.state === 'ended') status = 'The season closed before this request was accepted.'; // NEW
        if (row.status === 'accepted') {
            const pickup = season.pickups.find(pickup => eligible(season, row, pickup) && pickup.window.opensAt <= now && !['confirmed', 'missed'].includes(row.collections?.[pickup.id]?.status));
            if (pickup) {
                pickupId = pickup.id;
                if (owner) { status = 'Confirm collection or record a missed pickup.'; action = 'csa.collect'; }
                else if (row.collections?.[pickup.id]?.status !== 'reported') { status = 'Report collection for this pickup.'; action = 'csa.collect'; }
                else status = 'Waiting for the owner to confirm collection.';
            } else if (owner && season.state === 'active' && season.pickups.some(pickup => !pickup.cancelled && pickup.window.opensAt > now && (!season.allocations[pickup.id] || !season.forecastRevision))) { status = 'Preview and apply the future pickup allocations.'; action = 'csa.apply'; } // NEW
            else status = season.state === 'ended' ? 'The CSA season is closed.' : 'Waiting for the next scheduled pickup.';
        }
        const unread = Math.max(0, progress.count - progress.read, Number((progress.reminderVersion || 0) > (progress.clearedVersion || 0)));
        return { id: 'csa-activity-' + digest(canonical([season.id, row.id, identityId])), type: 'enrollment', seasonId: season.id, enrollmentId: row.id, garden: season.name, at: progress.at || season.createdAt, update: progress.message || '', unread, messageVersion: progress.messages || 0, actionVersion: action ? digest(canonical([action, pickupId || null, row.status])) : '', closed: !['requested', 'accepted'].includes(row.status) || season.state === 'ended' && !action, status, ...(action ? { action } : {}), ...(pickupId ? { pickupId } : {}) };
    });
}
