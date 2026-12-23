/** Standalone projects, with one editable owner account shared by both garden modules. */
import { randomUUID } from 'node:crypto';
import { inspectDiagram } from './trellis-share-protocol.js';
import { referenceCore as R } from './trellis-reference-database.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';

const W = globalThis.TrellisOwnerWorkspaceCore, S = globalThis.TrellisSeedsCore;
const F = globalThis.TrellisFulfillmentCore, P = globalThis.TrellisProcurementCore;
const localScope = { projectId: 'standalone-project', ownerIdentityId: W.LOCAL_OWNER };
const account = 'trellis_owner_workspaces_json';
const places = [
    ['Willow Creek Growers', 'Ithaca', 'New York', 42.44, -76.5, 'Neighbourhood seed library and weekend garden swaps'],
    ['Cedar Valley Farms', 'Lancaster', 'Pennsylvania', 40.04, -76.31, 'Market farms, weekly produce boxes and farm pickups'],
    ['Riverside Garden Collective', 'Northampton', 'Massachusetts', 42.33, -72.64, 'Allotments, seed saving and hands-on classes']
];
const varieties = [
    ['Tomato', 'Black Krim', 'Sungold'], ['Basil', 'Genovese', 'Purple Ruffles'],
    ['Carrot', 'Nantes', 'Danvers'], ['Bean', 'Blue Lake', 'Dragon Tongue'],
    ['Kale', 'Red Russian', 'Lacinato'], ['Lettuce', 'Little Gem', 'Buttercrunch'],
    ['Pea', 'Sugar Snap', 'Alderman'], ['Cucumber', 'Marketmore', 'Lemon'],
    ['Radish', 'French Breakfast', 'Watermelon'], ['Beet', 'Chioggia', 'Detroit Dark Red'],
    ['Pepper', 'Shishito', 'King of the North'], ['Squash', 'Delicata', 'Honeynut'],
    ['Chard', 'Bright Lights', 'Fordhook Giant'], ['Spinach', 'Bloomsdale', 'Space'],
    ['Corn', 'Golden Bantam', 'Painted Mountain'], ['Onion', 'Walla Walla', 'Red Baron']
];
function definitions() {
    const table = (primary, name, parent) => ({
        columns: [{ name: primary, type: 'INTEGER', pk: 1 }, { name, type: 'TEXT', pk: 0 },
            ...(parent ? [{ name: 'plant_id', type: 'INTEGER', pk: 0 }] : [])],
        pk: [primary], foreignKeys: parent ? [{ table: 'Plants', from: 'plant_id', to: 'plant_id' }] : []
    });
    const Plants = varieties.map(([plant_name], i) => ({ plant_id: i + 1, plant_name }));
    const PlantVarieties = varieties.flatMap(([, a, b], i) => [a, b].map((variety_name, j) =>
        ({ plant_id: i + 1, variety_id: 2 * i + j + 1, variety_name })));
    const references = R.capture({ schema: { Plants: table('plant_id', 'plant_name'), PlantVarieties: table('variety_id', 'variety_name', true) }, tables: { Plants, PlantVarieties } });
    const crops = PlantVarieties.map(({ plant_id: plantId, variety_id: varietyId, variety_name: varietyName }) => {
        const name = Plants[plantId - 1].plant_name;
        return { name, varietyName, plantId, varietyId, ...S.portable({ plantId, varietyId }, references) };
    });
    return { references, crops };
}
export const label = crop => crop.name + (crop.varietyName ? ' · ' + crop.varietyName : '');
export const gardenRef = (p, index = 0) => ({ diagramId: p.diagramId, ...p.gardens[index] });
export const ownerScope = p => ({ ownerIdentityId: p.grower.id, projectId: p.diagramId });
export const referencesFor = (state, p) => p.references || [state.references];
export const projectsOf = (state, communityId) => state.projects.filter(p => !communityId || p.communityId === communityId);
export const directoryProjects = (state, communityId) => [...projectsOf(state, communityId),
    ...(state.publicGardens || []).filter(p => p.communityId === communityId)];
