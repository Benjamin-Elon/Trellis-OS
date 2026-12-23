import { writeAtomicJson, writeImmutable } from './trellis-file-persistence.js';
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW: validate explicitly reviewed project profiles.
import '../../drawio/src/main/webapp/js/trellis-spatial.js';
import { saveCache } from './trellis-save-cache.js'; // NEW
import { REVISION, listBounded, readJson as readBoundedJson, readBounded, LIMITS } from './trellis-input-policy.js'; // NEW
/** Identity-scoped catalog orchestration over the existing managed-canvas service. // NEW */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { SYNC_PROTOCOL, digest, inspectDiagram, diagramDocument, hasCanvasAccess } from './trellis-share-protocol.js'; // CHANGE
import { cityRecord, projectSummary, nearestDistance } from './trellis-project-summary.js'; // CHANGE
import { projectPeople } from './trellis-project-people.js'; // NEW
import { images, projectImages as readProjectImages, withProjectImages } from './trellis-project-images.js'; // NEW
import { projectPreviewModel } from './trellis-project-preview.js'; // NEW: library thumbnails expose visual cells only.
import { createGardenLifecycle } from './trellis-garden-lifecycle.js'; // NEW
import { createLibraryNaming } from './trellis-library-naming.js'; // NEW
import { naming, withProjectName } from './trellis-project-naming.js'; // NEW
import { referenceCore as references } from './trellis-reference-database.js'; // NEW
import { referenceEditor } from './trellis-reference-policy.js'; // NEW
import { portableProjectXml, projectReference } from './trellis-reference-snapshots.js'; // NEW
import { initializeCopiedSeedInventories } from './trellis-seed-effects.js'; // NEW
import { LOCAL_WORKSPACE_ATTR } from './trellis-owner-workspace-import.js'; // NEW: reuse the existing explicit owner-binding and copy/reset formats.
import { projectLifecycle } from './trellis-project-trash.js'; // NEW
import { linkedIdentityRevocations } from './trellis-linked-device-revocations.js'; // NEW
import { currentRole, displayRole } from './trellis-project-roles.js';
import { createAccessNoticeStore } from './trellis-access-notices.js'; // NEW
import { currencyCodes, resolveCurrency } from './trellis-exchange-rates.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW
const p = globalThis.TrellisIdentityProtocol;
const uuid = () => crypto.randomUUID();
const safe = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value)) throw new Error('Invalid garden identifier.'); return value; };
const escape = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
async function readJson(filename, budget) { return await readBoundedJson(filename, LIMITS.metadata, budget) /* CHANGE: bound received JSON before parsing. */; }
function writeJson(filename, value) {
    // Catalog records are create-only. A repeated ID must still surface EEXIST.
    return writeImmutable(filename, value, { allowIdentical: false });
}

