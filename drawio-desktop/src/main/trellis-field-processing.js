/** Automatic field orchestration. Personal desktops prepare; the accepted coordinator alone commits. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, inspectDiagram, verifyRecord, safeId } from './trellis-share-protocol.js'; // NEW
import { readJson, readBounded, listBounded, LIMITS } from './trellis-input-policy.js'; // NEW
import { readVerifiedAsset } from './trellis-asset-policy.js'; // NEW
import { writeAtomic, writeImmutable } from './trellis-file-persistence.js'; // NEW
import { verifyFieldSubscription, verifiedFieldPackets, verifyPersonalRecord, fieldIdentityAuthority } from './trellis-field-transaction.js'; // CHANGE
import { fieldAuthority, fieldAuthorityPin } from './trellis-field-authority.js'; // CHANGE
import { diffObjects } from './trellis-collaboration-protocol.js'; // NEW
import { publishFieldCandidate, readFieldCandidate } from './trellis-field-candidates.js'; // NEW
import { withFieldProviderLease } from './trellis-field-provider.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-field-delivery.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-field-protocol.js';
const { MAX_BYTES, CHUNK_BYTES, MAX_CHUNKS } = globalThis.TrellisFieldProtocol;
const delivery = globalThis.TrellisFieldDelivery; // NEW
export const fieldChannelId = (shareId, identityId) => digest(canonical(['field', 1, shareId, identityId])); // NEW
const optional = filename => readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW

export function createFieldProcessing({ profile, canvases, storeFor, transport, configureChannel, deviceId, worker, online, session, now = Date.now, onStatus = () => {} }) { // NEW
    let task = null, stopped = false, cursor = 0; const status = new Map(), published = new Map(), unavailableUntil = new Map(); // CHANGE
    const folder = (canvas, identityId) => path.join(profile, 'field-channels', fieldChannelId(canvas.shareId, identityId)); // NEW
    const subscriptions = canvas => path.join(canvas.folderPath, '.trellis', 'field-subscriptions'); // NEW
    function available(canvas) { if (stopped || !online() || canvas.pending || canvas.paused || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(Error('Field processing awaits an available authorized provider.'), { code: 'FIELD_OFFLINE' }); } // NEW
    async function records(directory) { // NEW
        const names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // NEW
        if (names.length > 2048) throw Error('Field channel record capacity exceeded.'); // NEW
        const values = [], budget = { used: 0, maximum: 512 * 1024 * 1024 }; for (const name of names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))) { try { const value = await readJson(path.join(directory, name), LIMITS.record, budget); if (value) values.push(value); } catch (error) { if (['INPUT_LIMIT', 'REPLAY_LIMIT'].includes(error.code)) throw error; } } return values; // CHANGE
    } // NEW
    /** Only the identity service can create this signed subscription; the renderer never supplies a worker identity. */ // NEW
    async function subscribe(record) { // NEW
        const canvas = canvases().find(canvas => canvas.shareId === record?.payload?.shareId); if (!canvas) throw Error('The field project is not registered on this computer.'); // NEW
        available(canvas); const state = await storeFor(canvas).snapshot(), filename = path.join(subscriptions(canvas), safeId(record.payload.identityId) + '.json'), previous = await optional(filename); // NEW
        verifyFieldSubscription(record, canvas, state.xml, { payload: { identityProof: state.fieldIdentityAuthorities?.[record.payload.identityId] || previous?.payload?.identityProof } }); await writeAtomic(filename, JSON.stringify(record)); return { ok: true }; // CHANGE
    } // NEW
    async function assets(canvas, xml) { // NEW
        const values = {}, root = path.join(canvas.folderPath, 'assets'); let bytes = 0; // NEW
        for (const relative of new Set(xml.match(/assets\/[a-f0-9]{16}(?:\.[a-z0-9_-]+)?/g) || [])) { // NEW
            const filename = path.join(canvas.folderPath, relative); // NEW
            try { if (path.dirname(await fs.realpath(filename)) !== await fs.realpath(root)) throw Error('Field images must remain inside managed assets.'); const asset = await readVerifiedAsset(filename, true); bytes += asset.bytes.length; if (bytes > LIMITS.diagram) throw Error('Field images exceed the job resource limit.'); values[relative] = { mime: asset.mime, base64: asset.bytes.toString('base64') }; } catch (error) { if (error.code !== 'ENOENT') throw error; } // NEW
        } return values; // NEW
    } // NEW
    async function channelRecords(canvas, binding, directory) { // NEW
        const incoming = []; // NEW
        for (const record of await records(path.join(directory, 'updates'))) { // NEW
            try { // NEW
                const p = record.payload, key = binding.identityDevices.find(device => device.id === p?.author)?.publicKey; // NEW
                if (p?.kind !== 'field-updates' || p.shareId !== canvas.shareId || p.identityId !== binding.identityId || p.targetDeviceId !== deviceId() || !key || !verifyPersonalRecord(record, key)) continue; // NEW
                const body = await transport.openField(p); if (body?.record) incoming.push(body.record); // NEW
            } catch (_) { /* Unauthenticated ciphertext has no project effects. */ } // NEW
        } return incoming; // NEW
    } // NEW
    async function renewProvider(canvas, binding, directory) { // NEW
        available(canvas); // NEW
        const endpoint = await transport.endpoint(), active = session?.(), own = binding.devices.find(device => device.deviceId === deviceId() && device.publicKey === endpoint.payload.publicKey); // NEW
        if (own && active?.identityId === binding.identityId && (unavailableUntil.get(directory) || 0) <= now()) { // CHANGE
            const record = await transport.sign({ version: 1, kind: 'field-provider', shareId: canvas.shareId, identityId: binding.identityId, endpoint, expiresAt: now() + 20000 }); // NEW
            available(canvas); if (session?.()?.identityId !== binding.identityId) return; // NEW: a lock or identity switch cannot renew personal preference.
            await writeAtomic(path.join(directory, 'providers', safeId(deviceId()) + '.json'), JSON.stringify(record)); // NEW
        } // NEW
    } // NEW
    async function providers(canvas, binding, directory) { // CHANGE
        await renewProvider(canvas, binding, directory); // NEW
        const result = []; // NEW
        for (const record of await records(path.join(directory, 'providers'))) { const p = record.payload, approved = binding.devices.find(device => device.deviceId === p?.authorDeviceId && device.publicKey === p.endpoint?.payload.publicKey); if (p?.version === 1 && p.kind === 'field-provider' && p.shareId === canvas.shareId && p.identityId === binding.identityId && p.expiresAt > now() && p.expiresAt <= now() + 30000 && approved && verifyRecord(record, approved.publicKey) && verifyRecord(p.endpoint, approved.publicKey)) result.push(p.endpoint); } // NEW
        return result.sort((a, b) => a.payload.deviceId.localeCompare(b.payload.deviceId)); // NEW
    } // NEW
    async function authority(canvas, store, subscription) { return fieldAuthority(await store.coordinationEvidence(), canvas, store.proofRepository, subscription.payload.authorityPin); } // CHANGE
    async function commitCandidates(canvas, binding, directory, subscription) { // NEW
        if (canvas.coordinatorDeviceId !== deviceId()) return; // NEW
        const received = await records(path.join(directory, 'candidates')); // CHANGE
        for (const record of received) { // CHANGE
            const p = record.payload, member = binding.devices.find(device => device.deviceId === p?.authorDeviceId); // NEW
            if (p?.kind !== 'field-candidate' || p.shareId !== canvas.shareId || p.identityId !== binding.identityId || p.targetDeviceId !== deviceId() || !member || !verifyRecord(record, member.publicKey)) continue; // NEW
            const remove = async () => { for (const part of received) if (part.payload?.batchId === p.batchId && part.payload.authorDeviceId === p.authorDeviceId && verifyRecord(part, member.publicKey)) await fs.rm(path.join(directory, 'candidates', safeId(part.payload.id) + '.json'), { force: true }); }; // NEW
            try { const field = await readFieldCandidate({ manifest: record, records: received, publicKey: member.publicKey, transport }); if (field.subscription.payload.identityId !== binding.identityId) continue; const operationId = 'field-' + digest(canonical([canvas.shareId, binding.identityId, field.acceptedHash, field.identityAuthorityHash, field.records.map(record => record.payload.id).sort()])); if (operationId !== p.operationId) throw Error('Field proposal changed its stable operation identity.'); available(canvas); await storeFor(canvas).commitFieldResult(operationId, field, () => available(canvas)); await remove(); } catch (error) { if (error.code === 'FIELD_STALE') await remove(); else if (!['EDITING_BUSY', 'PROOF_PENDING'].includes(error.code)) throw error; } // CHANGE: stable IDs bind the original updates and verified device revision across providers.
        } // NEW
    } // NEW
    /** A newer durable projection retains all receipts, so completed encrypted update transfers may be discarded. */ // NEW
    async function pruneApplied(canvas, binding, directory, xml) { // NEW
        const completed = new Set(inspectDiagram(xml).cells.flatMap(cell => JSON.parse(cell.node.getAttribute('trellis_field_acknowledgments_json') || '[]')).map(receipt => receipt.id)); // NEW
        for (const record of await records(path.join(directory, 'updates'))) { // NEW
            try { const p = record.payload, key = binding.identityDevices.find(device => device.id === p?.author)?.publicKey; if (p?.kind !== 'field-updates' || p.shareId !== canvas.shareId || p.identityId !== binding.identityId || p.targetDeviceId !== deviceId() || !key || !verifyPersonalRecord(record, key)) continue; const body = await transport.openField(p), packets = verifiedFieldPackets([body.record], binding, canvas.diagramId, binding.workerId); if (packets.every(packet => packet.operations.every(operation => completed.has(operation.id)))) await fs.rm(path.join(directory, 'updates', safeId(p.id) + '.json'), { force: true }); } catch (_) { /* Invalid updates never authorize deletion of another record. */ } // NEW
        } // NEW
    } // NEW
    /** Ciphertext and stable IDs are retained before transport; unchanged snapshots produce no additional packages. */ // NEW
    async function publishWork(canvas, binding, directory, result, proof, providerEndpoints) { // NEW
        const endpoint = await transport.endpoint(), position = proof.authority.payload.parent, identityDevices = binding.records.map(record => record.payload.device?.id).filter(Boolean); // CHANGE
        const work = { ...result.work, name: canvas.projectName || canvas.label || 'Garden project', acknowledgments: result.work.acknowledgments.filter(receipt => identityDevices.some(id => receipt.version.deviceId === id || receipt.version.deviceId.startsWith(id + ':'))) }; // NEW: another worker's durable receipts remain inside the project.
        const { packageId: ignoredId, exportedAt: ignoredTime, ...content } = work; work.packageId = 'automatic-' + digest(canonical([binding.identityId, position, content])); // NEW: provider changes cannot reset field navigation when permitted content is unchanged.
        const coordinatorEndpoint = endpoint.payload.deviceId === canvas.coordinatorDeviceId ? endpoint : (await records(path.join(directory, 'coordinators'))).find(record => record.payload?.endpoint?.payload.deviceId === canvas.coordinatorDeviceId && verifyRecord(record, canvas.coordinatorPublicKey))?.payload.endpoint; // NEW
        if (!coordinatorEndpoint) return; // NEW
        const bytes = Buffer.from(canonical(work)), workHash = digest(bytes), total = Math.ceil(bytes.length / CHUNK_BYTES); // NEW
        if (bytes.length > MAX_BYTES || total > MAX_CHUNKS) throw Error('Field projection exceeds its delivery resource limit.'); // NEW
        for (const phone of binding.identityDevices.filter(device => device.kind === 'android' && device.fieldExchangeKey)) { // NEW
            const routes = [coordinatorEndpoint, ...providerEndpoints].map(record => [record.payload.deviceId, record.payload.publicKey, record.payload.exchangeKey]); // NEW: signing timestamps do not change a route; encryption keys do.
            const batchId = digest(canonical([workHash, position, phone.id, endpoint.payload.deviceId, routes])), cacheKey = directory + ':' + phone.id; // CHANGE: route changes need new ciphertext while the agenda package ID stays stable for navigation.
            const previous = published.get(cacheKey); // NEW
            if (previous?.batchId === batchId && now() - previous.at < 60000 && (await Promise.all([...Array.from({ length: total }, (_, index) => String(index)), 'manifest'].map(suffix => fs.access(path.join(directory, 'work', batchId + '-' + suffix + '.json')).then(() => true, () => false)))).every(Boolean)) continue; // CHANGE: missing transfers are repaired from the exact retained ciphertext.
            const send = async (suffix, body) => { // NEW
                const id = batchId + '-' + suffix, filename = path.join(directory, 'work', id + '.json'), retained = path.join(profile, 'field-delivery', fieldChannelId(canvas.shareId, binding.identityId), id + '.json'); let record = await optional(retained); // CHANGE
                if (!record) { const envelope = { version: 1, kind: 'field-delivery', id, batchId, shareId: canvas.shareId, identityId: binding.identityId, targetDeviceId: phone.id, publishedAt: now() }; envelope.delivery = await delivery.seal({ ...envelope, body }, phone.fieldExchangeKey); record = await transport.sign(envelope); available(canvas); await writeImmutable(retained, record); } // CHANGE: private retention preserves the exact signed ciphertext across repair and retry.
                const shared = await optional(filename).catch(() => null); if (canonical(shared) !== canonical(record)) await writeAtomic(filename, JSON.stringify(record)); // NEW
            }; // NEW
            for (let index = 0; index < total; index++) await send(String(index), { kind: 'field-data', index, total, workHash, chunk: bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES).toString('base64') }); // NEW
            await send('manifest', { kind: 'field-manifest', total, workHash, workerId: binding.workerId, position, authority: proof, anchor: { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }, coordinatorEndpoint, providerEndpoints }); // CHANGE
            published.set(cacheKey, { batchId, at: now() }); // CHANGE
            const retained = await records(path.join(directory, 'work')), batches = [...new Map(retained.filter(record => record.payload?.targetDeviceId === phone.id && record.payload.authorDeviceId === endpoint.payload.deviceId && verifyRecord(record, endpoint.payload.publicKey)).map(record => [record.payload.batchId, record.payload.publishedAt || 0])).entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0])), keep = new Set([batchId, ...batches.slice(0, 3).map(([id]) => id)]); // NEW
            for (const record of retained) if (record.payload?.targetDeviceId === phone.id && record.payload.authorDeviceId === endpoint.payload.deviceId && !keep.has(record.payload.batchId) && verifyRecord(record, endpoint.payload.publicKey)) { const id = safeId(record.payload.id); await fs.rm(path.join(directory, 'work', id + '.json'), { force: true }); await fs.rm(path.join(profile, 'field-delivery', fieldChannelId(canvas.shareId, binding.identityId), id + '.json'), { force: true }); } // NEW: superseded projections are disposable; original edits and accepted receipts remain durable.
        } // NEW
    } // NEW
    async function process(canvas, subscription) { // NEW
        available(canvas); const store = storeFor(canvas); let state = await store.snapshot(); // NEW
        const binding = verifyFieldSubscription(subscription, canvas, state.xml, { payload: { identityProof: state.fieldIdentityAuthorities?.[subscription.payload.identityId] } }), directory = folder(canvas, binding.identityId), own = binding.devices.some(device => device.deviceId === deviceId()), coordinator = canvas.coordinatorDeviceId === deviceId(); // CHANGE
        if (!own && !coordinator) return; // NEW
        await configureChannel({ kind: 'field', id: fieldChannelId(canvas.shareId, binding.identityId), directory, devices: [...new Set([canvas.coordinatorDeviceId, ...binding.identityDevices.map(device => device.syncthingId).filter(Boolean)])] }); // NEW
        if (coordinator) { const endpoint = await transport.endpoint(), record = await transport.sign({ version: 1, kind: 'field-coordinator', shareId: canvas.shareId, identityId: binding.identityId, endpoint }); await writeAtomic(path.join(directory, 'coordinators', safeId(deviceId()) + '.json'), JSON.stringify(record)); } // NEW
        await commitCandidates(canvas, binding, directory, subscription); state = await store.snapshot(); // NEW
        const peers = await providers(canvas, binding, directory), preferred = peers[0]?.payload.deviceId; // NEW
        if (preferred && preferred !== deviceId() || !preferred && !coordinator) return; // NEW
        const endpoint = await transport.endpoint(), acceptedHash = digest(state.xml), signed = await channelRecords(canvas, binding, directory), packets = verifiedFieldPackets(signed, binding, canvas.diagramId, binding.workerId); // NEW
        const completed = new Set(inspectDiagram(state.xml).cells.flatMap(cell => JSON.parse(cell.node.getAttribute('trellis_field_acknowledgments_json') || '[]')).map(receipt => receipt.id)); // NEW
        const fresh = signed.filter(record => record.payload.updates.operations.some(operation => !completed.has(operation.id))); // NEW
        const needsRenderer = binding.identityDevices.some(device => device.kind === 'android' && device.fieldExchangeKey) || packets.length > 0; // NEW
        const dependencies = needsRenderer ? await store.fieldDependencies() : { hash: acceptedHash, references: { snapshots: {}, unavailable: {} } }; if (dependencies.hash !== acceptedHash) throw Object.assign(Error('Field dependencies belong to a newer accepted project.'), { code: 'FIELD_STALE' }); // CHANGE
        const imageAssets = needsRenderer ? await assets(canvas, state.xml + canonical(dependencies.references)) : {}; // CHANGE: authority-only revocation neither reads previews nor starts a renderer.
        const dependencyHash = digest(canonical([Object.keys(dependencies.references.snapshots).sort(), Object.keys(dependencies.references.unavailable).sort(), Object.entries(imageAssets).map(([name, asset]) => [name, digest(asset.base64)]).sort(([a], [b]) => a.localeCompare(b))])); // CHANGE: arriving or corrected assets invalidate a cached preview even when accepted XML is unchanged.
        const key = digest(canonical([acceptedHash, binding.records, dependencyHash, fresh.map(record => record.payload.id), deviceId()])), cache = path.join(profile, 'field-processing', fieldChannelId(canvas.shareId, binding.identityId) + '.json'); let previous; // CHANGE
        try { previous = await readJson(cache, 40 * 1024 * 1024); } catch (error) { if (!['ENOENT', 'INPUT_LIMIT', 'INVALID_JSON'].includes(error.code)) throw error; } // NEW: a disposable projection cache cannot strand durable edits when damaged or oversized.
        const proof = await authority(canvas, store, subscription); // CHANGE
        if (previous?.version === 1 && previous.key === key && previous.acceptedHash === acceptedHash) { await publishWork(canvas, binding, directory, { work: previous.work }, proof, peers); await pruneApplied(canvas, binding, directory, state.xml); return; } // CHANGE
        const input = { version: 1, id: key, identityId: binding.identityId, workerId: binding.workerId, diagramId: canvas.diagramId, deviceId: deviceId(), xml: state.xml, acceptedHash, packages: packets, references: dependencies.references, assets: imageAssets }; // CHANGE
        let result; // NEW
        try { result = needsRenderer ? await withFieldProviderLease(() => worker.run(input), () => renewProvider(canvas, binding, directory)) : { xml: state.xml, work: { schema: 1, kind: 'field-work', packageId: 'authority-' + digest(canonical(binding.records)), diagramId: canvas.diagramId, workerId: binding.workerId, exportedAt: now(), tasks: [], gardens: [], acknowledgments: [] } }; } catch (error) { unavailableUntil.set(directory, now() + 60000); await fs.rm(path.join(directory, 'providers', safeId(deviceId()) + '.json'), { force: true }); throw error; } // CHANGE: renderer failure withdraws preference long enough for coordinator fallback.
        available(canvas); if (!coordinator && session?.()?.identityId !== binding.identityId) throw Object.assign(Error('Personal field processing awaits its original signed-in identity.'), { code: 'FIELD_OFFLINE' }); // NEW
        const current = await store.snapshot(); if (digest(current.xml) !== acceptedHash) throw Object.assign(Error('Field rendering awaits the latest accepted snapshot.'), { code: 'FIELD_STALE' }); // CHANGE
        const identityAuthority = fieldIdentityAuthority(binding), authorityChanged = canonical(state.fieldIdentityAuthorities?.[binding.identityId] || null) !== canonical(identityAuthority); // NEW
        if (diffObjects(result.xml, state.xml).changes.length || authorityChanged) { // CHANGE: fresh device authority is durably committed even when project XML is unchanged.
            const identityAuthorityHash = digest(canonical(identityAuthority)), field = { acceptedHash, identityAuthorityHash, subscription, records: signed, xml: result.xml, work: result.work }, operationId = 'field-' + digest(canonical([canvas.shareId, binding.identityId, acceptedHash, identityAuthorityHash, signed.map(record => record.payload.id).sort()])); // CHANGE
            if (coordinator) { const committed = await store.commitFieldResult(operationId, field, () => available(canvas)); state = committed.state; } // NEW
            else { // NEW
                const coordinatorEndpoint = (await records(path.join(directory, 'coordinators'))).find(record => record.payload?.endpoint?.payload.deviceId === canvas.coordinatorDeviceId && verifyRecord(record, canvas.coordinatorPublicKey))?.payload.endpoint; // NEW
                if (!coordinatorEndpoint) return; // NEW
                await publishFieldCandidate({ directory: path.join(directory, 'candidates'), retained: path.join(profile, 'field-candidates', fieldChannelId(canvas.shareId, binding.identityId)), operationId, field, canvas, identityId: binding.identityId, endpoint: coordinatorEndpoint, transport }); return; // CHANGE
            } // NEW
        } // NEW
        const latestProof = await authority(canvas, store, subscription); await publishWork(canvas, binding, directory, result, latestProof, peers); // CHANGE
        await pruneApplied(canvas, binding, directory, state.xml); // NEW
        await writeAtomic(cache, JSON.stringify({ version: 1, acceptedHash: digest(state.xml), key: digest(canonical([digest(state.xml), binding.records, dependencyHash, [], deviceId()])), work: result.work })); // CHANGE: retain rendered work against its accepted hash without duplicating the full project XML.
    } // NEW
    async function cycle() { // NEW
        const jobs = []; // NEW
        for (const canvas of canvases()) { // NEW
            if (canvas.pending || canvas.paused || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) continue; // NEW
            for (const subscription of await records(subscriptions(canvas))) jobs.push({ canvas, subscription }); // NEW
        } // NEW
        if (!jobs.length) return; const selected = jobs[cursor++ % jobs.length], id = fieldChannelId(selected.canvas.shareId, selected.subscription.payload.identityId); // NEW
        try { await process(selected.canvas, selected.subscription); status.set(id, { state: 'ready', diagramId: selected.canvas.diagramId }); } catch (error) { status.set(id, { state: 'pending', diagramId: selected.canvas.diagramId, code: error.code || 'FIELD_PENDING', reason: error.message }); } // NEW
        onStatus(); // NEW
    } // NEW
    return { start() { stopped = false; }, async subscriptionAuthority(shareId) { const canvas = canvases().find(canvas => canvas.shareId === shareId); if (!canvas) throw Error('The field project is not registered.'); available(canvas); const store = storeFor(canvas); return fieldAuthorityPin(await store.coordinationEvidence(), canvas, store.proofRepository); }, subscribe, status: () => [...status.values()], tick() { if (!stopped && !task && worker && online()) task = cycle().finally(() => { task = null; }); return task || Promise.resolve(); }, async stop() { stopped = true; await task; return { ok: true }; } }; // CHANGE
} // NEW
