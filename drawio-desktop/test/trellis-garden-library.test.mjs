import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { readProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { readRegistrations } from './helpers/project-registry.mjs'; // NEW
import imageFixtures from './helpers/project-images.cjs'; // NEW
import { testHomeCity, testLicense } from './helpers/home-city.mjs'; // CHANGE
// NEW: Managed-library orchestration against the real file service and isolated REST transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createIdentityService } from '../src/main/trellis-identity-service.js';
import { createGardenLibraryService } from '../src/main/trellis-garden-library-service.js';
import { createSyncthingService, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { createReferenceSnapshots, projectReference } from '../src/main/trellis-reference-snapshots.js'; // NEW
import { inspectDiagram, diagramDocument, digest, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { createInventoryService } from '../src/main/trellis-inventory-service.js'; // NEW
import { referenceCore as references } from '../src/main/trellis-reference-database.js'; // NEW
async function fixture(t, options = {}) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-library-'));
    const binaries = path.join(root, 'binaries', 'win32-x64'); await fs.mkdir(binaries, { recursive: true });
    await fs.writeFile(path.join(binaries, 'syncthing.exe'), 'fake'); await fs.writeFile(path.join(binaries, 'manifest.json'), JSON.stringify({ version: '2.1.6', platform: 'win32', arch: 'x64', binarySha256: digest('fake') }));
    const services = new Map(), logs = [];
    async function makeTransport(identityId, profileRoot) {
        if (services.has(identityId)) return services.get(identityId);
        const profilePath = path.join(profileRoot, 'transport'); await fs.mkdir(path.join(profilePath, 'syncthing'), { recursive: true });
        await fs.writeFile(path.join(profilePath, 'syncthing', 'config.xml'), '<configuration version="37"/>');
        const canvasesRoot = path.join(root, 'gardens', identityId); // CHANGE
        await options.seedTransport?.({ identityId, profileRoot, profilePath, canvasesRoot }); // CHANGE: load production-format legacy fixtures before the first transport initialization.
        let config = { folders: [], devices: [], defaults: { folder: {}, device: {} }, options: {} }, child;
        const service = createSyncthingService({ ...options.transportOptions, profilePath, userDataPath: profileRoot, documentsPath: root, canvasesRoot, binaryRoot: path.dirname(binaries), platform: 'win32', arch: 'x64', setStartup: async () => {}, spawn() { child = new EventEmitter(); child.kill = () => child.emit('exit', 0); return child; }, fetch: async (url, args) => {
            const endpoint = new URL(url).pathname.slice(6); logs.push({ identityId, endpoint, method: args.method }); let result = {};
            if (endpoint === 'system/status') result = { myID: 'A'.repeat(56) + '-device' };
            else if (endpoint === 'config') { if (args.method === 'PUT') config = JSON.parse(args.body); else result = structuredClone(config); }
            else if (endpoint.startsWith('config/folders/') && args.method === 'DELETE') config.folders = config.folders.filter(folder => folder.id !== decodeURIComponent(endpoint.slice(15)));
            else if (endpoint === 'system/shutdown') child.emit('exit', 0);
            return { ok: true, text: async () => JSON.stringify(result) };
        } });
        services.set(identityId, service); return service;
    }
    const identities = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(root, 'identities'), transportFactory: makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // CHANGE: identities require a catalog home city.
    const legacyService = () => makeTransport('legacy', path.join(root, 'legacy'));
    const library = createGardenLibraryService({ identities, legacyService, ...options }); // CHANGE
    t.after(async () => { for (const service of services.values()) await service.stop(); await fs.rm(root, { recursive: true, force: true }); });
    await identities.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'library-password' }); // CHANGE: identities require a catalog home city.
    return { root, identities, library, logs, services, legacyService, makeTransport }; // CHANGE
}

test('closed library maps require the accepted identity, replica and worker without binding an editor',async t=>{
    let current;
    const f=await fixture(t,{transportOptions:{getIdentitySession:()=>current}});
    current=f.identities.session();
    const garden=await f.library.create({fullImage:imageFixtures.fullImage,name:'Idle garden'});
    const row=(await f.library.list({scope:'map'})).gardens.find(g=>g.path===garden.path);
    const state=await f.library.mapState(row,current);
    assert.ok(state.store.users.some(u=>u.portableIdentityId===current.identityId && u.id===row.workerId));
    await assert.rejects(f.library.mapState({...row,workerId:'other'},current));
    const old=current;
    current=null;
    await assert.rejects(f.library.mapState(row,old));
});

test('only a map listing returns authorized local garden points and revocation removes them', async t=>{
    const f=await fixture(t), garden=await f.library.create({fullImage:imageFixtures.fullImage,name:'Mapped garden'});
    const daemon=await f.identities.transport(f.identities.session().identityId);
    const state=inspectDiagram(await fs.readFile(garden.path,'utf8')),doc=state.document.pages[0].doc;
    for(const name of ['Herbs','Unplaced']) {
        const node=doc.createElement('object');
        node.setAttribute('id',name);node.setAttribute('garden_module','1');node.setAttribute('label',name);
        node.setAttribute('private_note','hidden');
        if(name==='Herbs') node.setAttribute('trellis_geographic_anchor',JSON.stringify({v:1,lat:42,lng:-73,bearing:34}));
        const cell=doc.createElement('mxCell');cell.setAttribute('parent','1');cell.setAttribute('vertex','1');
        node.appendChild(cell);doc.getElementsByTagName('root')[0].appendChild(node);
    }
    await fs.writeFile(garden.path,state.document.serialize());
    const list=async()=> (await f.library.list({scope:'map'})).gardens;
    assert.deepEqual((await list())[0].mapGardens,[{name:'Herbs',lat:42,lng:-73}]);
    const model=state.cells.find(cell=>cell.id==='Herbs')?.node || Array.from(doc.getElementsByTagName('object')).find(node=>node.getAttribute('id')==='Herbs');
    const cell=model.getElementsByTagName('mxCell')[0],geometry=doc.createElement('mxGeometry'),rect=doc.createElement('mxRectangle');
    cell.setAttribute('collapsed','1');
    geometry.setAttribute('width','80');geometry.setAttribute('height','35');
    rect.setAttribute('as','alternateBounds');rect.setAttribute('width','480');rect.setAttribute('height','640');
    cell.appendChild(geometry);geometry.appendChild(rect);
    await fs.writeFile(garden.path,state.document.serialize());
    const corners=globalThis.TrellisSpatial.corners({a:{lng:-73,lat:42,bearing:34},cell:{geometry:{width:480,height:640}}});
    assert.deepEqual((await list())[0].mapGardens,[{name:'Herbs',lat:42,lng:-73,corners}]);
    assert.equal((await f.library.list()).gardens[0].mapGardens,undefined);
    const original=daemon.listCanvases;
    daemon.listCanvases=async()=> (await original()).map(row=>({...row,pending:true}));
    assert.equal((await list())[0].mapGardens,undefined);
    daemon.listCanvases=async()=> (await original()).map(row=>({...row,revoked:true}));
    assert.deepEqual(await list(),[]);
});

test('library previews read saved visual cells without preparing projects or exposing private metadata', async t => { // NEW
    const f = await fixture(t), garden = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Preview garden' }), daemon = await f.identities.transport(f.identities.session().identityId); // NEW
    const state = inspectDiagram(await fs.readFile(garden.path, 'utf8')), doc = state.document.pages[0].doc, root = doc.getElementsByTagName('root')[0]; // NEW
    const object = doc.createElement('object'); object.setAttribute('id', 'preview-garden'); object.setAttribute('garden_module', '1'); object.setAttribute('label', 'Herb beds'); object.setAttribute('private_note', 'hidden'); // NEW
    const cell = doc.createElement('mxCell'); cell.setAttribute('parent', '1'); cell.setAttribute('vertex', '1'); object.appendChild(cell); root.appendChild(object); await fs.writeFile(garden.path, state.document.serialize()); // NEW
    daemon.prepareCanvas = async () => { throw Error('Previews must not prepare or download'); }; // NEW
    const result = await f.library.preview({ diagramId: garden.entry.diagramId, path: '/unrelated.drawio' }); assert.match(result.model, /Herb beds/); assert.doesNotMatch(result.model, /private_note|hidden|trellis_users_json/); // NEW
    const list = daemon.listCanvases; daemon.listCanvases = async () => (await list()).map(row => ({ ...row, revoked: true })); assert.equal((await f.library.preview({ diagramId: garden.entry.diagramId })).model, null); // NEW
    await f.identities.lock(); await assert.rejects(f.library.preview({ diagramId: garden.entry.diagramId }), /Log in/); // NEW
}); // NEW

test('standalone previews accept only configured-folder files and respect identity access', async t => { // NEW
    let localFolder; const f = await fixture(t, { getLocalFolder: () => localFolder }); localFolder = path.join(f.root, 'local'); await fs.mkdir(localFolder); // NEW
    const filename = path.join(localFolder, 'Herbs.drawio'), xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="bed" parent="1" value="Herbs" vertex="1"/></root></mxGraphModel>'; await fs.writeFile(filename, xml); // NEW
    assert.match((await f.library.preview({ path: filename })).model, /Herbs/); await assert.rejects(f.library.preview({ path: path.join(f.root, 'outside.drawio') }), /local library/); // NEW
    const blocked = xml.replace('id="0"', 'id="0" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;other&quot;,&quot;portableIdentityId&quot;:&quot;other&quot;}]}"'); await fs.writeFile(filename, blocked); assert.equal((await f.library.preview({ path: filename })).model, null); // NEW
}); // NEW

test('library descriptors use only index metadata during listing and retain full authority for opening', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ name: 'Index-only listing' }), daemon = await f.identities.transport(f.identities.session().identityId); // NEW
    const descriptor = daemon.libraryDescriptor; let listingReads = 0; // NEW
    daemon.libraryDescriptor = (shareId, options) => { assert.equal(options?.listing, true); listingReads++; return descriptor(shareId, options); }; // NEW
    const result = await f.library.list(); assert.equal(result.gardens.length, 1); assert.ok(listingReads > 0); // NEW
    const full = await descriptor(created.entry.shareId); assert.ok(full.coordination); assert.equal(full.members.length, 1); // NEW
    daemon.getRegistrationIssues = () => [{ shareId: created.entry.shareId, code: 'REGISTRATION_UNAVAILABLE', reason: 'One unavailable registration' }]; // NEW
    assert.deepEqual((await f.library.list()).errors, []); // NEW: project-level diagnostics cannot turn a successful listing into a section-wide failure.
}); // NEW

test('creation timing observers cannot fail creation or receive project payloads', async t => { // NEW
    const samples = [], f = await fixture(t, { onCreationTiming: sample => { samples.push(sample); throw new Error('Observer failure'); } }); // NEW
    const created = await f.library.create({ name: 'Diagnostic fixture' }); assert.ok(created.entry.diagramId); // NEW
    assert.equal(samples.at(-1).phase, 'catalog:ready'); // NEW
    for (const sample of samples) { assert.deepEqual(Object.keys(sample).sort(), ['elapsedMs', 'phase']); assert.ok(sample.elapsedMs >= 0); } // NEW
}); // NEW

test('new projects persist identity-bound members without project credentials', async t => { // CHANGE
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Identity member contract' }); // CHANGE
    const roster = inspectDiagram(await fs.readFile(created.path, 'utf8')).store; assert.equal(roster.users.length, 1); // CHANGE
    assert.equal(roster.users[0].portableIdentityId, f.identities.session().identityId); assert.equal(roster.users[0].admin, true); // CHANGE
    assert.equal(Object.hasOwn(roster.users[0], 'pinHash'), false); assert.equal(Object.hasOwn(roster.users[0], 'pinSalt'), false); // CHANGE
}); // CHANGE

test('selected garden preparation coalesces verification, reports failures, and permits retry', async t => { // NEW
    const f = await fixture(t), garden = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Selected garden' }), daemon = await f.identities.transport(f.identities.session().identityId); // NEW
    const prepare = daemon.prepareCanvas; let calls = 0; daemon.prepareCanvas = async input => { calls++; if (calls === 1) throw new Error('Retryable verification failure'); return prepare(input); }; // NEW
    await assert.rejects(f.library.prepareOpen({ path: garden.path }), /Retryable verification/); // NEW
    assert.equal((await f.library.prepareOpen({ path: garden.path })).path, garden.path); assert.equal(calls, 2); // NEW
    await f.identities.lock(); assert.equal((await f.library.prepareOpen({ path: path.join(f.root, 'standalone.drawio') })).ok, true); // CHANGE
}); // NEW

