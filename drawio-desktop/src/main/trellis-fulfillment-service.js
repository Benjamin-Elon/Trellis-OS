/** Farm settings follow the project coordinator. Receiving preferences stay in the signed identity library. */
import { memberGroupKey } from './trellis-member-messages.js';
import path from 'node:path';
import { writeImmutable } from './trellis-file-persistence.js';
import { canonical, digest } from './trellis-share-protocol.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js';
export const F = globalThis.TrellisFulfillmentCore;

export function farmFor(directory, diagramId) {
    const project = directory.gardenDiagram ? directory.gardenDiagram(diagramId) : directory.gardens?.find(row => row.anchor.diagramId === diagramId);
    const id = project?.anchor.shareId;
    if (!id) return null;
    const evidence = directory.evidence instanceof Map ? directory.evidence.get(id) : directory.evidence?.(id);
    return evidence?.payload?.fulfillment || null;
}
export function place(city) {
    const country = F.countryCode(city?.country);
    return country ? { country, name: [city.name, city.region].filter(Boolean).join(', '), latitude: city.latitude, longitude: city.longitude } : null;
}
function folder(identities, session) {
    return path.join(identities.metadataRoot(session.identityId), 'exchange-receiving');
}
export async function receivingFor(identities, library, session, projectId) {
    if (library?.verifiedRecords && identities.metadataRoot) {
        const records = await library.verifiedRecords(session.identityId, folder(identities, session));
        const last = records.findLast(r => r.payload.kind === 'exchange-receiving');
        if (last) return F.preferences(last.payload.preferences);
    }
    let location = place((await library?.getReferenceCity?.())?.city);
    if (!location && projectId && library?.list) {
        const project=(await library.list()).gardens?.find(row=>row.diagramId===projectId);
        location=place(project?.summary?.moduleCities?.[0]);
    }
    return { ...F.receiving(), location };
}
export function createFulfillmentService({ own, unchanged, identities, library, inventories, memberHub, communities }) {
    async function settings(input = {}) {
        const session = await own();
        if (input.identityId !== session.identityId || input.generation !== session.generation) throw new Error('Your identity changed. Reopen Settings.');
        if (input.preferences) {
            const preferences = F.preferences(input.preferences);
            const record = await identities.signAction('exchange-receiving', { preferences });
            unchanged(session);
            await writeImmutable(path.join(folder(identities, session), record.payload.id + '.json'), record, { allowIdentical: false });
            unchanged(session);
            return { preferences };
        }
        const ref = { diagramId: input.projectId, ownerIdentityId: session.identityId };
        const result = await inventories.access(ref, async context => {
            unchanged(session);
            const { workspace, user, canvas, daemon, caller } = context;
            if (!input.farm) return { farm: workspace.farm, admin: !!user.admin, ...(user.admin ? { address: workspace.address } : {}) };
            if (!user.admin) throw new Error('Only project administrators can change farm settings.');
            const farm = F.policy(input.farm);
            if (workspace.address === null) throw new Error('The private pickup address is unavailable on this device.');
            const command = { kind: 'farm.settings', farm, address: input.address };
            if (workspace.farm && canonical(workspace.farm) === canonical({...farm,revision:workspace.farm.revision}) && workspace.address === input.address)
                return {farm:workspace.farm,admin:true,address:input.address};
            if ((workspace.farm?.revision || 0) + 1 !== farm.revision) throw new Error('Farm settings changed. Reload and review before saving.');
            await daemon.workspaceAction(caller, { shareId: canvas.shareId, baseRevision: workspace.revision,
                operationId: 'farm-' + digest(canonical([ref, command, workspace.revision])), command }, () => unchanged(session));
            return { farm, admin: true, address: input.address };
        }, true);
        unchanged(session);
        return result;
    }
    async function setup(input={}) {
        const session = await own();
        if(input.receivingOnly) {
            const preferences=await receivingFor(identities,library,session,input.projectId);
            unchanged(session);
            return { ...session, preferences };
        }
        const [{ inventories: projects }, preferences, { cities }, { currency, codes }] = await Promise.all([
            inventories.list(), receivingFor(identities, library, session), library.cities(), library.getCurrencyPreference()
        ]);
        unchanged(session);
        return { ...session, projects, preferences, currency, codes, cities: cities.map(place).filter(Boolean) };
    }
    async function shippingQuote(input) {
        const session = await own();
        if (input.identityId !== session.identityId) throw new Error('Reopen Exchange after switching identity.');
        const directory = await communities.exchangeDirectory({ communityId:input.communityId, listingIds:input.offers.map(row => row.id) });
        unchanged(session);
        const result = await requestQuote(memberHub, directory, session, input.offers, input.country, input.send === true);
        unchanged(session);
        return result;
    }
    return { setup, settings, shippingQuote };
}

/** Quote inquiries use a two-person Member Hub thread and never enter the inventory ledger. */
export async function requestQuote(hub, directory, session, offers, country, send) {
    const facts = directory.current || directory.facts;
    const listings = offers.map(({ id }) => facts.listing ? facts.listing(id) : facts.exchangeListings[id]);
    const first = listings[0];
    if (!first || first.owner === session.identityId || listings.some((l,i) => l?.type !== 'offer' || l.owner !== first.owner ||
        l.garden.diagramId !== first.garden.diagramId || l.terms.kind !== first.terms.kind ||
        !Number.isSafeInteger(offers[i].seeds) || offers[i].seeds < 1 || offers[i].seeds > l.seeds)) throw new Error('Choose current offers from one grower.');
    const farm = farmFor(facts, first.garden.diagramId);
    if (!farm?.ship) throw new Error('Shipping terms changed.');
    const subtotal = globalThis.TrellisExchangeCore.seedOrderPrice(listings.map((listing, i) => ({ listing, seeds: offers[i].seeds })));
    const currency = subtotal?.currency || farm.currency;
    const price = F.price(farm, 'ship', subtotal?.amount ?? 0, currency, country);
    if (price.fee !== null) throw new Error('Refresh to review the published shipping fee.');
    const groupKey = memberGroupKey({ kind:'community', id:directory.entry.id, anchor:directory.entry.genesisHash });
    const expectedIdentityId = session.identityId;
    const { id, participants } = await hub.startConversation({ groupKey, expectedIdentityId, participants:[first.owner] });
    const thread = { groupKey, expectedIdentityId, participants, conversationId:id };
    const token = 'Q' + digest(canonical([id, offers, price, listings])).slice(0,12);
    const items = listings.map((l,i) => offers[i].seeds + ' ' + (l.name || l.cropRef)).join(', ');
    const prompt = 'Shipping quote ' + token + ' to ' + country + ' for ' + items + '. Please reply with ' + token + ' followed by the fee in ' + currency + ' (for example, ' + token + ' 5.00). No stock is reserved.';
    if (send) {
        await hub.send({ ...thread, text:prompt });
        return { sent:true };
    }
    const { messages } = await hub.conversation(thread);
    const recent = messages.filter(m => !m.deleted).sort((a,b) => b.ordinal - a.ordinal);
    const ask = recent.find(m => m.author === session.identityId && m.text === prompt);
    const answer = ask && recent.find(m => m.ordinal > ask.ordinal && m.author === first.owner && m.text?.trim().split(/\s+/)[0] === token);
    const amount = answer?.text.trim().split(/\s+/);
    if (amount?.length !== 2 || !/^\d+(?:\.\d+)?$/.test(amount[1])) return { pending:true };
    return { quote:F.quoted(price, Number(amount[1]), answer.id) };
}
