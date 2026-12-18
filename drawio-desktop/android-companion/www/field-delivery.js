/** Restricted automatic field channels. Project data stays encrypted for this device and never enrolls a full replica. */ // NEW
const I = globalThis.TrellisIdentityProtocol, F = globalThis.TrellisFieldDelivery, P = globalThis.TrellisFieldProtocol; // NEW
const hash = value => I.fingerprint(value); // NEW
export function createFieldDelivery({ db, nativeCall, acceptWork }) { // NEW
    async function routes(installed, records, state) { // NEW
        const result = [], approved = new Map(state.devices.filter(device => device.kind !== 'android' && device.sharingPublicKey).map(device => [device.id, device])); // CHANGE
        for (const item of records.filter(record => record.relative.startsWith('field-routes/'))) { // NEW
            const record = item.value, p = record.payload, device = approved.get(p?.author), transport = record.transportProof; // CHANGE
            if (p?.kind !== 'field-subscription' || p.identityId !== installed.identityId || !device || !await I.verify(record, device.publicKey) || transport?.payload?.kind !== 'field-subscription-identity' || transport.payload.shareId !== p.shareId || transport.payload.identityId !== installed.identityId || transport.payload.identityDeviceId !== p.author || transport.payload.authorDeviceId !== device.syncthingId || transport.payload.requestHash !== await hash({ payload: record.payload, signature: record.signature }) || !await F.verifyEd(transport, device.sharingPublicKey)) continue; // CHANGE: a phone cannot replace desktop-authorized project routes.
            const id = await hash(['field', 1, p.shareId, installed.identityId]); // NEW
            const previous = await db.get('field-route:' + installed.identityId + ':' + id); // NEW
            if (previous && (previous.subscription.payload.workerId !== p.workerId || previous.subscription.payload.genesisCoordinatorPublicKey !== p.genesisCoordinatorPublicKey)) throw Error('A field channel changed its installed project authority.'); // NEW
            const route = { ...previous, id, subscription: record }; await db.put('field-route:' + installed.identityId + ':' + id, route); result.push(route); // NEW
        } // NEW
        return result; // NEW
    } // NEW
    async function receive(installed, credentials, records, state, stillCurrent) { // NEW
        const channels = await routes(installed, records, state), own = state.devices.find(device => device.id === installed.deviceId); // NEW
        if (!own) return; // NEW
        for (const channel of channels) { // NEW
            const subscription = channel.subscription.payload, anchor = { shareId: subscription.shareId, diagramId: subscription.diagramId, genesisCoordinatorPublicKey: subscription.genesisCoordinatorPublicKey }; // NEW
            const incoming = records.filter(record => record.relative.startsWith('channels/' + channel.id + '/work/')); // NEW
            const parts = new Map(), manifests = []; // NEW
            for (const item of incoming) { // NEW
                const record = item.value, p = record.payload; // NEW
                if (p?.kind !== 'field-delivery' || p.version !== 1 || p.contractRevision !== globalThis.TrellisSyncContract.contractRevision || p.shareId !== anchor.shareId || p.identityId !== installed.identityId || p.targetDeviceId !== installed.deviceId || !credentials?.fieldPrivateKey) continue; // NEW
                try { // NEW
                    const body = await F.open(p, credentials.fieldPrivateKey); if (!stillCurrent()) return; // NEW
                    if (body.kind === 'field-manifest') manifests.push({ record, body }); // NEW
                    else if (body.kind === 'field-data' && Number.isInteger(body.index) && body.index >= 0 && body.index < P.MAX_CHUNKS && Number.isInteger(body.total) && body.total <= P.MAX_CHUNKS && typeof body.chunk === 'string' && body.chunk.length <= P.MAX_CHUNK_BASE64) { if (!parts.has(p.batchId)) parts.set(p.batchId, new Map()); parts.get(p.batchId).set(body.index, { record, body }); } // NEW
                } catch (_) { /* Invalid ciphertext does not replace cached work or erase pending edits. */ } // NEW
            } // NEW
            for (const { record, body } of manifests) { // NEW
                try { // NEW
                const p = record.payload; // NEW
                if (I.canonical(body.anchor) !== I.canonical(anchor) || body.workerId !== subscription.workerId || !Number.isInteger(body.total) || body.total < 1 || body.total > P.MAX_CHUNKS) continue; // NEW
                const authority = await F.authority(body.authority, anchor, subscription.authorityPin?.role); if (!stillCurrent()) return; // CHANGE
                if (I.canonical(authority.parent) !== I.canonical(body.position) || authority.requiredExtensions?.fieldProcessing !== 1) throw Error('Field delivery has no accepted processing authority.'); // NEW
                const approved = state.devices.find(device => device.kind !== 'android' && device.syncthingId === p.authorDeviceId), member = authority.members.find(member => member.deviceId === p.authorDeviceId && member.userId === subscription.workerId && member.publicKey === approved?.sharingPublicKey); // NEW
                const signer = p.authorDeviceId === authority.coordinatorDeviceId ? authority.coordinatorPublicKey : member?.publicKey; // NEW
                if (!signer || !await F.verifyEd(record, signer)) continue; // NEW
                F.checkPosition(channel.position, body.position, body.authority); // NEW
                const available = parts.get(p.batchId), chunks = []; let length = 0; // NEW
                for (let index = 0; index < body.total; index++) { const part = available?.get(index); if (!part || part.body.workHash !== body.workHash || part.body.total !== body.total || part.record.payload.authorDeviceId !== p.authorDeviceId || !await F.verifyEd(part.record, signer)) break; const bytes = I.un64(part.body.chunk); if (bytes.length > P.CHUNK_BYTES) break; chunks.push(bytes); length += bytes.length; } // NEW
                if (chunks.length !== body.total || length > P.MAX_BYTES) continue; // NEW
                const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; } // NEW
                const work = P.validateWork(JSON.parse(new TextDecoder().decode(bytes))); if (await hash(work) !== body.workHash || work.diagramId !== anchor.diagramId || work.workerId !== subscription.workerId) throw Error('Automatic field payload changed its signed scope or content.'); // NEW
                if (!stillCurrent()) return; await acceptWork(work, installed, true); // CHANGE
                const endpoints = [body.coordinatorEndpoint, ...(body.providerEndpoints || [])].filter(Boolean), trusted = []; // NEW
                for (const endpoint of endpoints) { const key = endpoint.payload?.deviceId === authority.coordinatorDeviceId ? authority.coordinatorPublicKey : state.devices.find(device => device.kind !== 'android' && device.syncthingId === endpoint.payload?.deviceId)?.sharingPublicKey; if (key && key === endpoint.payload?.publicKey && await F.verifyEd(endpoint, key)) trusted.push(endpoint); } // NEW
                channel.position = body.position; channel.endpoints = trusted; channel.authority = body.authority; await db.put('field-route:' + installed.identityId + ':' + channel.id, channel); // NEW
                } catch (_) { /* Invalid deliveries never replace accepted cached work. */ } // NEW
            } // NEW
            const deviceIds = [...new Set([installed.deviceId === own.id ? own.syncthingId : '', subscription.coordinatorDeviceId, ...(channel.authority?.authority?.payload?.candidates || []).map(candidate => candidate.deviceId), ...state.devices.map(device => device.syncthingId), ...(channel.endpoints || []).map(endpoint => endpoint.payload.deviceId)].filter(Boolean))]; // NEW
            if (deviceIds.length) await nativeCall('configureFieldChannel', { identityId: installed.identityId, channelId: channel.id, devices: deviceIds }); // NEW
        } // NEW
        if (credentials && stillCurrent()) await forward(installed, credentials, records, channels, stillCurrent); // NEW
    } // NEW
    /** Re-encrypt the exact original signed operation after handoff; never allocate another operation ID or acknowledge on delivery. */ // NEW
    async function forward(installed, credentials, records, channels, stillCurrent) { // NEW
        for (const record of records.map(record => record.value).filter(record => record.payload?.kind === 'task-updates' && record.payload.identityId === installed.identityId)) { // NEW
            const updates = record.payload.updates, channel = channels.find(channel => channel.subscription.payload.diagramId === updates.diagramId && channel.subscription.payload.workerId === updates.workerId); if (!channel) continue; // NEW
            const work = await db.get('work:' + installed.identityId + ':' + updates.diagramId + ':' + updates.workerId), pending = new Set(work?.pending?.operations.map(operation => operation.id) || []); if (!updates.operations.some(operation => pending.has(operation.id))) continue; // NEW
            for (const endpoint of channel.endpoints || []) { // NEW
                const id = await hash([record.payload.id, endpoint.payload.deviceId, endpoint.payload.exchangeKey]), key = 'field-outgoing:' + installed.identityId + ':' + id; let outgoing = await db.get(key); // NEW
                if (!outgoing) { const value = { version: 1, kind: 'field-updates', id, shareId: channel.subscription.payload.shareId, identityId: installed.identityId, targetDeviceId: endpoint.payload.deviceId, author: installed.deviceId }; value.delivery = await F.seal({ ...value, body: { record } }, endpoint.payload.exchangeKey); outgoing = await I.sign(value, credentials.privateKey); if (!stillCurrent()) return; await db.put(key, outgoing); } // NEW
                if (!stillCurrent()) return; await nativeCall('writeFieldRecord', { identityId: installed.identityId, channelId: channel.id, id, text: JSON.stringify(outgoing) }); // NEW
            } // NEW
        } // NEW
    } // NEW
    return { receive }; // NEW
} // NEW
