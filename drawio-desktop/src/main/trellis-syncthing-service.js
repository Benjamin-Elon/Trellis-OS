import { createProofRepository } from './trellis-proof-repository.js'; // NEW
import { createCoordinationUptime } from './trellis-coordination-uptime.js'; // NEW
import { verifyHosting, hostingScope, hostingCoverage } from './trellis-hosting-policy.js'; // NEW
import { coordinationPolicy, uptimeSummary, validateUptimeReport, validateUptimeProgress } from './trellis-coordination-state.js'; // NEW
import { readProjectAuthority } from './trellis-project-proof-authority.js'; // NEW
import { validateProofRef } from './trellis-proof-store.js'; // NEW
import { waitUntil } from './trellis-service-work.js'; // CHANGE
import { seedRequestApprovalId, seedRequestDeliveryId, seedRequestWithdrawalId } from './trellis-seed-request.js'; // CHANGE
import { writeCropAssets } from './trellis-asset-policy.js';
import { readVerifiedAsset } from './trellis-asset-policy.js'; // NEW
import { readBounded, readJson, LIMITS } from './trellis-input-policy.js'; // NEW
// NEW: Main-process owner of managed canvases, Syncthing, and per-canvas membership.
import fs from 'node:fs/promises';
import { verifyInvitationRequester } from './trellis-invitation-request.js'; // NEW
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EventEmitter } from 'node:events';
import { SYNC_PROTOCOL, SYNCTHING_VERSION, SHARE_SCHEMA, digest, makeId, safeId, canonical, signRecord, verifyRecord, parseXml, inspectDiagram, activeAdmin, hasCanvasAccess, encodeBlock, decodeBlock, inviteFingerprint } from './trellis-share-protocol.js'; // CHANGE
import { XMLSerializer } from '@xmldom/xmldom'; // NEW: configuration edits use the same structured XML parser.
import { verifyMacResigning } from './trellis-binary-integrity.js'; // NEW
import { windowsSyncFilename } from './trellis-windows-sync.js';
import { assertSharingFileAccess } from './trellis-sharing-files.js'; // NEW
import { createCollaborationStore } from './trellis-collaboration-store.js'; // NEW
import { bindLocalOwner, markManagedProject, MANAGED_PROJECT_ATTR } from './trellis-owner-workspace-import.js'; // CHANGE
import { createCoordinatorController } from './trellis-coordinator-controller.js'; // NEW
import { exchangeProjectAvailability } from './trellis-exchange-availability.js'; // CHANGE
import { automaticBackupApproval, backupReplicationPeers, coordinatorCandidates, verifyProjectAuthority } from './trellis-coordinator-policy.js'; // CHANGE
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // CHANGE
import { verifyGardenEvidence, prepareGardenEvidence } from './trellis-community-protocol.js'; // CHANGE
import { createHistoryTransport } from './trellis-history-transport.js'; // NEW
import { createProjectTransport } from './trellis-project-transport.js'; // NEW
import { createProjectPublication } from './trellis-project-publication.js'; // NEW
import { naming, projectName, withProjectName } from './trellis-project-naming.js'; // CHANGE
import { projectImages as readProjectImages, withProjectImages, imageVersion } from './trellis-project-images.js'; // NEW
import { profileSupport } from './trellis-profile-publication.js'; // NEW
import { diffObjects } from './trellis-collaboration-protocol.js'; // CHANGE
import { permissions, permissionSnapshot } from './trellis-permission-policy.js'; // NEW // NEW
import { createProjectionNaming } from './trellis-projection-naming.js'; // NEW
import { createFieldProcessing } from './trellis-field-processing.js'; // NEW
import { createMetadataChannels } from './trellis-metadata-channels.js'; // NEW
import { createCommunityTransport } from './trellis-community-transport.js'; // NEW
import { createExchangeVault } from './trellis-exchange-vault.js'; // NEW
import { announceActivityEndpoint, readActivityView } from './trellis-exchange-activity-transport.js'; // NEW
import { createCsaRuntime } from './trellis-csa-runtime.js'; // NEW
import { createExchangeRuntime } from './trellis-exchange-runtime.js'; // NEW
import { validateExchangeRoute } from './trellis-exchange-routing.js'; // NEW
import { exchangeRegistrationId } from './trellis-exchange-registration.js'; // CHANGE
import { createExchangeChannelClient, PRIVATE_DELIVERY_TIMEOUT_MS } from './trellis-exchange-channel-client.js'; // CHANGE
import { linkedDeviceRetirement, linkedDeviceRevoked, retireLinkedMembers } from './trellis-linked-device-revocations.js'; // NEW
import { createActivityService } from './trellis-activity-service.js'; // NEW
import { createProjectRegistry } from './trellis-project-registry.js'; // NEW: persist descriptors and operational records separately from runtime policy.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const exists = async filename => { try { await fs.access(filename); return true; } catch (_) { return false; } };
const samePath = (a, b) => process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
/** Cache stable roster permissions; provisional invitation authority expires without an XML edit. */ // NEW
export function canClaimCurrentActivity(policy, userId, key, at) { // NEW
    if (!policy) return false; // NEW
    const query = JSON.stringify([userId, key]), cacheable = policy.storedUsers.has(userId); // NEW
    let rank = cacheable ? policy.ranks.get(query) : undefined; // NEW
    if (rank === undefined) { // NEW
        rank = permissions.authority(policy.snapshot, userId, key, at); // NEW
        if (cacheable) policy.ranks.set(query, rank); // NEW
    } // NEW
    return rank > 0 || policy.bootstrapKeys.has(key) && policy.snapshot.store.invites?.some(invite => invite.pendingUserId === userId && invite.status === 'pending' && invite.expiresAt > at); // NEW
} // NEW
/** Count complete serving devices, not people; incomplete telemetry is never zero. */ // NEW
export async function countProjectSeeds({ members, deviceId, connections, hasLocalCopy, completion }) { // NEW
    const candidates = [...new Set(members.map(member => member.deviceId))].filter(id => id === deviceId ? hasLocalCopy : connections[id]?.connected); // NEW
    const results = await Promise.allSettled(candidates.map(async id => { // NEW
        const status = await completion(id); // NEW
        if (id !== deviceId && ['paused', 'notSharing'].includes(status.remoteState)) return false; // NEW
        if (id !== deviceId && status.remoteState !== 'valid' || !Number.isFinite(status.completion) || !Number.isFinite(status.needItems) || !Number.isFinite(status.globalItems)) throw new Error('Seed availability is unknown.'); // NEW
        return status.globalItems > 0 && status.completion === 100 && status.needItems === 0; // NEW
    })); // NEW
    return results.some(result => result.status === 'rejected') ? null : results.filter(result => result.value === true).length; // NEW
} // NEW
export { writeAtomic, writeImmutable } from './trellis-file-persistence.js'; // CHANGE: preserve existing imports while sharing the durable primitives.
import { writeAtomic, writeImmutable } from './trellis-file-persistence.js'; // CHANGE
import { acceptedRoles, createRoleDelivery } from './trellis-project-roles.js';
import { createRevocationDelivery, signRevocation } from './trellis-project-revocations.js';
async function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
    });
}
function localReference(value, base) {
    if (!value || /^(?:data:|https?:|mxgraph\.|#)/i.test(value)) return null;
    if (/^file:/i.test(value)) return fileURLToPath(value);
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) return null;
    return path.resolve(base, decodeURIComponent(value));
}
/** Visit explicit image/link references through XML and HTML parsers, never directory scans. */
async function relocateAssets(state, base, destination, privatePaths, inspectOnly = false) { // CHANGE: reviewed re-sharing inspects the same explicit assets without writing them.
    const copied = new Map(), manifest = []; // CHANGE
    const missing = new Set();
    async function replace(value) {
        const source = localReference(value, base);
        if (!source) return value;
        for (const privatePath of privatePaths) await assertSharingFileAccess(source, privatePath); // CHANGE: identity vaults and sibling transports are private too.
        const stat = await fs.stat(source).catch(() => null);
        if (!stat || !stat.isFile()) { missing.add(source); return value; }
        if (!copied.has(source)) {
            const bytes = await readBounded(source, LIMITS.attachment, null); // CHANGE
            const name = digest(bytes).slice(0, 16) + path.extname(source).toLowerCase();
            const relative = 'assets/' + name;
            manifest.push({ source, relative, hash: digest(bytes) }); // CHANGE
            if (!inspectOnly) { await fs.mkdir(path.join(destination, 'assets'), { recursive: true }); // CHANGE
            await fs.writeFile(path.join(destination, relative), bytes, { flag: 'wx' }).catch(async err => {
                if (err.code !== 'EEXIST' || digest(await readBounded(path.join(destination, relative), LIMITS.attachment, null)) !== digest(bytes)) throw err;
            }); } // CHANGE
            copied.set(source, relative);
        }
        return copied.get(source);
    }
    for (const page of state.document.pages) for (const node of Array.from(page.doc.getElementsByTagName('*'))) {
        if (node.hasAttribute('style')) {
            const tokens = node.getAttribute('style').split(';');
            for (let i = 0; i < tokens.length; i++) if (tokens[i].startsWith('image=')) tokens[i] = 'image=' + await replace(tokens[i].slice(6));
            node.setAttribute('style', tokens.join(';'));
        }
        for (const attr of ['link', 'href', 'src']) if (node.hasAttribute(attr)) {
            const value = node.getAttribute(attr);
            node.setAttribute(attr, await replace(value));
        }
        // Draw.io HTML labels are XML attribute values; parse only labels with explicit local media.
        for (const attr of ['label', 'value']) {
            const label = node.getAttribute(attr);
            if (!label || !/<(?:img|a)\b/i.test(label)) continue;
            const { DOMParser, XMLSerializer } = await import('@xmldom/xmldom');
            const html = new DOMParser().parseFromString('<div>' + label + '</div>', 'text/html');
            for (const image of Array.from(html.getElementsByTagName('img'))) if (image.hasAttribute('src')) image.setAttribute('src', await replace(image.getAttribute('src')));
            for (const link of Array.from(html.getElementsByTagName('a'))) if (link.hasAttribute('href')) link.setAttribute('href', await replace(link.getAttribute('href'))); // CHANGE: relative local links are explicit assets too; web links remain unchanged.
            const serializer = new XMLSerializer();
            node.setAttribute(attr, Array.from(html.documentElement.childNodes).map(child => serializer.serializeToString(child)).join(''));
        }
    }
    if (missing.size) throw new Error('Referenced local asset is missing or not a file:\n' + [...missing].join('\n'));
    return manifest.sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : 0); // CHANGE
}