test('cached managed selections resolve the current path by ID and never fall through to standalone opening', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Cached filename' }), renamed = await f.library.rename({ diagramId: created.entry.diagramId, name: 'Current filename' }); // NEW
    const prepared = await f.library.prepareOpen({ diagramId: created.entry.diagramId, path: path.join(f.root, 'unrelated.drawio') }); // NEW
    assert.equal(prepared.ok, true); assert.equal(prepared.path, renamed.path); assert.equal(prepared.diagramId, created.entry.diagramId); assert.equal(prepared.managed, true); // NEW
    await assert.rejects(f.library.prepareOpen({ diagramId: 'missing-project', path: renamed.path }), /no longer available/); // NEW
    await f.identities.lock(); await assert.rejects(f.library.prepareOpen({ diagramId: created.entry.diagramId, path: renamed.path }), /Log in/); // NEW
    assert.equal((await f.library.prepareOpen({ path: path.join(f.root, 'standalone.drawio') })).ok, true); // NEW
}); // NEW

test('confirmed transport revocation is explicit even when connection state is syncing, while preparation failures remain errors', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Access changed' }), daemon = await f.identities.transport(f.identities.session().identityId); // NEW
    const list = daemon.listCanvases, prepare = daemon.prepareCanvas; let revoked = false, fail = false, preparations = 0; // NEW
    daemon.listCanvases = async () => (await list()).map(row => ({ ...row, revoked, state: 'syncing' })); // NEW
    daemon.prepareCanvas = async input => { preparations++; if (fail) throw new Error('Storage unavailable'); return prepare(input); }; // NEW
    revoked = true; const result = await f.library.list(); assert.equal(result.gardens.length, 0); assert.deepEqual(result.accessRemovedDiagramIds, [created.entry.diagramId]); // NEW
    assert.equal((await f.library.prepareOpen({ diagramId: created.entry.diagramId, path: created.path })).code, 'PROJECT_ACCESS_REMOVED'); assert.equal(preparations, 0); // NEW
    revoked = false; fail = true; await assert.rejects(f.library.prepareOpen({ diagramId: created.entry.diagramId, path: created.path }), /Storage unavailable/); // NEW
    assert.deepEqual((await f.library.list()).accessRemovedDiagramIds, []); // NEW
    daemon.prepareCanvas = async () => { revoked = true; throw new Error('Garden verification was canceled.'); }; // NEW
    assert.equal((await f.library.prepareOpen({ diagramId: created.entry.diagramId, path: created.path })).code, 'PROJECT_ACCESS_REMOVED'); // NEW
}); // NEW

/** Preserve the historical on-disk registration and ordinary XML while seeding an isolated profile. */ // CHANGE
async function seedOldLibrary({ identityId, profilePath, canvasesRoot }, options = {}) { // CHANGE
    const shareId = options.shareId || 'old-share', diagramId = options.diagramId || 'old-diagram', workerId = 'old-worker', folderPath = path.join(canvasesRoot, shareId); // CHANGE
    const record = { shareId, diagramId, folderId: (options.version === 2 ? 'trellis-v2-' : 'trellis-') + shareId, folderPath, diagramPath: path.join(folderPath, 'Old.drawio'), filename: 'Old.drawio', label: 'Retained garden', localRemoved: !!options.missing }; // CHANGE: v2 fixtures use their historical folder identifier.
    if (options.version !== undefined) record.protocolVersion = options.version; // CHANGE
    const store = JSON.stringify({ usersEnabled: true, users: [{ id: workerId, name: 'Alice', admin: true, portableIdentityId: identityId }], invites: [] }).replace(/"/g, '&quot;'); // CHANGE
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="' + diagramId + '" trellis_users_json="' + store + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // CHANGE
    await fs.mkdir(folderPath, { recursive: true }); if (!options.missing) await fs.writeFile(record.diagramPath, xml); // CHANGE
    await fs.writeFile(path.join(profilePath, 'canvases.json'), JSON.stringify([record])); // CHANGE
    return { record, xml, workerId }; // CHANGE
} // CHANGE

for (const version of [undefined, 1, 2]) test('old library protocol ' + version + ' stays hidden across reload and restart while its data and current projects remain intact', async t => { // CHANGE
    let old; const f = await fixture(t, { seedTransport: async paths => { old ||= await seedOldLibrary(paths, { version }); } }); // CHANGE: restarting the transport must read existing data without reseeding it.
    const identityId = f.identities.session().identityId; // CHANGE
    const entry = { name: 'Old signed name', diagramId: old.record.diagramId, shareId: old.record.shareId, workerId: old.workerId, ownerIdentityId: identityId }; // CHANGE
    if (version !== undefined) entry.protocolVersion = version; // CHANGE
    const record = await f.identities.signAction('garden-record', { entry }), directory = path.join(f.identities.metadataRoot(identityId), 'catalog'); // CHANGE
    await fs.mkdir(directory, { recursive: true }); await fs.writeFile(path.join(directory, record.payload.id + '.json'), JSON.stringify(record)); // CHANGE
    const retained = [['assets/retained.png', 'retained asset'], ['.trellis/history/snapshot.xml', old.xml], ['recovery/retained.drawio', old.xml]]; // CHANGE
    for (const [relative, contents] of retained) { const filename = path.join(old.record.folderPath, relative); await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, contents); } // CHANGE
    const before = f.logs.length, result = await f.library.list(); // CHANGE
    assert.equal(result.errors.length, 0); assert.deepEqual(result.gardens, []); assert.equal(f.logs.length, before); // CHANGE
    assert.deepEqual((await f.library.list({ diagramId: entry.diagramId })).gardens, []); // CHANGE: targeted reloads must also hide old catalog entries.
    assert.equal((await f.library.catalog(identityId)).length, 0); // CHANGE
    await f.library.processDownloads(identityId); assert.equal(f.logs.length, before); // CHANGE
    await assert.rejects(f.library.download({ diagramId: entry.diagramId }), /Sharing is disabled/); // CHANGE
    await assert.rejects(f.library.rename({ diagramId: entry.diagramId, name: 'Changed' }), /Sharing is disabled/); // CHANGE
    await assert.rejects(f.library.duplicate({ diagramId: entry.diagramId }), /Sharing is disabled/); // CHANGE
    const created = []; for (const name of ['New private', 'New shared', 'New community']) { const project = await f.library.create({ fullImage: imageFixtures.fullImage, name }); assert.equal(project.entry.protocolVersion, SYNC_PROTOCOL.garden); created.push(project.entry.diagramId); } // CHANGE
    assert.deepEqual((await f.library.list()).gardens.map(garden => garden.diagramId).sort(), created.sort()); // CHANGE
    await (await f.identities.transport(identityId)).stop(); f.services.delete(identityId); // CHANGE: recreate identity, transport and library services against the same on-disk profile.
    const restartedIdentities = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(f.root, 'identities'), transportFactory: f.makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // CHANGE
    await restartedIdentities.unlock({ identityId, password: 'library-password' }); // CHANGE
    const restartedLibrary = createGardenLibraryService({ identities: restartedIdentities, legacyService: f.legacyService }); // CHANGE
    const restarted = (await restartedLibrary.list()).gardens; assert.deepEqual(restarted.map(garden => garden.diagramId).sort(), created); assert.ok(restarted.every(garden => garden.available)); // CHANGE
    const saved = await readRegistrations(path.join(f.identities.identityRoot(identityId), 'transport', 'canvases.json')); // CHANGE
    assert.deepEqual(saved.find(item => item.shareId === old.record.shareId), old.record); assert.equal(await fs.readFile(old.record.diagramPath, 'utf8'), old.xml); // CHANGE
    for (const [relative, contents] of retained) assert.equal(await fs.readFile(path.join(old.record.folderPath, relative), 'utf8'), contents); // CHANGE
    assert.equal(await fs.readFile(path.join(directory, record.payload.id + '.json'), 'utf8'), JSON.stringify(record)); // CHANGE
}); // CHANGE

for (const version of [undefined, 1, 2]) test('old protocol ' + version + ' registrations without a catalog stay hidden whether available or missing', async t => { // CHANGE
    let old; const f = await fixture(t, { seedTransport: async paths => { old = await seedOldLibrary(paths, { version }); } }); // CHANGE
    const listed = await f.library.list(); assert.deepEqual(listed.gardens, []); assert.equal(listed.errors.length, 0); assert.equal(await fs.readFile(old.record.diagramPath, 'utf8'), old.xml); // CHANGE
    await fs.unlink(old.record.diagramPath); assert.equal((await f.library.list()).gardens.length, 0); // CHANGE
    const filename = path.join(f.identities.identityRoot(f.identities.session().identityId), 'transport', 'canvases.json'); // CHANGE
    assert.deepEqual(await readRegistrations(filename), [old.record]); // CHANGE
}); // CHANGE

test('application-wide old files stay hidden without scanning or enrolling them into the current identity transport', async t => { // CHANGE
    let old, scans = 0; const f = await fixture(t, { seedTransport: async paths => { if (paths.identityId === 'legacy') old = await seedOldLibrary(paths); }, listLegacyLocalCanvases: async () => { scans++; return (await (await f.legacyService()).listCanvases()).filter(item => item.localOnly); } }); // CHANGE
    await f.legacyService(); assert.deepEqual((await f.library.list()).gardens, []); assert.equal(scans, 0); // CHANGE
    const current = await f.identities.transport(f.identities.session().identityId); assert.equal((await current.listCanvases()).length, 0); // CHANGE
    assert.deepEqual((await f.library.list()).gardens, []); assert.equal(await fs.readFile(old.record.diagramPath, 'utf8'), old.xml); // CHANGE
    assert.deepEqual(await readRegistrations(path.join(f.root, 'legacy', 'transport', 'canvases.json')), [old.record]); // CHANGE
}); // CHANGE

test('a current catalog descriptor cannot expose an old local registration', async t => { // NEW
    let old; const f = await fixture(t, { seedTransport: async paths => { old = await seedOldLibrary(paths, { version: 2 }); } }); // NEW
    const identityId = f.identities.session().identityId, entry = { name: 'Old registration', diagramId: old.record.diagramId, shareId: old.record.shareId, workerId: old.workerId, ownerIdentityId: identityId, protocolVersion: 3 }; // NEW
    const record = await f.identities.signAction('garden-record', { entry }), directory = path.join(f.identities.metadataRoot(identityId), 'catalog'); // NEW
    await fs.mkdir(directory, { recursive: true }); await fs.writeFile(path.join(directory, record.payload.id + '.json'), JSON.stringify(record)); // NEW
    const result = await f.library.list(); assert.deepEqual(result.gardens, []); assert.equal(result.errors.length, 0); assert.equal(await fs.readFile(old.record.diagramPath, 'utf8'), old.xml); // NEW
}); // NEW

// A single-device coordinator can give up its own role only on an older
// owner-account project. Shared projects exercise this with two real peers
// in trellis-owner-workspace-runtime.test.mjs.
async function ownerAccountProject(t, fixture, name) {
    const daemon = await fixture.identities.transport(fixture.identities.session().identityId);
    const setup = daemon.setupCanvas;
    const replacement = t.mock.method(daemon, 'setupCanvas', (caller, input) => {
        const doc = inspectDiagram(input.xml);
        delete doc.store.projectOwnership;
        doc.cells.find(c => c.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(doc.store));
        return setup(caller,{ ...input, xml:doc.document.serialize() });
    });
    try { return await fixture.library.create({fullImage:imageFixtures.fullImage,name}); }
    finally { replacement.mock.restore(); }
}

