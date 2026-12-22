import { randomUUID } from 'node:crypto';
import { digest } from './trellis-share-protocol.js';
import { createCsaSeason, applyCsaOperation, csaActivityRows, csaMemberView, csaQuote, expectedBasket, basketLabels } from './trellis-csa-domain.js';
import { gardenRef, projectsOf, requireThat } from './trellis-development-gardens.js';

export function dateAt(time, days) {
    const date = new Date(time);
    date.setDate(date.getDate() + days);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function source(p, year, start) {
    const plan = structuredClone(p.workspace.plans[year]);
    requireThat(plan?.crops?.length, 'Publish an annual plan with crops for this year.');
    const components = plan.crops.slice(0, 4).map(c => ({ cropId: c.id, qty: .5, unit: 'kg' }));
    const dates = Array.from({ length: 8 }, (_, i) => dateAt(start, i * 7));
    plan.csa = { enabled: true, start: dates[0], end: dates.at(-1), components };
    const pickups = dates.map(plannedDate => ({ id: 'pickup-' + plannedDate, plannedDate,
        recipe: components.map(item => ({ cropKey: item.cropId, qty: item.qty, unit: item.unit })) }));
    return { plan, year, pickups, capacity: 12, garden: gardenRef(p) };
}
export function preview(p, input) {
    const year = input.year;
    const start = Math.max(Date.now() + 7 * 86400000, new Date(year, 4, 1).getTime());
    return { ...source(p, year, start), garden: input.garden, farm: p.farm };
}
function forecast(s, p) {
    const supplyByDate = {}, previewRows = [];
    for (const pickup of s.pickups) {
        const supply = supplyByDate[pickup.date] = {};
        for (const item of pickup.recipe) {
            const crop = p.workspace.plans[s.year]?.crops.find(c => c.id === item.cropKey);
            const available = supply[item.cropKey] = Math.max(0, Number(crop?.plantCount || 0) * Number(crop?.yieldPerPlant || .5) / s.pickups.length);
            const required = (s.allocations[pickup.id] || []).find(row => row.cropKey === item.cropKey)?.rows.reduce((n,r) => n + r.demand, 0) || 0;
            previewRows.push({ date: pickup.date, crop: crop?.name || item.cropKey, available, required, unit: item.unit, shortage: Math.max(0, required - available) });
        }
    }
    return { forecast: { sourceRevision: p.revision, supplyByDate }, previewRows, previewDigest: digest(JSON.stringify([p.revision, s.revision, previewRows])) };
}
export function seedShares(state) {
    state.seasons = [];
    for (const community of state.communities) {
        const projects = projectsOf(state, community.id);
        for (const [i, p] of projects.slice(0, 7).entries()) {
            const year = new Date(state.created).getFullYear(), src = source(p, year, state.created - 86400000);
            const sizes = [{ id: 'small', name: 'Kitchen box', price: 18 + i, multiplier: 1 }, { id: 'large', name: 'Family box', price: 32 + i, multiplier: 2 }];
            const data = { id: 'dev-season-' + p.diagramId, name: p.name + ' · Weekly harvest', capacity: 12, location: p.address,
                area: p.center.name, currency: 'USD', timeZone: 'America/New_York', startTime: '09:00', endTime: '12:00', sizes };
            const s = createCsaSeason(data, src, { member: true, owner: true, identityId: p.grower.id, garden: gardenRef(p), communityId: community.id }, state.created, p.farm);
            s.activityByEnrollment = {};
            s.basketLabels = basketLabels(s, src.plan);
            s.messages = [];
            p.workspace.plans[year].csa = src.plan.csa;
            if (i <= 2) {
                const rows = i === 0 ? [projects[12].grower.id, projects[13].grower.id] : [state.identityId];
                for (const [j, member] of rows.entries()) {
                    const pickup = s.pickups[j], id = 'dev-member-' + p.diagramId + '-' + j;
                    const row = { id, member, memberName: projects.find(p => p.grower.id === member)?.grower.name, sizeId: 'small', count: 1, from: pickup.plannedDate, method: 'pickup', changes: [],
                        status: j ? 'requested' : 'accepted', collections: {}, offerRevision: 1 };
                    row.quote = csaQuote(s, row);
                    s.enrollments[id] = row;
                    if (!j) {
                        row.originalQuote = row.quote;
                        s.acceptedEver = true;
                        for (const date of s.pickups) s.allocations[date.id] = date.recipe.map(item => ({ ...item, rows: [{ id, demand: item.qty, allocated: item.qty, level: 1 }] }));
                        if (i === 2) row.collections[pickup.id] = { id: randomUUID(), status: 'confirmed', at: state.created };
                        if (!i) row.collections[pickup.id] = { id: randomUUID(), status: 'reported', at: state.created };
                    }
                    const message = j ? 'Is there room for one more kitchen box?' : 'The collection point is beside the farm gate.';
                    s.messages.push({ id: randomUUID(), text: message, actor: i ? s.owner : member, at: state.created, enrollmentId: row.id });
                    s.activityByEnrollment[id] = { [state.identityId]: { count: 1, messages: 1, message, read: 0, at: state.created } };
                }
            }
            state.seasons.push(s);
        }
    }
}

const view = (s, me) => ({ owner: s.owner === me, seasonId: s.id, season: csaMemberView(s, me, s.owner === me) });
export function shareList(state, input, now = Date.now()) {
    const offers = [], enrollments = [], me = state.identityId;
    for (const s of state.seasons) {
        if (s.owner === me || Object.values(s.enrollments).some(r => r.member === me)) enrollments.push(view(s, me));
        if (!s.visible || (input.communityId && input.communityId !== s.communityId)) continue;
        const { id, name, area, year, sizes, currency, timeZone, communityId, offerRevision, fulfillment, cropAvailability } = s;
        offers.push({ id, name, area, year, sizes, currency, timeZone, communityId, offerRevision, fulfillment, cropAvailability,
            communityName: state.communities.find(c => c.id === communityId).name, operator: s.owner, basketShared: !!s.basketLabels,
            pickupDates: s.pickups.filter(r => !r.cancelled && r.window.opensAt > now).map(({ id, plannedDate, date, window }) => ({ id, date, plannedDate, ...window })) });
    }
    return { offers, enrollments, errors: [], discoveryErrors: [] };
}
export function shareActivity(state) {
    return state.seasons.flatMap(s => csaActivityRows(s, state.identityId, s.owner === state.identityId, Date.now()));
}
export function shareAction(ctx, method, input) {
    const { state } = ctx, me = state.identityId, data = input.data || {};
    const s = state.seasons.find(s => s.id === (input.seasonId || input.target));
    if (input.kind === 'csa.publish') {
        const p = ctx.project(data.garden.diagramId);
        requireThat(p?.grower.id === me && ctx.hasCommunity(input.communityId) && !state.seasons.some(s => s.id === data.id), 'Choose an owned garden and community for the share.');
        const created = createCsaSeason({ ...data, location: p.address }, preview(p, data),
            { member: true, owner: true, identityId: me, garden: data.garden, communityId: input.communityId }, Date.now(), p.farm);
        state.seasons.push({ ...created, messages: [] });
        return { state: 'accepted', seasonId: created.id };
    }
    requireThat(s, 'Choose a current season.');
    const p = ctx.project(s.garden.diagramId), owner = s.owner === me;
    if (method === 'csaRead') {
        const result = view(s, me);
        if (input.method === 'thread') {
            const visible = new Set(Object.values(result.season.enrollments).map(row => row.id));
            const entries = s.messages.filter(m => visible.has(m.enrollmentId) && (!input.enrollmentId || m.enrollmentId === input.enrollmentId));
            result.page = { next: null, entries: entries.reverse().map(m => ({ ...m, actorName: state.projects.find(p => p.grower.id === m.actor)?.grower.name })) };
        }
        if (owner && input.method === 'preview') Object.assign(result, forecast(s, p));
        if (owner && input.method === 'plan') result.plan = p.workspace.plans[s.year];
        return result;
    }
    const op = { id: input.operationId || randomUUID(), kind: input.kind, data, at: Date.now() };
    const auth = { owner, member: true, identityId: me, garden: s.garden, communityId: s.communityId,
        memberIdentities: projectsOf(state, s.communityId).map(p => p.grower.id) };
    const trusted = input.kind === 'csa.apply' ? forecast(s, p) : {};
    if (input.kind === 'csa.basket.share') trusted.labels = basketLabels(s, p.workspace.plans[s.year]);
    if (input.kind === 'csa.correct') trusted.correctedSource = preview(p, data);
    const result = applyCsaOperation(s, op, auth, trusted);
    result.season.messages.push(...result.messages.filter((m, i, all) => all.findIndex(other => other.enrollmentId === m.enrollmentId) === i));
    state.seasons[state.seasons.indexOf(s)] = result.season;
    return result.result;
}
export function shareAdapter(ctx, base) {
    const { state } = ctx;
    return {
        preferences: state.preferences,
        async list(input) {
            const local = shareList(state, input);
            const live = await base.list(ctx.hasCommunity(input.communityId) ? {} : input);
            return { ...live, errors: live.errors || [], offers: [...(ctx.hasCommunity(input.communityId) ? [] : live.offers || []), ...local.offers],
                enrollments: [...(live.enrollments || []), ...local.enrollments] };
        },
        basket(offer, session) {
            const season = state.seasons.find(s => s.id === offer.id);
            return season ? expectedBasket(season) : base.basket(offer, session);
        },
        matchingProfile(id, year) {
            const p = ctx.project(id);
            if (!p) return ctx.inventory.matchingProfile(id, year);
            const crops = p.workspace.plans[year]?.crops || [];
            const weeks = state.seasons[0].pickups.map(pickup => ({ from: pickup.date, to: dateAt(new Date(pickup.date + 'T12:00:00').getTime(), 6) }));
            const rows = crops.slice(0, 4).map(c => {
                const target = weeks.map(() => 2), harvest = weeks.map(() => Number(c.plantCount || 0) * Number(c.yieldPerPlant || .5) / 16);
                return { ...c, kgPerPlant: .5, shelfLifeDays: 7, target, harvest, short: target.map((t,i) => Math.max(0, t - harvest[i])), prices: weeks.map(() => 5) };
            });
            return { year, weeks, crops: rows, needs: rows.map(row => ({ name: row.name, cropRef: row.cropRef, unit: 'kg', weekly: row.short })) };
        }
    };
}