export function createSyncthingService(options) {
    const syncCapabilities = Object.freeze({ ...SYNC_PROTOCOL.capabilities, ...options.capabilities }); // NEW: only main-process construction may enable test capabilities.
    const requireSyncCapability = name => { if (syncCapabilities[name] !== true) throw Object.assign(new Error('This synchronization capability is not available until coordinator qualification is complete: ' + name + '.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); }; // NEW
    const events = new EventEmitter();
    const coordinatorControllers = new Map(); // NEW: device-level orchestration survives window close and personal logout.
    const profile = options.profilePath || path.join(options.userDataPath, 'trellis-sharing'); // CHANGE: isolate each portable identity's daemon and secrets.
    const canvasesRoot = options.canvasesRoot || path.join(options.documentsPath, 'Trellis', 'Shared Canvases'); // CHANGE: retain legacy paths by default.
    const projectRegistry = createProjectRegistry({ profile, writeAtomic }); // CHANGE
    let registry = [];
    let retainedRecords = [], localCanvases = [], registrationIssues = []; // CHANGE
    const localAvailability = new Map(); // CHANGE
    const localOnlyReason = 'Sharing is disabled for this old project. It opens as a local file.'; // CHANGE
    let uptimeJournal; const uptimePublished = new Map(), hostedAcknowledgedAt = new Map(); // NEW
    let keys;
    let deviceId = '';
    let apiKey = '';
    let apiAddress = '';
    let loopbackPort;
    let child = null;
    let identityChild = null;
    let lifecycleGeneration = 0;
    let initialization;
    let starting;
    let stopping = null; // NEW: concurrent stops own the same child-exit observation.
    const requests = new Set(); // NEW: shutdown aborts in-flight REST calls before they can mutate readiness.
    let stopped = true;
    let retries = 0;
    let restartTimer = null; // NEW: one bounded restart schedule per daemon lifecycle.
    let timer;
    let presenceTimer, presenceTask, heartbeatTimer, coordinationTask; // CHANGE: connection observations cannot wait for garden journal replay.
    let polling = false, pollTask = null, pollRequested = false; // CHANGE
    let lastError = '';
    let runtimeReady = false;
    let connectionSnapshot = null; // NEW: ephemeral observations, never persisted or sent to the renderer.
    let identitySync = null; // NEW: catalog/events have their own folder, independent of downloaded diagrams.
    let configurationQueue = Promise.resolve(); // NEW: prevent concurrent folder configuration from losing unrelated updates.
    const sessions = new Map();
    const statuses = new Map();
    const collaborationStores = new Map(); // NEW: journals are scoped to the transport and project.
    const exchangeRequestQueues = new Map(), exchangeClients = new Set(); // NEW: member streams serialize independently of garden acceptance and retain only active requests.
    const backupPeers = new Map(); // CHANGE: derived only from verified accepted project policy.
    const activityServices = new Map(), verifiedRosters = new Map(), verifiedPolicies = new Map(); // NEW: neither activity nor recovery shares a journal queue.
    const fetchApi = options.fetch || globalThis.fetch;
    const launch = options.spawn || spawn;
    const now = options.now || Date.now;
    const projectPublication = createProjectPublication({ canvases: () => registry, available: () => runtimeReady && !stopped && !stopping && !identitySync?.paused, hasRemoteReplica: canvas => [...canvas.members, ...(backupPeers.get(canvas.shareId) || [])].some(peer => peer.deviceId !== (deviceId || canvas.localDeviceId)), writeImmutable, scanBatch: (canvas, paths) => api('db/scan?folder=' + encodeURIComponent(canvas.folderId) + paths.map(relative => '&sub=' + encodeURIComponent(relative)).join(''), 'POST'), scan: (canvas, relative) => api('db/scan?folder=' + encodeURIComponent(canvas.folderId) + '&sub=' + encodeURIComponent(relative), 'POST') }); // NEW: accepted backup candidates are replicas even without a human project account.
    const projectionNaming = createProjectionNaming({ profile, persist, sessions, writeAtomic, beforeRename: options.beforeProjectionRename }); // NEW
    const projectTransport = createProjectTransport({ capabilities: syncCapabilities, requestCoordinatorHandoff: (canvas, available, target) => coordinatorController(canvas).requestHandoff(available, target), initialize: async input => { await initialize(); const canvas = registry.find(row => row.shareId === input?.shareId); if (canvas) await hydrateRegistration(canvas); }, start, api, persist, configureCanvas, publishMembership, writeImmutable, writeAtomic, collaborationStore, detach: detachProject, validateManaged, profile, now, emit, beforeRetire: async (canvas, input) => { await activityServices.get(canvas.shareId)?.close(); activityServices.delete(canvas.shareId); return communities.retire(canvas, input); }, deviceId: () => deviceId, keys: () => keys, registry: () => registry, runtimeReady: () => runtimeReady }); // CHANGE: hydrate a retired project only when its lifecycle operation needs it.
    const metadataChannels = createMetadataChannels({ profile, initialize, start, api, writeAtomic, isReady: () => runtimeReady, isPaused: () => identitySync?.paused, peerAllowed: peer => !identitySync?.revokedSyncthingIds?.includes(peer), generation: () => lifecycleGeneration, canConfigure: () => !stopping && options.canStart?.() !== false, deviceAddresses: options.deviceAddresses, scheduleConfiguration }); // CHANGE
    const communities = createCommunityTransport({ profile, userDataPath: options.userDataPath, announceFiles: announcePublishedFiles, sharingPaused: () => !!identitySync?.paused, online: () => runtimeReady && !stopped && !stopping && !identitySync?.paused && options.canStart?.() !== false, capabilities: syncCapabilities, availableDevices: () => Object.entries(memberConnections().connections).filter(([, observation]) => observation.connected).map(([id]) => id), initialize, writeAtomic, writeImmutable: projectPublication.write, persist, configureCanvas, publishMembership, registerCommunityBackup, stopCommunityBackup, onDiagnostic: (error, scope) => options.onCoordinationDiagnostic?.({ ...scope, code: error.code, reason: error.message, ref: error.ref, stack: error.stack }), collaborationStore, canvasState, listCities: options.listCities, monotonic: options.monotonic, hostedScope: options.hostedScope, assertHosting: (state, scope) => { if (options.hostedScope) { const grant = state.coordination?.hosting; const host = verifyHosting(grant, scope); if (canonical(scope) !== canonical(options.hostedScope) || host.deviceId !== deviceId || host.publicKey !== keys.publicKey || !hostingCoverage(grant, now()).accepting) throw new Error("Hosted directory consent or coverage is unavailable."); } }, descriptor: libraryDescriptor, known: shareId => registry.find(c => c.shareId === shareId), reset: shareId => { collaborationStores.delete(shareId); statuses.delete(shareId); }, deviceId: () => deviceId || registry.find(c => c.localDeviceId)?.localDeviceId, keys: () => keys }); // CHANGE

    const fieldProcessing = createFieldProcessing({ profile, canvases: () => registry, storeFor: collaborationStore, transport: communities, configureChannel: metadataChannels.configure, deviceId: () => deviceId, worker: options.fieldWorker, online: () => runtimeReady && !stopped && !stopping && !identitySync?.paused && options.canStart?.() !== false, session: options.getIdentitySession, now, onStatus: emit }); // NEW
    const exchange = createExchangeRuntime({ profile, onDiagnostic: options.onExchangeDiagnostic, activitySourceConnected: id => id === deviceId || memberConnections().connections[id]?.connected === true, canvases: () => registry, storeFor: collaborationStore, transport: communities, deviceId: () => deviceId, keys: () => keys, isOnline: () => runtimeReady && !stopped && !stopping && !identitySync?.paused && options.canStart?.() !== false, configureChannel: metadataChannels.configure, discoverReferences: () => communities.exchangeReferences(), writeAtomic, writeImmutable: projectPublication.write, now, announceFiles: async (id, directory, filenames) => { // NEW
        if (!runtimeReady || stopped || identitySync?.paused) return; // NEW
        const paths = [...new Set(filenames.map(filename => path.relative(directory, filename).replaceAll('\\', '/')).filter(relative => ['.trellis/proofs/', '.trellis/collaboration-v6/', 'source-requests/', 'source-replies/', 'source-reply-heads/', 'source-reply-archive/', 'replies/', 'activity/'].some(prefix => relative.startsWith(prefix)) && !relative.split('/').includes('..')))]; // CHANGE
        await Promise.allSettled(paths.map(relative => api('db/scan?folder=' + encodeURIComponent('trellis-exchange-' + safeId(id)) + '&sub=' + encodeURIComponent(relative), 'POST'))); // NEW
    } }); // NEW
    const csa = createCsaRuntime({ profile, isNewBusinessReady: canvas => projectExchangeAvailability(canvas).newBusiness === true, canvases: () => registry, storeFor: collaborationStore, transport: communities, writeAtomic, writeImmutable: projectPublication.write, now, configureChannel: metadataChannels.configure, isOnline: () => runtimeReady && !stopped && !stopping && !identitySync?.paused && options.canStart?.() !== false, onChange: emit, announce: async (id, directory, filenames) => { // NEW
        if (!runtimeReady || stopped || stopping) return; // NEW
        await Promise.allSettled(filenames.map(filename => api('db/scan?folder=' + encodeURIComponent('trellis-exchange-' + id) + '&sub=' + encodeURIComponent(path.relative(directory, filename).replaceAll('\\', '/')), 'POST'))); // NEW
    } }); // NEW
    /** Internal services may count verified members against a recent daemon observation. */ // NEW
    function memberConnections() { // NEW
        const available = runtimeReady && !stopped && connectionSnapshot?.generation === lifecycleGeneration && now() - connectionSnapshot.at < 15000; // NEW
        const revoked = new Set(identitySync?.revokedSyncthingIds || []); // NEW
        return { available: !!available, deviceId, paused: !!identitySync?.paused, connections: available ? Object.fromEntries(Object.entries(connectionSnapshot.connections).filter(([id]) => !revoked.has(id))) : {} }; // NEW
    } // NEW

    async function initialize(operational = true) { // CHANGE: index-only listing must not hydrate project records.
        initialization ||= (async () => { // CHANGE
            await fs.mkdir(profile, { recursive: true, mode: 0o700 });
            const savedRegistry = await projectRegistry.load(); // CHANGE
            loadRegistrations(savedRegistry); // CHANGE: isolate unsupported entries without discarding retained local data.
            await Promise.all(localCanvases.map(localCanvasListing)); // CHANGE: validate local paths before advertising them to a renderer.
            identitySync = await readJson(path.join(profile, 'identity-sync.json')) /* CHANGE */.catch(err => { if (err.code === 'ENOENT') return null; throw err; }); // NEW
            const keyPath = path.join(profile, 'signing-key.json');
            if (await exists(keyPath)) keys = await readJson(keyPath) /* CHANGE */;
            else {
                const generated = crypto.generateKeyPairSync('ed25519');
                keys = { publicKey: generated.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: generated.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
                await writeAtomic(keyPath, JSON.stringify(keys));
            }
            apiKey = await fs.readFile(path.join(profile, 'api-key'), 'utf8').catch(err => { if (err.code === 'ENOENT') return crypto.randomBytes(32).toString('hex'); throw err; });
            await writeAtomic(path.join(profile, 'api-key'), apiKey);
        })();
        await initialization; // CHANGE
        if (operational) { const budget = { used: 0, maximum: LIMITS.replay }; for (const canvas of registry.filter(row => !row.projectRetired && !row.localRemoved && !row.registrationError && !projectRegistry.loaded(row))) await hydrateRegistration(canvas, budget).catch(() => {}); } // NEW: bound aggregate startup reads and isolate broken records.
    }
    async function persist() { await projectRegistry.save([...retainedRecords, ...registry], new Set(retainedRecords.filter(canvas => !localCanvases.includes(canvas)))); } // CHANGE
    const roleDelivery = createRoleDelivery({ profile, channels: metadataChannels, localDevice: () => deviceId, keys: () => keys, now });
    const revocations = createRevocationDelivery({profile,channels:metadataChannels,localDevice:()=>deviceId});
    /** Only a verified operational record may supply membership or coordinator state. */ // NEW
    async function hydrateRegistration(canvas, budget) { // NEW
        try { // NEW
            await projectRegistry.hydrate(canvas, budget); // NEW
            if (!Array.isArray(canvas.members)) throw new Error('Invalid project registration membership.'); // NEW
        } catch (error) { // NEW
            Object.defineProperty(canvas, 'registrationError', { value: 'Project registration could not be loaded: ' + error.message, configurable: true }); // NEW
            canvas.localRemoved = true; // NEW: inert in existing transport/background filters; the registry store preserves the original failed reference.
            if (!registrationIssues.some(issue => issue.shareId === canvas.shareId && issue.reason === canvas.registrationError)) registrationIssues.push({ shareId: canvas.shareId, code: 'REGISTRATION_UNAVAILABLE', reason: canvas.registrationError }); // NEW
            throw error; // NEW
        } // NEW
    } // NEW
    /** Only validated current registrations may enter transport or collaboration operations. */ // CHANGE
    function loadRegistrations(saved) { // CHANGE
        registry = []; retainedRecords = []; localCanvases = []; registrationIssues = []; // CHANGE
        for (const [index, canvas] of saved.entries()) { // CHANGE
            try { // CHANGE
                if (projectRegistry.quarantined(canvas)) throw new Error('Retained invalid sharing registration.'); // NEW
                safeId(canvas?.shareId); safeId(canvas.diagramId); validateManaged(canvas); // CHANGE
                if (typeof canvas.filename !== 'string' || path.basename(canvas.filename) !== canvas.filename || !/\.drawio$/i.test(canvas.filename)) throw new Error('Invalid diagram filename.'); // CHANGE
                const current = canvas.contractRevision === SYNC_PROTOCOL.contractRevision && SYNC_PROTOCOL.supportedGardens.includes(canvas.protocolVersion) && canvas.folderId === SYNC_PROTOCOL.gardenFolder(canvas.shareId, canvas.protocolVersion); // CHANGE
                const local = ([4, 5].includes(canvas.protocolVersion) && !current && canvas.folderId === 'trellis-v' + canvas.protocolVersion + '-' + canvas.shareId) || (canvas.protocolVersion === undefined || canvas.protocolVersion === 1) && canvas.folderId === 'trellis-' + canvas.shareId || canvas.protocolVersion === 2 && canvas.folderId === 'trellis-v2-' + canvas.shareId || canvas.protocolVersion === 3 && canvas.folderId === 'trellis-v3-' + canvas.shareId; // CHANGE: old projects retain only local-file access. // CHANGE
                if (!current && !local) throw new Error('Unsupported sharing registration.'); // CHANGE
                if (current) { // CHANGE
                    if (projectRegistry.loaded(canvas) && !Array.isArray(canvas.members) || registry.some(entry => entry.shareId === canvas.shareId || samePath(entry.diagramPath, canvas.diagramPath))) throw new Error('Invalid or duplicate current registration.'); // CHANGE
                    registry.push(canvas); // CHANGE
                } else { retainedRecords.push(canvas); localCanvases.push(canvas); } // CHANGE
            } catch (error) { // CHANGE
                retainedRecords.push(canvas); // CHANGE
                registrationIssues.push({ index, shareId: typeof canvas?.shareId === 'string' ? canvas.shareId : undefined, reason: error.message }); // CHANGE
            } // CHANGE
        } // CHANGE
    } // CHANGE
    /** Resolve retained documents inside their configured root, including through directory aliases. */ // CHANGE
    async function localCanvasListing(canvas) { // CHANGE
        let available = false, reason = localOnlyReason; // CHANGE
        try { // CHANGE
            validateManaged(canvas); // CHANGE
            const [root, folder, filename] = await Promise.all([fs.realpath(canvasesRoot), fs.realpath(canvas.folderPath), fs.realpath(canvas.diagramPath)]); // CHANGE
            if (!samePath(path.dirname(folder), root) || !samePath(path.dirname(filename), folder)) throw new Error('Retained diagram is outside managed storage.'); // CHANGE
            available = !canvas.projectRetired && (await fs.stat(filename)).isFile(); // CHANGE
        } catch (error) { if (error.code !== 'ENOENT') { reason = error.message; if (!registrationIssues.some(issue => issue.shareId === canvas.shareId && issue.reason === reason)) registrationIssues.push({ shareId: canvas.shareId, reason }); } } // CHANGE
        localAvailability.set(canvas, available); // CHANGE
        return { ...localCanvasStatus(canvas), available, path: available ? canvas.diagramPath : null, folderPath: available ? canvas.folderPath : null, filename: canvas.filename, name: canvas.label || canvas.filename, projectName: canvas.projectName || '', reason: available ? localOnlyReason : reason === localOnlyReason ? 'No local copy.' : reason }; // CHANGE
    } // CHANGE
    function localCanvasStatus(canvas) { // CHANGE
        return { localOnly: true, managed: false, protocolVersion: canvas.protocolVersion ?? 1, state: 'localOnly', shareId: canvas.shareId, diagramId: canvas.diagramId, label: canvas.label, diagramPath: localAvailability.get(canvas) ? canvas.diagramPath : null, available: !!localAvailability.get(canvas), localRemoved: !!canvas.localRemoved, pending: false, seeds: 0, connectedCollaborators: 0, collaborators: [], reason: localOnlyReason }; // CHANGE
    } // CHANGE
    /** Only library orchestration may enable a personal filename; this method is not renderer-dispatched. */ // NEW
    async function setProjectNaming(input) { // NEW
        await initialize(); const canvas = canvasById(input.shareId); // NEW
        if (canvas.localRemoved || canvas.pending || canvas.revoked || canvas.projectRetired || canvas.projectFenced) throw new Error('Download an active project before changing its name.'); // NEW
        const store = collaborationStore(canvas), snapshot = await store.snapshot(), state = inspectDiagram(snapshot.xml); // NEW
        const user = state.store.users?.find(user => user.id === input.userId && user.portableIdentityId === input.identityId && !user.disabled); // NEW
        if (!user || !hasCanvasAccess(state, user.id)) throw new Error('This identity is not linked to an active project member.'); // NEW
        if (input.name !== undefined || !projectName(state) && user.admin && input.fallbackName) { // NEW
            const caller = input.callerId ?? 'project-name:' + input.identityId, name = input.name ?? input.fallbackName; // CHANGE
            const targets = diffObjects(snapshot.xml, withProjectName(snapshot.xml, name)).targets; // NEW
            const result = await store.action(caller, user.id, { kind: 'projectName', name }); // CHANGE
            await store.action(caller, user.id, { kind: 'release', targets }); // CHANGE: naming cannot release unrelated editing holds in the originating window.
            if (!result.ok) throw new Error(result.reason || 'Project rename could not be accepted.'); // NEW
        } // NEW
        canvas.namingEnabled = input.personalProjection !== false; canvas.namingSuffix = canvas.namingEnabled ? naming.suffix(input.suffix || '') : ''; // CHANGE: never personalize a legacy projection shared by local identities.
        await store.refresh(); await persist(); // NEW
        return canvasListing(canvas); // CHANGE: a naming edit does not rescan unrelated canvases.
    } // NEW
    /** Library image edits use the same accepted metadata action as project naming. */ // NEW
    async function projectImages(input, assertCurrent = () => {}) { // NEW
        await initialize(); assertCurrent(); const canvas = canvasById(input.shareId); // NEW
        if (canvas.localRemoved || canvas.pending || canvas.revoked || canvas.projectRetired || canvas.projectFenced) throw new Error('Download an active project before editing its images.'); // NEW
        const store = collaborationStore(canvas), state = inspectDiagram((await store.snapshot()).xml); assertCurrent(); // NEW
        const user = state.store.users?.find(user => user.id === input.userId && user.portableIdentityId === input.identityId && !user.disabled && user.admin); // NEW
        if (!user || !hasCanvasAccess(state, user.id)) throw new Error('Only an active project administrator can edit project images.'); // NEW
        if (input.target !== undefined) { // NEW
            const owner = sessions.get(input.callerId); // NEW
            const caller = owner?.diagramId === canvas.diagramId && owner.userId === user.id ? input.callerId : 'project-image:' + input.identityId; // CHANGE: unopened projects use authenticated library authority without replacing the window's document context.
            const targets = diffObjects(state.document.serialize(), withProjectImages(state.document.serialize(), { ...(readProjectImages(state) || { version: 1, full: null, thumbnail: null }), [input.target]: input.image })).targets; // NEW // NEW
            const result = await store.action(caller, user.id, { kind: 'projectImage', target: input.target, image: input.image, expectedVersion: input.expectedVersion }, assertCurrent); assertCurrent(); // CHANGE
            if (!result.ok) throw new Error(result.reason || 'The project image could not be accepted.'); // NEW
            await store.action(caller, user.id, { kind: 'release', targets }); // NEW: leave unrelated window holds intact. // NEW
            await store.refresh(); // NEW
        } // NEW
        const value = readProjectImages(inspectDiagram((await store.snapshot()).xml)); assertCurrent(); // NEW
        return { ok: true, images: value, versions: { full: imageVersion(value?.full), thumbnail: imageVersion(value?.thumbnail) } }; // NEW
    } // NEW
    /** Internal identity orchestration publishes through the normal accepted object transaction. */ // NEW
    async function publishMemberProfile(input, assertCurrent = () => {}) { // NEW
        await initialize(); assertCurrent(); const canvas = canvasById(input.shareId); // NEW
        if (canvas.localRemoved || canvas.pending || canvas.revoked || canvas.projectRetired || canvas.projectFenced) throw new Error('Download an active project before updating its profile.'); // NEW
        const store = collaborationStore(canvas), state = inspectDiagram((await store.snapshot()).xml); assertCurrent(); // NEW
        const member = state.store.users?.find(user => user.id === input.userId && user.portableIdentityId === input.identityId && !user.disabled); // NEW
        if (!member || !hasCanvasAccess(state, member.id)) throw new Error('The linked project membership is unavailable.'); // NEW
        const author = deviceId || canvas.localDeviceId, directory = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + (canvas.protocolVersion || 6), 'profile-support'), filename = path.join(directory, safeId(author) + '.json'); // NEW
        const support = signRecord({ schema: 1, kind: 'personal-profile-support', version: 1, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: author }, keys.privateKey); assertCurrent(); // NEW
        const prior = await readJson(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (canonical(prior) !== canonical(support)) { await writeAtomic(filename, JSON.stringify(support)); await announcePublishedFiles(canvas, [filename]); } // NEW
        const announcements = new Map(await Promise.all(canvas.members.map(async device => [device.deviceId, await readJson(path.join(directory, safeId(device.deviceId) + '.json')).catch(error => { if (error.code === 'ENOENT') return null; throw error; })]))); assertCurrent(); // NEW
        const missing = profileSupport(canvas, announcements); if (missing.length) throw Object.assign(new Error('Update Trellis and sign in on every project device before retrying shared profile updates. Waiting for: ' + [...new Set(missing)].map(id => state.store.users?.find(user => user.id === id)?.name || 'project device').join(', ')), { code: 'PROFILE_CLIENT_UPGRADE_REQUIRED' }); // NEW
        const caller = 'member-profile:' + input.identityId; // NEW
        try { // NEW
            const result = await store.action(caller, member.id, { kind: 'memberProfile', identityId: input.identityId, profile: input.profile, revision: input.revision }, assertCurrent); assertCurrent(); // NEW
            if (!result.ok || result.submissionStatus && result.submissionStatus !== 'accepted' || result.localComplete === false) throw new Error(result.reason || 'Profile publication is awaiting project acceptance. Update older Trellis clients if this persists.'); // NEW
            await store.refresh(); return { ok: true }; // NEW
        } finally { store.forget(caller); } // NEW
    } // NEW
    function validateCollaborationActor(canvas, actor, xml) { // CHANGE // NEW
        if (typeof actor.callerId !== 'number') return; // NEW: internal library orchestration uses its separately authenticated identity owner.
        const session = authorizeCanvas(actor.callerId, canvas); if (session.userId !== actor.userId) throw new Error('The document author changed during preparation.');
        if (xml && options.getIdentitySession) { // CHANGE
            const native = options.getIdentitySession(), users = inspectDiagram(xml).store.users || []; // CHANGE
            const member = users.find(user => user.id === actor.userId); // CHANGE
            if (member && (member.portableIdentityId !== native?.identityId || users.filter(user => user.portableIdentityId === native.identityId).length !== 1)) throw new Error('Project membership does not match the authenticated Trellis identity.'); // CHANGE: active authority comes from the prior accepted roster; authorized suspension can change the next state.
        } // CHANGE // NEW
    } // NEW
    /** Expedite only freshly published coordination files; signed verification still owns acceptance. */ // CHANGE
    async function announcePublishedFiles(canvas, filenames) { // CHANGE
        await projectPublication.announce(canvas, filenames, { wait: false }); // CHANGE: encrypted dependencies share the existing accepted-head wakeup.
    } // CHANGE
    function collaborationStore(canvas) { // NEW
        projectRegistry.runtime(canvas); // NEW: current-state policy updates remain process-local even when another operation persists the registry.
        if (!collaborationStores.has(canvas.shareId)) collaborationStores.set(canvas.shareId, createCollaborationStore({ canvas, workspaceTransport: communities,
            readySuccessors: position => coordinatorController(canvas).readyDevices(position),
            capabilities: syncCapabilities, deviceId: deviceId || canvas.localDeviceId, keys, profile, now, writeAtomic, writeImmutable: projectPublication.write, beforeCoordinatorReady: state => { assertHostedProject(canvas, state); return createExchangeVault({ canvas, transport: communities }).assertReady(state); }, onPublish: filenames => announcePublishedFiles(canvas, filenames), acceptMembership: (proposal, position) => acceptMembershipRequest(canvas, proposal, position), validateActor: (actor, xml) => validateCollaborationActor(canvas, actor, xml), onTiming: sample => { try { options.onCollaborationTiming?.(sample); } catch (_) {} if (sample.phase === 'verification-progress') publishPreparationProgress(canvas.shareId, sample); else if (sample.phase === 'read') publishPreparationProgress(canvas.shareId, { message: 'Preparing verified garden…' }); }, replayWorker: options.replayWorker, beforeAccept: proposal => { assertHostedProject(canvas, collaborationStores.get(canvas.shareId)?.peek()); const vault = proposal?.kind === 'exchange-record' && (proposal.exchangeRecord?.type === 'vault' || proposal.exchangeRecord?.type === 'batch' && proposal.exchangeRecord.records?.length && proposal.exchangeRecord.records.every(record => record.type === 'vault')); if (!vault && coordinatorControllers.get(canvas.shareId)?.status().draining) throw Object.assign(new Error('Waiting for the successor to confirm coordinator handoff. Work remains preserved.'), { code: 'COORDINATOR_HANDOFF_PENDING' }); }, inventoryAvailable: () => projectExchangeAvailability(canvas).available, beforeCommit: (actor, targets) => activityService(canvas).snapshot(actor.sessionId).holds.filter(hold => (hold.sessionId !== actor.sessionId || hold.deviceId !== (deviceId || canvas.localDeviceId)) && targets.some(key => key === '*' || hold.key === '*' || key === hold.key)), onVerified: state => { if (syncCapabilities.backup) { if (canvas.backupOnly && state.backupConsents?.some(policy => policy.detached && policy.approval.payload.communityId === canvas.backupEntry?.id)) canvas.backupDeclined = true; const candidates = backupReplicationPeers(canvas, state), previous = backupPeers.get(canvas.shareId); backupPeers.set(canvas.shareId, candidates); if (runtimeReady && canonical(previous || []) !== canonical(candidates)) setImmediate(() => configureCanvas(canvas).catch(error => { statuses.set(canvas.shareId, { state: 'unavailable', reason: error.message }); emit(); })); } if (verifiedPolicies.get(canvas.shareId)?.xml !== state.xml) { const parsed = inspectDiagram(state.xml), pageIds = new Map(parsed.document.pages.map(page => [page.doc, page.container?.getAttribute('id') || ''])); verifiedRosters.set(canvas.shareId, parsed.store); verifiedPolicies.set(canvas.shareId, { xml: state.xml, snapshot: permissionSnapshot(parsed), ranks: new Map(), storedUsers: new Set((parsed.store.users || []).map(user => user.id)), bootstrapKeys: new Set(parsed.cells.filter(cell => cell.node.hasAttribute('trellis_users_json')).map(cell => JSON.stringify([pageIds.get(cell.node.ownerDocument), cell.id]))) }); } }, beforeMaterialize: xml => projectionNaming.reconcile(canvas, xml), prepareXml: async xml => { const parsed = inspectDiagram(xml); await relocateAssets(parsed, canvas.folderPath, canvas.folderPath, options.privatePaths || [profile]); return parsed.document.serialize(); } })); // CHANGE
        return collaborationStores.get(canvas.shareId); // NEW
    } // NEW
    function coordinatorController(canvas) { // NEW
        if (!coordinatorControllers.has(canvas.shareId)) coordinatorControllers.set(canvas.shareId, createCoordinatorController({ canvas, deviceId: deviceId || canvas.localDeviceId, keys, store: collaborationStore(canvas), writeAtomic, writeImmutable, onPublish: filenames => announcePublishedFiles(canvas, filenames), persist, capabilities: syncCapabilities, monotonic: options.monotonic, now, candidatesFor: state => coordinatorCandidates(canvas, state.xml, state.backupConsents || [], state).filter(candidate => !canvas.backupDeclined || candidate.deviceId !== deviceId) })); // CHANGE
        return coordinatorControllers.get(canvas.shareId); // NEW
    } // NEW
    function editingAvailability(canvas) { // NEW
        const coordination = syncCapabilities.handoff || syncCapabilities.takeover ? coordinatorControllers.get(canvas.shareId)?.status() : null; // NEW
        const available = coordination ? coordination.available : canvas.coordinatorDeviceId === (deviceId || canvas.localDeviceId) || syncCapabilities.peerProposals && connectionSnapshot?.connections?.[canvas.coordinatorDeviceId]?.connected === true; // NEW
        const allowed = !!available && !canvas.pending && !canvas.revoked && !canvas.projectFenced && !canvas.projectRetired; // NEW
        return { available: allowed, reason: allowed ? '' : coordination?.reason || (!syncCapabilities.peerProposals && canvas.coordinatorDeviceId !== (deviceId || canvas.localDeviceId) ? 'Peer proposal delivery awaits coordinator qualification.' : 'Waiting for a verified coordinator response.') }; // CHANGE
    } // NEW
    /** The required community coordinator may be the standby replica or the active replacement. */ // CHANGE
    function projectExchangeAvailability(canvas) { // CHANGE
        const state = collaborationStores.get(canvas.shareId)?.peek(); // CHANGE
        const editing = editingAvailability(canvas); // NEW
        const result = exchangeProjectAvailability(canvas, state, memberConnections(), editing.available); // CHANGE
        if (!editing.available && !canvas.paused) { // NEW
            const coordination = coordinatorControllers.get(canvas.shareId)?.status(); // NEW
            return { ...result, reason: coordination?.draining ? 'The successor is confirming the saved project. Submitted work stays tracked during handoff.' : 'Waiting for the active garden coordinator. If it stays offline, an eligible replica can take over after verifying the saved project.' }; // NEW
        } // NEW
        return result; // NEW // CHANGE
    } // CHANGE
    /** Idle source gardens still recheck commitment coverage; no retained history or logged-in person is needed. */ // NEW
    async function refreshInventoryCommitments(canvas, availableDevices) { // NEW
        const store = collaborationStores.get(canvas.shareId); // NEW
        if (!store || canvas.pending || canvas.paused || identitySync?.paused || canvas.coordinatorDeviceId !== deviceId) return ''; // CHANGE
        if (!store.hasInventoryCommitments() && !store.hasExchangeKeys()) return ''; // NEW: ordinary gardens never copy private state or perform key-maintenance reads.
        try { // NEW
            if (availableDevices && (syncCapabilities.handoff || syncCapabilities.takeover)) await coordinatorController(canvas).tick(availableDevices); // NEW
            if (canvas.coordinatorDeviceId !== deviceId) return ''; // CHANGE
            const coordination = coordinatorControllers.get(canvas.shareId)?.status(); // CHANGE
            if (store.hasExchangeKeys() && (editingAvailability(canvas).available || coordination?.draining)) await communities.refreshExchangeKeys({ shareId: canvas.shareId }); // CHANGE: deliver the promoted successor’s wrap before the signed transition fences the epoch.
            if (editingAvailability(canvas).available && store.hasInventoryCommitments()) await store.revalidateInventories(); // CHANGE
            return ''; // NEW
        } catch (error) { try { options.onExchangeDiagnostic?.(error); } catch (_) { /* Diagnostics cannot alter source maintenance. */ } return 'Trade commitments await validation: ' + error.message; } // NEW: unsupported protection data does not stop garden work.
    } // NEW
    // A verified snapshot refreshes membership. Offline members and replicas that cannot
    // serve as coordinator still depend on this computer for sharing.
    function isSingleDeviceProject(canvas, state) {
        return !options.hostedScope && canvas.members.length === 1 && canvas.members[0].deviceId === deviceId &&
            !canvas.departureCommits?.some(commit => !commit.deliveryComplete) &&
            !backupReplicationPeers(canvas, state).some(peer => peer.deviceId !== deviceId);
    }
    async function handoffCoordinators({ signal, deadline = Date.now() + 30000 } = {}) { // NEW
        if (!syncCapabilities.handoff) return { complete: true }; // NEW
        await initialize(); const targets = registry.filter(canvas => !canvas.localRemoved && !canvas.revoked && !canvas.pending && !canvas.projectRetired && canvas.coordinatorDeviceId === deviceId); // NEW
        if (!targets.length) return { complete: true }; // CHANGE: Quit does not wait for unrelated sync polling.
        const cancel = () => { for (const canvas of targets) { coordinatorControllers.get(canvas.shareId)?.cancel(); collaborationStores.get(canvas.shareId)?.cancelVerification(); } }; // NEW
        signal?.addEventListener('abort', cancel, { once: true }); // NEW
        try { // NEW
            if (signal?.aborted) return { complete: false }; // NEW
            const connections = await sampleConnections(true), available = new Set(Object.entries(connections).filter(([, connection]) => connection.connected).map(([id]) => id)); // NEW
            if (signal?.aborted) return { complete: false }; // NEW
            const attempts = await Promise.allSettled(targets.map(canvas => coordinatorController(canvas).requestHandoff(available, undefined, {
                deadline, skipIfLocal: state => isSingleDeviceProject(canvas, state)
            })));
            const projects = attempts.map((attempt, index) => ({ canvas: targets[index], ...(attempt.status === 'fulfilled' ? attempt.value : { complete: false, reason: attempt.reason?.message || 'Could not prepare the successor checkpoint.' }) })); // CHANGE
            const waiting = () => projects.some(project => project.pending && project.canvas.coordinatorDeviceId === deviceId); // CHANGE
            while (waiting() && !signal?.aborted && Date.now() < deadline) { // CHANGE
                await poll(); // CHANGE
                if (!waiting()) break; // CHANGE
                await new Promise(resolve => setTimeout(resolve, 100)); // NEW
            } // NEW
            if (waiting()) cancel(); // CHANGE
            const incomplete = projects.filter(project => !project.complete && project.canvas.coordinatorDeviceId === deviceId).map(({ canvas, reason }) => ({ shareId: canvas.shareId, label: canvas.label, ...(reason ? { reason } : {}) })); // CHANGE
            return incomplete.length ? { complete: false, projects: incomplete } : { complete: true }; // CHANGE
        } finally { signal?.removeEventListener('abort', cancel); } // NEW: completed handoffs do not inherit later quit-controller cancellation.
    } // NEW
    const preparations = new Map(), readiness = new Map(); let preparationGeneration = 0; // CHANGE
    const isProjectReady = shareId => collaborationStores.get(shareId)?.readiness() === 'ready'; // NEW
    /** Verify only the selected project; shared requests retain one serialized reconstruction. */ // NEW
    function prepareCanvas(input, priority = 'user') { // NEW
        const canvas = canvasById(input.shareId); // NEW
        if (canvas.projectRetired || canvas.projectFenced || canvas.localRemoved || canvas.revoked || canvas.pending) return Promise.reject(new Error('This garden is not available to open.')); // NEW
        const store = collaborationStore(canvas); // NEW
        if (priority === 'user') store.prioritizeVerification(); // NEW
        if (preparations.has(canvas.shareId)) return observePreparation(preparations.get(canvas.shareId), input); // CHANGE
        readiness.set(canvas.shareId, { state: 'checking' }); emit(); // NEW
        const generation = preparationGeneration; // CHANGE
        const task = store.refresh({ priority }).then(() => { // CHANGE: verified content reaches its serialized local projection before opening.
            if (generation !== preparationGeneration || canvas.projectRetired || canvas.projectFenced || canvas.localRemoved || canvas.revoked) throw Object.assign(new Error('Garden verification was canceled.'), { code: 'ABORT_ERR' }); // CHANGE
            readiness.set(canvas.shareId, { state: 'ready' }); emit(); return { ok: true, path: canvas.diagramPath }; // NEW
        }, error => { if (generation === preparationGeneration) { readiness.set(canvas.shareId, { state: 'failed', reason: error.message }); emit(); } throw error; }).finally(() => { if (preparations.get(canvas.shareId) === task) preparations.delete(canvas.shareId); }); // CHANGE
        task.openObservers = new Set(); preparations.set(canvas.shareId, task); return observePreparation(task, input); // CHANGE
    } // NEW
    /** Progress observers attach to shared work without owning or canceling that work. */ // NEW
    function publishPreparationProgress(shareId, progress) { // NEW
        const task = preparations.get(shareId); if (!task) return; task.openProgress = progress; // NEW
        for (const observer of [...task.openObservers]) if (task.openObservers.has(observer)) { try { observer(progress); } catch (_) {} } // CHANGE: an observer attached during delivery receives the latest sample exactly once.
    } // NEW
    function observePreparation(task, input) { // NEW
        if (!input.onProgress || input.signal?.aborted) return task; // NEW
        const observer = input.onProgress, detach = () => task.openObservers.delete(observer); task.openObservers.add(observer); // NEW
        input.signal?.addEventListener('abort', detach, { once: true }); // NEW
        if (task.openProgress) { try { observer(task.openProgress); } catch (_) {} } // NEW
        return task.finally(() => { detach(); input.signal?.removeEventListener('abort', detach); }); // NEW
    } // NEW
    /** A signed unchanged head can remain unopened; this probe never authorizes a content edit. */ // NEW
    async function needsVerification(canvas) { // NEW
        if (isProjectReady(canvas.shareId) || syncCapabilities.peerProposals || syncCapabilities.handoff || syncCapabilities.takeover) return true; // CHANGE: advertised peer streams may advance while the accepted content head is unchanged. // NEW
        const filename = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + canvas.protocolVersion, 'heads', ...(canvas.coordinatorEpoch ? [safeId(canvas.coordinatorEpoch)] : []), safeId(canvas.coordinatorDeviceId) + '.json'); // CHANGE
        const incoming = await readJson(filename), value = incoming?.payload; // NEW
        if (!verifyRecord(incoming, canvas.coordinatorPublicKey) || value.shareId !== canvas.shareId || value.diagramId !== canvas.diagramId || value.schema !== canvas.protocolVersion || value.deviceId !== canvas.coordinatorDeviceId || value.epoch !== (canvas.coordinatorEpoch || 'initial-' + safeId(canvas.coordinatorDeviceId)) || !Number.isSafeInteger(value.sequence) || value.sequence < 0 || !/^[a-f0-9]{64}$/.test(value.hash) || !Number.isSafeInteger(value.checkpointSequence) || value.checkpointSequence < 0 || value.checkpointSequence > value.sequence || value.sequence - value.checkpointSequence > 30 || !/^[a-f0-9]{64}$/.test(value.checkpointId)) throw new Error('Invalid current-state head.'); // CHANGE
        const position = await readJson(path.join(profile, 'accepted-positions', canvas.shareId, safeId(deviceId || canvas.localDeviceId) + '.json')).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        const saved = position?.payload; // NEW
        if (!position) return true; // NEW
        if (!verifyRecord(position, keys.publicKey) || saved.schema !== canvas.protocolVersion || saved.deviceId !== (deviceId || canvas.localDeviceId) || saved.kind !== 'verified-position' || saved.shareId !== canvas.shareId || saved.diagramId !== canvas.diagramId || !Number.isSafeInteger(saved.sequence) || saved.sequence < 0 || !/^[a-f0-9]{64}$/.test(saved.hash)) throw new Error('Invalid private accepted position.'); // CHANGE
        if (value.epoch !== saved.epoch || value.sequence < saved.sequence || value.sequence === saved.sequence && value.hash !== saved.hash) throw new Error('Coordinator head regressed or diverged from the private accepted position.'); // NEW
        return value.sequence !== saved.sequence; // NEW
    } // NEW
    function cancelVerification() { for (const coordinator of coordinatorControllers.values()) coordinator.cancel(); preparationGeneration++; for (const store of collaborationStores.values()) store.cancelVerification(); preparations.clear(); readiness.clear(); } // CHANGE
    function activityService(canvas) { // NEW
        if (!activityServices.has(canvas.shareId)) activityServices.set(canvas.shareId, createActivityService({ canvas, deviceId: deviceId || canvas.localDeviceId, keys, writeAtomic, now, monotonic: options.monotonic, sessionFor: (callerId, userId) => collaborationStore(canvas).sessionFor(callerId, userId), canClaim: (userId, key) => canClaimCurrentActivity(verifiedPolicies.get(canvas.shareId), userId, key, now()), authorize: userId => { const roster = verifiedRosters.get(canvas.shareId); return roster ? roster.users?.some(user => user.id === userId && !user.disabled) || roster.invites?.some(invite => invite.pendingUserId === userId && invite.status === 'pending' && invite.expiresAt > now()) : canvas.members.some(member => member.userId === userId); }, onChange: () => events.emit('activity', { shareId: canvas.shareId }) })); // NEW
        return activityServices.get(canvas.shareId); // NEW
    } // NEW
    async function activityAction(callerId, input) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas); // NEW
        if (input.expectedUserId && input.expectedUserId !== session.userId) throw new Error('The activity author changed before publication.'); // NEW
        if (input.kind !== 'snapshot' && (canvas.revoked || canvas.pending || canvas.projectRetired || canvas.projectFenced)) throw new Error('This project is not available for activity updates.'); // CHANGE: current loss confirmation remains readable after access changes.
        return activityService(canvas).action(callerId, session.userId, input); // NEW
    } // NEW
    function activityForCaller(callerId) { // NEW
        const session = sessions.get(callerId), canvas = registry.find(canvas => session && canvas.diagramId === session.diagramId && samePath(canvas.diagramPath, session.diagramPath)); // NEW
        if (!canvas || canvas.revoked || canvas.pending || canvas.projectRetired || !activityServices.has(canvas.shareId)) return null; // NEW
        return { shareId: canvas.shareId, diagramId: canvas.diagramId, diagramPath: canvas.diagramPath, collaboration: activityService(canvas).snapshot(collaborationStore(canvas).sessionFor(callerId, session.userId), session.userId) }; // CHANGE
    } // NEW
    /** Managed owner data is selected by the authenticated project context, never by a supplied owner identity. */ // CHANGE
    async function workspaceAction(callerId, input, assertSession = () => {}) { // CHANGE
        await initialize(); const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas), store = collaborationStore(canvas); // CHANGE
        assertSession(); if (!input.command) { // CHANGE
            if (runtimeReady && !stopped && !stopping && !identitySync?.paused && !canvas.paused && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced) await communities.publishExchangeEndpoint({ shareId: canvas.shareId }); // CHANGE: publish the approved device's bounded delivery hint even before its first owner command.
            return store.workspaceRead(callerId, session.userId, assertSession, input.farmSettings === true); // CHANGE
        } // CHANGE
        if (!runtimeReady || stopped || stopping || identitySync?.paused || canvas.paused || canvas.localRemoved || canvas.revoked || canvas.projectRetired || canvas.projectFenced || !editingAvailability(canvas).available) throw Object.assign(new Error('The owner workspace is pending a verified coordinator connection. Your draft is preserved.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
        await communities.publishExchangeEndpoint({ shareId: canvas.shareId }); // CHANGE
        const recipients = await communities.submissionRecipients({ shareId: canvas.shareId }); // CHANGE
        if ((await authorizeAcceptedCanvas(callerId, canvas)).userId !== session.userId) throw new Error('The owner identity changed. Reopen the workspace.'); // CHANGE
        let submission; // CHANGE
        if (input.seedRequest) { // CHANGE
            const approval = input.command.inventory, intent = await communities.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: approval.actorIdentityId, agreementId: approval.agreementId, operation: structuredClone(input.seedRequest) }); // CHANGE
            submission = { agreementId: approval.agreementId, garden: approval.garden, intentHash: digest(canonical(intent)), envelope: await communities.seal({ intent }, recipients, 'exchange-submission-' + canvas.shareId) }; // CHANGE
        } // CHANGE
        const result = await store.workspaceCommand(callerId, session.userId, { command: input.command, baseRevision: input.baseRevision, submission }, input.operationId, recipients, assertSession); // CHANGE
        if (submission) exchange.processIntake(); // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Internal inventory facade: the authenticated context supplies the author, never command payload fields. */ // NEW
    async function inventoryAction(callerId, input) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas); // NEW
        if (input.lookup) return collaborationStore(canvas).inventoryOutcome(input.lookup); // CHANGE: exact source lookup is authenticated read-only recovery, independent of mutation readiness.
        if (!runtimeReady || stopped || identitySync?.paused || canvas.paused || canvas.localRemoved || canvas.revoked || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('Connect the garden before using Exchange.'), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
        const availability = editingAvailability(canvas); // NEW
        if (!availability.available) throw Object.assign(new Error(availability.reason), { code: 'EXCHANGE_OFFLINE' }); // CHANGE: require the existing verified coordinator health, not a stale network hint.
        return collaborationStore(canvas).inventoryCommand(callerId, session.userId, input.command, input.operationId); // NEW
    } // NEW
    /** A current representative reads only their accepted technical routes; private scope still requires a fresh originating-policy read. */ // NEW
    async function exchangeRoutes(callerId, input, assertSession = () => {}) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas); assertSession(); // NEW
        const sharingPaused = () => !!(identitySync?.paused || canvas.paused); // CHANGE: trusted native state distinguishes deliberate exclusion from a failed connection.
        const available = () => { // CHANGE
            assertSession(); // CHANGE
            const cachedActivity = input.activityOnly === true && sharingPaused(); // CHANGE: only internal Activity discovery can inspect accepted routes while paused.
            if (stopped || stopping || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced || authorizeCanvas(callerId, canvas).userId !== session.userId || !cachedActivity && (!runtimeReady || sharingPaused() || !editingAvailability(canvas).available)) throw Object.assign(new Error('Connect the authorized source garden before opening private agreements.'), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
        }; // CHANGE
        available(); const snapshot = await collaborationStore(canvas).snapshot(), parsed = inspectDiagram(snapshot.xml), user = parsed.store.users?.find(user => user.id === session.userId && user.portableIdentityId && !user.disabled), garden = input.garden; // NEW
        if (!user || garden?.diagramId !== canvas.diagramId || !hasCanvasAccess(parsed, user.id) || !canvas.members.some(member => member.deviceId === deviceId && member.userId === user.id && member.publicKey === keys.publicKey) || !permissions.authorize(permissionSnapshot(parsed), user.id, 'manage_seed_exchange', canonical([garden.pageId || '', garden.gardenId]), now()).allowed) throw new Error('Current seed-trading authority on an approved device is required.'); // NEW
        const records = snapshot.exchangeRecords || {}, heads = input.agreementId ? [records[exchangeRegistrationId(input.agreementId)]].filter(Boolean) : Object.values(records); // CHANGE: exact private operations address one accepted registration.
        const routes = heads.filter(head => head.type === 'channel' && (!input.agreementId || head.route?.agreementId === input.agreementId)).map(head => head.route).filter(route => route?.localGardens.some(local => canonical([local.diagramId, local.pageId || '', local.gardenId]) === canonical([garden.diagramId, garden.pageId || '', garden.gardenId]))); // CHANGE
        for (const route of routes) validateExchangeRoute(route); available(); // NEW
        return { routes: structuredClone(routes), sourceAnchor: { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }, ...(input.activityOnly === true && sharingPaused() ? { availabilityReason: 'sharing-paused' } : {}) }; // CHANGE: this reason never grants a live-operation bypass.
    } // NEW
    /** Only a current local garden route may consume the private Activity snapshot. */ // NEW
    async function exchangeActivity(input, assertSession = () => {}) { // NEW
        const { route, identityId, previous } = input, canvas = canvasById(input.shareId); // CHANGE
        const isPaused = () => !!(identitySync?.paused || canvas.paused); // CHANGE
        const authorized = () => { // NEW
            assertSession(); const policy = verifiedPolicies.get(canvas.shareId), user = verifiedRosters.get(canvas.shareId)?.users?.find(user => user.id === input.userId && user.portableIdentityId === identityId && !user.disabled); // NEW
            return !stopped && !stopping && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced && !!user && !!policy && canvas.members.some(member => member.deviceId === deviceId && member.userId === user.id && member.publicKey === keys.publicKey) && permissions.authorize(policy.snapshot, user.id, 'manage_seed_exchange', canonical([input.garden.pageId || '', input.garden.gardenId]), now()).allowed && (isPaused() || runtimeReady && editingAvailability(canvas).available); // CHANGE: pause alone leaves an already verified cached read eligible.
        }; // NEW
        if (!authorized() || isPaused()) return null; // CHANGE: paused sources retain cache but do not perform fresh intake or announce endpoints.
        const directory = path.join(profile, 'exchange-channels', safeId(route.agreementId)), folderId = 'trellis-exchange-' + route.agreementId; // NEW
        const registered = (await metadataChannels.load()).find(channel => channel.folderId === folderId), origin = route.coordinatorEndpoint.payload.deviceId; // NEW
        if (!registered?.devices?.includes(origin)) await metadataChannels.configure({ kind: 'exchange', id: route.agreementId, directory, devices: [...new Set([...(registered?.devices || []), deviceId, origin])] }); // NEW
        await announceActivityEndpoint(directory, communities, writeAtomic, filenames => Promise.allSettled(filenames.map(filename => api('db/scan?folder=' + encodeURIComponent(folderId) + '&sub=' + encodeURIComponent(path.relative(directory, filename).replaceAll('\\', '/')), 'POST')))); // NEW
        const result = await readActivityView({ directory, route, identityId, deviceId, transport: communities, previous, now, proofVerification: collaborationStore(canvas).proofRepository.verification }); // CHANGE
        return result && authorized() ? { ...result, authorized, isPaused } : null; // CHANGE
    } // NEW
    /** Main-only member delivery uses a current authenticated garden route and the existing durable private peer stream. */ // NEW
    async function exchangeRequest(callerId, input, assertSession = () => {}) { // NEW
        const routing = await exchangeRoutes(callerId, input, assertSession), route = routing.routes.find(route => route.agreementId === input.agreementId); // NEW
        if (!route) throw new Error('This garden has no authorized route to the private agreement.'); // NEW
        const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas), policyKey = canonical([input.garden.pageId || '', input.garden.gardenId]); // NEW
        const available = () => { // NEW
            assertSession(); const current = authorizeCanvas(callerId, canvas), roster = verifiedRosters.get(canvas.shareId), policy = verifiedPolicies.get(canvas.shareId), user = roster?.users?.find(user => user.id === session.userId && user.portableIdentityId === input.identityId && !user.disabled); // NEW
            return runtimeReady && !stopped && !stopping && !identitySync?.paused && !canvas.paused && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced && current.userId === session.userId && !!user && !!policy && canvas.members.some(member => member.deviceId === deviceId && member.userId === user.id && member.publicKey === keys.publicKey) && permissions.authorize(policy.snapshot, user.id, 'manage_seed_exchange', policyKey, now()).allowed && editingAvailability(canvas).available; // NEW
        }; // NEW
        if (!available()) throw Object.assign(new Error('Current online garden and seed-trading authority are required.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
        const key = canonical([deviceId, input.agreementId]), previous = exchangeRequestQueues.get(key) || Promise.resolve(); // NEW
        const operation = previous.then(async () => { // NEW
            if (!available()) throw Object.assign(new Error('The private request is no longer authorized or connected.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
            const directory = path.join(profile, 'exchange-channels', safeId(input.agreementId)), registered = (await metadataChannels.load()).find(channel => channel.folderId === 'trellis-exchange-' + input.agreementId); // NEW
            await metadataChannels.configure({ kind: 'exchange', id: input.agreementId, directory, devices: [...new Set([...(registered?.devices || []), deviceId, route.coordinatorEndpoint.payload.deviceId])] }); // NEW
            const client = createExchangeChannelClient({ route, sourceAnchor: routing.sourceAnchor,
                retainProof: (ref, source, origins, budget) => collaborationStore(canvas).retainProof(ref, source, origins, budget),
                directory, profile, deviceId, keys, session: { identityId: input.identityId }, assertSession, transport: communities, isOnline: available, writeAtomic, writeImmutable, onPublish: async filenames => { // NEW
                const paths = filenames.map(filename => path.relative(directory, filename).replaceAll('\\', '/')).filter(relative => relative.startsWith('.trellis/collaboration-v6/submissions/') && !relative.split('/').includes('..')); // NEW
                await Promise.allSettled(paths.map(relative => api('db/scan?folder=' + encodeURIComponent('trellis-exchange-' + input.agreementId) + '&sub=' + encodeURIComponent(relative), 'POST'))); // NEW
            } }); exchangeClients.add(client); // NEW
            let submitted = false; // NEW
            try { // NEW
                await client.beginMember(input.operation, input.deliveryId); submitted = true; const deadline = performance.now() + PRIVATE_DELIVERY_TIMEOUT_MS; // CHANGE
                while (performance.now() < deadline) { const result = await client.memberResult(input.deliveryId); if (result.state !== 'pending') return { ...result, deliveryId: input.deliveryId }; await sleep(50); } // NEW
                return { state: 'awaiting-validation', operationId: input.operation.id, deliveryId: input.deliveryId }; // NEW: a lost reply retains the original ID and never reports acceptance from publication alone.
            } catch (error) { if (!submitted) throw error; throw Object.assign(new Error('The submitted private operation is unresolved. Check its exact outcome after reconnecting.', { cause: error }), { code: 'EXCHANGE_UNCERTAIN' }); } // NEW
            finally { client.cancel(); await client.drain(); exchangeClients.delete(client); } // CHANGE
        }); // NEW
        const tail = operation.catch(() => {}); exchangeRequestQueues.set(key, tail); operation.finally(() => { if (exchangeRequestQueues.get(key) === tail) exchangeRequestQueues.delete(key); }).catch(() => {}); return operation; // NEW
    } // NEW
    /** Main-only encrypted intake. Author, signing keys and recipients come from the authenticated accepted garden. */ // NEW
    async function exchangeSubmit(callerId, input, assertSession = () => {}) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas), generation = lifecycleGeneration; // NEW
        const available = () => { // NEW
            assertSession(); const current = authorizeCanvas(callerId, canvas), availability = editingAvailability(canvas); // NEW
            if (current.userId !== session.userId || generation !== lifecycleGeneration || !runtimeReady || stopped || stopping || identitySync?.paused || canvas.paused || canvas.localRemoved || canvas.revoked || canvas.projectRetired || canvas.projectFenced || !availability.available) throw Object.assign(new Error(availability.reason || 'Connect the proposing garden before using Exchange.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
        }; // NEW
        available(); safeId(input.operationId); safeId(input.agreementId); // NEW
        const store = collaborationStore(canvas), snapshot = await store.snapshot(), parsed = inspectDiagram(snapshot.xml), user = parsed.store.users?.find(user => user.id === session.userId && user.portableIdentityId && !user.disabled); // NEW
        if (!user || input.garden?.diagramId !== canvas.diagramId) throw new Error('Choose an authorized proposing garden.'); // NEW
        const intent = await communities.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: user.portableIdentityId, agreementId: input.agreementId, operation: structuredClone(input.operation) }); // NEW
        const recipients = await communities.submissionRecipients({ shareId: canvas.shareId }), envelope = await communities.seal({ intent, ...(input.communityProof ? { communityProof: input.communityProof } : {}) }, recipients, 'exchange-submission-' + canvas.shareId); // CHANGE: preserve the directory revision that supplied the reviewed terms.
        available(); const result = await store.exchangeSubmission(callerId, session.userId, { agreementId: input.agreementId, garden: input.garden, intentHash: digest(canonical(intent)), envelope }, input.operationId, available); // CHANGE
        exchange.processIntake(); // CHANGE
        return { accepted: !!result.receipt, delivered: !!result.state.exchangeRecords?.['channel-' + digest(input.agreementId)] }; // CHANGE
    } // NEW
    async function exchangeSubmissionStatus(callerId, input, assertSession = () => {}) { // CHANGE
        await initialize(); assertSession(); // CHANGE
        const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas), store = collaborationStore(canvas); // CHANGE
        const state = await store.snapshot(), parsed = inspectDiagram(state.xml); // CHANGE
        const user = parsed.store.users?.find(row => row.id === session.userId && row.portableIdentityId && !row.disabled); // CHANGE
        const approvalId = seedRequestApprovalId(input.agreementId), receipt = await store.acceptedReceipt(approvalId) || await store.acceptedReceipt(safeId(input.deliveryId)); // CHANGE
        const rejected = !receipt ? await store.rejectedSeedRequest(approvalId) : null; // CHANGE
        const prepared = receipt?.payload.proposal || rejected?.proposal || await store.pendingOwnerProposal(approvalId); // CHANGE
        const proposal = prepared?.payload, submission = proposal?.submission; // CHANGE
        if (!user || !canvas.members.some(member => member.deviceId === deviceId && member.userId === user.id) || !hasCanvasAccess(parsed, user.id)) throw new Error('Current project access is required.'); // CHANGE
        if (!prepared?.payload?.submission) return { state: 'unknown' }; // CHANGE
        if (!['workspace-command', 'exchange-submission'].includes(proposal.kind) || !submission || input.deliveryId !== seedRequestDeliveryId(input.agreementId) || proposal.userId !== user.id || (!receipt && proposal.deviceId !== deviceId) || submission.agreementId !== input.agreementId || canonical(submission.garden) !== canonical({ ...input.garden, pageId: input.garden.pageId || '' })) throw new Error('The request identity belongs to a different author or garden.'); // CHANGE
        if (input.operation) { // CHANGE
            const archived = receipt && proposal.kind === 'workspace-command' && canvas.coordinatorDeviceId === deviceId ? await store.workspaceOutcome(proposal.workspace.scope, approvalId) : null; // CHANGE
            const opened = archived?.signedSeedRequest ? null : await communities.open(submission.envelope, 'exchange-submission-' + canvas.shareId).catch(error => { if (error.name === 'OperationError') return null; throw error; }); // CHANGE
            const signed = opened?.intent || archived?.signedSeedRequest || (proposal.deviceId === deviceId ? await communities.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: user.portableIdentityId, agreementId: input.agreementId, operation: input.operation }) : null); // CHANGE: the submitting device can prove the original digest without reading a coordinator-only envelope.
            if (!signed) throw Object.assign(new Error('The original accepted private request is unavailable on this device.'), { code: 'EXCHANGE_UNCERTAIN' }); // CHANGE
            const matches = digest(canonical(signed)) === submission.intentHash && signed.payload.actorIdentityId === user.portableIdentityId && signed.payload.agreementId === input.agreementId && canonical(signed.payload.operation) === canonical(input.operation); // CHANGE
            if (!matches) throw Object.assign(new Error('Private request ID was reused with different contents.'), { code: 'EXCHANGE_OPERATION_COLLISION' }); // CHANGE
        } // CHANGE
        assertSession(); // CHANGE
        if (rejected) return { state: 'rejected', code: rejected.code, reason: rejected.reason }; // CHANGE
        if (!receipt) return { state: 'pending' }; // CHANGE
        const withdrawal = await store.acceptedReceipt(seedRequestWithdrawalId(input.agreementId)); // CHANGE
        assertSession(); // CHANGE
        if (withdrawal) return { state: 'rejected', code: 'EXCHANGE_REQUEST_WITHDRAWN', reason: 'You withdrew this request. Its local reservations and wanted capacity were released.' }; // CHANGE
        return { state: 'accepted', delivered: !!state.exchangeRecords?.['channel-' + digest(input.agreementId)], withdrawable: !!state.exchangeSubmissions?.[input.deliveryId] && !state.exchangeRecords?.[input.agreementId] }; // CHANGE
    } // CHANGE
    /** Current signed state supplies labels and rank; transient transport observations supply connection only. */ // NEW
    async function coordinationStatus(canvas, session) { // NEW
        const store = collaborationStore(canvas), state = await store.snapshot(), candidates = coordinatorCandidates(canvas, state.xml, state.backupConsents || [], state); // NEW
        const roster = inspectDiagram(state.xml).store.users || [], actor = roster.find(item => item.id === session.userId && !item.disabled); // NEW
        const connections = connectionSnapshot?.generation === lifecycleGeneration && now() - connectionSnapshot.at <= 10000 ? connectionSnapshot.connections : null; // NEW
        const controller = coordinatorController(canvas);
        let ready = controller.readyDevices(state.ownerWorkspaceProtocol === 3 ?
            { epoch: state.epoch, sequence: state.sequence, hash: state.headHash } : undefined); // NEW
        if (canvas.coordinatorDeviceId !== deviceId && !ready.length) { // NEW
            const report = await readJson(path.join(canvas.folderPath, '.trellis', 'collaboration-v' + canvas.protocolVersion, 'coordination', 'availability.json'), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            const p = report?.payload; ready = p?.kind === 'coordination-availability' && p.deviceId === canvas.coordinatorDeviceId && p.epoch === state.epoch && Math.abs(now() - p.at) <= 10000 && Array.isArray(p.readyDevices) && verifyRecord(report, canvas.coordinatorPublicKey) ? p.readyDevices : []; // NEW
        } // NEW
        const describe = (candidate, index) => { // NEW
            const person = roster.find(item => item.id === candidate.userId), consent = state.backupConsents?.find(item => item.role?.deviceId === candidate.deviceId); // NEW
            const connected = candidate.deviceId === deviceId ? runtimeReady : connections ? connections[candidate.deviceId]?.connected === true : null; // NEW
            const source = candidate.source || (candidate.rank === 1 ? 'community' : 'project'); // NEW
            const stats = candidate.uptime || uptimeSummary(state.coordination?.reports?.[candidate.deviceId], state.coordination?.at || now()); // NEW
            return { deviceId: candidate.deviceId, source, name: source === 'hosted' ? 'Trellis hosted service' : source === 'community' ? consent?.entry?.name || 'Community backup' : person?.name || 'Unknown user', computer: candidate.deviceId === deviceId ? 'This computer' : 'Computer ' + candidate.deviceId.slice(0, 8), rank: index + 1, roles: candidate.roles || [], connected, ready: connected === true && ready.includes(candidate.deviceId), ...stats }; // NEW
        }; // NEW
        const backups = candidates.filter(item => item.deviceId !== canvas.coordinatorDeviceId).map(describe); // NEW
        const incumbent = candidates.find(item => item.deviceId === canvas.coordinatorDeviceId) || (state.coordination?.hosting?.offer.payload.deviceId === canvas.coordinatorDeviceId ? { deviceId: canvas.coordinatorDeviceId, source: 'hosted', rank: 1 } : null) || canvas.members.find(item => item.deviceId === canvas.coordinatorDeviceId) || { deviceId: canvas.coordinatorDeviceId, rank: 1 }; // NEW
        const current = describe(incumbent, -1), localMember = canvas.members.find(item => item.deviceId === deviceId), canAct = localMember?.userId === session.userId; // NEW
        const eligible = candidates.some(item => item.deviceId === deviceId), withdrawn = state.coordination?.withdrawn?.[deviceId] === true; // NEW
        const canStepDown = canAct && canvas.coordinatorDeviceId === deviceId && backups.some(item => item.ready) && !controller.status().draining; // NEW
        const requests = Object.values(state.coordination?.requests || {}).filter(item => item.status === 'pending' && canvas.members.some(member => member.deviceId === item.deviceId && member.userId === item.userId) && roster.some(user => user.id === item.userId && !user.disabled)); // NEW
        return { hosting: await hostedCopyStatus(canvas, state), revision: state.coordination?.policyRevision || 0, policy: coordinationPolicy(state), current, backups, canManage: !!actor?.admin, canAct, canStepDown, draining: !!controller.status().draining, stepDownReason: controller.status().draining ? 'Transferring coordination; waiting for the successor to confirm.' : 'No backup is ready. Connect an eligible backup before stepping down.', self: { eligible, withdrawn, current: canvas.coordinatorDeviceId === deviceId, request: state.coordination?.requests?.[deviceId] || null }, requests: actor?.admin ? requests.map(item => ({ ...item, name: roster.find(user => user.id === item.userId)?.name || 'Unknown user' })) : [] }; // NEW
    } // NEW
    /** Publish exact known telemetry slots; accepting them uses the ordinary signed current-state owner. */ // NEW
    async function maintainCoordination(canvas) { // NEW
        const store = collaborationStores.get(canvas.shareId); if (!store?.peek() || canvas.pending || canvas.paused || canvas.revoked || !runtimeReady) return; // NEW
        uptimeJournal ||= createCoordinationUptime({ profile, deviceId, keys, writeAtomic, now, monotonic: options.monotonic }); // NEW
        await uptimeJournal.tick(true); // NEW
        const folder = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + canvas.protocolVersion, 'coordination', 'uptime'); // NEW
        if (!uptimePublished.has(canvas.shareId) || now() - uptimePublished.get(canvas.shareId) >= 300000) { // NEW
            const report = await uptimeJournal.report(canvas), filename = path.join(folder, safeId(deviceId) + '.json'); // NEW
            await writeAtomic(filename, JSON.stringify(report)); await announcePublishedFiles(canvas, [filename]); uptimePublished.set(canvas.shareId, now()); // NEW
        } // NEW
        if (canvas.hostedOnly && now() - (hostedAcknowledgedAt.get(canvas.shareId) || 0) >= 5000) { // NEW
            const accepted = store.peek(); assertHostedProject(canvas, accepted); const database = await api('db/status?folder=' + encodeURIComponent(canvas.folderId)); // NEW
            if (!database.needTotalItems) { await store.coordinatorReadiness(); const filename = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + canvas.protocolVersion, 'coordination', 'hosted-status', safeId(deviceId) + '.json'); await writeAtomic(filename, JSON.stringify(signRecord({ kind: 'hosted-position', shareId: canvas.shareId, deviceId, epoch: accepted.epoch, sequence: accepted.sequence, hash: accepted.headHash, at: now() }, keys.privateKey))); await announcePublishedFiles(canvas, [filename]); hostedAcknowledgedAt.set(canvas.shareId, now()); } // NEW
        } // NEW
        if (canvas.coordinatorDeviceId !== deviceId || coordinatorControllers.get(canvas.shareId)?.status().draining) return; // NEW
        const state = store.peek(), roster = inspectDiagram(state.xml).store.users || []; // NEW
        const sources = new Map(canvas.members.filter(item => roster.some(user => user.id === item.userId && !user.disabled)).map(item => [item.deviceId, item])); // NEW
        for (const item of coordinatorCandidates(canvas, state.xml, state.backupConsents || [], state)) sources.set(item.deviceId, item); // NEW
        let accepted = 0; // NEW
        for (const item of sources.values()) { // NEW
            if (accepted >= 10) break; // NEW: bound background metadata acceptance per existing poll.
            const report = await readJson(path.join(folder, safeId(item.deviceId) + '.json'), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            if (!report || report.payload?.sequence <= state.coordination?.reports?.[item.deviceId]?.payload?.sequence) continue; // NEW
            try { validateUptimeReport(report, canvas, item.publicKey, now()); validateUptimeProgress(store.peek()?.coordination?.reports?.[item.deviceId], report); } catch (error) { options.onCoordinationDiagnostic?.({ shareId: canvas.shareId, reason: error.message }); continue; } // NEW
            await store.acceptUptimeReport(report); accepted++; // NEW
        } // NEW
    } // NEW
    /** Commands cross the existing authenticated collaboration IPC boundary. */ // NEW
    async function coordinationAction(callerId, canvas, session, input) { // NEW
        const operation = input.operation || 'status'; // NEW
        if (operation === 'status') return { ok: true, coordination: await coordinationStatus(canvas, session) }; // NEW
        const status = await coordinationStatus(canvas, session); // NEW
        if (operation === 'hosting-request' || operation === 'hosting-enrollment') { // NEW
            if (!status.canManage) throw new Error('Only project administrators may enroll hosting.'); // NEW
            const descriptor = await libraryDescriptor(canvas.shareId); // NEW
            return { ok: true, enrollment: { version: 1, scope: hostingScope(canvas), descriptor, ...(operation === 'hosting-enrollment' ? { hosting: collaborationStore(canvas).peek()?.coordination?.hosting } : {}) } }; // NEW
        } // NEW
        if (operation === 'step-down') { // NEW
            if (status.canAct && status.self.withdrawn && !status.self.current) return { ok: true, complete: true, coordination: status }; // NEW: a confirmed withdrawal is an idempotent terminal outcome.
            if (status.canAct && status.self.current && status.draining) return { ok: true, pending: true, coordination: status }; // NEW: retry never allocates a competing offer.
            if (!status.canStepDown) throw new Error(status.stepDownReason); // NEW
            if (!collaborationStore(canvas).peek()?.coordination) await collaborationStore(canvas).action(callerId, session.userId, { kind: 'coordination-command', operationId: 'coordination-init-' + makeId(), command: { operation: 'volunteer' } }); // NEW: voluntary transitions always attest the policy-aware extension, even if telemetry is unavailable.
            const result = await coordinatorController(canvas).requestHandoff(new Set(status.backups.filter(item => item.ready).map(item => item.deviceId)), undefined, { withdraw: true }); // NEW
            if (!result.pending && !result.complete) throw new Error(result.reason); // NEW
            return { ok: true, ...result, coordination: await coordinationStatus(canvas, session) }; // NEW
        } // NEW
        if (!['policy', 'request', 'approve', 'deny', 'withdraw', 'volunteer', 'hosting'].includes(operation)) throw new Error('Unsupported coordination action.'); // CHANGE
        if (operation === 'policy' && status.current.source === 'community' && !input.policy?.community) throw new Error('Hand off to a project computer before disabling the active community layer.'); // NEW
        if ((operation === 'hosting' && !input.hosting?.enabled || operation === 'policy' && !input.policy?.hosted) && status.current.source === 'hosted') throw new Error('Hand off to a ready member computer before disabling the active hosted layer.'); // NEW
        const command = { operation, ...(operation === 'hosting' ? { hosting: input.hosting, revision: input.revision } : {}), ...(operation === 'policy' ? { policy: input.policy, revision: input.revision } : {}), ...(['approve', 'deny'].includes(operation) ? { deviceId: input.deviceId, requestId: input.requestId } : {}) }; // CHANGE
        const result = await collaborationStore(canvas).action(callerId, session.userId, { kind: 'coordination-command', operationId: input.operationId || makeId(), command }); // NEW
        emit(); return { ...result, coordination: await coordinationStatus(canvas, session) }; // NEW
    } // NEW
    async function collaborationAction(callerId, input) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), session = await authorizeAcceptedCanvas(callerId, canvas); // NEW
        if (input.expectedUserId && input.expectedUserId !== session.userId) throw new Error('The project author changed before submission.'); // NEW
        if (input.kind === 'coordination') return coordinationAction(callerId, canvas, session, input); // NEW
        const accountClaim = input.kind === 'claim' && input.usersPolicyAction === true && typeof input.baseXml === 'string' && typeof input.xml === 'string'; // NEW
        if (['view', 'claim', 'request', 'release'].includes(input.kind) && !accountClaim) { // CHANGE: the content validator must verify invitation role creation and identity linkage against its signed base.
            if (input.references) await collaborationStore(canvas).stageReferences(input.references); // CHANGE: private recovery can resolve definitions before the twenty-second save pause ends.
            const targets = input.targets || (input.xml ? diffObjects(input.baseXml, input.xml).targets : []); // NEW
            return activityAction(callerId, { ...input, targets }); // NEW
        } // NEW
        const actorSession = collaborationStore(canvas).sessionFor(callerId, session.userId); // NEW
        const { claimIds, ...contentInput } = input; // CHANGE: activity claim generations are handled by the activity service.
        const result = await collaborationStore(canvas).action(callerId, session.userId, contentInput); // CHANGE
        if (result.collaboration) result.collaboration = { ...result.collaboration, ...activityService(canvas).snapshot(actorSession, session.userId) }; // CHANGE
        if (result.collaboration) statuses.set(canvas.shareId, { ...(statuses.get(canvas.shareId) || {}), collaboration: result.collaboration }); // NEW
        emit(); return result; // NEW
    } // NEW
    function emit() { events.emit('status', listStatus()); }
    function listStatus(callerId) {
        return registry.map(canvas => {
            const status = statuses.get(canvas.shareId) || {}; // CHANGE
            const session = sessions.get(callerId);
            const localUserId = session && samePath(session.diagramPath, canvas.diagramPath) ? session.userId : canvas.members.find(member => member.deviceId === deviceId)?.userId;
            const collaboration = activityServices.has(canvas.shareId) ? { ...status.collaboration, ...activityService(canvas).snapshot(session ? collaborationStore(canvas).sessionFor(callerId, session.userId) : undefined, session?.userId) } : status.collaboration; // CHANGE: never emit an old ownership projection from cached transport status.
            const collaborators = (status.collaborators || []).filter(user => user.id !== localUserId);
            const observedConnections = runtimeReady && connectionSnapshot?.generation === lifecycleGeneration && now() - connectionSnapshot.at <= 10000 ? connectionSnapshot.connections : null; // NEW: two missed five-second observations mean unknown, never zero or stale connectivity.
            const connectedPeers = observedConnections ? canvas.members.filter(member => member.deviceId !== deviceId && observedConnections[member.deviceId]?.connected).length : null; // NEW: lightweight and full polls share the same current computer count.
            return { shareId: canvas.shareId, diagramId: canvas.diagramId, label: canvas.label, diagramPath: canvas.diagramPath, pending: !!canvas.pending, state: canvas.paused ? 'paused' : 'syncing', reason: lastError, ...status, paused: !!(canvas.paused || identitySync?.paused), protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, retired: !!canvas.projectRetired, fenced: !!canvas.projectFenced, revoked: !!canvas.revoked, localRemoved: !!canvas.localRemoved, verification: readiness.get(canvas.shareId) || { state: isProjectReady(canvas.shareId) ? 'ready' : 'deferred' }, collaboration, capabilities: syncCapabilities, editingAvailability: editingAvailability(canvas), exchangeAvailability: projectExchangeAvailability(canvas), collaborators, seeds: runtimeReady ? status.seeds ?? null : null, connectedCollaborators: status.connectedCollaborators == null ? null : collaborators.length, connectedPeers, ...(!runtimeReady ? { state: 'unavailable', reason: lastError || 'Syncthing is not running.', connectedCollaborators: null } : {}) }; // CHANGE: expose current computer observations and global pause without altering transport-state precedence.
        }).concat(localCanvases.map(localCanvasStatus)); // CHANGE: counts exclude the current window's actor; tray-only devices use their associated account.
    }
    async function api(endpoint, method = 'GET', data, timeoutMs = 10000) { // CHANGE: shutdown shares the application's graceful deadline.
        if (!apiAddress) throw new Error('Syncthing is not running.');
        const generation = lifecycleGeneration, controller = new AbortController(); // NEW
        const shutdown = endpoint === 'system/shutdown'; // NEW
        if (!shutdown && stopped) throw new Error('Sharing startup was cancelled.'); // NEW
        if (!shutdown) requests.add(controller); // NEW
        const timeout = setTimeout(() => controller.abort(), Math.max(1, timeoutMs)); // NEW
        try { // NEW
            const url = apiAddress + '/rest/' + endpoint;
            const request = { method, headers: { 'X-API-Key': apiKey, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: data === undefined ? undefined : JSON.stringify(data), signal: controller.signal };
            const configWrite = (options.platform || process.platform) === 'win32' && endpoint === 'config' && method === 'PUT';
            let response;
            for (let attempt = 0; ; attempt++) {
                response = await fetchApi(url, request);
                if (response.ok) break;
                // Windows can briefly lock config.xml during atomic replacement. Only replay
                // this serialized, idempotent PUT, using the original timeout and generation.
                const retry = configWrite && response.status === 500 && attempt < 4 &&
                    /^rename .+: The process cannot access the file because it is being used by another process\.\s*$/i.test(await response.text());
                if (!retry) throw new Error('Syncthing request failed (' + response.status + ').');
                await sleep(50 * 2 ** attempt);
                if (stopped || generation !== lifecycleGeneration) throw new Error('Sharing startup was cancelled.');
                controller.signal.throwIfAborted();
            }
            const text = await response.text(); // CHANGE
            if (!shutdown && (stopped || generation !== lifecycleGeneration)) throw new Error('Sharing startup was cancelled.'); // NEW
            return text ? JSON.parse(text) : null; // CHANGE
        } finally { clearTimeout(timeout); requests.delete(controller); } // NEW
    }
    async function verifiedBinary() {
        const platform = options.platform || process.platform;
        const arch = options.arch || process.arch;
        if (!['win32', 'darwin', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch)) throw new Error('Syncthing sharing is unavailable for this platform.');
        const dir = path.join(options.binaryRoot, platform + '-' + arch);
        const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8').catch(() => { throw new Error('Bundled Syncthing sharing is unavailable. Run the Syncthing bundle preparation step.'); }));
        if (manifest.version !== SYNCTHING_VERSION || manifest.platform !== platform || manifest.arch !== arch) throw new Error('Bundled Syncthing integrity check failed.');
        const executable = path.join(dir, platform === 'win32' ? windowsSyncFilename(manifest) : 'syncthing');
        if (digest(await fs.readFile(executable)) !== manifest.binarySha256 && !(platform === 'darwin' && process.platform === 'darwin' && await verifyMacResigning(executable, manifest))) throw new Error('Bundled Syncthing integrity check failed.'); // CHANGE: macOS release signing is allowed, code changes are not.
        return { executable, binarySha256: manifest.binarySha256 };
    }
    function scheduleRestart() { // NEW: startup failures and crashes share the same finite retry budget.
        if (stopped || restartTimer) return;
        if (retries >= 3) { lastError = 'Syncthing stopped. Restart sharing from the tray.'; emit(); return; }
        const generation = lifecycleGeneration;
        restartTimer = setTimeout(() => {
            restartTimer = null;
            if (!stopped && lifecycleGeneration === generation) start().catch(err => { lastError = err.message; emit(); });
        }, ++retries * 1000);
        restartTimer.unref();
    }
    async function start() {
        if (stopping || options.canStart?.() === false) throw new Error('Sharing startup was cancelled.'); // NEW
        if (stopped && !starting && (child || identityChild)) throw new Error('A previous Syncthing process has not exited.'); // NEW: never overlap a replacement with failed owned-child termination.
        const requestedGeneration = lifecycleGeneration; // NEW: initialization can overlap an explicit Quit too.
        await initialize();
        if (lifecycleGeneration !== requestedGeneration) throw new Error('Sharing startup was cancelled.');
        if (runtimeReady) return { ok: true, deviceId };
        if (starting) return starting;
        const startGeneration = lifecycleGeneration;
        const operation = (async () => {
            await options.beforeStart?.(); // NEW: signed lifecycle metadata fences retired folders before Syncthing can announce them.
            const { executable, binarySha256 } = await verifiedBinary();
            if (lifecycleGeneration !== startGeneration || options.canStart?.() === false) throw new Error('Sharing startup was cancelled.'); // NEW: do not launch generation after a slow binary integrity check.
            if (options.beforeLaunch) {
                const waited = await options.beforeLaunch(path.basename(executable));
                if (waited && digest(await fs.readFile(executable)) !== binarySha256) throw new Error('Bundled Syncthing integrity check failed.');
                if (lifecycleGeneration !== startGeneration || options.canStart?.() === false) throw new Error('Sharing startup was cancelled.');
            }
            const syncthingHome = path.join(profile, 'syncthing'); // NEW: generate identity without starting an unrelated default folder.
            const configPath = path.join(syncthingHome, 'config.xml');
            const isolated = options.loopbackOnly === true;
            const localListener = options.loopbackProtocol === 'tcp' ? 'tcp://127.0.0.1:' : 'quic://127.0.0.1:';
            // The other disposable peers retain this address across offline restarts.
            if (isolated) loopbackPort ??= await freePort();
            if (!await exists(configPath)) {
                await fs.mkdir(syncthingHome, { recursive: true });
                if (lifecycleGeneration !== startGeneration || options.canStart?.() === false) throw new Error('Sharing startup was cancelled.');
                await new Promise((resolve, reject) => {
                    const args = ['generate', '--home=' + syncthingHome];
                    // The default port probe happens before the loopback-only config can be written.
                    if (isolated && (options.platform || process.platform) === 'win32') args.push('--no-port-probing');
                    const generator = launch(executable, args, { windowsHide: true, stdio: 'ignore' });
                    identityChild = generator;
                    const timeout = setTimeout(() => { generator.kill(); reject(new Error('Syncthing identity generation timed out.')); }, 15000);
                    generator.once('error', err => { clearTimeout(timeout); if (identityChild === generator) identityChild = null; reject(err); }); // CHANGE
                    generator.once('exit', code => { clearTimeout(timeout); if (identityChild === generator) identityChild = null; code === 0 ? resolve() : reject(new Error('Syncthing identity generation failed.')); }); // CHANGE
                });
                if (lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW
                const config = parseXml(await fs.readFile(configPath, 'utf8'));
                if (lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW
                for (const folder of Array.from(config.getElementsByTagName('folder'))) if (folder.parentNode === config.documentElement) folder.parentNode.removeChild(folder);
                if (isolated) {
                    const settings = config.getElementsByTagName('options')[0];
                    for (const name of ['globalAnnounceEnabled','localAnnounceEnabled','relaysEnabled','natEnabled','crashReportingEnabled']) {
                        const item = settings.getElementsByTagName(name)[0] || settings.appendChild(config.createElement(name));
                        item.textContent = 'false';
                    }
                    for (const listener of Array.from(settings.getElementsByTagName('listenAddress'))) settings.removeChild(listener);
                    const listener = config.createElement('listenAddress');
                    listener.textContent = localListener + loopbackPort;
                    settings.appendChild(listener);
                }
                await writeAtomic(configPath, new XMLSerializer().serializeToString(config));
            }
            for (const canvas of registry) { // CHANGE: existing managed folders start with the allowlist too.
                if (lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // CHANGE
                if (!canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced) await prepareCanvasIgnore(canvas); // CHANGE
            } // CHANGE
            if (lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW: Quit during identity generation must not launch a later orphan.
            if (stopped) retries = 0; // NEW: explicit restarts reset the crash budget.
            stopped = false;
            const port = await freePort();
            apiAddress = 'http://127.0.0.1:' + port;
            const syncPort = isolated ? loopbackPort : options.listenPort === undefined ? await freePort() : options.listenPort;
            if (!Number.isInteger(syncPort) || syncPort < 1 || syncPort > 65535) throw new Error('Invalid scoped Syncthing listening port.'); // NEW
            if (stopped || lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW: Quit can occur while port allocation is awaiting the OS.
            child = launch(executable, ['serve', '--home=' + path.join(profile, 'syncthing'), '--gui-address=127.0.0.1:' + port, '--no-browser', '--no-upgrade', '--no-restart', '--paused', '--log-file=' + path.join(profile, 'syncthing.log'), '--log-max-size=1048576', '--log-max-old-files=3'], { windowsHide: true, stdio: 'ignore', env: { ...process.env, STGUIAPIKEY: apiKey, STMONITORED: 'yes', STNOUPGRADE: '1' } });
            const running = child; // NEW: an old child's delayed exit cannot clear a replacement daemon.
            running.on('error', err => { if (child !== running) return; if (!running.pid) child = null; lastError = err.message; runtimeReady = false; emit(); }); // CHANGE
            running.once('exit', () => { // CHANGE
                if (child !== running) return; // NEW
                child = null;
                const wasReady = runtimeReady;
                runtimeReady = false;
                if (wasReady) scheduleRestart(); // CHANGE: failed startup schedules from its catch handler after cleanup.
            });
            let status;
            for (let attempt = 0; attempt < 60; attempt++) {
                if (stopped || lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW: never restore readiness after an explicit shutdown.
                if (!child) throw new Error(lastError || 'Syncthing exited during startup.');
                try { status = await api('system/status'); break; } catch (_) { await sleep(250); }
            }
            if (!status) throw new Error('Syncthing startup timed out.');
            if (stopped || lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW: a late status reply after Quit is cancellation, not a broken API.
            deviceId = status.myID;
            const config = await api('config');
            // Fresh instances must not share Syncthing's unrelated default Sync folder.
            const metadataIds = new Set((await metadataChannels.load()).map(channel => channel.folderId)); // NEW
            config.folders = config.folders.filter(folder => registry.some(canvas => canvas.folderId === folder.id && !canvas.localRemoved) || folder.id === identitySync?.folderId || metadataIds.has(folder.id)); // CHANGE: retain explicitly registered metadata channels only.
            config.options.autoUpgradeIntervalH = 0;
            config.options.startBrowser = false;
            config.options.urAccepted = -1;
            config.options.crashReportingEnabled = false;
            config.options.globalAnnounceEnabled = !isolated;
            config.options.localAnnounceEnabled = !isolated;
            config.options.relaysEnabled = !isolated;
            if (isolated) {
                config.options.natEnabled = false;
                config.options.reconnectionIntervalS = 5;
                // A single authenticated connection suffices per pair on loopback.
                config.defaults.device.numConnections = 1;
                for (const peer of config.devices) peer.numConnections = 1;
            }
            config.options.listenAddresses = isolated ? [localListener + syncPort] : ['tcp://0.0.0.0:' + syncPort, 'quic://0.0.0.0:' + syncPort, 'dynamic+https://relays.syncthing.net/endpoint'];
            if (options.onListening) options.onListening({ deviceId, port: syncPort }); // NEW: diagnostic/test observer, never exposed over IPC.
            await api('config', 'PUT', config);
            if (stopped || lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW: configuration requests can overlap Quit.
            runtimeReady = true; uptimePublished.clear(); exchange.start(); csa.start(); fieldProcessing.start(); // CHANGE: restarted transports resume automatic work as well as signed availability.
            lastError = '';
            for (const canvas of registry) if (!canvas.localRemoved) await configureCanvas(canvas); // CHANGE
            if (identitySync) await configureMetadataFolder(); // NEW
            await metadataChannels.configureAll(); // NEW
            if (stopped || lifecycleGeneration !== startGeneration) throw new Error('Sharing startup was cancelled.'); // NEW
            if (!timer) { timer = setInterval(() => { if (!polling) void poll().catch(err => { lastError = err.message; emit(); }); }, 5000); timer.unref(); } // CHANGE: background ticks do not repeatedly extend an active explicit refresh.
            if (!presenceTimer) { presenceTimer = setInterval(() => { void sampleConnections().then(() => { if (!stopped) emit(); }).catch(() => {}); }, 5000); presenceTimer.unref(); } // NEW
            if (!heartbeatTimer) { heartbeatTimer = setInterval(() => { void checkCoordinators(); }, 1000); heartbeatTimer.unref(); } // CHANGE: signed challenges must complete within their existing ten-second freshness window.
            emit();
            return { ok: true, deviceId };
        })().catch(async err => { // CHANGE: transient startup failures retry without allowing Quit to resurrect the child.
            if (lifecycleGeneration !== startGeneration) throw err; // NEW: an obsolete startup cannot clear replacement readiness.
            const retry = !stopped && options.canStart?.() !== false;
            lastError = err.message;
            runtimeReady = false;
            if (retry) { try { await stop(); } catch (shutdown) { throw new AggregateError([err, shutdown], 'Sharing startup failed: ' + err.message + '; cleanup failed: ' + shutdown.message); } stopped = false; scheduleRestart(); } // CHANGE // CHANGE: an obsolete startup must not stop a replacement or resurrect after Quit.
            throw err;
        }).finally(() => { if (starting === operation) starting = null; }); // CHANGE
        starting = operation; return operation; // CHANGE
    }
    /** Stop only children launched by this service; successful completion requires their exit. */ // NEW
    function stop({ deadline = Date.now() + 10000 } = {}) { // CHANGE
        if (stopping) return stopping; // NEW
        lifecycleGeneration++; starting = null; // CHANGE: a canceled startup cannot block a later explicit restart.
        clearTimeout(restartTimer); // NEW: no scheduled launch survives explicit shutdown.
        restartTimer = null;
        stopped = true; for (const client of exchangeClients) client.cancel(); exchange.cancel(); csa.cancel(); communities.cancel(); cancelVerification(); // CHANGE: workers cannot outlive an owned transport generation.
        connectionSnapshot = null; // NEW
        for (const controller of requests) controller.abort(); // NEW
        clearInterval(timer);
        clearInterval(presenceTimer); presenceTimer = null; // NEW
        clearInterval(heartbeatTimer); heartbeatTimer = null;
        timer = null;
        runtimeReady = false;
        const owned = [...new Set([child, identityChild].filter(Boolean))]; // NEW
        const generation = lifecycleGeneration, startedAt = Date.now(); // CHANGE
        /** Diagnostics must not alter shutdown semantics or expose authenticated REST configuration. */ // CHANGE
        const lifecycle = (phase, details = {}) => { try { options.onLifecycle?.({ phase, at: Date.now(), elapsedMs: Date.now() - startedAt, generation, pids: owned.map(process => process.pid), ...details }); } catch (_) {} }; // CHANGE
        lifecycle('shutdown requested', { deadline }); // CHANGE
        stopping = Promise.resolve().then(async () => { // NEW
            const drainFailures = []; // CHANGE
            const drain = async (task, label) => { try { await waitUntil(task, deadline, label); } catch (error) { drainFailures.push(error); lifecycle('drain failed', { phase: label, code: error?.code || error?.name || 'DRAIN_FAILED' }); } }; // CHANGE
            await drain(Promise.allSettled([...activityServices.values()].map(service => Promise.resolve().then(() => service.close({ deadline })))).then(results => { const failed = results.find(result => result.status === 'rejected'); if (failed) throw failed.reason; }), 'Activity'); activityServices.clear(); // CHANGE
            await drain(fieldProcessing.stop(), 'Field processing'); // NEW
            await drain(Promise.all([communities.drain(), exchange.drain(), csa.drain(), ...[...exchangeClients].map(client => client.drain()), ...exchangeRequestQueues.values(), pollTask?.catch(() => {}), presenceTask?.catch(() => {}), coordinationTask?.catch(() => {}), ...[...coordinatorControllers.values()].map(controller => controller.flush()), configurationQueue.catch(() => {})]), 'Transport operations'); // CHANGE
            await drain(Promise.all([...collaborationStores.values()].map(store => store.flush())), 'Local durability');
            if (uptimeJournal) await drain(uptimeJournal.stop(), 'Coordination uptime'); // NEW // CHANGE
            const observations = owned.map(process => observeExit(process, lifecycle)); // CHANGE: subscribe before REST or kill can synchronously emit exit.
            let forced = false; const shutdownAvailable = !!apiAddress; // CHANGE
            try { // NEW
                if (identityChild) { forced = true; try { lifecycle('identity kill requested', { pid: identityChild.pid, accepted: identityChild.kill() }); } catch (error) { lifecycle('identity kill failed', { pid: identityChild.pid, error: error.code || error.name }); } } // CHANGE
                if (child && Date.now() < deadline) { // NEW
                    // A fake or broken REST implementation must not bypass the wall-clock bound. // NEW
                    lifecycle('REST shutdown requested'); // CHANGE
                    await bounded(api('system/shutdown', 'POST', undefined, deadline - Date.now()).then(() => lifecycle('REST shutdown completed'), error => lifecycle('REST shutdown failed', { error: error.code || error.name })), deadline); // CHANGE
                } // NEW
                if (shutdownAvailable) await bounded(Promise.all(observations.map(observation => observation.exited)), deadline); // CHANGE
                const remaining = observations.filter(observation => !observation.done); // NEW
                if (remaining.length) { // NEW
                    forced = true; lifecycle('forced termination', { pids: remaining.map(observation => observation.process.pid) }); // CHANGE
                    for (const observation of remaining) { // CHANGE
                        try { lifecycle('kill requested', { pid: observation.process.pid, signal: 'SIGKILL', accepted: observation.process.kill('SIGKILL') }); } // CHANGE
                        catch (error) { lifecycle('kill failed', { pid: observation.process.pid, error: error.code || error.name }); } // CHANGE: attempt every owned handle; actual exit remains mandatory.
                    } // CHANGE
                    await bounded(Promise.all(remaining.map(observation => observation.exited)), Date.now() + 3000); // NEW
                    if (remaining.some(observation => !observation.done)) throw new Error('A Trellis-owned Syncthing process did not exit after forced termination.'); // NEW
                } // NEW
                if (drainFailures.length) throw new AggregateError(drainFailures, 'An owned transport drain did not finish shutdown.'); // CHANGE
                lifecycle('shutdown completed', { forced }); return { ok: true, forced }; // CHANGE
            } finally { // NEW
                for (const observation of observations) observation.dispose(); // NEW
                apiAddress = ''; emit(); // NEW
            } // NEW
        }).finally(() => { stopping = null; }); // NEW
        return stopping; // NEW
    } // CHANGE
    /** Observe actual exit without treating ChildProcess.killed as proof of termination. */ // NEW
    function observeExit(process, lifecycle) { // CHANGE
        const observation = { process, done: process.exitCode != null || process.signalCode != null }; // NEW
        if (observation.done) lifecycle('process already exited', { pid: process.pid, exitCode: process.exitCode, signal: process.signalCode }); // CHANGE
        let receive; // NEW
        observation.exited = observation.done ? Promise.resolve() : new Promise(resolve => { receive = (code, signal) => { observation.done = true; lifecycle('process exited', { pid: process.pid, exitCode: code, signal }); resolve(); }; process.once('exit', receive); }); // CHANGE
        const close = (code, signal) => lifecycle('process closed', { pid: process.pid, exitCode: code, signal }); process.once('close', close); // CHANGE
        observation.dispose = () => { if (receive) process.removeListener('exit', receive); }; // CHANGE: retain the one-shot close observer because stdio may close after exit.
        return observation; // NEW
    } // NEW
    /** Bound waits while removing their timer immediately on early completion. */ // NEW
    async function bounded(task, deadline) { // NEW
        let timeout; // NEW
        try { await Promise.race([task, new Promise(resolve => { timeout = setTimeout(resolve, Math.max(0, deadline - Date.now())); })]); } // NEW
        finally { clearTimeout(timeout); } // NEW
    } // NEW
    function canvasById(id) {
        const canvas = registry.find(entry => entry.shareId === safeId(id));
        if (!canvas) throw new Error(localCanvases.some(entry => entry.shareId === id) ? localOnlyReason : 'This garden project is not registered for sharing.'); // CHANGE: project terminology.
        if (canvas.registrationError) throw new Error(canvas.registrationError); // NEW
        return canvas;
    }
    /** Authorization reads the serialized accepted state; local projection edits cannot grant access. */ // CHANGE
    async function canvasState(canvas) { return inspectDiagram((await collaborationStore(canvas).read()).xml); } // CHANGE
    function setContext(callerId, context) {
        const previous = sessions.get(callerId); // NEW
        if (previous && (!context?.diagramId || previous.diagramId !== String(context.diagramId) || previous.userId !== String(context.userId || ''))) for (const activity of activityServices.values()) activity.forget(callerId); // NEW
        if (previous && (!context?.diagramId || previous.diagramId !== String(context.diagramId) || previous.userId !== String(context.userId || ''))) for (const store of collaborationStores.values()) store.forget(callerId); // NEW: document/user switches end only this window's prior generation.
        if (!context || !context.diagramId) { sessions.delete(callerId); return; } // CHANGE: unsaved canvases have identity before a filename.
        const identity = options.getIdentitySession?.(); // CHANGE: capture native authentication rather than renderer identity fields.
        sessions.set(callerId, { documentGeneration: context.documentGeneration, identityId: identity?.identityId, identityGeneration: identity?.generation, diagramPath: context.diagramPath ? path.resolve(context.diagramPath) : path.join(options.documentsPath, '.trellis-unsaved-' + safeId(context.diagramId)), diagramId: String(context.diagramId), userId: String(context.userId || '') });
    }
    function authorizeCanvas(callerId, canvas) {
        if (canvas.revoked) throw Object.assign(Error('Project access was withdrawn.'),{revoked:true,projectId:canvas.diagramId});
        const session = sessions.get(callerId);
        if (!session || !samePath(session.diagramPath, canvas.diagramPath) || session.diagramId !== canvas.diagramId) throw new Error('Open this shared garden project before changing its sharing settings.'); // CHANGE: project terminology.
        if (typeof callerId === 'number' && options.getIdentitySession) { // CHANGE
            const active = options.getIdentitySession(); // CHANGE
            if (!active || active.identityId !== session.identityId || active.generation !== session.identityGeneration || options.identityId && options.identityId !== active.identityId) throw new Error('The authenticated Trellis identity changed. Reopen the project.'); // CHANGE
            const roster = verifiedRosters.get(canvas.shareId); // CHANGE
            if (!roster?.usersEnabled || !session.userId) throw new Error('Verified project membership is required for this operation.'); // CHANGE: unverified projections, disabled membership policy, and empty authors cannot authorize renderer work.
            if (roster && session.userId) { // CHANGE
                const matches = (roster.users || []).filter(user => user.portableIdentityId === active.identityId), member = matches.length === 1 && matches[0]; // CHANGE
                const pending = !matches.length && !(roster.users || []).some(user => user.id === session.userId) && (roster.pendingUsers || []).some(user => user.id === session.userId && !user.disabled) && (roster.invites || []).some(invite => invite.pendingUserId === session.userId && invite.status === 'pending' && invite.expiresAt > now()) && canvas.members.some(device => device.deviceId === (deviceId || canvas.localDeviceId) && device.userId === session.userId); // CHANGE
                if (!(member && !member.disabled && member.id === session.userId) && !pending) throw new Error('This Trellis identity does not have active project membership.'); // CHANGE
            } // CHANGE
        } // CHANGE
        return session;
    }
    /** Load accepted membership before any renderer operation; hot activity paths reuse the verified roster. */ // CHANGE
    async function authorizeAcceptedCanvas(callerId, canvas) { // CHANGE
        if (typeof callerId === 'number' && options.getIdentitySession && !verifiedRosters.has(canvas.shareId)) await collaborationStore(canvas).read(); // CHANGE
        return authorizeCanvas(callerId, canvas); // CHANGE
    } // CHANGE
    async function requireAdmin(callerId, canvas) {
        const session = await authorizeAcceptedCanvas(callerId, canvas);
        const state = await canvasState(canvas); await authorizeAcceptedCanvas(callerId, canvas); // CHANGE: verify the freshly accepted identity binding.
        if (!activeAdmin(state, session.userId)) throw new Error('A logged-in garden project admin is required. Save account changes first.'); // CHANGE: project terminology.
        return { session, state };
    }
    /** Every whole-configuration update shares one queue, including independent metadata channels. */ // NEW
    function scheduleConfiguration(work) { // NEW
        const generation = lifecycleGeneration, task = configurationQueue.then(() => { if (generation !== lifecycleGeneration || stopped || !runtimeReady) return; return work(); }); // NEW
        configurationQueue = task.catch(() => {}); return task; // NEW
    } // NEW
    /** Install the project allowlist before Syncthing can scan an enabled project folder. */ // CHANGE
    async function prepareCanvasIgnore(canvas) { // CHANGE
        const filename = path.join(canvas.folderPath, '.stignore'); // CHANGE
        const rules = ['/.trellis/**/*.tmp', '!/assets', '!/assets/**', '!/.trellis', '!/.trellis/**', '**'].join('\n') + '\n'; // CHANGE
        const saved = await readBounded(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return ''; throw error; }); // CHANGE
        if (saved !== rules) await writeAtomic(filename, rules); // CHANGE
    } // CHANGE
    function configureCanvas(canvas) { return scheduleConfiguration(() => configureCanvasNow(canvas)); } // NEW
    async function configureCanvasNow(canvas) { // CHANGE
        if (canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) return; // CHANGE: retired folders cannot be recreated by late configuration.
        if (backupWithdrawalReady(canvas)) { const config = await api('config'); if (config.folders.some(folder => folder.id === canvas.folderId)) await api('config/folders/' + encodeURIComponent(canvas.folderId), 'DELETE'); return; } // NEW: late configuration cannot restore a withdrawn replica.
        await prepareCanvasIgnore(canvas); // CHANGE: a new or resumed share starts with the current rules on disk.
        const config = await api('config');
        const departing = (canvas.departureCommits || []).filter(commit => !commit.deliveryComplete).map(commit => (canvas.retiredMembers || []).find(member => member.deviceId === commit.deviceId)).filter(Boolean); // NEW: retain only the receipt channel until departure delivery completes.
        const peers = [...(canvas.pending ? canvas.bootstrapMembers || canvas.members || [] : canvas.members || []), ...departing, ...(backupPeers.get(canvas.shareId) || [])].filter(peer => !identitySync?.revokedSyncthingIds?.includes(peer.deviceId)); // CHANGE: identity device removal also stops this installation's managed diagram transfers.
        for (const peer of peers) { // CHANGE: restore registered devices from --paused without touching other installations.
            const existing = config.devices.find(entry => entry.deviceID === peer.deviceId);
            const addresses = options.deviceAddresses ? options.deviceAddresses(peer.deviceId) : peer.addresses || ['dynamic']; // NEW: explicit addresses support isolated acceptance tests.
            if (existing) { existing.paused = false; existing.introducer = false; existing.autoAcceptFolders = false; existing.addresses = addresses; }
            else config.devices.push({ ...(config.defaults?.device || {}), deviceID: peer.deviceId, name: peer.name || peer.userId || 'Trellis collaborator', addresses, paused: false, introducer: false, autoAcceptFolders: false });
        }
        const folder = { ...(config.defaults?.folder || {}), id: canvas.folderId, label: canvas.label, path: canvas.folderPath, type: 'sendreceive', paused: !!canvas.paused, devices: [...new Set([deviceId, ...peers.map(peer => peer.deviceId)])].map(id => ({ deviceID: id })), fsWatcherEnabled: true, fsWatcherDelayS: 0.5, rescanIntervalS: 3600, maxConflicts: -1, versioning: { type: 'simple', params: { keep: '20', cleanoutDays: '0' } } }; // CHANGE: coordination records use a short watcher debounce.
        const index = config.folders.findIndex(entry => entry.id === canvas.folderId);
        if (index < 0) config.folders.push(folder); else config.folders[index] = { ...config.folders[index], ...folder };
        await api('config', 'PUT', config);
    }
    /** Registry-only library listing never launches Syncthing or requires a graph. */ // NEW
    async function listCanvases() { // CHANGE
        await initialize(false); return Promise.all([...registry.map(canvasListing), ...localCanvases.map(localCanvasListing)]); // CHANGE: listing reads only descriptors and ordinary file availability.
    } // CHANGE
    /** Serialize one registry entry, sharing availability checks with targeted edits. */ // NEW
    async function canvasListing(canvas) { // NEW
        let available = false, reason = canvas.registrationError || await projectRegistry.unavailable(canvas); // CHANGE
        try { const stat = await fs.stat(canvas.diagramPath); available = !reason && stat.isFile() && !canvas.localRemoved; } // CHANGE
        catch (err) { if (err.code !== 'ENOENT') reason = err.message; }
        return { previousPaths: (canvas.previousFilenames || []).filter(name => path.basename(name) === name).map(name => path.join(canvas.folderPath, name)), joinInviteId: canvas.joinInvite?.inviteId || canvas.joinInviteId, projectName: canvas.projectName || '', filename: canvas.filename, filenamePending: !!canvas.filenamePending, namingError: canvas.namingError || '', protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, replacesShareId: canvas.replacesShareId || null, shareId: canvas.shareId, diagramId: canvas.diagramId, name: canvas.label, path: canvas.diagramPath, folderPath: canvas.folderPath, available, seeds: runtimeReady && !canvas.paused && !canvas.revoked ? statuses.get(canvas.shareId)?.seeds ?? null : null, pending: !!canvas.pending, revoked: !!canvas.revoked, rejoined: !!canvas.rejoined, retired: !!canvas.projectRetired, fenced: !!canvas.projectFenced, localRemoved: !!canvas.localRemoved, reason: reason || (!available ? canvas.pending ? 'Waiting for download or approval.' : 'No local copy.' : ''), state: statuses.get(canvas.shareId)?.state || (canvas.paused ? 'paused' : runtimeReady ? 'syncing' : 'offline') }; // CHANGE
    } // NEW
    /** Expose only public transport identity for targeted device provisioning. */ // NEW
    async function getTransportIdentity() { // NEW
        await start();
        return { deviceId, publicKey: keys.publicKey };
    }
    function configureMetadataFolder() { return scheduleConfiguration(configureMetadataFolderNow); } // NEW
    async function configureMetadataFolderNow() { // CHANGE
        if (!identitySync || !runtimeReady) return;
        const config = await api('config');
        const peers = identitySync.devices;
        for (const configured of config.devices) if (identitySync.revokedSyncthingIds?.includes(configured.deviceID)) configured.paused = true; // NEW: retain protocol history while disconnecting removed identity peers.
        for (const peer of peers) {
            const existing = config.devices.find(entry => entry.deviceID === peer.syncthingId);
            if (existing) { existing.paused = false; existing.autoAcceptFolders = false; }
            else config.devices.push({ ...(config.defaults?.device || {}), deviceID: peer.syncthingId, name: peer.name, addresses: options.deviceAddresses ? options.deviceAddresses(peer.syncthingId) : ['dynamic'], paused: false, introducer: false, autoAcceptFolders: false });
        }
        const folder = { ...(config.defaults?.folder || {}), id: identitySync.folderId, label: 'Trellis identity library', path: identitySync.directory, type: 'sendreceive', paused: !!identitySync.paused, devices: peers.map(peer => ({ deviceID: peer.syncthingId })), fsWatcherEnabled: true, fsWatcherDelayS: 1, rescanIntervalS: 300, maxConflicts: -1 };
        const index = config.folders.findIndex(entry => entry.id === folder.id);
        if (index < 0) config.folders.push(folder); else config.folders[index] = { ...config.folders[index], ...folder };
        await api('config', 'PUT', config);
    }
    /** Persist metadata configuration separately from diagram registrations. */ // NEW
    async function configureIdentityMetadata(input) { // NEW
        const generation = lifecycleGeneration; // NEW
        await initialize();
        if (generation !== lifecycleGeneration || stopping || options.canStart?.() === false) throw new Error('Sharing startup was cancelled.'); // NEW
        const devices = input.devices.map(device => ({ syncthingId: device.syncthingId, name: device.name })); // CHANGE
        const activeIds = new Set(devices.map(device => device.syncthingId)); // NEW
        const revokedSyncthingIds = [...new Set([...(identitySync?.revokedSyncthingIds || []), ...(identitySync?.devices || []).filter(device => !activeIds.has(device.syncthingId)).map(device => device.syncthingId)])]; // NEW: persist revocations across restarts and later diagram configuration.
        const next = { folderId: 'trellis-identity-' + safeId(input.identityId), directory: path.resolve(input.directory), devices, revokedSyncthingIds, paused: !!identitySync?.paused }; // CHANGE: preserve tray pause across identity refresh and restart.
        if (next.devices.some(device => typeof device.syncthingId !== 'string')) throw new Error('Incomplete paired-device transport identity.');
        const changed = canonical(next) !== canonical(identitySync);
        identitySync = next;
        await fs.mkdir(next.directory, { recursive: true });
        if (changed) await writeAtomic(path.join(profile, 'identity-sync.json'), JSON.stringify(next));
        if (generation !== lifecycleGeneration || stopping || options.canStart?.() === false) throw new Error('Sharing startup was cancelled.'); // NEW
        if (!runtimeReady) await start();
        else if (changed) {
            if (generation === lifecycleGeneration && !stopped) { for (const canvas of registry) if (!canvas.localRemoved) await configureCanvas(canvas); await configureMetadataFolder(); await metadataChannels.configureAll(); } // CHANGE: identity revocations also remove peers from community and request folders.
        }
        return { ok: true };
    }
    /** A paired identity may enroll itself only where its linked user is an admin. */ // NEW
    async function approveLibraryDevice(input) { // CHANGE
        await initialize(); const canvas = canvasById(input.shareId); // CHANGE
        await start(); const state = await canvasState(canvas); // CHANGE
        if (!activeAdmin(state, input.userId) || !canvas.members.some(member => member.deviceId === deviceId && member.userId === input.userId)) throw new Error('This shared garden needs approval from its authenticated administrator device.'); // CHANGE
        const identityId = state.store.users?.find(user => user.id === input.userId)?.portableIdentityId; // NEW
        if (linkedDeviceRevoked(canvas, input.deviceId, input.userId, identityId)) throw new Error('This linked identity device was revoked. Pair a new device before requesting garden access.'); // NEW
        if (!canvas.members.some(member => member.deviceId === input.deviceId)) {
            crypto.createPublicKey(input.publicKey);
            const result = await collaborationStore(canvas).submitMembership('library-device', input.userId, { id: 'library-device-' + safeId(input.deviceId), operation: 'enroll-library-device', version: canvas.membershipVersion, targetDeviceId: input.deviceId, publicKey: input.publicKey }); // CHANGE
            if (result.status !== 'accepted') return { ok: false, waiting: result.status === 'pending', reason: 'Device enrollment awaits coordinator acceptance.', requestId: result.requestId }; // CHANGE
        }
        return { ok: true, members: canvas.members };
    }
    /** Background identity maintenance may revoke its own linked credentials through the ordinary membership stream. */ // NEW
    async function retireLibraryDevices(input) { // NEW
        requireSyncCapability('peerProposals'); await initialize(); const canvas = canvasById(input.shareId); // NEW
        const revocations = structuredClone(input.revocations); // NEW
        if (!Array.isArray(revocations) || !revocations.length) return { ok: true }; // NEW
        const pending = revocations.filter(row => !linkedDeviceRevoked(canvas, row.deviceId, input.userId, input.identityId)); // NEW
        if (!pending.length) return { ok: true }; // NEW
        await start(); const state = await canvasState(canvas); // NEW
        const request = { operation: 'retire-library-devices', actorUserId: input.userId, identityId: input.identityId, revocations: pending, deviceId }; // NEW
        try { linkedDeviceRetirement(canvas, state, request, now()); } // NEW
        catch (error) { if (error.code === 'COORDINATOR_HANDOFF_REQUIRED') return { ok: false, waiting: true, reason: error.message }; throw error; } // NEW
        const id = 'identity-device-retirement-' + digest(canonical({ identityId: input.identityId, userId: input.userId, revocations: pending, version: canvas.membershipVersion, epoch: canvas.coordinatorEpoch || 'initial-' + canvas.coordinatorDeviceId })); // NEW
        const result = await collaborationStore(canvas).submitMembership('library-device-retirement', input.userId, { id, operation: request.operation, identityId: input.identityId, revocations: pending, version: canvas.membershipVersion }); // NEW
        return { ok: result.status === 'accepted', waiting: result.status !== 'accepted', requestId: result.requestId, reason: result.status === 'accepted' ? '' : 'Linked device retirement awaits current garden acceptance.' }; // NEW
    } // NEW
    /** Register a download using a verified library descriptor, never a remote path. */ // NEW
    async function registerLibraryDownload(input) { // NEW
        if (input.contractRevision !== SYNC_PROTOCOL.contractRevision || !SYNC_PROTOCOL.supportedGardens.includes(input.protocolVersion)) throw new Error('Unsupported Trellis sharing protocol. Only protocol 6 descriptors using the current contract are supported.'); // CHANGE
        await initialize(); // CHANGE
        if (localCanvases.some(canvas => canvas.shareId === input.shareId)) throw new Error(localOnlyReason); // CHANGE
        const authority = input.protocolVersion >= 6 ? pendingProjectEvidence(input) : await trustedProjectEvidence(input); // CHANGE: a signed current checkpoint attestation replaces lifetime membership replay during bootstrap.
        await start();
        let canvas = registry.find(entry => entry.shareId === input.shareId);
        if (canvas?.projectRetired || canvas?.departureRequestId) throw new Error('Restore the project or finish leaving before downloading it.'); // NEW
        const folderPath = path.join(canvasesRoot, safeId(input.shareId));
        if (!canvas) {
            if (path.basename(input.filename) !== input.filename || !/\.drawio$/i.test(input.filename)) throw new Error('Invalid garden filename.');
            canvas = { contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: input.protocolVersion, localDeviceId: deviceId, shareId: input.shareId, diagramId: safeId(input.diagramId), folderId: SYNC_PROTOCOL.gardenFolder(input.shareId, input.protocolVersion), folderPath, diagramPath: path.join(folderPath, input.filename), filename: input.filename, label: input.name, ...authority, joinMembershipVersion: input.membershipVersion, pending: true, createdAt: now() }; // CHANGE: pin a new download to the signed current membership position.
            registry.push(canvas);
        }
        if (canvas.pending && input.communityGrantId && (!canvas.communityGrantId || canvas.communityGrantId === input.communityGrantId) && authority.membershipVersion >= canvas.membershipVersion && (authority.pendingAuthority || authority.members.some(member => member.deviceId === deviceId && member.publicKey === keys.publicKey && member.userId === input.workerId))) { // CHANGE: a current grant can approve only the device and worker it actually enrolled.
            if (canvas.genesisCoordinatorPublicKey !== authority.genesisCoordinatorPublicKey) throw new Error('The approved garden trust anchor changed.'); // CHANGE
            Object.assign(canvas, authority, { pending: !!authority.pendingAuthority, pendingGrantWorker: input.workerId, revoked: false, communityGrantId: input.communityGrantId }); // CHANGE
        } // CHANGE
        canvas.localRemoved = false; canvas.paused = false;
        await persist(); await configureCanvas(canvas); emit();
        return { ok: true, path: canvas.diagramPath };
    }
    /** A directory device stores the project without enrolling a personal account or approving its own key. */ // CHANGE
    /** A pilot worker has one operator-pinned scope; bootstrap hints grant transport, never acceptance. */ // NEW
    async function registerHostedProject({ hosting, descriptor }) { // NEW
        await initialize(); const scope = hostingScope(descriptor); const offer = verifyHosting(hosting, scope); // NEW
        if (!options.hostedScope || canonical(options.hostedScope) !== canonical(scope) || offer.deviceId !== deviceId || offer.publicKey !== keys.publicKey || !hostingCoverage(hosting, now()).accepting) throw new Error('This worker is not authorized for the requested hosted project.'); // NEW
        let canvas = registry.find(row => row.shareId === scope.id); // NEW
        if (!canvas) { // NEW
            const folderPath = path.join(canvasesRoot, safeId(scope.id)); if (await exists(folderPath)) throw new Error('Retained hosting data requires explicit reactivation.'); // NEW
            canvas = { ...pendingProjectEvidence(descriptor), contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: SYNC_PROTOCOL.garden, shareId: scope.id, diagramId: scope.diagramId, filename: 'Garden.drawio', folderPath, diagramPath: path.join(folderPath, 'Garden.drawio'), folderId: SYNC_PROTOCOL.gardenFolder(scope.id), label: descriptor.name || 'Hosted project', localDeviceId: deviceId, hostedOnly: true, hostedScope: scope, hostingOffer: hosting, backupOnly: true, pending: false, createdAt: now() }; // NEW
            canvas.members = [...canvas.bootstrapMembers]; registry.push(canvas); await persist(); // NEW
        } else if (!canvas.hostedOnly || canonical(canvas.hostedScope) !== canonical(scope)) throw new Error('Hosted project registration conflicts with retained authority.'); // NEW
        await start(); await configureCanvas(canvas); return { ok: true, shareId: scope.id }; // NEW
    } // NEW
    /** Actual accepted project consent and coverage fence every hosted write and readiness proof. */ // NEW
    function assertHostedProject(canvas, state) { // NEW
        if (!canvas.hostedOnly) return; const hosting = state?.coordination?.hosting, p = verifyHosting(hosting, canvas.hostedScope); // NEW
        if (p.deviceId !== deviceId || p.publicKey !== keys.publicKey || p.operatorPublicKey !== canvas.hostingOffer.offer.payload.operatorPublicKey || !hostingCoverage(hosting, now()).accepting) throw Object.assign(new Error('Hosted project approval or coverage is unavailable.'), { code: 'COORDINATOR_UNAVAILABLE' }); // NEW
    } // NEW
    /** Operator tooling receives public identity and a scoped acceptance, never a private device key. */ // NEW
    async function acceptHostingOffer(offer) { // NEW
        await initialize(); const p = offer?.payload; // NEW
        if (!p || canonical(p.scope) !== canonical(options.hostedScope) || p.deviceId !== deviceId || p.publicKey !== keys.publicKey || !verifyRecord(offer, p.operatorPublicKey)) throw new Error('Offer does not identify this scoped worker.'); // NEW
        return signRecord({ version: 1, kind: 'hosting-acceptance', deviceId, offerHash: digest(canonical(offer)) }, keys.privateKey); // NEW
    } // NEW
    async function hostedProjectStatus() { // NEW
        await initialize(); const canvas = registry.find(row => row.hostedOnly); if (!canvas) return { state: 'not-enrolled' }; // NEW
        const accepted = collaborationStores.get(canvas.shareId)?.peek(), hosting = accepted?.coordination?.hosting; // NEW
        return { state: accepted ? 'verified' : 'catching-up', hosting, coordinatorDeviceId: canvas.coordinatorDeviceId, deviceId, draining: !!coordinatorControllers.get(canvas.shareId)?.status().draining }; // NEW
    } // NEW
    /** A signed acknowledgement identifies the exact verified head, rather than inferring synchronization from connectivity. */ // NEW
    async function hostedCopyStatus(canvas, state) { // NEW
        const hosting = state.coordination?.hosting; if (!hosting) return hostingCoverage(null, now()); // NEW
        const host = hosting.offer.payload, filename = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + canvas.protocolVersion, 'coordination', 'hosted-status', safeId(host.deviceId) + '.json'); // NEW
        const acknowledgement = await readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }), p = acknowledgement?.payload; // NEW
        const valid = p?.kind === 'hosted-position' && p.shareId === canvas.shareId && p.deviceId === host.deviceId && verifyRecord(acknowledgement, host.publicKey); // NEW
        const synchronized = valid && p.epoch === state.epoch && p.sequence === state.sequence && p.hash === state.headHash && now() - p.at >= -300000 && now() - p.at < 15000; // NEW
        const connected = host.deviceId === deviceId ? runtimeReady : memberConnections().connections[host.deviceId]?.connected === true; // NEW
        return { ...hostingCoverage(hosting, now()), enabled: hosting.enabled, serviceId: host.serviceId, deviceId: host.deviceId, approvedBy: hosting.approvedBy || null, operatorFingerprint: digest(host.operatorPublicKey).slice(0, 16), synchronization: synchronized ? 'synchronized' : connected ? 'catching-up' : 'unavailable', lastVerifiedAt: valid ? p.at : null }; // NEW
    } // NEW
    async function registerCommunityBackup(input) { // CHANGE
        if (options.hostedScope) throw new Error('Community hosting never authorizes a project replica. Enroll project coverage separately.'); // NEW
        input.assertActive?.(); // NEW
        requireSyncCapability('backup'); await initialize(); await start(); const descriptor = input.descriptor, trusted = await trustedProjectEvidence(descriptor, input.entry && await communities.proofRepositoryFor(input.entry)), approval = input.approval?.payload, consent = input.consent?.payload; // CHANGE
        const selected = input.communityProof?.kind === 'record' ? await communities.readProof(input.entry, input.communityProof) : null, directory = selected ? { coordinator: selected.role } : verifyCommunityAuthority(input.communityProof, input.entry); // NEW
        const garden = selected ? selected.garden(descriptor.shareId, descriptor.diagramId) : directory.state.gardens.find(garden => garden.anchor.shareId === descriptor.shareId && garden.anchor.diagramId === descriptor.diagramId && garden.anchor.genesisCoordinatorPublicKey === descriptor.genesisCoordinatorPublicKey), proof = garden && (selected ? selected.require('evidence', descriptor.shareId) : directory.state.evidence.get(descriptor.shareId)); // CHANGE
        if (garden && garden.anchor.genesisCoordinatorPublicKey !== descriptor.genesisCoordinatorPublicKey) throw new Error('Backup project trust anchor differs from its admitted community entry.'); // NEW
        if (!garden || !proof) throw new Error('Backup requires this project’s trusted community association.'); verifyGardenEvidence(proof, garden.anchor); // CHANGE
        const admin = proof.payload.members.find(member => member.admin && member.devices.some(device => device.deviceId === approval?.deviceId && verifyRecord(input.approval, device.publicKey))); // CHANGE
        if (!(admin || automaticBackupApproval(input.approval, trusted)) || approval?.kind !== 'backup-approval' || approval.role !== 'community-coordinator' || approval.shareId !== descriptor.shareId || approval.diagramId !== descriptor.diagramId || approval.communityId !== input.entry.id || approval.generation !== input.entry.genesisHash || approval.bindingGeneration !== garden.bindingGeneration || canonical(proof.payload.backupApproval || null) !== canonical(input.approval) || approval.enabled !== true || consent?.kind !== 'backup-acceptance' || consent.enabled !== true || consent.approvalHash !== digest(canonical(input.approval)) || consent.deviceId !== deviceId || directory.coordinator.deviceId !== deviceId || !verifyRecord(input.consent, keys.publicKey)) throw new Error('Both current project approval and directory-device consent are required.'); // CHANGE
        const pendingBackup = reason => { // NEW
            if (canvas?.backupReadinessReason !== reason) { if (canvas) canvas.backupReadinessReason = reason; try { options.onCoordinationDiagnostic?.({ shareId: descriptor.shareId, code: 'BACKUP_PENDING', reason }); } catch (_) { /* Diagnostics never alter readiness. */ } } return false; // NEW
        }; // NEW
        const readyForAssociation = async snapshot => { // CHANGE: readiness requires the exact association and actual decryption, not merely a retained whole-project copy.
            if (snapshot.community?.binding?.communityId !== input.entry.id || snapshot.community.binding.generation !== garden.bindingGeneration) return pendingBackup('Waiting for the accepted project association.'); // CHANGE
            if (!snapshot.backupConsents?.some(policy => !policy.detached && canonical(policy.approval) === canonical(input.approval))) return pendingBackup('Waiting for the accepted project backup approval.'); // CHANGE
            try { await createExchangeVault({ canvas, transport: communities }).assertReady({ ...snapshot, exchangeKeyIds: [...new Set(Object.values(snapshot.exchangeRecords || {}).map(head => head.vaultKeyId).filter(Boolean))] }); return true; } catch (error) { return pendingBackup(error.message); } // CHANGE: incomplete key replication stays pending and cannot authorize new business.
        }; // CHANGE
        input.assertActive?.(); // NEW
        let canvas = registry.find(canvas => canvas.shareId === descriptor.shareId); // CHANGE
        if (canvas && !canvas.backupOnly) return { ok: true, alreadyDownloaded: true, ready: await readyForAssociation(await collaborationStore(canvas).snapshot()) }; // CHANGE
        if (!canvas) { // CHANGE
            const folderPath = path.join(canvasesRoot, safeId(descriptor.shareId)); if (await exists(folderPath)) throw new Error('Retained backup files require explicit review before registration.'); // CHANGE
            canvas = { ...trusted, contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: 6, shareId: descriptor.shareId, diagramId: descriptor.diagramId, filename: 'Garden.drawio', folderId: SYNC_PROTOCOL.gardenFolder(descriptor.shareId, SYNC_PROTOCOL.garden), folderPath, diagramPath: path.join(folderPath, 'Garden.drawio'), label: descriptor.name || 'Community backup', localDeviceId: deviceId, backupOnly: true, backupEntry: input.entry, backupApproval: input.approval, backupConsent: input.consent, pending: false, createdAt: now(), members: trusted.members }; input.assertActive?.(); registry.push(canvas); await persist(); // CHANGE
        } else { // CHANGE
            if (canvas.genesisCoordinatorPublicKey !== trusted.genesisCoordinatorPublicKey) throw new Error('The retained backup trust anchor changed.'); // CHANGE
            if (canvas.backupConsent?.payload.approvalHash === consent.approvalHash && (consent.revision < canvas.backupConsent.payload.revision || consent.revision === canvas.backupConsent.payload.revision && canonical(input.consent) !== canonical(canvas.backupConsent))) throw new Error('Backup consent regressed or diverged.'); // CHANGE
            const accepted = await collaborationStore(canvas).snapshot().catch(error => { if (error.code === 'ENOENT' || error.code === 'PEER_DEPENDENCY_PENDING') return null; throw error; }); // CHANGE: initial replication may still lack its first verified project files.
            if (accepted?.backupConsents?.some(policy => policy.detached && canonical(policy.approval) === canonical(input.approval))) { canvas.backupDeclined = true; await persist(); await finishBackupWithdrawal(canvas); return { ok: true, shareId: canvas.shareId, retained: true, ready: false }; } // CHANGE: retain handoff transport until succession, then keep the local copy detached.
            Object.assign(canvas, { backupEntry: input.entry, backupApproval: input.approval, backupConsent: input.consent, backupDeclined: false, backupDetached: false, paused: false }); await persist(); // CHANGE: resume the retained copy without replacing its verified project position.
        } // CHANGE
        await configureCanvas(canvas); let ready = false; // CHANGE
        try { ready = await readyForAssociation(await collaborationStore(canvas).snapshot()); } catch (error) { pendingBackup(error.message); } // CHANGE: initial replication remains pending until the accepted project can be verified. // CHANGE
        return { ok: true, shareId: canvas.shareId, editingPermissionsGranted: false, ready }; // CHANGE
    } // CHANGE
    /** Withdrawal fences acceptance immediately and keeps only an unfinished handoff transport alive. */ // CHANGE
    async function stopCommunityBackup(input) { // CHANGE
        await initialize(); const canvas = registry.find(canvas => canvas.shareId === input.shareId && canvas.backupOnly); if (!canvas) return { ok: true }; // CHANGE
        const consent = input.consent?.payload; // CHANGE
        if (consent?.kind !== 'backup-acceptance' || consent.deviceId !== deviceId || consent.enabled !== false || consent.approvalHash !== digest(canonical(canvas.backupApproval)) || !verifyRecord(input.consent, keys.publicKey) || consent.revision < (canvas.backupConsent?.payload.revision || 0)) throw new Error('A current signed backup withdrawal is required.'); // CHANGE
        canvas.backupConsent = input.consent; canvas.backupDeclined = true; await persist(); // CHANGE
        if (canvas.coordinatorDeviceId === deviceId) { const connections = await sampleConnections(true); return coordinatorController(canvas).requestHandoff(new Set(Object.entries(connections).filter(([, connection]) => connection.connected).map(([id]) => id))); } // CHANGE
        await finishBackupWithdrawal(canvas); return { ok: true, retained: true }; // CHANGE
    } // CHANGE
    /** Finish a declined replica only after verified succession, including idle polls and restart. */ // NEW
    const backupWithdrawalReady = canvas => canvas.backupOnly && canvas.backupDeclined && canvas.coordinatorDeviceId !== deviceId; // NEW
    async function finishBackupWithdrawal(canvas) { // NEW
        if (!backupWithdrawalReady(canvas)) return false; // NEW
        if (!canvas.paused) { canvas.paused = true; await persist(); } // NEW
        if (!canvas.backupDetached) { await detachProject(canvas); canvas.backupDetached = true; await persist(); } // NEW
        return true; // NEW
    } // NEW
    /** Authorize and detach before touching managed files, including while the daemon is stopped. */ // NEW
    function validateManaged(canvas) { // NEW
        const resolved = path.resolve(canvas.folderPath), parent = path.resolve(canvasesRoot); // NEW
        if (path.dirname(resolved) !== parent || path.basename(resolved) !== canvas.shareId || path.dirname(path.resolve(canvas.diagramPath)) !== resolved || path.basename(canvas.diagramPath) !== canvas.filename) throw new Error('Garden removal path is outside managed storage.'); // NEW
    } // NEW
    async function detachProject(canvas) { // NEW
        validateManaged(canvas); // NEW
        if (runtimeReady) { // CHANGE: an unavailable project may already have had its download detached.
            return scheduleConfiguration(async () => { const config = await api('config'); if (config.folders.some(folder => folder.id === canvas.folderId)) await api('config/folders/' + encodeURIComponent(canvas.folderId), 'DELETE'); }); // CHANGE
        } // NEW
        const filename = path.join(profile, 'syncthing', 'config.xml'); // NEW
        const xml = await readBounded(filename, LIMITS.diagram) /* CHANGE: cap actual document bytes. */.catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (!xml) return; // NEW
        const document = parseXml(xml); // NEW
        for (const folder of Array.from(document.getElementsByTagName('folder'))) if (folder.getAttribute('id') === canvas.folderId) folder.parentNode.removeChild(folder); // NEW
        await writeAtomic(filename, new XMLSerializer().serializeToString(document)); // NEW
    } // NEW
    /** Detach before local deletion, so Syncthing cannot announce a tombstone. */ // NEW
    async function removeLibraryDownload(input) { // NEW
        await initialize();
        const canvas = canvasById(input.shareId);
        if (input.confirmLoss !== true) throw new Error('Confirm local removal, including possible unsynced or last-copy loss.');
        const resolved = path.resolve(canvas.folderPath), parent = path.resolve(canvasesRoot);
        if (path.dirname(resolved) !== parent || path.basename(resolved) !== canvas.shareId) throw new Error('Garden removal path is outside managed storage.');
        canvas.localRemoved = true; await persist();
        if (runtimeReady) { await scheduleConfiguration(() => api('config/folders/' + encodeURIComponent(canvas.folderId), 'DELETE')); await api('system/config/insync').catch(() => {}); } // CHANGE
        else {
            const filename = path.join(profile, 'syncthing', 'config.xml');
            const document = parseXml(await readBounded(filename, LIMITS.diagram) /* CHANGE: cap actual document bytes. */);
            for (const folder of Array.from(document.getElementsByTagName('folder'))) if (folder.getAttribute('id') === canvas.folderId) folder.parentNode.removeChild(folder);
            await writeAtomic(filename, new XMLSerializer().serializeToString(document));
        }
        await fs.rm(resolved, { recursive: true, force: true }); emit();
        return { ok: true };
    }
    /** Public catalog descriptors contain no local filesystem or daemon secrets. */ // NEW
    /** Internal access observations use accepted state already in memory, never a projection or a replay. */ // NEW
    const roleCache = new Map();
    function libraryAccessEvidence({ shareId, userId }) { // NEW
        const canvas = canvasById(shareId), accepted = collaborationStores.get(shareId)?.heartbeatState(); // NEW
        const stamp = accepted && [accepted.epoch, accepted.sequence, accepted.headHash, canvas.membershipVersion, userId].join(':');
        let cached = roleCache.get(shareId);
        if (accepted && cached?.stamp !== stamp) {
            const diagram = inspectDiagram(accepted.xml);
            cached = { stamp, accessible: hasCanvasAccess(diagram, userId, now()),
                observation: acceptedRoles(canvas, accepted, now(), diagram)(userId) };
            roleCache.set(shareId, cached);
        }
        const allowed = accepted ? cached.accessible : null;
        const viewerRole = accepted && !canvas.revoked && cached.observation; // NEW
        const currentDevice = deviceId || canvas.localDeviceId, retirement = canvas.revoked && canvas.retiredMembers?.filter(member => member.deviceId === currentDevice && member.publicKey === keys.publicKey).at(-1); // NEW
        const epoch = retirement?.epoch || accepted?.epoch || canvas.coordinatorEpoch || 'membership', sequence = Math.max(retirement?.acceptedThrough || 0, accepted?.epoch === epoch ? accepted.sequence : 0); // NEW
        const currentPolicy = accepted && (!retirement || accepted.epoch === retirement.epoch && accepted.sequence >= retirement.acceptedThrough); // NEW
        return { ...(viewerRole ? { viewerRole } : {}), accessible: canvas.revoked ? false : allowed, deviceOnly: !!canvas.revoked && (allowed !== false || !currentPolicy), deviceId: currentDevice, evidence: { source: 'garden:' + shareId, replacesSource: canvas.replacesShareId ? 'garden:' + canvas.replacesShareId : null, epoch, sequence, hash: accepted?.epoch === epoch && accepted.sequence === sequence ? accepted.headHash : '', membershipVersion: canvas.membershipVersion || 0, ancestors: (canvas.coordinatorAncestry || []).map(frame => frame.transition?.payload?.parent).filter(Boolean) } }; // CHANGE
    } // NEW
    /** Public device identity and local enrollment flags, without starting transport or verifying history. */ // NEW
    function libraryDevice(shareId) { const canvas = registry.find(row => row.shareId === shareId); return { deviceId: deviceId || registry.find(row => row.localDeviceId)?.localDeviceId, publicKey: keys?.publicKey, registered: !!canvas && !canvas.localRemoved, revoked: !!canvas?.revoked }; } // NEW
    async function libraryDescriptor(shareId, options = {}) { // CHANGE
        await initialize(!options.listing); const canvas = canvasById(shareId); // CHANGE
        if (options.listing) return { contractRevision: canvas.contractRevision, protocolVersion: canvas.protocolVersion, replacesShareId: canvas.replacesShareId, shareId: canvas.shareId, diagramId: canvas.diagramId, name: canvas.projectName || canvas.label, coordinatorDeviceId: canvas.coordinatorDeviceId, ...(projectRegistry.loaded(canvas) ? { members: canvas.members } : {}) }; // NEW: reuse loaded device metadata; cold listings never reconstruct proof state or claim complete presence.
        return { contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, replacesShareId: canvas.replacesShareId || null, shareId: canvas.shareId, diagramId: canvas.diagramId, filename: 'Garden.drawio', name: canvas.projectName || canvas.label, coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorEpoch: canvas.coordinatorEpoch || 'initial-' + canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, originCoordinatorDeviceId: canvas.genesisCoordinatorDeviceId || canvas.coordinatorHistory?.[0]?.deviceId || canvas.coordinatorDeviceId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, membershipVersion: canvas.membershipVersion, members: canvas.members, coordination: await collaborationStore(canvas).coordinationEvidence() }; // CHANGE
    }
    /** Invitation hints can start scoped transport; they cannot approve membership, editing or coordination. */ // NEW
    function pendingProjectEvidence(input) { // NEW
        validateProofRef(input.coordination?.ref, { kind: 'project', id: safeId(input.shareId) }); if (input.coordination.version !== 2 || input.coordination.ref.kind !== 'record') throw new Error('A referenced project authority is required.'); // NEW
        crypto.createPublicKey(input.genesisCoordinatorPublicKey || input.coordinatorPublicKey); crypto.createPublicKey(input.coordinatorPublicKey); safeId(input.coordinatorDeviceId || input.deviceId); // NEW
        return { pendingAuthority: { shareId: input.shareId, diagramId: input.diagramId, coordination: input.coordination, genesisCoordinatorPublicKey: input.genesisCoordinatorPublicKey || input.coordinatorPublicKey, coordinatorDeviceId: input.coordinatorDeviceId || input.deviceId, coordinatorPublicKey: input.coordinatorPublicKey, membershipVersion: input.membershipVersion }, coordinatorDeviceId: input.originCoordinatorDeviceId || input.coordinatorDeviceId || input.deviceId, coordinatorPublicKey: input.genesisCoordinatorPublicKey || input.coordinatorPublicKey, genesisCoordinatorPublicKey: input.genesisCoordinatorPublicKey || input.coordinatorPublicKey, genesisCoordinatorDeviceId: input.originCoordinatorDeviceId || input.coordinatorDeviceId || input.deviceId, members: [], membershipVersion: 0, bootstrapMembers: [{ deviceId: input.coordinatorDeviceId || input.deviceId, publicKey: input.coordinatorPublicKey, userId: '' }] }; // NEW
    } // NEW
    /** Resume from immutable dependencies before inspecting any membership publication from the hinted coordinator. */ // NEW
    async function resolvePendingProjectAuthority(canvas) { // NEW
        if (!canvas.pendingAuthority) return; const selected = await trustedProjectEvidence(canvas.pendingAuthority, collaborationStore(canvas).proofRepository); // NEW
        Object.assign(canvas, selected); delete canvas.pendingAuthority; // NEW
        if (canvas.communityGrantId && canvas.members.some(member => member.deviceId === deviceId && member.publicKey === keys.publicKey && member.userId === canvas.pendingGrantWorker)) { canvas.pending = false; canvas.revoked = false; delete canvas.pendingGrantWorker; } // NEW
        await persist(); // NEW
    } // NEW
    /** Establish authority only from an invitation/library's pinned genesis, never from its claimed successor key. */ // CHANGE
    async function trustedProjectEvidence(input, repository) { // CHANGE
        const selected = input.coordination?.version === 2 ? await readProjectAuthority(input.coordination, { shareId: input.shareId, diagramId: input.diagramId, genesisCoordinatorPublicKey: input.genesisCoordinatorPublicKey || input.coordinatorPublicKey }, { repository }) : null; // NEW
        const value = verifyProjectAuthority(input.coordination, { shareId: input.shareId, diagramId: input.diagramId, genesisCoordinatorPublicKey: input.genesisCoordinatorPublicKey || input.coordinatorPublicKey }); // CHANGE
        if (input.coordinatorDeviceId && input.coordinatorDeviceId !== value.coordinatorDeviceId || input.coordinatorPublicKey !== value.coordinatorPublicKey || input.membershipVersion !== value.membershipVersion) throw new Error('Current project descriptor does not match its signed authority.'); // CHANGE
        let predecessorKey = input.genesisCoordinatorPublicKey || input.coordinatorPublicKey; // CHANGE
        const frames = selected ? [] : structuredClone(input.coordination.ancestry), history = frames.map(frame => { const previous = { deviceId: frame.authority.payload.deviceId, publicKey: predecessorKey, epoch: frame.authority.payload.parent.epoch, sequence: frame.authority.payload.parent.sequence }; predecessorKey = frame.transition.payload.successorPublicKey; return previous; }); // CHANGE
        return { coordinatorDeviceId: value.coordinatorDeviceId, coordinatorPublicKey: value.coordinatorPublicKey, coordinatorEpoch: value.epoch.startsWith('initial-') ? undefined : value.epoch, ...(selected ? { coordinatorAncestryRef: selected.ancestryRef } : { coordinatorAncestry: frames }), coordinatorHistory: history, members: structuredClone(value.members), retiredMembers: structuredClone(value.retiredMembers), bootstrapMembers: structuredClone(value.members), membershipVersion: value.membershipVersion, genesisCoordinatorPublicKey: input.genesisCoordinatorPublicKey || input.coordinatorPublicKey }; // CHANGE
    } // CHANGE
    // A directory listing is only a hint. Read the accepted document without
    // manufacturing an editor session or changing the window's active project.
    async function libraryMapDocument({shareId,diagramId,workerId},identityId) {
        await initialize();
        const canvas=canvasById(shareId);
        const check=()=>{
            if(options.getIdentitySession?.()?.identityId!==identityId ||
                (options.identityId && options.identityId!==identityId) ||
                canvas.diagramId!==diagramId || canvas.pending || canvas.pendingTransport ||
                canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced ||
                registry.find(row=>row.shareId===shareId)!==canvas)
                throw Error('Library map access unavailable.');
        };
        check();
        const state=await canvasState(canvas);
        const listing=await canvasListing(canvas);
        check();
        const members=state.store.users.filter(u=>u.portableIdentityId===identityId);
        if(!listing.available || !state.store.usersEnabled || members.length!==1 || members[0].id!==workerId ||
            members[0].disabled || members[0].pending || !hasCanvasAccess(state,workerId))
            throw Error('Active library membership required.');
        return state;
    }
    /** Offline maps inherit the same verified roster as shared document operations. */ // NEW
    async function mapDocument(callerId,filename) {
        await initialize();
        const canvas=registry.find(c=>samePath(c.diagramPath,filename));
        if(canvas) {
            // NEW: the document may still name this account after its device or local replica was retired.
            const assertMapReplica=()=>{
                if (canvas.revoked || canvas.localRemoved || canvas.projectRetired)
                    throw Object.assign(Error('Project map access was withdrawn.'),{revoked:true,projectId:canvas.diagramId});
            };
            assertMapReplica();
            const state=await canvasState(canvas);
            try { await authorizeAcceptedCanvas(callerId,canvas); assertMapReplica(); }
            catch(error) {
                const identity=options.getIdentitySession?.()?.identityId;
                if(identity && !state.store.users.some(u=>!u.disabled && u.portableIdentityId===identity)) {
                    error.revoked=true; error.projectId=canvas.diagramId;
                }
                throw error;
            }
            return {state,managed:true};
        }
        const state=inspectDiagram(await readBounded(filename,LIMITS.diagram));
        const retained=localCanvases.find(c=>samePath(c.diagramPath,filename));
        if(retained && !(await localCanvasListing(retained)).available ||
            !retained && state.cells.some(c=>c.node.hasAttribute(MANAGED_PROJECT_ATTR))) throw Error('Open the registered project to use offline maps.');
        return {state,managed:!!retained};
    }
    async function shareInfo(context = {}) {
        await initialize();
        let startupReason = ''; // CHANGE: looking up an unmanaged document must not start a transport.
        const retained = localCanvases.find(entry => context.diagramPath && samePath(entry.diagramPath, context.diagramPath)); // CHANGE
        if (retained) { // CHANGE
            const local = await localCanvasListing(retained); // CHANGE
            return { ok: true, ...local, assetBaseUrl: local.available ? pathToFileURL(retained.folderPath + path.sep).href : undefined }; // CHANGE
        } // CHANGE
        let canvas = registry.find(entry => context.diagramPath && samePath(entry.diagramPath, context.diagramPath));
        if (!canvas && context.diagramPath) { // NEW: recognize external renames without adopting unrelated neighboring files.
            const renamed = registry.find(entry => samePath(entry.folderPath, path.dirname(context.diagramPath)));
            if (renamed && !await exists(renamed.diagramPath) && /\.drawio$/i.test(context.diagramPath)) { // CHANGE
                const state = inspectDiagram(await readBounded(context.diagramPath, LIMITS.diagram) /* CHANGE: cap actual document bytes. */);
                if (!state.cells.some(cell => cell.node.getAttribute('trellis_history_id') === renamed.diagramId)) throw new Error('Renamed garden project has a different diagram identity.'); // CHANGE: project terminology.
                renamed.diagramPath = path.resolve(context.diagramPath);
                renamed.filename = path.basename(context.diagramPath);
                try { await start(); } catch (err) { startupReason = err.message; } // CHANGE: only a recognized managed rename needs transport configuration.
                if (runtimeReady) await configureCanvas(renamed); // CHANGE: retain local rename recognition during transport failure.
                await persist();
                canvas = renamed;
            }
        }
        if (!canvas && context.diagramPath && await exists(context.diagramPath)) { // CHANGE
            const copy = inspectDiagram(await readBounded(context.diagramPath, LIMITS.diagram)); // CHANGE
            if (copy.cells.some(cell => cell.node.hasAttribute(MANAGED_PROJECT_ATTR))) return { ok: false, managed: true, unregistered: true, editingAvailability: { available: false, reason: 'Open the registered project or restore this managed copy through Garden Projects.' }, deviceId, reason: 'This is an unregistered managed-project copy. It cannot become a standalone owner workspace.' }; // CHANGE
        } // CHANGE
        if (!canvas) return { ok: !startupReason, managed: false, deviceId, reason: startupReason || 'Create a managed garden project in Garden Projects to use sharing and Users.' }; // CHANGE
        if (!runtimeReady && !startupReason) try { await start(); } catch (err) { startupReason = err.message; } // CHANGE: managed projects retain local editing during transport failure.
        return { ok: true, managed: true, protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, projectFormat: 2, capabilities: syncCapabilities, editingAvailability: editingAvailability(canvas), deviceId: deviceId || canvas.localDeviceId, shareId: canvas.shareId, diagramId: canvas.diagramId, createdAt: canvas.createdAt, folderId: canvas.folderId, folderLabel: canvas.label, folderPath: canvas.folderPath, assetBaseUrl: pathToFileURL(canvas.folderPath + path.sep).href, diagramPath: canvas.diagramPath, coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, membershipVersion: canvas.membershipVersion || 0, reason: startupReason }; // CHANGE
    }
    async function setupCanvas(callerId, input, transaction = {}) { // CHANGE: only internal reviewed cutover may supply a durable transaction identity.
        const started = performance.now(), timing = phase => { try { options.onCreationTiming?.({ phase, elapsedMs: performance.now() - started }); } catch (_) {} }; // NEW: diagnostics never expose setup inputs.
        timing('transport-start:waiting'); // NEW
        transaction.assertCurrent?.(); // NEW: a trusted identity-scoped caller may fence stale setup before starting transport.
        if (input.protocolVersion !== undefined && !SYNC_PROTOCOL.supportedGardens.includes(input.protocolVersion)) throw new Error('Unsupported Trellis sharing protocol. Only protocol 6 shares can be created.'); // CHANGE
        await initialize(); // CHANGE
        if (input.diagramPath && localCanvases.some(entry => samePath(entry.folderPath, path.dirname(path.resolve(input.diagramPath))))) throw new Error(localOnlyReason); // CHANGE
        await start();
        timing('transport-start:ready'); // NEW
        transaction.assertCurrent?.(); const session = sessions.get(callerId); // CHANGE: recheck after asynchronous startup.
        if (!session || session.diagramId !== input.diagramId || !session.userId) throw new Error('Log in to the garden project before sharing.');
        const source = input.diagramPath ? path.resolve(input.diagramPath) : null;
        if (source && !samePath(source, session.diagramPath)) throw new Error('Garden project path does not match the open document.'); // CHANGE: project terminology.
        if (source && registry.some(entry => samePath(entry.diagramPath, source))) return shareInfo({ diagramPath: source });
        const xml = String(input.xml || (source ? await readBounded(source, LIMITS.diagram) /* CHANGE: cap actual document bytes. */ : ''));
        let state = inspectDiagram(xml); // CHANGE: explicit owner binding replaces derived user metadata.
        const localSetup = transaction.localOwner ? bindLocalOwner(state, transaction.localOwner, input.diagramId) : null; // CHANGE: only the authenticated library invokes standalone owner setup.
        if (localSetup) state = inspectDiagram(state.document.serialize()); // NEW: authorize the bound owner against the resulting document, never the stale source roster.
        if (!state.cells.some(cell => cell.node.getAttribute('trellis_history_id') === input.diagramId || cell.node.getAttribute('trellis_users_diagram_id') === input.diagramId)) throw new Error('Garden project identity does not match its saved metadata.'); // NEW
        if (!hasCanvasAccess(state, session.userId)) throw new Error('The current user has no garden project access.');
        if (source && digest(await readBounded(source, LIMITS.diagram) /* CHANGE: cap actual document bytes. */) !== digest(xml)) throw new Error('Save the garden project before moving it into sharing.');
        const shareId = safeId(transaction.shareId || makeId()); // CHANGE
        markManagedProject(state, shareId, input.diagramId); // CHANGE: exported copies preserve their managed provenance.
        const folderPath = path.join(canvasesRoot, shareId);
        const filename = path.basename(input.filename || source || 'Garden.drawio');
        if (!/\.drawio$/i.test(filename)) throw new Error('Save this garden project as an XML .drawio file before sharing.'); // CHANGE: project terminology.
        const diagramPath = path.join(folderPath, filename);
        const canvas = { contractRevision: SYNC_PROTOCOL.contractRevision, shareId, diagramId: safeId(input.diagramId), protocolVersion: input.protocolVersion || SYNC_PROTOCOL.garden, projectFormat: 2, replacesShareId: input.replacesShareId || null, localDeviceId: deviceId, folderId: SYNC_PROTOCOL.gardenFolder(shareId, input.protocolVersion || SYNC_PROTOCOL.garden), folderPath, diagramPath, filename, label: filename.replace(/\.drawio$/i, ''), coordinatorDeviceId: deviceId, coordinatorPublicKey: keys.publicKey, membershipVersion: 0, createdAt: now(), members: [{ deviceId, userId: session.userId, publicKey: keys.publicKey }], paused: false }; // CHANGE
        let registered = false;
        try {
            const existing = await fs.lstat(folderPath).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
            if (existing && (!transaction.shareId || !existing.isDirectory() || existing.isSymbolicLink())) throw new Error('Sharing destination is not an owned transaction directory.'); // CHANGE
            await fs.mkdir(folderPath, { recursive: true });
            await relocateAssets(state, source ? path.dirname(source) : input.assetBasePath || options.documentsPath, folderPath, options.privatePaths || [profile]); // CHANGE: duplicate/import snapshots reuse explicit asset relocation and installation privacy boundaries.
            let relocated = state.document.serialize(); // CHANGE: only new-format projects externalize their definition snapshots.
            await writeAtomic(diagramPath, relocated);
            timing('collaboration-initialize:waiting'); // NEW
            relocated = (await collaborationStore(canvas).initialize(relocated)).xml; await writeAtomic(diagramPath, relocated); // CHANGE
            timing('collaboration-initialize:ready'); // NEW
            const setupStore = inspectDiagram(relocated).store, owner = setupStore.users?.find(user => user.id === session.userId && user.portableIdentityId), initialWorkspace = localSetup?.workspace || (owner ? globalThis.TrellisOwnerWorkspaceCore.empty(setupStore.projectOwnership === 1 ? { projectId: input.diagramId, projectOwnership: 1 } : { projectId: input.diagramId, ownerIdentityId: owner.portableIdentityId }) : null); // CHANGE
            if (initialWorkspace) { // CHANGE
                const store = collaborationStore(canvas), operationId = 'workspace-setup-' + digest(canonical([shareId, input.diagramId, initialWorkspace])); // CHANGE
                timing('workspace-setup:waiting'); // NEW
                await store.workspaceCommand('workspace-setup:' + canvas.shareId, session.userId, { command: { kind: 'workspace.import', value: initialWorkspace }, baseRevision: null }, operationId, [await communities.endpoint()], () => { transaction.assertCurrent?.(); if (sessions.get(callerId)?.userId !== session.userId || sessions.get(callerId)?.diagramId !== session.diagramId) throw new Error('Project setup identity changed.'); }); // CHANGE: identity fencing also covers asynchronous private encryption and durable acceptance.
            } // CHANGE
            timing('workspace-setup:ready'); // NEW
            if (digest(await readBounded(diagramPath, LIMITS.diagram) /* CHANGE: cap actual document bytes. */) !== digest(relocated)) throw new Error('Garden project relocation verification failed.');
            await writeAtomic(path.join(profile, 'recovery', shareId, filename), xml);
            if (digest(await readBounded(path.join(profile, 'recovery', shareId, filename), LIMITS.diagram) /* CHANGE: cap actual document bytes. */) !== digest(xml)) throw new Error('The full sharing backup could not be verified.'); // NEW: verify the complete recovery input before retiring its source.
            transaction.assertCurrent?.(); registry.push(canvas); // CHANGE
            registered = true;
            timing('registration:waiting'); // NEW
            await persist();
            timing('registration:ready'); // NEW
            await publishMembership(canvas, canvas.members);
            timing('folder-configuration:waiting'); // NEW
            await configureCanvas(canvas);
            timing('folder-configuration:ready'); // NEW
            // Recheck the source to avoid deleting a concurrently saved external version.
            if (source) { if (digest(await readBounded(source, LIMITS.diagram) /* CHANGE: cap actual document bytes. */) !== digest(xml)) throw new Error('The source changed during sharing setup.'); await fs.unlink(source); }
            setContext(callerId, { ...session, diagramPath });
            const startup = await enableStartup();
            emit();
            return { ...(await shareInfo({ diagramPath })), xml: relocated, filename, startup };
        } catch (err) {
            if (registered) { registry = registry.filter(entry => entry !== canvas); await persist(); try { await api('config/folders/' + encodeURIComponent(canvas.folderId), 'DELETE'); } catch (_) { } }
            // Destination is exclusively this transaction's UUID directory.
            if (!registered || !source || await exists(source)) await fs.rm(folderPath, { recursive: true, force: true });
            throw err;
        }
    }
    /** Review and commit explicit re-sharing without changing retained source registrations or files. */ // CHANGE
    async function reshareCanvas(callerId, input) { // CHANGE
        await initialize(); const source = localCanvases.find(canvas => canvas.shareId === input.shareId), session = sessions.get(callerId); // CHANGE
        if (source) await projectRegistry.hydrate(source); // NEW: old local registrations are loaded only for explicit re-sharing.
        if (!source || !session || session.diagramId !== source.diagramId || !samePath(session.diagramPath, source.diagramPath)) throw new Error('Open the retained project before reviewing re-sharing.'); // CHANGE
        validateManaged(source); const xml = await readBounded(source.diagramPath, LIMITS.diagram), parsed = inspectDiagram(xml); // CHANGE
        if (!activeAdmin(parsed, session.userId)) throw new Error('A current project administrator must review re-sharing.'); // CHANGE
        const assets = await relocateAssets(inspectDiagram(xml), source.folderPath, null, options.privatePaths || [profile], true); // CHANGE
        const reviewToken = digest(canonical({ sourceShareId: source.shareId, diagramId: source.diagramId, hash: digest(xml), assets, userId: session.userId, contractRevision: SYNC_PROTOCOL.contractRevision })); // CHANGE
        if (input.operation === 'preview') return { ok: true, reviewToken, filename: source.filename, assetCount: assets.length, protocolVersion: SYNC_PROTOCOL.garden, preservesOriginal: true }; // CHANGE
        if (input.operation !== 'commit' || input.reviewToken !== reviewToken) throw new Error('The retained project or its assets changed. Review re-sharing again.'); // CHANGE
        requireSyncCapability('peerProposals'); // CHANGE: development cannot activate production collaboration through cutover.
        const filename = path.join(profile, 'reshare-intents', safeId(source.shareId) + '.json'); // CHANGE
        let intent = await readJson(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
        if (intent && (!verifyRecord(intent, keys.publicKey) || intent.payload.reviewToken !== reviewToken || intent.payload.sourceShareId !== source.shareId)) throw new Error('A different re-sharing transaction is already preserved for this project.'); // CHANGE
        if (!intent) { intent = signRecord({ kind: 'reshare-intent', deviceId, sourceShareId: source.shareId, reviewToken, shareId: makeId() }, keys.privateKey); await writeImmutable(filename, intent); } // CHANGE
        const existing = registry.find(canvas => canvas.shareId === intent.payload.shareId && canvas.replacesShareId === source.shareId); // CHANGE
        if (existing) { // CHANGE: repair registration completed before the initial membership/configuration boundary.
            if (!existing.membershipVersion) { // CHANGE
                const membership = await readJson(path.join(existing.folderPath, '.trellis/membership/000000000001.json')).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
                if (membership) { const p = membership.payload; if (!verifyRecord(membership, existing.coordinatorPublicKey) || p.shareId !== existing.shareId || p.diagramId !== existing.diagramId || p.version !== 1 || canonical(p.members) !== canonical(existing.members)) throw new Error('Interrupted re-sharing membership failed verification.'); existing.membershipVersion = 1; await persist(); } else await publishMembership(existing, existing.members); // CHANGE
            } // CHANGE
            await configureCanvas(existing); const state = await collaborationStore(existing).snapshot(); return { ...await shareInfo({ diagramPath: existing.diagramPath }), xml: state.xml, filename: existing.filename, retainedSource: true, duplicate: true }; // CHANGE
        } // CHANGE
        const result = await setupCanvas(callerId, { diagramId: source.diagramId, protocolVersion: SYNC_PROTOCOL.garden, filename: source.filename, xml, assetBasePath: source.folderPath, replacesShareId: source.shareId }, { shareId: intent.payload.shareId }); // CHANGE
        return { ...result, retainedSource: true }; // CHANGE: the old diagram, archive, assets and registration remain available.
    } // CHANGE
    async function enableStartup() {
        try { // CHANGE: honor later user opt-outs rather than re-enabling startup on every Share/Join.
            const marker = path.join(profile, 'startup-configured');
            if (await exists(marker)) return { ok: true, alreadyConfigured: true };
            if (!options.setStartup) throw new Error('Startup registration is unavailable on this desktop.');
            await options.setStartup(true);
            await writeAtomic(marker, '1');
            return { ok: true };
        }
        catch (err) { return { ok: false, reason: err.message }; }
    }
    async function publishMembership(canvas, members, lifecycle = {}, acceptedPosition = null) { // CHANGE: stream acceptance supplies its already checkpointed position without reentering the state owner.
        if (canvas.coordinatorDeviceId !== deviceId) throw new Error('Only the designated coordinator can publish membership.');
        let retiredMembers = [...(canvas.retiredMembers || [])]; const remaining = new Set(members.map(member => member.deviceId)); // CHANGE
        const removed = canvas.members.filter(member => !remaining.has(member.deviceId)); // NEW
        if (removed.length || lifecycle.identityRevocations?.length) { // CHANGE: checkpoint the accepted prefix before changing its signer set; retirement never enumerates content archives.
            let position = acceptedPosition; if (!position) { const store = collaborationStore(canvas); await store.checkpoint(); position = await store.snapshot(); } // CHANGE
            for (const member of removed) retiredMembers.push({ ...member, epoch: position.epoch, acceptedThrough: position.sequence, retiredAt: now() }); // NEW
            retiredMembers = retireLinkedMembers(retiredMembers, lifecycle.identityRevocations, position, now()); // NEW: a never-enrolled revoked device also needs a fence against reordered enrollment.
        } // NEW
        const payload = { schema: SHARE_SCHEMA, shareId: canvas.shareId, diagramId: canvas.diagramId, version: (canvas.membershipVersion || 0) + 1, coordinatorDeviceId: deviceId, members, retiredMembers, timestamp: now(), ...lifecycle }; // CHANGE
        const record = signRecord(payload, keys.privateKey);
        await writeImmutable(path.join(canvas.folderPath, '.trellis', 'membership', String(payload.version).padStart(12, '0') + '.json'), record);
        canvas.members = members;
        canvas.retiredMembers = retiredMembers; // NEW
        canvas.membershipVersion = payload.version;
        if (removed.length && !lifecycle.departure) {
            const pending = new Map((canvas.pendingRevocations || []).map(item=>[item.payload.target,item]));
            for (const {deviceId:target} of removed) {
                if (target!==deviceId) pending.set(target,signRevocation(canvas,target,payload.version,keys.privateKey));
            }
            canvas.pendingRevocations = [...pending.values()];
        }
        rememberDeparture(canvas, payload); // CHANGE
        await persist();
        if (removed.length) await roleDelivery.send(canvas, collaborationStores.get(canvas.shareId)?.heartbeatState(), removed)
            .catch(error => options.onCoordinationDiagnostic?.({ shareId: canvas.shareId, reason: error.message }));
    }
    async function createInviteBlock(callerId, input, mailOwner) { // CHANGE: only the main process can opt into the saved invitation checks for email.
        const canvas = canvasById(input.shareId);
        const session = await authorizeAcceptedCanvas(callerId, canvas);
        const state = await canvasState(canvas);
        const invite = (state.store.invites || []).find(entry => entry.id === input.inviteId && entry.status === 'pending' && entry.expiresAt > now());
        const policy = permissionSnapshot(state), at = now(); // CHANGE
        if (!invite || !permissions.canManageInvitation(policy, session.userId, invite, at)) throw new Error('Save a valid invitation before preparing its sharing block.'); // CHANGE
        const grant = permissions.validatePendingInvitation(policy, invite, at); // CHANGE: preparation and device approval use accepted sender authority.
        if (!grant.allowed) throw new Error(grant.reason); // CHANGE
        const actor = (state.store.users || []).find(user => user.id === session.userId); // NEW
        if (mailOwner && actor?.portableIdentityId && actor.portableIdentityId !== mailOwner.identityId) throw new Error('This invitation belongs to a different Trellis identity. Log out in Garden Projects and sign in with the identity for this project.'); // NEW
        if (mailOwner && (!actor || actor.disabled || !invite.codeHash || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced)) throw new Error('This saved invitation is unavailable to the active Trellis identity.'); // CHANGE
        if (!input.code || typeof input.code !== 'string') throw new Error('An invite code is required.');
        if (invite.codeHash && invite.codeHash !== inviteFingerprint(input.code, invite.codeSalt)) throw new Error('The invitation code has rotated. Prepare the current invitation instead.');
        return { ok: true, block: encodeBlock('INVITE', { schema: 2, coordination: await collaborationStore(canvas).coordinationEvidence(), protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: canvas.coordinatorDeviceId, senderDeviceId: deviceId, coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, originCoordinatorDeviceId: canvas.coordinatorHistory?.[0]?.deviceId || canvas.coordinatorDeviceId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, folderId: canvas.folderId, filename: 'Garden.drawio', label: canvas.projectName || canvas.label, senderEmail: actor?.email || '', inviteId: invite.id, email: invite.email, pendingUserId: invite.pendingUserId, code: input.code, codeHash: invite.codeHash || null, expiresAt: invite.expiresAt, membershipVersion: canvas.membershipVersion }) }; // CHANGE: preserve sender identity separately from the fixed coordinator.
    }
    /** Issue a separate device setup invitation without recreating an existing account. */
    async function createDeviceInvite(callerId, input) {
        const canvas = canvasById(input.shareId);
        const { session, state } = await requireAdmin(callerId, canvas);
        if (canvas.coordinatorDeviceId !== deviceId && !canvas.members.some(member => member.deviceId === deviceId && member.userId === session.userId)) throw new Error('The remote administrator does not match this device’s approved user.'); // NEW
        const user = (state.store.users || []).find(entry => entry.id === input.userId && !entry.disabled);
        if (!user || !user.email || !hasCanvasAccess(state, user.id, now())) throw new Error('Select an active user with an email and garden project access.'); // CHANGE: project terminology.
        const setup = signRecord({ schema: SHARE_SCHEMA, id: makeId(), shareId: canvas.shareId, diagramId: canvas.diagramId, issuerDeviceId: deviceId, actorUserId: session.userId, userId: user.id, email: user.email, expiresAt: now() + 14 * 86400000 }, keys.privateKey);
        return { ok: true, email: user.email, block: encodeBlock('INVITE', { schema: 2, coordination: await collaborationStore(canvas).coordinationEvidence(), protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: canvas.coordinatorDeviceId, senderDeviceId: deviceId, coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, originCoordinatorDeviceId: canvas.coordinatorHistory?.[0]?.deviceId || canvas.coordinatorDeviceId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, folderId: canvas.folderId, filename: 'Garden.drawio', label: canvas.projectName || canvas.label, senderEmail: (state.store.users || []).find(user => user.id === session.userId)?.email || '', inviteId: setup.payload.id, email: user.email, pendingUserId: user.id, expiresAt: setup.payload.expiresAt, membershipVersion: canvas.membershipVersion, deviceSetup: setup }) }; // CHANGE
    }
    async function joinCanvas(input) {
        requireSyncCapability('peerProposals'); // NEW: joining cannot activate incomplete follower saving.
        const invite = decodeBlock('INVITE', input.block); // CHANGE
        await start();
        if (!invite.email || (!invite.code && !invite.deviceSetup) || invite.expiresAt <= now()) throw new Error('The garden project invitation has expired or is incomplete.'); // CHANGE: project terminology.
        if (invite.folderId !== SYNC_PROTOCOL.gardenFolder(invite.shareId, invite.protocolVersion) || !invite.coordinatorPublicKey) throw new Error('Invalid garden project sharing details.'); // CHANGE: project terminology.
        if (path.basename(invite.filename || '') !== invite.filename || !/\.drawio$/i.test(invite.filename)) throw new Error('Invalid shared garden project filename.'); // CHANGE: project terminology.
        const previous = registry.find(entry => entry.shareId === invite.shareId); // CHANGE
        if (previous && (previous.projectRetired !== 'left' || !Number.isSafeInteger(invite.membershipVersion) || invite.membershipVersion < previous.membershipVersion || (previous.retiredInviteIds || []).includes(invite.inviteId) || previous.joinInvite?.inviteId === invite.inviteId)) throw new Error('This device has already joined this garden project, or the invitation predates departure. Request a fresh invitation.'); // CHANGE: project terminology.
        const folderPath = path.join(canvasesRoot, invite.shareId);
        if (await exists(folderPath)) throw new Error('The destination folder already exists. Choose recovery instead of overwriting it.');
        const canvas = { contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: invite.protocolVersion, localDeviceId: deviceId, shareId: invite.shareId, diagramId: invite.diagramId, folderId: invite.folderId, filename: invite.filename, diagramPath: path.join(folderPath, invite.filename), folderPath, label: invite.label, coordinatorDeviceId: invite.originCoordinatorDeviceId || invite.deviceId, coordinatorPublicKey: invite.genesisCoordinatorPublicKey || invite.coordinatorPublicKey, genesisCoordinatorPublicKey: invite.genesisCoordinatorPublicKey, membershipVersion: 0, createdAt: now(), pending: true, members: [{ deviceId: invite.deviceId, publicKey: invite.coordinatorPublicKey, userId: '' }], joinInvite: { inviteId: invite.inviteId, pendingUserId: invite.pendingUserId, email: invite.email, expiresAt: invite.expiresAt, codeHash: invite.codeHash || null, ...(invite.deviceSetup ? { deviceSetup: invite.deviceSetup } : {}) } }; // CHANGE
        canvas.joinMembershipVersion = invite.membershipVersion || 0; canvas.bootstrapMembers = [...canvas.members]; // NEW
        Object.assign(canvas, invite.protocolVersion >= 6 ? pendingProjectEvidence(invite) : await trustedProjectEvidence(invite)); // CHANGE: join starts at the verified current membership position, with no legacy replay fallback.
        if (previous) { canvas.rejoined = true; registry = registry.filter(entry => entry !== previous); collaborationStores.delete(previous.shareId); } // NEW
        registry.push(canvas);
        try { await persist(); } // CHANGE: commit the pending registration before configuration creates its folder.
        catch (err) { registry = registry.filter(entry => entry !== canvas); if (previous) registry.push(previous); throw err; } // CHANGE
        await configureCanvas(canvas); // CHANGE: retain durable pending progress when configuration or shutdown interrupts joining; resumeJoin retries it.
        const reply = encodeBlock('REPLY', { schema: 2, protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, shareId: invite.shareId, diagramId: invite.diagramId, deviceId, publicKey: keys.publicKey, inviteId: invite.inviteId, userId: invite.pendingUserId, email: invite.email, expiresAt: invite.expiresAt, codeHash: invite.codeHash || null, ...(invite.deviceSetup ? { deviceSetup: invite.deviceSetup } : {}) }); // CHANGE
        const startup = await enableStartup();
        emit();
        return { ok: true, reply, diagramPath: canvas.diagramPath, startup, emailDraft: { to: input.senderEmail || '', subject: 'Trellis garden project device approval', body: 'Please approve this device for the garden project invitation.\n\n' + reply } }; // CHANGE: project terminology.
    }
    /** Reconstruct the same approval reply after restart; never create a second registration. */ // NEW
    async function resumeJoin(input) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), invite = canvas.joinInvite; // NEW
        if (!invite || !input.block && invite.inviteId !== input.inviteId || canvas.revoked || canvas.projectRetired) throw new Error('This project already has a different invitation or its access was removed.'); // CHANGE
        if (input.block) { // NEW
            const renewal = decodeBlock('INVITE', input.block); // NEW
            const replacing = renewal.inviteId !== invite.inviteId; safeId(renewal.inviteId); safeId(renewal.pendingUserId); // NEW
            if (renewal.shareId !== canvas.shareId || renewal.diagramId !== canvas.diagramId || renewal.inviteId !== input.inviteId || replacing && !canvas.pending || !replacing && renewal.pendingUserId !== invite.pendingUserId || renewal.email !== invite.email || renewal.expiresAt <= now() || (renewal.genesisCoordinatorPublicKey || renewal.coordinatorPublicKey) !== (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey)) throw new Error('The renewed invitation does not match this project and recipient.'); // CHANGE
            Object.assign(invite, { inviteId: renewal.inviteId, pendingUserId: renewal.pendingUserId, expiresAt: renewal.expiresAt, codeHash: renewal.codeHash || null }); if (renewal.deviceSetup) invite.deviceSetup = renewal.deviceSetup; else delete invite.deviceSetup; // CHANGE
            if (replacing) { canvas.joinMembershipVersion = Math.max(canvas.joinMembershipVersion || 0, renewal.membershipVersion || 0); canvas.bootstrapMembers = [{ deviceId: renewal.deviceId, publicKey: renewal.coordinatorPublicKey, userId: '' }]; } // NEW: fresh pending invitations retain the trust anchor and still require a new sender approval.
            await persist(); // CHANGE
        } // NEW
        await start(); if (canvas.pending) await configureCanvas(canvas); // NEW
        const reply = encodeBlock('REPLY', { schema: 2, protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId, publicKey: keys.publicKey, inviteId: invite.inviteId, userId: invite.pendingUserId, email: invite.email, expiresAt: invite.expiresAt, codeHash: invite.codeHash || null, ...(invite.deviceSetup ? { deviceSetup: invite.deviceSetup } : {}) }); // NEW
        return { reply, diagramPath: canvas.diagramPath }; // NEW
    } // NEW
    async function requestMembership(callerId, input) { // CHANGE
        requireSyncCapability('peerProposals'); // NEW: retained request journals cannot activate incomplete peer membership processing.
        await initialize(); const canvas = canvasById(input.shareId); // CHANGE
        await start();
        const { session } = await requireAdmin(callerId, canvas);
        if (!['approve', 'remove'].includes(input.operation)) throw new Error('Unsupported membership operation.');
        const request = { id: input.requestId || makeId(), version: canvas.membershipVersion, operation: input.operation, reply: input.reply || null, targetDeviceId: input.targetDeviceId || null, ...(input.identityRequest ? { identityRequest: input.identityRequest } : {}) }; // CHANGE
        const result = await collaborationStore(canvas).submitMembership(callerId, session.userId, request); await poll(); // CHANGE: signed private intent precedes transmission; the state owner accepts advertised slots.
        return { ok: true, ...result, status: result.status === 'accepted' ? 'applied' : result.status }; // CHANGE
    }
    /** Domain validation stays beside the existing invitation/device rules; streams supply ordering and durability. */ // NEW
    async function acceptMembershipRequest(canvas, record, position) { // NEW
        const request = record.payload, state = inspectDiagram(position.xml), requestHash = digest(canonical(record)); let mutationStarted = false; // CHANGE
        try { // NEW
            if (!Number.isSafeInteger(request.version) || request.version < 1) throw new Error('Invalid membership predecessor.'); // NEW
            const filename = path.join(canvas.folderPath, '.trellis', 'membership', String(request.version + 1).padStart(12, '0') + '.json'); // NEW
            const retained = await readJson(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            if (retained?.payload.membershipRequest?.id === request.id) { // NEW
                const p = retained.payload, signer = p.coordinatorDeviceId === canvas.coordinatorDeviceId ? canvas.coordinatorPublicKey : canvas.coordinatorHistory?.find(item => item.deviceId === p.coordinatorDeviceId)?.publicKey; // NEW
                if (!verifyRecord(retained, signer) || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || p.membershipRequest.hash !== requestHash) throw new Error('Membership request ID was reused or its receipt is invalid.'); // NEW
                if (canvas.membershipVersion < p.version) throw Object.assign(new Error('Waiting for the published membership position.'), { code: 'MEMBERSHIP_PENDING' }); // NEW
                mutationStarted = true; await configureCanvas(canvas); return { status: 'accepted' }; // CHANGE: retry completes transport configuration after a publication crash.
            } // NEW
            const author = canvas.members.find(member => member.deviceId === request.deviceId); // NEW
            if (author?.userId !== request.actorUserId) throw new Error('The administrator does not match this device’s approved user.'); // CHANGE: local and remote commands use the same authenticated author binding.
            if (request.operation !== 'retire-library-devices' && !activeAdmin(state, request.actorUserId)) throw new Error('Request does not belong to an active admin on an approved device.'); // CHANGE
            if (request.version !== canvas.membershipVersion) return { status: 'conflict', code: 'MEMBERSHIP_CHANGED', reason: 'Membership changed. Refresh and resubmit this request.' }; // NEW
            let members = canvas.members.slice(), setupRecord = null, identityRevocations; // CHANGE
            if (request.operation === 'approve') { // NEW
                const reply = decodeBlock('REPLY', request.reply), invite = (state.store.invites || []).find(entry => entry.id === reply.inviteId && entry.pendingUserId === reply.userId && entry.email.toLowerCase() === reply.email.toLowerCase()); // NEW
                if (request.identityRequest) { // NEW
                    const person = verifyInvitationRequester(request.identityRequest), original = decodeBlock('REPLY', request.identityRequest.payload.reply), user = state.store.users?.find(user => user.id === reply.userId); // NEW
                    if (canonical(original) !== canonical(reply) || user?.portableIdentityId && user.portableIdentityId !== person.identityId) throw Error('The approved device reply does not belong to this project identity.'); // NEW
                    if (user?.portableIdentityId && !canvas.members.some(member => member.userId === user.id && person.attestedDevices.some(attested => attested.deviceId === member.deviceId && attested.publicKey === member.publicKey))) throw Error('The existing project identity must be cross-signed by an already approved device.'); // NEW
                } // NEW
                let valid = invite && ['pending', 'accepted'].includes(invite.status) && (invite.status !== 'pending' || invite.expiresAt > now()) && (!invite.codeHash || invite.codeHash === reply.codeHash); // NEW
                if (valid && invite.status === 'pending') { // CHANGE
                    const grant = permissions.validatePendingInvitation(permissionSnapshot(state), invite, now()); // CHANGE
                    if (!grant.allowed) throw new Error(grant.reason); // CHANGE
                } // CHANGE
                if (reply.deviceSetup) { // NEW
                    const setup = reply.deviceSetup.payload, issuer = canvas.members.find(entry => entry.deviceId === setup?.issuerDeviceId), user = (state.store.users || []).find(entry => entry.id === reply.userId && !entry.disabled); // NEW
                    valid = issuer && (issuer.deviceId === canvas.coordinatorDeviceId || issuer.userId === setup.actorUserId) && verifyRecord(reply.deviceSetup, issuer.publicKey) && activeAdmin(state, setup.actorUserId) && setup.shareId === canvas.shareId && setup.diagramId === canvas.diagramId && setup.id === reply.inviteId && setup.userId === reply.userId && setup.email === reply.email && setup.expiresAt > now() && user?.email === reply.email; // CHANGE: device-setup issuers cannot borrow another administrator's roster identity either.
                    const used = await readJson(path.join(canvas.folderPath, '.trellis', 'device-setups', safeId(reply.inviteId) + '.json')).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
                    if (used && (used.payload.requestId !== request.id || used.payload.requestHash !== requestHash)) throw new Error('This device setup invitation was already used.'); // NEW
                    setupRecord = { filename: path.join(canvas.folderPath, '.trellis', 'device-setups', safeId(reply.inviteId) + '.json'), record: signRecord({ setupId: reply.inviteId, deviceId: reply.deviceId, requestId: request.id, requestHash }, keys.privateKey) }; // NEW
                } // NEW
                if (reply.protocolVersion !== canvas.protocolVersion || reply.shareId !== canvas.shareId || reply.diagramId !== canvas.diagramId || !valid || reply.expiresAt <= now() || !hasCanvasAccess(state, reply.userId, now())) throw new Error('Invitation is mismatched, revoked, expired, or has no access.'); // NEW
                safeId(reply.deviceId); if (!reply.publicKey || members.some(entry => entry.deviceId === reply.deviceId)) throw new Error('Device already approved or reply is incomplete.'); // NEW
                if (linkedDeviceRevoked(canvas, reply.deviceId, reply.userId, state.store.users?.find(user => user.id === reply.userId)?.portableIdentityId)) throw new Error('This linked identity device was revoked.'); // NEW
                crypto.createPublicKey(reply.publicKey); members.push({ deviceId: reply.deviceId, userId: reply.userId, publicKey: reply.publicKey }); // NEW
            } else if (request.operation === 'enroll-library-device') { // CHANGE: paired-device enrollment shares the serialized membership owner and exact-ID recovery.
                safeId(request.targetDeviceId); crypto.createPublicKey(request.publicKey); // CHANGE
                const existing = members.find(member => member.deviceId === request.targetDeviceId); // CHANGE
                if (linkedDeviceRevoked(canvas, request.targetDeviceId, request.actorUserId, state.store.users?.find(user => user.id === request.actorUserId)?.portableIdentityId)) throw new Error('This linked identity device was revoked.'); // NEW
                if (existing && (existing.publicKey !== request.publicKey || existing.userId !== request.actorUserId)) throw new Error('Device enrollment conflicts with an existing identity binding.'); // CHANGE
                if (!existing) members.push({ deviceId: request.targetDeviceId, publicKey: request.publicKey, userId: request.actorUserId }); // CHANGE
            } else if (request.operation === 'retire-library-devices') { // NEW
                const retirement = linkedDeviceRetirement(canvas, state, request, now()); members = retirement.members; identityRevocations = retirement.revocations; // NEW
            } else if (request.operation === 'remove') { // CHANGE
                if (request.targetDeviceId === canvas.coordinatorDeviceId) throw new Error('Hand off coordination before removing its device.'); // NEW
                safeId(request.targetDeviceId); if (!members.some(entry => entry.deviceId === request.targetDeviceId)) throw new Error('The selected device is not a current member.'); // NEW
                members = members.filter(entry => entry.deviceId !== request.targetDeviceId); // NEW
            } else throw new Error('Unsupported membership operation.'); // NEW
            mutationStarted = true; if (setupRecord) await writeImmutable(setupRecord.filename, setupRecord.record); // CHANGE
            await publishMembership(canvas, members, { membershipRequest: { id: request.id, hash: requestHash, deviceId: request.deviceId }, ...(identityRevocations ? { identityRevocations } : {}) }, position); // CHANGE
            await configureCanvas(canvas); return { status: 'accepted' }; // NEW
        } catch (error) { // NEW
            if (mutationStarted || ['ENOENT', 'EIO', 'ENOSPC', 'EPERM', 'EBUSY', 'EACCES', 'EINTR', 'ABORT_ERR', 'MEMBERSHIP_PENDING'].includes(error.code)) throw error; // CHANGE: failures after durable publication remain retryable even when a REST failure has no filesystem code.
            return { status: 'rejected', code: 'MEMBERSHIP_REJECTED', reason: error.message }; // NEW
        } // NEW
    } // NEW
    function rememberDeparture(canvas, payload) { // CHANGE: membership records can record departure delivery, without changing coordinator authority.
        if (payload.departure) canvas.departureCommits = [...(canvas.departureCommits || []), { ...payload.departure, membershipVersion: payload.version }]; // CHANGE
    } // CHANGE
    async function applyMembership(canvas, available = new Set()) { // CHANGE
        await resolvePendingProjectAuthority(canvas); // NEW
        const dir = path.join(canvas.folderPath, '.trellis', 'membership');
        for (let applied = 0; applied < 30; applied++) { // CHANGE: routine polling follows only the next indexed membership position, with bounded catch-up work.
            const name = String((canvas.membershipVersion || 0) + 1).padStart(12, '0') + '.json'; // NEW
            const record = await readJson(path.join(dir, name)).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
            if (!record) break; // NEW: missing predecessors remain pending until transport delivers them.
            const payload = record.payload;
            if (payload.coordinatorDeviceId !== canvas.coordinatorDeviceId && (syncCapabilities.handoff || syncCapabilities.takeover)) await coordinatorController(canvas).tick(available); // NEW: a successor's membership file may arrive before the local epoch adoption; only a verified transition can change its pinned signer.
            if (!verifyRecord(record, canvas.coordinatorPublicKey) || payload.shareId !== canvas.shareId || payload.diagramId !== canvas.diagramId || payload.coordinatorDeviceId !== canvas.coordinatorDeviceId || !Array.isArray(payload.members)) throw new Error('Invalid garden project membership signature.'); // CHANGE: project terminology.
            if (Object.hasOwn(payload, 'nextCoordinator')) throw new Error('Coordinator replacement requires a verified epoch transition.'); // CHANGE: membership cannot change the pinned authority.
            if (payload.version !== canvas.membershipVersion + 1) throw new Error('Waiting for a predecessor membership record.'); // CHANGE
            if (new Set(payload.members.map(entry => entry.deviceId)).size !== payload.members.length) throw new Error('Duplicate garden project membership devices.'); // CHANGE: project terminology.
            canvas.members = payload.members;
            canvas.retiredMembers = payload.retiredMembers || []; // NEW: this cutoff is verified with the pinned coordinator key above.
            canvas.membershipVersion = payload.version;
            rememberDeparture(canvas, payload); // CHANGE
            const included = canvas.backupOnly || payload.members.some(entry => entry.deviceId === deviceId); // CHANGE: a mutually approved backup is a device attestor, never a human roster member.
            if (canvas.pending && (!included || payload.version <= (canvas.joinMembershipVersion || 0))) { await persist(); continue; } // CHANGE: historical inclusion cannot approve a fresh rejoin.
            if (!included && !canvas.departureRequestId) { canvas.paused = true; canvas.revoked = true; } // CHANGE: keep the departure receipt channel alive until acknowledged.
            else { if (canvas.pending) { canvas.revoked = false; canvas.paused = false; } canvas.pending = false; } // CHANGE
            await persist();
            await configureCanvas(canvas);
        }
    }
    /** Explicit refresh callers wait for delivery already in progress and coalesce one follow-up scan. */ // NEW
    function poll() { // NEW
        pollRequested = true; if (pollTask) return pollTask; if (!runtimeReady) return Promise.resolve(); // NEW
        const generation = lifecycleGeneration; // NEW
        pollTask = (async () => { do { pollRequested = false; await pollOnce(); } while (pollRequested && runtimeReady && !stopped && generation === lifecycleGeneration); })().finally(() => { pollTask = null; }); // NEW
        return pollTask; // NEW
    } // NEW
    /** Coalesce one lightweight daemon request; lifecycle checks reject late observations. */ // NEW
    function sampleConnections(force = false) { // CHANGE
        if (presenceTask) return presenceTask; // NEW
        if (!runtimeReady || stopped) return Promise.resolve({}); // NEW
        if (!force && connectionSnapshot?.generation === lifecycleGeneration && now() - connectionSnapshot.at < 1000) return Promise.resolve(connectionSnapshot.connections); // CHANGE
        const generation = lifecycleGeneration; // NEW
        const task = api('system/connections').then(result => { // NEW
            if (stopped || generation !== lifecycleGeneration) return {}; // NEW
            const connections = result.connections || {}; connectionSnapshot = { connections, at: now(), generation }; return connections; // NEW
        }).catch(error => { if (generation === lifecycleGeneration) connectionSnapshot = null; throw error; }).finally(() => { if (presenceTask === task) presenceTask = null; }); // NEW
        presenceTask = task; return task; // NEW
    } // NEW
    /** Technical heartbeats cannot wait behind community or Exchange domain maintenance. */ // CHANGE
    function checkCoordinators() { // CHANGE
        if (coordinationTask || !runtimeReady || stopped || stopping || identitySync?.paused || options.canStart?.() === false || !syncCapabilities.handoff && !syncCapabilities.takeover) return coordinationTask || Promise.resolve(); // CHANGE
        const generation = lifecycleGeneration; // CHANGE
        const work = registry.filter(canvas => !canvas.pending && !canvas.paused && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced && coordinatorControllers.has(canvas.shareId)); // CHANGE
        const task = Promise.allSettled([...work.map(async canvas => { // CHANGE
            try { // CHANGE
                const controller = coordinatorControllers.get(canvas.shareId); await controller.pulse(); // NEW
                await controller.advanceHandoff(new Set(Object.entries(connectionSnapshot?.connections || {}).filter(([, connection]) => connection.connected).map(([id]) => id))); // NEW
                if (!stopped && generation === lifecycleGeneration) await finishBackupWithdrawal(canvas); // NEW: verified withdrawal cannot wait behind another project's directory or inventory maintenance.
            } // CHANGE
            catch (error) { if (!stopped && generation === lifecycleGeneration) statuses.set(canvas.shareId, { ...statuses.get(canvas.shareId), state: 'unavailable', reason: error.message }); } // CHANGE
        }), ...(syncCapabilities.communities ? [communities.pulse()] : [])]).finally(() => { if (coordinationTask === task) coordinationTask = null; }); // CHANGE: community liveness shares the independent heartbeat scheduler.
        coordinationTask = task; return task; // CHANGE
    } // CHANGE
    async function pollOnce() { // CHANGE
        if (options.fieldWorker) void fieldProcessing.tick().catch(error => options.onFieldDiagnostic?.({ code: error.code || 'FIELD_PENDING' })); // NEW
        if (polling || !runtimeReady) return;
        const generation = lifecycleGeneration; // NEW
        polling = true;
        try {
            const connections = await sampleConnections(true); // CHANGE: an explicit poll must observe failures immediately.
            if (stopped || generation !== lifecycleGeneration) return; // NEW
            connectionSnapshot = { connections, at: now(), generation }; // NEW
            for (const canvas of registry) {
                if (stopped || generation !== lifecycleGeneration) return; // NEW
                if (canvas.localRemoved || canvas.projectRetired || canvas.projectFenced || canvas.revoked) continue; // CHANGE: retained registrations do not enter content maintenance.
                try {
                    const membershipVersion = canvas.membershipVersion;
                    await applyMembership(canvas, new Set(Object.entries(connections).filter(([, connection]) => connection.connected).map(([id]) => id)));
                    if (canvas.pendingRevocations?.length) {
                        // A network failure must never keep the private project folder open.
                        await configureCanvas(canvas);
                        for (const record of [...canvas.pendingRevocations]) {
                            await revocations.send(record);
                            canvas.pendingRevocations = canvas.pendingRevocations.filter(item=>item!==record);
                        }
                        await persist();
                    }
                    if (!canvas.revoked && await revocations.received(canvas)) {
                        canvas.paused = true;
                        canvas.revoked = true;
                        await persist();
                        await configureCanvas(canvas);
                    }
                    if (canvas.revoked) {
                        coordinatorControllers.get(canvas.shareId)?.cancel();
                        collaborationStores.get(canvas.shareId)?.cancelVerification();
                        verifiedRosters.delete(canvas.shareId);
                        readiness.delete(canvas.shareId);
                        statuses.set(canvas.shareId,{state:'revoked',connectedCollaborators:0,collaborators:[]});
                        emit();
                        await options.onProjectRevoked?.(canvas.diagramId);
                        continue;
                    }
                    if (await finishBackupWithdrawal(canvas)) continue;
                    await maintainCoordination(canvas).catch(error => options.onCoordinationDiagnostic?.({ shareId: canvas.shareId, reason: error.message })); // NEW: missing telemetry never disables ordinary synchronization. // NEW
                    await communities.refreshJournal(canvas).catch(error => { if (!['JOURNAL_PENDING', 'EXCHANGE_ARCHIVE_PENDING', 'COORDINATOR_HANDOFF_PENDING', 'JOURNAL_OFFLINE'].includes(error.code)) throw error; }); // NEW: journal requests are independent of accepted diagram-head changes and personal login.
                    if (!canvas.pending && !canvas.paused && !identitySync?.paused && canvas.coordinatorDeviceId !== deviceId && collaborationStore(canvas).hasExchangeKeys()) await communities.publishExchangeEndpoint({ shareId: canvas.shareId }); // CHANGE: unchanged accepted heads still publish the endpoint needed for a successor's key wrap.
                    if (!canvas.paused && !identitySync?.paused && canvas.coordinatorDeviceId === deviceId)
                        await roleDelivery.send(canvas, collaborationStores.get(canvas.shareId)?.heartbeatState())
                            .catch(error => options.onCoordinationDiagnostic?.({ shareId: canvas.shareId, reason: error.message }));
                    if (!canvas.pending && membershipVersion === canvas.membershipVersion && !await needsVerification(canvas)) { // CHANGE: changed membership requires current authority even with an unchanged content head.
                        if (syncCapabilities.backup && canvas.coordinatorDeviceId === deviceId && collaborationStore(canvas).hasCommunityBackupWork()) await communities.refreshBackups(canvas); // NEW: accepted readiness, withdrawal and role changes advance without a new document head.
                        if (syncCapabilities.handoff || syncCapabilities.takeover) await coordinatorController(canvas).tick(new Set(Object.entries(connections).filter(([, connection]) => connection.connected).map(([id]) => id))); // NEW: eligibility loss and returning successors must advance even without a new document head.
                        if (await finishBackupWithdrawal(canvas)) continue; // NEW
                        const exchangeWarning = await refreshInventoryCommitments(canvas, new Set(Object.entries(connections).filter(([, connection]) => connection.connected).map(([id]) => id))); // NEW
                        const db = await api('db/status?folder=' + encodeURIComponent(canvas.folderId)); // NEW
                        statuses.set(canvas.shareId, { state: canvas.paused ? 'paused' : db.state === 'idle' && !db.needTotalItems ? 'upToDate' : 'syncing', connectedCollaborators: null, collaborators: [], folderSequence: db.sequence, exchangeWarning }); // CHANGE
                        continue; // NEW
                    } // NEW
                    if (!canvas.pending) await prepareCanvas({ shareId: canvas.shareId }, 'background'); // NEW
                    if (!canvas.pending && (syncCapabilities.handoff || syncCapabilities.takeover)) await coordinatorController(canvas).tick(new Set(Object.entries(connections).filter(([, connection]) => connection.connected).map(([id]) => id))); // NEW
                    await projectTransport.refresh(canvas); // NEW
                    const exchangeWarning = await refreshInventoryCommitments(canvas); // CHANGE
                    const collaboration = !canvas.pending ? { ...await collaborationStore(canvas).refresh(), ...activityService(canvas).snapshot() } : null; // CHANGE: replay immutable records before reading this computer's projection.
                    const state = await exists(canvas.diagramPath) ? await canvasState(canvas) : null;
                    let historyWarning = ''; // NEW: history maintenance failures must not stop document collaboration.
                    if (state && options.historyService && !canvas.pending && !canvas.revoked) try { const maintenance = await historyTransport(canvas).maintain(); if (maintenance.errors?.length) historyWarning = maintenance.errors[0].reason; } catch (error) { historyWarning = error.message; } // NEW
                    if (state && canvas.coordinatorDeviceId === deviceId) { // CHANGE
                        const members = canvas.members.filter(member => member.deviceId === deviceId || hasCanvasAccess(state, member.userId, now()));
                        if (members.length !== canvas.members.length) { await publishMembership(canvas, members); await configureCanvas(canvas); }
                        // CHANGE: membership requests are processed by the serialized accepted-state submission owner above.
                    }
                    if (state) await communities.refresh(canvas); // CHANGE // CHANGE
                    if (await finishBackupWithdrawal(canvas)) continue;
                    await maintainCoordination(canvas).catch(error => options.onCoordinationDiagnostic?.({ shareId: canvas.shareId, reason: error.message })); // NEW: missing telemetry never disables ordinary synchronization. // CHANGE: succession observed during this poll also completes withdrawal.
                    const users = new Map();
                    if (state) for (const member of canvas.members) {
                        const user = (state.store.users || []).find(entry => entry.id === member.userId && !entry.disabled);
                        if (member.deviceId !== deviceId && user && connections[member.deviceId]?.connected) users.set(user.id, { id: user.id, name: user.name });
                    }
                    const db = await api('db/status?folder=' + encodeURIComponent(canvas.folderId));
                    if (stopped || generation !== lifecycleGeneration) return; // NEW
                    const eligibleMembers = canvas.members.filter(member => !identitySync?.revokedSyncthingIds?.includes(member.deviceId) && (!state || hasCanvasAccess(state, member.userId, now()))); // NEW
                    const seeds = canvas.paused || canvas.revoked ? 0 : await countProjectSeeds({ members: eligibleMembers, deviceId, connections, hasLocalCopy: !!state, completion: peerId => api('db/completion?folder=' + encodeURIComponent(canvas.folderId) + (peerId === deviceId ? '' : '&device=' + encodeURIComponent(peerId))) }); // NEW
                    if (stopped || generation !== lifecycleGeneration) return; // NEW
                    statuses.set(canvas.shareId, { state: canvas.revoked ? 'revoked' : canvas.pending ? 'awaitingApproval' : canvas.paused ? 'paused' : db.state === 'idle' && !db.needTotalItems ? 'upToDate' : 'syncing', folderSequence: Number.isSafeInteger(db.sequence) ? db.sequence : null, connectedCollaborators: users.size, collaborators: [...users.values()], connectedPeers: canvas.members.filter(m => m.deviceId !== deviceId && connections[m.deviceId]?.connected).length, seeds, collaboration, protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, coordinatorConnected: canvas.coordinatorDeviceId === deviceId || !!connections[canvas.coordinatorDeviceId]?.connected, historyWarning, exchangeWarning, reason: '' }); // CHANGE: folder sequence also detects assets transferred entirely between status ticks.
                } catch (err) { if (stopped || generation !== lifecycleGeneration) return; statuses.set(canvas.shareId, { state: 'unavailable', connectedCollaborators: null, reason: err.message }); } // CHANGE
            }
            if (syncCapabilities.communities && !stopped && generation === lifecycleGeneration) await communities.refreshDirectories(); // NEW: device coordination does not depend on an open personal identity.
            if (!stopped && generation === lifecycleGeneration) await exchange.refresh(); // NEW: accepted private registrations restore separately from community availability.
            emit();
        } catch (error) { connectionSnapshot = null; throw error; } finally { polling = false; } // CHANGE
    }
    async function setPaused(input) { // CHANGE
        await initialize(); // CHANGE
        if (input.shareId) canvasById(input.shareId); // CHANGE: a local-only target cannot launch a sharing daemon.
        await start();
        const targets = input.shareId ? [canvasById(input.shareId)] : registry.filter(canvas => !canvas.localRemoved && !canvas.revoked); // CHANGE: retired folders must not block Resume All for active shares and identity metadata.
        for (const canvas of targets) { if (canvas.revoked && !input.paused) throw new Error('This device has been removed from the garden project.'); canvas.paused = !!input.paused; await configureCanvas(canvas); } // CHANGE: project terminology.
        await persist();
        if (!input.shareId && identitySync) { identitySync.paused = !!input.paused; await writeAtomic(path.join(profile, 'identity-sync.json'), JSON.stringify(identitySync)); await configureMetadataFolder(); } // NEW: Pause All includes the identity catalog/events folder.
        if (!input.shareId) await metadataChannels.pause(input.paused); // NEW
        emit();
        return { ok: true };
    }
    async function setPausedForContext(callerId, input) { // NEW: renderer controls only its open canvas; tray may control all.
        await authorizeAcceptedCanvas(callerId, canvasById(input.shareId));
        return setPaused(input);
    }
    /** Native invitation recovery reads one durable outcome without depending on an editor window. */ // NEW
    async function membershipOutcome(input) { // NEW
        await initialize(); const canvas = canvasById(input.shareId), page = await collaborationStore(canvas).submissionPage({ id: safeId(input.requestId), limit: 1 }); // NEW
        const entry = page.entries.find(entry => entry.proposal?.payload.kind === 'membership' && entry.proposal.payload.id === input.requestId); // NEW
        return entry ? { id: input.requestId, status: entry.outcome?.status === 'accepted' ? 'applied' : entry.outcome?.status || 'pending', reason: entry.outcome?.reason || '' } : null; // NEW
    } // NEW
    async function listRequests(callerId, input) {
        requireSyncCapability('peerProposals'); // NEW: report the unavailable capability instead of displaying an inactive legacy queue.
        const canvas = canvasById(input.shareId);
        await authorizeAcceptedCanvas(callerId, canvas);
        const page = await collaborationStore(canvas).submissionPage({ id: input.requestId, before: input.before, limit: input.limit }), result = []; // CHANGE: exact-ID checks and explicit pages never scan a lifetime request directory.
        for (const entry of page.entries) if (entry.proposal?.payload.kind === 'membership') { const p = entry.proposal.payload; result.push({ id: p.id, operation: p.operation, status: entry.outcome?.status === 'accepted' ? 'applied' : entry.outcome?.status || 'pending', reason: entry.outcome?.reason || '' }); } // CHANGE
        const state = await canvasState(canvas); // NEW
        const eligibleUsers = (state.store.users || []).filter(user => !user.disabled && user.email && hasCanvasAccess(state, user.id, now())).map(user => ({ id: user.id, name: user.name, email: user.email })); // NEW
        return { ok: true, requests: result, nextBefore: page.nextBefore, eligibleUsers, members: canvas.members.map(member => ({ deviceId: member.deviceId, userId: member.userId })) }; // CHANGE
    }

    async function storeCropArtwork(callerId, input) {
        await initialize();
        const current = sessions.get(callerId);
        const canvas = [...registry, ...localCanvases].find(item => item.diagramId === input.diagramId &&
            current?.diagramId === item.diagramId && samePath(current.diagramPath, item.diagramPath));
        if (!canvas || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Error('Open the managed garden to save illustrations.');
        const session = await authorizeAcceptedCanvas(callerId, canvas);
        const guard = () => {
            const active = authorizeCanvas(callerId, canvas);
            if (active.userId !== session.userId || active.documentGeneration !== input.documentGeneration)
                throw Error('Reopen the garden before saving illustrations.');
        };
        guard();
        return writeCropAssets(canvas.folderPath, input.images, guard);
    }
    async function assetPath(callerId, input) {
        await initialize(); // CHANGE
        const canvas = registry.find(entry => entry.shareId === input.shareId) || localCanvases.find(entry => entry.shareId === input.shareId); // CHANGE
        if (!canvas) throw new Error('Unknown diagram assets.'); // CHANGE
        await authorizeAcceptedCanvas(callerId, canvas);
        if (localCanvases.includes(canvas) && !(await localCanvasListing(canvas)).available) throw new Error('Local diagram is unavailable.'); // CHANGE
        if (!/^assets\/[a-f0-9]{16}(?:\.[a-z0-9_-]+)?$/.test(input.relativePath || '')) throw new Error('Invalid shared asset reference.');
        const filename = await fs.realpath(path.join(canvas.folderPath, input.relativePath));
        const root = await fs.realpath(path.join(canvas.folderPath, 'assets'));
        if (!samePath(path.dirname(root), await fs.realpath(canvas.folderPath))) throw new Error('Assets are outside the registered diagram folder.'); // CHANGE
        if (path.relative(root, filename).startsWith('..') || path.isAbsolute(path.relative(root, filename)) || !(await fs.stat(filename)).isFile()) throw new Error('Shared asset is outside the managed assets directory.');
        return filename;
    }
    async function readAsset(callerId, input, image = false) { const filename = await assetPath(callerId, input); const result = await readVerifiedAsset(filename, image); await authorizeAcceptedCanvas(callerId, registry.find(entry => entry.shareId === input.shareId) || localCanvases.find(entry => entry.shareId === input.shareId)); return result; } // NEW
    /** Permit only image requests for this renderer's registered, explicitly copied assets. */
    async function isManagedAssetRequest(callerId, requestUrl) { // NEW: used only by Electron's file-request filter, not exposed over IPC.
        try {
            const filename = fileURLToPath(requestUrl);
            const session = sessions.get(callerId);
            const canvas = [...registry, ...localCanvases].find(entry => session && samePath(entry.diagramPath, session.diagramPath) && entry.diagramId === session.diagramId); // CHANGE
            if (!canvas || !samePath(path.dirname(filename), path.join(canvas.folderPath, 'assets'))) return false;
            await assetPath(callerId, { shareId: canvas.shareId, relativePath: 'assets/' + path.basename(filename) });
            return true;
        } catch (_) { return false; }
    }
    const historyTransports = new Map(); // NEW
    function historyTransport(canvas) { // NEW
        if (!options.historyService) throw new Error('Document history service is unavailable.');
        if (!historyTransports.has(canvas.shareId)) historyTransports.set(canvas.shareId, createHistoryTransport({ canvas, deviceId: deviceId || canvas.localDeviceId, keys, profile, history: options.historyService, writeImmutable, writeAtomic }));
        return historyTransports.get(canvas.shareId);
    }
    async function exportHistory(callerId, input) { // CHANGE
        const canvas = canvasById(input.shareId); await authorizeAcceptedCanvas(callerId, canvas);
        const savedXml = await readBounded(canvas.diagramPath, LIMITS.diagram) /* CHANGE: cap actual document bytes. */;
        if (digest(savedXml) !== input.savedHash) throw new Error('History does not match the saved garden project version.'); // CHANGE: project terminology.
        for (const entry of input.entries || []) if (entry.revision?.diagramHistoryId !== canvas.diagramId || !Number.isFinite(entry.revision.timestamp)) throw new Error('Invalid shared history entry.');
        return historyTransport(canvas).publish(savedXml, (input.entries || []).map(entry => safeId(entry.revision.id)));
    }
    async function importHistory(callerId, input) { // CHANGE
        const canvas = canvasById(input.shareId); await authorizeAcceptedCanvas(callerId, canvas);
        return input.archive === true ? historyTransport(canvas).importAll(input.knownIds || []) : historyTransport(canvas).maintain(); // CHANGE: polling reads current signed heads; explicit history browsing may request the archive.
    }
    async function historyStorage(callerId, input) { // NEW
        const canvas = canvasById(input.shareId); await authorizeAcceptedCanvas(callerId, canvas);
        return historyTransport(canvas).statistics();
    }
    async function recovery(callerId, input) {
        const old = canvasById(input.shareId);
        await requireAdmin(callerId, old);
        const xml = await readBounded(old.diagramPath, LIMITS.diagram) /* CHANGE: cap actual document bytes. */;
        // Retire locally first. Existing remote peers retain their old share until re-paired.
        const wasPaused = old.paused;
        old.paused = true;
        await configureCanvas(old);
        const session = sessions.get(callerId);
        sessions.set(callerId, { ...session, diagramPath: path.join(old.folderPath, 'recovery-source.drawio') });
        const source = sessions.get(callerId).diagramPath;
        await writeAtomic(source, xml);
        try { const result = await setupCanvas(callerId, { diagramPath: source, diagramId: old.diagramId, filename: old.filename, xml, protocolVersion: old.protocolVersion || SYNC_PROTOCOL.garden, replacesShareId: old.shareId }); await persist(); return result; } // CHANGE
        catch (err) { sessions.set(callerId, session); old.paused = wasPaused; await configureCanvas(old); await persist(); throw err; }
        finally { await fs.rm(source, { force: true }); }
    }
    return { fieldProcessing, registerHostedProject, acceptHostingOffer, hostedProjectStatus, retainProjectProof: (shareId, ref, source, origins, budget) => collaborationStore(canvasById(shareId)).retainProof(ref, source, origins, budget), projectProofRepository: shareId => collaborationStore(canvasById(shareId)).proofRepository, publishMemberProfile, csa, workspaceAction, exchangeRequest, exchangeRoutes, exchangeActivity, exchange, acceptExchangeReference: input => exchange.acceptReference(canvasById(input.shareId), input), exchangeSubmit, exchangeSubmissionStatus, inventoryAction, handoffCoordinators, prepareCanvas, isProjectReady, cancelVerification, activityAction, activityForCaller, onActivity: listener => { events.on('activity', listener); return () => events.off('activity', listener); }, memberConnections, communities, configureMetadataChannel: metadataChannels.configure, announceMetadataIndex: metadataChannels.announceIndex, hasBackgroundWork: () => registry.some(canvas => !canvas.localRemoved && !canvas.revoked), backgroundStatus: () => ({ state: !runtimeReady ? starting ? 'initializing' : 'unavailable' : identitySync?.paused ? 'paused' : 'syncing', reason: lastError }), initialize, start, stop, poll, setProjectNaming, projectImages, collaborationAction, libraryMapDocument, mapDocument, shareInfo, setupCanvas, reshareCanvas, createInviteBlock, createDeviceInvite, joinCanvas, resumeJoin, requestMembership, listRequests, membershipOutcome, setPaused, setPausedForContext, storeCropArtwork, assetPath, readAsset, isManagedAssetRequest, exportHistory, importHistory, historyStorage, recovery, setContext, forgetContext: id => { sessions.delete(id); for (const activity of activityServices.values()) activity.forget(id); for (const store of collaborationStores.values()) store.forget(id); }, listStatus, hasCanvases: () => registry.length > 0, onStatus: listener => { events.on('status', listener); return () => events.off('status', listener); }, savedHash: digest, listCanvases, getRegistrationIssues: () => registrationIssues.map(issue => ({ ...issue })), getTransportIdentity, configureIdentityMetadata, approveLibraryDevice, retireLibraryDevices, registerLibraryDownload, removeLibraryDownload, libraryDescriptor, libraryAccessEvidence, receiveProjectRole: roleDelivery.receive, libraryDevice, ...projectTransport }; // CHANGE: reuse the managed sharing engine for identity and community metadata.
}
