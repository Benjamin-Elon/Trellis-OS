/** CSA heads and decisions share the garden's accepted Exchange queue and encrypted archive. */ // NEW
import path from 'node:path';
import { canonical, digest, safeId, inspectDiagram } from './trellis-share-protocol.js';
import { createExchangeVault } from './trellis-exchange-vault.js';
import { createExchangeArchive } from './trellis-exchange-archive.js';
import { createOwnerWorkspaces, workspaceId, ownerFacts, workspacePrincipal } from './trellis-owner-workspace.js';
import { savedCsaPlan, projectSavedCsa, assertCsaPublication } from './trellis-csa-projection.js'; // CHANGE
import { createCsaSeason, applyCsaOperation, csaMemberView, csaPlanLock, csaFailure, csaActivityRows, expectedBasket, basketLabels } from './trellis-csa-domain.js';
import { portableProjectXml } from './trellis-reference-snapshots.js'; // NEW
import { permissions, permissionSnapshot } from './trellis-permission-policy.js';
const pos = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash });
const yearKey = (canvas, owner, year) => 'csa-budget-' + digest(canonical([canvas.diagramId, owner, year]));
const assert = (test, message) => { if (!test) csaFailure(message); };

/** Callers provide freshly authenticated identity and device facts, never a renderer permission flag. */ // NEW
export function createCsaOwner({ canvas, store, transport, writeImmutable, authorize, now = Date.now, isOnline = () => false }) {
    const vault = createExchangeVault({ canvas, transport, writeImmutable });
    const archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable });
    const workspaces = createOwnerWorkspaces({ canvas, transport, writeImmutable });
    const available = () => { if (!isOnline()) throw Object.assign(new Error('Connect the active CSA project coordinator.'), { code: 'EXCHANGE_OFFLINE' }); };
    async function find(state, id) {
        safeId(id); const head = state.exchangeRecords?.[id];
        if (head) return head;
        const address = state.exchangeArchiveRoot && (await archive.lookup(state.exchangeArchiveRoot, id)).value;
        return address ? archive.readHead(address) : null;
    }
    async function open(state, id) {
        const head = await find(state, id); if (!head) return null;
        assert(head.type === 'program' && head.csa?.version === 1, 'Choose an accepted CSA season.');
        return { head, value: await vault.openAcceptedHead(head, digest(canonical(head)), await vault.load(state)) };
    }
    function owner(state, identityId, garden, endpoint) { // CHANGE
        const parsed = inspectDiagram(state.xml), user = parsed.store.users?.find(user => user.portableIdentityId === identityId && !user.disabled);
        return !!user && !!garden && canvas.members.some(member => member.userId === user.id && member.deviceId === endpoint?.deviceId && member.publicKey === endpoint?.publicKey) && permissions.authorize(permissionSnapshot(parsed), user.id, 'publish_csa', canonical([garden.pageId || '', garden.gardenId]), now()).allowed;
    }
    function hasPublisher(state, season) {
        if (state.ownerWorkspaceProtocol !== 3) return true;
        const publisher = season.operator || season.owner;
        const user = inspectDiagram(state.xml).store.users.find(row => row.portableIdentityId === publisher && row.admin && !row.disabled);
        return !!user && canvas.members.some(device => device.userId === user.id);
    }
    async function context(state, request, season) {
        const member = await authorize(request, season, state);
        assert(member?.identityId && member.deviceId, 'Current authenticated CSA device access is required.');
        let producer = owner(state, member.identityId, season?.garden || request.operation?.data?.garden || request.garden, request.endpoint?.payload); // NEW
        // A closed season can outlive its source garden. Check today's roster and
        // device binding before allowing the producer to finish settlement.
        const shared = state.ownerWorkspaceProtocol === 3;
        if (!producer && season?.state === 'ended' && (shared || season.owner === member.identityId)) {
            const user = inspectDiagram(state.xml).store.users?.find(user => user.portableIdentityId === member.identityId);
            if (user && (!shared || user.admin === true && !user.disabled) && canvas.members.some(device =>
                device.userId === user.id && device.deviceId === member.deviceId && device.publicKey === request.endpoint?.payload?.publicKey)) {
                workspacePrincipal(state, canvas, user.id, member.deviceId, member.identityId, now());
                producer = true;
            }
        }
        return { ...member, owner: producer, enrolled: !!season && Object.values(season.enrollments || {}).some(row => row.member === member.identityId), garden: season?.garden || request.operation?.data?.garden || request.garden, communityId: season?.communityId || request.communityId };
    }
    async function source(state, season, replacementPlan) {
        const scope = { projectId: canvas.diagramId, ownerIdentityId: season.owner }, workspace = await workspaces.read(state, scope);
        const xml = await portableProjectXml(state.xml, canvas.folderPath); // CHANGE
        const facts = ownerFacts(xml, season.owner); // NEW
        const plan = replacementPlan ? globalThis.TrellisOwnerWorkspaceCore.planDefinitions(replacementPlan, facts.references[0], facts.references) : null; // NEW
        const value = plan ? { ...workspace.value, plans: { ...workspace.value.plans, [season.year]: plan } } : workspace.value;
        return { workspace, value, xml, saved: { ...savedCsaPlan({ xml, ...pos(state), headHash: state.headHash }, season.garden, season.year, value), lock: csaPlanLock(value.plans[String(season.year)]) } };
    }
    async function indexed(state, root, key) {
        const address = root && (await archive.lookup(root, key)).value;
        if (!address) return null;
        const head = await archive.readHead(address);
        return vault.openAcceptedHead(head, address, await vault.load(state));
    }
    async function put(state, root, key, value) {
        const head = { id: key, ...await vault.sealHead(value, key, await vault.load(state)) }, address = await archive.storeHead(head);
        return (await archive.prepare(root || null, key, address)).afterRoot;
    }
    async function prepareHead(state, prior, id, garden, value, requestHash, csa, archived = false) {
        const head = { id, type: 'program', garden, csa, revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition: pos(state), ...await vault.sealHead(value, id, await vault.load(state)) };
        if (state.exchangeArchiveRoot || archived) {
            const address = archived ? await archive.storeHead(head) : null;
            const change = await archive.prepare(state.exchangeArchiveRoot || null, id, address);
            head.archiveChange = { ...change, archived, ...(prior && !state.exchangeRecords?.[id] ? { priorHead: prior } : {}) };
        }
        return head;
    }
    /** Summaries use one accepted counter per recipient, while full entries occupy the point archive. */ // NEW
    async function histories(state, season, output, operation) {
        for (const message of output.messages) {
            const key = 'thread-' + digest(canonical([season.id, message.identityId])), pointer = season.history[message.identityId] || { count: 0, root: null };
            const sequence = pointer.count + 1;
            pointer.root = await put(state, pointer.root, key + '-' + sequence, { ...message, sequence });
            pointer.count = sequence; season.history[message.identityId] = pointer;
            const activity = season.activity[message.identityId] ||= { count: 0, read: 0 };
            if (message.actor !== message.identityId) activity.count++;
            activity.at = message.at; activity.message = message.text; activity.operationId = operation.id; // CHANGE
            if (message.enrollmentId) { // NEW
                season.activityByEnrollment ||= {}; season.activityByEnrollment[message.enrollmentId] ||= {}; // NEW
                const progress = season.activityByEnrollment[message.enrollmentId][message.identityId] ||= { count: 0, read: 0 }; // NEW
                if (message.actor !== message.identityId) { progress.count++; if (['csa.message', 'csa.bulk', 'csa.pickup.change', 'csa.end'].includes(message.kind)) progress.messages = (progress.messages || 0) + 1; } // NEW
                progress.at = message.at; progress.message = message.text; progress.operationId = operation.id; // NEW
            } // NEW
        }
        for (const evidence of output.evidence) season.evidenceRoot = await put(state, season.evidenceRoot, 'collection-' + digest(canonical([evidence.enrollmentId, evidence.id])), evidence);
    }
    function forecastBudget(season, budget, at) {
        const held = structuredClone(budget?.used || {});
        const week = day => { const date = new Date(day + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7); return date.toISOString().slice(0, 10); };
        for (const pickup of season.pickups) {
            if (pickup.cancelled || !pickup.frozen && pickup.window.opensAt > at) continue;
            for (const item of season.allocations[pickup.id] || []) {
                const resource = season.resources[item.cropKey], key = canonical([week(pickup.date), resource.key]); // CHANGE
                held[key] = (held[key] || 0) + item.rows.reduce((total, row) => total + row.allocated, 0) * (item.unit === 'plant' ? resource.kgPerPlant : 1);
            }
        }
        return held;
    }
    async function previewFor(state, season) {
        const { value, xml } = await source(state, season), at = now();
        const program = { ...season, start: season.pickups[0].plannedDate, end: season.pickups.at(-1).plannedDate, weekday: season.recurrence.weekday, components: season.pickups.flatMap(pickup => pickup.recipe), distributions: {}, completed: {} };
        const budget = (await open(state, yearKey(canvas, state.ownerWorkspaceProtocol === 3 ? null : season.owner, season.year)))?.value, heldSupply = []; // CHANGE
        for (const [key, kg] of Object.entries(budget?.used || {})) { // NEW
            const [date, resource] = JSON.parse(key); // NEW
            for (const [cropKey, crop] of Object.entries(season.resources)) if (crop.key === resource) heldSupply.push({ date, cropKey, kg }); // NEW
        } // NEW
        for (const pickup of season.pickups) { // NEW
            if (pickup.cancelled || !pickup.frozen && pickup.window.closesAt >= at) continue; // NEW
            for (const item of season.allocations[pickup.id] || []) heldSupply.push({ date: pickup.date, cropKey: item.cropKey, kg: item.rows.reduce((sum, row) => sum + row.allocated, 0) * (item.unit === 'plant' ? season.resources[item.cropKey].kgPerPlant : 1) }); // NEW
        } // NEW
        const pickupDates = season.pickups.filter(pickup => !pickup.cancelled && !pickup.frozen && pickup.window.closesAt >= at).map(pickup => pickup.date); // NEW
        const forecast = projectSavedCsa({ xml, ...pos(state), headHash: state.headHash }, program, at, value, { pickupDates, heldSupply }); // CHANGE
        const previewRows = season.pickups.filter(pickup => !pickup.cancelled && !pickup.frozen && pickup.window.closesAt >= at).flatMap(pickup => pickup.recipe.map(component => { // NEW
            const required = Object.values(season.enrollments).filter(row => row.status === 'accepted' && row.quote.pickupIds.includes(pickup.id) && row.from <= pickup.plannedDate).reduce((sum, row) => { const terms = (row.changes || []).filter(change => change.from <= pickup.plannedDate && change.quote.pickupIds.includes(pickup.id)).reduce((terms, change) => ({ ...terms, ...change }), row), size = season.sizes.find(size => size.id === terms.sizeId); return sum + globalThis.TrellisAllocationCore.memberQuantity(component.qty, size.multiplier, terms.count, component.unit); }, 0); // NEW
            const available = forecast.supplyByDate[pickup.date]?.[component.cropKey] || 0, crop = value.plans[String(season.year)].crops.find(crop => crop.id === component.cropKey); // NEW
            return { pickupId: pickup.id, date: pickup.date, crop: crop?.name || crop?.plantName || component.cropKey, unit: component.unit, available, required, shortage: Math.max(0, required - available) }; // NEW
        })); // NEW
        return { forecast, previewRows, previewDigest: digest(canonical({ revision: season.revision, forecast })) }; // CHANGE
    }
    async function read(request) {
        available(); const state = await store.snapshot(), found = await open(state, request.seasonId); // CHANGE
        if (!found && request.method === 'outcome') { const actor = await context(state, request, null); assert(actor.owner, 'Only the producer may resolve an unpublished season.'); return { outcome: { state: 'unknown', operationId: request.operationId } }; } // NEW
        assert(found && !found.head.csa.contacts && !found.head.csa.budget, 'The CSA season is unavailable.'); // CHANGE
        const actor = await context(state, request, found.value);
        assert(actor.owner || actor.enrolled || actor.member && found.value.visible, 'Current CSA access is required.');
        if (request.method === 'activity') return { rows: csaActivityRows(found.value, actor.identityId, actor.owner, now()), position: pos(state) }; // NEW
        const season = found.value;
        if (request.method === 'basketPreview') {
            assert(actor.owner, 'Only the owner can review sharing.');
            const plan = (await source(state, season)).value.plans[String(season.year)];
            const basket = expectedBasket(season, basketLabels(season, plan));
            return { owner: true, basket, previewDigest: digest(canonical(basket)) };
        }
        const accepted = Object.values(season.enrollments).some(row => row.member === actor.identityId && row.status === 'accepted');
        if (request.method === 'basket') {
            assert(actor.member && (season.visible || accepted), 'Current community membership is required.');
            return { basket: expectedBasket(season) };
        }
        const result = { season: csaMemberView(season, actor.identityId, actor.owner), position: pos(state), owner: actor.owner };
        if (actor.owner && state.ownerWorkspaceProtocol === 3) {
            result.projectOwned = true;
            result.needsPublisher = season.visible && !hasPublisher(state, season);
        }
        if (actor.owner && season.fulfillment && !inspectDiagram(state.xml).store.users.some(u=>u.portableIdentityId===actor.identityId && u.admin && !u.disabled))
            for (const pickup of result.season.pickups) delete pickup.location;
        if (request.method === 'read' && actor.member && accepted && season.basketLabels) result.basket = expectedBasket(season);
        if (request.method === 'plan') { assert(actor.owner, 'Only the owner may read the saved plan.'); result.plan = (await source(state, found.value)).value.plans[String(found.value.year)]; } // NEW
        if (request.method === 'preview') { assert(actor.owner, 'Only the owner previews forecasts.'); Object.assign(result, await previewFor(state, found.value)); }
        if (request.method === 'thread') {
            const target = request.enrollmentId && actor.owner ? found.value.enrollments[request.enrollmentId]?.member : actor.identityId; // NEW
            assert(target, 'Choose a subscriber thread.'); // NEW
            const pointer = found.value.history[target] || { count: 0, root: null }, before = request.before === undefined ? pointer.count : Math.min(pointer.count, request.before);
            assert(Number.isSafeInteger(before) && before >= 0, 'Choose a valid private page.');
            const entries = [];
            for (let sequence = before; sequence > Math.max(0, before - 30); sequence--) entries.push(await indexed(state, pointer.root, 'thread-' + digest(canonical([found.value.id, target])) + '-' + sequence));
            result.page = { entries, next: Math.max(0, before - entries.length), through: pointer.count };
        }
        if (request.method === 'outcome') result.outcome = await indexed(state, found.value.outcomeRoot, 'outcome-' + digest(canonical([actor.identityId, request.operationId]))) || { state: 'unknown', operationId: request.operationId };
        available(); const current = await context(await store.snapshot(), request, found.value); // CHANGE
        assert(!actor.owner || current.owner, 'Producer authority changed while reading CSA. Reopen the season.'); return result; // NEW
    }
    /** Delivery rechecks the recipient and any full-owner projection after asynchronous encryption. */ // NEW
    async function authorizeDelivery(request, ownerView, basket) {
        available(); const state = await store.snapshot(), found = await open(state, request.seasonId); // NEW
        const season = found && !found.head.csa.contacts && !found.head.csa.budget ? found.value : null; // NEW
        const actor = await context(state, request, season); // NEW
        assert(!ownerView || actor.owner, 'Producer authority changed before private delivery.'); // NEW
        if (basket && !ownerView) {
            const subscribed = Object.values(season?.enrollments || {}).some(row => row.member === actor.identityId && row.status === 'accepted');
            assert(actor.member && season?.basketLabels && (season.visible || subscribed) &&
                season.state === 'active' && season.offerRevision === basket.offerRevision, 'Basket sharing changed before private delivery.');
        }
    } // NEW
    /** Exact outcomes and a replacement season remain addressable after the old season leaves active heads. */ // NEW
    async function command(request) {
        available(); const operation = structuredClone(request.operation); safeId(operation.id);
        const hash = digest(canonical({ operation, identityId: request.identityId })), acceptedId = 'csa-op-' + digest(canonical([request.identityId, operation.id]));
        const accepted = await store.commitExchange(acceptedId, hash, async initial => {
            let state = initial; const records = [];
            const add = record => { records.push(record); if (record.type === 'vault') state = { ...state, exchangeVault: record }; else state = { ...state, exchangeRecords: { ...state.exchangeRecords, [record.id]: record }, ...(record.archiveChange ? { exchangeArchiveRoot: record.archiveChange.afterRoot } : {}) }; };
            if (!state.exchangeVault) add(await vault.prepare(state, [await transport.endpoint()], hash));
            let found = await open(state, request.seasonId), season = found?.value;
            assert(!found || !found.head.csa.contacts && !found.head.csa.budget, 'Choose an accepted CSA season.'); // NEW
            const actor = await context(state, request, season); operation.at = now();
            let output, corrected;
            if (operation.kind === 'csa.publish') {
                assertCsaPublication(state.xml, operation.data.year); // NEW: enforce at accepted publication, independently of renderer controls and previews.
                assert(!request.seasonId.startsWith('csa-contacts-') && !request.seasonId.startsWith('csa-budget-'), 'Choose a new season identity.'); // NEW
                assert(!found && actor.owner && actor.member, 'Choose a new CSA season as its verified owner.');
                assert(!Object.values(state.exchangeRecords || {}).some(head => head.csa?.active && (state.ownerWorkspaceProtocol === 3 || head.csa.owner === actor.identityId)), 'Close the owner’s active season before publishing a replacement.');
                const draft = { owner: actor.identityId, garden: operation.data.garden, year: operation.data.year };
                const { saved } = await source(state, draft);
                const head = state.exchangeRecords?.['farm-settings'], farm = head?.farm;
                assert((operation.data.farmRevision || 0) === (farm?.revision || 0), 'Farm settings changed. Preview the schedule again.');
                const publication = { ...operation.data, id:request.seasonId };
                if (farm) {
                    assert(farm.pickup || farm.delivery, 'Enable pickup or local delivery in Exchange settings before publishing a farm share.');
                    publication.area = farm.area;
                    publication.location = farm.pickup ? (await vault.openAcceptedHead(head,digest(canonical(head)),await vault.load(state))).address : '';
                }
                season = createCsaSeason(publication, saved, actor, operation.at, farm);
                season.entry = actor.entry; season.contacts = {}; output = { season, messages: [], evidence: [], result: { state: 'accepted', seasonId: season.id } };
            } else {
                assert(found, 'The CSA season is unavailable.');
                if (operation.kind === 'csa.request') assert(hasPublisher(state, season), 'A current Project Owner must republish this offer before accepting new requests.');
                const trusted = operation.kind === 'csa.apply' ? await previewFor(state, season) : {};
                if (operation.kind === 'csa.basket.share' && operation.data.enabled && actor.owner && actor.member) {
                    const plan = (await source(state, season)).value.plans[String(season.year)];
                    trusted.labels = basketLabels(season, plan);
                }
                if (operation.kind === 'csa.correct') {
                    const current = await source(state, season, operation.data.plan); trusted.correctedSource = current.saved; corrected = current;
                }
                try { output = applyCsaOperation(season, operation, actor, trusted); } // CHANGE
                catch (error) { // NEW
                    if (error.code !== 'CSA_REJECTED') throw error; // NEW
                    output = { season, messages: [], evidence: [], result: { state: 'rejected', code: error.code, reason: error.message, seasonId: season.id } }; // NEW
                    corrected = null; // NEW
                } // NEW
                season = output.season;
                if (state.ownerWorkspaceProtocol === 3 && output.result.state === 'accepted') {
                    // The original seller retains sales and enrollment history. Only a signed
                    // publication action can name a replacement operator for the directory.
                    season.owner = found.value.owner;
                    if (operation.kind === 'csa.republish' ||
                        (['csa.withdraw', 'csa.end'].includes(operation.kind) && !hasPublisher(state, season)))
                        season.operator = actor.identityId;
                }
            }
            season.contacts ||= {};
            season.contacts[actor.identityId] = { endpoint: request.endpoint, deviceId: actor.deviceId, identityId: actor.identityId, ...(actor.anchor ? { anchor: actor.anchor } : {}) };
            await histories(state, season, output, operation);
            const result = { ...output.result, operationId: operation.id, requestHash: hash };
            season.outcomeRoot = await put(state, season.outcomeRoot, 'outcome-' + digest(canonical([actor.identityId, operation.id])), result);
            if (result.state === 'accepted') { // NEW
                const id = 'csa-contacts-' + digest(canonical([canvas.diagramId, season.owner])), prior = await open(state, id); // NEW
                const book = prior?.value || { version: 1, communities: {}, entries: {} }; // CHANGE
                if (!book.communities?.[season.communityId]) { // CHANGE
                    book.communities ||= {}; book.communities[season.communityId] = season.entry; // CHANGE: routing retains trust anchors; accepted enrollments authorize individual settlement.
                    add(await prepareHead(state, prior?.head, id, prior?.head.garden || season.garden, book, hash, { version: 1, owner: season.owner, year: prior?.head.csa.year || season.year, active: false, contacts: true })); // NEW
                } // NEW
            } // NEW
            if (corrected) {
                const id = workspaceId(corrected.workspace.value.scope), prior = state.exchangeRecords[id];
                const endpoints = await transport.workspaceRecipients(canvas, state, season.owner), ownerView = await transport.seal(corrected.value, endpoints, 'owner-workspace-' + id);
                const archiveChange = state.exchangeArchiveRoot ? { ...await archive.prepare(state.exchangeArchiveRoot, id, null), archived: false } : undefined; // NEW
                add({ ...prior, ...(archiveChange ? { archiveChange } : {}), procurement: prior.procurement || { ...globalThis.TrellisProcurementCore.publication(corrected.value.procurement), defaultsSequence: 0, selectedCatalogues: [] }, ownerEndpoints: endpoints, ownerView, revision: prior.revision + 1, previousDigest: digest(canonical(prior)), requestHash: hash, preparedPosition: pos(initial), ...await vault.sealHead(corrected.value, id, await vault.load(state)) }); // CHANGE
            }
            if (operation.kind === 'csa.end' && result.state === 'accepted') { // CHANGE
                const id = yearKey(canvas, state.ownerWorkspaceProtocol === 3 ? null : season.owner, season.year), budget = await open(state, id), value = { version: 1, used: forecastBudget(season, budget?.value, operation.at) };
                const head = await prepareHead(state, budget?.head, id, budget?.head.garden || season.garden, value, hash, { version: 1, owner: season.owner, year: season.year, active: false, budget: true }, true); add(head);
            }
            const head = await prepareHead(state, found?.head, season.id, season.garden, season, hash, { version: 1, owner: season.owner, year: season.year, active: season.state === 'active', lock: season.lock, ...(season.cropAvailability !== undefined ? { availability: true } : {}) }, !!found && !state.exchangeRecords?.[season.id]); // CHANGE
            add(head);
            return { type: 'batch', requestHash: hash, preparedPosition: pos(initial), records };
        }, available);
        const season = (await open(accepted.state, request.seasonId)).value, result = await indexed(accepted.state, season.outcomeRoot, 'outcome-' + digest(canonical([request.identityId, operation.id])));
        assert(result?.requestHash === hash, 'The CSA operation identity has different accepted contents.'); // CHANGE
        if (result.state === 'rejected') throw Object.assign(new Error(result.reason), { code: result.code }); // NEW
        return result;
    }
    async function seasons() {
        const state = await store.snapshot(); return Object.values(state.exchangeRecords || {}).filter(head => head.csa?.version === 1 && !head.csa.budget && !head.csa.contacts).map(head => ({ id: head.id, garden: head.garden, ...head.csa }));
    }
    /** Maintenance archives legacy identity hints once; ordinary routing never scans lifetime contacts. */ // CHANGE
    async function maintainContacts(accepted) { // CHANGE
        available(); const current = accepted || await store.snapshot(); let changed = false; // CHANGE
        for (const head of Object.values(current.exchangeRecords || {}).filter(head => head.csa?.contacts)) { // NEW
            const legacy = (await open(current, head.id)).value; if (!Object.keys(legacy.entries || {}).length) continue; // NEW
            const requestHash = digest(canonical(['csa-contact-compaction', head.id, head.revision, digest(canonical(head))])); // NEW
            await store.commitExchange('csa-contact-compaction-' + requestHash, requestHash, async state => { // NEW
                const prior = await open(state, head.id), book = prior.value, communities = { ...book.communities }; // NEW
                for (const contact of Object.values(book.entries || {})) { const entry = contact.entry || communities[contact.communityId]; assert(entry?.id, 'Retained CSA routing trust is unavailable.'); communities[entry.id] ||= entry; } // NEW
                const historyId = 'csa-contact-history-' + digest(head.id), history = await open(state, historyId); // NEW
                const archived = await prepareHead(state, history?.head, historyId, head.garden, book, requestHash, head.csa, true); // NEW
                const afterArchive = { ...state, exchangeArchiveRoot: archived.archiveChange.afterRoot }; // NEW
                const compact = await prepareHead(afterArchive, prior.head, head.id, head.garden, { version: 1, communities, entries: {} }, requestHash, head.csa); // NEW
                return { type: 'batch', requestHash, preparedPosition: pos(state), records: [archived, compact] }; // NEW
            }, available); // NEW
            changed = true; // NEW
        } // NEW
        return changed; // NEW
    } // NEW
    /** Community routing hints grant neither membership nor access to any accepted enrollment. */ // CHANGE
    async function contactEntries() { // NEW
        const state = await store.snapshot(), entries = new Map(); // NEW
        for (const head of Object.values(state.exchangeRecords || {}).filter(head => head.csa?.contacts)) { // NEW
            const book = (await open(state, head.id)).value; // NEW
            for (const entry of Object.values(book.communities || {})) entries.set(entry.id, { entry }); // CHANGE: bounded by retained authority contexts, independent of historical identities.
        } // NEW
        return [...entries.values()]; // NEW
    } // NEW
    async function inspect(id) { const state = await store.snapshot(); return (await open(state, id))?.value; } // NEW
    async function archiveClosed(id) { // NEW
        const current = await inspect(id); if (!current || current.state !== 'ended') return; // NEW
        const requestHash = digest(canonical(['csa-archive', id, current.offerRevision])); // NEW
        await store.commitExchange('csa-archive-' + digest(canonical([id, current.offerRevision])), requestHash, async state => { // NEW
            const found = await open(state, id); assert(found.value.state === 'ended', 'Only a closed season may be archived.'); // NEW
            return prepareHead(state, found.head, id, found.value.garden, found.value, requestHash, { ...found.head.csa, active: false }, true); // NEW
        }, available); // NEW
    } // NEW
    return { read, command, seasons, inspect, archiveClosed, contactEntries, maintainContacts, authorizeDelivery }; // CHANGE
}