/** Seed definitions through the format adapter, then save through the production signed coordinator. */ // CHANGE
async function saveProject(f, created, xml) { // NEW
    const parsed = inspectDiagram(xml); // CHANGE: fabricated gardens still use native reference definitions and the single project city.
    for (const cell of parsed.cells.filter(cell => cell.node.getAttribute('garden_module') === '1')) if (!cell.node.hasAttribute(references.ATTR)) cell.node.setAttribute(references.ATTR, JSON.stringify(references.newStore({}))); // CHANGE
    const cityId = parsed.cells.find(cell => cell.node.getAttribute('city_id'))?.node.getAttribute('city_id'), city = cityId ? (await f.library.cities()).cities.find(city => city.cityId === cityId) : null; // CHANGE
    if (city && !parsed.cells.some(cell => cell.node.hasAttribute('trellis_project_location_json'))) { // CHANGE
        const row = { city_id: city.cityId, city_name: city.name, region_name: city.region, country_name: city.country, latitude: city.latitude, longitude: city.longitude }; // CHANGE
        const store = references.capture({ schema: { Cities: { columns: Object.keys(row).map(name => ({ name, type: 'TEXT', pk: name === 'city_id' ? 1 : 0 })), pk: ['city_id'], foreignKeys: [] } }, tables: { Cities: [row] } }); // CHANGE
        parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_project_location_json', JSON.stringify(globalThis.TrellisProjectLocation.record(globalThis.TrellisProjectLocation.capture(cityId, store)))); // CHANGE
    } // CHANGE
    xml = parsed.document.serialize(); // CHANGE

    if (created.entry.protocolVersion === SYNC_PROTOCOL.garden && xml.includes('trellis_references_json')) xml = await createReferenceSnapshots({ canvas: { folderPath: path.dirname(created.path) }, writeImmutable }).compact(xml); // CHANGE: new-format fixtures publish dependencies before proposing their pointers.
    const service = await f.identities.transport(f.identities.session().identityId); // NEW
    service.setContext('fixture-save', { diagramPath: created.path, diagramId: created.entry.diagramId, userId: created.entry.workerId }); // NEW
    const result = await service.collaborationAction('fixture-save', { shareId: created.entry.shareId, kind: 'save', baseXml: await fs.readFile(created.path, 'utf8').catch(async error => { if (error.code !== 'ENOENT') throw error; await service.collaborationAction('fixture-save', { shareId: created.entry.shareId, kind: 'get' }); return fs.readFile(created.path, 'utf8'); }), xml }); // NEW
    assert.equal(result.ok, true, result.reason); // NEW
    const released = await service.collaborationAction('fixture-save', { shareId: created.entry.shareId, kind: 'release' }).catch(() => null); if (released) assert.equal(released.collaboration.holds.length, 0, JSON.stringify(released.collaboration)); // CHANGE
} // NEW

/** Opt-in real-service benchmark; count expensive work as well as elapsed time. */ // NEW
// Current history uses per-epoch files and bounded reads via fs.open. Keep legacy records visible too.
function observeJournalReads(t, onRead) {
    for (const method of ['open', 'readFile']) {
        const original = fs[method];
        t.mock.method(fs, method, function (file, ...args) {
            if (/[\\/]collaboration-v\d+[\\/](?:epochs|records)[\\/]/.test(String(file))) onRead(file);
            return original.call(this, file, ...args);
        });
    }
}

test('dialog listing benchmark reports cold warm and long-history work', { skip: !process.env.TRELLIS_DIALOG_BENCHMARK }, async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Benchmark garden' }), daemon = await f.identities.transport(f.identities.session().identityId); // NEW
    const counts = { reads: 0, writes: 0, historyReads: 0, registryScans: 0, naming: 0, verification: 0, namingMs: 0, verificationMs: 0 }; // NEW
    for (const [object, key, counter] of [[fs, 'readFile', 'reads'], [fs, 'writeFile', 'writes'], [daemon, 'listCanvases', 'registryScans'], [daemon, 'setProjectNaming', 'naming'], [f.identities, 'state', 'verification']]) { // NEW
        const original = object[key]; t.mock.method(object, key, async function(...args) { // NEW
            counts[counter]++;
            const start = performance.now(); try { return await original.apply(this, args); } finally { if (counter === 'naming' || counter === 'verification') counts[counter + 'Ms'] += performance.now() - start; } // NEW
        }); // NEW
    } // NEW
    observeJournalReads(t, () => counts.historyReads++);
    async function measure(label) { // NEW
        for (const key of Object.keys(counts)) counts[key] = 0; const start = performance.now(); const result = await f.library.list(); // NEW
        t.diagnostic(JSON.stringify({ label, milliseconds: +(performance.now() - start).toFixed(1), gardens: result.gardens.length, ...counts })); // NEW
        assert.equal(result.gardens.length, 1);
        assert.equal(counts.historyReads, 0, label);
    } // NEW
    await measure('cold'); await measure('warm'); // NEW
    for (let i = 0; i < 20; i++) await f.library.rename({ diagramId: created.entry.diagramId, name: 'History ' + i }); // NEW
    await measure('long-history'); // NEW
}); // NEW

test('listing batches trust and registry reads without journal replay or filesystem writes', async t => { // NEW
    const f = await fixture(t), first = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'One' }); await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Two' }); // NEW
    const daemon = await f.identities.transport(f.identities.session().identityId), list = daemon.listCanvases, state = f.identities.state; let scans = 0, trust = 0, journals = 0;
    t.mock.method(daemon, 'listCanvases', async (...args) => { scans++; return list(...args); }); // NEW
    t.mock.method(f.identities, 'state', async (...args) => { trust++; return state(...args); }); // NEW
    observeJournalReads(t, () => journals++);
    for (const [object, key] of [[daemon, 'setProjectNaming'], [fs, 'writeFile'], [fs, 'rename']]) t.mock.method(object, key, () => { throw new Error('Listing performed maintenance: ' + key); }); // NEW
    const result = await f.library.list(); assert.equal(result.gardens.length, 2); assert.ok(result.gardens.find(garden => garden.diagramId === first.entry.diagramId).canRename); // NEW
    assert.equal(scans, 1); assert.equal(trust, 1); assert.equal(journals, 0); t.mock.restoreAll(); // NEW
}); // NEW

test('a newer verified directory loss blocks an older local replica and a direct opening attempt', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Older local replica' }), session = f.identities.session(), daemon = await f.identities.transport(session.identityId); // NEW
    const accepted = daemon.libraryAccessEvidence({ shareId: created.entry.shareId, userId: created.entry.workerId }); assert.equal(accepted.accessible, true); // NEW
    await f.library.accessNotices.observe(session, [{ entityType: 'garden', entityId: created.entry.diagramId, accessible: false, evidence: { ...accepted.evidence, sequence: accepted.evidence.sequence + 1 }, display: { name: 'Older local replica', classification: 'shared', communityId: 'community', communityName: 'Original community' } }]); // NEW
    const listed = await f.library.list(); assert.equal(listed.gardens.length, 0); assert.ok(listed.accessRemovedDiagramIds.includes(created.entry.diagramId)); // NEW
    const opened = await f.library.prepareOpen({ diagramId: created.entry.diagramId }); assert.equal(opened.code, 'PROJECT_ACCESS_REMOVED'); assert.ok(opened.accessNotices.some(n => !n.restored)); // NEW
    await f.library.accessNotices.observe(session, [{ entityType: 'garden', entityId: created.entry.diagramId, accessible: true, evidence: { ...accepted.evidence, sequence: accepted.evidence.sequence + 2 }, display: { name: 'Older local replica', classification: 'shared' } }]); // NEW
    daemon.libraryAccessEvidence = () => ({ ...accepted, accessible: false, evidence: { ...accepted.evidence, sequence: accepted.evidence.sequence + 1 } }); // NEW
    const restored = await f.library.list(); assert.equal(restored.gardens.length, 1); assert.equal(restored.gardens[0].available, false); assert.equal(restored.gardens[0].state, 'not-downloaded'); assert.equal(restored.accessRemovedDiagramIds.length, 0); assert.equal(restored.accessNotices[0].restored, true); // NEW
}); // NEW

test('library reference proposals use the signed journal, correct page and identity-linked worker, with idempotent delivery', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Reference recipient' }), state = inspectDiagram(await fs.readFile(created.path, 'utf8')), page = state.document.pages[0], doc = page.doc; // NEW
    const store = references.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }); // NEW
    const object = doc.createElement('object'); object.setAttribute('id', 'recipient'); object.setAttribute('garden_module', '1'); object.setAttribute('label', 'Recipient'); object.setAttribute(references.ATTR, JSON.stringify(store)); // NEW
    const cell = doc.createElement('mxCell'); cell.setAttribute('vertex', '1'); cell.setAttribute('parent', '1'); object.appendChild(cell); doc.getElementsByTagName('root')[0].appendChild(object); await saveProject(f, created, state.document.serialize()); // NEW
    const listing = await f.library.referenceTemplates(), template = listing.templates.find(item => item.source.gardenId === 'recipient'); assert.ok(template); assert.equal(template.canPropose, true); // NEW
    assert.equal(template.projectName, 'Reference recipient');
    assert.equal(template.gardenName, 'Recipient');
    assert.equal(template.name, 'Reference recipient / Recipient');
    const [entity, rid] = Object.entries(store.manifests[store.current].heads)[0], old = store.revisions[rid], candidate = references.publish(store, [references.revision(entity, old.kind, { plant_name: 'Updated Basil' })]), proposal = references.proposal(store, candidate, 'source-worker', { diagramId: 'source-diagram' }, template.source); // NEW
    const input = { ...template.source, proposal }; assert.equal((await f.library.sendReferenceProposal(input)).ok, true); assert.equal((await f.library.sendReferenceProposal(input)).duplicate, true); // NEW
    await assert.rejects(f.library.sendReferenceProposal({ ...input, pageId: 'another-page' }), /Editing access/); // NEW
    const transport = await f.identities.transport(f.identities.session().identityId); transport.setContext('read-references', { diagramPath: created.path, diagramId: created.entry.diagramId, userId: created.entry.workerId }); // NEW
    const snapshot = await transport.collaborationAction('read-references', { shareId: created.entry.shareId, kind: 'get' }), saved = inspectDiagram(snapshot.xml).cells.find(cell => cell.id === 'recipient'), log = JSON.parse(saved.node.getAttribute(references.PROPOSALS)); transport.forgetContext('read-references'); // NEW
    assert.equal(log.requests.length, 1); assert.equal(log.requests[0].author, created.entry.workerId); assert.equal(log.requests[0].source.originalAuthor, 'source-worker'); assert.equal(references.externalReference(JSON.parse(saved.node.getAttribute(references.ATTR))), true); assert.equal(references.equal(await projectReference(saved.node.getAttribute(references.ATTR), path.dirname(created.path)), store), true); // CHANGE: definition identity survives the compact representation and proposal delivery.
}); // NEW
test('shared names and personal filenames preserve identity while suffixes stay outside shared descriptors', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Community/Garden' }), id = created.entry.diagramId; // NEW
    assert.equal(path.basename(created.path), 'Community-Garden.drawio'); assert.equal(created.entry.protocolVersion, SYNC_PROTOCOL.garden); // CHANGE
    const personalized = await f.library.setSuffix({ diagramId: id, suffix: 'Volunteer: west' }); // NEW
    assert.equal(personalized.name, 'Community/Garden - Volunteer: west'); assert.equal(personalized.filename, 'Community-Garden - Volunteer- west.drawio'); // NEW
    const service = await f.identities.transport(f.identities.session().identityId), descriptor = await service.libraryDescriptor(created.entry.shareId); // NEW
    assert.equal(descriptor.filename, 'Garden.drawio'); assert.ok(!JSON.stringify(descriptor).includes('Volunteer')); // NEW
    const before = await fs.readFile(personalized.path, 'utf8'); assert.ok(!before.includes('Volunteer')); assert.ok(before.includes(id)); // NEW
    await service.stop(); const renamed = await f.library.rename({ diagramId: id, name: 'New Garden' }); // NEW
    assert.equal(renamed.filename, 'New Garden - Volunteer- west.drawio'); assert.equal(renamed.suffix, 'Volunteer: west'); await assert.rejects(fs.access(personalized.path)); // NEW
    assert.equal((await f.library.list()).gardens[0].diagramId, id); assert.equal((await f.library.getEntry(id)).shareId, created.entry.shareId); // NEW
    const copy = await f.library.duplicate({ diagramId: id }); assert.equal(copy.entry.name, 'New Garden copy'); assert.notEqual(copy.entry.diagramId, id); // NEW
    const restoredController = createGardenLibraryService({ identities: f.identities, legacyService: f.legacyService }); // NEW
    assert.equal((await restoredController.list()).gardens.find(row => row.diagramId === id).suffix, 'Volunteer: west'); // NEW
    const cleared = await f.library.setSuffix({ diagramId: id, suffix: '' }); assert.equal(cleared.filename, 'New Garden.drawio'); // NEW
}); // NEW
for (const boundary of ['private read', 'destination setup']) test('project copy fences identity logout at ' + boundary, async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Private source' }), session = f.identities.session(), daemon = await f.identities.transport(session.identityId); // NEW
    const before = await daemon.listCanvases(); // NEW
    if (boundary === 'private read') { // NEW
        const read = daemon.workspaceAction.bind(daemon); // NEW
        t.mock.method(daemon, 'workspaceAction', async (...args) => { const result = await read(...args); await f.identities.lock(); return result; }); // NEW
    } else { // NEW
        const setup = daemon.setupCanvas.bind(daemon); // NEW
        t.mock.method(daemon, 'setupCanvas', async (...args) => { await f.identities.lock(); return setup(...args); }); // NEW
    } // NEW
    await assert.rejects(f.library.duplicate({ diagramId: created.entry.diagramId }), /active identity changed/); // NEW
    assert.deepEqual((await daemon.listCanvases()).map(canvas => canvas.shareId), before.map(canvas => canvas.shareId)); // NEW: no destination is accepted or registered under a stale identity.
    await f.identities.unlock({ identityId: session.identityId, password: 'library-password' }); // NEW
    assert.equal((await f.library.catalog(session.identityId)).length, 1); // NEW
}); // NEW

