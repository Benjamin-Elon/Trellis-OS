import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync as Database } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createGardens } from '../src/main/trellis-development-gardens.js';
import { createDevelopmentMarket } from '../src/main/trellis-development-market.js';
import { createDirectoryMetadataIndex } from '../src/main/trellis-directory-metadata.js';
import { createExchangeService } from '../src/main/trellis-exchange-service.js';
import { createInventoryService } from '../src/main/trellis-inventory-service.js';
import { digest, inspectDiagram } from '../src/main/trellis-share-protocol.js';
import { fixture } from './helpers/exchange-integration.mjs';

const year = new Date().getFullYear();
const own = { diagramId: 'dev-plot-0-0', pageId: 'site', gardenId: 'garden-0' };
const communityId = 'dev-community-0';
const required = () => { throw Error('Unexpected request to a live service'); };
async function harness(t, overrides = {}) {
    const root = await mkdtemp(join(tmpdir(), 'trellis-market-'));
    let login = { identityId: 'alice', generation: 1 };
    const identities = { session: () => login, requireReadySession() {}, requireSession() {} };
    const library = { getCurrencyPreference: () => ({ currency: 'USD' }) };
    const inventory = overrides.inventory || { list: () => ({ gardens: [], inventories: [] }) };
    const csa = { list: async () => ({ offers: [], enrollments: [], errors: [] }) };
    const exchange = createExchangeService({ identities, library, csa, inventories: inventory, communities: { list: () => ({ communities: [] }) } });
    let market;
    const open = mode => {
        market?.close();
        market = createDevelopmentMarket({ root, Database, mode, identities, inventory, library, csa, exchange });
    };
    open('populate');
    t.after(async () => { market.close(); await rm(root, { recursive: true, force: true }); });
    const send = async (action, method, payload, live = required) => structuredClone(await market.request({ action: 'trellis' + action, method, payload }, live));
    const request = action => (method, payload, live) => send(action, method, payload, live);
    const ex = request('Exchange'), stock = request('Inventories'), lib = request('GardenLibrary');
    const globalList = () => ex('list', {}, () => ({ communities: [{ id: 'existing' }], agreements: [] }));
    const inbox = () => ex('inbox', {}, () => ({ rows: [], unread: 0, complete: true }));
    const agreement = async id => (await ex('list', { agreementId: id })).trades[0];
    const confirm = async (id, kind, data = {}, operationId = randomUUID()) => {
        const t = await agreement(id);
        return ex('command', { kind, target: id, operationId, data: { termsDigest: t.termsDigest, ...data } });
    };
    return { root, ex, stock, lib, send, request, globalList, inbox, agreement, confirm, open, switchAccount() { login = { identityId: 'bob', generation: 2 }; } };
}
const communityList = async (h, scope) => (await h.request('GardenCommunities')('list', { scope }, () => ({ communities: [] }))).communities;
async function* listingPages(h, id) {
    let cursor;
    do {
        const page = await h.ex('list', { communityId: id, cursor });
        yield page.discovery;
        cursor = page.next;
    } while (cursor);
}
test('one persistent library, generated plans, full directory search and editable garden documents', async t => {
    const h = await harness(t);
    h.open('resume');
    assert.equal(await h.ex('status', {}, () => 'ordinary'), 'ordinary');
    h.open('populate');
    const first = performance.now();
    const all = await h.globalList();
    assert.equal(all.communities.length, 4);
    const installed = performance.now();
    const projects = (await h.lib('list', {}, () => ({ gardens: [{ diagramId: 'existing' }] }))).gardens;
    assert.equal(projects.length, 100);
    const inventory = await h.stock('list', {}, () => ({ inventories: [], gardens: [] }));
    assert.equal(inventory.gardens.length, 198);
    const index = createDirectoryMetadataIndex({ Database, filename: ':memory:' });
    t.after(() => index.close());
    const directory = await communityList(h, 'discovery');
    assert.deepEqual(all.communities.slice(1).map(c => c.gardenCount), [67, 66, 66]);
    assert.deepEqual(directory.map(c => c.gardens.length), [67, 66, 66]);
    assert.deepEqual((await communityList(h, 'accessible')).map(c => c.gardens.length), [33, 33, 33]);
    const sources = directory.map(c => index.replaceLibrary(c.gardens, c));
    assert.equal(index.query(sources, { view: 'communities', viewerIdentityId: 'alice' }).total, 199);
    assert.equal(index.query(sources, { view: 'all', viewerIdentityId: 'alice', accessibleOnly: true }).total, 99);
    assert.equal(index.query(sources, { view: 'community:' + communityId, search: 'Willow Cottage' }).total, 1);
    const ids = new Set(), growers = new Set(), listings = new Map();
    for (const community of directory) {
        const view = 'community:' + community.id, rows = [];
        let cursor;
        do {
            const page = index.query(sources, { view, viewerIdentityId: 'alice', cursor });
            rows.push(...page.gardens);
            cursor = page.next;
        } while (cursor);
        assert.equal(new Set(rows.map(p => p.diagramId)).size, community.gardenCount);
        assert.equal(rows.filter(p => p.joined).length, 33);
        let pages = 0;
        for await (const page of listingPages(h, community.id)) {
            pages++;
            for (const ad of [...page.offers, ...page.wants]) {
                if (ad.type === 'offer') assert.ok(globalThis.TrellisExchangeCore.seedTermsKind(ad.terms));
                assert.ok(!ids.has(ad.id));
                ids.add(ad.id);
                growers.add(ad.owner);
                const counts = listings.get(ad.garden.diagramId) || { offer: 0, want: 0 };
                counts[ad.type]++;
                listings.set(ad.garden.diagramId, counts);
            }
        }
        assert.equal(pages, 33);
        for (const row of rows.filter(p => !p.joined)) {
            assert.ok(row.catalogOnly && !row.available && !row.path && !row.workspace);
            assert.ok(!row.members.some(m => m.identityId === 'alice'));
            assert.ok(!projects.some(p => p.diagramId === row.diagramId));
            assert.ok(!inventory.gardens.some(p => p.diagramId === row.diagramId));
            assert.deepEqual(listings.get(row.diagramId), { offer: 11, want: 4 });
        }
    }
    assert.equal(ids.size, 2940);
    assert.equal(growers.size, 197);
    t.diagnostic('Population ' + Math.round(installed - first) + 'ms, library + 99 listing pages ' + Math.round(performance.now() - installed) + 'ms');
    const diagramId = 'dev-plot-0-1', garden = { ...own, diagramId };
    const { localProject } = await h.lib('prepareOpen', { diagramId });
    const doc = inspectDiagram(localProject.data);
    const cell = doc.cells.find(c => c.node.hasAttribute('trellis_owner_workspaces_json'));
    const workspace = JSON.parse(cell.node.getAttribute('trellis_owner_workspaces_json'));
    assert.equal(Object.keys(workspace.plans).length, 2);
    assert.equal(doc.cells.filter(c => c.node.getAttribute('garden_bed') === '1').length, 8);
    workspace.seeds.items[0].seeds = 500;
    workspace.plans[year].crops[0].seedsReq = 201;
    cell.node.setAttribute('trellis_owner_workspaces_json', JSON.stringify(workspace));
    const update = { diagramId, xml: doc.document.serialize(), revision: localProject.revision };
    await h.lib('saveLocalProject', update);
    await assert.rejects(h.lib('saveLocalProject', update), /changed/);
    h.open('resume');
    const loaded = await h.stock('read', { garden });
    assert.equal(loaded.seeds.items[0].seeds, 500);
    assert.equal(loaded.plans[year].crops[0].seedsReq, 201);
    const page = await h.ex('list', { communityId });
    assert.ok(!page.discovery.wants.find(r => r.id === 'dev-ad-0-1-0'));
    h.switchAccount();
    assert.equal(await h.ex('status', {}, () => 'ordinary'), 'ordinary');
    h.open('populate');
    await h.globalList();
    await assert.rejects(h.lib('prepareOpen', { diagramId, expectedIdentityId: localProject.identityId }), /active identity/);
    assert.notEqual((await h.lib('prepareOpen', { diagramId })).localProject.revision, localProject.revision);
});

