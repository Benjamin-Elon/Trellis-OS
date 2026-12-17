import { fullImage } from './helpers/project-images.cjs'; // NEW: new project fixtures require a cover.
import { testHomeCity, testLicense } from './helpers/home-city.mjs'; // CHANGE
/** Opt-in loopback peers use the bundled daemon and isolated profiles; no folders are copied by the test. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { createIdentityService } from '../src/main/trellis-identity-service.js'; // NEW
import { createGardenLibraryService } from '../src/main/trellis-garden-library-service.js'; // NEW
import { createSyncthingService, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { createGardenCommunityService } from '../src/main/trellis-garden-community-service.js'; // NEW
import { createExchangeCoordinator } from '../src/main/trellis-exchange-coordinator.js'; // NEW
import { createExchangeService } from '../src/main/trellis-exchange-service.js'; // NEW
import { createInventoryService } from '../src/main/trellis-inventory-service.js'; // NEW
import { referenceCore } from '../src/main/trellis-reference-database.js'; // NEW
import { createReferenceSnapshots } from '../src/main/trellis-reference-snapshots.js'; // NEW
import { inspectDiagram, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW
import { loopbackPeer, cleanupRuntimeServices, runtimeOperation, waitForRuntime as eventually } from './helpers/runtime-lifecycle.mjs'; // CHANGE
import { fixtureProfile } from './helpers/fixture-profile.mjs'; // NEW: diagnostic-only disjoint setup and cleanup timing.

const options = { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 600000 }; // CHANGE
async function scenario(t, { trading = '', backupOnly = false, geographic = false } = {}) { // CHANGE
    const profile = fixtureProfile(t, 'native-community'); // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(), services = []; // NEW
    const directoryRefreshes = new Map(); // CHANGE: retain the actual maintenance tasks for teardown.
    let retainProfile = false, fixtureClosed = false, successful = false; // CHANGE
    profile.mark('files-and-services'); // NEW
    t.after(async () => { // CHANGE
        profile.mark('scenario'); // NEW
        fixtureClosed = true; // CHANGE: a timed-out identity operation can resume after teardown starts.
        await Promise.allSettled([...directoryRefreshes.values()].map(refresh => refresh.task)); // CHANGE: fixture work must finish before its transports stop.
        try { return await cleanupRuntimeServices(services, root, { retainProfile: retainProfile || !successful }); } // CHANGE: preserve every failed scenario's evidence.
        finally { profile.mark('cleanup'); profile.finish(); } // NEW
    }); // CHANGE
    async function client(name) { // NEW
        const base = path.join(root, name), transports = new Map(), hooks = {}; // NEW
        async function transportFactory(identityId, profileRoot) { // CHANGE
            if (fixtureClosed) throw new Error('The native fixture has already closed.'); // CHANGE
            if (!transports.has(identityId)) { // NEW
                const service = createSyncthingService({ ...(geographic ? {onProjectRevoked:id=>hooks.revoke?.(id), getIdentitySession:()=>identities.session(),identityId} : {}), profilePath: path.join(profileRoot, 'transport'), userDataPath: profileRoot, documentsPath: base, canvasesRoot: path.join(base, 'gardens', identityId), canStart: () => !fixtureClosed, binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onExchangeDiagnostic: error => console.log('NATIVE_EXCHANGE_FAILURE:', error.code, error.stack || error.message), onCoordinationDiagnostic: error => console.log('NATIVE_COORDINATION:', JSON.stringify(error)), onLifecycle: entry => t.diagnostic('DAEMON_LIFECYCLE: ' + JSON.stringify(entry)), ...loopbackPeer(addresses) }); // NEW
                transports.set(identityId, service); services.push(service); // NEW
            } // NEW
            return transports.get(identityId); // NEW
        } // NEW
        const identities = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(base, 'identities'), transportFactory, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
        const library = createGardenLibraryService({ identities, legacyService: () => transportFactory('legacy', path.join(base, 'legacy')) }), communities = createGardenCommunityService({ identities, library, onDiagnostic: error => t.diagnostic('NATIVE_COMMUNITY: ' + error.code + ' ' + (error.stack || error.message)) }); // NEW
        await identities.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: name, password: 'runtime-community-password' }); const identityId = identities.session().identityId, daemon = await identities.transport(identityId); // NEW
        async function edit(garden, mutate, base = null) { // NEW
            const xml = base ?? await fs.readFile(garden.path, 'utf8'), state = inspectDiagram(xml); mutate(state); // NEW
            for (const cell of state.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // NEW
            daemon.setContext('runtime', { diagramPath: garden.path, diagramId: garden.entry.diagramId, userId: garden.entry.workerId }); // NEW
            const saved = await daemon.collaborationAction('runtime', { shareId: garden.entry.shareId, kind: 'save', baseXml: xml, xml: state.document.serialize(), usersPolicyAction: true }); assert.equal(saved.ok, true, saved.reason); await daemon.collaborationAction('runtime', { shareId: garden.entry.shareId, kind: 'release' }); // NEW
        } // NEW
        async function garden(name, withInventory = false) { // CHANGE
            const created = await library.create({ fullImage, name }); let pointer, cropRefs; // CHANGE
            { // CHANGE: every native garden requires accepted references, including noninventory lifecycle scenarios.
                const references = referenceCore.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }, ...(trading === 'sale' ? [{ plant_id: 2, plant_name: 'Dill' }] : [])] } }); // CHANGE
                cropRefs = Object.keys(references.bindings); pointer = await createReferenceSnapshots({ canvas: { folderPath: path.dirname(created.path) }, writeImmutable }).publish(references); // NEW
            } // NEW
            await edit(created, state => { // NEW
                const doc = state.document.pages[0].doc, node = doc.createElement('object'), cell = doc.createElement('mxCell'); node.setAttribute('id', 'runtime-garden'); node.setAttribute('garden_module', '1'); node.setAttribute('trellis_owner_user_id', created.entry.workerId); cell.setAttribute('parent', '1'); cell.setAttribute('vertex', '1'); node.appendChild(cell); doc.getElementsByTagName('root')[0].appendChild(node); // NEW
                if (geographic) { // NEW: a physical extent is needed for the regional imagery queue.
                    const bounds=doc.createElement('mxGeometry');
                    bounds.setAttribute('as','geometry');
                    bounds.setAttribute('width','300');
                    bounds.setAttribute('height','400');
                    cell.appendChild(bounds);
                }
                node.setAttribute(referenceCore.ATTR, JSON.stringify(pointer)); // CHANGE: all garden saves pass native-format validation.
            }); // CHANGE
            if (withInventory) { // CHANGE
                const current = inspectDiagram(await fs.readFile(created.path, 'utf8')); // CHANGE
                const ref = { diagramId: created.entry.diagramId, pageId: current.document.pages[0].container?.getAttribute('id') || '', gardenId: 'runtime-garden' }; // CHANGE
                const initial = await inventories.read({ garden: ref }); // CHANGE
                await inventories.saveSeeds({ garden: ref, baseRevision: initial.revision, items: cropRefs.map(cropRef => ({ cropRef, seeds: 50, unit: 'seed', seedsPerUnit: 1 })) }); // CHANGE
            } // CHANGE
            return created; // CHANGE
        } // NEW
        const inventories = createInventoryService({ identities, library, communities }), exchange = createExchangeService({ identities, library, communities, inventories, coordinator: createExchangeCoordinator({ identities, communities, inventories }), rates: {} }); // NEW
        return { identities, library, communities, identityId, daemon, edit, garden, inventories, exchange, hooks }; // CHANGE
    } // NEW
    const startClient = name => runtimeOperation('create ' + name, () => client(name)).catch(error => { retainProfile = true; throw error; }); // CHANGE
    const alice = await startClient('Alice'), bob = await startClient('Bob');
    if (geographic) { // NEW: use the production identity and daemon fixture, including verified onboarding and teardown.
        const { verifyGeographicPeers } = await import('./helpers/geographic-peers.mjs');
        await verifyGeographicPeers({owner:alice,admin:bob,reader:await startClient('Carol'),outside:await startClient('Dana'),eventually,t,refreshDirectories,directoryRefreshes});
        successful=true;
        return;
    } // CHANGE
    profile.mark('identities-and-native-startup'); // NEW
    const entry = await runtimeOperation('create entry garden', () => alice.garden('Entry')), target = await runtimeOperation('create target garden', () => alice.garden('Target', true)), userId = crypto.randomUUID(); // CHANGE
    await alice.edit(entry, state => { state.store.users.push({ id: userId, name: 'Bob', email: 'bob@example.org', portableIdentityId: bob.identityId, admin: false, disabled: false }); state.cells.find(c => c.id === 'runtime-garden').node.setAttribute('trellis_access_user_ids_json', JSON.stringify([userId])); }); // NEW
    const invitation = await runtimeOperation('create device invite', () => alice.daemon.createDeviceInvite('runtime', { shareId: entry.entry.shareId, userId })), joined = await runtimeOperation('join entry garden', () => bob.daemon.joinCanvas({ block: invitation.block })); // CHANGE
    await runtimeOperation('approve entry membership', () => alice.daemon.requestMembership('runtime', { shareId: entry.entry.shareId, operation: 'approve', reply: joined.reply })); // CHANGE
    await eventually('Entry garden download', async () => { await bob.daemon.poll(); return (await bob.daemon.listCanvases()).some(c => c.shareId === entry.entry.shareId && c.available && !c.pending); }); // NEW
    await eventually('Entry garden accepted authority and catalog import', async () => { // CHANGE: the replicated canvas can arrive ahead of its accepted authority.
        try { return (await bob.library.importCurrent({ path: joined.diagramPath, diagramId: entry.entry.diagramId, userId })).ok; } // CHANGE
        catch (error) { if (['ENOENT', 'PEER_DEPENDENCY_PENDING'].includes(error.code)) return false; throw error; } // CHANGE
    }, 120000, 40000); // CHANGE
    const community = await runtimeOperation('create community', () => alice.communities.create({ diagramId: entry.entry.diagramId, name: 'Runtime community', homeLocation: { kind: 'city', cityId: testHomeCity.cityId, name: testHomeCity.name, region: testHomeCity.region, country: testHomeCity.country } })); await runtimeOperation('add target garden', () => alice.communities.addGarden({ communityId: community.communityId, diagramId: target.entry.diagramId })); // CHANGE
    function refreshDirectories(peers = [alice,bob]) { // CHANGE
        for (const peer of peers) { // CHANGE
            const previous = directoryRefreshes.get(peer); // CHANGE
            if (fixtureClosed || previous?.pending || Date.now() < (previous?.next || 0)) continue; // CHANGE
            const refresh = { pending: true, next: Date.now() + 5000 }; directoryRefreshes.set(peer, refresh); // CHANGE: each device runs at most one maintenance pass.
            refresh.task = peer.communities.refresh(peer.identityId).catch(error => t.diagnostic('NATIVE_DIRECTORY_REFRESH: ' + error.message)).finally(() => { refresh.pending = false; }); // CHANGE
        } // CHANGE
    } // CHANGE
    let lastDirectoryState;
    await eventually('Community discovery', async () => {
        refreshDirectories();
        const directory = (await bob.communities.list()).communities.find(row => row.id === community.communityId);
        const state = JSON.stringify({ registered: !!directory, gardenCount: directory?.gardens.length });
        if (state !== lastDirectoryState) { console.log('NATIVE_DIRECTORY_DISCOVERY:', state); lastDirectoryState = state; }
        return directory?.gardens.length === 2;
    }).catch(error => { retainProfile = true; throw error; }); // CHANGE
    const targetState = inspectDiagram(await fs.readFile(target.path, 'utf8')), pageId = targetState.document.pages[0].container?.getAttribute('id') || '', garden = { diagramId: target.entry.diagramId, pageId, gardenId: 'runtime-garden' }; // NEW
    const offeredKind = trading === 'partial' ? 'barter' : ['sale', 'barter'].includes(trading) ? trading : 'gift'; // CHANGE
    const sale = offeredKind === 'sale' ? { price: { amount: 9.25, currency: 'CAD' } } : {}; // CHANGE
    const stock = await alice.inventories.read({ garden }), publication = { kind: 'offer.publish', operationId: 'native-publication', communityId: community.communityId, data: { id: 'native-offer', garden, cropRef: stock.seeds.items[0].cropRef, seeds: trading === 'wanted' ? 11 : 20, name: 'Basil seeds', area: 'North district', terms: { kind: offeredKind, ...sale }, ...(sale.price ? { currencyConfirmed: true } : {}) } }; // CHANGE
    await eventually('producer project accepted backup readiness before publication', async () => { // NEW
        refreshDirectories(); await alice.daemon.poll(); // NEW
        const status = alice.daemon.listStatus().find(row => row.shareId === target.entry.shareId); // NEW
        return status?.exchangeAvailability?.newBusiness === true && status.editingAvailability?.available === true; // NEW
    }, 150000, 65000); // NEW: admission does not imply a verified backup; the service still rechecks at submission.
    assert.equal((await runtimeOperation('publish Exchange offer', () => alice.exchange.command(publication))).state, 'accepted'); // NEW
    let exchangeDiagnostic = '', observations = 0; // CHANGE
    await eventually('Authenticated Exchange discovery on independent device', async () => { // CHANGE
        refreshDirectories(); const status = await bob.exchange.status({ communityId: community.communityId }); // CHANGE
        const rows = (await bob.communities.exchangeDirectory({ communityId: community.communityId })).listings.length, diagnostic = JSON.stringify({ available: status.available, online: status.online, qualified: status.qualified, reason: status.reason, rows }); // NEW
        if (diagnostic !== exchangeDiagnostic) { exchangeDiagnostic = diagnostic; console.log('NATIVE_EXCHANGE_STATUS:', diagnostic); } // NEW
        if (++observations === 10) { // NEW: diagnose known heartbeat files without enumerating history or logging private data.
            const device = (await bob.daemon.communities.endpoint()).payload.deviceId, base = client => path.join(client.identities.identityRoot(client.identityId), 'community-data', community.communityId, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.community, 'coordination'); // NEW
            const read = (client, kind) => fs.readFile(path.join(base(client), kind, device + '.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            const [ac, bc, ar, br] = await Promise.all([read(alice, 'challenges'), read(bob, 'challenges'), read(alice, 'responses'), read(bob, 'responses')]); // NEW
            console.log('NATIVE_EXCHANGE_HEALTH:', JSON.stringify({ aliceChallenge: !!ac, bobChallenge: !!bc, aliceResponse: !!ar, bobResponse: !!br, challengeDelivered: !!ac && ac.payload.nonce === bc?.payload.nonce, responseDelivered: !!ar && ar.payload.nonce === br?.payload.nonce, responseMatches: !!br && br.payload.nonce === bc?.payload.nonce, epochMatches: !!br && br.payload.epoch === bc?.payload.epoch })); // NEW
        } // NEW
        if (!status.available) return false; const listing = await bob.exchange.list({ communityId: community.communityId }); return listing.discovery.offers.some(row => row.id === 'native-offer' && row.owner === alice.identityId && row.seeds === publication.data.seeds); // NEW
    }); // NEW
    assert.equal((await alice.exchange.command(publication)).state, 'accepted'); assert.equal((await alice.exchange.operationStatus({ communityId: community.communityId, operationId: publication.operationId })).state, 'accepted'); // NEW
    assert.equal((await alice.inventories.read({ garden })).seeds.items[0].seeds, 50); assert.equal((await bob.daemon.listCanvases()).some(row => row.shareId === target.entry.shareId), false, 'discovery does not download the private source canvas'); // NEW
    assert.equal((await bob.daemon.listCanvases()).length, 1); // CHANGE
    profile.mark('membership-community-and-discovery'); profile.ready(); // NEW
    if (trading) { // CHANGE
        /** Capture coordination status without logging private commands, keys or project contents. */ // CHANGE
        const transitions = [];
        function recordTransition(command, state, attempt) {
            const last = transitions.at(-1);
            if (last?.id === command.operationId && last.state === state) last.attempt = attempt;
            else {
                if (transitions.length >= 32) transitions.shift();
                transitions.push({ id: command.operationId, kind: command.kind, state, attempt });
            }
        }
        function retainWorkflowDiagnostic(label, error) { // CHANGE
            retainProfile = true; // CHANGE
            const describe = owner => ({ exchange: owner.daemon.exchange.status(), projects: owner.daemon.listStatus().map(({ shareId, state, verification, editingAvailability, exchangeAvailability }) => ({ shareId, state, verification, editingAvailability, exchangeAvailability })) }); // CHANGE
            t.diagnostic('NATIVE_WORKFLOW_FAILURE: ' + JSON.stringify({ label, code: error.code, transitions, submissionStatus: error.submissionStatus, alice: describe(alice), bob: describe(bob) })); // CHANGE
        } // CHANGE
        async function submitExact(label, owner, command, expectedRejection) { // CHANGE: negative cases use the same durable outcome lookup as successful commands.
            return runtimeOperation(label, async () => { // CHANGE
                const end = performance.now() + 90000; let attempted = false, lastError, attempts = 0; // CHANGE
                while (performance.now() < end) { // CHANGE
                    try { // CHANGE
                        if (attempted && (command.target || command.kind === 'trade.propose')) { // CHANGE
                            const outcome = await owner.exchange.operationStatus({ ...(command.target ? { agreementId: command.target } : { garden: command.data.garden }), operationId: command.operationId }); // CHANGE
                            recordTransition(command, outcome.state, attempts);
                            if (['accepted', 'resolved', 'awaiting-validation', 'delivered'].includes(outcome.state)) return outcome; // CHANGE
                            if (outcome.state === 'rejected' || outcome.state === 'conflict') throw Object.assign(new Error(outcome.reason || 'The submitted operation was rejected.'), { code: outcome.code || 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
                            if (outcome.state === 'unknown') attempted = false; // CHANGE
                            await new Promise(resolve => setTimeout(resolve, 400)); continue; // CHANGE
                        } // CHANGE
                        attempted = true;
                        recordTransition(command, 'submitting', ++attempts);
                        const result = await owner.exchange.command(command);
                        recordTransition(command, result.state || 'completed', attempts);
                        return result; // CHANGE
                    } catch (error) { // CHANGE
                        recordTransition(command, error.code || 'failed', attempts);
                        // A replica can receive a signed head before its dependencies. Resolve the same operation ID first.
                        if (!['EXCHANGE_OFFLINE', 'EXCHANGE_UNCERTAIN', 'EXCHANGE_ACCESS_UNAVAILABLE', 'ENOENT', 'PEER_PENDING', 'PEER_DEPENDENCY_PENDING', 'PROOF_PENDING'].includes(error.code)) throw error; // CHANGE
                        lastError = error; await new Promise(resolve => setTimeout(resolve, 400)); // CHANGE
                    } // CHANGE
                } // CHANGE
                throw lastError || new Error('The accepted operation outcome is still pending.'); // CHANGE
            }, 105000).catch(error => { if (!expectedRejection || error.code !== expectedRejection) retainWorkflowDiagnostic(label, error); throw error; }); // CHANGE: a verified expected domain rejection is not a failed workflow diagnostic.
        } // CHANGE
        async function publishExact(label, owner, command) { // CHANGE
            let operationId = command.operationId, attempted = false; // CHANGE
            await eventually(label, async () => { // CHANGE
                try { // CHANGE
                    if (attempted) { // CHANGE
                        const outcome = await owner.exchange.operationStatus({ communityId: command.communityId, operationId }); // CHANGE
                        if (outcome.state === 'accepted') return true; // CHANGE
                        if (outcome.state === 'unknown') { attempted = false; return false; } // CHANGE
                        if (outcome.state !== 'rejected' && outcome.state !== 'conflict') return false; // CHANGE
                        if (!/community changed/.test(outcome.reason)) throw new Error(outcome.reason); // CHANGE
                        operationId = crypto.randomUUID(); attempted = false; return false; // CHANGE
                    } // CHANGE
                    attempted = true; // CHANGE
                    return (await owner.exchange.command({ ...command, operationId })).state === 'accepted'; // CHANGE: one bounded service call per observation leaves exact lookup its own phase.
                } catch (error) { // CHANGE
                    if (error.code === 'COMMUNITY_REJECTED' && /community changed/.test(error.message)) { operationId = crypto.randomUUID(); attempted = false; return false; } // CHANGE
                    if (['ENOENT', 'COMMUNITY_PENDING', 'EXCHANGE_OFFLINE'].includes(error.code)) return false; // CHANGE
                    throw error; // CHANGE
                } // CHANGE
            }, 105000, 40000); // CHANGE
        } // CHANGE
        const receiving = await runtimeOperation('create receiving owner workspace', () => bob.garden('Receiving project', true)); // CHANGE
        await runtimeOperation('register receiving project', () => bob.communities.addGarden({ communityId: community.communityId, diagramId: receiving.entry.diagramId })); // CHANGE
        let reviewed, readinessDiagnostic = ''; // CHANGE
        await eventually('receiving project admission and backup readiness', async () => { // CHANGE
            refreshDirectories(); // CHANGE: coalesced production maintenance runs while the bounded observation reads accepted status.
            const pending = (await alice.communities.list({ communityId: community.communityId, collection: 'admissions' })).rows?.[0]; // CHANGE
            if (pending) await alice.communities.decideAdmission({ communityId: community.communityId, admissionId: pending.id, approved: true }); // CHANGE
            const status = bob.daemon.listStatus('runtime').find(row => row.shareId === receiving.entry.shareId); // CHANGE
            const diagnostic = JSON.stringify({ editing: status?.editingAvailability, exchange: status?.exchangeAvailability, verification: status?.verification, transport: { available: bob.daemon.memberConnections().available, connections: Object.fromEntries(Object.entries(bob.daemon.memberConnections().connections).map(([id, connection]) => [id, connection.connected])) } }); // CHANGE
            if (diagnostic !== readinessDiagnostic) { readinessDiagnostic = diagnostic; console.log('NATIVE_RECEIVING_READINESS:', diagnostic); } // CHANGE
            if (!status?.exchangeAvailability?.newBusiness) return false; // CHANGE
            const listing = await bob.exchange.list({ communityId: community.communityId }); reviewed = listing.discovery.offers.find(row => row.id === publication.data.id); // CHANGE
            if (!reviewed?.listingDigest) console.log('NATIVE_RECEIVING_QUOTE:', JSON.stringify({ present: !!reviewed, digest: !!reviewed?.listingDigest, available: listing.available, reason: listing.reason })); // CHANGE
            return !!reviewed?.listingDigest; // CHANGE
        }, 150000, 65000); // CHANGE
        const receivingState = inspectDiagram(await fs.readFile(receiving.path, 'utf8')); // CHANGE
        const receivingGarden = { diagramId: receiving.entry.diagramId, pageId: receivingState.document.pages[0].container?.getAttribute('id') || '', gardenId: 'runtime-garden' }; // CHANGE
        const localCrop = (await bob.inventories.read({ garden: receivingGarden })).seeds.items[0].cropRef; // CHANGE: projects use independently accepted crop identities.
        let amount = offeredKind === 'sale' ? 20 : 12; const barterAmount = offeredKind === 'barter' ? 8 : 0; // CHANGE
        let additionalOffer, receivingSecondCrop; // CHANGE
        if (sale.price) { // CHANGE
            const secondCrop = stock.seeds.items[1].cropRef, secondPrice = { amount: 3.5, currency: sale.price.currency }; // CHANGE
            const publication2 = { ...publication, operationId: 'native-publication-dill', data: { ...publication.data, id: 'native-offer-dill', cropRef: secondCrop, seeds: 7, name: 'Dill seeds', terms: { kind: 'sale', price: secondPrice } } }; // CHANGE
            await publishExact('publish a second crop from the same sale inventory', alice, publication2); // CHANGE
            await eventually('review the second exact sale quote', async () => { // CHANGE
                additionalOffer = (await bob.exchange.list({ communityId: community.communityId })).discovery?.offers?.find(row => row.id === publication2.data.id); // CHANGE
                return !!additionalOffer?.listingDigest; // CHANGE
            }, 90000, 40000); // CHANGE
            receivingSecondCrop = (await bob.inventories.read({ garden: receivingGarden })).seeds.items[1].cropRef; // CHANGE
        } // CHANGE
        let wanted, wantedAllocations; // CHANGE
        if (trading === 'wanted') { // CHANGE
            wanted = { id: 'native-wanted', garden: receivingGarden, cropRef: localCrop, seeds: 20, name: 'Wanted basil seeds' }; // CHANGE
            await publishExact('publish the receiving owner’s wanted listing', bob, { kind: 'want.publish', operationId: 'native-want-publication', communityId: community.communityId, data: wanted }); // CHANGE
            await eventually('supplier sees the public wanted listing', async () => (await alice.exchange.list({ communityId: community.communityId })).discovery?.wants?.some(row => row.id === wanted.id), 90000); // CHANGE
            const offer = { ...publication.data, id: 'native-wanted-response', wantId: wanted.id, seeds: 12 }; // CHANGE
            await publishExact('publish nonbinding availability for the wanted listing', alice, { ...publication, operationId: 'native-want-response-publication', data: offer }); // CHANGE
            const alternate = { ...offer, id: 'native-wanted-alternate', seeds: 11 }; // CHANGE
            await publishExact('publish an alternative listing for the same stock', alice, { ...publication, operationId: 'native-want-alternate-publication', data: alternate }); // CHANGE
            const second = await runtimeOperation('create a second independent supply inventory', () => alice.garden('Second source project', true)); // CHANGE
            const secondState = inspectDiagram(await fs.readFile(second.path, 'utf8')), secondGarden = { diagramId: second.entry.diagramId, pageId: secondState.document.pages[0].container?.getAttribute('id') || '', gardenId: 'runtime-garden' }; // CHANGE
            await runtimeOperation('admit second supply project', () => alice.communities.addGarden({ communityId: community.communityId, diagramId: second.entry.diagramId })); // CHANGE
            await eventually('second supply project is ready for new business', async () => { // CHANGE
                refreshDirectories([alice]);
                return alice.daemon.listStatus('runtime').find(row => row.shareId === second.entry.shareId)?.exchangeAvailability?.newBusiness; // CHANGE
            }, 120000, 40000); // CHANGE
            const secondOffer = { ...offer, id: 'native-wanted-second', garden: secondGarden, cropRef: (await alice.inventories.read({ garden: secondGarden })).seeds.items[0].cropRef, seeds: 8 }; // CHANGE
            await publishExact('offer the balance from the independent inventory', alice, { ...publication, operationId: 'native-want-second-publication', data: secondOffer }); // CHANGE
            await eventually('requester can review the full supplier split', async () => { // CHANGE
                const discovery = (await bob.exchange.list({ communityId: community.communityId })).discovery; // CHANGE
                const publicWant = discovery?.wants?.find(row => row.id === wanted.id); // CHANGE
                if (!publicWant || ![offer, alternate, secondOffer].every(expected => discovery.offers.some(row => row.id === expected.id && row.listingDigest))) return false; // CHANGE
                const plan = globalThis.TrellisExchangeCore.suggestSuppliers(publicWant, discovery.offers); // CHANGE
                assert.equal(plan.remaining, 0); // CHANGE
                assert.deepEqual(plan.allocations.map(({ offer, seeds }) => [offer.id, seeds]), [[offer.id, 12], [secondOffer.id, 8]]); // CHANGE
                wantedAllocations = plan.allocations; reviewed = wantedAllocations[0].offer; amount = wantedAllocations[0].seeds; return true; // CHANGE
            }, 90000, 40000); // CHANGE
        } // CHANGE
        const intent = { kind: 'trade.propose', operationId: 'native-request', communityId: community.communityId, data: { garden: receivingGarden, offers: [{ id: reviewed.id, listingDigest: reviewed.listingDigest, seeds: amount }, ...(additionalOffer ? [{ id: additionalOffer.id, listingDigest: additionalOffer.listingDigest, seeds: additionalOffer.seeds }] : [])], ...(wanted ? { wantId: wanted.id } : {}), ...(barterAmount ? { barter: [{ cropRef: localCrop, seeds: barterAmount }] } : {}) } }; // CHANGE
        if (wanted) { // CHANGE
            const originalDirectory = bob.daemon.communities.seedRequestDirectory; // CHANGE
            bob.daemon.communities.seedRequestDirectory = async () => { throw Object.assign(new Error('Injected interrupted directory delivery'), { code: 'COMMUNITY_PENDING' }); }; // CHANGE
            try { // CHANGE
                const abandoned = { ...intent, operationId: 'native-withdraw-undelivered' }; // CHANGE
                const accepted = await bob.exchange.command(abandoned); // CHANGE
                assert.equal(accepted.state, 'awaiting-validation'); // CHANGE
                const lookup = () => bob.exchange.operationStatus({ garden: receivingGarden, operationId: abandoned.operationId }); // CHANGE
                assert.equal((await lookup()).withdrawable, true); // CHANGE
                const withdrawal = { kind: 'trade.request.withdraw', operationId: 'native-withdraw-request', data: { garden: receivingGarden, requestOperationId: abandoned.operationId } }; // CHANGE
                assert.equal((await bob.exchange.command(withdrawal)).state, 'accepted'); // CHANGE
                assert.equal((await lookup()).state, 'rejected'); // CHANGE
                assert.equal((await bob.exchange.command(withdrawal)).state, 'accepted'); // CHANGE
            } finally { bob.daemon.communities.seedRequestDirectory = originalDirectory; } // CHANGE
        } // CHANGE
        let submitted; // CHANGE
        if (wanted) { // CHANGE
            const originalDirectory = bob.daemon.communities.seedRequestDirectory; // CHANGE
            bob.daemon.communities.seedRequestDirectory = async () => { throw Object.assign(new Error('Hold accepted intake until successor adoption'), { code: 'COMMUNITY_PENDING' }); }; // CHANGE
            let polling = false; const failures = []; // CHANGE
            const successorPoll = setInterval(() => { // CHANGE
                if (!polling) { polling = true; alice.daemon.poll().catch(error => failures.push(error.message)).finally(() => { polling = false; }); } // CHANGE
            }, 200); // CHANGE
            try { // CHANGE
                submitted = await runtimeOperation('accept request locally before planned handoff', () => bob.exchange.command(intent)); // CHANGE
                assert.equal((await bob.exchange.operationStatus({ garden: receivingGarden, operationId: intent.operationId })).withdrawable, true); // CHANGE
                retainProfile = true; // CHANGE
                const handoff = await runtimeOperation('hand pending owner intake to the accepted backup', () => bob.daemon.handoffCoordinators({ deadline: Date.now() + 60000 }), 70000); // CHANGE
                const status = owner => owner.daemon.listStatus().filter(row => row.shareId === receiving.entry.shareId).map(({ state, reason, editingAvailability, exchangeAvailability, verification, revoked, pending, fenced, retired }) => ({ state, reason, editingAvailability, exchangeAvailability, verification, revoked, pending, fenced, retired })); // CHANGE
                assert.equal(handoff.complete, true, JSON.stringify({ handoff, failures, predecessor: status(bob), successor: status(alice) })); // CHANGE
            } finally { // CHANGE
                clearInterval(successorPoll); bob.daemon.communities.seedRequestDirectory = originalDirectory; // CHANGE
                while (polling) await new Promise(resolve => setTimeout(resolve, 20)); // CHANGE
            } // CHANGE
            await eventually('requester verifies the adopted coordinator before new commitments', async () => { // CHANGE
                await alice.daemon.poll(); await bob.daemon.poll(); // CHANGE
                const status = bob.daemon.listStatus().find(row => row.shareId === receiving.entry.shareId); // CHANGE
                return status?.editingAvailability?.available === true && status.exchangeAvailability?.newBusiness === true; // CHANGE
            }, 90000, 40000); // CHANGE
        } else submitted = await runtimeOperation('submit receiving owner’s seed request', () => bob.exchange.command(intent)); // CHANGE
        assert.ok(['awaiting-validation', 'delivered'].includes(submitted.state)); // CHANGE
        const agreementId = submitted.agreementId; // CHANGE
        if (wanted) { // CHANGE
            await assert.rejects(submitExact('reject the exact competing wanted request', bob, { ...intent, operationId: 'native-competing-want-request' }, 'EXCHANGE_WANTED_CAPACITY'), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE: resolve a pending native receipt before checking its domain rejection.
            assert.equal((await bob.exchange.operationStatus({ garden: receivingGarden, operationId: 'native-competing-want-request' })).state, 'rejected'); // CHANGE
        } // CHANGE
        await eventually('supplier receives production-created private agreement', async () => { // CHANGE
            return (await alice.exchange.list()).agreements.some(row => row.id === agreementId); // CHANGE: the native services' production background polls drive delivery.
        }, 150000, 65000).catch(error => { retainWorkflowDiagnostic('supplier agreement delivery', error); throw error; }); // CHANGE
        await eventually('requester verifies accepted delivery', async () => { // CHANGE
            const outcome = await bob.exchange.operationStatus({ garden: receivingGarden, operationId: intent.operationId }); // CHANGE
            return outcome.state === 'delivered'; // CHANGE: supplier route acceptance and the requester's delivery checkpoint are separate observations.
        }).catch(error => { retainWorkflowDiagnostic('requester delivery checkpoint', error); throw error; }); // CHANGE
        await eventually('requester can open the delivered private agreement', async () => { // CHANGE
            return (await bob.exchange.list()).agreements.some(row => row.id === agreementId); // CHANGE: handoff can deliver the request receipt before its accepted private route reaches the preceding owner device.
        }).catch(error => { retainWorkflowDiagnostic('requester agreement delivery', error); throw error; }); // CHANGE
        let offered; // CHANGE
        await eventually('supplier reads the exact private request', async () => { // CHANGE
            offered = (await alice.exchange.list({ agreementId })).trades[0]; return !!offered;
        }, 90000, 40000).catch(error => { retainWorkflowDiagnostic('supplier private agreement read', error); throw error; }); // CHANGE
        assert.deepEqual(offered.approvals, [bob.identityId]); // CHANGE
        assert.equal(offered.lines.length, barterAmount || additionalOffer ? 2 : 1); // CHANGE
        if (sale.price) { // CHANGE
            assert.deepEqual(offered.price, { amount: sale.price.amount + additionalOffer.terms.price.amount, currency: sale.price.currency }); // CHANGE
            assert.deepEqual(offered.listingQuotes.map(row => row.terms.price), [sale.price, additionalOffer.terms.price]); // CHANGE
        } // CHANGE
        let requesterReservations; // CHANGE
        await eventually('requester inventory is readable after accepted delivery', async () => { // CHANGE: a handoff receipt can arrive before the replica's current journal dependencies.
            requesterReservations = (await bob.inventories.read({ garden: receivingGarden })).seeds.reservations; return true; // CHANGE: wait only for a verified read; keep reservation assertions outside the retry loop.
        }, 90000, 40000); // CHANGE
        assert.equal(Object.values(requesterReservations).filter(row => row.status === 'reserved').length, barterAmount ? 1 : 0); // CHANGE
        assert.equal(Object.values((await alice.inventories.read({ garden })).seeds.reservations).length, 0); // CHANGE
        if (trading === 'cancel' || trading === 'wanted') { // CHANGE
            const cancel = { kind: 'trade.cancel', target: agreementId, operationId: 'native-cancel', data: { termsDigest: offered.termsDigest } }; // CHANGE
            await submitExact('cancel the delivered request', bob, cancel); // CHANGE
            await eventually('source fences a reservation that has not yet been approved', async () => { // CHANGE
                const trade = (await alice.exchange.list({ agreementId })).trades[0]; // CHANGE
                return trade?.status === 'cancelled' && !trade.releasePending?.length; // CHANGE
            }, 90000, 40000); // CHANGE
            await eventually('reject approval of the cancelled request', async () => { // CHANGE
                try { await alice.exchange.command({ kind: 'trade.accept', target: agreementId, operationId: 'late-approval', data: { termsDigest: offered.termsDigest } }); } // CHANGE
                catch (error) { // CHANGE
                    if (error.code === 'EXCHANGE_INVALID_APPROVAL') return true; // CHANGE
                    if (['EXCHANGE_OFFLINE', 'EXCHANGE_UNCERTAIN', 'EXCHANGE_ACCESS_UNAVAILABLE'].includes(error.code)) return false; // CHANGE
                    throw error; // CHANGE
                } // CHANGE
                throw new Error('A cancelled request accepted a late supplier approval.'); // CHANGE
            }, 120000, 40000); // CHANGE
            assert.equal((await alice.inventories.read({ garden })).seeds.items[0].seeds, 50); // CHANGE
            if (wanted) { // CHANGE
                const [{ offer: otherSource, seeds }] = wantedAllocations.slice(1); // CHANGE
                const split = { ...intent, operationId: 'native-wanted-second-source', data: { ...intent.data, offers: [{ id: otherSource.id, listingDigest: otherSource.listingDigest, seeds }] } }; // CHANGE
                const claims = await Promise.all([submitExact('request the first wanted allocation', bob, { ...intent, operationId: 'native-wanted-after-release' }), submitExact('request the second wanted allocation', bob, split)]); // CHANGE
                assert.ok(claims.every(result => ['awaiting-validation', 'delivered'].includes(result.state))); // CHANGE
                await assert.rejects(submitExact('reject the exact excess split request', bob, { ...split, operationId: 'native-wanted-over-split' }, 'EXCHANGE_WANTED_CAPACITY'), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE: retries retain the captured operation and delivery identity.
                await eventually('both split requests reach their distinct supply inventories', async () => { // CHANGE
                    // As for the first request, observe the supplier's accepted records.
                    // Waiting for three unrelated maintenance queues here can exhaust the
                    // observation deadline after both submissions have already arrived.
                    const agreements = (await alice.exchange.list()).agreements;
                    return claims.every(claim => agreements.some(row => row.id === claim.agreementId));
                }, 120000, 50000).catch(error => { retainWorkflowDiagnostic('split agreement delivery', error); throw error; });
                for (const [index, claim] of claims.entries()) { // CHANGE
                    let terms; // CHANGE
                    await eventually('supplier reviews the exact wanted allocation ' + (index + 1), async () => { // CHANGE
                        terms = (await alice.exchange.list({ agreementId: claim.agreementId })).trades[0]; return !!terms; // CHANGE
                    }, 90000, 40000); // CHANGE
                    assert.equal(terms.lines[0].seeds, wantedAllocations[index].seeds); // CHANGE
                    await submitExact('accept wanted allocation ' + (index + 1), alice, { kind: 'trade.accept', target: claim.agreementId, operationId: 'accept-wanted-' + index, data: { termsDigest: terms.termsDigest } }); // CHANGE
                    await eventually('wanted allocation ' + (index + 1) + ' is accepted', async () => (await bob.exchange.list({ agreementId: claim.agreementId })).trades[0]?.status === 'accepted', 90000, 90000); // CHANGE: endpoint publication, serialized project verification and private delivery share the existing phase deadline; a valid composed read must not be interrupted at forty seconds.
                    const source = await alice.inventories.read({ garden: wantedAllocations[index].offer.garden }); // CHANGE
                    const reserved = Object.values(source.seeds.reservations).filter(row => row.agreementId === claim.agreementId && row.status === 'reserved'); // CHANGE
                    assert.deepEqual(reserved.flatMap(row => row.lines.map(line => line.seeds)), [wantedAllocations[index].seeds]); // CHANGE
                } // CHANGE
                await assert.rejects(submitExact('reject the exact excess accepted split request', bob, { ...split, operationId: 'native-wanted-over-accepted-split' }, 'EXCHANGE_WANTED_CAPACITY'), { code: 'EXCHANGE_WANTED_CAPACITY' }); retainProfile = false; // CHANGE: uncertain delivery cannot masquerade as a verified capacity rejection.
            } // CHANGE
            successful = true; return; // CHANGE
        } // CHANGE
        await submitExact('approve exact seed request', alice, { kind: 'trade.accept', target: agreementId, operationId: 'native-approval', data: { termsDigest: offered.termsDigest } }); // CHANGE
        await eventually('both approvals are accepted', async () => (await alice.exchange.list({ agreementId })).trades[0]?.status === 'accepted', 90000, 40000).catch(error => { retainWorkflowDiagnostic('accepted approvals', error); throw error; }); // CHANGE: retain coordinator and source diagnostics when acceptance cannot converge.
        assert.equal((await alice.inventories.read({ garden })).seeds.items[0].seeds, 50); // CHANGE
        assert.equal((await bob.inventories.read({ garden: receivingGarden })).seeds.items[0].seeds, 50); // CHANGE
        let activeTerms = offered.termsDigest; // CHANGE
        if (trading === 'amend') { // CHANGE
            const revisedLines = offered.lines.map(line => ({ ...line, seeds: line.seeds + 5 })); // CHANGE
            await submitExact('propose amended whole-line quantities', alice, { kind: 'trade.amend', target: agreementId, operationId: 'native-amendment', data: { lines: revisedLines } }); // CHANGE
            let proposal; // CHANGE
            await eventually('the original quantity stays in force during review', async () => { // CHANGE
                const trade = (await bob.exchange.list({ agreementId })).trades[0]; // CHANGE
                if (!trade?.amendment) return false; // CHANGE
                assert.equal(trade.lines[0].seeds, amount); proposal = trade.amendment; return true; // CHANGE
            }, 90000, 40000); // CHANGE
            await submitExact('approve the exact amended quantities', bob, { kind: 'trade.amend.accept', target: agreementId, operationId: 'native-amendment-approval', data: { proposalId: proposal.id } }); // CHANGE
            let reportedStage; // CHANGE
            await eventually('both sources activate the accepted revised terms', async () => { // CHANGE
                const diagnostics = [bob, alice].map(owner => owner.daemon.exchange.status().find(row => row.agreementId === agreementId)); // CHANGE
                const stage = JSON.stringify(diagnostics.map(row => [row?.preparationState, row?.preparationReason, row?.sourceReason])); // CHANGE
                if (reportedStage !== stage) { reportedStage = stage; console.log('NATIVE_AMENDMENT_PROGRESS:', stage); } // CHANGE
                const trade = (await alice.exchange.list({ agreementId })).trades[0]; // CHANGE
                if (!trade || trade.amendmentStage || trade.lines[0].seeds !== revisedLines[0].seeds) { // CHANGE
                    const runtime = bob.daemon.exchange.status().find(row => row.agreementId === agreementId); // CHANGE
                    throw new Error(trade?.amendmentReason || runtime?.preparationReason || runtime?.sourceReason || ('Waiting for the amended terms · ' + (trade?.amendmentStage || trade?.status || 'read pending'))); // CHANGE
                } // CHANGE // CHANGE
                activeTerms = trade.termsDigest; return trade.status === 'accepted'; // CHANGE
            }, 90000, 40000); // CHANGE
            amount = revisedLines[0].seeds; // CHANGE
        } // CHANGE
        // An agreement read creates a signed request and a replicated reply.
        // Observe the local source debit first so polling cannot crowd out its proof.
        async function verifyDebit(label, command, source, project, item, expected, recipient) {
            let attempts = 0;
            await eventually(label, async () => {
                const stock = (await source.inventories.read({ garden: project })).seeds.items[item];
                const debited = stock.seeds === expected;
                recordTransition(command, debited ? 'debited' : 'awaiting-debit', ++attempts);
                if (!debited) return false;
                const trade = (await recipient.exchange.list({ agreementId })).trades[0];
                const accepted = trade?.handovers.includes(command.data.line);
                recordTransition(command, accepted ? 'handover-accepted' : 'awaiting-handover', attempts);
                return accepted;
            }, 90000, 40000).catch(error => { retainWorkflowDiagnostic(label, error); throw error; });
        }
        const handover = { kind: 'trade.handover', target: agreementId, operationId: 'native-supplier-handover', data: { line: 0, termsDigest: activeTerms } }; // CHANGE
        await submitExact('record the supplier’s whole handover', alice, handover); // CHANGE
        await verifyDebit('source stock debit and accepted handover', handover, alice, garden, 0, 50 - amount, bob); // CHANGE
        const partiallyClosed = trading === 'partial'; // CHANGE
        if (partiallyClosed) { // CHANGE
            await submitExact('propose closing only the remaining barter obligation', bob, { kind: 'trade.close.propose', target: agreementId, operationId: 'native-partial-close', data: {} }); // CHANGE
            await submitExact('accept the exact partial closure', alice, { kind: 'trade.close.accept', target: agreementId, operationId: 'native-partial-accept', data: { proposalId: 'native-partial-close' } }); // CHANGE
            await eventually('the untouched reservation releases independently', async () => { // CHANGE
                const trade = (await bob.exchange.list({ agreementId })).trades[0]; // CHANGE
                return trade?.status === 'closed-partial' && trade.closedLines.includes(1) && trade.handovers.includes(0) && !trade.releasePending?.length; // CHANGE
            }, 90000, 40000); // CHANGE
        } // CHANGE
        const receipt = { kind: 'trade.receive', target: agreementId, operationId: 'native-receiving-receipt', data: { line: 0, termsDigest: activeTerms, cropRef: localCrop, varietyRef: '' } }; // CHANGE
        await submitExact('confirm the separate whole receipt', bob, receipt); // CHANGE
        if (additionalOffer) { // CHANGE
            const secondHandover = { ...handover, operationId: 'native-dill-handover', data: { ...handover.data, line: 1 } };
            await submitExact('record the second sale line handover', alice, secondHandover);
            await verifyDebit('second whole sale line debits the independent stock', secondHandover, alice, garden, 1, 50 - additionalOffer.seeds, bob); // CHANGE
            await submitExact('confirm the second sale line receipt', bob, { ...receipt, operationId: 'native-dill-receipt', data: { ...receipt.data, line: 1, cropRef: receivingSecondCrop } }); // CHANGE
            assert.equal((await bob.inventories.read({ garden: receivingGarden })).seeds.items[1].seeds, 50 + additionalOffer.seeds); // CHANGE
        } // CHANGE
        if (barterAmount && !partiallyClosed) { // CHANGE
            const outgoing = { kind: 'trade.handover', target: agreementId, operationId: 'native-requester-handover', data: { line: 1, termsDigest: offered.termsDigest } }; // CHANGE
            await submitExact('record the requester’s independent whole handover', bob, outgoing); // CHANGE
            await verifyDebit('requester debit follows its own outgoing line', outgoing, bob, receivingGarden, 0, 50 + amount - barterAmount, alice);
            const incoming = { kind: 'trade.receive', target: agreementId, operationId: 'native-supplier-receipt', data: { line: 1, termsDigest: offered.termsDigest, cropRef: reviewed.cropRef, varietyRef: '' } }; // CHANGE
            await submitExact('confirm the supplier’s separate whole receipt', alice, incoming); // CHANGE
        } // CHANGE
        await eventually('receiving stock and completed trade', async () => { // CHANGE
            const trade = (await bob.exchange.list({ agreementId })).trades[0]; // CHANGE
            return trade?.status === (partiallyClosed ? 'closed-partial' : 'completed') && trade.receipts.includes(0); // CHANGE
        }, 90000, 40000); // CHANGE
        await eventually('both source ledgers settle into accepted archives', async () => { // CHANGE
            const inventories = await Promise.all([alice.inventories.read({ garden }), bob.inventories.read({ garden: receivingGarden })]); // CHANGE
            if (!inventories.every(value => !Object.values(value.seeds.receipts).some(row => row.agreementId === agreementId) && !Object.values(value.seeds.reservations).some(row => row.agreementId === agreementId))) return false;
            const trade = (await bob.exchange.list({ agreementId })).trades[0];
            return trade?.sourceSettlementPending === false;
        }, 120000, 40000); // CHANGE
        const exchangedBack = partiallyClosed ? 0 : barterAmount; // CHANGE
        assert.equal((await bob.inventories.read({ garden: receivingGarden })).seeds.items[0].seeds, 50 + amount - exchangedBack); // CHANGE
        const sameReceipt = await submitExact('retry the exact accepted receipt', bob, receipt); // CHANGE
        assert.equal(sameReceipt.state, 'accepted'); // CHANGE
        assert.equal((await bob.inventories.read({ garden: receivingGarden })).seeds.items[0].seeds, 50 + amount - exchangedBack); // CHANGE
        await assert.rejects(bob.exchange.command({ ...receipt, data: { ...receipt.data, cropRef: reviewed.cropRef } }), { code: 'EXCHANGE_OPERATION_COLLISION' }); // CHANGE
        assert.equal((await alice.inventories.read({ garden })).seeds.items[0].seeds, 50 - amount + exchangedBack); // CHANGE
        assert.equal((await bob.daemon.listCanvases()).some(row => row.shareId === target.entry.shareId), false); // CHANGE
        assert.equal(/trellis_seeds_json|owner-workspace/.test(await fs.readFile(receiving.path, 'utf8')), false); // CHANGE
        successful = true; return; // CHANGE
    } // CHANGE
    if (backupOnly) { // NEW: exercise the activated summary and authorized asset protocols over real device transport.
        const pinned = (await alice.daemon.communities.garden({ shareId: entry.entry.shareId, readOnly: true })).bootstrap.payload.data.entry; let authorization; // NEW
        await eventually('native fresh signed directory summary', async () => { const result = await bob.daemon.communities.current({ entry: pinned, operation: 'authorizedProof', selection: { shareId: target.entry.shareId, diagramId: target.entry.diagramId, identityIds: [bob.identityId] } }); if (result.status === 'invalid' && result.code !== 'PROOF_POSITION_CHANGED') throw new Error(result.code); authorization = result; return result.status === 'live-trusted'; }); // NEW
        const selected = await bob.daemon.communities.readProof(pinned, authorization.proof, { authorization: authorization.authorization }), photo = selected.require('evidence', target.entry.shareId).payload.projectImages.full; // NEW
        await assert.rejects(bob.daemon.communities.current({ entry: pinned, operation: 'image', identityId: 'outsider', diagramId: target.entry.diagramId, slot: 'full', ref: photo.ref }), { code: 'PROOF_SCOPE' }); // NEW
        await eventually('native authorized image dependency delivery', async () => { refreshDirectories(); const image = await bob.daemon.communities.current({ entry: pinned, operation: 'image', identityId: bob.identityId, diagramId: target.entry.diagramId, slot: 'full', ref: photo.ref }); return image.dataUrl === fullImage.dataUrl; }); // NEW
    } // NEW
    if (!backupOnly) { // NEW: independently qualify backup readiness without changing the complete departure scenario.
    await alice.daemon.stop(); // CHANGE
    const request = await runtimeOperation('queue offline access request', () => bob.communities.requestAccess({ communityId: community.communityId, diagramId: target.entry.diagramId, preset: 'visitor', note: 'Queued while the manager is offline' })); assert.equal(request.status, 'queued'); // CHANGE
    await alice.daemon.start(); // NEW
    await eventually('Offline request delivery', async () => { refreshDirectories(); return (await alice.communities.listRequests()).requests.some(r => r.id === request.id && r.canDecide); }); // CHANGE: reuse coalesced maintenance so each observation only reads verified request delivery.
    await runtimeOperation('detach entry directory', () => alice.communities.detachGarden({ communityId: community.communityId, diagramId: entry.entry.diagramId })); // CHANGE
    // Observe signed state separately from maintenance. A slow refresh on one peer
    // must not consume both peers' observation budget or block the other refresh.
    await eventually('Directory membership loss', async () => {
        refreshDirectories([bob]);
        return (await bob.communities.list()).communities.length === 0;
    });
    assert.equal((await bob.communities.listRequests()).requests[0].id, request.id); // NEW
    const incoming = (await alice.communities.listRequests()).requests.find(r => r.id === request.id); await runtimeOperation('approve private access', () => alice.communities.decideAccess({ requestId: request.id, approved: true, preset: 'visitor', scopes: incoming.scopes })); // CHANGE
    await eventually('Private response after directory exit', async () => {
        refreshDirectories();
        return (await bob.communities.listRequests()).requests.some(row => row.id === request.id && row.status === 'approved');
    });
    await eventually('Approved access publishes its library entry', async () => { // CHANGE: receipt arrival and local catalog publication are separate asynchronous boundaries.
        refreshDirectories([bob]);
        return (await bob.library.list()).gardens.some(g => g.diagramId === target.entry.diagramId);
    }); // CHANGE: retain the unavailable/no-download assertions after the entry itself has arrived.
    assert.ok((await bob.library.list()).gardens.some(g => g.diagramId === target.entry.diagramId && !g.available)); assert.equal((await bob.daemon.listCanvases()).length, 1); // CHANGE
    await eventually('Membership after approved access', async () => {
        refreshDirectories();
        return (await bob.communities.list()).communities.some(entry => entry.id === community.communityId);
    });
    } // NEW
    const backupTarget = await runtimeOperation('create native backup target', () => alice.garden('Native automatic backup', true)); // CHANGE
    await alice.communities.addGarden({ communityId: community.communityId, diagramId: backupTarget.entry.diagramId }); // CHANGE
    await runtimeOperation('transfer directory administration', () => alice.communities.setAdministrators({ communityId: community.communityId, identityIds: [bob.identityId] })); // CHANGE
    const bobDevice = (await bob.daemon.getTransportIdentity()).deviceId; let backupCopy, lastBackupState;
    await eventually('automatic native backup verified readiness', async () => { // CHANGE
        refreshDirectories(); // CHANGE: coalesce maintenance outside the bounded readiness observation; native background polls drive replication.
        const ready = (await bob.communities.listBackups({ communityId: community.communityId })).backups.find(row => row.shareId === backupTarget.entry.shareId); // CHANGE
        backupCopy = (await bob.daemon.listCanvases()).find(row => row.shareId === backupTarget.entry.shareId);
        const state = JSON.stringify({ offered: !!ready, automatic: ready?.automatic, enabled: ready?.enabled,
            verified: ready?.ready, registered: !!backupCopy, available: backupCopy?.available });
        if (state !== lastBackupState) { console.log('NATIVE_BACKUP_READINESS:', state); lastBackupState = state; }
        return ready?.automatic === true && ready.ready === true && backupCopy?.available;
    }, 120000); // CHANGE
    const replica = inspectDiagram(await fs.readFile(backupCopy.path, 'utf8')); assert.equal(replica.store.users.some(user => user.portableIdentityId === bob.identityId), false, 'automatic backup does not create a personal garden account'); // CHANGE
    const authority = await alice.daemon.libraryDescriptor(backupTarget.entry.shareId); assert.equal(authority.members.some(row => row.deviceId === bobDevice), false); // CHANGE
    const retained = await fs.readFile(backupCopy.path, 'utf8'); let detachFailure; // CHANGE
    await eventually('detach the verified native backup garden', async () => { // CHANGE: concurrent evidence publication may definitively reject this proposal's old directory revision.
        if (detachFailure && detachFailure.message !== 'The community changed while this proposal was pending.') throw detachFailure; // CHANGE: uncertain or unrelated failures cannot authorize another submission.
        if (detachFailure) { // CHANGE: mutate also refreshes after acceptance, so check whether the target is already detached before retrying.
            const current = (await bob.communities.list()).communities.find(row => row.id === community.communityId); // CHANGE
            if (!current) throw detachFailure; // CHANGE: lost community access cannot prove successful detachment.
            if (!current.gardens.some(row => row.diagramId === backupTarget.entry.diagramId)) return true; // CHANGE
        } // CHANGE
        try { await bob.communities.detachGarden({ communityId: community.communityId, diagramId: backupTarget.entry.diagramId }); return true; } // CHANGE
        catch (error) { detachFailure = error; throw error; } // CHANGE: retry only the known precommit revision rejection, with fresh authority and unchanged target.
    }, 90000, 40000); // CHANGE
    await eventually('native detached backup authority revoked', async () => { // CHANGE
        refreshDirectories(); // CHANGE: observe revocation without serially rerunning both devices' maintenance inside one check.
        const current = await alice.daemon.communities.garden({ shareId: backupTarget.entry.shareId, identityId: alice.identityId }); // CHANGE
        return !current.proof.payload.backupApproval && !(await bob.communities.listBackups({ communityId: community.communityId })).backups.some(row => row.shareId === backupTarget.entry.shareId); // CHANGE
    }, 90000); assert.equal(await fs.readFile(backupCopy.path, 'utf8'), retained); // CHANGE
    successful = true; // NEW
} // CHANGE

test('geographic publication and withdrawal across four real peers',options,t=>scenario(t,{geographic:true})); // NEW
test('real peers deliver departed-member access and automatically replicate and detach community backup', options, t => scenario(t)); // CHANGE
test('real owners publish, request, approve and fulfill a gift without sharing the source canvas', options, t => scenario(t, { trading: 'gift' })); // CHANGE
test('real owners complete a multi-crop sale with each original quote and currency', options, t => scenario(t, { trading: 'sale' })); // CHANGE
test('real owners reserve and transfer both barter directions independently', options, t => scenario(t, { trading: 'barter' })); // CHANGE
test('real owners cancel a delivered request and fence delayed supplier approval', options, t => scenario(t, { trading: 'cancel' })); // CHANGE
test('real owners approve revised terms and transfer the amended whole quantity', options, t => scenario(t, { trading: 'amend' })); // CHANGE
test('real owners serialize wanted holds and reuse released capacity', { ...options, timeout: 900000 }, t => scenario(t, { trading: 'wanted' })); // CHANGE: two independent inventories, planned handoff, release and two accepted allocations need a larger case budget; every command and observation retains its own shorter bound.
test('real owners close remaining barter obligations and receive the already transferred line', options, t => scenario(t, { trading: 'partial' })); // CHANGE

test('real peers qualify automatic backup and detach independently of directory departure', options, t => scenario(t, { backupOnly: true })); // NEW