test('forged rename actor fields cannot elevate a regular identity-linked member', async t => { // NEW
    const f = await fixture(t), created = await ownerAccountProject(t, f, 'Protected'), state = inspectDiagram(await fs.readFile(created.path, 'utf8')); // NEW
    state.store.users[0].admin = false; state.store.users.push({ id: 'other-admin', portableIdentityId: 'identity-other-admin', admin: true }); // NEW
    for (const cell of state.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // CHANGE
    const document = state.document.pages[0].doc, module = document.createElement('object'), cell = document.createElement('mxCell'); module.setAttribute('id', 'accessible-garden'); module.setAttribute('trellis_owner_user_id', created.entry.workerId); module.setAttribute('garden_module', '1'); module.setAttribute('trellis_access_open', '1'); cell.setAttribute('parent', '1'); module.appendChild(cell); document.getElementsByTagName('root')[0].appendChild(module); // CHANGE: the disclosed creator owns the new scope; forged rename fields still confer no privilege.
    await saveProject(f, created, state.document.serialize()); // NEW
    await assert.rejects(f.library.rename({ diagramId: created.entry.diagramId, name: 'Forged', userId: 'other-admin', identityId: 'other' }), /administrator/); // NEW
    const personalized = await f.library.setSuffix({ diagramId: created.entry.diagramId, suffix: 'Gardener' }); assert.equal(personalized.projectName, 'Protected'); assert.equal(personalized.canRename, false); // NEW
}); // NEW
test('suffix metadata is signed, identity-isolated, and survives Trash and restore', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Identity garden' }), session = f.identities.session(); // NEW
    const result = await f.library.setSuffix({ diagramId: created.entry.diagramId, suffix: 'My role' }); // NEW
    const records = await f.library.verifiedRecords(session.identityId, path.join(f.identities.metadataRoot(session.identityId), 'project-suffixes')); // NEW
    assert.equal(records.at(-1).payload.suffix, 'My role'); // NEW
    await f.library.trash({ diagramId: created.entry.diagramId, confirm: true }); const trash = (await f.library.listTrash()).gardens[0]; // NEW
    await f.library.restore({ diagramId: created.entry.diagramId, trashId: trash.trashId }); const restored = (await f.library.list()).gardens[0]; // NEW
    assert.equal(restored.path, result.path); assert.equal(restored.suffix, 'My role'); // NEW
    await f.identities.lock(); await f.identities.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Other identity', password: 'other-identity-password' }); const other = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Identity garden' }); // NEW
    assert.equal((await f.library.list()).gardens[0].suffix, ''); assert.notEqual(other.path, restored.path); // NEW
}); // NEW
test('paired identity metadata carries suffix changes between controllers without changing the shared name', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Paired garden' }); // NEW
    await f.library.setSuffix({ diagramId: created.entry.diagramId, suffix: 'My role' }); // NEW
    const peer = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(f.root, 'naming-peer'), transportFactory: f.makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const request = await peer.createPairRequest({ deviceName: 'Naming peer' }), approved = await f.identities.approvePairRequest({ request: request.request }); // NEW
    await peer.importSetup({ setup: approved.setup, password: 'library-password' }); const identityId = f.identities.session().identityId; // NEW
    await peer.unlock({ identityId, password: 'library-password' }); await fs.cp(f.identities.metadataRoot(identityId), peer.metadataRoot(identityId), { recursive: true }); // NEW
    const peerLibrary = createGardenLibraryService({ identities: peer, legacyService: f.legacyService }); // NEW
    assert.equal((await peerLibrary.list()).gardens[0].suffix, 'My role'); // NEW
    await peerLibrary.setSuffix({ diagramId: created.entry.diagramId, suffix: 'Updated role' }); // NEW
    await fs.cp(peer.metadataRoot(identityId), f.identities.metadataRoot(identityId), { recursive: true }); // NEW
    const local = (await f.library.list()).gardens[0]; assert.equal(local.suffix, 'Updated role'); assert.equal(local.projectName, 'Paired garden'); assert.equal(local.filename, 'Paired garden - Updated role.drawio'); // NEW
}); // NEW

test('accepted identity device removal automatically retires garden access and fences enrollment even for gardens created later', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Device removal garden' }), identityId = f.identities.session().identityId, daemon = await f.identities.transport(identityId); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), sharingPublicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }), sharingDeviceId = Array(8).fill('BBBBBBB').join('-'); // NEW
    const peer = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(f.root, 'device-removal-peer'), transportFactory: async () => ({ getTransportIdentity: async () => ({ deviceId: sharingDeviceId, publicKey: sharingPublicKey }), configureIdentityMetadata: async () => ({ ok: true }), stop: async () => {} }), adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const request = await peer.createPairRequest({ deviceName: 'Device to retire' }); await f.identities.approvePairRequest({ request: request.request }); // NEW
    await daemon.approveLibraryDevice({ shareId: created.entry.shareId, userId: created.entry.workerId, deviceId: sharingDeviceId, publicKey: sharingPublicKey }); // NEW
    assert.ok((await daemon.libraryDescriptor(created.entry.shareId)).members.some(member => member.deviceId === sharingDeviceId)); // NEW
    await f.identities.removeDevice({ deviceId: request.request.payload.device.id }); const maintained = await f.library.processDownloads(identityId); // NEW
    assert.deepEqual(maintained.pendingDeviceRevocations, []); const descriptor = await daemon.libraryDescriptor(created.entry.shareId); assert.equal(descriptor.members.some(member => member.deviceId === sharingDeviceId), false); // NEW
    const proof = await daemon.communities.garden({ shareId: created.entry.shareId, identityId }); assert.equal(proof.proof.payload.members.some(member => member.devices.some(device => device.deviceId === sharingDeviceId)), false); // NEW
    await f.library.processDownloads(identityId); assert.equal((await daemon.libraryDescriptor(created.entry.shareId)).membershipVersion, descriptor.membershipVersion); // NEW
    const later = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Later garden' }); await f.library.processDownloads(identityId); // NEW
    await assert.rejects(daemon.approveLibraryDevice({ shareId: later.entry.shareId, userId: later.entry.workerId, deviceId: sharingDeviceId, publicKey: sharingPublicKey }), /was revoked/); // NEW
}); // NEW