test('unjoined gardens accept seed requests and replies without opening their private inventory', async t => {
    const h = await harness(t);
    const gardens = (await communityList(h))[0].gardens.filter(p => !p.joined);
    const unjoined = new Set(gardens.map(p => p.diagramId));
    const { diagramId } = gardens[0], garden = { ...own, diagramId };
    const denied = /not joined/;
    for (const method of ['prepareOpen', 'preview', 'saveLocalProject']) await assert.rejects(h.lib(method, { diagramId }), denied);
    for (const method of ['read', 'saveSeeds', 'procurementRead']) await assert.rejects(h.stock(method, { garden }), denied);
    for (const method of ['settings', 'seedMatches', 'csaMatches']) await assert.rejects(h.ex(method, { projectId: diagramId, year }), denied);
    await assert.rejects(h.ex('command', { communityId, kind: 'offer.publish', data: { garden } }), denied);
    const { matches } = await h.ex('seedMatches', { projectId: own.diagramId, year, communityId });
    assert.ok(matches.some(m => m.options?.some(o => unjoined.has(o.offer.garden.diagramId))));
    const { want } = matches.flatMap(m => m.requests || []).find(r => unjoined.has(r.want.garden.diagramId));
    const reply = { id: randomUUID(), garden: own, name: 'Surplus for your garden', wantId: want.id,
        cropRef: want.cropRef, varietyRef: want.varietyRef, seeds: 1, terms: { kind: 'sale', price: { amount: 0 } } };
    await h.ex('command', { communityId, kind: 'offer.publish', operationId: randomUUID(), data: reply });
    let offer, posted;
    for await (const page of listingPages(h, communityId)) {
        offer ||= page.offers.find(row => row.garden.diagramId === diagramId && row.terms.price?.amount === 0);
        posted ||= page.offers.find(row => row.id === reply.id);
    }
    assert.equal(posted.wantId, want.id);
    const result = await h.ex('command', { kind: 'trade.propose', communityId, operationId: randomUUID(),
        data: { garden: own, offers: [{ id: offer.id, listingDigest: offer.listingDigest, seeds: 5 }] } });
    assert.equal(result.state, 'delivered');
    h.open('populate');
    assert.equal((await h.agreement(result.agreementId)).status, 'delivered');
    await assert.rejects(h.lib('prepareOpen', { diagramId }), denied);
});