export const requireThat = (ok, message) => { if (!ok) throw Error(message); };
const first = 'Nora Ellis Mira Rafael Claire Theo Anika Robin Ben Sana Evelyn Daniel Hana Oliver Imani Rosa'.split(' ');
const last = 'Bennett Ito Adams Martin Khan Miller Carter Patel Jones Santos Brooks Nguyen'.split(' ');
const features = ['Orchard', 'Creek', 'Terrace', 'Hill', 'Meadow', 'Lane', 'Brook', 'Gate'];
const trees = ['Maple', 'Alder', 'Pear', 'Foxglove', 'Pine', 'Chestnut', 'Birch', 'Cherry', 'Juniper', 'Hickory', 'Walnut', 'Oak',
    'Elm', 'Hazel', 'Linden', 'Aspen', 'Spruce', 'Apple', 'Poplar', 'Plum', 'Beech', 'Rowan', 'Magnolia', 'Laurel', 'Sycamore'];
const neighbors = 32;

// Both kinds of grower advertise the same crops. Only joined projects get a private document and stock.
function gardenProfile(state, c, i, n) {
    const community = state.communities[c], { name: city, latitude, longitude } = community.homeLocation;
    const surname = n >= first.length * last.length ? 'Reyes' : last[(Math.floor(n / first.length) + n * 7) % last.length];
    const grower = i ? { id: 'dev-grower-' + n, name: first[n % first.length] + ' ' + surname } : { id: state.identityId, name: 'You' };
    const name = i ? trees[Math.floor(n / 8)] + ' ' + features[n % 8] + [' Garden', ' Farm', ' Allotment'][c] : ['Willow Cottage', 'Cedar Kitchen Garden', 'Riverbank Plot'][c];
    const center = { ...community.homeLocation, latitude: latitude + (i % 7) * .012, longitude: longitude - (i % 11) * .007 };
    const farm = { ...F.empty(), revision: 1, pickup: true, area: city, center: { name: city, latitude: center.latitude, longitude: center.longitude, country: 'US' },
        ship: i % 3 !== 0, groups: [{ codes: ['US'], rate: 'flat', fee: 3, over: 25 }], delivery: i % 4 === 0, fee: 4 };
    const gardens = ['Kitchen garden', 'Market beds'].map((name, j) => ({ gardenId: 'garden-' + j, pageId: 'site', name }));
    const offset = (i * 7 + c * 5) % state.crops.length;
    const chosen = Array.from({ length: 15 }, (_, j) => state.crops[(offset + j * 11) % state.crops.length]);
    // The original ten neighbors per community each leave one slot for the signed-in grower.
    const ads = chosen.slice(0, i === 0 ? 10 : i <= 10 ? 14 : 15).map((crop, j) => {
        const option = (i + j + c) % 3;
        const terms = option === 1 ? { kind: 'barter' } : {
            kind: 'sale', price: option === 0 ? { amount: 0 } : { amount: 2 + j % 4, currency: 'USD' }
        };
        return { id: 'dev-ad-' + c + '-' + i + '-' + j, cropRef: crop.cropRef, varietyRef: crop.varietyRef, name: label(crop),
            type: j < 4 ? 'want' : 'offer', terms, index: j };
    });
    return { profile: { diagramId: 'dev-plot-' + c + '-' + i, communityId: community.id, name, grower, center, farm, gardens, ads }, chosen };
}

// Give old profiles the same stable IDs as a fresh population without rebuilding edited workspaces.
export function addPublicGardens(state) {
    if (state.publicGardens) return false;
    state.publicGardens = [];
    state.accessRequests = [];
    const count = state.communities.length;
    for (let k = 0; k < 100; k++) {
        const c = k % count, i = neighbors + 1 + Math.floor(k / count);
        const { profile } = gardenProfile(state, c, i, neighbors * count + k);
        for (const ad of profile.ads) ad.seeds = ad.type === 'want' ? 25 + (k + ad.index) % 30 : 20 + (ad.index % 5) * 15;
        state.publicGardens.push(profile);
        state.communities[c].gardenCount++;
    }
    return true;
}