test('library device cleanup uses bounded commands for a long accepted removal history without dropping later devices', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Long removal history' }), identityId = f.identities.session().identityId, daemon = await f.identities.transport(identityId), current = await f.identities.state(identityId), sharing = await daemon.getTransportIdentity(); // NEW
    const devices = Array.from({ length: 130 }, (_, index) => ({ id: 'personal-old-' + index, syncthingId: 'sharing-old-' + index, sharingPublicKey: sharing.publicKey })); // NEW
    const recorded = [...current.records, ...devices.flatMap((device, index) => [{ payload: { kind: 'add-device', id: 'enrollment-' + index, device } }, { payload: { kind: 'remove-device', id: 'removal-' + index, deviceId: device.id } }])]; // NEW
    t.mock.method(f.identities, 'state', async () => ({ ...current, records: recorded, revoked: devices.map(device => device.id) })); // NEW: exercise only maintenance batching; identity cryptographic acceptance has separate real pairing/removal coverage.
    const retire = daemon.retireLibraryDevices, sizes = []; t.mock.method(daemon, 'retireLibraryDevices', input => { sizes.push(input.revocations.length); return retire(input); }); // NEW
    assert.deepEqual((await f.library.processDownloads(identityId)).pendingDeviceRevocations, []); assert.deepEqual(sizes, [128, 2]); // NEW
    await assert.rejects(daemon.approveLibraryDevice({ shareId: created.entry.shareId, userId: created.entry.workerId, deviceId: devices.at(-1).syncthingId, publicKey: sharing.publicKey }), /was revoked/); // NEW
    const descriptor = await daemon.libraryDescriptor(created.entry.shareId); await readProjectAuthority(descriptor.coordination, descriptor, { repository: daemon.projectProofRepository(created.entry.shareId) }); assert.equal(projectAuthorityRecord(descriptor.coordination).payload.retiredMembers.filter(member => member.identityRevocation).length, 130); // NEW
}); // NEW
test('coordinator replacement retains the identity library worker and follows the new local project', async t => { // CHANGE
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Community' }); // NEW
    const service = await f.identities.transport(f.identities.session().identityId); // NEW
    service.setContext(10, { diagramPath: created.path, diagramId: created.entry.diagramId, userId: created.entry.workerId }); // NEW
    const replacement = await service.recovery(10, { shareId: created.entry.shareId }); // CHANGE
    assert.equal((await f.library.prepareOpen({ diagramId: created.entry.diagramId, path: created.path })).path, replacement.diagramPath); // NEW: opening follows the replacement before background catalog adoption.
    await f.library.processDownloads(f.identities.session().identityId); // CHANGE: replacement adoption is background maintenance.
    const row = (await f.library.list()).gardens.find(g => g.diagramId === created.entry.diagramId); // NEW
    assert.equal(row.path, replacement.diagramPath); assert.equal(row.workerId, created.entry.workerId); assert.equal(row.name, 'Community'); // NEW
    assert.equal((await f.library.getEntry(created.entry.diagramId)).shareId, replacement.shareId); // NEW
    assert.equal((await f.library.prepareOpen({ diagramId: created.entry.diagramId, path: created.path })).path, replacement.diagramPath); // NEW: a cached stable ID must follow coordinator replacement as well as a rename.
}); // NEW
test('creation, rename, duplication and local deletion retain stable catalog identities', async t => {
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Kitchen garden' });
    assert.equal((await f.library.list()).gardens[0].available, true);
    const renamed = await f.library.rename({ diagramId: created.entry.diagramId, name: 'Renamed' }); // CHANGE
    assert.equal(path.basename(renamed.path), 'Renamed.drawio'); assert.notEqual(renamed.path, created.path); created.path = renamed.path; // CHANGE
    const copy = await f.library.duplicate({ diagramId: created.entry.diagramId });
    assert.notEqual(copy.entry.diagramId, created.entry.diagramId); assert.notEqual(copy.entry.shareId, created.entry.shareId);
    await assert.rejects(f.library.removeLocal({ diagramId: created.entry.diagramId }), /Confirm/);
    await f.library.removeLocal({ diagramId: created.entry.diagramId, confirmLoss: true });
    await assert.rejects(fs.access(created.path));
    assert.equal((await f.library.list()).gardens.length, 2);
    assert.equal((await f.library.list()).gardens.find(g => g.diagramId === created.entry.diagramId).available, false);
    assert.equal(await fs.readFile(copy.path, 'utf8').then(() => true), true);
    assert.ok(f.logs.some(log => log.endpoint.startsWith('config/folders/') && log.method === 'DELETE'));
});
test('registry listing works stopped, and source changes/missing assets preserve the original', async t => {
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Garden' });
    const service = await f.identities.transport(f.identities.session().identityId); await service.stop();
    const before = f.logs.filter(log => log.endpoint === 'system/status').length;
    assert.equal((await service.listCanvases())[0].available, true);
    assert.equal(f.logs.filter(log => log.endpoint === 'system/status').length, before);
    const userId = created.entry.workerId, identityId = f.identities.session().identityId, diagramId = crypto.randomUUID();
    const source = path.join(f.root, 'original.drawio');
    const store = JSON.stringify({ usersEnabled: true, users: [{ id: userId, name: 'Alice', admin: true, portableIdentityId: identityId }] }).replace(/"/g, '&quot;');
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="' + diagramId + '" trellis_users_json="' + store + '"><mxCell parent="0"/></object><object id="asset"><mxCell parent="1" vertex="1" style="image=missing.png;"/></object></root></mxGraphModel>';
    await fs.writeFile(source, xml);
    await assert.rejects(f.library.importCurrent({ path: source, diagramId, userId }), /missing/);
    assert.equal(await fs.readFile(source, 'utf8'), xml);
    assert.equal((await f.library.list()).gardens.length, 1);
});

test('local listing is signed-out, direct-folder only, isolates bad diagrams and ignores conflict copies', async t => { // NEW
    let folder; // NEW
    const f = await fixture(t, { getLocalFolder: () => folder, setLocalFolder: value => { folder = value; } }); // NEW
    folder = path.join(f.root, 'local'); await fs.mkdir(path.join(folder, 'nested'), { recursive: true }); // NEW
    await fs.writeFile(path.join(folder, 'Valid.drawio'), '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'); // NEW
    await fs.writeFile(path.join(folder, 'Broken.drawio'), '<broken/>'); // NEW
    await fs.writeFile(path.join(folder, 'Valid.sync-conflict-copy.drawio'), '<broken/>'); // NEW
    await fs.writeFile(path.join(folder, 'nested', 'Hidden.drawio'), '<broken/>'); // NEW
    const identityId=f.identities.session().identityId; await f.identities.lock(); // CHANGE // NEW
    const local = await f.library.listLocal(); assert.deepEqual(local.gardens.map(garden => garden.name), ['Broken', 'Valid']); // NEW
    assert.equal(local.gardens[0].available, false); assert.equal(local.gardens[1].classification, 'private'); // NEW
    await assert.rejects(f.library.configureLocalFolder(path.join(folder,'nested')),/Log in/); await f.identities.unlock({identityId,password:'library-password'}); // NEW: changing a personal folder requires the authenticated owner.
    await f.library.configureLocalFolder(path.join(folder, 'nested')); assert.equal((await f.library.listLocal()).gardens[0].name, 'Hidden'); // NEW
}); // NEW
test('summaries reclassify joined users, persist locations, and retain details after local removal', async t => { // NEW
    const city = { city_id: 'city', city_name: 'Origin', latitude: 0, longitude: 0 }; // NEW
    const f = await fixture(t, { listCities: async () => [city] }), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Shared fixture' }); // NEW
    const parsed = inspectDiagram(await fs.readFile(created.path, 'utf8')); parsed.store.users.push({ id: 'joined', portableIdentityId: 'identity-joined', admin: true }); // NEW
    const document = parsed.document.pages[0].doc, root = document.getElementsByTagName('root')[0], module = document.createElement('object'), cell = document.createElement('mxCell'); // NEW
    module.setAttribute('id', 'garden'); module.setAttribute('garden_module', '1'); module.setAttribute('city_id', 'city'); cell.setAttribute('parent', '1'); cell.setAttribute('vertex', '1'); module.appendChild(cell); root.appendChild(module); // CHANGE: match production creator ownership.
    document.getElementsByTagName('object')[0].setAttribute('trellis_users_json', JSON.stringify(parsed.store)); await saveProject(f, created, parsed.document.serialize()); // NEW
    await f.library.setReferenceCity({ cityId: 'city' }); // NEW
    let project = (await f.library.list()).gardens[0]; assert.equal(project.classification, 'shared'); assert.equal(project.userCount, 2); assert.equal(project.distanceKm, 0); // NEW
    const acceptedXml = await fs.readFile(created.path, 'utf8'); await fs.unlink(created.path); project = (await f.library.list()).gardens[0]; // CHANGE // NEW
    assert.equal(project.classification, 'shared'); assert.equal(project.userCount, 2); assert.equal(project.metadataStale, true); assert.equal(project.moduleCities.length, 1); // NEW
    const current = inspectDiagram(acceptedXml); current.store.users[1].disabled = true; current.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(current.store)); await saveProject(f, created, current.document.serialize()); // CHANGE: retain the already accepted immutable reference and city snapshots. // NEW
    project = (await f.library.list()).gardens[0]; assert.equal(project.classification, 'private'); assert.equal(project.path, created.path); // NEW
}); // NEW
test('automatic currency follows home city changes and a signed override syncs privately across desktops', async t => {
    const cities = ['Canada','Japan','France'].map(country => ({ ...testHomeCity, country, cityId: country }));
    const f = await fixture(t, { listCities: async () => cities });
    const session = f.identities.session(), { identityId } = session;
    const set = override => f.library.setCurrencyPreference({ ...session, override });
    assert.equal((await f.library.getCurrencyPreference()).currency, null);
    await assert.rejects(set('ABC'), /Choose a currency/);
    await assert.rejects(f.library.setCurrencyPreference({ ...session, generation: -1, override: 'JPY' }), /identity changed/);
    for (const [cityId, expected] of [['Canada','CAD'], ['Japan','JPY']]) {
        await f.library.setReferenceCity({cityId});
        assert.equal((await f.library.getCurrencyPreference()).currency, expected);
    }
    await set('KWD');
    await f.library.setReferenceCity({cityId:'France'});
    const restarted = createIdentityService({listCities:async()=>cities, root:path.join(f.root,'identities'),
        transportFactory:f.makeTransport, adoptTransport:async()=>{}, protectPending:x=>x, unprotectPending:x=>x});
    await restarted.unlock({identityId, password:'library-password'});
    const restored = await createGardenLibraryService({identities:restarted}).getCurrencyPreference();
    await restarted.lock();
    assert.equal(restored.currency, 'KWD');
    assert.equal(restored.automatic, 'EUR');
    const peer = createIdentityService({listCities:async()=>cities, root:path.join(f.root,'currency-peer'),
        transportFactory:f.makeTransport, adoptTransport:async()=>{}, protectPending:x=>x, unprotectPending:x=>x});
    const {request} = await peer.createPairRequest({deviceName:'Laptop'});
    const {setup} = await f.identities.approvePairRequest({request});
    await peer.importSetup({setup,password:'library-password'});
    await peer.unlock({identityId,password:'library-password'});
    const local = f.identities.metadataRoot(identityId), remote = peer.metadataRoot(identityId);
    await fs.cp(local, remote, {recursive:true});
    const other = createGardenLibraryService({identities:peer});
    assert.equal((await other.getCurrencyPreference()).currency, 'KWD');
    await other.setCurrencyPreference({...peer.session(),override:null});
    const folder = path.join(local,'currency-preferences');
    await fs.cp(path.join(remote,'currency-preferences'), folder, {recursive:true});
    assert.equal((await f.library.getCurrencyPreference()).currency, 'EUR');
    const file = path.join(folder,(await fs.readdir(folder))[0]);
    const record = JSON.parse(await fs.readFile(file,'utf8'));
    record.payload.override = 'USD';
    await fs.writeFile(file, JSON.stringify(record));
    await assert.rejects(f.library.getCurrencyPreference(), /signature/);
});
test('reference cities are signed, persist across controller recreation, and reach a paired identity through metadata', async t => { // NEW
    const city = { city_id: 'city', city_name: 'Origin', latitude: 0, longitude: 0 }; // NEW
    const f = await fixture(t, { listCities: async () => [city] }); await f.library.setReferenceCity({ cityId: 'city' }); // NEW
    const peer = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(f.root, 'peer'), transportFactory: f.makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const request = await peer.createPairRequest({ deviceName: 'Peer' }), approved = await f.identities.approvePairRequest({ request: request.request }); // NEW
    await peer.importSetup({ setup: approved.setup, password: 'library-password' }); const identityId = f.identities.session().identityId; // NEW
    await peer.unlock({ identityId, password: 'library-password' }); // NEW
    await fs.cp(f.identities.metadataRoot(identityId), peer.metadataRoot(identityId), { recursive: true }); // NEW
    const peerLibrary = createGardenLibraryService({ identities: peer, legacyService: f.legacyService, listCities: async () => [city] }); // NEW
    assert.equal((await peerLibrary.getReferenceCity()).city.cityId, 'city'); // NEW
    await assert.rejects(peerLibrary.setReferenceCity({ cityId: 'missing' }), /usable coordinates/); // NEW
    await assert.rejects(peerLibrary.setReferenceCity({ cityId: null }), /home city/); assert.equal((await peerLibrary.getReferenceCity()).city.cityId, 'city'); // CHANGE // NEW
}); // NEW

test('signed project descriptors with unsupported protocols are isolated from valid library entries', async t => { // CHANGE
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Current project' }); // CHANGE
    const directory = path.join(f.identities.metadataRoot(f.identities.session().identityId), 'catalog'); // CHANGE
    for (const version of [undefined, 1, 2, 3, 5, 99]) { // CHANGE
        const entry = { ...created.entry, diagramId: 'unsupported-' + version, shareId: 'unsupported-' + version, protocolVersion: version }; // CHANGE
        if (version === undefined) delete entry.protocolVersion; // CHANGE: omitted wire fields must also be omitted before signing.
        const record = await f.identities.signAction('garden-record', { entry }); // CHANGE
        await fs.writeFile(path.join(directory, record.payload.id + '.json'), JSON.stringify(record)); // CHANGE
    } // CHANGE
    const result = await f.library.list(); assert.equal(result.gardens.length, 1); assert.equal(result.gardens[0].diagramId, created.entry.diagramId); assert.equal(result.errors.length, 2); // CHANGE: replaced proof contracts and unknown protocols are reported while their local bytes remain isolated.
    assert.equal((await f.library.getEntry(created.entry.diagramId)).diagramId, created.entry.diagramId); // CHANGE: old or future records for other projects cannot block a current project.
    await assert.rejects(f.library.getEntry('unsupported-1'), /Sharing is disabled/); await assert.rejects(f.library.getEntry('unsupported-99'), /Sharing is disabled/); // CHANGE
}); // CHANGE

test('an unverifiable catalog record cannot hide valid projects and strict mutation reads still reject it', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Valid project' }); // NEW
    const directory = path.join(f.identities.metadataRoot(f.identities.session().identityId), 'catalog'); // NEW
    await fs.writeFile(path.join(directory, 'tampered.json'), '{invalid'); // NEW
    const malformed = await f.identities.signAction('garden-record', { entry: { diagramId: 'missing-name', shareId: 'missing-name' } }); // NEW
    await fs.writeFile(path.join(directory, malformed.payload.id + '.json'), JSON.stringify(malformed)); // NEW
    const result = await f.library.list(); assert.equal(result.gardens[0].diagramId, created.entry.diagramId); assert.equal(result.errors.length, 2); // CHANGE // NEW
    await assert.rejects(f.library.catalog(f.identities.session().identityId)); // NEW
}); // NEW

test('signed location snapshots survive a missing city catalog and revoked project access removes the row', async t => { // NEW
    let catalog = [{ city_id: 'city', city_name: 'Known city', latitude: 0, longitude: 0 }]; // NEW
    const f = await fixture(t, { listCities: async () => catalog }), created = await ownerAccountProject(t, f, 'Cached geography'); // NEW
    const parsed = inspectDiagram(await fs.readFile(created.path, 'utf8')), document = parsed.document.pages[0].doc; // NEW
    const module = document.createElement('object'), cell = document.createElement('mxCell'); module.setAttribute('id', 'garden'); module.setAttribute('garden_module', '1'); module.setAttribute('city_id', 'city'); cell.setAttribute('parent', '1'); module.appendChild(cell); document.getElementsByTagName('root')[0].appendChild(module); // CHANGE
    const reference = await createReferenceSnapshots({ canvas: { folderPath: path.dirname(created.path) }, writeImmutable }).publish(references.newStore({})); module.setAttribute(references.ATTR, JSON.stringify(reference));
    module.setAttribute('trellis_owner_user_id', created.entry.workerId);
    await saveProject(f, created, parsed.document.serialize()); await f.library.setReferenceCity({ cityId: 'city' }); assert.equal((await f.library.list()).gardens[0].distanceKm, 0); // NEW
    catalog = []; const cached = (await f.library.list()).gardens[0]; assert.equal(cached.moduleCities[0].name, 'Known city'); assert.equal(cached.metadataStale, true); assert.equal(cached.distanceKm, 0); // NEW
    parsed.store.users[0].disabled = true; parsed.store.users.push({ id: 'replacement-admin', portableIdentityId: 'identity-replacement-admin', admin: true }); document.getElementsByTagName('object')[0].setAttribute('trellis_users_json', JSON.stringify(parsed.store)); await saveProject(f, created, parsed.document.serialize()); // NEW
    const removed = await f.library.list(); assert.equal(removed.gardens.length, 0); assert.deepEqual(removed.accessRemovedDiagramIds, [created.entry.diagramId]); // CHANGE
    const notice = removed.accessNotices.find(n => n.entityId === created.entry.diagramId); assert.ok(notice); assert.equal(notice.display.name, 'Cached geography'); assert.equal(notice.display.moduleCities[0].name, 'Known city'); assert.equal(notice.request, null); // NEW
    const restarted = createGardenLibraryService({ identities: f.identities, legacyService: f.legacyService, listCities: async () => catalog }); assert.equal((await restarted.list()).accessNotices.find(n => n.entityId === created.entry.diagramId).lossId, notice.lossId); // NEW
    await restarted.dismissAccessNotice(notice); assert.equal((await f.library.list()).accessNotices.find(n => n.entityId === created.entry.diagramId).dismissed, true); await fs.stat(created.path); // NEW
    assert.equal((await f.library.prepareOpen({ diagramId: created.entry.diagramId, path: created.path })).code, 'PROJECT_ACCESS_REMOVED'); // NEW
}); // NEW