test('pending access is local, unique per garden, persistent and isolated by account', async t => {
    const h = await harness(t), community = h.request('GardenCommunities');
    const { diagramId, name } = (await communityList(h))[0].gardens.find(p => !p.joined);
    const input = { communityId, diagramId, preset: 'visitor', note: 'May I visit?' };
    const list = async () => (await community('listRequests', {}, () => ({ requests: [{ id: 'real' }] }))).requests;
    await assert.rejects(community('requestAccess', { ...input, communityId: 'dev-community-1' }), /unjoined/);
    const result = await community('requestAccess', input);
    assert.equal(result.status, 'pending');
    assert.deepEqual(await community('requestAccess', input), result);
    for (const mode of ['resume', 'populate', 'populate']) {
        h.open(mode);
        const rows = await list();
        assert.deepEqual(rows.map(r => r.id), ['real', result.id]);
        assert.equal(rows[1].gardenName, name);
        assert.equal(rows[1].requesterIdentityId, 'alice');
        assert.equal(rows[1].status, 'pending');
        assert.equal(rows[1].note, input.note);
        assert.equal(rows[1].preset, input.preset);
        assert.equal(rows[1].canDecide, false);
        assert.equal((await communityList(h))[0].gardens.length, 67);
        await assert.rejects(h.lib('prepareOpen', { diagramId }), /not joined/);
    }
    await assert.rejects(community('decideAccess', { requestId: result.id, approved: true }), /grower/);
    assert.equal(await community('requestAccess', { communityId: 'real', diagramId: 'real' }, () => 'native'), 'native');
    h.switchAccount();
    h.open('populate');
    assert.deepEqual(await list(), [{ id: 'real' }]);
    assert.notEqual((await community('requestAccess', input)).id, result.id);
    h.open('reset');
    assert.deepEqual(await list(), [{ id: 'real' }]);
});

test('population upgrades an older profile once, preserving edits and agreements', async t => {
    const h = await harness(t);
    const { agreements } = await h.globalList();
    const { localProject } = await h.lib('prepareOpen', { diagramId: own.diagramId });
    await h.lib('saveLocalProject', { diagramId: own.diagramId, revision: localProject.revision,
        xml: localProject.data.replace('Kitchen garden', 'My edited beds') });
    h.open('resume');
    // Reproduce the saved format from before directory-only projects existed.
    const db = new Database(join(h.root, digest('alice') + '.sqlite'));
    try {
        const old = JSON.parse(db.prepare('SELECT body FROM marketplace WHERE id=1').get().body);
        delete old.publicGardens;
        delete old.accessRequests;
        for (const c of old.communities) c.gardenCount = 33;
        db.prepare('UPDATE marketplace SET body=? WHERE id=1').run(JSON.stringify(old));
    } finally { db.close(); }
    assert.equal((await communityList(h))[0].gardens.length, 33);
    for (const mode of ['populate', 'resume', 'populate']) {
        h.open(mode);
        assert.deepEqual((await communityList(h)).map(c => c.gardens.length), [67, 66, 66]);
        assert.deepEqual((await h.globalList()).agreements, agreements);
        assert.match((await h.lib('prepareOpen', { diagramId: own.diagramId })).localProject.data, /My edited beds/);
    }
});