export function createGardens(identityId, now) {
    const state = { identityId, generation: randomUUID(), created: now, ...definitions(), communities: [], projects: [], catalogues: [], preferences: F.receiving() };
    const year = new Date(now).getFullYear();
    for (const [c, [name, city, region, latitude, longitude, description]] of places.entries()) {
        const community = { id: 'dev-community-' + c, name, description, gardenCount: neighbors + 1, gardens: [], canAdminister: false,
            homeLocation: { name: city, region, country: 'US', latitude, longitude } };
        state.communities.push(community);
        for (let i = 0; i <= neighbors; i++) {
            const n = c * neighbors + i - 1;
            const { profile, chosen } = gardenProfile(state, c, i, n);
            const { diagramId, name: title, grower } = profile;
            const p = { ...profile, address: (12 + i * 3) + ' Market Lane, ' + city, revision: randomUUID(), workspace: W.empty(localScope) };
            const w = p.workspace;
            for (const season of [year, year + 1]) {
                w.plans[season] = { year: season, crops: chosen.slice(0, 8).map((crop, k) => ({
                    ...crop, id: 'crop-' + k, plantName: crop.name, method: 'direct_sow.field', methodId: 'direct_sow.field',
                    seedsReq: 30 + (k % 4) * 10, plantCount: 24 + (k % 4) * 8, germRate: .8, growthStageKey: 'mature',
                    sowDate: season + '-0' + (4 + k % 3) + '-15', yieldPerPlant: .5, unit: 'kg'
                })) };
            }
            w.seeds.items = chosen.map(({ cropRef, varietyRef }, j) => ({ cropRef, varietyRef, unit: 'seed', seedsPerUnit: 1,
                stockEntered: true, seeds: j < 4 ? 5 + i % 15 : 175 + (i * 13 + j * 29) % 155 }));
            state.projects.push(p);
            if (i && i <= 12) {
                const section = ['seeds', 'starters', 'irrigation'][(i - 1) % 3];
                const items = section === 'irrigation' ? ['Drip tape', 'Filter', 'Emitter'].map((name, j) =>
                    ({ id: 'part-' + j, name, sku: 'IR-' + j, unit: j ? 'each' : 'm', packQuantity: j ? 1 : 30, price: 4 + j })) :
                    state.crops.map((crop, j) => ({ id: 'product-' + j, name: label(crop), ref: crop.cropRef, varietyRef: crop.varietyRef, sku: 'G-' + (100 + j),
                        unit: section === 'seeds' ? 'seed' : 'plant', packQuantity: section === 'seeds' ? 50 : 6, price: 2 + ((i + j) % 6) * .5 }));
                state.catalogues.push(P.catalogue({ id: 'dev-supply-' + n, communityId: community.id, section, name: title + ' ' + section,
                    supplier: title, owner: grower.id, projectId: diagramId, scope: 'community', currency: 'USD', revision: 1, items }));
            }
        }
        const home = projectsOf(state, community.id)[0], supply = state.catalogues.filter(row => row.communityId === community.id).slice(0, 3);
        const procurement = home.workspace.procurement;
        procurement.adopted = supply;
        for (const cat of supply) procurement.defaults[cat.section] = [cat.id];
        procurement.orders = supply.map((cat, j) => ({ id: 'dev-order-' + c + '-' + j, supplier: cat.supplier, currency: 'USD',
            status: ['ordered', 'draft', 'received'][j], reference: 'PO-' + year + '-' + (21 + j), lines: [
                { id: 'line-0', product: cat.items[1], quantity: 2, allocations: [], catalogueId: cat.id, section: cat.section, received: j === 2 ? 2 : 0 }
            ] }));
        home.workspace = W.normalize(home.workspace);
    }
    addPublicGardens(state);
    return state;
}

export function metadata(state, p) {
    const joined = !!p.workspace;
    const members = [{ identityId: p.grower.id }];
    if (joined && p.grower.id !== state.identityId) members.push({ identityId: state.identityId });
    return { diagramId: p.diagramId, name: p.name, description: p.grower.name + ' · ' + p.ads.slice(0, 2).map(a => a.name).join(', '),
        members, userCount: members.length, moduleCities: [p.center], locationsComplete: true, gardenModuleCount: p.gardens.length, classification: 'shared',
        joined, available: joined, communityId: p.communityId,
        ...(joined ? { localOnly: true, source: 'library', path: p.diagramId + '.drawio' } : { catalogOnly: true, source: 'directory' }) };
}

