import { prepareProofInput } from './trellis-proof-input.js'; // NEW
import { projectAuthorityRecord, requiredCoordinatorExtensions } from './trellis-coordinator-policy.js'; // NEW
import { journalUncertain } from './trellis-journal.js'; // CHANGE: durable acceptance failures are never domain rejections.
import { readJson } from './trellis-input-policy.js'; // NEW
/** Incremental accepted-state collaboration; Syncthing transports signed decisions unchanged. // NEW
 * Each mutation is serialized locally. Only checkpoints/decisions/assets synchronize; // NEW
 * materialized XML and rejected proposals remain local. // NEW */
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { AsyncLocalStorage } from 'node:async_hooks'; // NEW
import { naming, withProjectName, validateProjectNameChange } from './trellis-project-naming.js'; // NEW
import { images, projectImages, withProjectImages, imageVersion } from './trellis-project-images.js'; // NEW
import { withMemberProfile } from './trellis-profile-publication.js'; // NEW
import { SYNC_PROTOCOL, digest, makeId, safeId, signRecord, inspectDiagram, hasCanvasAccess, canonical, withDiagramInspectionCache } from './trellis-share-protocol.js'; // CHANGE: reuse bounded exact-input parsing within one serialized operation.
import { diffObjects, applyChanges, revertDraftChanges, authorityFor, invitationPolicyAction, objects, logicalKey, targetsForObject, COLLABORATION_VERSION, PRESENCE_MS } from './trellis-collaboration-protocol.js'; // CHANGE
import { cloneBackupConsents } from './trellis-backup-policy.js'; // NEW
import { createCurrentStateStore } from './trellis-current-state.js'; // CHANGE: accepted state replaces historical arbitration.
import { createObjectViews } from './trellis-object-views.js'; // CHANGE
import { previewReviews } from './trellis-change-reviews.js'; // NEW
import { permissions, sharedPermissionPolicy, permissionSnapshot, validatePermissionChanges } from './trellis-permission-policy.js'; // NEW
import { reviewDraft, resolveDraft } from './trellis-draft-conflicts.js'; // NEW
import { prepareSeedTransaction, inventoryChanged } from './trellis-seed-effects.js'; // NEW
import { applyInventoryMaintenance, inventoryContext, principalAuthorized } from './trellis-inventory-commands.js'; // CHANGE
import { createReferenceSnapshots } from './trellis-reference-snapshots.js'; // NEW
import { analyzeDocument } from './trellis-analysis-worker.js'; // NEW
import { documentContentHash } from './trellis-collaboration-protocol.js'; // CHANGE
import { attestExchangeAuthority, exchangeGardenPrincipals } from './trellis-exchange-evidence.js'; // CHANGE
import { createExchangeArchive } from './trellis-exchange-archive.js'; // NEW
import { amendmentCommandIdentity } from './trellis-trade-amendment.js'; // CHANGE
import { createOwnerWorkspaces, ownerFacts, workspacePrincipal } from './trellis-owner-workspace.js'; // CHANGE
import '../../drawio/src/main/webapp/js/trellis-session-history.js'; // NEW: share conservative dependency closure with the native history guard.