test('starter completion survives later empty saves and verifies the registered saved project', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Starter lifecycle' }); // NEW
    assert.equal((await f.library.list()).gardens[0].starterPending, true); // NEW
    await assert.rejects(f.library.completeStarter({ path: created.path }), /Save the starter garden/); // NEW
    const xml = await fs.readFile(created.path, 'utf8'); // NEW
    await saveProject(f, created, xml.replace('</root>', '<object id="garden" garden_module="1"><mxCell parent="1" vertex="1"/></object></root>')); // CHANGE
    assert.equal((await f.library.list()).gardens[0].starterPending, true); // CHANGE: a saved starter still needs durable completion.
    const copy = path.join(f.root, 'copy.drawio'); await fs.copyFile(created.path, copy); // NEW
    await assert.rejects(f.library.completeStarter({ path: copy }), /registered garden project/); // NEW
    await f.library.completeStarter({ path: created.path }); assert.equal((await f.library.getEntry(created.entry.diagramId)).starterPending, false); // NEW
    const stale = await f.identities.signAction('garden-record', { entry: created.entry }); // CHANGE: another metadata writer started with the original entry.
    await fs.writeFile(path.join(f.identities.metadataRoot(created.entry.ownerIdentityId), 'catalog', stale.payload.id + '.json'), JSON.stringify(stale)); // CHANGE
    await saveProject(f, created, xml); assert.equal((await f.library.list()).gardens[0].starterPending, false); // NEW
    let folder = path.join(f.root, 'copies'); await fs.mkdir(folder); await fs.copyFile(created.path, path.join(folder, 'Copy.drawio')); // NEW
    const localLibrary = createGardenLibraryService({ identities: f.identities, legacyService: f.legacyService, getLocalFolder: () => folder }); // NEW
    assert.equal((await localLibrary.listLocal()).gardens[0].diagramId, created.entry.diagramId); // NEW
}); // NEW

/** Project retirement uses the real managed service and signed catalog. */ // NEW
test('Trash removes the row, cancels invitations, restores the same project, and supports a second deletion', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Retain me' }); // NEW
    let parsed = inspectDiagram(await fs.readFile(created.path, 'utf8')); // CHANGE
    const metadata = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node, document = metadata.ownerDocument; // CHANGE
    const garden = document.createElement('object'), model = document.createElement('mxCell'); // CHANGE: publish an existing invitation scope before proposing its roster/grant changes.
    garden.setAttribute('id', 'invitation-garden'); garden.setAttribute('garden_module', '1'); // CHANGE
    model.setAttribute('vertex', '1'); model.setAttribute('parent', metadata.getAttribute('id')); garden.appendChild(model); metadata.parentNode.appendChild(garden); // CHANGE
    await saveProject(f, created, parsed.document.serialize()); parsed = inspectDiagram(await fs.readFile(created.path, 'utf8')); // CHANGE
    const invite = { id: 'pending', status: 'pending', pendingUserId: 'invited', email: 'invited@example.test', createdBy: created.entry.workerId, createdAt: Date.now(), expiresAt: Date.now() + 86400000, scopeCellIds: ['invitation-garden'], preset: 'visitor', capabilities: [], codeSalt: 'fixture-salt', codeHash: 'f'.repeat(64) }; // CHANGE
    parsed.store.invites.push(invite); parsed.store.pendingUsers.push({ id: invite.pendingUserId, email: invite.email, invitedBy: invite.createdBy, invitedAt: invite.createdAt, disabled: false }); // CHANGE
    parsed.cells.find(cell => cell.id === 'invitation-garden').node.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: invite.pendingUserId, subjectType: 'user', preset: invite.preset, capabilities: [] }, { userId: created.entry.workerId, subjectType: 'user', preset: 'coordinator' }])); // CHANGE
    parsed.cells.find(cell => cell.id === 'invitation-garden').node.setAttribute('trellis_access_user_ids_json', JSON.stringify([invite.pendingUserId, created.entry.workerId])); // CHANGE: old direct-access mirrors must not retain the revoked pending account either.
    for (const cell of parsed.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); // NEW
    await saveProject(f, created, parsed.document.serialize()); // NEW
    await assert.rejects(f.library.trash({ diagramId: created.entry.diagramId }), /Confirm/); // NEW
    await f.library.trash({ diagramId: created.entry.diagramId, confirm: true }); // NEW
    assert.equal((await f.library.list()).gardens.length, 0); assert.equal(await fs.access(created.path).then(() => true, () => false), false, JSON.stringify(await f.library.listTrash())); // CHANGE
    await assert.rejects(f.library.download({ diagramId: created.entry.diagramId }), /retired/); // NEW
    await assert.rejects(f.library.rename({ diagramId: created.entry.diagramId, name: 'Resurrection' }), /retired/); // NEW
    const trash = (await f.library.listTrash()).gardens; assert.equal(trash.length, 1); // NEW
    await f.library.restore({ diagramId: created.entry.diagramId, trashId: trash[0].trashId }); // NEW
    assert.equal((await f.library.list()).gardens[0].diagramId, created.entry.diagramId); // NEW
    assert.equal(inspectDiagram(await fs.readFile(created.path, 'utf8')).store.invites[0].status, 'revoked'); // NEW
    const restored = inspectDiagram(await fs.readFile(created.path, 'utf8')); assert.equal(restored.store.pendingUsers.length, 0); assert.deepEqual(JSON.parse(restored.cells.find(cell => cell.id === 'invitation-garden').node.getAttribute('trellis_access_grants_json')), [{ userId: created.entry.workerId, subjectType: 'user', preset: 'coordinator' }]); // CHANGE: restoration retains the accepted revocation and unrelated access.
    assert.deepEqual(JSON.parse(restored.cells.find(cell => cell.id === 'invitation-garden').node.getAttribute('trellis_access_user_ids_json')), [created.entry.workerId]); // CHANGE
    await f.library.trash({ diagramId: created.entry.diagramId, confirm: true }); // NEW
    await assert.rejects(fs.access(created.path)); assert.equal((await f.library.listTrash()).gardens.length, 1); // NEW
}); // NEW

test('purge persists a terminal record and stale catalog/download records cannot resurrect the project', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Purge me' }), input = { diagramId: created.entry.diagramId, confirm: true }; // NEW
    await f.library.trash(input); const trash = (await f.library.listTrash()).gardens[0]; // NEW
    await f.library.purge({ ...input, trashId: trash.trashId }); // NEW
    assert.equal((await f.library.listTrash()).gardens.length, 0); assert.equal((await f.library.list()).gardens.length, 0); // NEW
    await f.library.processDownloads(f.identities.session().identityId); // NEW
    await assert.rejects(f.library.restore({ ...input, trashId: trash.trashId }), /Trash changed/); // NEW
    const service = await f.identities.transport(f.identities.session().identityId); // NEW
    await assert.rejects(service.registerLibraryDownload(created.entry), /Restore/); // NEW
    assert.equal((await f.library.catalog(f.identities.session().identityId)).length, 1); // NEW
}); // NEW

test('a project without a download can enter Trash and restore its unavailable library entry', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'No download' }); // NEW
    await f.library.removeLocal({ diagramId: created.entry.diagramId, confirmLoss: true }); // NEW
    await f.library.trash({ diagramId: created.entry.diagramId, confirm: true }); // NEW
    const trash = (await f.library.listTrash()).gardens[0]; assert.match(trash.reason, /unavailable|Waiting/); // NEW
    await f.library.restore({ diagramId: created.entry.diagramId, trashId: trash.trashId }); // NEW
    assert.equal((await f.library.list()).gardens[0].available, false); // NEW
}); // NEW

test('stale sole-user metadata cannot delete another member’s project', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Membership changed' }); // NEW
    assert.equal((await f.library.actions({ diagramId: created.entry.diagramId })).canDelete, true); // NEW: warm the dialog's eligibility read before membership changes.
    const parsed = inspectDiagram(await fs.readFile(created.path, 'utf8')); parsed.store.users.push({ id: 'other', portableIdentityId: 'identity-other', admin: true }); // NEW
    for (const cell of parsed.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); // NEW
    await saveProject(f, created, parsed.document.serialize()); // NEW
    await assert.rejects(f.library.trash({ diagramId: created.entry.diagramId, confirm: true }), /sole|Leave|connect|Coordinator transfer/i); // CHANGE: unavailable transfer still forbids deleting another member's project.
    assert.equal((await f.library.list()).gardens.length, 1); assert.equal((await f.library.listTrash()).gardens.length, 0); // NEW
}); // NEW

test('standalone Trash is signed-out, preserves neighboring assets, and never overwrites a restore collision', async t => { // NEW
    let folder; const f = await fixture(t, { getLocalFolder: () => folder }); // NEW
    folder = path.join(f.root, 'local-files'); await fs.mkdir(folder); // NEW
    const filename = path.join(folder, 'Local.drawio'); await fs.writeFile(filename, '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'); // NEW
    await fs.writeFile(path.join(folder, 'asset.png'), 'neighbor'); await f.identities.lock(); // NEW
    await f.library.trash({ source: 'local', path: filename, confirm: true }); // NEW
    assert.equal((await f.library.listLocal()).gardens.length, 0); assert.equal(await fs.readFile(path.join(folder, 'asset.png'), 'utf8'), 'neighbor'); // NEW
    const trash = (await f.library.listTrash()).gardens[0]; await fs.writeFile(filename, 'unrelated'); // NEW
    await assert.rejects(f.library.restore({ source: 'local', trashId: trash.trashId }), /already exists/); // NEW
    assert.equal(await fs.readFile(filename, 'utf8'), 'unrelated'); // NEW
    await f.library.restore({ source: 'local', trashId: trash.trashId, filename: 'Restored.drawio' }); // NEW
    assert.match(await fs.readFile(path.join(folder, 'Restored.drawio'), 'utf8'), /mxGraphModel/); // NEW
    await assert.rejects(f.library.trash({ source: 'local', path: path.join(f.root, 'outside.drawio'), confirm: true }), /configured/); // NEW
    assert.equal((await f.library.listTrash()).gardens.length, 0); // NEW
}); // NEW

test('paired lifecycle metadata converges and keeps late catalog updates out of the active list', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Paired deletion' }); // NEW
    const peer = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(f.root, 'peer-trash'), transportFactory: f.makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const request = await peer.createPairRequest({ deviceName: 'Peer' }), approved = await f.identities.approvePairRequest({ request: request.request }); // NEW
    await peer.importSetup({ setup: approved.setup, password: 'library-password' }); const identityId = f.identities.session().identityId; await peer.unlock({ identityId, password: 'library-password' }); // NEW
    await f.library.trash({ diagramId: created.entry.diagramId, confirm: true }); // NEW
    await fs.cp(f.identities.metadataRoot(identityId), peer.metadataRoot(identityId), { recursive: true }); // NEW
    const peerLibrary = createGardenLibraryService({ identities: peer, legacyService: f.legacyService, getTrashRoot: () => path.join(f.root, 'unused-trash') }); // NEW
    assert.equal((await peerLibrary.list()).gardens.length, 0); const trash = (await peerLibrary.listTrash()).gardens[0]; // NEW
    await peerLibrary.restore({ diagramId: created.entry.diagramId, trashId: trash.trashId }); // NEW
    await fs.cp(peer.metadataRoot(identityId), f.identities.metadataRoot(identityId), { recursive: true }); // NEW
    assert.equal((await f.library.list()).gardens[0].diagramId, created.entry.diagramId); // NEW
}); // NEW