const escape = value => String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function cell(id, parent, attrs, style, x, y, width, height, hidden = false) {
    const fields = Object.entries(attrs).map(([k, v]) => k + '="' + escape(v) + '"').join(' ');
    return '<object id="' + id + '" ' + fields + '><mxCell vertex="1" parent="' + parent + '" style="' + style + '"' + (hidden ? ' visible="0" connectable="0"' : '') +
        '><mxGeometry x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" as="geometry"/></mxCell></object>';
}
export function projectXml(state, p) {
    if (p.xml) {
        const doc = inspectDiagram(p.xml);
        doc.cells.find(c => c.node.hasAttribute(account)).node.setAttribute(account, JSON.stringify(p.workspace));
        return doc.document.serialize();
    }
    const plan = Object.values(p.workspace.plans)[0], tiles = [];
    for (const [index, g] of p.gardens.entries()) {
        tiles.push(cell(g.gardenId, '1', { label: g.name, garden_name: g.name, garden_module: 1, trellis_owner_user_id: W.LOCAL_OWNER,
            trellis_references_json: JSON.stringify(state.references), garden_city: p.center.name },
            'swimlane;startSize=42;rounded=1;fillColor=#355c47;fontColor=#ffffff;fontSize=17;swimlaneFillColor=#eef3e4;strokeColor=#355c47;', 42 + index * 430, 48, 404, 510));
        for (let j = 0; j < 4; j++) {
            const k = index * 4 + j, bed = 'bed-' + k, crop = plan?.crops[k];
            tiles.push(cell(bed, g.gardenId, { label: 'Bed ' + (k + 1), garden_bed: 1, bed_type: 'raised', user_bed_name: 'Bed ' + (k + 1) },
                'swimlane;startSize=24;rounded=1;fillColor=#e4ceb0;swimlaneFillColor=#f6eddb;strokeColor=#ab845c;', 20, 60 + j * 110, 364, 94));
            if (crop) tiles.push(cell('plant-' + k, bed, { label: label(crop) + '  × ' + crop.plantCount, plant_id: crop.plantId, plant_name: crop.name,
                variety_id: crop.varietyId, variety_name: crop.varietyName, method_id: crop.methodId, plant_count: crop.plantCount, sow_date: crop.sowDate, growth_stage_key: 'mature' },
                'rounded=1;strokeColor=#648459;fontSize=14;fillColor=' + ['#d2e9b4','#f6d1b7','#f5e2a4','#c8e5d1'][j] + ';', 12, 34, 340, 48));
        }
    }
    tiles.push(cell('workspace', '1', { [account]: JSON.stringify(p.workspace) }, 'shape=none;opacity=0;noLabel=1;locked=1;', 0,0,0,0,true));
    return '<mxfile><diagram name="Garden plan" id="site"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + tiles.join('') + '</root></mxGraphModel></diagram></mxfile>';
}
export function saveProject(p, input) {
    requireThat(input.revision === p.revision, 'Inventory or plans changed. Reopen the project before saving.');
    const doc = inspectDiagram(input.xml), records = doc.cells.filter(c => c.node.hasAttribute(account));
    requireThat(records.length === 1, 'Keep one owner workspace in this project.');
    const workspace = W.normalize(records[0].node.getAttribute(account), localScope);
    const modules = doc.cells.filter(c => c.node.getAttribute('garden_module') === '1' || c.node.getAttribute('trellis_garden_module') === '1');
    const gardens = modules.map(c => ({ gardenId: c.id, name: c.node.getAttribute('garden_name') || c.node.getAttribute('label') || c.id,
        pageId: doc.document.pages.find(page => page.doc === c.node.ownerDocument)?.container?.getAttribute('id') || '' }));
    requireThat(gardens.length, 'Keep at least one garden in this project.');
    const references = modules.map(c => c.node.getAttribute(R.ATTR)).filter(Boolean).map(raw => JSON.parse(raw));
    S.validateDefinitions(workspace.seeds.items, references);
    Object.assign(p, { workspace, gardens, references, xml: input.xml, revision: randomUUID() });
    p.documentRevision = p.revision;
    return { revision: p.revision };
}