test('seed matches, listing publication, local requests, conversation, approval, cancellation and handover', async t => {
    const h = await harness(t);
    const profile = await h.ex('seedMatches', { projectId: own.diagramId, year });
    assert.ok(profile.matches.some(m => m.options.length));
    const initial = await h.ex('list', { communityId });
    const offer = initial.discovery.offers.find(r => r.owner !== 'alice' && r.terms.price?.amount === 0);
    const request = { kind: 'trade.propose', communityId, operationId: randomUUID(), data: { garden: own, offers: [{ id: offer.id, listingDigest: offer.listingDigest, seeds: 10 }] } };
    const outcome = await h.ex('command', request);
    assert.equal(outcome.state, 'delivered');
    assert.deepEqual(await h.ex('command', request), outcome);
    const id = outcome.agreementId;
    await h.ex('command', { kind: 'message', target: id, operationId: randomUUID(), data: { text: 'Can I collect on Friday?' } });
    assert.equal((await h.ex('thread', { agreementId: id })).entries.length, 1);
    assert.equal((await h.agreement(id)).status, 'delivered');
    await h.confirm(id, 'trade.cancel');
    assert.equal((await h.agreement(id)).status, 'cancelled');
    const next = (await h.inbox()).rows.find(r => r.action === 'trade.accept');
    const trade = await h.agreement(next.id), line = trade.lines[0];
    const count = async () => (await h.stock('read', { garden: line.from })).seeds.items.find(r => r.varietyRef === line.varietyRef).seeds;
    const before = await count();
    await h.confirm(next.id, 'trade.accept');
    assert.equal(await count(), before);
    await h.confirm(next.id, 'trade.handover', { line: 0 });
    await h.confirm(next.id, 'trade.handover', { line: 0 });
    assert.equal(await count(), before - line.seeds);
    const ad = { id: randomUUID(), garden: own, name: 'Kitchen garden extras', cropRef: line.cropRef, varietyRef: line.varietyRef, seeds: 4, terms: { kind: 'sale', price: { amount: 0 } } };
    await h.ex('command', { communityId, kind: 'offer.publish', operationId: randomUUID(), data: ad });
    await h.ex('command', { communityId, kind: 'offer.withdraw', operationId: randomUUID(), target: ad.id, data: {} });
});

test('a protected balance or lost permission blocks handover before any write', async t => {
    let available = 18, canTrade = true;
    const { references, crops } = createGardens('owner', Date.now());
    const garden = { diagramId: 'protected', gardenId: 'one', pageId: 'site', name: 'My plot', canTrade };
    const h = await harness(t, { inventory: {
        list: () => ({ gardens: [garden] }),
        read: () => ({ canEdit: true, canTrade, protectionKnown: true, references, availability: [{ ...crops[0], seeds: 40, available }] }),
        transferSeeds: required
    } });
    const handover = (await h.inbox()).rows.find(r => r.action === 'trade.handover' && r.garden.includes(garden.name));
    available = 1;
    await assert.rejects(h.confirm(handover.id, 'trade.handover', { line: 0 }), /unreserved stock/);
    canTrade = false;
    await assert.rejects(h.confirm(handover.id, 'trade.handover', { line: 0 }), /owner/);
    assert.equal((await h.agreement(handover.id)).handovers.length, 0);
});