test('Home inventories use authenticated accepted saves, reject stale stock, and copies retain definitions without balances', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Inventory garden' }), document = inspectDiagram(await fs.readFile(created.path, 'utf8')).document, page = document.pages[0]; // NEW
    let store = references.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }); // NEW
    store = references.putCatalogBatch(store, { equipment_inventory_json: { version: 1, items: [{ id: 'rake', name: 'Rake' }] }, task_type_registry_json: { version: 1, items: [] }, equipment_capability_registry_json: { version: 1, items: [] } }); // NEW
    const cropRef = Object.entries(store.bindings).find(([, row]) => row.table === 'Plants')[0], S = globalThis.TrellisSeedsCore; // NEW
    const node = page.doc.createElement('object'), modelCell = page.doc.createElement('mxCell'); modelCell.setAttribute('vertex', '1'); modelCell.setAttribute('parent', '1'); node.appendChild(modelCell); // NEW
    const initial = S.normalize({ version: 1, initialized: false, items: [{ cropRef, seeds: 100, unit: 'packet', seedsPerUnit: 25 }] }); // NEW
    for (const [key, value] of Object.entries({ id: 'inventory-garden', garden_module: '1', [references.ATTR]: store })) node.setAttribute(key, typeof value === 'object' ? JSON.stringify(value) : value); // CHANGE: public XML contains definitions; owner balances and plans use their authenticated facade.
    page.doc.getElementsByTagName('root')[0].appendChild(node); await saveProject(f, created, document.serialize()); // NEW
    const service = createInventoryService({ identities: f.identities, library: f.library }), garden = { diagramId: created.entry.diagramId, pageId: page.container.getAttribute('id'), gardenId: 'inventory-garden' }; // NEW
    await service.saveSeeds({ garden, baseRevision: (await service.read({ garden })).revision, items: initial.items }); // NEW
    await service.savePlan({ garden, baseRevision: (await service.read({ garden })).revision, kind: 'plan.publish', year: 2026, plan: { year: 2026, crops: [{ plantId: '1', cropRef, seedsReq: 50, germRate: 1 }] } }); // NEW
    await service.saveEquipment({ garden, baseRevision: (await service.read({ garden })).revision, catalogs: { equipment_inventory_json: { version: 1, items: [{ id: 'rake', name: 'Rake', status: 'owned' }] } } }); // CHANGE: operational edits preserve the accepted definition.
    assert.equal((await service.list()).gardens[0].gardenId, garden.gardenId); // NEW
    const first = await service.read({ garden }); assert.equal(first.seeds.items[0].seeds, 100); assert.equal(first.availability[0].available, 50); assert.equal(first.canTrade, true); // NEW
    await service.saveSeeds({ garden, baseRevision: first.revision, items: [{ ...first.seeds.items[0], seeds: 30 }], actorIdentityId: 'forged-actor' }); // CHANGE
    const saved = await service.read({ garden }); assert.equal(saved.seeds.items[0].seeds, 30); assert.equal(saved.availability[0].shortage, 20); // NEW
    await assert.rejects(service.saveSeeds({ garden, baseRevision: first.revision, items: first.seeds.items }), /changed/); // CHANGE
    await assert.rejects(async () => service.saveEquipment({ garden, catalogs: { plan_year_json: {} } }), /Unsupported/); // CHANGE: the argument guard rejects synchronously before accepted submission.
    await assert.rejects(service.saveEquipment({ garden, baseRevision: saved.revision, catalogs: { equipment_inventory_json: { version: 1, items: [{ id: 'rake', name: 'New rake name', status: 'rented' }] } } }), /Accept new or changed equipment definitions/); // NEW
    await service.saveEquipment({ garden, baseRevision: saved.revision, catalogs: { equipment_inventory_json: { version: 1, items: [{ id: 'rake', name: 'Rake', status: 'rented' }] } } }); // CHANGE
    const latest = await service.read({ garden }); assert.equal(latest.equipment.items[0].name, 'Rake', 'definitions still require reference review'); assert.equal(latest.equipment.items[0].status, 'rented'); // NEW
    await assert.rejects(service.read({ garden: { ...garden, pageId: 'other' } }), /missing or ambiguous/); // NEW
    const catalogs = {equipment_inventory_json: {version: 1, items: [{id: 'broom', name: 'Broom', status: 'wishlist', notes: 'Private storage', maintenanceCost: 20, replacementCost: 60}]}};
    const batch = {garden, catalogs, baseRevision: latest.revision, manifest: latest.references.current};
    await assert.rejects(service.approveEquipment({...batch, manifest: 'stale'}), /changed/);
    await service.approveEquipment(batch);
    const approved = await service.read({garden});
    assert.deepEqual(references.catalog(approved.references, 'equipment_inventory_json').items, [{id:'broom',name:'Broom'}, {id:'rake',name:'Rake'}]);
    assert.equal(approved.equipment.items[0].id, 'rake');
    await service.saveEquipment({...batch, baseRevision: approved.revision});
    assert.equal((await service.read({garden})).equipment.items[0].notes, 'Private storage');
    assert.ok(!(await fs.readFile(created.path, 'utf8')).includes('Private storage'));
    const copied = await f.library.duplicate({ diagramId: created.entry.diagramId }), copyXml = inspectDiagram(await fs.readFile(copied.path, 'utf8')); // NEW
    const copiedGarden = (await service.list()).gardens.find(row => row.diagramId === copied.entry.diagramId), copiedAccount = await service.read({ garden: copiedGarden }); // NEW
    assert.equal(copyXml.cells.some(cell => cell.node.hasAttribute(S.ATTR) || cell.node.hasAttribute('trellis_owner_workspaces_json')), false); // NEW: managed copies never expose the transient private import payload.
    assert.equal(copiedAccount.seeds.items[0].seeds, 0); assert.equal(copiedAccount.seeds.items[0].seedsPerUnit, 25); assert.deepEqual(copiedAccount.seeds.usage, {}); assert.deepEqual(copiedAccount.equipment.items.filter(item => item.status), []); // CHANGE
    assert.equal((await service.read({ garden })).seeds.items[0].seeds, 30, 'copying preserves the original garden'); // NEW
    const legacy = inspectDiagram(await fs.readFile(created.path, 'utf8')); // NEW
    legacy.cells.find(cell => cell.id === garden.gardenId).node.setAttribute('plan_year_json', JSON.stringify({ 2026: { year: 2026, crops: [{ plantId: 'unmapped', seedsReq: 10 }] } })); // NEW
    await assert.rejects(saveProject(f, created, legacy.document.serialize()), /private accepted workspace records/); const unchanged = await service.read({ garden }); // CHANGE: a public graph edit cannot replace an accepted private plan.
    assert.equal(unchanged.protectionKnown, true); assert.equal(unchanged.availability[0].shortage, 20); assert.equal(unchanged.seeds.items[0].seeds, 30); // CHANGE
}); // NEW

test('authenticated CSA previews select older saved plans and bind recalculation to accepted planting revisions', async t => { // NEW
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Saved CSA source' }), parsed = inspectDiagram(await fs.readFile(created.path, 'utf8')), page = parsed.document.pages[0]; // NEW
    const store = references.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }), cropRef = Object.keys(store.bindings)[0]; // NEW
    const plan = { year: 2024, weekStartDow: 1, crops: [{ id: 'basil', plantId: '1', cropRef, kgPerPlant: 1, seedsReq: 20, shelfLifeDays: 0, packages: [{ unit: 'kg', baseType: 'kg', baseQty: 1 }] }], demandChannels: [], demands: [], csa: { enabled: true, boxesPerWeek: 10, start: '2024-06-03', end: '2024-06-09', components: [{ cropId: 'basil', qty: 1, unit: 'kg' }] } }; // NEW
    function addCell(id, parent, attrs) { const node = page.doc.createElement('object'), model = page.doc.createElement('mxCell'); model.setAttribute('vertex', '1'); model.setAttribute('parent', parent); node.appendChild(model); for (const [name, value] of Object.entries({ id, ...attrs })) node.setAttribute(name, typeof value === 'object' ? JSON.stringify(value) : value); page.doc.getElementsByTagName('root')[0].appendChild(node); } // NEW
    addCell('csa-source', '1', { garden_module: '1', [references.ATTR]: store }); // CHANGE
    addCell('saved-planting', 'csa-source', { tiler_group: '1', trellis_owner_user_id: created.entry.workerId, plant_id: '1', plant_count: '14', season_start_year: '2024', harvest_start: '2024-06-03', harvest_end: '2024-06-09' }); // NEW
    await saveProject(f, created, parsed.document.serialize()); // NEW
    const service = createInventoryService({ identities: f.identities, library: f.library }), garden = { diagramId: created.entry.diagramId, pageId: page.container.getAttribute('id'), gardenId: 'csa-source' }; // NEW
    await service.savePlan({ garden, baseRevision: (await service.read({ garden })).revision, kind: 'plan.publish', year: 2024, plan }); // NEW
    await service.savePlan({ garden, baseRevision: (await service.read({ garden })).revision, kind: 'plan.draft', year: 2024, plan: { ...plan, csa: { enabled: false } } }); // NEW: the preview must select the saved plan despite a newer private draft.
    const preview = await service.csaPreview({ garden, year: 2024, sourceRevision: 'forged', distributions: { '2024-06-03': 9000 } }); // NEW
    assert.equal(preview.year, 2024); assert.equal(preview.capacity, 10); assert.equal(preview.components[0].qty, 1); assert.notEqual(preview.sourceRevision, 'forged'); assert.ok(preview.sourcePosition.sequence > 0); // NEW
    const program = { garden, year: 2024, start: '2024-06-03', end: '2024-06-09', weekday: 1, timeZone: 'America/Los_Angeles', components: preview.components }; // NEW
    const before = await service.projectCsa(program, Date.parse('2024-01-01T00:00:00Z')); assert.equal(before.supplyByDate['2024-06-03'].basil, 10); // NEW
    const next = inspectDiagram(await fs.readFile(created.path, 'utf8')); next.cells.find(cell => cell.id === 'saved-planting').node.setAttribute('plant_count', '7'); await saveProject(f, created, next.document.serialize()); // NEW
    const after = await service.projectCsa(program, Date.parse('2024-01-01T00:00:00Z')); assert.equal(after.supplyByDate['2024-06-03'].basil, 7); assert.notEqual(after.sourceRevision, before.sourceRevision); // NEW
    await assert.rejects(service.csaPreview({ garden, year: 2026 }), /Save a valid yearly plan/); await f.identities.lock(); await assert.rejects(service.csaPreview({ garden, year: 2024 }), /Log in/); // NEW
}); // NEW

test('standalone import rebinds the verified owner before authorization and encrypts the existing local workspace', async t => { // NEW
    const f = await fixture(t), W = globalThis.TrellisOwnerWorkspaceCore, identityId = f.identities.session().identityId; // NEW
    const definitions = references.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }), cropRef = Object.keys(definitions.bindings)[0]; // NEW
    const parsed = inspectDiagram('<mxGraphModel><root><mxCell id="0"/><object id="1"><mxCell parent="0"/></object><object id="local-garden" garden_module="1" trellis_owner_user_id="standalone-owner"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'), value = W.empty({ projectId: 'standalone-project', ownerIdentityId: W.LOCAL_OWNER }); // NEW
    value.seeds.items = [{ cropRef, seeds: 41, unit: 'seed', seedsPerUnit: 1 }];parsed.cells.find(cell => cell.id === '1').node.setAttribute('trellis_owner_workspaces_json', JSON.stringify(value));parsed.cells.find(cell => cell.id === 'local-garden').node.setAttribute(references.ATTR, JSON.stringify(definitions)); // NEW
    const filename = path.join(f.root, 'Standalone.drawio');await fs.writeFile(filename, parsed.document.serialize());const imported = await f.library.importCurrent({ path: filename }); // NEW
    assert.equal(imported.entry.ownerIdentityId, identityId);const service = createInventoryService({ identities: f.identities, library: f.library }), garden = (await service.list()).gardens.find(row => row.diagramId === imported.entry.diagramId);assert.equal((await service.read({ garden })).seeds.items[0].seeds, 41); // NEW
    const accepted = inspectDiagram(await fs.readFile(imported.path, 'utf8'));assert.equal(accepted.store.projectOwnership, 1); assert.ok(!accepted.cells.find(cell => cell.id === 'local-garden').node.hasAttribute('trellis_owner_user_id'));assert.equal(accepted.cells.some(cell => cell.node.hasAttribute('trellis_owner_workspaces_json') || cell.node.hasAttribute('trellis_seeds_json')), false); // NEW
}); // NEW

test('preparation observers share work, receive its latest progress, and detach independently', async t => { // NEW
    const f = await fixture(t), garden = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Progress garden' }), daemon = await f.identities.transport(f.identities.session().identityId); // NEW
    const first = [], second = [], controller = new AbortController(); let b, c; // CHANGE
    const a = daemon.prepareCanvas({ shareId: garden.entry.shareId, onProgress: value => { // CHANGE
        first.push(value); controller.abort(); // CHANGE
        b = daemon.prepareCanvas({ shareId: garden.entry.shareId, onProgress: item => second.push(item) }); // CHANGE
        c = daemon.prepareCanvas({ shareId: garden.entry.shareId, onProgress() { throw new Error('Observer failure'); } }); // CHANGE
    }, signal: controller.signal }); // CHANGE
    await a; assert.equal(first.length, 1); assert.deepEqual(second[0], first[0]); // CHANGE
    assert.equal((await b).path, garden.path); assert.equal((await c).path, garden.path); assert.ok(second.length > 1); // CHANGE
}); // NEW

