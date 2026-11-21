/** CSA transport uses bounded per-device request/reply heads in the existing private metadata folders. */ // NEW
import path from 'node:path';
import { canonical, digest, makeId, safeId, verifyRecord } from './trellis-share-protocol.js';
import { readJson } from './trellis-input-policy.js';
import { createCsaOwner } from './trellis-csa-owner.js';
import { requireExchangePositionProgress, verifyExchangeCoordinatorEndpoint } from './trellis-exchange-evidence.js';
import { communityDevices } from './trellis-coordinator-policy.js';
import { verifyGardenEvidence } from './trellis-community-protocol.js'; // NEW

const same = (a, b) => canonical(a) === canonical(b);
const missing = filename => readJson(filename).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
const unavailable = () => Object.assign(new Error('The CSA operation is awaiting a verified coordinator response.'), { code: 'CSA_PENDING' });
const wait = () => new Promise(resolve => setTimeout(resolve, 50));
export function csaContactId(anchor) { return 'csa-' + digest(canonical(anchor)); }

/** Authority is supplied by the accepted community state and current project membership. */ // NEW
export function createCsaRuntime({ profile, canvases, storeFor, transport, configureChannel, writeAtomic, writeImmutable, isOnline, isNewBusinessReady = () => true, announce = async () => {}, now = Date.now, onChange = () => {} }) {
    const diagnostics = new Map(); // NEW
    const owners = new Map(), tasks = new Set(), queues = new Map(), published = new Map(), handled = new Map();
    let timer, ticking, generation = 0, stopped = false; // CHANGE
    const directory = anchor => path.join(profile, 'exchange-channels', csaContactId(anchor));
    const anchorFor = canvas => ({ shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey });
    const currentCanvas = anchor => canvases().find(canvas => same(anchorFor(canvas), anchor));
    const usable = canvas => !stopped && isOnline() && canvas && !canvas.paused && !canvas.revoked && !canvas.pending && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced;
    async function current(entry) {
        const result = await transport.current({ entry, operation: 'snapshot' });
        if (result.pending) throw unavailable(); return result.state;
    }
    async function authorize(canvas, request, season, accepted) {
        const entry = season?.entry || accepted.community?.bootstrap?.payload?.data?.entry;
        if (!entry || request.communityId !== entry.id || !usable(canvas)) throw unavailable();
        const kind = request.operation?.kind; // NEW
        if (['csa.publish', 'csa.republish', 'csa.request', 'csa.increase'].includes(kind) || kind === 'csa.decide' && request.operation.data.accept === true) { // NEW
            const health = await transport.current({ entry, operation: 'availability' }); // NEW
            if (health.online !== true || !isNewBusinessReady(canvas)) throw unavailable(); // NEW
        } // NEW
        const state = await current(entry), endpoint = request.endpoint?.payload;
        if (!endpoint || !verifyRecord(request.endpoint, endpoint.publicKey)) throw new Error('Invalid CSA endpoint.');
        const proofs = [...state.evidence.values()].map(record => record.payload);
        const identity = proofs.flatMap(proof => proof.members).find(member => member.identityId === request.identityId && member.devices.some(device => device.deviceId === endpoint.deviceId && device.publicKey === endpoint.publicKey));
        if (!identity) throw Object.assign(new Error('Current subscriber identity and device access are unavailable.'), { code: 'CSA_ACCESS_UNAVAILABLE' });
        return { identityId: identity.identityId, deviceId: endpoint.deviceId, member: state.members.has(identity.identityId) && accepted.community?.binding?.communityId === entry.id, memberIdentities: [...state.members], entry };
    }
    function ownerFor(canvas) {
        let owner = owners.get(canvas.shareId);
        if (!owner || owner.canvas !== canvas) {
            owner = { canvas, service: createCsaOwner({ canvas, store: storeFor(canvas), transport, writeImmutable, now, isOnline: () => usable(canvas) && canvas.coordinatorDeviceId === transportDevice, authorize: (request, season, state) => authorize(canvas, request, season, state) }) };
            owners.set(canvas.shareId, owner);
        }
        return owner.service;
    }
    let transportDevice; // CHANGE
    async function selectedRoute(route) { // NEW
        const own = await transport.endpoint(), filename = path.join(profile, 'csa-routes', csaContactId(route.anchor) + '.json'), retained = await missing(filename); // NEW
        if (retained && (!verifyRecord(retained, own.payload.publicKey) || !same(retained.payload.route.anchor, route.anchor))) throw new Error('Invalid retained CSA coordinator position.'); // NEW
        const advertised = await missing(path.join(directory(route.anchor), 'authority.json')); // CHANGE
        const candidates = [{ route, evidence: route.evidence }, ...(retained ? [retained.payload] : [])]; // NEW
        if (advertised) { // NEW
            const value = advertised.payload, proof = value.evidence, authority = proof?.payload?.coordination?.authority?.payload; // NEW
            verifyGardenEvidence(proof, route.anchor); // NEW
            if (!verifyRecord(advertised, proof.payload.descriptor.coordinatorPublicKey) || value.kind !== 'csa-origin') throw new Error('Invalid current CSA origin.'); // NEW
            candidates.push({ route: { anchor: route.anchor, endpoint: value.endpoint, position: { ...authority.parent, deviceId: authority.deviceId } }, evidence: proof }); // NEW
        } // NEW
        // Compare complete verified ancestry with every position already observed; lagging headers cannot roll it back. // NEW
        const positions = [route.position, ...(retained ? [retained.payload.route.position] : [])]; // NEW
        let selected; // NEW
        for (const candidate of candidates) { // NEW
            if (!candidate.evidence) continue; // NEW
            const proof = verifyGardenEvidence(candidate.evidence, route.anchor); // NEW
            try { verifyExchangeCoordinatorEndpoint(candidate.route.endpoint, proof); } catch (_) { continue; } // CHANGE
            try { for (const position of [...positions, ...(selected ? [selected.route.position] : [])]) requireExchangePositionProgress(position, candidate.evidence, route.anchor); } catch (_) { continue; } // NEW
            const authority = proof.coordination.authority.payload; // NEW
            selected = { route: { anchor: route.anchor, endpoint: candidate.route.endpoint, position: { ...authority.parent, deviceId: authority.deviceId } }, evidence: candidate.evidence }; // NEW
        } // NEW
        if (!selected) throw unavailable(); // NEW
        await writeAtomic(filename, JSON.stringify(await transport.sign({ kind: 'csa-retained-route', ...selected }))); return selected.route; // CHANGE
    } // NEW
    async function originEvidence(canvas, garden) { // NEW
        const source = await storeFor(canvas).exchangeAuthority(garden ? [garden] : undefined, ['publish_csa']); // NEW
        return transport.sign({ ...source.evidence.payload, members: [], exchangeScopes: [], privateAuthority: true }); // NEW
    } // NEW
    async function configure(anchor, devices) {
        const input = { kind: 'exchange', id: csaContactId(anchor), directory: directory(anchor), devices: [...new Set(devices)].sort() };
        await configureChannel(input);
    }
    async function routeFor(canvas) {
        const proof = await storeFor(canvas).exchangeAuthority(undefined, ['publish_csa']), p = proof.evidence.payload.coordination.authority.payload;
        return { anchor: anchorFor(canvas), endpoint: await transport.endpoint(), position: { ...p.parent, deviceId: p.deviceId } };
    }
    /** Caller-selected route is checked against accepted directory evidence by the authenticated facade. */ // NEW
    async function request(route, payload, assertSession = () => {}) {
        const expected = generation; transportDevice = (await transport.endpoint()).payload.deviceId;
        assertSession(); if (stopped || !isOnline()) throw unavailable();
        const local = currentCanvas(route.anchor);
        const value = { ...structuredClone(payload), endpoint: await transport.endpoint() };
        const permitted = () => { assertSession(); if (generation !== expected || stopped || !isOnline()) throw unavailable(); };
        if (usable(local) && local.coordinatorDeviceId === transportDevice) {
            const service = ownerFor(local); permitted();
            const result = value.operation ? await service.command(value) : await service.read(value);
            permitted(); return result;
        }
        const key = canonical([route.anchor, transportDevice]), previous = queues.get(key) || Promise.resolve();
        const task = previous.catch(() => {}).then(async () => {
            permitted(); route = await selectedRoute(route); // CHANGE
            const requestId = makeId(), id = csaContactId(route.anchor), base = directory(route.anchor); // CHANGE
            const prior = (await configureChannel.load?.())?.find(channel => channel.folderId === 'trellis-exchange-' + id);
            await configure(route.anchor, [...(prior?.devices || []), transportDevice, route.endpoint.payload.deviceId]);
            const sealed = await transport.seal({ ...value, requestId }, [route.endpoint], 'csa-request-' + id);
            const filename = path.join(base, 'requests', safeId(transportDevice) + '.json');
            permitted(); await writeAtomic(filename, JSON.stringify(sealed)); await announce(id, base, [filename]);
            const deadline = performance.now() + 30000;
            while (performance.now() < deadline) {
                permitted(); const response = await missing(path.join(base, 'replies', safeId(transportDevice) + '.json'));
                if (response?.payload?.envelopes?.some(recipient => recipient.deviceId === transportDevice)) {
                    const opened = await transport.open(response, 'csa-reply-' + id);
                    if (opened?.requestId === requestId) {
                        requireExchangePositionProgress(route.position, opened.evidence, route.anchor);
                        const evidence = opened.evidence.payload, authority = evidence.coordination.authority.payload;
                        if (response.payload.sender.payload.deviceId !== authority.deviceId || !verifyRecord(response, evidence.descriptor.coordinatorPublicKey)) throw new Error('Invalid CSA coordinator reply.');
                        verifyExchangeCoordinatorEndpoint(response.payload.sender, evidence); permitted(); // NEW
                        const currentRoute = { anchor: route.anchor, endpoint: response.payload.sender, position: { ...authority.parent, deviceId: authority.deviceId } }; // NEW
                        await writeAtomic(path.join(profile, 'csa-routes', csaContactId(route.anchor) + '.json'), JSON.stringify(await transport.sign({ kind: 'csa-retained-route', route: currentRoute, evidence: opened.evidence }))); // NEW
                        permitted(); if (opened.error) throw Object.assign(new Error(opened.error.message), { code: opened.error.code });
                        return opened.result;
                    }
                }
                await wait();
            }
            return { state: 'awaiting-validation', operationId: value.operation?.id };
        });
        queues.set(key, task); tasks.add(task);
        task.finally(() => { tasks.delete(task); if (queues.get(key) === task) queues.delete(key); }).catch(() => {});
        return task;
    }
    async function process(canvas, project, directories, members) {
        const base = directory(anchorFor(canvas)), id = csaContactId(anchorFor(canvas)), service = ownerFor(canvas);
        await configure(anchorFor(canvas), [...members.map(member => member.deviceId), transportDevice]); // CHANGE
        const evidence = await originEvidence(canvas), endpoint = await transport.endpoint(); // NEW
        const authority = await transport.sign({ kind: 'csa-origin', evidence, endpoint }), originFile = path.join(base, 'authority.json'); // NEW
        if (!same(await missing(originFile), authority)) { await writeAtomic(originFile, JSON.stringify(authority)); await announce(id, base, [originFile]); } // NEW
        const liveDevices = new Set(members.map(member => canvas.shareId + ':' + member.deviceId)); // NEW
        for (const key of handled.keys()) if (key.startsWith(canvas.shareId + ':') && !liveDevices.has(key)) handled.delete(key); // NEW: departed/revoked devices do not accumulate active response stamps.
        for (const member of members) {
            const filename = path.join(base, 'requests', safeId(member.deviceId) + '.json'), sealed = await missing(filename);
            if (!sealed || !verifyRecord(sealed, member.publicKey)) continue;
            const stamp = digest(canonical(sealed)), key = canvas.shareId + ':' + member.deviceId;
            if (handled.get(key) === stamp) continue;
            const value = await transport.open(sealed, 'csa-request-' + id);
            if (!value || value.endpoint?.payload.deviceId !== member.deviceId || !verifyRecord(value.endpoint, member.publicKey) || value.identityId !== member.userId) continue;
            let result, error;
            try { result = value.operation ? await service.command(value) : await service.read(value); }
            catch (failure) {
                if (!['CSA_REJECTED', 'CSA_ACCESS_UNAVAILABLE'].includes(failure.code)) continue;
                error = { code: failure.code, message: failure.message };
            }
            if (!usable(canvas)) return;
            const evidence = await originEvidence(canvas, (await service.inspect(value.seasonId))?.garden || value.operation?.data?.garden); // CHANGE
            const response = await transport.seal({ requestId: value.requestId, evidence, ...(error ? { error } : { result }) }, [value.endpoint], 'csa-reply-' + id);
            await service.authorizeDelivery(value, result?.owner === true); // CHANGE: recheck recipient identity and producer privileges after encryption and before delivery.
            if (!usable(canvas)) return;
            const output = path.join(base, 'replies', safeId(member.deviceId) + '.json');
            await writeAtomic(output, JSON.stringify(response)); await announce(id, base, [output]); handled.set(key, stamp); onChange();
        }
        const seasons = await service.seasons(), livePublications = new Set(seasons.map(head => canvas.shareId + ':' + head.id)); // NEW
        for (const key of published.keys()) if (key.startsWith(canvas.shareId + ':') && !livePublications.has(key)) published.delete(key); // NEW
        for (const head of seasons) { // CHANGE
            const season = await service.inspect(head.id); if (!season?.publication) continue;
            const directory = directories.get(season.communityId); if (!directory) continue; // NEW
            const { state, entry } = directory; // NEW
            if (project.community?.binding?.communityId !== season.communityId) { // NEW
                if (season.state === 'ended' && !state.exchangeListings?.[season.id]) await service.archiveClosed(season.id); // NEW
                continue; // NEW
            } // NEW
            const route = await routeFor(canvas), stamp = canonical([season.id, season.offerRevision, route.endpoint]);
            const publicationKey = canvas.shareId + ':' + season.id; // NEW
            if (published.get(publicationKey) === stamp || !state.members.has(season.owner)) continue; // CHANGE
            const listing = { id: season.id, communityId: season.communityId, garden: season.garden, name: season.name, year: season.year, start: season.pickups[0].plannedDate, end: season.pickups.at(-1).plannedDate, weekday: season.recurrence.weekday, currency: season.currency, timeZone: season.timeZone, sizes: season.sizes, capacity: season.capacity, area: season.area, operator: season.owner, offerRevision: season.offerRevision, visible: season.visible, pickupDates: season.pickups.filter(row => !row.cancelled).map(row => ({ id: row.id, date: row.date, opensAt: row.window.opensAt, closesAt: row.window.closesAt })), recurrence: season.recurrence, csaRoute: route };
            if (!usable(canvas)) return; // NEW
            const result = await transport.publishCsa({ canvas, entry, advertisement: { id: season.id, type: 'program', garden: season.garden, listing } });
            const accepted = result.state?.exchangeListings?.[season.id]; // CHANGE
            if (accepted?.offerRevision === season.offerRevision && same(accepted.csaRoute?.endpoint || null, route.endpoint)) { published.set(publicationKey, stamp); if (season.state === 'ended') await service.archiveClosed(season.id); onChange(); } // CHANGE: a pending directory can retain the same offer revision at the old coordinator; acknowledge only this endpoint before suppressing retries or archiving.
        }
    }
    async function tick() {
        if (ticking || stopped || !isOnline()) return ticking;
        const expected = generation;
        ticking = (async () => {
            transportDevice = (await transport.endpoint()).payload.deviceId;
            const liveProjects = new Set(canvases().map(canvas => canvas.shareId)); // NEW
            for (const key of owners.keys()) if (!liveProjects.has(key)) owners.delete(key); // NEW
            for (const cache of [handled, published]) for (const key of cache.keys()) if (![...liveProjects].some(id => key.startsWith(id + ':'))) cache.delete(key); // NEW: runtime caches follow current projects/devices/seasons, not lifetime participation.
            diagnostics.clear(); // NEW: report current failures rather than retaining obsolete routes indefinitely.
            for (const canvas of canvases()) {
                if (generation !== expected || !isOnline()) return;
                if (!usable(canvas) || canvas.coordinatorDeviceId !== transportDevice) continue;
                try { // CHANGE
                    const store = storeFor(canvas); if (store.csaWorkAvailable?.() === false) continue; // NEW: ordinary projects do not enter CSA polling or directory reads.
                    let accepted = await store.snapshot(); if (generation !== expected || !usable(canvas)) return; // CHANGE: cancellation drains the original verification before constructing an owner service.
                    if (await ownerFor(canvas).maintainContacts(accepted)) accepted = await store.snapshot(); // CHANGE: only a committed compaction requires a second accepted-state read.
                    const entry = accepted.community?.bootstrap?.payload?.data?.entry, contacts = await ownerFor(canvas).contactEntries(); // CHANGE
                    const routes = new Map(); // NEW
                    for (const contact of contacts) routes.set(contact.entry.id, { entry: contact.entry }); // CHANGE
                    if (entry) routes.set(entry.id, { entry, current: true }); // CHANGE
                    if (!routes.size) continue; // NEW
                    const directories = new Map(), devices = new Map(); // NEW
                    for (const route of routes.values()) { // NEW
                        try { // NEW
                            const state = await current(route.entry); directories.set(route.entry.id, { entry: route.entry, state }); // NEW
                            const selected = route.current ? communityDevices(state) : []; // NEW
                            for (const proof of state.evidence.values()) for (const identity of proof.payload.members) for (const device of identity.devices) selected.push({ ...device, userId: identity.identityId }); // CHANGE: transport connectivity is not enrollment access; authorize() and authorizeDelivery() recheck every authenticated request and recipient.
                            for (const device of selected) { const previous = devices.get(device.deviceId); if (previous && (previous.publicKey !== device.publicKey || previous.userId !== device.userId)) throw new Error('CSA contact device bindings conflict.'); devices.set(device.deviceId, device); } // NEW
                        } catch (error) { if (generation === expected && !stopped) diagnostics.set(route.entry.id, { code: error.code || 'CSA_PENDING', message: error.message }); } // NEW
                    } // NEW
                    await process(canvas, accepted, directories, [...devices.values()]); // CHANGE
                } catch (error) { if (generation === expected && !stopped) diagnostics.set(canvas.shareId, { code: error.code || 'CSA_PENDING', message: error.message }); } // CHANGE // CHANGE
            }
        })().catch(error => { if (generation === expected && !stopped) diagnostics.set('transport', { code: error.code || 'CSA_PENDING', message: error.message }); }).finally(() => { ticking = null; }); // CHANGE
        return ticking;
    }
    return { status: () => [...diagnostics.values()], request, tick, routeFor, start() { stopped = false; if (!timer) { void tick(); timer = setInterval(() => { void tick(); }, 1000); timer.unref(); } }, cancel() { stopped = true; generation++; clearInterval(timer); timer = null; owners.clear(); handled.clear(); published.clear(); }, drain: () => Promise.allSettled([ticking, ...tasks].filter(Boolean)) };
}