test('simulated actions use real owner stock and survive lost acknowledgements, retries and reset', async t => {
    const { alice } = await fixture(t, { ownerIntake: true });
    const { store, canvas, userId, transport, garden } = alice;
    let lost = true;
    const daemon = {
        listCanvases: () => [{ ...canvas, path: canvas.diagramPath, available: true }], setContext() {}, forgetContext() {},
        async workspaceAction(caller, input, check) {
            if (!input.command) return store.workspaceRead(caller, userId, check);
            const result = await store.workspaceCommand(caller, userId, input, input.operationId, [await transport.endpoint()], check);
            if (lost) { lost = false; throw Error('Lost acknowledgement'); }
            return result;
        }
    };
    const inventory = createInventoryService({ identities: { session: () => ({ identityId: 'alice', generation: 1 }), requireSession() {} },
        library: { communitySource: () => ({ daemon, entry: { shareId: canvas.shareId, workerId: userId } }) } });
    inventory.list = () => ({ gardens: [{ ...garden, name: 'My development garden', canTrade: true }] });
    const h = await harness(t, { inventory });
    const count = async () => (await inventory.read({ garden })).seeds.items[0].seeds;
    const related = (await h.globalList()).agreements.filter(r => r.garden.diagramId === garden.diagramId);
    assert.equal(await count(), 100);
    assert.equal(related.length, 3);
    const [receive, handover] = related;
    const line = (await h.agreement(receive.id)).lines[0], data = { line: 0, cropRef: line.cropRef, varietyRef: '' };
    await assert.rejects(h.confirm(receive.id, 'trade.receive', data), /Lost acknowledgement/);
    assert.equal(await count(), 120);
    h.open('reset');
    await assert.rejects(h.globalList(), /pending inventory/);
    h.open('resume');
    await assert.rejects(h.confirm(receive.id, 'trade.cancel'), /pending stock/);
    await h.confirm(receive.id, 'trade.receive', data);
    assert.equal(await count(), 120);
    await h.confirm(handover.id, 'trade.handover', { line: 0 });
    assert.equal(await count(), 105);
    h.open('reset');
    assert.ok(!(await h.globalList()).agreements.some(r => r.id === receive.id));
    assert.equal(await count(), 105);
    const purchasing = () => h.stock('procurementRead', { garden, year });
    const snapshot = await purchasing();
    const delivered = snapshot.state.orders.find(row => row.reference === 'Seed library collection');
    assert.ok(delivered);
    const packet = { garden, year, action: 'order.receive', baseRevision: snapshot.revision,
        data: { id: delivered.id, lineId: delivered.lines[0].id, received: 25 } };
    lost = true;
    await assert.rejects(h.stock('procurementCommand', packet), /Lost acknowledgement/);
    assert.equal(await count(), 130);
    h.open('resume');
    await h.stock('procurementCommand', packet);
    await h.stock('procurementCommand', packet);
    assert.equal(await count(), 130);
    const verified = await purchasing();
    assert.equal(verified.state.orders.find(o => o.id === delivered.id).lines[0].received, 25);
    assert.equal((await inventory.read({ garden })).procurement.orders.length, 0);
    await h.stock('procurementCommand', { ...packet, baseRevision: verified.revision, action: 'order.correctReceipt', data: { ...packet.data, received: 15 } });
    assert.equal(await count(), 120);
    h.open('reset');
    await h.globalList();
    assert.equal(await count(), 120);
});