export function createGardenLibraryService({ identities, legacyService, initializeMaps, listLegacyLocalCanvases = async () => [], listCities = async () => [], getLocalFolder = () => '', getTrashRoot = () => path.join(getLocalFolder(), '.trellis-trash'), beforeRetire, setLocalFolder, validateLocalPath = async () => {}, validateStandalonePath = validateLocalPath, onCreationTiming }) { // CHANGE
    const privatePath = identityId => path.join(identities.identityRoot(identityId), 'local-gardens');
    const catalogPath = identityId => path.join(identities.metadataRoot(identityId), 'catalog');
    const own = () => { const session = identities.session(); if (!session) throw new Error('Log in to Garden library first.'); return session; };
    function assertIdentitySession(expected) { const current = identities.session(); if (current?.identityId !== expected.identityId || current?.generation !== expected.generation) throw new Error('The active identity changed during project setup.'); } // NEW: private copy/import work remains bound across asynchronous reads and acceptance.
    const virtualCaller = identityId => 'identity-library:' + identityId;
    const summaries = new Map(); // NEW: process-local observations; authorization still uses current signed identity state.
    let summaryLogin = ''; // NEW
    identities.onChange?.(() => { const session = identities.session(), key = session ? session.identityId + ':' + session.generation : ''; if (summaryLogin !== key) { summaries.clear(); summaryLogin = key; } }); // NEW
    async function verifiedRecords(identityId, directory, errors, current) { // CHANGE: reuse one verified trust state within a listing.
        current ||= await identities.state(identityId); // CHANGE
        const keys = new Map(current.records.filter(record => record.payload.device).map(record => [record.payload.device.id, record.payload.device.publicKey]));
        const names = await listBounded(directory).catch(err => { if (err.code === 'ENOENT') return []; throw err; });
        const records = [], budget = { used: 0, maximum: LIMITS.replay }; // CHANGE
        for (const name of names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))) {
            try { // NEW
                const record = await readJson(path.join(directory, name), budget), data = record.payload;
                const key = keys.get(data?.author), token = 'library-signature:' + REVISION + ':' + digest(identityId + ':' + key + ':' + JSON.stringify(record)); // NEW
                if (!data || data.identityId !== identityId || !key || saveCache.get(token) !== true && !await p.verify(record, key)) throw new Error('Library signature is invalid.'); // CHANGE
                saveCache.set(token, true, 8); // NEW: changed bytes or trust keys always require verification.
                records.push(record);
            } catch (error) { if (!errors || error.code === 'REPLAY_LIMIT') throw error; errors.push('Project metadata could not be verified: ' + name); } // NEW
        }
        return records.sort((a, b) => a.payload.time - b.payload.time || (a.payload.id < b.payload.id ? -1 : 1));
    }
    async function catalog(identityId, errors, current, includeLocalOnly = false) { // CHANGE
        const entries = new Map();
        for (const record of await verifiedRecords(identityId, catalogPath(identityId), errors, current)) { // CHANGE
            try { // NEW
                const data = record.payload;
                if (data.kind !== 'garden-record' || !data.entry) throw new Error('Unsupported library record.');
                if (typeof data.entry.name !== 'string' || !data.entry.name.trim()) throw new Error('Invalid project name in library metadata.'); // NEW
                safe(data.entry.diagramId); safe(data.entry.shareId);
                const localOnly = data.entry.protocolVersion === undefined || [1, 2, 3, 4].includes(data.entry.protocolVersion) || data.entry.protocolVersion !== SYNC_PROTOCOL.garden || data.entry.contractRevision !== SYNC_PROTOCOL.contractRevision; // CHANGE
                if (localOnly && data.entry.protocolVersion !== undefined && ![1, 2, 3, 4].includes(data.entry.protocolVersion)) { // CHANGE
                    errors?.push('Unsupported project metadata: protocol ' + data.entry.protocolVersion + '. Only protocol 6 using the current contract is supported; existing files and registrations are preserved.'); // CHANGE
                } // CHANGE
                const previous = entries.get(data.entry.diagramId); // CHANGE
                const entry = localOnly ? { ...data.entry, localOnly: true } : { ...data.entry };
                // A late name/summary write from a paired device must not roll back a newer role.
                const role = currentRole(entry, identityId, entry.viewerRole, previous?.viewerRole || null);
                if (role) entry.viewerRole = role;
                else delete entry.viewerRole; // CHANGE
                entries.set(entry.diagramId, previous?.shareId === entry.shareId && previous.starterPending === false && entry.starterPending === true ? { ...entry, starterPending: false } : entry); // CHANGE: completion survives stale metadata publication.
            } catch (error) { if (!errors) throw error; errors.push('Unsupported project metadata: ' + record.payload.id); } // NEW
        }
        return [...entries.values()].filter(entry => includeLocalOnly || !entry.localOnly); // CHANGE
    }
    function localRole(entry, daemon, identityId) {
        const verified = daemon?.libraryAccessEvidence?.({ shareId: entry.shareId, userId: entry.workerId });
        return currentRole(entry, identityId, verified?.viewerRole);
    }
    async function publish(entry) {
        const session = own(), record = await identities.signAction('garden-record', { entry });
        if (record.payload.identityId !== session.identityId || entry.ownerIdentityId && entry.ownerIdentityId !== session.identityId) throw new Error('The active identity changed before project metadata could be saved.'); // NEW
        await writeJson(path.join(catalogPath(session.identityId), record.payload.id + '.json'), record);
        return entry;
    }
    async function localSource(identityId, diagramId) {
        return readJson(path.join(privatePath(identityId), safe(diagramId) + '.json')).catch(err => { if (err.code === 'ENOENT') return null; throw err; });
    }
    async function setLocalSource(identityId, diagramId, value) {
        await writeAtomicJson(path.join(privatePath(identityId), safe(diagramId) + '.json'), value);
    }
    async function sourceService(identityId, local) { return local?.legacy ? legacyService() : identities.transport(identityId); }
    const lifecycle = createGardenLifecycle({ identities, own, catalog, verifiedRecords, localSource, setLocalSource, sourceService, getLocalFolder, getTrashRoot, validateLocalPath, validateStandalonePath, beforeRetire }); // NEW
    const projectNaming = createLibraryNaming({ identities, own, getEntry, catalog, localSource, setLocalSource, sourceService, verifiedRecords, writeJson, publish }); // NEW
    const accessNotices = createAccessNoticeStore({ identities, verifiedRecords }); // NEW
    const dismissAccessNotice = input => accessNotices.dismiss(own(), input); // NEW
    /** Community observations may retain only active, previously joined catalog gardens. */ // NEW
    async function accessNoticeCatalog(identityId) { // NEW
        const records = await lifecycle.lifecycleRecords(identityId), entries = await catalog(identityId), active = []; // NEW
        for (const entry of entries) { const status = projectLifecycle(records, entry.diagramId); if (status.state === 'active' && !status.pending && !(await localSource(identityId, entry.diagramId))?.departing) active.push(entry); } // NEW
        return active; // NEW
    } // NEW
    /** Use the same city catalog for module resolution and the identity reference city. */ // NEW
    async function cities() { return { ok: true, cities: (await listCities()).map(cityRecord).filter(city => city && city.cityId) }; } // NEW
    async function referenceCity(session, trust) {
        const dir = path.join(identities.metadataRoot(session.identityId), 'reference-city');
        const records = await verifiedRecords(session.identityId, dir, undefined, trust);
        assertIdentitySession(session);
        const record = records.findLast(r => r.payload.kind === 'reference-city');
        return record ? cityRecord(record.payload.city) : null;
    }
    async function getReferenceCity() {
        return { ok: true, city: await referenceCity(own()) };
    }
    const currencyFolder = id => path.join(identities.metadataRoot(id), 'currency-preferences');
    async function getCurrencyPreference() {
        const session = own(), trust = await identities.state(session.identityId);
        const [city, records] = await Promise.all([referenceCity(session, trust),
            verifiedRecords(session.identityId, currencyFolder(session.identityId), undefined, trust)]);
        assertIdentitySession(session);
        const last = records.findLast(r => r.payload.kind === 'currency-preference');
        return { ...resolveCurrency(city?.country, last?.payload.override), codes: currencyCodes };
    }
    async function setCurrencyPreference(input = {}) {
        const session = own();
        assertIdentitySession(input);
        const { override } = input;
        if (override !== null && !currencyCodes.includes(override)) throw new Error('Choose a currency from the list.');
        // Persist only the override. Clearing it follows every subsequent home city change.
        const record = await identities.signAction('currency-preference', { override });
        assertIdentitySession(session);
        await writeJson(path.join(currencyFolder(session.identityId), record.payload.id + '.json'), record);
        assertIdentitySession(session);
        return getCurrencyPreference();
    }
    /** Signed profile records live outside authentication events and synchronize with metadata. */ // NEW
    async function setReferenceCity(input = {}) { // NEW
        const session = own(); // NEW
        const matches = (await cities()).cities.filter(city => city.cityId === String(input.cityId || '')); // CHANGE: home city is mandatory and cannot be cleared.
        if (matches.length !== 1) throw new Error('Choose a home city with usable coordinates.'); // CHANGE
        const city = matches[0], record = await identities.signAction('reference-city', { city }); // CHANGE
        if (record.payload.identityId !== session.identityId) throw new Error('The active identity changed before the reference city could be saved.'); // NEW
        await writeJson(path.join(identities.metadataRoot(session.identityId), 'reference-city', record.payload.id + '.json'), record); // NEW
        return { ok: true, city }; // NEW
    } // NEW
    async function configureLocalFolder(folder, expected = own()) { // NEW
        const resolved = path.resolve(folder), stat = await fs.stat(resolved); // NEW
        if (!stat.isDirectory()) throw new Error('Choose a local garden projects folder.'); // NEW
        if (!setLocalFolder) throw new Error('Folder settings are unavailable.'); // NEW
        if (own().identityId !== expected.identityId || own().generation !== expected.generation) throw new Error('The active identity changed. Choose the folder again.'); // NEW
        await setLocalFolder(resolved, expected); return { ok: true, folder: resolved }; // NEW
    } // NEW
    /** A direct-folder scan stays available without an unlocked identity or transport. */ // NEW
    async function listLocal() { // NEW
        const folder = getLocalFolder(), gardens = []; // NEW
        if (!folder) return { ok: true, folder, gardens }; // NEW
        const entries = await listBounded(folder, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // NEW
        const cityList = await cities().then(result => result.cities).catch(() => null); // CHANGE
        for (const entry of entries.filter(entry => entry.isFile() && /\.drawio$/i.test(entry.name) && !/\.sync-conflict-/i.test(entry.name))) { // NEW
            const filename = path.join(folder, entry.name), garden = { name: entry.name.replace(/\.drawio$/i, ''), path: filename, folderPath: folder, source: 'local', classification: 'private', shared: false, available: true, seeds: 0, userCount: null, moduleCities: [] }; // CHANGE
            try { // NEW
                await validateLocalPath(filename); // NEW
                const { members, ...summary } = projectSummary(await readBounded(filename, LIMITS.diagram) /* CHANGE */, cityList || [], false); Object.assign(garden, summary); // CHANGE: portable rosters remain in the main process.
            } catch (error) { garden.available = false; garden.reason = error.message; } // NEW
            gardens.push(garden); // NEW
        } // NEW
        gardens.sort((a, b) => a.name.localeCompare(b.name)); return { ok: true, folder, gardens }; // NEW
    } // NEW
    // Internal only. The row comes from this service's filtered map listing.
    async function mapState(row,session) {
        assertIdentitySession(session);
        const source=await localSource(session.identityId,row.diagramId);
        if(source?.departing || source?.lifecycleStatus) throw Error('Garden is unavailable.');
        const daemon=await sourceService(session.identityId,source);
        const state=await daemon.libraryMapDocument(row,session.identityId);
        assertIdentitySession(session);
        return state;
    }
    // Keep private map positions out of summaries, browsing caches and signed directory records.
    function mapGardens(diagram,userId,identityId) {
        const S=globalThis.TrellisSpatial,now=Date.now();
        const members=(diagram.store.users||[]).filter(u=>u.portableIdentityId===identityId && !u.disabled && !u.pending);
        if (members.length!==1 || members[0].id!==userId) return [];
        return diagram.cells.flatMap(cell=>{
            const node=cell.node;
            if (!S.garden(node) || !hasCanvasAccess(diagram,userId,now,[cell])) return [];
            const point=S.anchor(node.getAttribute(S.key));
            if (!point) return [];
            const name=node.getAttribute('garden_name')||node.getAttribute('label')||node.getAttribute('name')||'Garden';
            const entry={name:name.replace(/<[^>]*>/g,''),lat:point.lat,lng:point.lng};
            // Keep this in the authorized local map listing only. Community
            // publications continue to carry just the owner's chosen point.
            const model=node.nodeName==='mxCell'?node:node.getElementsByTagName('mxCell')[0];
            const geometry=model?.getElementsByTagName('mxGeometry')[0];
            if (geometry) {
                const expanded=model.getAttribute('collapsed')==='1' &&
                    Array.from(geometry.getElementsByTagName('mxRectangle')).find(r=>r.getAttribute('as')==='alternateBounds');
                const rect=expanded || geometry;
                const width=Number(rect.getAttribute('width')),height=Number(rect.getAttribute('height'));
                if (Number.isFinite(width) && Number.isFinite(height) && width>0 && height>0)
                    entry.corners=S.corners({a:point,cell:{geometry:{width,height}}});
            }
            return [entry];
        });
    }
    async function list(input = {}) { // CHANGE: targeted mutation results reuse the same read-only path.
        const session = own();
        const current = await identities.state(session.identityId), errors = [], entries = await catalog(session.identityId, errors, current), daemon = await identities.transport(session.identityId); // CHANGE: Garden Projects lists current protocols without changing retained files or metadata.
        const [registered, retirements, suffixes] = await Promise.all([daemon.listCanvases(), lifecycle.lifecycleRecords(session.identityId, current), projectNaming.suffixes(session.identityId, current)]); // NEW
        errors.push(...(daemon.getRegistrationIssues?.() || []).filter(issue => issue.code !== 'REGISTRATION_UNAVAILABLE').map(issue => 'Sharing registration: ' + issue.reason)); // CHANGE: unavailable per-project records already have row diagnostics and must not fail unrelated sections.
        let legacy, legacyList; // NEW: each transport registry is scanned at most once per view.
        const cityList = await cities().then(result => result.cities).catch(() => null); // CHANGE
        const referenceRecords = await verifiedRecords(session.identityId, path.join(identities.metadataRoot(session.identityId), 'reference-city'), [], current); // NEW
        const reference = cityRecord(referenceRecords.filter(record => record.payload.kind === 'reference-city').at(-1)?.payload.city); // CHANGE
        const result = [], accessRemovedDiagramIds = [], observations = [], awaitingRestoration = [], excludedNotices = new Set(); let noticeDeviceId; // CHANGE
        for (const entry of entries) { const retirement = projectLifecycle(retirements, entry.diagramId); if (retirement.state !== 'active' || retirement.pending) excludedNotices.add('garden:' + entry.diagramId); } // NEW
        if (input.diagramId !== undefined) safe(input.diagramId); if (input.diagramIds !== undefined && (!Array.isArray(input.diagramIds) || input.diagramIds.length > 30 || input.diagramIds.some(id => { safe(id); return false; }))) throw new Error('Choose at most one directory page of project details.'); // CHANGE
        for (const entry of entries.filter(entry => (input.diagramId === undefined || entry.diagramId === input.diagramId) && (input.diagramIds === undefined || input.diagramIds.includes(entry.diagramId)))) {
            const retirement = projectLifecycle(retirements, entry.diagramId); // CHANGE
            if (retirement.state !== 'active' || retirement.pending) { excludedNotices.add('garden:' + entry.diagramId); continue; } // CHANGE
            const summaryKey = session.identityId + ':' + entry.diagramId; // NEW
            let source, local, diagram, summary = summaries.get(summaryKey) || entry.summary || null, stale = true, metadataError = ''; // CHANGE
            const lastKnownSummary = summary?.accessible !== false ? summary : entry.summary?.accessible !== false ? entry.summary : null; // NEW
            try { // NEW
                source = await localSource(session.identityId, entry.diagramId); // CHANGE
                if (retirement.record?.operation === 'restore' && source?.lifecycleStatus) continue; // NEW: failed restoration stays reviewable in Trash.
                if (source?.legacy && !legacyList) { legacy = await legacyService(); legacyList = await legacy.listCanvases(); } // NEW
                const localList = source?.legacy ? legacyList : registered; // CHANGE
                local = localList.find(canvas => canvas.shareId === entry.shareId); // CHANGE
                if (local?.localOnly) continue; // CHANGE: an old registration cannot become a visible project through a current catalog descriptor.
                const replacement = localList.find(canvas => SYNC_PROTOCOL.supportedGardens.includes(canvas.protocolVersion) && canvas.replacesShareId === entry.shareId && canvas.diagramId === entry.diagramId && canvas.available); // NEW: coordinator recovery keeps the library entry attached to the replacement.
                if (replacement) { Object.assign(entry, await (source?.legacy ? legacy : daemon).libraryDescriptor(replacement.shareId, { listing: true }), { name: entry.name }); local = replacement; } // CHANGE: a display refresh reads index metadata, not signed project proofs.
 // CHANGE
                if (local?.available) { // NEW
                    const descriptor = await (source?.legacy ? legacy : daemon).libraryDescriptor(entry.shareId, { listing: true }); // CHANGE
                    if (descriptor.coordinatorDeviceId !== entry.coordinatorDeviceId) Object.assign(entry, descriptor, { name: entry.name }); // CHANGE
                    const knownCities = new Map((cityList || []).map(city => [city.cityId, city])); // NEW
                    const cachedCities = new Map((summary?.moduleCities || []).filter(city => !knownCities.has(city.cityId)).map(city => [city.cityId, city])); // NEW
                    diagram = inspectDiagram(await readBounded(local.path, LIMITS.diagram) /* CHANGE */); // NEW: summary and naming share one XML parse.
                    const fresh = projectSummary(diagram, [...knownCities.values(), ...cachedCities.values()], true, Date.now(), entry.workerId); // CHANGE
                    stale = cityList == null || fresh.moduleCities.some(city => cachedCities.has(city.cityId)); // NEW
                    if (stale && summary?.updatedAt) fresh.updatedAt = summary.updatedAt; // NEW
                    const comparable = value => JSON.stringify(value && { ...value, updatedAt: 0 }); // NEW
                    if (comparable(fresh) !== comparable(summary)) summary = fresh; // CHANGE
                    summaries.set(summaryKey, summary); // NEW: durable publication belongs to background maintenance.
                } // NEW
            } catch (error) { metadataError = error.message; } // CHANGE
            if (local?.retired || local?.fenced) { excludedNotices.add('garden:' + entry.diagramId); continue; } // NEW: explicit project retirement is not an access-revocation observation.
            if (source?.departing) excludedNotices.add('garden:' + entry.diagramId); // NEW
            const verified = !source?.departing && local && !local.localRemoved && (source?.legacy ? legacy : daemon).libraryAccessEvidence?.({ shareId: entry.shareId, userId: entry.workerId }); // CHANGE
            const role = currentRole(entry, session.identityId, verified?.viewerRole);
            if (verified && typeof verified.accessible === 'boolean' && !local.retired && !local.fenced && !local.localRemoved) { // NEW
                const displaySummary = verified.accessible ? summary : lastKnownSummary || summary; // NEW
                noticeDeviceId = verified.deviceId; observations.push({ entityType: 'garden', entityId: entry.diagramId, deviceId: verified.deviceOnly ? verified.deviceId : '', accessible: verified.accessible, evidence: verified.evidence, display: { ...displaySummary, name: entry.name, classification: (verified.accessible ? summary : lastKnownSummary)?.classification || (entry.shared ? 'shared' : 'private'), distanceKm: nearestDistance(reference, displaySummary?.moduleCities) } }); // CHANGE
                if (verified.accessible && verified.deviceId) observations.push({ ...observations.at(-1), deviceId: verified.deviceId }); // NEW: only verified device restoration clears a device-scoped notice.
            } // NEW
            if (role?.role === 'none' && verified?.accessible !== false) {
                observations.push({ entityType: 'garden', entityId: entry.diagramId, deviceId: '', accessible: false,
                    evidence: role.evidence, display: { ...lastKnownSummary, name: entry.name } });
                accessRemovedDiagramIds.push(entry.diagramId);
                continue;
            }
            if (!source?.departing && (summary?.accessible === false || local?.revoked || local?.state === 'revoked' || verified?.accessible === false)) { if (local?.revoked || local?.state === 'revoked' || verified?.accessible === false || !verified && diagram && !metadataError) accessRemovedDiagramIds.push(entry.diagramId); awaitingRestoration.push(entry); continue; } // CHANGE
            const classification = summary?.classification || (entry.shared ? 'shared' : 'private'); // NEW
            const transport = source?.legacy ? legacy : daemon; // CHANGE
            const descriptor = await transport?.libraryDescriptor(entry.shareId, { listing: true }).catch(() => entry); // CHANGE: reuse already-loaded device metadata without reconstructing proof state for counters.
            const members = summary?.members?.map(member => ({ ...member, devices: (descriptor?.members || []).filter(device => device.userId === member.userId) })); // CHANGE
            const people = projectPeople(members, session.identityId, transport?.memberConnections?.(), summary?.userCount ?? null); // CHANGE
            const { members: privateMembers, ...publicSummary } = summary || {}; // NEW
            result.push({ ...entry, summary, people, classification, shared: classification === 'shared', starterPending: entry.starterPending === true, source: 'library', userCount: summary?.userCount ?? null, moduleCities: summary?.moduleCities || [], gardenModuleCount: summary?.gardenModuleCount ?? null, locationsComplete: summary?.locationsComplete === true, summaryUpdatedAt: summary?.updatedAt || null, metadataStale: stale, metadataError, distanceKm: nearestDistance(reference, summary?.moduleCities), seeds: local?.seeds ?? null, path: local?.path || null, folderPath: local?.folderPath || null, available: !!local?.available, state: local?.state || 'not-downloaded', reason: local?.reason || (!local?.available ? 'Download from another approved device.' : ''), keepOffline: !!source?.keepOffline }); // CHANGE
            delete result.at(-1).viewerRole;
            Object.assign(result.at(-1), summary?.projectOwnership === 1 ? { projectOwnership: 1 } : {}, displayRole(role,
                !verified?.viewerRole || ['paused', 'unavailable'].includes(transport?.backgroundStatus?.().state)));
            result.at(-1).summary = summary ? publicSummary : null; result.at(-1).departing = !!source?.departing; // CHANGE
            if (input.scope==='map' && role) result.at(-1).roleMembership = role.evidence.membershipVersion;
            if (input.scope==='map' && diagram && !metadataError && local?.available && !local.localRemoved &&
                !source?.departing && !local.revoked && !local.pending && !local.pendingTransport &&
                !['pending','revoked'].includes(local.state) && summary?.accessible &&
                summary.diagramId===entry.diagramId && verified?.accessible!==false) {
                result.at(-1).mapGardens=mapGardens(diagram,entry.workerId,session.identityId);
            }
            Object.assign(result.at(-1), projectNaming.inspect(session.identityId, entry, local, diagram, suffixes.get(entry.diagramId))); // CHANGE
        }
        if (identities.session()?.identityId !== session.identityId || identities.session()?.generation !== session.generation) throw new Error('The active identity changed while listing projects.'); // NEW
        const notices = await accessNotices.observe(session, observations, current); // NEW
        const noticeResults = accessNotices.publicNotices(notices, { deviceId: noticeDeviceId, exclude: excludedNotices, referenceCity: reference }).filter(n => n.entityType === 'garden'), blocked = new Set(noticeResults.filter(n => !n.restored && !n.inactive).map(n => n.entityId)); // NEW
        for (const restoredEntry of awaitingRestoration.filter(entry => !blocked.has(entry.diagramId))) { // NEW
            const { viewerRole, ...entry } = restoredEntry;
            const restored = noticeResults.find(n => n.entityId === entry.diagramId && n.restored && !n.inactive); if (!restored) continue; // NEW
            const classification = restored.display.classification || (entry.shared ? 'shared' : 'private'); // NEW
            result.push({ ...entry, ...restored.display, classification, shared: classification === 'shared', source: 'library', summary: null, people: projectPeople(undefined, session.identityId, null, null), userCount: null, path: null, available: false, state: 'not-downloaded', metadataStale: true, reason: 'Access restored. Download the current garden before opening.' }); // NEW: restored entitlement remains usable while the revoked local projection catches up.
        } // NEW
        const removed = accessRemovedDiagramIds.filter(id => blocked.has(id) || !noticeResults.some(n => n.entityId === id && n.restored && !n.inactive)); // NEW
        return { ok: true, gardens: result.filter(row => !blocked.has(row.diagramId)).sort((a, b) => a.name.localeCompare(b.name) || a.diagramId.localeCompare(b.diagramId)), errors, accessRemovedDiagramIds: [...new Set([...removed, ...blocked])], accessNotices: noticeResults }; // CHANGE: older replicas neither reinstate a revoked garden nor revoke a verified restoration.
    }
    /** Browsing indexes use signed catalog summaries and current local flags; only a selected page opens project documents. */ // NEW
    async function directoryMetadata() { // NEW
        const session = own(), current = await identities.state(session.identityId), errors = [], entries = await catalog(session.identityId, errors, current), retirements = await lifecycle.lifecycleRecords(session.identityId, current), daemon = await identities.transport(session.identityId), registrations = await daemon.listCanvases(), result = []; // NEW
        const notices = accessNotices.publicNotices(await accessNotices.read(session, current), { deviceId: daemon.libraryDevice?.()?.deviceId });
        const blocked = new Set(notices.filter(n => n.entityType === 'garden' && !n.restored && !n.inactive).map(n => n.entityId));
        for (const entry of entries) {
            const retirement = projectLifecycle(retirements, entry.diagramId), local = registrations.find(row => row.shareId === entry.shareId), summary = summaries.get(session.identityId + ':' + entry.diagramId) || entry.summary || {}; // NEW
            if (local?.revoked || summary.accessible === false) blocked.add(entry.diagramId);
            if (retirement.state !== 'active' || retirement.pending || local?.localOnly || local?.retired || local?.fenced) continue; // NEW
            if (blocked.has(entry.diagramId)) continue;
            const verified = local && !local.localRemoved && daemon.libraryAccessEvidence?.({ shareId: entry.shareId, userId: entry.workerId });
            const role = currentRole(entry, session.identityId, verified?.viewerRole);
            if (verified?.accessible === false || role?.role === 'none') { blocked.add(entry.diagramId); continue; }
            result.push({ ...(summary.projectOwnership === 1 ? { projectOwnership: 1 } : {}), ...displayRole(role, !verified?.viewerRole || ['paused', 'unavailable'].includes(daemon.backgroundStatus?.().state)), ...(role ? { roleMembership: role.evidence.membershipVersion } : {}), diagramId: entry.diagramId, shareId: entry.shareId, name: summary.name || entry.name, description: summary.description || '', classification: summary.classification || (entry.shared ? 'shared' : 'private'), moduleCities: summary.moduleCities || [], gardenModuleCount: summary.gardenModuleCount ?? null, locationsComplete: summary.locationsComplete === true, userCount: summary.userCount ?? null, joined: true, metadataStale: true }); // NEW
        } assertIdentitySession(session); return { rows: result, errors, removedIds: [...blocked].sort() }; // NEW
    } // NEW
    /** Prepare a registered selected garden before the renderer reads its mutable local projection. */ // NEW
    async function prepareOpen(input = {}, _callerId, observation = {}) { // NEW
        const session = identities.session(); if (!session) { if (input.diagramId) throw new Error('Log in before opening a library project.'); return { ok: true, path: input.path }; } // CHANGE: cached managed selections cannot fall through to standalone Browse.
        if (input.diagramId !== undefined) safe(input.diagramId); // NEW
        const entries = await catalog(session.identityId, [], undefined, true); // NEW
        const removed = async diagramId => ({ ok: false, code: 'PROJECT_ACCESS_REMOVED', diagramId, reason: 'Your access to this garden project was removed.', accessNotices: await list({ diagramId }).then(value => value.accessNotices).catch(() => []) }); // CHANGE
        for (const legacy of [false, true]) { // NEW
            const daemon = legacy ? await legacyService() : await identities.transport(session.identityId); // NEW
            const registered = await daemon.listCanvases(), selected = input.diagramId ? entries.find(item => item.diagramId === input.diagramId) : null; // NEW
            const replacement = selected && registered.find(row => !row.localOnly && row.available && row.diagramId === selected.diagramId && row.replacesShareId === selected.shareId && SYNC_PROTOCOL.supportedGardens.includes(row.protocolVersion)); // NEW
            const local = input.diagramId ? replacement || registered.find(row => !row.localOnly && row.diagramId === input.diagramId && row.shareId === selected?.shareId) : registered.find(row => row.path && [row.path, ...(row.previousPaths || [])].some(filename => path.resolve(filename) === path.resolve(String(input.path || '')))); // CHANGE: prefer the catalog's current registration or its approved coordinator replacement, not an older row with the same diagram ID.
            if (!local || local.localOnly) continue; // NEW
            const entry = entries.find(item => item.shareId === local.shareId || replacement === local && item === selected); // CHANGE
            if (!entry) throw new Error('The garden is not in this identity library.'); // CHANGE
            await lifecycle.assertActive(session.identityId, local.diagramId); // NEW
            if (identities.session()?.generation !== session.generation || identities.session()?.identityId !== session.identityId) throw new Error('The active identity changed while checking this garden.'); // NEW
            if (local.revoked || local.state === 'revoked') return removed(local.diagramId); // NEW
            let result; // NEW
            try { result = await daemon.prepareCanvas({ shareId: local.shareId, onProgress: observation.onProgress, signal: observation.signal }); } // CHANGE
            catch (error) { // NEW: preparation can discover revocation while reconstructing the selected project.
                const latest = (await daemon.listCanvases()).find(row => row.shareId === local.shareId); // NEW
                if (identities.session()?.generation === session.generation && identities.session()?.identityId === session.identityId && (latest?.revoked || latest?.state === 'revoked')) return removed(local.diagramId); // NEW
                throw error; // NEW
            } // NEW
            if (identities.session()?.generation !== session.generation || identities.session()?.identityId !== session.identityId) throw new Error('The active identity changed while checking this garden.'); // NEW
            const latest = (await daemon.listCanvases()).find(row => row.shareId === local.shareId); // NEW
            if (identities.session()?.generation !== session.generation || identities.session()?.identityId !== session.identityId) throw new Error('The active identity changed while checking this garden.'); // NEW
            if (latest?.revoked || latest?.state === 'revoked') return removed(local.diagramId); // NEW
            const summary = projectSummary(inspectDiagram(await readBounded(result.path, LIMITS.diagram)), [], true, Date.now(), entry.workerId); // NEW: selected-project verification must classify the identity's current canvas access.
            if (identities.session()?.generation !== session.generation || identities.session()?.identityId !== session.identityId) throw new Error('The active identity changed while checking this garden.'); // NEW
            if (summary.accessible === false) return removed(local.diagramId); // NEW
            const verified = await list({ diagramId: entry.diagramId }); if (verified.accessNotices.some(n => n.entityId === entry.diagramId && !n.restored && !n.inactive)) return removed(entry.diagramId); // NEW
            return { ...result, diagramId: entry.diagramId, managed: true, starterPending: entry.starterPending === true }; // CHANGE
        } // NEW
        if (input.diagramId) throw new Error('This garden project is no longer available in this identity library.'); // NEW
        return { ok: true, path: input.path }; // NEW
    } // NEW
    /** Read an existing local projection only; previews never prepare, download or publish a garden. */ // NEW
    async function preview(input = {}) { // NEW
        const session = own(); let filename, workerId; // NEW
        if (input.diagramId) { // NEW
            const entry = await getEntry(safe(input.diagramId)), daemon = await sourceService(session.identityId, await localSource(session.identityId, entry.diagramId)); // NEW
            const local = (await daemon.listCanvases()).find(row => row.shareId === entry.shareId && row.diagramId === entry.diagramId && row.available && !row.revoked && row.state !== 'revoked'); // NEW
            if (!local) return { ok: true, model: null }; filename = local.path; workerId = entry.workerId; // NEW
        } else { // NEW
            const folder = getLocalFolder(); // NEW
            if (typeof input.path !== 'string' || !folder || path.dirname(path.resolve(input.path)) !== path.resolve(folder) || !/\.drawio$/i.test(input.path) || /\.sync-conflict-/i.test(input.path)) throw new Error('Choose a local library garden for its preview.'); // NEW
            filename = await fs.realpath(input.path); if (path.dirname(filename) !== await fs.realpath(folder)) throw new Error('The preview file is outside the local garden folder.'); // NEW
            await validateLocalPath(filename); // NEW
        } // NEW
        const state = inspectDiagram(await readBounded(filename, LIMITS.diagram)); assertIdentitySession(session); // NEW
        return { ok: true, model: projectPreviewModel(state, session.identityId, workerId) }; // NEW
    } // NEW
    /** Resolve only an active registered project; sources and authority never come from renderer claims. */ // NEW
    async function projectImageOperation(input, callerId, write) { // NEW
        const session = own(); await identities.requireSession(); const entry = await getEntry(safe(input.diagramId)); // NEW
        const source = await localSource(session.identityId, entry.diagramId), daemon = await sourceService(session.identityId, source); // NEW
        const assertCurrent = () => assertIdentitySession(session); assertCurrent(); // NEW
        const result = await daemon.projectImages({ shareId: entry.shareId, userId: entry.workerId, identityId: session.identityId, callerId, ...(write ? { target: input.target, image: input.image, expectedVersion: input.expectedVersion } : {}) }, assertCurrent); // NEW
        if (write) summaries.delete(session.identityId + ':' + entry.diagramId); assertCurrent(); return result; // NEW
    } // NEW
    async function projectImages(input = {}, callerId) { return projectImageOperation(input, callerId, false); } // NEW: separate read-only IPC entrypoint.
    async function setProjectImage(input = {}, callerId) { // NEW
        if (!['full', 'thumbnail'].includes(input.target)) throw new Error('Choose a project image target.'); // NEW
        if (input.target === 'full' && !input.image) throw new Error('Replace the full project image instead of removing it.'); // NEW
        return projectImageOperation(input, callerId, true); // NEW
    } // NEW
    async function getEntry(diagramId) {
        const session = own(), entry = (await catalog(session.identityId, undefined, undefined, true)).find(item => item.diagramId === diagramId); // CHANGE
        if (!entry) throw new Error('Garden is not in this identity library.');
        if (entry.localOnly) throw new Error('Sharing is disabled for this old project. Open and save its local file instead.'); // CHANGE
        await lifecycle.assertActive(session.identityId, diagramId); // NEW
        return entry;
    }
    /** Import only a saved diagram that explicitly links this authenticated identity. */
    async function importCurrent(input) { // CHANGE
        const session = own(); await identities.requireSession();
        if (identities.getProfile) { const saved = await identities.getProfile(session); assertIdentitySession(session); input = { ...input, projectProfile: globalThis.TrellisPersonalProfile.snapshot(saved.profile || {}), projectProfileRevision: saved.revision }; } // NEW
        const assertCurrent = () => assertIdentitySession(session); assertCurrent(); // NEW
        const xml = await readBounded(input.path, LIMITS.diagram) /* CHANGE */, diagram = inspectDiagram(xml);
        const retirement = input.diagramId ? await lifecycle.lifecycle(session.identityId, input.diagramId) : { state: 'active' }; // CHANGE
        if (retirement.state !== 'left' && input.diagramId) await lifecycle.assertActive(session.identityId, input.diagramId); // NEW
        let user = (diagram.store.users || []).find(entry => entry.id === input.userId && entry.portableIdentityId === session.identityId && !entry.disabled); // CHANGE: existing managed membership still requires its linked account.
        const legacy = await legacyService(), legacyList = await legacy.listCanvases();
        const identityDaemon = await identities.transport(session.identityId), identityList = await identityDaemon.listCanvases(); // NEW
        const matchesPath = entry => entry.available && !entry.pending && !entry.revoked && path.resolve(entry.path) === path.resolve(input.path); // NEW
        const legacyExisting = legacyList.find(matchesPath), identityExisting = identityList.find(matchesPath), existing = legacyExisting || identityExisting; // CHANGE
        if (retirement.state === 'left' && (!existing?.rejoined || existing.diagramId !== input.diagramId)) throw new Error('Rejoin through a fresh approved invitation before adding this project again.'); // NEW
        let daemon, managed, descriptor;
        if (existing && (!user || !hasCanvasAccess(diagram, user.id))) throw new Error('Log in with the linked project identity before importing it.'); // CHANGE
        if (!existing && diagram.cells.some(cell => cell.node.hasAttribute('trellis_managed_project_json'))) throw new Error('Restore or duplicate the registered project explicitly; a managed copy cannot become a standalone import.'); // CHANGE
        if (!existing) { input = { ...input, diagramId: input.diagramId || uuid() }; user = { id: uuid(), portableIdentityId: session.identityId, name: session.username }; } // CHANGE: explicit managed setup binds the sole local owner to this authenticated identity.
        if (existing?.localOnly) throw new Error('Sharing is disabled for this old project. Open and save its local file instead.'); // CHANGE
        if (existing) { daemon = legacyExisting ? legacy : identityDaemon; descriptor = await daemon.libraryDescriptor(existing.shareId); } // CHANGE
        else {
            daemon = await identities.transport(session.identityId);
            daemon.setContext(virtualCaller(session.identityId), { diagramPath: input.path, diagramId: input.diagramId, userId: user.id });
            managed = await daemon.setupCanvas(virtualCaller(session.identityId), { diagramPath: input.path, diagramId: input.diagramId, xml, protocolVersion: SYNC_PROTOCOL.garden }, { localOwner: { userId: user.id, identityId: session.identityId, name: session.username, ...(input.projectProfile === undefined ? {} : { projectProfile: globalThis.TrellisPersonalProfile.snapshot(input.projectProfile), ...(input.projectProfileRevision === undefined ? {} : { projectProfileRevision: input.projectProfileRevision }) }) }, assertCurrent }); // CHANGE: verified owner setup and its accepted private import share the original identity generation.
            descriptor = await daemon.libraryDescriptor(managed.shareId);
        }
        assertCurrent(); const entry = { ...descriptor, workerId: user.id, shared: !!existing, ownerIdentityId: session.identityId }; // CHANGE
        await setLocalSource(session.identityId, entry.diagramId, { legacy: !!legacyExisting, keepOffline: true }); // CHANGE
        const role = localRole(entry, daemon, session.identityId);
        if (role) entry.viewerRole = role;
        await publish(entry);
        if (retirement.state === 'left') await lifecycle.completeRejoin(entry); // NEW
        return { ok: true, entry, path: managed?.diagramPath || input.path };
    }
    async function create(input = {}) {
        const started = performance.now(), timing = phase => { try { onCreationTiming?.({ phase, elapsedMs: performance.now() - started }); } catch (_) {} }; // NEW: payload-free observation cannot change creation.
        timing('identity:start'); // NEW
        const session = own(); await identities.requireSession();
        timing('identity:ready'); // NEW
        const diagramId = uuid(), workerId = uuid();
        const name = naming.projectName(input.name || 'New garden');
        const projectImages = input.fullImage == null ? null : images.normalize({ version: 1, full: input.fullImage, thumbnail: null }); // CHANGE: optional covers are still validated before storage begins.
        if (!name) throw new Error('Enter a garden name.');
        const savedProfile = identities.getProfile ? await identities.getProfile(session) : { profile: input.projectProfile, revision: null }; assertIdentitySession(session); // NEW
        const projectProfile = globalThis.TrellisPersonalProfile.snapshot(savedProfile.profile || {}); // CHANGE
        timing('profile:ready'); // NEW
        const store = { schemaVersion: 1, projectOwnership: 1, usersEnabled: true, users: [{ id: workerId, name: projectProfile?.displayName || session.username, portableIdentityId: session.identityId, projectProfile, projectProfileRevision: savedProfile.revision || null, admin: true, disabled: false, createdAt: Date.now() }], pendingUsers: [], invites: [], accessRequests: [], accessMessages: [] }; // CHANGE: project creators use their Trellis identity without a project credential.
        const xml = '<mxfile><diagram id="' + uuid() + '" name="Page-1">' + '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="' + diagramId + '" trellis_history_id="' + diagramId + '" trellis_users_json="' + escape(JSON.stringify(store)) + '"><mxCell parent="0"/></object></root></mxGraphModel>' + '</diagram></mxfile>'; // CHANGE: stable page identity precedes accepted policy, editor loading and the first save.
        const daemon = await identities.transport(session.identityId);
        timing('transport:ready'); // NEW
        daemon.setContext(virtualCaller(session.identityId), { diagramId, userId: workerId });
        const named = withProjectName(xml, name), namedXml = projectImages ? withProjectImages(named, projectImages) : named; // CHANGE: image-less projects omit image metadata.
        timing('setup:start'); // NEW
        const managed = await daemon.setupCanvas(virtualCaller(session.identityId), { diagramId, xml: namedXml, protocolVersion: SYNC_PROTOCOL.garden, filename: naming.filename(name) }); // CHANGE
        timing('setup:ready'); // NEW
        const entry = { ...(await daemon.libraryDescriptor(managed.shareId)), name, projectName: name, workerId, shared: false, ownerIdentityId: session.identityId, starterPending: true, summary: projectSummary(namedXml, [], true) }; // CHANGE
        const role = localRole(entry, daemon, session.identityId);
        if (role) entry.viewerRole = role;
        timing('descriptor:ready'); // NEW
        await publish(entry); await setLocalSource(session.identityId, diagramId, { keepOffline: true });
        await initializeMaps?.(session.identityId, diagramId);
        timing('catalog:ready'); // NEW
        return { ok: true, entry, path: managed.diagramPath };
    }
    /** Finish starter setup only for the saved, registered project owned by this library entry. */ // NEW
    async function completeStarter(input = {}) { // NEW
        const session = own(); await identities.requireSession(); // NEW
        const xml = await readBounded(input.path, LIMITS.diagram) /* CHANGE */, initial = projectSummary(xml, [], true); // NEW
        const entry = await getEntry(initial.diagramId); // NEW
        const source = await localSource(session.identityId, entry.diagramId), daemon = await sourceService(session.identityId, source); // NEW
        const local = (await daemon.listCanvases()).find(canvas => canvas.shareId === entry.shareId); // NEW
        const canonical = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename); // NEW
        if (!local?.available || canonical(local.path) !== canonical(input.path)) throw new Error('Finish setup for the registered garden project.'); // NEW
        const cityList = await cities().then(result => result.cities).catch(() => entry.summary?.moduleCities || []); // NEW
        const summary = projectSummary(xml, cityList, true, Date.now(), entry.workerId); // NEW
        if (!summary.accessible || !summary.gardenModuleCount) throw new Error('Save the starter garden before finishing project setup.'); // NEW
        await publish({ ...entry, starterPending: false, summary, shared: summary.classification === 'shared' }); // NEW
        return { ok: true }; // NEW
    } // NEW
    async function rename(input, callerId) {
        return projectNaming.rename(input, callerId); // CHANGE: main-process administrator and identity checks precede the shared edit.
    }
    /** Copies retain attribution and optional images but gain fresh document/cell/task identities. */ // CHANGE
    async function duplicate(input) { // CHANGE
        const session = own(); // CHANGE
        if (identities.getProfile) { const saved = await identities.getProfile(session); assertIdentitySession(session); input = { ...input, projectProfile: globalThis.TrellisPersonalProfile.snapshot(saved.profile || {}), projectProfileRevision: saved.revision }; } // NEW
        const entry = await getEntry(input.diagramId); // CHANGE
        const assertCurrent = () => assertIdentitySession(session); assertCurrent(); // NEW
        const local = (await list()).gardens.find(item => item.diagramId === entry.diagramId);
        assertCurrent(); // NEW
        if (!local.available) throw new Error('Download the garden before duplicating it.');
        const xml = await portableProjectXml(await readBounded(local.path, LIMITS.diagram), path.dirname(local.path)), parsedCopy = inspectDiagram(xml), document = parsedCopy.document, diagramId = uuid(); // CHANGE: reuse the parsed layer and portable definitions without assuming a particular page/layer ID.
        if (!readProjectImages(parsedCopy) && input.fullImage != null) { // CHANGE: copies inherit image absence unless an optional cover is supplied.
            const covered = inspectDiagram(withProjectImages(document.serialize(), { version: 1, full: input.fullImage, thumbnail: null })); // NEW
            const target = parsedCopy.cells.find(cell => cell.node.hasAttribute('trellis_users_diagram_id') || cell.node.hasAttribute('trellis_history_id')); // NEW
            target.node.setAttribute(images.ATTR, covered.cells.find(cell => cell.node.hasAttribute(images.ATTR)).node.getAttribute(images.ATTR)); // NEW
        } // NEW
        const daemon = await identities.transport(session.identityId), caller = virtualCaller(session.identityId); // NEW
        daemon.setContext(caller, { diagramPath: local.path, diagramId: entry.diagramId, userId: entry.workerId }); // NEW
        const account = await daemon.workspaceAction(caller, { shareId: entry.shareId }, assertCurrent), W = globalThis.TrellisOwnerWorkspaceCore; assertCurrent(); // CHANGE: recipient authority is checked again after private decryption.
        const copiedWorkspace = W.normalize(account.value);
        delete copiedWorkspace.supplies;
        copiedWorkspace.scope = { projectId: 'standalone-project', ownerIdentityId: W.LOCAL_OWNER }; // NEW
        const layer = parsedCopy.cells.find(cell => cell.parentId === '0')?.node; // CHANGE
        if (!layer) throw new Error('The project copy has no owner-workspace layer.'); layer.setAttribute(LOCAL_WORKSPACE_ATTR, JSON.stringify(copiedWorkspace)); // NEW: transient in-memory setup data is reset below, then accepted encrypted.
        for (const page of document.pages) {
            const objects = Array.from(page.doc.getElementsByTagName('*')), replacement = new Map(); // CHANGE: xmldom collections are array-like, not iterables.
            for (const node of objects) if (node.hasAttribute('id') && !['0', '1'].includes(node.getAttribute('id'))) replacement.set(node.getAttribute('id'), uuid());
            for (const node of objects) {
                node.removeAttribute('trellis_material_plan_json');
                node.removeAttribute('trellis_material_usage_json');
                node.removeAttribute('equipment_inventory_json'); // CHANGE: portable export materializes this catalog; definitions remain in references and copied private status is reset.
                if (node.hasAttribute('trellis_seeds_json')) node.setAttribute('trellis_seeds_json', JSON.stringify(globalThis.TrellisSeedsCore.reset(node.getAttribute('trellis_seeds_json')))); // NEW
                for (const name of ['trellis_exchange_bindings_json', 'trellis_csa_program_json']) node.removeAttribute(name); // NEW: a copy cannot inherit agreement bindings.
                for (const attr of Array.from(node.attributes)) { // CHANGE
                    if (replacement.has(attr.value)) node.setAttribute(attr.name, replacement.get(attr.value));
                    else if (['trellis_task_sync_id', 'trellis_field_object_id'].includes(attr.name)) node.setAttribute(attr.name, uuid());
                    else if (['trellis_field_versions_json', 'trellis_field_acknowledgments_json'].includes(attr.name)) node.removeAttribute(attr.name);
                    else if (attr.name === 'linkedTo') node.setAttribute(attr.name, attr.value.split(',').map(value => replacement.get(value.trim()) || value.trim()).join(',')); // NEW: links follow copied object identities.
                    else if (attr.name === 'task_assignee_role_ids_json' || attr.name === 'task_assignee_team_ids_json') node.setAttribute(attr.name, JSON.stringify(JSON.parse(attr.value).map(value => replacement.get(value) || value))); // NEW
                }
                if (node.hasAttribute('trellis_users_json')) {
                    const store = JSON.parse(node.getAttribute('trellis_users_json'));
                    for (const user of store.users || []) user.admin = user.id === entry.workerId;
                    node.setAttribute('trellis_users_json', JSON.stringify(store));
                    node.setAttribute('trellis_users_diagram_id', diagramId); node.setAttribute('trellis_history_id', diagramId);
                }
            }
        }
        daemon.setContext(virtualCaller(session.identityId), { diagramId, userId: entry.workerId });
        const copyName = naming.projectName(input.name || Array.from(local.projectName || entry.projectName || entry.name).slice(0, 115).join('') + ' copy'); // NEW
        const managed = await daemon.setupCanvas(virtualCaller(session.identityId), { diagramId, xml: withProjectName(initializeCopiedSeedInventories(document.serialize()), copyName), protocolVersion: SYNC_PROTOCOL.garden, assetBasePath: path.dirname(local.path), filename: naming.filename(copyName) }, { localOwner: { userId: entry.workerId, identityId: session.identityId, name: session.username, ...(input.projectProfile === undefined ? {} : { projectProfile: globalThis.TrellisPersonalProfile.snapshot(input.projectProfile), ...(input.projectProfileRevision === undefined ? {} : { projectProfileRevision: input.projectProfileRevision }) }) }, assertCurrent }); // CHANGE: accepted setup strips the transient payload and binds a fresh independent account.
        assertCurrent(); // NEW: a late reply cannot publish another identity's private copy into the new session.
        const copy = { ...(await daemon.libraryDescriptor(managed.shareId)), name: copyName, projectName: copyName, workerId: entry.workerId, shared: false, ownerIdentityId: session.identityId }; // CHANGE
        const role = localRole(copy, daemon, session.identityId);
        if (role) copy.viewerRole = role;
        await publish(copy); await setLocalSource(session.identityId, diagramId, { keepOffline: true });
        await initializeMaps?.(session.identityId, diagramId);
        return { ok: true, entry: copy, path: managed.diagramPath };
    }
    async function download(input) {
        const session = own(), entry = await getEntry(input.diagramId), current = await identities.requireSession();
        const daemon = await identities.transport(session.identityId), device = current.devices.find(item => item.id === session.deviceId);
        const record = await identities.signAction('garden-download', { diagramId: entry.diagramId, shareId: entry.shareId, workerId: entry.workerId, device });
        await writeJson(path.join(identities.metadataRoot(session.identityId), 'downloads', record.payload.id + '.json'), record);
        const result = await daemon.registerLibraryDownload(entry);
        await setLocalSource(session.identityId, entry.diagramId, { keepOffline: !!input.keepOffline });
        return result;
    }
    async function setOffline(input) {
        const session = own(), entry = await getEntry(input.diagramId), local = await localSource(session.identityId, entry.diagramId);
        await setLocalSource(session.identityId, entry.diagramId, { ...local, keepOffline: !!input.enabled });
        if (input.enabled && !(await list()).gardens.find(g => g.diagramId === entry.diagramId).available) return download({ diagramId: entry.diagramId, keepOffline: true });
        return { ok: true };
    }
    async function removeLocal(input) {
        const session = own(), entry = await getEntry(input.diagramId), local = await localSource(session.identityId, entry.diagramId);
        const daemon = await sourceService(session.identityId, local);
        await daemon.removeLibraryDownload({ shareId: entry.shareId, confirmLoss: input.confirmLoss });
        await setLocalSource(session.identityId, entry.diagramId, { ...local, keepOffline: false });
        return { ok: true };
    }
    /** Signed self-device requests cannot approve somebody else's shared access. */
    async function processDownloads(identityId) {
        await lifecycle.processLifecycle(identityId); // NEW
        const catalogEntries = await catalog(identityId), entries = []; // CHANGE
        const registries = new Map(); // NEW: upgrades and coordinator changes reconcile during maintenance, never during reads.
        for (const entry of catalogEntries) { // CHANGE
            const source = await localSource(identityId, entry.diagramId), daemon = await sourceService(identityId, source); // NEW
            if (!registries.has(daemon)) registries.set(daemon, await daemon.listCanvases()); // NEW
            const canvases = registries.get(daemon); // CHANGE
            if (canvases.some(canvas => canvas.shareId === entry.shareId && canvas.localOnly)) continue; // CHANGE
            entries.push(entry); // CHANGE
            const replacement = canvases.find(canvas => SYNC_PROTOCOL.supportedGardens.includes(canvas.protocolVersion) && canvas.replacesShareId === entry.shareId && canvas.diagramId === entry.diagramId && canvas.available); // CHANGE
            const descriptor = await daemon.libraryDescriptor(replacement?.shareId || entry.shareId).catch(() => null); // NEW
            if (descriptor && (replacement || descriptor.coordinatorDeviceId !== entry.coordinatorDeviceId)) { Object.assign(entry, descriptor, { name: entry.name }); if (identities.session()?.identityId === identityId) await publish(entry); } // NEW
        } // NEW
        const identity = await identities.state(identityId), revocations = linkedIdentityRevocations(identity), pendingDeviceRevocations = []; // NEW
        if (revocations.length) for (const entry of entries.filter(entry => SYNC_PROTOCOL.supportedGardens.includes(entry.protocolVersion))) { // NEW
            const retirement = await lifecycle.lifecycle(identityId, entry.diagramId); if (retirement.state !== 'active' || retirement.pending) continue; // NEW
            const source = await localSource(identityId, entry.diagramId); if (!source) continue; // NEW
            const daemon = await sourceService(identityId, source); // NEW
            try { // NEW
                for (let offset = 0; offset < revocations.length; offset += 128) { // NEW: long-lived identities still fit the existing bounded membership-command envelope.
                    const result = await daemon.retireLibraryDevices({ shareId: entry.shareId, userId: entry.workerId, identityId, revocations: revocations.slice(offset, offset + 128) }); // CHANGE
                    if (!result.ok) pendingDeviceRevocations.push({ diagramId: entry.diagramId, reason: result.reason }); // CHANGE
                } // NEW
            } catch (error) { // NEW
                if (!/current approved garden device/.test(error.message)) throw error; // NEW
                pendingDeviceRevocations.push({ diagramId: entry.diagramId, reason: error.message }); // NEW: an unapproved replacement cannot impersonate a removed device to change a private garden.
            } // NEW
        } // NEW
        for (const record of await verifiedRecords(identityId, path.join(identities.metadataRoot(identityId), 'downloads'), undefined, identity)) { // CHANGE
            const request = record.payload, entry = entries.find(item => item.diagramId === request.diagramId && item.workerId === request.workerId);
            if (!entry || request.kind !== 'garden-download') continue;
            const retirement = await lifecycle.lifecycle(identityId, entry.diagramId); // NEW
            if (retirement.state !== 'active' || retirement.pending) continue; // NEW
            const local = await localSource(identityId, entry.diagramId);
            if (!local) continue;
            const device = identity.devices.find(item => item.id === request.device?.id); // CHANGE
            if (!device || device.kind !== 'desktop' || p.canonical(device) !== p.canonical(request.device)) continue;
            const daemon = await sourceService(identityId, local);
            try { await daemon.approveLibraryDevice({ shareId: entry.shareId, userId: entry.workerId, deviceId: device.syncthingId, publicKey: device.sharingPublicKey }); }
            catch (err) { if (!/needs approval/.test(err.message)) throw err; }
        }
        const records = await lifecycle.lifecycleRecords(identityId), active = entries.filter(entry => { const state = projectLifecycle(records, entry.diagramId); return state.state === 'active' && !state.pending; }); // NEW
        await projectNaming.reconcile(identityId, active, registries); // CHANGE: batch naming once, outside the listing path.
        if (identities.session()?.identityId === identityId) for (const entry of active) { // NEW
            const transport = await sourceService(identityId, await localSource(identityId, entry.diagramId));
            const registered = registries.get(transport)?.find(row => row.shareId === entry.shareId);
            const observation = registered && !registered.localRemoved && !registered.revoked
                ? localRole(entry, transport, identityId) : null;
            const remote = await transport.receiveProjectRole?.(entry, identityId).catch(() => null);
            const role = currentRole(entry, identityId, remote, observation || entry.viewerRole);
            const summary = summaries.get(identityId + ':' + entry.diagramId);
            const changed = summary && JSON.stringify({ ...summary, updatedAt: 0 }) !== JSON.stringify({ ...entry.summary, updatedAt: 0 });
            // Persist a newer remote position even when two role changes cancel
            // each other while this device is offline. A late intermediate result
            // must not be able to supersede it.
            const advance = role && (role.role !== entry.viewerRole?.role || role === remote ||
                role.evidence.epoch !== entry.viewerRole?.evidence?.epoch ||
                role.evidence.membershipVersion !== entry.viewerRole?.evidence?.membershipVersion);
            if (advance || changed) await publish({ ...entry, ...(role ? { viewerRole: role } : {}),
                ...(changed ? { summary, shared: summary.classification === 'shared' } : {}) });
        } // NEW
        return { pendingDeviceRevocations }; // NEW
    }
    /** Main-only callers may reuse their verified catalog for one maintenance pass; authority is checked by the command owner. */ // CHANGE
    async function communitySource(identityId, diagramId, verifiedCatalog) { // CHANGE
        const entry = (verifiedCatalog ?? await catalog(identityId)).find(e => e.diagramId === diagramId); // CHANGE
        if (!entry) return null; // NEW
        return { entry, daemon: await sourceService(identityId, await localSource(identityId, diagramId)) }; // NEW
    } // NEW
    /** The community service verifies coordinator authority before calling this internal method. */ // NEW
    async function acceptCommunityGrant(input) { // NEW
        const session = own(); await identities.requireSession(); // NEW
        const existing = (await catalog(session.identityId)).find(e => e.diagramId === input.descriptor.diagramId); // NEW
        if (existing?.communityGrantId !== input.requestId && !existing?.communityGrantIds?.includes(input.requestId)) { // CHANGE: older completed requests cannot replace a newer entitlement on replay.
            const state = await lifecycle.lifecycle(session.identityId, input.descriptor.diagramId); // NEW
            if (!['active', 'left'].includes(state.state)) throw new Error('Restore the garden before accepting new access.'); // NEW
            await (await identities.transport(session.identityId)).communities.prepareGrant({ ...input.descriptor, communityGrantId: input.requestId }); // NEW
            const entry = { ...existing, ...input.descriptor, name: input.descriptor.name, summary: null, workerId: input.workerId, ownerIdentityId: session.identityId, shared: true, communityGrantId: input.requestId, communityGrantIds: [...new Set([...(existing?.communityGrantIds || []), existing?.communityGrantId, input.requestId].filter(Boolean))] }; // CHANGE
            const role = currentRole(entry, session.identityId, input.viewerRole);
            if (role) entry.projectOwnership = 1;
            if (role) entry.viewerRole = role;
            summaries.delete(session.identityId + ':' + entry.diagramId);
            await publish(entry); if (state.state === 'left') await lifecycle.completeRejoin(entry); // NEW
            if (existing) await setLocalSource(session.identityId, entry.diagramId, { ...await localSource(session.identityId, entry.diagramId), departing: false, lifecycleStatus: '', lifecycleState: 'active' }); // NEW
        } // CHANGE
        return { ok: true }; // NEW
    } // NEW
    /** Discover only existing readable files; source descriptors never accept renderer filesystem paths. */ // CHANGE
    async function recipeProjects() { // CHANGE
        const session = identities.session(), managed = session ? (await list()).gardens : [], local = (await listLocal()).gardens; // CHANGE
        const entries = new Map(); // CHANGE
        for (const entry of [...managed, ...local]) if (entry.available && entry.path) { const projectKey = digest(path.resolve(entry.path)); if (!entries.has(projectKey)) entries.set(projectKey, { ...entry, projectKey }); } // CHANGE
        return [...entries.values()]; // CHANGE
    } // CHANGE
    /** Loading and committing recheck identity, current membership, garden access and immutable reference snapshots. */ // CHANGE
    async function readRecipeSources(input, includeStore = false) { // CHANGE
        const session = identities.session(), sources = [], errors = []; // CHANGE
        for (const entry of (await recipeProjects()).filter(entry => !input || entry.projectKey === input.projectKey)) { // CHANGE
            try { // CHANGE
                const state = inspectDiagram(await readBounded(entry.path, LIMITS.diagram)); // CHANGE
                const user = state.store.users?.find(user => !user.disabled && user.portableIdentityId === session?.identityId && (!entry.workerId || user.id === entry.workerId)); // CHANGE
                if (state.store.usersEnabled && (!user || !hasCanvasAccess(state, user.id))) continue; // CHANGE
                for (const cell of state.cells.filter(cell => cell.node.hasAttribute(references.ATTR))) { // CHANGE
                    const pageId = state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // CHANGE
                    if (input && (input.gardenId !== cell.id || input.pageId !== pageId)) continue; // CHANGE
                    if (state.store.usersEnabled && !hasCanvasAccess(state, user.id, Date.now(), [cell])) continue; // CHANGE: project membership alone does not reveal another garden's recipes.
                    const store = await projectReference(cell.node.getAttribute(references.ATTR), path.dirname(entry.path)); // CHANGE
                    const source = { projectKey: entry.projectKey, diagramId: entry.diagramId || state.store.diagramId || '', pageId, gardenId: cell.id, revision: store.current }; // CHANGE
                    const methodLabels = {}; for (const [entity, rid] of Object.entries(store.manifests[store.current].heads)) if (store.bindings[entity]?.table === 'PlantingMethods' && !store.revisions[rid].retired) methodLabels[store.bindings[entity].key.method_id] = store.revisions[rid].data.method_name; // CHANGE
                    sources.push({ source, name: cell.node.getAttribute('garden_name') || cell.node.getAttribute('label') || cell.id, projectName: entry.name, classification: entry.classification || (entry.shared ? 'shared' : 'private'), methodLabels, recipes: references.catalog(store, 'task_recipe_library_json')?.items || [], ...(includeStore ? { store: references.template(store, () => store.current) } : {}) }); // CHANGE
                } // CHANGE
            } catch (error) { errors.push({ projectKey: entry.projectKey, message: error.message }); } // CHANGE
        } // CHANGE
        const current = identities.session(); if (current?.identityId !== session?.identityId || current?.generation !== session?.generation) throw new Error('The active identity changed while reading recipe sources.'); // CHANGE
        return { ok: true, sources, errors }; // CHANGE
    } // CHANGE
    async function recipeSources() { return readRecipeSources(); } // CHANGE
    async function recipeSource(input) { // CHANGE
        if (!input || typeof input.projectKey !== 'string' || typeof input.pageId !== 'string' || typeof input.gardenId !== 'string') throw new Error('Choose a locally available recipe source.'); // CHANGE
        const result = await readRecipeSources(input, true); if (result.sources.length !== 1) throw new Error(result.errors[0]?.message || 'The source garden is no longer locally available or readable.'); // CHANGE
        if (result.sources[0].source.revision !== input.revision) throw new Error('The source garden changed. Refresh imports and review the recipe again.'); // CHANGE
        return { ok: true, ...result.sources[0] }; // CHANGE
    } // CHANGE
    async function referenceTemplates() { // NEW: readable local projections only; no diagram download or filesystem write.
        const session = own(), templates = [], messages = [], errors = []; // NEW
        for (const entry of (await list()).gardens.filter(item => item.available && item.path)) { // NEW
            try { // NEW
                const state = inspectDiagram(await readBounded(entry.path, LIMITS.diagram) /* CHANGE */), user = state.store.users?.find(user => user.id === entry.workerId && user.portableIdentityId === session.identityId && !user.disabled); // NEW
                if (!user || !hasCanvasAccess(state, user.id)) continue; // NEW
                for (const cell of state.cells.filter(cell => cell.node.hasAttribute(references.ATTR))) { // NEW
                    const store = await projectReference(cell.node.getAttribute(references.ATTR), path.dirname(entry.path)), settings = {}; // CHANGE
                    for (const attr of Array.from(cell.node.attributes)) if (['city_id', 'city_name', 'module_external_margin'].includes(attr.name)) settings[attr.name] = attr.value; // CHANGE: library templates exclude legacy performance budgets.
                    const margin = /(?:^|;)module_external_margin=([^;]+)/.exec(cell.node.getElementsByTagName('mxCell')[0]?.getAttribute('style') || ''); if (margin) settings.module_external_margin = margin[1]; // NEW
                    const geometry = cell.node.getElementsByTagName('mxGeometry')[0]; if (geometry) settings.geometry = { width: Number(geometry.getAttribute('width')), height: Number(geometry.getAttribute('height')) }; // NEW
                    const pageId = state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // NEW
                    const gardenName = cell.node.getAttribute('garden_name') || cell.node.getAttribute('label') || cell.id;
                    templates.push({ name: entry.name + ' / ' + gardenName, projectName: entry.projectName || entry.name, gardenName,
                        source: { diagramId: entry.diagramId, gardenId: cell.id, pageId }, references: references.template(store),
                        seeds: cell.node.hasAttribute('trellis_seeds_json') ? globalThis.TrellisSeedsCore.reset(cell.node.getAttribute('trellis_seeds_json')) : null,
                        settings, canPropose: referenceEditor(state, cell, user.id) });
                    const log = JSON.parse(cell.node.getAttribute(references.PROPOSALS) || '{"version":1,"requests":[],"decisions":[]}'); // NEW
                    for (const proposal of log.requests.filter(item => item.author === user.id)) messages.push({ diagramId: entry.diagramId, gardenId: cell.id, gardenName: entry.name, proposalId: proposal.id, source: proposal.source, decisions: log.decisions.filter(item => item.proposalId === proposal.id), pending: proposal.changes.length - log.decisions.filter(item => item.proposalId === proposal.id).reduce((sum, item) => sum + item.items.length, 0) }); // NEW
                } // NEW
            } catch (error) { errors.push({ diagramId: entry.diagramId, message: error.message }); } // NEW
        } // NEW
        return { ok: true, templates, messages, errors }; // NEW
    } // NEW
    /** Enumerate only registered downloads and direct children of the configured local folder. */ // NEW
    async function profileTargets() { // NEW
        const session = own(), targets = new Map(), key = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename); // NEW
        const managed = await list(), local = await listLocal(); assertIdentitySession(session); // NEW
        for (const entry of managed.gardens.filter(entry => entry.available && entry.path && entry.shareId)) targets.set(key(entry.path), { path: entry.path, name: entry.name, diagramId: entry.diagramId, shareId: entry.shareId, userId: entry.workerId, managed: true }); // NEW
        for (const entry of local.gardens.filter(entry => entry.available && entry.path)) { // NEW
            if (targets.has(key(entry.path))) continue; // NEW
            try { const state = inspectDiagram(await readBounded(entry.path, LIMITS.diagram)); if (!state.cells.some(cell => cell.node.hasAttribute('trellis_managed_project_json')) && state.store.users?.some(user => user.portableIdentityId === session.identityId && !user.disabled)) targets.set(key(entry.path), { path: entry.path, name: entry.name, managed: false }); } catch (_) { /* Invalid files are already isolated by the local-folder listing. */ } // NEW
        } // NEW
        return [...targets.values()]; // NEW
    } // NEW
    /** Called only by the native publication worker, never by renderer-selected identity or file paths. */ // NEW
    async function publishMemberProfile(target, profile, revision, session, assertCurrent) { // NEW
        assertIdentitySession(session); const entry = await getEntry(target.diagramId), source = await localSource(session.identityId, entry.diagramId); // NEW
        await lifecycle.assertActive(session.identityId, entry.diagramId); assertCurrent(); // NEW
        const daemon = await sourceService(session.identityId, source); // NEW
        if (!daemon.publishMemberProfile) throw new Error('Update Trellis to publish shared profile details to this project.'); // NEW
        return daemon.publishMemberProfile({ shareId: entry.shareId, userId: entry.workerId, identityId: session.identityId, profile, revision }, assertCurrent); // NEW
    } // NEW
    async function sendReferenceProposal(input) { // NEW: reuse signed object transactions and their recoverable concurrent-edit rejection.
        const session = own(); await identities.requireSession(); const entry = await getEntry(input.diagramId), source = await localSource(session.identityId, entry.diagramId), daemon = await sourceService(session.identityId, source); // NEW
        const local = (await daemon.listCanvases()).find(item => item.shareId === entry.shareId && item.available && SYNC_PROTOCOL.supportedGardens.includes(item.protocolVersion)); // NEW
        if (!local) throw new Error('The receiving garden must be locally available with collaboration enabled.'); // NEW
        const caller = 'reference-proposal:' + session.identityId + ':' + uuid(); // NEW
        daemon.setContext(caller, { diagramPath: local.path, diagramId: entry.diagramId, userId: entry.workerId }); // NEW
        try { // NEW
            const snapshot = await daemon.collaborationAction(caller, { shareId: entry.shareId, kind: 'get' }), state = inspectDiagram(snapshot.xml), user = state.store.users?.find(user => user.id === entry.workerId && user.portableIdentityId === session.identityId && !user.disabled); // NEW
            const pages = state.document.pages.filter(page => input.pageId == null || (page.container?.getAttribute('id') || '') === input.pageId).map(page => page.doc); // NEW
            const cells = state.cells.filter(cell => pages.includes(cell.node.ownerDocument) && cell.id === input.gardenId && cell.node.hasAttribute(references.ATTR)); // CHANGE
            if (!user || cells.length !== 1 || !referenceEditor(state, cells[0], user.id)) throw new Error('Editing access to the receiving garden is required.'); // NEW
            const proposal = references.clone(references.validateProposal(input.proposal)); proposal.source.originalAuthor = proposal.author; proposal.author = user.id; proposal.target = { diagramId: entry.diagramId, gardenId: input.gardenId, pageId: input.pageId || '' }; // CHANGE
            const cell = cells[0], log = JSON.parse(cell.node.getAttribute(references.PROPOSALS) || '{"version":1,"requests":[],"decisions":[]}'); // NEW
            if (log.requests.some(item => item.id === proposal.id)) return { ok: true, duplicate: true }; // NEW
            const accepted = await projectReference(cell.node.getAttribute(references.ATTR), path.dirname(local.path)); proposal.changes = proposal.changes.filter(item => !item.dependency || !accepted.manifests[accepted.current].heads[item.entityId]); // CHANGE
            log.requests.push(proposal); references.logValid(log); cell.node.setAttribute(references.PROPOSALS, JSON.stringify(log)); // NEW
            return await daemon.collaborationAction(caller, { shareId: entry.shareId, kind: 'save', baseXml: snapshot.xml, xml: state.document.serialize() }); // NEW
        } finally { daemon.forgetContext(caller); } // NEW
    } // NEW
    return { mapState, directoryMetadata, profileTargets, publishMemberProfile, projectImages, setProjectImage, accessNotices, accessNoticeCatalog, dismissAccessNotice, prepareOpen, preview, recipeSources, recipeSource, referenceTemplates, sendReferenceProposal, communitySource, acceptCommunityGrant, list, create, completeStarter, importCurrent, rename, setSuffix: projectNaming.setSuffix, duplicate, download, setOffline, removeLocal, getEntry, catalog, verifiedRecords, processDownloads, cities, getReferenceCity, setReferenceCity, getCurrencyPreference, setCurrencyPreference, listLocal, configureLocalFolder, ...lifecycle }; // CHANGE
}