test('opening a retained previous filename prepares the current registered projection', async t => { // CHANGE
    const f = await fixture(t), created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Before rename' }); // CHANGE
    const renamed = await f.library.rename({ diagramId: created.entry.diagramId, name: 'After rename' }); // CHANGE
    assert.notEqual(renamed.path, created.path); assert.equal((await f.library.prepareOpen({ path: created.path })).path, renamed.path); // CHANGE
}); // CHANGE
/** Native recipe browsing exposes accepted local sources only and never trusts renderer paths. */ // CHANGE
test('recipe sources include readable standalone projects and recheck access and revisions on load', async t => { // CHANGE
    let localFolder = ''; const f = await fixture(t, { getLocalFolder: () => localFolder }); localFolder = path.join(f.root, 'recipe-projects'); await fs.mkdir(localFolder); // CHANGE
    const table = { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] }; // CHANGE
    const base = references.capture({ schema: { Plants: table }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }), recipe = { id: 'basil-care', name: 'Basil care', plantId: 1, plantName: 'Basil', methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: { version: 2, rules: [] } }; // CHANGE
    const store = references.putCatalog(base, 'task_recipe_library_json', { version: 1, items: [recipe] }), escape = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); // CHANGE
    const file = path.join(localFolder, 'Local herbs.drawio'), xml = (value, users = { usersEnabled: false, users: [] }) => '<mxGraphModel><root><mxCell id="0" trellis_users_json="' + escape(JSON.stringify(users)) + '"/><mxCell id="1" parent="0"/><object id="herbs" garden_module="1" garden_name="Herb Garden" ' + references.ATTR + '="' + escape(JSON.stringify(value)) + '"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // CHANGE
    await fs.writeFile(file, xml(store)); const listed = await f.library.recipeSources(); assert.equal(listed.sources.length, 1); const entry = listed.sources[0]; assert.equal(entry.projectName, 'Local herbs'); assert.equal(entry.recipes[0].name, recipe.name); assert.equal(entry.store, undefined); assert.ok(!JSON.stringify(entry).includes(localFolder)); // CHANGE
    const loaded = await f.library.recipeSource(entry.source); assert.equal(loaded.store.current, store.current); assert.equal(references.catalog(loaded.store, 'task_recipe_library_json').items[0].id, recipe.id); // CHANGE
    await assert.rejects(f.library.recipeSource({ ...entry.source, projectKey: 'unregistered-path', path: file }), /locally available|readable/); // CHANGE
    await fs.writeFile(file, xml(references.template(store))); await assert.rejects(f.library.recipeSource(entry.source), /changed/); // CHANGE
    await fs.writeFile(file, xml(store, { usersEnabled: true, users: [{ id: 'somebody-else', portableIdentityId: 'another-identity' }] })); assert.equal((await f.library.recipeSources()).sources.length, 0); await assert.rejects(f.library.recipeSource(entry.source), /readable/); // CHANGE
    const member = { id: 'team-member', portableIdentityId: f.identities.session().identityId }, grant = escape(JSON.stringify([{ subjectType: 'team', teamId: 'garden-crew', preset: 'viewer', capabilities: [] }])); // CHANGE
    const teamXml = xml(store, { usersEnabled: true, users: [member] }).replace('garden_name="Herb Garden"', 'garden_name="Herb Garden" trellis_access_grants_json="' + grant + '"').replace('</root>', '<object id="crew" trellis_team_section="1" trellis_team_id="garden-crew"><mxCell vertex="1" parent="1"/></object><object id="member-role" role_card="1" trellis_role_user_id="team-member"><mxCell vertex="1" parent="crew"/></object><object id="hidden-garden" garden_module="1" garden_name="Hidden Garden" ' + references.ATTR + '="' + escape(JSON.stringify(store)) + '"><mxCell vertex="1" parent="1"/></object></root>'); // CHANGE
    await fs.writeFile(file, teamXml); const teamSources = await f.library.recipeSources(); assert.deepEqual(teamSources.sources.map(source => source.source.gardenId), ['herbs']); assert.equal((await f.library.recipeSource(teamSources.sources[0].source)).store.current, store.current); // CHANGE
    await fs.writeFile(file, teamXml.replace('trellis_team_section="1"', 'trellis_team_section="1" trellis_team_archived="1"')); assert.equal((await f.library.recipeSources()).sources.length, 0); await assert.rejects(f.library.recipeSource(teamSources.sources[0].source), /readable/); // CHANGE
    await fs.writeFile(file, xml(store)); await f.identities.lock(); assert.equal((await f.library.recipeSources()).sources.length, 1); // CHANGE: userless local projects remain usable while signed out.
}); // CHANGE


test('project creators use the signed personal profile and ignore project-specific text overrides', async t => { // NEW
    const f = await fixture(t), profile = globalThis.TrellisPersonalProfile.snapshot({ displayName: 'Garden Alice', aboutMe: 'Volunteer', email: '', phone: '555', website: 'https://example.test' }); // NEW
    await f.identities.saveProfile({ ...f.identities.session(), profile }); // CHANGE
    const created = await f.library.create({ fullImage: imageFixtures.fullImage, name: 'Shared profile', projectProfile: { displayName: 'Ignored override' } }), roster = inspectDiagram(await fs.readFile(created.path, 'utf8')).store; // NEW
    assert.equal(roster.users[0].name, 'Garden Alice'); assert.deepEqual(roster.users[0].projectProfile, profile); assert.equal(roster.users[0].email, undefined); // NEW
}); // NEW

/** Exercise the real library bridge, accepted metadata action, conflict guard and projection. */ // NEW
test('project images save independent targets through accepted edits', async t => { // CHANGE
    const f = await fixture(t); // CHANGE: image absence is tested separately from saved-image edits.
    const garden = await f.library.create({ name: 'Photo garden', fullImage: imageFixtures.fullImage }), diagramId = garden.entry.diagramId; // NEW
    const first = await f.library.projectImages({ diagramId }); assert.equal(first.images.thumbnail, null); // NEW
    const thumbnail = await f.library.setProjectImage({ diagramId, target: 'thumbnail', image: imageFixtures.thumbnailImage, expectedVersion: first.versions.thumbnail }); // NEW
    const changed = imageFixtures.photo('full', [200, 100, 60]); // NEW
    const cover = await f.library.setProjectImage({ diagramId, target: 'full', image: changed, expectedVersion: first.versions.full }); // NEW
    assert.equal(cover.images.thumbnail.dataUrl, thumbnail.images.thumbnail.dataUrl); // NEW
    await assert.rejects(f.library.setProjectImage({ diagramId, target: 'full', image: imageFixtures.fullImage, expectedVersion: first.versions.full }), /changed/); // NEW
    await assert.rejects(f.library.setProjectImage({ diagramId, target: 'full', image: null, expectedVersion: cover.versions.full }), /instead of removing/); // NEW
    const reset = await f.library.setProjectImage({ diagramId, target: 'thumbnail', image: null, expectedVersion: thumbnail.versions.thumbnail }); assert.equal(reset.images.thumbnail, null); // NEW
    const listing = (await f.library.list()).gardens.find(row => row.diagramId === diagramId); assert.equal(listing.canEditImages, true); // NEW
    assert.equal(listing.summary.projectImages.full.dataUrl, changed.dataUrl); assert.doesNotMatch(JSON.stringify(listing.summary.projectImages), /sourceDataUrl|editing/); // NEW
}); // NEW

/** Optional covers omit metadata; provided covers keep the same validation and accepted-edit boundary. */ // NEW
test('image-less creation and duplication preserve absence and allow a cover to be added later', async t => { // NEW
    const f = await fixture(t), bare = await f.library.create({ name: 'No image' }); // NEW
    const explicit = await f.library.create({ name: 'Null image', fullImage: null }); // NEW
    for (const project of [bare, explicit]) { // NEW
        assert.doesNotMatch(await fs.readFile(project.path, 'utf8'), /trellis_project_images_json/); // NEW
        assert.equal(project.entry.summary.projectImages, undefined); // NEW
    } // NEW
    const before = (await f.library.list()).gardens.length; // NEW
    await assert.rejects(f.library.create({ name: 'Bad image', fullImage: {} }), /photo record/); // NEW
    await assert.rejects(f.library.duplicate({ diagramId: bare.entry.diagramId, fullImage: {} }), /photo record/); // NEW
    assert.equal((await f.library.list()).gardens.length, before); // NEW: invalid supplied images create no registered projects.
    const copy = await f.library.duplicate({ diagramId: bare.entry.diagramId }); // NEW
    assert.notEqual(copy.entry.diagramId, bare.entry.diagramId); assert.doesNotMatch(await fs.readFile(copy.path, 'utf8'), /trellis_project_images_json/); // NEW
    const covered = await f.library.duplicate({ diagramId: bare.entry.diagramId, fullImage: imageFixtures.fullImage }); // NEW
    const inherited = await f.library.duplicate({ diagramId: covered.entry.diagramId }); // NEW
    assert.equal((await f.library.projectImages({ diagramId: inherited.entry.diagramId })).images.full.dataUrl, imageFixtures.fullImage.dataUrl); // NEW
    const first = await f.library.projectImages({ diagramId: bare.entry.diagramId }); assert.equal(first.images, null); // NEW
    await assert.rejects(f.library.setProjectImage({ diagramId: bare.entry.diagramId, target: 'thumbnail', image: imageFixtures.thumbnailImage, expectedVersion: first.versions.thumbnail }), /full project image/); // NEW
    const added = await f.library.setProjectImage({ diagramId: bare.entry.diagramId, target: 'full', image: imageFixtures.fullImage, expectedVersion: first.versions.full }); // NEW
    assert.equal(added.images.full.dataUrl, imageFixtures.fullImage.dataUrl); // NEW
    await assert.rejects(f.library.setProjectImage({ diagramId: bare.entry.diagramId, target: 'full', image: null, expectedVersion: added.versions.full }), /instead of removing/); // NEW
}); // NEW

test('closed library projects publish the latest signed personal profile through native accepted state', async t => { // CHANGE
    const f = await fixture(t), created = await f.library.create({ name: 'Closed profile project' }), session = f.identities.session(); // CHANGE
    const profile = globalThis.TrellisPersonalProfile.snapshot({ displayName: 'Shared Alice', aboutMe: 'Canonical introduction', email: 'contact@example.test', phone: '555' }); // CHANGE
    const saved = await f.identities.saveProfile({ ...session, profile }), targets = await f.library.profileTargets(), target = targets.find(target => target.diagramId === created.entry.diagramId); assert.ok(target); // CHANGE
    await f.library.publishMemberProfile(target, profile, saved.revision, session, () => assert.equal(f.identities.session().generation, session.generation)); // CHANGE
    const state = inspectDiagram(await fs.readFile(created.path, 'utf8')); assert.deepEqual(state.store.users[0].projectProfile, profile); assert.deepEqual(state.store.users[0].projectProfileRevision, saved.revision); assert.equal(state.store.users[0].admin, true); // CHANGE
}); // CHANGE

test('a paired identity gets only its own verified role before any project files arrive', async t => {
    const f = await fixture(t), device = await fixture(t);
    const { entry } = await f.library.create({ name: 'Paired garden' });
    const peer = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(device.root, 'role-peer'),
        transportFactory: device.makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text });
    const request = await peer.createPairRequest({ deviceName: 'Second device' });
    const approved = await f.identities.approvePairRequest({ request: request.request });
    await peer.importSetup({ setup: approved.setup, password: 'library-password' });
    const identityId = f.identities.session().identityId;
    await peer.unlock({ identityId, password: 'library-password' });
    await fs.cp(f.identities.metadataRoot(identityId), peer.metadataRoot(identityId), { recursive: true });
    const library = createGardenLibraryService({ identities: peer, legacyService: device.legacyService });
    const [row] = (await library.list({ scope: 'map' })).gardens;
    assert.equal(row.diagramId, entry.diagramId);
    assert.equal(row.accessRole, 'owner');
    assert.equal(row.roleStale, true);
    assert.ok(row.roleVerifiedAt);
    assert.equal(row.available, false);
    assert.equal(row.mapGardens, undefined);
    assert.equal(row.viewerRole, undefined);
    assert.equal((await library.directoryMetadata()).rows[0].accessRole, 'owner');
    assert.equal((await (await peer.transport(identityId)).listCanvases()).length, 0);
});