/** Adapt verified object indexes to the session guard's page-qualified relationship facts. */ // NEW
function historyObjects(xml) { // NEW
    const index = objects(xml), result = new Map(); // NEW
    for (const [key, cell] of index) { // NEW
        const qualified = id => id ? JSON.stringify([cell.pageId, id]) : null; // NEW
        const normalized = globalThis.TrellisSessionHistory.normalizeObject(cell.node), hash = digest(canonical(normalized)); let dependencyHash = hash; // CHANGE
        if (cell.model.getAttribute('parent') === '0' && cell.model.getAttribute('vertex') !== '1' && Object.hasOwn(normalized.attrs, 'trellis_field_acknowledgments_json')) { delete normalized.attrs.trellis_field_acknowledgments_json; dependencyHash = digest(canonical(normalized)); } // CHANGE
        const geometry = cell.model.getElementsByTagName('mxGeometry')[0]; // CHANGE
        result.set(key, { key, hash, dependencyHash, geometry: canonical(geometry ? globalThis.TrellisSessionHistory.normalizeObject(geometry) : null), parent: qualified(cell.parent), source: qualified(cell.model.getAttribute('source')), target: qualified(cell.model.getAttribute('target')), links: globalThis.TrellisSessionHistory.linkedIds(cell.node).map(qualified), children: [] }); // CHANGE: history hashes normalize clock ordering without changing signed protocol hashes or remote-version comparisons.
    } // NEW
    for (const cell of result.values()) result.get(cell.parent)?.children.push(cell.key); // NEW
    return result; // NEW
} // NEW
let nextPolicyRevision = 0; // CHANGE: local IPC policy ordering is independent of activity observations and signed protocol records.
export function createCollaborationStore({ canvas, deviceId, keys, profile, workspaceTransport, readySuccessors, capabilities = SYNC_PROTOCOL.capabilities, now = Date.now, writeAtomic, writeImmutable, prepareXml = async xml => xml, beforeMaterialize = async () => {}, beforeCommit = () => [], inventoryAvailable = () => true, beforeAccept = () => {}, validateActor = () => {}, acceptMembership, beforeCoordinatorReady, onPublish = async () => {}, onTiming = () => {}, onVerified = () => {} }) { // CHANGE
    const operationOwner = new AsyncLocalStorage(); // NEW: private acceptance may recheck read-only local authority without reentering its own queue.
    let nextOperationId = 0, activeOperationId = 0; // NEW
    const timing = sample => { try { onTiming({ operationId: activeOperationId, ...sample }); } catch (_) {} }; // NEW: observers cannot fail a durable operation.
    const sessions = new Map(); // CHANGE
    const references = createReferenceSnapshots({ canvas, writeImmutable }); let referenceView = { snapshots: {}, unavailable: {} }; const referenceSent = new Map(); // NEW
    async function stageReferences(snapshots) { // NEW
        if (!snapshots || typeof snapshots !== 'object' || Array.isArray(snapshots)) throw new Error('Unsupported reference dependencies.'); // CHANGE
        for (const [hash, value] of Object.entries(snapshots)) { if (references.resolve(hash)) continue; if (!/^[a-f0-9]{64}$/.test(hash) || digest(globalThis.TrellisReferenceCore.canonical(value)) !== hash) throw new Error('Reference snapshot failed content verification.'); await references.publish(value); } // CHANGE: ignored retransmissions cannot replace previously verified immutable bytes.
    } // NEW
    const ownerWorkspaces = workspaceTransport ? createOwnerWorkspaces({ canvas, transport: workspaceTransport, writeImmutable, readySuccessors }) : null; // CHANGE
    const current = createCurrentStateStore({ prepareWorkspaceEffects: async (previous, changed, proposal, acceptedAt) => { if (!ownerWorkspaces && (proposal.kind === 'workspace-command' || previous.ownerWorkspaceProtocol >= 2 && proposal.kind === 'save')) throw new Error('Private owner accounting is unavailable.'); return ownerWorkspaces?.prepare(previous, changed, proposal, acceptedAt); }, canvas, deviceId, keys, profile, writeAtomic, writeImmutable, references, capabilities, acceptMembership, beforeCoordinatorReady, beforeAccept, onPublish, now, onTiming: timing, validateRemote: async (proposal, previous) => { if (!inventoryAvailable() && (proposal.kind === 'inventory-command' || proposal.kind === 'inventory-maintenance' || proposal.kind === 'save' && inventoryChanged(previous.xml, applyChanges(previous.xml, proposal.changes)))) throw Object.assign(new Error('Inventory changes await the active coordinator and community backup.'), { code: 'PEER_DEPENDENCY_PENDING' }); const targets = proposal.kind === 'change-review' && proposal.action === 'reject' ? previewReviews(previous, proposal.userId, { reviewIds: proposal.reviewIds }, now()).groups.flatMap(group => group.targets) : proposal.targets || []; const blocked = await beforeCommit({ deviceId: proposal.deviceId, userId: proposal.userId, sessionId: proposal.sessionId }, targets); if (blocked.length) throw Object.assign(new Error('Another connected editor still holds this group.'), { code: 'EDITING_BUSY' }); } }); // CHANGE: remote proposals respect the current activity lane; membership uses the same serialized owner.
    let queue = Promise.resolve(), latest = null, recoveryPaths = []; // NEW
    const views = createObjectViews({ profile, canvas, writeAtomic, now }); // NEW: private, serialized by this store's existing journal queue.
    const checkpointRetries = new Map(); // NEW: a failed private write must not republish an already accepted local edit on retry.
    let policyXml = null, policySnapshot = null, policyHash = null, policyRevision = 0, presentation = null; const policySent = new Map(), deliveredPolicies = new Map(), permissionFacts = new Map(); // CHANGE: accepted facts live only with the current project owner.
    const sessionFor = (callerId, userId) => { const key = callerId + ':' + userId; if (!sessions.has(key)) sessions.set(key, makeId()); return sessions.get(key); }; // NEW
    let pendingRefresh = null; // NEW: only adjacent refresh requests may share work.
    function serialized(operation, kind = 'action') { // CHANGE
        const queued = performance.now(), operationId = ++nextOperationId, generation = verificationGeneration; if (kind !== 'refresh') pendingRefresh = null; // CHANGE: mutations fence refresh coalescing.
        const next = queue.then(() => references.run(async () => { assertGeneration(generation); const started = performance.now(); activeOperationId = operationId; try { return await current.proofRepository.run(() => withDiagramInspectionCache(() => operationOwner.run(true, operation))); } finally { timing({ phase: 'queue', kind, waitMs: started - queued, durationMs: performance.now() - started }); activeOperationId = 0; } })); // CHANGE: cache validated XML only for this operation; current authority, dependency reads and independent mutable DOMs remain unchanged.
        queue = next.catch(() => {}); return next; // CHANGE
    } // CHANGE
    let verificationGeneration = 0; // NEW
    function assertGeneration(generation) { if (generation !== verificationGeneration) throw Object.assign(new Error('Garden verification was canceled.'), { code: 'ABORT_ERR' }); } // NEW
    /** Async preparation cannot retain an obsolete caller, document, or approval. */ // NEW
    function assertActor(actor, generation) { // NEW
        assertGeneration(generation); // NEW
        if (canvas.revoked || canvas.pending || canvas.projectRetired || canvas.projectFenced || canvas.localRemoved) throw new Error('This computer is no longer approved to edit this project.'); // NEW
        if (sessions.get(actor.callerId + ':' + actor.userId) !== actor.sessionId) throw new Error('The author changed during asynchronous preparation.'); // NEW
        validateActor(actor); // NEW
    } // NEW
    function cancelVerification() {
        if(process.env.TRELLIS_MEMBERSHIP_TRACE==='1') console.info('MEMBERSHIP',JSON.stringify({time:Date.now(),phase:'cancel',generation:verificationGeneration,operation:activeOperationId})); // NEW
        verificationGeneration++; latest = null; pendingRefresh = null; current.cancelVerification(); } // CHANGE
    let recoveryLoaded = false; // CHANGE
    /** Initialize one verified state; no historical collaboration records are consulted. */ // CHANGE
    async function initialize(xml) { const captured = await references.compact(xml); const state = await current.initialize(captured); referenceView = await references.hydrate(state.xml); onVerified(state); return state; } // CHANGE
    /** Read a small signed head and only new accepted changes; load recovery metadata once. */ // CHANGE
    async function read(options) { // CHANGE
        const generation = verificationGeneration; // NEW
        if (!recoveryLoaded) { // CHANGE
            const saved = await readJson(path.join(profile, 'recovery', canvas.shareId, 'index.json')).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // CHANGE
            if (!Array.isArray(saved)) throw new Error('Invalid private recovery index.'); // CHANGE
            recoveryPaths = saved.filter(item => item && typeof item.filename === 'string' && (/^local-[a-f0-9-]{36}\.drawio$/.test(item.filename) || item.filename === canvas.filename)).map(item => ({ ...item, recoveryPath: path.join(profile, 'recovery', canvas.shareId, item.filename) })); // CHANGE
            recoveryLoaded = true; // CHANGE
        } // CHANGE
        const verified = await current.read(options), hydrated = await references.hydrate(verified.xml); // CHANGE
        if (generation !== verificationGeneration) throw Object.assign(new Error('Garden verification was canceled.'), { code: 'ABORT_ERR' }); // NEW
        latest = verified; referenceView = hydrated; onVerified(latest); return latest; // CHANGE
    } // CHANGE
    /** Transaction staging and project repair retain document copies without editor draft sidecars. */ // CHANGE
    async function preserve(xml, reason, proposal) { // CHANGE
        const filename = 'local-' + makeId() + '.drawio', recoveryPath = path.join(profile, 'recovery', canvas.shareId, filename); // CHANGE
        await writeAtomic(recoveryPath, xml); // CHANGE
        recoveryPaths.push({ filename, recoveryPath, reason, ...(proposal ? { proposal } : {}) }); // CHANGE
        await writeAtomic(path.join(profile, 'recovery', canvas.shareId, 'index.json'), JSON.stringify(recoveryPaths)); return recoveryPath; // CHANGE
    } // CHANGE
    let projectionRecoveryPath = null; const notifiedProjectionRecoveries = new Map(); // NEW: notify each live session once, including recoveries found by background materialization.
    async function materialize(state) { // NEW
        const started = performance.now(), generation = verificationGeneration; // CHANGE
        if (canvas.localRemoved || canvas.projectRetired || canvas.projectFenced || canvas.revoked) return; // CHANGE: queued refreshes cannot recreate an ineligible projection.
        await beforeMaterialize(state.xml); // NEW: naming runs inside the same queue as every projection write.
        assertGeneration(generation); // NEW
        if (canvas.localRemoved || canvas.projectRetired || canvas.projectFenced || canvas.revoked) return; // CHANGE
        const existing = await fs.readFile(canvas.diagramPath, 'utf8').catch(err => { if (err.code === 'ENOENT') return null; throw err; }); // NEW
        const markerPath = path.join(profile, 'recovery', canvas.shareId, 'projection.json'); // NEW
        const marker = await readJson(markerPath) /* CHANGE */.catch(err => { if (err.code === 'ENOENT') return null; throw err; }); // NEW
        assertGeneration(generation); // NEW
        if (existing && existing !== state.xml && digest(existing) !== (marker?.hash || state.snapshotHash)) projectionRecoveryPath = await preserve(existing, 'External or interrupted local changes were preserved before rebuilding the project.'); // CHANGE
        assertGeneration(generation); // NEW
        if (existing !== state.xml) await writeAtomic(canvas.diagramPath, state.xml); // NEW
        const hash = digest(state.xml); // CHANGE: unchanged polling must not rewrite the recovery marker.
        assertGeneration(generation); // NEW
        if (marker?.hash !== hash) await writeAtomic(markerPath, JSON.stringify({ hash })); // CHANGE
        timing({ phase: 'materialize', durationMs: performance.now() - started, wroteProjection: existing !== state.xml, bytes: Buffer.byteLength(state.xml) }); // NEW
        return { hash }; // CHANGE: this hash describes the verified journal projection.
    } // NEW
    function refresh(options = { priority: 'background' }) { // CHANGE
        if (pendingRefresh) return pendingRefresh; // NEW: do not enqueue identical background work repeatedly.
        const task = serialized(async () => { if (pendingRefresh === task) pendingRefresh = null; const peerDiagnostics = await current.processPeers(); const previous = latest; const state = await read(options); latest = previous; await materialize(state); latest = state; return { ...publicState(state), peerDiagnostics }; }, 'refresh'); // CHANGE: new signed peer slots enter the same accepted-state owner before materialization.
        pendingRefresh = task; task.finally(() => { if (pendingRefresh === task) pendingRefresh = null; }).catch(() => {}); return task; // NEW
    } // CHANGE
    function publicState(state, sessionId, forcePolicy = false) { // CHANGE
        if (policyXml !== state.xml) { // NEW: policy is live metadata, independent of the displayed object XML.
            const parsed = inspectDiagram(state.xml), roster = parsed.store.users || [], labels = new Map(); // CHANGE
            const pageIds = new Map(parsed.document.pages.map(page => [page.doc, page.container?.getAttribute('id') || ''])); // CHANGE
            for (const cell of parsed.cells) labels.set(JSON.stringify([pageIds.get(cell.node.ownerDocument), cell.id]), cell.node.getAttribute('label') || cell.node.getAttribute('value') || cell.id); // CHANGE
            policySnapshot = sharedPermissionPolicy(parsed, permissionFacts); // CHANGE: interactive and automatic processing reuse the same accepted team and cell facts.
            const nextHash = digest(canonical(policySnapshot)); if (nextHash !== policyHash) policyRevision = ++nextPolicyRevision; policyHash = nextHash; policyXml = state.xml; // CHANGE
            presentation = { labels, names: new Map(roster.map(user => [user.id, user.name])), hash: digest(state.xml) }; // CHANGE
        }
        const identify = value => ({ ...value, name: presentation.names.get(value.userId) || 'Unknown user', requesters: value.requesters?.map(requester => ({ ...requester, name: presentation.names.get(requester.userId) || 'Unknown user' })), objectLabel: value.key === '*' ? 'project structure' : presentation.labels.get(value.key), objects: value.targets?.map(key => ({ key, label: presentation.labels.get(key) })) }); // CHANGE
        const previousPolicy = deliveredPolicies.get(sessionId); let policy = sessionId && (forcePolicy || policySent.get(sessionId) !== policyHash) ? policySnapshot : undefined, policyDelta; // CHANGE
        if (policy && previousPolicy && forcePolicy !== 'reset') { const old = new Map(previousPolicy.cells.map(cell => [cell.key, cell])), cells = policySnapshot.cells.filter(cell => canonical(old.get(cell.key) || null) !== canonical(cell)), currentKeys = new Set(policySnapshot.cells.map(cell => cell.key)); policyDelta = { plotPolicy: policySnapshot.plotPolicy, baseHash: policySent.get(sessionId), store: policySnapshot.store, teams: policySnapshot.teams, cells, removed: [...old.keys()].filter(key => !currentKeys.has(key)) }; policy = undefined; } // CHANGE: authority deltas remain bound to the exact installed policy hash.
        if (policy) policySent.set(sessionId, policyHash); // NEW
        if (policyDelta) policySent.set(sessionId, policyHash); if (policy || policyDelta) deliveredPolicies.set(sessionId, policySnapshot); // CHANGE
        const known = referenceSent.get(sessionId) || new Set(), snapshots = Object.fromEntries(Object.entries(referenceView.snapshots).filter(([hash]) => forcePolicy === 'reset' || !known.has(hash))); for (const hash of Object.keys(snapshots)) known.add(hash); referenceSent.set(sessionId, known); // CHANGE: reopening recovers a lost delivery; saves and heartbeats do not resend definitions.
        return structuredClone({ protocolVersion: canvas.protocolVersion || COLLABORATION_VERSION, projectFormat: 2, references: { snapshots, unavailable: referenceView.unavailable }, sessionId, hash: presentation.hash, reviewRevision: state.changeReviews?.revision || 0, policyHash, policyRevision, policy, policyDelta, holds: state.holds.map(identify), reservations: state.reservations.map(identify), presence: state.presence.map(identify), pending: state.pending.length, errors: state.errors, rejected: state.rejected, recoveries: recoveryPaths }); // CHANGE: shared Keep decisions invalidate review polling without changing the content hash.
    } // NEW
    /** A no-peer action still writes a signed durable proposal and succeeds locally. */ // NEW
    async function action(callerId, userId, input, assertCurrent = () => {}) { // CHANGE: native library operations fence their captured identity through acceptance.
        const actor = { callerId, userId, sessionId: sessionFor(callerId, userId) }, generation = verificationGeneration; // CHANGE: capture ownership before asynchronous preparation.
        actor.assertActive = () => { assertCurrent(); assertActor(actor, generation); }; // CHANGE: callbacks remain native and outside signed data.
        return serialized(async () => { // NEW
            actor.assertActive(); // CHANGE
            if (input.references) await stageReferences(input.references); // CHANGE: staging bytes does not authorize a pointer update.
            if (input.kind === 'portable-export') return { ok: true, xml: await references.portable(input.xml) }; // CHANGE: exports capture local draft content without submitting it.
            const cachedRead = ['changes', 'review', 'ack-refresh', 'history-state'].includes(input.kind); // NEW: these read the latest verified state; refresh preparation and every edit re-read the journal.
            let state = cachedRead && latest ? latest : await read(input.retry === true), journalChanged = false, projection, stagedRecovery; const authorityContext = { at: now() }; // CHANGE: local checks use an explicit operation time.
            try { // CHANGE: expected remote outcomes remain structured data across IPC.
            assertActor(actor, generation); // NEW
            const wireRequestHash = input.transaction ? digest(canonical({ userId, transaction: input.transaction, usersPolicyAction: !!input.usersPolicyAction, explicitRefresh: !!input.explicitRefresh })) : null; // CHANGE: retry identity is independent of an already advanced view.
            if (input.transaction) { // CHANGE: only the coordinator chooses the remembered base and derives authority and dependency targets.
                if (input.kind !== 'save' || input.transaction.version !== 1 || !Array.isArray(input.transaction.changes)) throw new Error('Unsupported object transaction.'); // CHANGE
                if (input.proposalId) { const receipt = await current.receipt(input.proposalId); if (receipt) { if (receipt.proposal.payload.userId !== userId || receipt.proposal.payload.clientRequestHash !== wireRequestHash) throw new Error('Proposal ID was reused with different contents.'); await materialize(state); if (input.explicitRefresh) await views.accepted(actor, receipt.proposal.payload.changes, state); checkpointRetries.delete(JSON.stringify([callerId, userId])); await current.acknowledge(input.proposalId); return { ok: true, duplicate: true, acceptedPosition: { epoch: receipt.epoch, sequence: receipt.sequence, hash: receipt.commitHash }, xml: input.explicitRefresh ? undefined : state.xml, objectViews: 1, collaboration: publicState(state, actor.sessionId, 'reset') }; } } // CHANGE: completed transactions never reconstruct against a newer saved base.
                const baseXml = views.get(actor)?.xml || state.xml; if (documentContentHash(baseXml) !== input.transaction.baseHash) throw new Error('The saved view changed before this transaction. Refresh its baseline and retry; your current changes remain open.'); // CHANGE
                input = { ...input, baseXml, xml: applyChanges(baseXml, input.transaction.changes) }; // CHANGE: per-object predecessor hashes and complete structure are validated here, then again at acceptance.
            } // CHANGE
            const clientRequestHash = wireRequestHash || (input.kind === 'save' && input.proposalId ? digest(canonical({ userId, baseXml: input.baseXml, xml: input.xml, claimIds: [...new Set(input.claimIds || [])].sort(), usersPolicyAction: !!input.usersPolicyAction, explicitRefresh: !!input.explicitRefresh, resolution: input.resolution || null })) : null); // CHANGE: compact retries retain their exact original intent.
            if (clientRequestHash) { // NEW
                const receipt = await current.receipt(input.proposalId); // NEW
                if (receipt) { // NEW
                    if (receipt.proposal.payload.userId !== userId || receipt.proposal.payload.clientRequestHash !== clientRequestHash) throw new Error('Proposal ID was reused with different contents.'); // NEW
                    await materialize(state); // NEW: an accepted retry may still need to finish its local projection write.
                    if (input.explicitRefresh && views.get(actor)) await views.accepted(actor, receipt.proposal.payload.changes, state, input.baseXml); checkpointRetries.delete(JSON.stringify([callerId, userId])); // CHANGE: accepted retries cannot regress newer remembered objects or pages.
                    await current.acknowledge(input.proposalId); // NEW
                    return { ok: true, duplicate: true, acceptedPosition: { epoch: receipt.epoch, sequence: receipt.sequence, hash: receipt.commitHash }, xml: input.explicitRefresh ? undefined : state.xml, objectViews: 1, collaboration: publicState(state, actor.sessionId, 'reset') }; // CHANGE: retries also carry the complete policy covering the accepted creation.
                } // NEW
            } // NEW
            if (input.kind === 'coordination-command') { // NEW
                await current.append(actor, 'coordination-command', { id: input.operationId, coordination: input.command }); // NEW
                state = await read(); return { ok: true, coordination: state.coordination, collaboration: publicState(state, actor.sessionId) }; // NEW
            } // NEW
            if (input.kind === 'checkpoint') { // NEW: main-process lifecycle callers checkpoint the same resident state used by production saves.
                await current.checkpoint(); state = await read(); // NEW
                return { ok: true, epoch: state.epoch, sequence: state.sequence, hash: state.headHash, collaboration: publicState(state, actor.sessionId) }; // NEW
            } // NEW
            if (input.kind === 'open-view' || input.kind === 'get') { // NEW: only this process owns the live local session registry.
                const active = new Set(sessions.values()), abandoned = new Map(); // NEW
                for (const hold of state.holds) if (hold.deviceId === deviceId && !active.has(hold.sessionId)) abandoned.set(hold.sessionId, hold); // NEW
                for (const hold of abandoned.values()) { await current.append(hold, 'release', {}); state = await read(); } // NEW
            } // NEW
            if (input.kind === 'discard-holds') { // CHANGE: access-loss rollback never creates a recovery snapshot.
                inspectDiagram(input.xml); inspectDiagram(input.baseXml); // CHANGE
                const discarded = revertDraftChanges(input.baseXml, input.xml, input.targets || [], input.actions || []); // CHANGE
                return { ok: true, ...discarded, collaboration: publicState(state, actor.sessionId) }; // CHANGE
            } // CHANGE
            const roster = inspectDiagram(state.xml).store; // NEW
            const actorKey = JSON.stringify([callerId, userId]), checkpoint = checkpointRetries.get(actorKey); // NEW
            if (checkpoint && ['save', 'projectName', 'projectImage', 'memberProfile'].includes(input.kind)) { // CHANGE: finish accepted metadata checkpoints before another edit.
                await views.saved(actor, checkpoint.baseXml, checkpoint.xml);
                checkpointRetries.delete(actorKey);
                if (input.baseXml === checkpoint.baseXml) input = { ...input, baseXml: checkpoint.xml };
            }
            if (input.kind === 'memberProfile') { // NEW
                const member = roster.users?.find(user => user.id === userId && user.portableIdentityId === input.identityId && !user.disabled); // NEW
                if (!member) throw new Error('The profile author is not an active linked member.'); // NEW
                const changed = withMemberProfile(state.xml, input.identityId, input.profile, input.revision, userId); // NEW
                input = { kind: 'save', baseXml: state.xml, xml: changed.xml, usersPolicyAction: true, personalProfileProtocol: 1 }; // NEW: normal acceptance still checks holds, permissions, predecessors and actor generation.
            } // NEW
            if (input.kind === 'projectImage') { // NEW
                if (!roster.users?.some(user => user.id === userId && user.admin && !user.disabled)) throw new Error('Only an active project administrator can change project images.'); // NEW
                if (!['full', 'thumbnail'].includes(input.target)) throw new Error('Choose a project image target.'); // NEW
                const accepted = projectImages(inspectDiagram(state.xml)); // NEW
                if (input.expectedVersion !== imageVersion(accepted?.[input.target])) throw new Error('This image changed. Reopen its editor before saving.'); // NEW
                const ownView = views.get(actor), baseXml = ownView?.xml || state.xml, value = projectImages(inspectDiagram(baseXml)); // NEW
                if (imageVersion(value?.[input.target]) !== input.expectedVersion) throw new Error('Refresh this project image before editing it.'); // NEW
                const changed = { ...(value || { version: 1, full: null, thumbnail: null }), [input.target]: images.photo(input.image, input.target) }; // NEW
                input = { kind: 'save', baseXml, xml: withProjectImages(baseXml, changed), explicitRefresh: !!ownView }; // NEW: the normal save owns holds, conflicts, and unsaved editor content.
            } // NEW
            if (input.kind === 'projectName') { // NEW
                if (!roster.users?.some(user => user.id === userId && user.admin && !user.disabled)) throw new Error('Only an active project administrator can change the shared project name.'); // NEW
                const ownView = views.get(actor), baseXml = ownView?.xml || state.xml; // NEW: a window's own rename follows its freshness and remembered-object boundary.
                input = { kind: 'save', baseXml, xml: withProjectName(baseXml, naming.projectName(input.name)), explicitRefresh: !!ownView }; // CHANGE
            } // NEW
            if (!roster.users?.some(u => u.id === userId && !u.disabled) && !roster.invites?.some(i => i.pendingUserId === userId && i.status === 'pending' && i.expiresAt > now())) { // CHANGE
                if (input.explicitRefresh) { // CHANGE: return only current policy when the author is no longer active.
                    return { ok: false, reason: 'Log in with an active project user.', collaboration: publicState(state, actor.sessionId, true) };
                }
                throw new Error('Log in with an active project user.');
            }
            if (input.kind === 'history-preflight') { // NEW: this read validates a proposed reversal; it cannot authorize a later save.
                const before = historyObjects(input.currentXml), after = historyObjects(input.xml), baseline = historyObjects(input.baseXml), accepted = historyObjects(state.xml); // NEW
                const guard = globalThis.TrellisSessionHistory, changed = [...new Set([...before.keys(), ...after.keys()])].filter(key => guard.fingerprint(before.get(key)) !== guard.fingerprint(after.get(key))); // NEW
                const purposes = guard.requirements(before, after, changed), required = Object.keys(purposes), expected = input.expectedObjects; // CHANGE
                const ranks = { ancestor: 0, spatial: 1, full: 2, write: 3 }, versioned = input.evidenceVersion === 2; // CHANGE
                if (input.evidenceVersion != null && !versioned) return { historyEvidenceVersion: 2, ok: false, unavailable: true, code: 'HISTORY_EVIDENCE_VERSION', reason: 'Undo/Redo dependency evidence version is unsupported.', collaboration: publicState(state, actor.sessionId) }; // CHANGE
                const invalidPurpose = key => !Object.hasOwn(ranks, input.requirements?.[key]) || Object.hasOwn(purposes, key) && ranks[input.requirements[key]] < ranks[purposes[key]]; // CHANGE
                const proof = cell => key => versioned ? guard.evidence(cell.get(key), input.requirements[key]) : guard.fingerprint(cell.get(key)); // CHANGE
                if (!expected || !Array.isArray(input.keys) || required.some(key => !input.keys.includes(key)) || input.keys.some(key => versioned && invalidPurpose(key) || !Object.prototype.hasOwnProperty.call(expected, key) || expected[key] !== proof(baseline)(key))) return { historyEvidenceVersion: 2, ok: false, code: 'HISTORY_EVIDENCE', reason: 'Undo/Redo dependency evidence is incomplete.', collaboration: publicState(state, actor.sessionId) }; // CHANGE
                const conflict = input.keys.find(key => expected[key] !== proof(accepted)(key)); // CHANGE
                if (conflict) return { historyEvidenceVersion: 2, ok: false, code: 'CONFLICT', key: conflict, properties: [versioned ? input.requirements[conflict] : 'fingerprint'], reason: 'An affected object or dependency has newer accepted changes.', collaboration: publicState(state, actor.sessionId) }; // CHANGE
                // Derive candidates from all four documents. Never trust a renderer-supplied permission flag. // NEW
                // Derive unpublished ancestry independently, including retained
                // parents. The permission core verifies the forward insertions.
                const pendingHistoryKeys = new Set();
                for (let key of changed) {
                    if (after.has(key)) continue;
                    while (before.has(key) && !pendingHistoryKeys.has(key) && !baseline.has(key) && !accepted.has(key)) {
                        pendingHistoryKeys.add(key);
                        key = before.get(key).parent;
                    }
                }
                const permission = validatePermissionChanges(input.currentXml, input.xml, userId, now(), { policy: permissionSnapshot(inspectDiagram(state.xml)), pendingHistoryKeys }); // CHANGE
                if (!permission.allowed) return { historyEvidenceVersion: 2, ok: false, code: 'PERMISSION_DENIED', key: permission.key, properties: permission.properties, reason: permission.reason, collaboration: publicState(state, actor.sessionId) }; // NEW
                const delta = diffObjects(input.currentXml, input.xml), targets = delta.targets.filter(key => key === '*' || accepted.has(key)), blocked = await beforeCommit(actor, targets); // NEW: unsaved creations reserve their existing parent rather than a nonexistent accepted child.
                if (blocked.length) return { historyEvidenceVersion: 2, ok: false, code: 'EDITING_BUSY', reason: 'Another editor holds an affected object.', collaboration: publicState(state, actor.sessionId) }; // NEW
                return { historyEvidenceVersion: 2, ok: true, targets, collaboration: publicState(state, actor.sessionId) }; // NEW
            } // NEW
            if (input.kind === 'review-preview') { // NEW: scope and inverse eligibility are derived from accepted evidence.
                const preview = previewReviews(state, userId, { reviewIds: input.reviewIds, authorUserId: input.authorUserId }, now()); // NEW
                return { ok: true, preview, collaboration: publicState(state, actor.sessionId) }; // NEW
            } // NEW
            if (input.kind === 'review-commit') { // NEW: independent groups commit separately; retries resolve their exact signed receipts.
                safeId(input.operationId); if (!['keep', 'reject'].includes(input.action) || !Array.isArray(input.reviewIds) || !input.reviewIds.length || typeof input.reason !== 'string') throw new Error('Invalid change-review request.'); // NEW
                const selection = { reviewIds: input.reviewIds }, preview = previewReviews(state, userId, selection, now()); // NEW
                const requestHash = digest(canonical({ userId, action: input.action, reviewIds: [...input.reviewIds].sort(), token: input.token, reason: input.reason })), committed = [], skipped = []; // NEW
                const batchId = 'review-batch-' + digest(canonical([userId, input.operationId])), registered = await current.receipt(batchId); // NEW
                if (registered && registered.proposal.payload.batchRequestHash !== requestHash) throw new Error('Review operation ID was reused with different contents.'); // NEW
                const prior = new Map(); // NEW
                for (const group of preview.groups) { const id = 'review-' + digest(canonical([userId, input.operationId, input.action, group.reviewIds])); const receipt = await current.receipt(id); if (receipt && receipt.proposal.payload.batchRequestHash !== requestHash) throw new Error('Review operation ID was reused with different contents.'); prior.set(group.id, { id, receipt }); } // NEW
                if (preview.token !== input.token && !registered && ![...prior.values()].some(item => item.receipt)) return { ok: false, code: 'REVIEW_CONFLICT', reason: 'The available changes changed. Review the latest preview.', preview, collaboration: publicState(state, actor.sessionId) }; // CHANGE
                if (!registered && preview.groups.some(group => input.action === 'keep' ? group.canKeep : group.eligible)) { await current.append(actor, 'change-review', { id: batchId, action: 'begin', decisionAction: input.action, reviewIds: input.reviewIds, token: input.token, reason: input.reason, batchId: input.operationId, batchRequestHash: requestHash }); state = await read(); } // NEW
                for (const group of preview.groups) { // NEW
                    const previous = prior.get(group.id); // NEW
                    if (previous.receipt) { committed.push({ id: previous.id, reviewIds: group.reviewIds, duplicate: true }); continue; } // NEW
                    assertActor(actor, generation); // NEW
                    const fresh = previewReviews(state, userId, { reviewIds: group.reviewIds }, now()), currentGroup = fresh.groups[0]; // NEW
                    const blocked = input.action === 'reject' && currentGroup.eligible ? await beforeCommit(actor, currentGroup.targets) : []; // NEW
                    if ((input.action === 'keep' ? !currentGroup.canKeep : !currentGroup.eligible) || blocked.length) { skipped.push({ reviewIds: group.reviewIds, reason: blocked.length ? 'An affected object is currently being edited.' : currentGroup.reason }); continue; } // NEW
                    try { await current.append(actor, 'change-review', { id: previous.id, action: input.action, reviewIds: group.reviewIds, token: fresh.token, reason: input.reason, batchId: input.operationId, batchRequestHash: requestHash }); committed.push({ id: previous.id, reviewIds: group.reviewIds }); } // NEW
                    catch (error) { if (!['REVIEW_CONFLICT', 'CONFLICT', 'PEER_REJECTED'].includes(error.code)) throw error; skipped.push({ reviewIds: group.reviewIds, reason: error.message }); } // NEW
                    state = await read(); // NEW
                } // NEW
                if (input.action === 'reject' && committed.length) await materialize(state); // NEW
                return { ok: true, committed, skipped, groups: (await views.action(actor, { kind: 'changes' }, state)).groups, collaboration: publicState(state, actor.sessionId, true) }; // NEW
            } // NEW
            if (input.kind === 'review-notifications') return { ok: true, notifications: (state.changeReviews?.notifications || []).filter(item => item.userId === userId), collaboration: publicState(state, actor.sessionId) }; // NEW
            if (input.kind === 'review-notification-read') { // NEW
                safeId(input.notificationId); const notice = state.changeReviews?.notifications.find(item => item.id === input.notificationId && item.userId === userId); if (!notice) throw new Error('This notification is unavailable.'); const notificationVersion = digest(canonical(notice.decisionIds)); // NEW
                await current.append(actor, 'change-review', { id: 'review-read-' + digest(canonical([userId, input.notificationId, notificationVersion])), action: 'read', notificationId: input.notificationId, notificationVersion }); state = await read(); // CHANGE: later partial batch results can become unread and be acknowledged again.
                return { ok: true, collaboration: publicState(state, actor.sessionId) }; // NEW
            } // NEW
            if (input.kind === 'draft-review') return { ok: true, review: reviewDraft(input.baseXml, input.xml, state.xml), collaboration: publicState(state, actor.sessionId) }; // NEW
            if (input.kind === 'draft-resolve') { // NEW
                const resolution = resolveDraft(input.baseXml, input.xml, state.xml, input); // NEW
                if (!resolution.ok) return { ...resolution, collaboration: publicState(state, actor.sessionId) }; // NEW
                if (input.mode === 'later') return { ok: true, resolution, collaboration: publicState(state, actor.sessionId) }; // NEW
                // CHANGE: current-session conflict resolution does not retain editor drafts. // NEW
                if (input.mode === 'accepted') { await views.saved(actor, input.baseXml, resolution.baseXml); return { ok: true, resolution, collaboration: publicState(state, actor.sessionId) }; } // NEW
                input = { kind: 'save', baseXml: state.xml, xml: resolution.xml, resolution, originalBaseXml: input.baseXml }; // NEW: all submitted content still passes ordinary claim and permission validation.
            } // NEW
            if (['open-view', 'reset-view', 'changes', 'review', 'prepare-refresh', 'ack-refresh'].includes(input.kind)) { // NEW
                const started = performance.now(), result = await views.action(actor, input, state); // NEW
                timing({ phase: input.kind, durationMs: performance.now() - started }); // NEW
                return { ok: true, ...result, objectViews: 1, collaboration: publicState(state, actor.sessionId, ['open-view', 'reset-view', 'get'].includes(input.kind) ? 'reset' : false) }; // CHANGE
            } // NEW
            if (input.kind === 'history-state') return { ok: true, xml: state.xml, collaboration: publicState(state, actor.sessionId) }; // NEW
            if (input.kind === 'archive-page') return { ok: true, ...await current.archivePage({ epoch: input.epoch, before: input.before, limit: input.limit, periodCursor: input.periodCursor }), collaboration: publicState(state, actor.sessionId) }; // NEW: archive reads remain explicit and behind the normal authenticated project boundary.
            if (input.explicitRefresh && ['claim', 'save'].includes(input.kind) && !views.get(actor)) return { ok: false, reason: 'Open or explicitly recover your remembered objects before editing.', collaboration: publicState(state, actor.sessionId) }; // NEW
            if (input.kind === 'get') { // NEW
                projection = await materialize(state); // CHANGE
                if (projection && projectionRecoveryPath && notifiedProjectionRecoveries.get(actor.sessionId) !== projectionRecoveryPath) { projection.externalRecoveryPath = projectionRecoveryPath; notifiedProjectionRecoveries.set(actor.sessionId, projectionRecoveryPath); } // NEW: a background refresh may have preserved the external write before its watcher is serviced.
            } else if (input.kind === 'view') { // NEW
                const index = objects(state.xml); const targets = [...new Set((input.objects || []).filter(k => index.has(k)).map(k => logicalKey(index, k)))]; // NEW
                const previous = state.records.filter(r => r.sessionId === actor.sessionId && r.kind === 'view').sort((a, b) => b.clock - a.clock)[0]; // NEW
                if (!previous || JSON.stringify(previous.targets) !== JSON.stringify(targets) || now() - previous.at >= PRESENCE_MS / 2) { await current.append(actor, 'view', { targets }); journalChanged = true; } // CHANGE
            } else if (input.kind === 'request') { // NEW
                const holds = state.holds.filter(h => (input.targets || []).includes(h.key) && h.sessionId !== actor.sessionId); // NEW
                if (holds.some(h => authorityFor(state.xml, h.key, userId, authorityContext) < 1)) throw new Error('You cannot request editing access to this object.'); // CHANGE
                await current.append(actor, 'request', { claimIds: [...new Set(holds.map(h => h.claimId))] }); // NEW
                journalChanged = true; // CHANGE
            } else if (input.kind === 'release') { // NEW
                await current.append(actor, 'release', input.targets === undefined ? {} : { targets: input.targets }); // CHANGE: omitted fields must stay omitted after signing and JSON serialization.
                journalChanged = true; // CHANGE
            } else if (input.kind === 'claim' || input.kind === 'save') { // NEW
                if (input.kind === 'save') { const started = performance.now(); input = { ...input, xml: await prepareXml(input.xml) }; timing({ phase: 'assets', durationMs: performance.now() - started }); } // CHANGE
                assertActor(actor, generation); // NEW
                if (input.kind === 'save') input = { ...input, xml: prepareSeedTransaction(input.baseXml, input.xml) }; // NEW: derived seed effects join the signed, held transaction.
                if (input.kind === 'save' && !inventoryAvailable() && inventoryChanged(input.baseXml, input.xml)) { // CHANGE
                    const reason = 'Inventory changes are saved locally and remain pending until coordinator contact is restored.', recoveryPath = await preserve(input.xml, reason, input.editorDrafts || []); // CHANGE
                    return { ok: false, code: 'PEER_DEPENDENCY_PENDING', submissionStatus: 'awaiting', localComplete: false, inventoryPending: true, reason, recoveryPath, collaboration: publicState(state, actor.sessionId) }; // CHANGE
                } // CHANGE
                if (input.xml) { validateActor(actor, input.xml); // CHANGE: invitation acceptance must bind the native authenticated identity.
                    const parsed = inspectDiagram(input.xml); // NEW
                    for (const cell of parsed.cells) { const raw = cell.node.getAttribute('trellis_references_json'); if (raw && !globalThis.TrellisReferenceCore.externalReference(JSON.parse(raw))) throw new Error('New-format projects require content-addressed reference snapshots.'); } // NEW
                    const previousReferences = await references.hydrate(input.baseXml); referenceView = await references.hydrate(input.xml); // NEW
                    const unavailable = new Set([...Object.keys(previousReferences.unavailable), ...Object.keys(referenceView.unavailable)]); // NEW
                    if (unavailable.size) { // NEW
                        const before = objects(input.baseXml), after = objects(input.xml), delta = diffObjects(input.baseXml, input.xml); // NEW
                        for (const change of delta.changes) { // NEW
                            if (change.key === '*') throw new Error('Restore missing reference definitions before changing project structure.'); // NEW
                            for (const index of [before, after]) for (let cell = index.get(change.key); cell; cell = index.get(JSON.stringify([cell.pageId, cell.parent]))) if (unavailable.has(cell.key)) throw new Error('Reference definitions are unavailable for this garden.'); // CHANGE: deletion and reparenting use hydration's page-qualified read-only boundary.
                        } // NEW
                    } // NEW
                } // CHANGE

                let delta; // CHANGE: full-proposal diffing already constructs its own validated object indexes.
                if (input.kind === 'claim' && !input.xml) { const index = objects(state.xml); delta = { changes: [{}], targets: [...new Set((input.targets || []).filter(k => index.has(k)).flatMap(k => targetsForObject(index, k)))] }; } // CHANGE
                else delta = await analyzeDocument('diff', { before: input.baseXml, after: input.xml }); // CHANGE: queued results remain bound to this serialized actor and accepted state.
                assertActor(actor, generation); // NEW
                if (input.kind === 'save' && delta.changes.length) { // NEW
                    const permission = validatePermissionChanges(input.baseXml, input.xml, userId, now(), { policy: permissionSnapshot(inspectDiagram(state.xml)) }); // NEW
                    if (!permission.allowed) { // CHANGE
                        const lostTargets = delta.targets.filter(key => authorityFor(state.xml, key, userId, authorityContext) < 1 && authorityFor(input.baseXml, key, userId, authorityContext) >= 1); // CHANGE
                        return { ok: false, code: lostTargets.length ? 'HOLD_LOST' : 'PERMISSION_DENIED', reason: permission.reason, ...(lostTargets.length ? { targets: lostTargets } : {}), collaboration: publicState(state, actor.sessionId) }; // CHANGE
                    } // CHANGE: reject the complete proposal before selecting independent conflict-free groups.
                } // NEW
                if (input.kind === 'save' && !input.resolution && input.baseXml !== state.xml && diffObjects(input.baseXml, state.xml).changes.length) { // CHANGE: serialization-only differences must not enter conflict resolution.
                    const review = reviewDraft(input.baseXml, input.xml, state.xml); // NEW
                    if (review.groups.some(group => group.conflict) && !review.canApplyNonConflicting) { return { ok: false, code: 'CONFLICT', staleView: !!input.explicitRefresh, reason: 'The object changed; review conflicting changes before applying them.', review, collaboration: publicState(state, actor.sessionId) }; } // NEW
                    if (review.groups.some(group => group.conflict || group.alreadyApplied)) { // NEW
                        const originalBaseXml = input.baseXml, resolution = resolveDraft(input.baseXml, input.xml, state.xml, { token: review.token, mode: 'non-conflicting' }); // NEW
                        // CHANGE: unresolved groups remain only in the current renderer session. // NEW
                        input = { ...input, baseXml: state.xml, xml: resolution.xml, resolution, originalBaseXml: originalBaseXml, explicitRefresh: false }; delta = diffObjects(input.baseXml, input.xml); // NEW
                    } // NEW
                } // NEW
                if (input.kind === 'save' && delta.changes.length) { const blocked = await beforeCommit(actor, delta.targets); if (blocked.length) { return { ok: false, code: 'EDITING_BUSY', reason: 'Another connected user is editing this object. Your changes remain open in this session.', blocked, collaboration: publicState(state, actor.sessionId) }; } } // NEW
                assertActor(actor, generation); // NEW
                const view = input.explicitRefresh && views.get(actor); // NEW
                const missing = input.kind === 'save' && Array.isArray(input.claimIds) ? delta.targets.filter(key => !state.holds.some(h => h.key === key && h.sessionId === actor.sessionId && input.claimIds.includes(h.claimId))) : []; // NEW
                const denied = delta.targets.filter(key => authorityFor(state.xml, key, userId, authorityContext) < 1); // NEW
                if (input.kind === 'save' && delta.changes.length && missing.length) { // NEW
                    const reason = 'The editing hold expired or was replaced. Discard its affected unsaved actions before saving.'; // CHANGE
                    return { ok: false, code: 'HOLD_LOST', targets: missing, reason, xml: input.explicitRefresh ? undefined : state.xml, collaboration: publicState(state, actor.sessionId) }; // CHANGE
                } // NEW
                if (view && delta.changes.length) { // NEW: stale views cannot acquire holds or publish reversions, even through a delayed form.
                    const pending = views.pending(actor, state); // CHANGE
                    const intersects = group => group.targets.includes('*') || delta.targets.includes('*') || group.targets.some(key => delta.targets.includes(key)); // NEW
                    if (pending.some(intersects)) return { ok: false, staleView: true, reason: 'Refresh this object and its related changes before editing. Unapplied dialog entries were discarded.', collaboration: publicState(state, actor.sessionId) }; // NEW
                } // NEW
                if (input.kind === 'claim' && !delta.targets.length && (!input.xml || delta.changes.length)) throw new Error('Select the object to edit first.'); // CHANGE: a supplied document with no net content change needs no hold; rejecting it would roll back a completed Undo batch.
                if (delta.changes.length) { // NEW
                    if (input.xml) validateProjectNameChange(input.baseXml, input.xml, userId, state.xml); // CHANGE: target-only claims contain no naming edit to validate.
                    const blocked = state.holds.filter(h => (delta.targets.includes(h.key) || h.key === '*' || delta.targets.includes('*')) && h.sessionId !== actor.sessionId); // NEW
                    const reserved = state.reservations.filter(h => delta.targets.includes(h.key) && h.sessionId !== actor.sessionId); // NEW
                    if (blocked.length || reserved.length) { // NEW
                        const reason = 'Another user is editing or has the next editing turn. The entire action was rejected.'; // NEW
                        return { ok: false, reason, blocked, xml: state.xml, collaboration: publicState(state, actor.sessionId) }; // NEW
                    } // NEW
                    const stale = input.kind === 'save' && Array.isArray(input.claimIds) && delta.targets.some(key => !state.holds.some(h => h.key === key && h.sessionId === actor.sessionId && input.claimIds.includes(h.claimId))); // NEW
                    const usersAction = !!input.usersPolicyAction || state.records.some(r => r.kind === 'claim' && r.sessionId === actor.sessionId && r.deviceId === deviceId && r.usersPolicyAction && state.holds.some(h => h.claimId === r.id)); // NEW
                    let accountSetup = false; if (usersAction && input.xml) try { accountSetup = invitationPolicyAction(state.xml, applyChanges(state.xml, delta.changes), userId, now(), delta.targets); } catch (_) {} // NEW: reuse the signed Users bootstrap after validating its saved invitation transition.
                    if (stale || !accountSetup && delta.targets.some(k => authorityFor(state.xml, k, userId, authorityContext) < 1)) { // CHANGE
                        const reason = stale ? 'This draft belongs to an expired or replaced editing hold. Begin a new edit before applying it.' : 'This edit includes an object you can no longer manage.'; // NEW
                        return { ok: false, code: 'HOLD_LOST', targets: stale ? delta.targets : denied, reason, xml: state.xml, collaboration: publicState(state, actor.sessionId) }; // CHANGE
                    } // NEW
                    let holds = state.holds.filter(h => delta.targets.includes(h.key) && h.sessionId === actor.sessionId); // NEW
                    if (input.kind === 'claim' && delta.targets.some(k => !holds.some(h => h.key === k))) { // CHANGE: saves acquire transient holds atomically with their accepted content.
                        await current.append(actor, 'claim', { targets: delta.targets, holdPolicy: 'request', ...(accountSetup ? { usersPolicyAction: true, policyChanges: delta.changes } : {}) }); state = await read(); // CHANGE
                        holds = state.holds.filter(h => delta.targets.includes(h.key) && h.sessionId === actor.sessionId); // NEW
                        if (delta.targets.some(key => !holds.some(h => h.key === key))) { // NEW
                            const reason = 'A concurrent editing claim has priority. Your entire action was rejected.'; // NEW
                            return { ok: false, reason, xml: state.xml, collaboration: publicState(state, actor.sessionId) }; // NEW
                        } // NEW
                    } else if (input.kind === 'claim') { await current.append(actor, 'activity', { targets: delta.targets, claimIds: [...new Set(holds.map(h => h.claimId))] }); journalChanged = true; } // CHANGE: activity renews a hold without publishing private form fields.
                    if (input.kind === 'save') { // NEW
                        const id = input.proposalId || makeId(); // CHANGE
                        stagedRecovery = await preserve(input.xml, 'Submitted work retained until acceptance and local save completion.', { id, userId, requestHash: clientRequestHash }); // CHANGE: the indexed ID resolves the original signed private proposal after interruption.
                        assertActor(actor, generation); // NEW: retaining a draft never authorizes publication after its caller changes.
                        const edit = await current.append(actor, 'save', { id, targets: delta.targets, changes: delta.changes, ...(clientRequestHash ? { clientRequestHash } : {}), ...(accountSetup ? { usersPolicyAction: true } : {}), ...(input.personalProfileProtocol === 1 ? { personalProfileProtocol: 1 } : {}) }); // CHANGE
                        state = await read(); const rejection = state.rejected.find(r => r.id === edit.id); // NEW
                        if (rejection) { const ended = delta.targets.filter(key => !state.holds.some(hold => hold.key === key && hold.sessionId === actor.sessionId)); return { ok: false, ...rejection, ...(ended.length ? { code: 'HOLD_LOST', targets: ended } : {}), recoveryPath: stagedRecovery, xml: state.xml, collaboration: publicState(state, actor.sessionId) }; } // CHANGE
                        if (!await current.receipt(edit.id)) throw new Error('Changes are preserved locally but are waiting for missing predecessor records.'); // CHANGE: a peer acceptance remains valid after a later edit supersedes its current attribution.
                    } // NEW
                } // NEW
            } else throw new Error('Unsupported collaboration action.'); // NEW
            if (journalChanged) state = await read(); // CHANGE: claim/edit writes already refreshed state; read-only actions need one replay.
            if (input.kind === 'save' && input.explicitRefresh && views.get(actor)) checkpointRetries.set(actorKey, { baseXml: input.baseXml, xml: input.xml }); // NEW: projection-write failure must also leave an idempotent accepted-save retry.
            if (input.kind === 'save') await materialize(state); // NEW: even a no-op save must refresh the durable local projection.
            if (input.kind === 'save' && input.explicitRefresh && views.get(actor)) { // CHANGE
                await views.saved(actor, input.baseXml, input.xml);
                checkpointRetries.delete(actorKey);
            }
            if (input.resolution && views.get(actor)) await views.saved(actor, input.originalBaseXml, input.resolution.baseXml); // NEW
            if (stagedRecovery) { // NEW: remove only this successful proposal's staging copy; retained older recovery data is untouched.
                const proposal = recoveryPaths.find(item => item.recoveryPath === stagedRecovery)?.proposal; // NEW
                if (proposal) await current.acknowledge(proposal.id); // NEW: clear pending intent only after accepted projection/view persistence finishes.
                const retained = recoveryPaths.filter(item => item.recoveryPath !== stagedRecovery); // NEW
                await writeAtomic(path.join(profile, 'recovery', canvas.shareId, 'index.json'), JSON.stringify(retained)); // NEW
                recoveryPaths = retained; await fs.unlink(stagedRecovery); // NEW
            } // NEW
            return { ok: true, ...(input.kind === 'save' ? { submissionStatus: 'accepted', localComplete: true } : {}), ...(input.kind === 'get' ? { acceptedPosition: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash } } : {}), projection, resolution: input.resolution, xml: input.explicitRefresh ? undefined : state.xml, objectViews: 1, collaboration: publicState(state, actor.sessionId, input.kind === 'get' ? 'reset' : input.kind === 'save') }; // CHANGE: bind trusted read consumers to the exact accepted revision.
            } catch (error) { // CHANGE
                if (!['CONFLICT', 'PEER_REJECTED', 'PEER_PENDING', 'PEER_DEPENDENCY_PENDING'].includes(error.code)) throw error; // CHANGE: unexpected storage and programming failures are not terminal domain outcomes.
                state = await read(); // CHANGE: review uses the newly verified coordinator position.
                const recoveryPath = stagedRecovery; // CHANGE: only submitted transactions retain a staging copy.
                const submissionStatus = error.code === 'CONFLICT' ? 'conflict' : error.code === 'PEER_REJECTED' ? 'rejected' : 'awaiting'; // CHANGE
                const review = submissionStatus === 'conflict' && input.baseXml && input.xml ? reviewDraft(input.baseXml, input.xml, state.xml) : undefined; // CHANGE
                return { ok: false, code: error.code, submissionStatus, localComplete: false, reason: error.message, recoveryPath, ...(review ? { review } : {}), collaboration: publicState(state, actor.sessionId) }; // CHANGE
            } // CHANGE
        }); // NEW
    } // NEW
    /** Remove ownership immediately, then release the captured generation without touching a replacement session. */ // NEW
    function forget(callerId) { // NEW
        views.forget(callerId); // NEW
        for (const key of checkpointRetries.keys()) if (JSON.parse(key)[0] === callerId) checkpointRetries.delete(key); // NEW: a reopened window must not replay a previous window's outstanding private write.
        for (const [key, sessionId] of [...sessions]) if (key.startsWith(callerId + ':')) { // NEW
            const actor = { userId: key.slice(String(callerId).length + 1), sessionId }; sessions.delete(key); policySent.delete(sessionId); deliveredPolicies.delete(sessionId); referenceSent.delete(sessionId); notifiedProjectionRecoveries.delete(sessionId); // NEW
            if (actor.userId) serialized(async () => { const state = await read(); if ([...state.holds.flatMap(hold => [hold, ...hold.requesters]), ...state.presence].some(value => value.userId === actor.userId && value.sessionId === actor.sessionId && value.deviceId === deviceId)) await current.append(actor, 'release', {}); }).catch(() => {}); // CHANGE: closing an unauthenticated or hold-free session must not occupy a durable peer slot.
        } // NEW
    } // NEW
    /** Main-process typed commands never acquire long-lived editor holds or accept renderer-authored accounting. */ // NEW
    async function inventoryCommand(callerId, userId, command, operationId) { // NEW
        const inventory = structuredClone(command), actor = { callerId, userId, sessionId: sessionFor(callerId, userId) }, generation = verificationGeneration; // NEW
        actor.assertActive = () => assertActor(actor, generation); // NEW
        return serialized(async () => { // NEW
            await read(); actor.assertActive(); // NEW
            if (!inventoryAvailable()) throw Object.assign(new Error('Inventory changes await coordinator contact.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
            await current.append(actor, 'inventory-command', { id: operationId, inventory }); // NEW
            const state = await read(); await materialize(state); latest = state; onVerified(state); // NEW
            return { state, receipt: await current.signedReceipt(operationId) }; // NEW
        }, 'inventory-command'); // NEW
    } // NEW
    /** Reuse the original encrypted member intake across lost replies and reopened application sessions. */ // NEW
    async function exchangeSubmission(callerId, userId, submission, operationId, assertAvailable = () => {}) { // NEW
        const captured = structuredClone(submission), actor = { callerId, userId, sessionId: sessionFor(callerId, userId) }, generation = verificationGeneration; // NEW
        actor.assertActive = () => { assertActor(actor, generation); assertAvailable(); }; // NEW
        return serialized(async () => { // NEW
            await read(); actor.assertActive(); const accepted = await current.signedReceipt(operationId), original = accepted?.payload.proposal || await current.pendingProposal(operationId); // NEW
            if (original) { // NEW
                const p = original.payload, intent = value => ({ agreementId: value.agreementId, garden: value.garden, intentHash: value.intentHash }); // NEW
                if (p.kind !== 'exchange-submission' || p.userId !== userId || p.deviceId !== deviceId || canonical(intent(p.submission)) !== canonical(intent(captured))) throw new Error('Private submission ID was reused with a different author or intent.'); // NEW
            } // NEW
            await current.append(actor, 'exchange-submission', { id: operationId, submission: original?.payload.submission || captured }); // NEW
            const state = await read(); latest = state; onVerified(state); // NEW
            return { state, receipt: await current.signedReceipt(operationId) }; // NEW
        }, 'exchange-submission'); // NEW
    } // NEW
    async function finishExchangeSubmission(deliveryId, assertAvailable) { // CHANGE
        return serialized(async () => { // CHANGE
            const state = await read(); assertAvailable(); // CHANGE
            if (!state.exchangeSubmissions?.[deliveryId]) return; // CHANGE
            const id = 'exchange-intake-complete-' + digest(deliveryId); // CHANGE
            await current.append({ userId: 'coordination', sessionId: 'exchange-intake', assertActive: assertAvailable }, 'exchange-submission-complete', { id, deliveryId }); // CHANGE
            latest = await read(); onVerified(latest); // CHANGE
        }, 'exchange-submission-complete'); // CHANGE
    } // CHANGE
    /** Owner reads use accepted ciphertext only, then recheck the same live caller after decryption. */ // CHANGE
    async function workspaceRead(callerId, userId, assertAvailable = () => {}, includeAddress = false) { // CHANGE
        const actor = { callerId, userId, sessionId: sessionFor(callerId, userId) }, generation = verificationGeneration; // CHANGE
        return serialized(async () => { // CHANGE
            if (!ownerWorkspaces) throw new Error('Private owner accounting is unavailable.'); // CHANGE
            const state = await read(); assertActor(actor, generation);
            if (includeAddress && state.ownerWorkspaceProtocol === 3) {
                const parsed = inspectDiagram(state.xml);
                const member = parsed.store.users.find(user => user.id === userId && !user.disabled);
                if (member && !member.admin && hasCanvasAccess(parsed, userId) && canvas.members.some(m => m.deviceId === deviceId && m.userId === userId)) {
                    assertAvailable();
                    return { farm: state.exchangeRecords?.['farm-settings']?.farm || null, sourceXml: state.xml };
                }
            }
            const principal = workspacePrincipal(state, canvas, userId, deviceId); // CHANGE
            assertAvailable(); const result = await ownerWorkspaces.read(state, principal.scope, canvas.coordinatorDeviceId !== deviceId); assertActor(actor, generation); assertAvailable(); workspacePrincipal(state, canvas, userId, deviceId); // CHANGE
            const address = includeAddress && principal.user.admin ? await ownerWorkspaces.farmAddress(state, principal, deviceId) : undefined;
            assertActor(actor, generation); assertAvailable();
            return { ...result, ...(address !== undefined ? { address } : {}), farm: state.exchangeRecords?.['farm-settings']?.farm || null, publicProcurement: globalThis.TrellisProcurementCore.projectView(state.exchangeRecords), owner: principal.scope, sourceXml: state.xml, acceptedPosition: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash } }; // CHANGE: clear catalogue projections accompany only this caller's private owner account.
        }, 'workspace-read'); // CHANGE
    } // CHANGE
    /** Signed private commands keep their original envelope and logical identity through unknown outcomes. */ // CHANGE
    async function workspaceCommand(callerId, userId, input, operationId, recipients, assertAvailable = () => {}) { // CHANGE
        const actor = { callerId, userId, sessionId: sessionFor(callerId, userId) }, generation = verificationGeneration, captured = structuredClone(input); // CHANGE
        actor.assertActive = () => { assertActor(actor, generation); assertAvailable(); }; // CHANGE
        return serialized(async () => { // CHANGE
            if (!ownerWorkspaces || !workspaceTransport) throw new Error('Private owner accounting is unavailable.'); // CHANGE
            const state = await read(); actor.assertActive(); const principal = workspacePrincipal(state, canvas, userId, deviceId); // CHANGE
            const intent = { version: 2, scope: principal.scope, command: captured.command, baseRevision: captured.baseRevision }, intentHash = digest(canonical(intent)); // CHANGE
            const accepted = await current.signedReceipt(operationId), original = accepted?.payload.proposal || await current.pendingProposal(operationId); // CHANGE
            if (original && (original.payload.kind !== 'workspace-command' || original.payload.userId !== userId || original.payload.deviceId !== deviceId || original.payload.workspace?.intentHash !== intentHash || (original.payload.submission?.intentHash || null) !== (captured.submission?.intentHash || null))) throw new Error('Owner operation ID was reused with different contents or author.'); // CHANGE
            if (!accepted) { // CHANGE
                const own = await workspaceTransport.endpoint(), delivery = [...new Map([...recipients, own].map(endpoint => [endpoint.payload.deviceId, endpoint])).values()]; // CHANGE: the submitting device can resolve its own private command without receiving the coordinator vault.
                const workspace = original?.payload.workspace || { scope: principal.scope, intentHash, ...(captured.command.kind === 'seed-request.withdraw' ? { withdrawal: { deliveryId: captured.command.deliveryId } } : {}), envelope: await workspaceTransport.seal(intent, delivery, 'workspace-intent-' + canvas.shareId) }; actor.assertActive(); // CHANGE
                try { await current.append(actor, 'workspace-command', { id: operationId, workspace, ...(captured.submission ? { submission: original?.payload.submission || captured.submission } : {}) }); } // CHANGE
                catch (error) { // CHANGE
                    if (captured.submission && ['EXCHANGE_WANTED_CAPACITY', 'EXCHANGE_COMMAND_REJECTED', 'OWNER_WORKSPACE_REJECTED', 'PEER_REJECTED'].includes(error.code)) await current.rejectSeedRequest(operationId, error); // CHANGE
                    throw error; // CHANGE
                } // CHANGE // CHANGE
            } // CHANGE
            const next = await read(); latest = next; onVerified(next); actor.assertActive(); // CHANGE
            const receipt = accepted || await current.signedReceipt(operationId); await current.acknowledge(operationId); // CHANGE: pending intent is bounded; the original signed command remains in its receipt and indexed encrypted outcome.
            return { state: 'accepted', receipt }; // CHANGE
        }, 'workspace-command'); // CHANGE
    } // CHANGE
    /** Chat headers share the accepted source queue; private bodies remain participant-encrypted. */ // NEW
    /** Processing and rendering happen outside this queue; only exact accepted results enter the commit owner. */ // NEW
    async function commitFieldResult(operationId, field, assertAvailable = () => {}) { // NEW
        const captured = structuredClone(field), generation = verificationGeneration; // NEW
        return serialized(async () => { // NEW
            const previous = await read(); assertGeneration(generation); assertAvailable(); // NEW
            const receipt = await current.signedReceipt(operationId); if (receipt) return { state: previous, receipt, duplicate: true }; // NEW
            if (canvas.coordinatorDeviceId !== deviceId) throw Object.assign(new Error('The current project coordinator must commit field work.'), { code: 'COORDINATOR_REQUIRED' }); // NEW
            if (captured.acceptedHash !== digest(previous.xml)) throw Object.assign(new Error('The accepted project changed during field processing. Retry the original operations.'), { code: 'FIELD_STALE' }); // NEW
            const pending = await current.pendingProposal(operationId); if (pending && pending.payload.kind !== 'field-transaction') throw Error('Field operation identifier collision.'); // NEW
            await current.append({ userId: 'coordination', sessionId: 'field-processing', assertActive: () => { assertGeneration(generation); assertAvailable(); } }, 'field-transaction', { id: operationId, field: pending?.payload.field || captured }); // NEW
            const state = await read(); await materialize(state); latest = state; onVerified(state); // NEW
            return { state, receipt: await current.signedReceipt(operationId) }; // NEW
        }, 'field-processing'); // NEW
    } // NEW
    async function commitMemberMessage(operationId, prepare, assertAvailable) { // NEW
        const generation = verificationGeneration;
        return serialized(async () => {
            const previous = await read(); assertAvailable();
            const receipt = await current.signedReceipt(operationId);
            if (receipt) return { state: previous, receipt };
            const pending = await current.pendingProposal(operationId);
            if (pending && pending.payload.kind !== 'member-message-record') throw new Error('Message operation ID collision.');
            const memberMessage = pending?.payload.memberMessage || await prepare(structuredClone(previous));
            assertGeneration(generation); assertAvailable();
            if (memberMessage.duplicate) return { state: previous };
            await current.append({ userId: 'coordination', sessionId: 'member-messages', assertActive: () => { assertGeneration(generation); assertAvailable(); } }, 'member-message-record', { id: operationId, memberMessage });
            const state = await read(); latest = state; onVerified(state);
            return { state, receipt: await current.signedReceipt(operationId) };
        }, 'member-messages');
    } // NEW
    /** Accept journal roots through the existing serialized project decision queue. */ // NEW
    async function commitJournal(operationId, prepare, assertAvailable) { // NEW
        const generation = verificationGeneration; // NEW
        return serialized(async () => { // NEW
            const previous = await read(); assertAvailable(); // NEW
            const receipt = await current.signedReceipt(operationId); // NEW
            if (receipt) return { state: previous, receipt }; // NEW
            const pending = await current.pendingProposal(operationId); // NEW
            if (pending && pending.payload.kind !== 'journal-record') throw new Error('Journal operation ID collision.'); // NEW
            const journalRecord = pending?.payload.journalRecord || await prepare(structuredClone(previous)); // NEW
            assertGeneration(generation); assertAvailable(); // NEW
            if (journalRecord.duplicate) return { state: previous }; // NEW
            try { // CHANGE: all failures after entering acceptance preserve uncertain intent.
            await current.append({ userId: 'coordination', sessionId: 'journals', assertActive: () => { assertGeneration(generation); assertAvailable(); } }, 'journal-record', { id: operationId, journalRecord }); // NEW
            const state = await read(); latest = state; onVerified(state); // NEW
            return { state, receipt: await current.signedReceipt(operationId) }; // CHANGE
            } catch (error) { throw journalUncertain(error); } // CHANGE
        }, 'journals'); // NEW
    } // NEW
    /** Device-only Exchange publication stays in the project queue and inherits exact-operation recovery. */ // NEW
    async function commitExchange(operationId, requestHash, prepare, assertAvailable = () => {}) { // CHANGE
        const generation = verificationGeneration; // NEW
        return serialized(async () => { // NEW
            const previous = await read(); assertAvailable(); const accepted = await current.signedReceipt(operationId); // CHANGE
            if (accepted) { if (accepted.payload.proposal.payload.exchangeRecord?.requestHash !== requestHash) throw new Error('Exchange operation ID was reused with different contents.'); return { receipt: accepted, state: previous }; } // NEW
            if (canvas.coordinatorDeviceId !== deviceId) throw new Error('The originating garden coordinator is unavailable.'); // NEW
            const pending = await current.pendingProposal(operationId); // NEW
            if (pending && pending.payload.kind !== 'exchange-record') throw new Error('Exchange operation ID was reused for another command.'); // NEW
            const exchangeRecord = pending?.payload.exchangeRecord || await prepare(structuredClone(previous)); assertGeneration(generation); assertAvailable(); // CHANGE
            if (exchangeRecord.requestHash !== requestHash) throw new Error('Exchange preparation changed its immutable request.'); // NEW
            await current.append({ userId: 'coordination', sessionId: 'exchange', assertActive: () => { assertGeneration(generation); assertAvailable(); } }, 'exchange-record', { id: operationId, exchangeRecord }); // CHANGE: connection loss during private preparation cannot become a deferred offline submission.
            const state = await read(); latest = state; onVerified(state); // NEW
            return { state, receipt: await current.signedReceipt(operationId) }; // NEW
        }, 'exchange'); // NEW
    } // NEW
    /** Derive maintenance under the same owner as saves; never impersonate the reservation's original principal. */ // NEW
    async function maintainInventory(maintenance, operationId, assertAvailable = () => {}) { // CHANGE
        if (canvas.coordinatorDeviceId !== deviceId || canvas.revoked || canvas.pending || canvas.projectRetired || canvas.projectFenced || canvas.localRemoved) throw new Error('Current garden coordinator authority is required.'); // NEW
        const previous = await read(); assertAvailable(); // CHANGE
        if (operationId) { // NEW
            const accepted = await current.signedReceipt(operationId); // NEW
            if (accepted) { const original = accepted.payload.proposal.payload; if (!['inventory-maintenance', 'workspace-maintenance'].includes(original.kind) || canonical(amendmentCommandIdentity(original.maintenance)) !== canonical(amendmentCommandIdentity(maintenance))) throw new Error('Inventory recovery ID was reused with different contents.'); return { changed: false, state: previous, receipt: accepted }; } // NEW
            if (maintenance.agreementId && previous.exchangeArchiveRoot) { // NEW: direct internal retries cannot resurrect an operation with an accepted terminal source rejection.
                const id = 'source-outcome-' + digest(canonical([maintenance.agreementId, operationId])), archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }); // NEW
                const address = (await archive.lookup(previous.exchangeArchiveRoot, id)).value; // NEW
                if (address) { const head = await archive.readHead(address); if (head.type !== 'source-outcome' || head.requestHash !== digest(canonical(amendmentCommandIdentity(maintenance)))) throw Object.assign(new Error('Source operation ID was reused with different contents.'), { code: 'EXCHANGE_SOURCE_INVALID' }); throw Object.assign(new Error('This source operation already has an accepted rejection.'), { code: 'EXCHANGE_SOURCE_REJECTED' }); } // NEW
            } // NEW
        } // NEW
        const proposal = { ...(operationId ? { id: operationId } : {}), deviceId, userId: 'coordination', at: now(), maintenance }; let next; // CHANGE
        if (previous.ownerWorkspaceProtocol >= 2) { // CHANGE
            if (!ownerWorkspaces) throw new Error('Private owner accounting is unavailable.'); // CHANGE
            const result = await ownerWorkspaces.maintained(previous, maintenance, { ...proposal, id: operationId }), changed = canonical(result.next) !== canonical(result.current.value); // CHANGE
            if (!changed && !operationId) return { changed: false, state: previous, receipt: null }; // CHANGE
            const id = operationId || 'workspace-maintenance-' + digest(canonical({ maintenance, position: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash } })); // CHANGE
            const pending = await current.pendingProposal(id); // CHANGE
            if (pending && canonical(amendmentCommandIdentity(pending.payload.maintenance)) !== canonical(amendmentCommandIdentity(maintenance))) throw new Error('Inventory recovery ID was reused with different contents.'); // CHANGE
            const acceptedInput = pending?.payload.maintenance || await ownerWorkspaces.sealMaintenance(previous, maintenance); // CHANGE
            await current.append({ userId: 'coordination', sessionId: 'workspace-maintenance', assertActive: assertAvailable }, 'workspace-maintenance', { id, maintenance: acceptedInput }); // CHANGE
            const state = await read(); latest = state; onVerified(state); return { changed, state, receipt: await current.signedReceipt(id) }; // CHANGE
        } // CHANGE
        const context = inventoryContext(previous.xml, maintenance.garden, null, proposal.at), origins = Object.values(context.inventory.reservations || {}).filter(row => row.agreementId === maintenance.agreementId).map(row => row.originAnchor).filter(Boolean); // NEW
        await prepareProofInput({ maintenance, origins }, { repository: current.proofRepository, canvas, previous }); // NEW: source preview uses the same scoped proof preparation as accepted replay.
        try { next = applyInventoryMaintenance(previous, proposal, canvas); } catch (error) { if (!error.code) { error.code = 'EXCHANGE_SOURCE_REJECTED'; error.sourcePosition = { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }; } throw error; } // NEW: only pure validation failures are definitive; source I/O and acceptance errors retain their original retryable classification.
        if (next.xml === previous.xml && next.inventoryProtocol === previous.inventoryProtocol && !operationId) return { changed: false, state: previous, receipt: null }; // CHANGE
        const id = operationId || 'inventory-maintenance-' + digest(canonical({ maintenance, epoch: previous.epoch, sequence: previous.sequence })); // NEW
        assertAvailable(); await current.append({ userId: 'coordination', sessionId: 'inventory-maintenance', assertActive: assertAvailable }, 'inventory-maintenance', { id, maintenance }); // CHANGE
        const state = await read(); await materialize(state); latest = state; onVerified(state); // NEW
        return { changed: state.xml !== previous.xml, state, receipt: await current.signedReceipt(id) }; // NEW
    } // NEW
    /** Read policy and coordinator ancestry under the existing source owner, with no renderer-authored authority. */ // NEW
    async function exchangeAuthority(gardens, capabilities) { // CHANGE
        if (canvas.coordinatorDeviceId !== deviceId || canvas.revoked || canvas.pending || canvas.projectRetired || canvas.projectFenced || canvas.localRemoved) throw new Error('Current source-garden coordinator authority is required.'); // NEW
        const state = await read(), coordination = await current.coordinationEvidence(); // NEW
        return attestExchangeAuthority({ parsed: inspectDiagram(state.xml), canvas, state, coordination, deviceId, privateKey: keys.privateKey, at: now(), gardens, capabilities }); // CHANGE
    } // NEW
    /** Join public authority facts and private accounting inside the existing serialized project owner. */ // CHANGE
    async function acceptedInventoryContext(state, garden, at) { // CHANGE
        const context = inventoryContext(state.xml, garden, null, at); // CHANGE
        if (state.ownerWorkspaceProtocol >= 2) { // CHANGE
            const owner = context.parsed.store.users.find(user => user.id === context.cell.node.getAttribute('trellis_owner_user_id')); // CHANGE
            if (!owner?.portableIdentityId && state.ownerWorkspaceProtocol !== 3) throw new Error('The private source owner is unavailable.'); // CHANGE
            const account = await ownerWorkspaces.read(state, { projectId: canvas.diagramId, ownerIdentityId: owner?.portableIdentityId }); context.inventory = account.value.seeds; context.plans = account.value.plans; context.references = ownerFacts(state.xml, owner?.portableIdentityId).references; // CHANGE
        } // CHANGE
        return context; // CHANGE
    } // CHANGE
    /** Internal source attestations select only one agreement's accepted accounting, never its private garden document. */ // NEW
    async function inventoryEvidence(garden, agreementId, termsDigest) { // NEW
        safeId(agreementId); if (!/^[a-f0-9]{64}$/.test(termsDigest)) throw new Error('Choose immutable agreement terms for source evidence.'); // NEW
        await maintainInventory({ kind: 'revalidate', garden }); // NEW: principal/device revocations and garden-first shortages precede evidence in the same source queue.
        const state = await read(), context = await acceptedInventoryContext(state, garden, now()), coordination = await current.coordinationEvidence(); // CHANGE
        const position = { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }; // NEW
        if (canonical(projectAuthorityRecord(coordination).payload.parent) !== canonical(position)) throw new Error('Source authority changed while inventory evidence was prepared.'); // NEW
        const fields = ['lineId', 'generation', 'order', 'status', 'reason', 'principalUserId', 'principalIdentityId', 'approvalDeviceId', 'approvalId', 'approvalDigest', 'approvalPosition', 'authorizationPosition', 'authorizationOperationId', 'acceptedPosition', 'transferLines', 'replacesReservationId', 'replacedBy']; // NEW
        const reservations = Object.entries(context.inventory.reservations).filter(([, row]) => row.agreementId === agreementId && row.termsDigest === termsDigest).map(([reservationId, row]) => ({ reservationId, ...Object.fromEntries(fields.filter(field => Object.hasOwn(row, field)).map(field => [field, structuredClone(row[field])])) })).sort((left, right) => left.order - right.order || left.reservationId.localeCompare(right.reservationId, 'en')); // NEW
        const record = signRecord({ schema: 1, kind: 'exchange-inventory-evidence', shareId: canvas.shareId, diagramId: canvas.diagramId, garden, agreementId, termsDigest, position, reservations }, keys.privateKey); // NEW
        const gardenEvidence = attestExchangeAuthority({ parsed: context.parsed, canvas, state, coordination, deviceId, privateKey: keys.privateKey, at: now(), gardens: [garden], capabilities: ['manage_seed_exchange'] }).evidence; // CHANGE
        return { record, coordination, gardenEvidence }; // CHANGE
    } // NEW
    /** Exact source lookup cannot return another agreement's accounting or a private garden-save receipt. */ // NEW
    async function inventoryOutcome(input) { // NEW
        safeId(input.operationId); safeId(input.agreementId); const snapshot = await read(); // CHANGE
        const exact = await current.signedReceipt(input.operationId), prepared = exact?.payload.proposal || await current.pendingProposal(input.operationId); // CHANGE
        if (prepared?.payload.kind === 'workspace-command' && ownerWorkspaces) { // CHANGE
            const proposal = prepared.payload, scope = proposal.workspace.scope; // CHANGE
            const intent = exact && canvas.coordinatorDeviceId === deviceId ? await ownerWorkspaces.outcome(snapshot, scope, input.operationId) : await workspaceTransport.open(proposal.workspace.envelope, 'workspace-intent-' + canvas.shareId); // CHANGE
            if (!intent || digest(canonical(intent)) !== proposal.workspace.intentHash) throw Object.assign(new Error('The exact source outcome is waiting for its authenticated private dependencies.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
            const command = intent.command?.kind === 'inventory' && intent.command.inventory; // CHANGE
            if (!command || command.agreementId !== input.agreementId || command.termsDigest !== input.termsDigest || canonical(command.garden) !== canonical(input.garden)) return { state: 'unknown' }; // CHANGE
            return { state: exact ? 'accepted' : 'pending', command: structuredClone(command), workspaceIntent: intent, ...(exact ? { receipt: exact } : {}) }; // CHANGE: disclose only the selected agreement command, never another owner edit.
        } // CHANGE
        const gardenMatches = garden => garden?.diagramId === input.garden?.diagramId && (garden?.pageId || '') === (input.garden?.pageId || '') && garden?.gardenId === input.garden?.gardenId; // NEW
        const matches = proposal => { // NEW
            const value = ['inventory-maintenance', 'workspace-maintenance'].includes(proposal?.kind) ? proposal.maintenance : proposal?.kind === 'inventory-command' ? proposal.inventory : null; // NEW
            if (value) return value.agreementId === input.agreementId && value.termsDigest === input.termsDigest && gardenMatches(value.garden); // NEW
            const head = proposal?.kind === 'exchange-record' && proposal.exchangeRecord; // NEW
            return head?.type === 'source-outcome' && head.id === 'source-outcome-' + digest(canonical([input.agreementId, input.operationId])) && gardenMatches(head.garden); // NEW
        }; // NEW
        const receipt = await current.signedReceipt(input.operationId); // NEW
        if (receipt) return matches(receipt.payload.proposal.payload) ? { state: 'accepted', receipt } : { state: 'unknown' }; // NEW
        const pending = await current.pendingProposal(input.operationId); // NEW
        if (!pending || !matches(pending.payload)) return { state: 'unknown' }; // NEW
        return { state: 'pending', ...(['inventory-maintenance', 'workspace-maintenance'].includes(pending.payload.kind) ? { maintenance: structuredClone(pending.payload.maintenance) } : pending.payload.kind === 'inventory-command' ? { command: structuredClone(pending.payload.inventory) } : {}) }; // NEW: only the scoped main source service may finish this original signed intent.
    } // NEW
    /** Report only this agreement's accepted owner authority and line coverage; no stock balances or private terms leave the source. */ // CHANGE
    async function inventoryCoverage(gardens, agreementId) { // CHANGE
        safeId(agreementId); const unavailable = new Set(); // CHANGE
        for (const garden of gardens) { try { await maintainInventory({ kind: 'revalidate', garden }); } catch (error) { if (error.code !== 'EXCHANGE_SOURCE_REJECTED') throw error; unavailable.add(canonical(garden)); } } // CHANGE: source-owned accounting resumes covered lines without requiring an Exchange dialog.
        const state = await read(), at = now(), sources = []; // CHANGE
        for (const garden of gardens) { // CHANGE
            let context; try { context = await acceptedInventoryContext(state, garden, at); } catch (_) { sources.push({ garden, terms: [] }); continue; } // CHANGE
            const owner = context.parsed.store.users.find(user => user.id === context.cell.node.getAttribute('trellis_owner_user_id') && !user.disabled); // CHANGE
            const pins = Object.values(context.inventory.receipts).filter(row => row.kind === 'agreement-authorization' && row.agreementId === agreementId); // CHANGE
            const terms = pins.map(pin => { // CHANGE
                const approvals = Object.values(pin.approvals || {}).filter(approval => principalAuthorized(context, { ...approval, approvalDeviceId: approval.deviceId }, at, canvas)); // CHANGE
                return { termsDigest: pin.termsDigest, ownerIdentityId: (state.ownerWorkspaceProtocol === 3 ? approvals.at(-1)?.principalIdentityId : owner?.portableIdentityId) || null, authorityValid: approvals.length > 0, approvalRevision: digest(canonical(approvals.map(row => [row.id, row.acceptedPosition]))), lines: Object.entries(context.inventory.reservations).filter(([, row]) => row.agreementId === agreementId && row.termsDigest === pin.termsDigest && row.status !== 'released' && !row.replacedBy).map(([reservationId, row]) => ({ reservationId, lineId: row.lineId, covered: row.status === 'handed-over' || !unavailable.has(canonical(garden)) && row.status === 'reserved' && principalAuthorized(context, row, at, canvas) })) }; // CHANGE
            }); // CHANGE
            sources.push({ garden, terms }); // CHANGE
        } // CHANGE
        return { position: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, sources }; // CHANGE
    } // CHANGE
    /** Poll only current active commitments; terminal reservations never trigger historical work. */ // NEW
    async function revalidateInventories() { // NEW
        return serialized(async () => { // NEW
            const previous = await read(), parsed = inspectDiagram(previous.xml), results = []; // NEW
            for (const cell of parsed.cells) { // NEW
                if (cell.node.getAttribute('garden_module') !== '1' && cell.node.getAttribute('trellis_garden_module') !== '1') continue; // NEW
                const owner = parsed.store.users?.find(user => user.id === cell.node.getAttribute('trellis_owner_user_id')); // CHANGE
                const value = previous.ownerWorkspaceProtocol >= 2 && (previous.ownerWorkspaceProtocol === 3 || owner?.portableIdentityId) ? JSON.stringify((await ownerWorkspaces.read(previous, { projectId: canvas.diagramId, ownerIdentityId: owner?.portableIdentityId })).value.seeds.reservations) : cell.node.getAttribute('trellis_seeds_json'); if (!value || !/"status"\s*:\s*"(?:reserved|paused)"/.test(value)) continue; // CHANGE
                const pageId = parsed.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // NEW
                results.push(await maintainInventory({ kind: 'revalidate', garden: { diagramId: canvas.diagramId, pageId, gardenId: cell.id } })); // NEW
            } // NEW
            return results; // NEW
        }, 'inventory-maintenance'); // NEW
    } // NEW
    let inventoryCommitmentsCache = { xml: null, active: false }; // NEW
    /** An idle transport can check current commitments without cloning the full accepted project. */ // NEW
    function hasInventoryCommitments() { // NEW
        const xml = latest?.xml || ''; // NEW
        if (inventoryCommitmentsCache.xml !== xml) inventoryCommitmentsCache = { xml, active: /trellis_seeds_json="[^"]*(?:reserved|paused)/.test(xml) }; // NEW
        return inventoryCommitmentsCache.active; // NEW
    } // NEW
    async function submitMembership(callerId, userId, fields) { // NEW
        const captured = structuredClone(fields), actor = { callerId, userId, sessionId: sessionFor(callerId, userId) }, generation = verificationGeneration; actor.assertActive = () => assertActor(actor, generation); // NEW
        return serialized(async () => { actor.assertActive(); return current.submitMembership(actor, captured); }); // NEW
    } // NEW
    return { fieldDependencies: () => serialized(async () => { const state = await read(); return { hash: digest(state.xml), references: structuredClone(referenceView) }; }, 'field-dependencies'), commitFieldResult, acceptUptimeReport: report => serialized(async () => { await current.append({ userId: 'coordination', sessionId: 'uptime-report' }, 'coordination-command', { id: 'uptime-' + digest(canonical(report)), coordination: { operation: 'report', deviceId: report.payload.deviceId, report } }); return read(); }, 'coordination-uptime'), isAcceptedCoordinatorTransition: current.isAcceptedCoordinatorTransition, reconciliationParentsPage: current.reconciliationParentsPage, proofRepository: current.proofRepository, retainProof: (ref, source, origins, budget) => serialized(() => current.retainProof(ref, source, origins, budget), 'proof-retention'), hasJournalWork: () => !!(latest?.journalProtocol || latest?.eventsProtocol), hasCommunityBackupWork: () => !!latest?.community?.binding?.communityId || !!latest?.backupConsents?.some(policy => !policy.detached && policy.approval.payload.enabled), csaWorkAvailable: () => Object.values(latest?.exchangeRecords || {}).some(head => head.csa || head.csaCalendar === 1), heartbeatState: () => latest && { epoch: latest.epoch, headHash: latest.headHash, sequence: latest.sequence, xml: latest.xml, coordinationRequiredExtensions: requiredCoordinatorExtensions(latest, canvas), coordination: structuredClone(latest.coordination), backupConsents: cloneBackupConsents(latest.backupConsents) }, workspaceRead, workspaceCommand, pendingOwnerProposal: current.pendingProposal, rejectedSeedRequest: current.rejectedSeedRequest, workspaceOutcome: (scope, id) => serialized(async () => ownerWorkspaces.outcome(await read(), scope, id, true), 'workspace-outcome'), finishExchangeSubmission, inventoryCoverage: (gardens, agreementId) => { const selected = structuredClone(gardens); return serialized(() => inventoryCoverage(selected, agreementId), 'inventory-coverage'); }, inOperation: () => operationOwner.getStore() === true, exchangePrincipals: (gardens, capabilities) => latest ? exchangeGardenPrincipals(inspectDiagram(latest.xml), canvas, now(), gardens, capabilities) : null, exchangeSubmission, inventoryOutcome: input => { const captured = structuredClone(input); return serialized(() => inventoryOutcome(captured), 'inventory-outcome'); }, exchangeAuthority: (gardens, capabilities) => { const captured = gardens === undefined ? undefined : structuredClone(gardens), selected = capabilities === undefined ? undefined : structuredClone(capabilities); return operationOwner.getStore() === true ? exchangeAuthority(captured, selected) : serialized(() => exchangeAuthority(captured, selected), 'exchange-authority'); }, hasExchangeKeys: () => !!latest?.exchangeVault, inventoryEvidence: (garden, agreementId, termsDigest) => { const captured = structuredClone(garden); return serialized(() => inventoryEvidence(captured, agreementId, termsDigest), 'inventory-evidence'); }, hasInventoryCommitments, revalidateInventories, inventoryMaintenance: (maintenance, operationId, assertAvailable) => { const captured = structuredClone(maintenance); return serialized(() => maintainInventory(captured, operationId, assertAvailable), 'inventory-maintenance'); }, commitMemberMessage, commitJournal, commitExchange, inventoryCommand, updateBackup: (backup, userId) => serialized(async () => { await current.updateBackup(backup, userId); const state = await read(); latest = state; onVerified(state); return state.backupConsents || []; }), acceptedReceipt: current.signedReceipt, applyAccess: grant => serialized(async () => { await current.applyAccess(grant); const state = await read(); await materialize(state); latest = state; onVerified(state); return state; }), applyDeparture: (departure, stage) => serialized(async () => { await current.applyDeparture(departure, stage); const state = await read(); await materialize(state); latest = state; onVerified(state); return state; }), processReconciliation: (record, budget) => serialized(async () => { const result = await current.processReconciliation(record, budget); const state = await read(); await materialize(state); latest = state; onVerified(state); return result; }), reconcileCoordinator: record => serialized(async () => { const before = await read(), result = await current.reconcileCoordinator(record); if (result.adopted) await preserve(before.xml, 'Coordinator branch retained before deterministic reconciliation.'); const state = await read(); await materialize(state); latest = state; onVerified(state); return result; }), reconcileSources: (sources, recoveryXml) => serialized(async () => { if (recoveryXml) await preserve(recoveryXml, 'Divergent coordinator edits retained before reconciliation.'); const result = await current.reconcileSources(sources); const state = await read(); await materialize(state); return result; }), submitCommunityCommand: (userId, command) => serialized(() => current.submitCommunityCommand({ userId, sessionId: 'community-command' }, command)), coordinationEvidence: current.coordinationEvidence, submitMembership, submissionPage: current.submissionPage, initialize: xml => serialized(() => initialize(xml)), stageReferences: snapshots => serialized(() => stageReferences(snapshots)), refresh, action, coordinationPosition: current.coordinationPosition, coordinatorReadiness: current.readyForCoordinator, beginCoordinatorHandoff: current.beginCoordinatorHandoff, adoptCoordinator: record => serialized(async () => { const state = await current.adoptCoordinator(record); await materialize(state); latest = state; onVerified(state); return publicState(state); }), cancelVerification, prioritizeVerification: current.prioritizeVerification, readiness: () => latest ? 'ready' : 'deferred', read: options => serialized(() => read(options)), checkpoint: () => serialized(current.checkpoint, 'checkpoint'), sessionFor, peek: () => latest && structuredClone(latest), snapshot: options => serialized(() => read(options)), runExclusive: serialized, flush: () => queue, forget }; // CHANGE
} // NEW