test('farm share approvals, pickup reports, event rosters, ordering, stock and local contributions', async t => {
    const h = await harness(t);
    const all = await h.ex('csaList', {});
    assert.equal(all.offers.length, 21);
    const matches = await h.ex('csaMatches', { year, projectId: own.diagramId });
    assert.equal(matches.offers.length, 21);
    assert.equal(matches.reason, '');
    const producer = all.enrollments.find(s => s.owner), pending = Object.values(producer.season.enrollments).find(r => r.status === 'requested');
    await h.ex('command', { kind: 'csa.decide', target: producer.seasonId, data: { enrollmentId: pending.id, accept: true } });
    const confirmed = await h.ex('csaRead', { seasonId: producer.seasonId });
    assert.equal(confirmed.season.enrollments[pending.id].status, 'accepted');
    const pickup = (await h.inbox()).rows.find(r => r.action === 'csa.collect' && r.seasonId === producer.seasonId);
    await h.ex('command', { kind: 'csa.collect', target: pickup.seasonId, data: { enrollmentId: pickup.enrollmentId, pickupId: pickup.pickupId, confirm: true } });
    const { season, previewDigest } = await h.ex('csaRead', { seasonId: pickup.seasonId, method: 'preview' });
    assert.equal(season.enrollments[pickup.enrollmentId].collections[pickup.pickupId].status, 'confirmed');
    await h.ex('command', { kind: 'csa.apply', target: pickup.seasonId, data: { previewDigest } });
    const offer = all.offers[4], size = offer.sizes[0], dates = offer.pickupDates;
    const fulfillment = globalThis.TrellisFulfillmentCore.price(offer.fulfillment, 'pickup', size.price, offer.currency, '', dates.length);
    const request = await h.ex('command', { kind: 'csa.request', target: offer.id, communityId, data: {
        id: randomUUID(), offerRevision: offer.offerRevision, sizeId: size.id, count: 1, pickupId: dates[0].id,
        reviewedPickupIds: dates.map(d => d.id), fulfillment
    } });
    const requested = await h.ex('csaRead', { seasonId: offer.id });
    assert.equal(requested.season.enrollments[0].status, 'requested');
    await h.ex('command', { kind: 'csa.request.withdraw', target: offer.id, data: { enrollmentId: request.enrollmentId } });
    const events = h.request('Events');
    const { rows } = await events('list', { scope: 'community', communityId });
    assert.equal(rows.length, 8);
    const projectId = own.diagramId, id = rows[0].id;
    const roster = await events('roster', { projectId, id });
    roster.record.participants.pop();
    await events('command', { projectId, kind: 'roster.save', operationId: randomUUID(), record: roster.record, expectedRevision: roster.revision });
    assert.equal((await events('roster', { projectId, id })).record.participants.length, 2);
    const { pages, objects } = await events('resources', { projectId, search: 'Bed 3' });
    assert.equal(pages[0].id, 'site');
    assert.equal(objects[0].id, 'bed-2');
    const { targets } = await events('announcementTargets', { projectId, id });
    await events('announce', { projectId, id, destination: targets[0].id, operationId: randomUUID(), text: 'Bring a packet to share.' });
    const hub = h.request('MemberHub');
    const posts = await hub('inbox', {}, () => ({ rows: [] }));
    const [post] = (await hub('conversation', { conversationId: posts.rows[0].id })).messages;
    assert.equal((await events('resolveLink', { reference: post.references[0].reference })).eventId, id);
    const thread = await events('contact', { projectId: rows[2].projectId, id: rows[2].id });
    await hub('send', { conversationId: thread.conversationId, operationId: randomUUID(), text: 'Is there a waitlist?' });
    assert.equal((await hub('conversation', thread)).messages.length, 1);
    const current = await h.stock('procurementRead', { garden: own, year });
    assert.ok(current.bom.rows.length);
    const order = current.state.orders[0], product = order.lines[0].product;
    const before = await h.stock('read', { garden: own });
    const count = source => source.seeds.items.find(r => r.varietyRef === product.varietyRef)?.seeds || 0;
    await h.stock('procurementCommand', { garden: own, year, baseRevision: current.revision, action: 'order.receive', data: { id: order.id, lineId: order.lines[0].id, received: 50 } });
    assert.equal(count(await h.stock('read', { garden: own })), count(before) + 50);
    const basket = await h.stock('procurementMatches', { garden: own, year, wider: true });
    const choice = basket.groups[0].choices[0];
    const draft = { garden: own, year, action: 'orders.match', baseRevision: basket.revision,
        data: { wider: true, basketId: choice.id, reviewed: choice.reviews.map(({id, revision}) => ({id, revision})) } };
    await h.stock('procurementCommand', draft);
    await h.stock('procurementCommand', draft);
    const updated = await h.stock('procurementRead', { garden: own, year });
    assert.equal(updated.state.orders.length, current.state.orders.length + choice.orders.length);
    const settings = await h.ex('settings', { projectId });
    const farm = { ...settings.farm, area: 'South gate', revision: settings.farm.revision + 1 };
    await h.ex('settings', { projectId, farm, address: settings.address });
    h.open('resume');
    assert.equal((await h.ex('settings', { projectId })).farm.area, 'South gate');
    const ledger = h.request('Contributions'), totals = await ledger('overview', { sales: true });
    assert.ok(totals.statements.length >= 2);
    const sale = totals.sales[0];
    await ledger('command', { command: { kind: 'sale', id: randomUUID(), head: totals.head, source: sale.key, expectedTotal: sale.total, gross: sale.remaining, fees: 0 } });
    const after = await ledger('overview', { sales: true });
    assert.ok(!after.sales.some(r => r.key === sale.key));
    const invoice = after.statements.find(s => s.status === 'unpaid');
    await ledger('command', { command: { kind: 'checkout', id: randomUUID(), head: after.head, statement: invoice.id, amount: invoice.amount } });
    assert.equal((await ledger('overview', {})).payments.at(-1).status, 'paid');
});
