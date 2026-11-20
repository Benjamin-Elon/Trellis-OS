/** Garden-accepted contact routes reveal technical routing only; personal policy and agreement scope remain encrypted. */ // NEW
import crypto from 'node:crypto'; // NEW
import { SYNC_PROTOCOL, canonical, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const garden = value => value && Object.keys(value).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)) && typeof value.diagramId === 'string' && value.diagramId && typeof value.gardenId === 'string' && value.gardenId && value.gardenId.length <= 1000 && typeof (value.pageId || '') === 'string' && (value.pageId || '').length <= 1000; // NEW

/** The local accepted source attests the minimum known origin position; the encrypted policy response must prove its ancestry. */ // NEW
export function validateExchangeRoute(route) { // NEW
    requireThat(route && Object.keys(route).every(key => ['agreementId', 'originAnchor', 'originGarden', 'originPosition', 'coordinatorEndpoint', 'localGardens'].includes(key)), 'Invalid private agreement contact route.'); // NEW
    safeId(route.agreementId); const anchor = route.originAnchor, position = route.originPosition; safeId(anchor?.shareId); safeId(anchor?.diagramId); // NEW
    requireThat(Object.keys(anchor).every(key => ['shareId', 'diagramId', 'genesisCoordinatorPublicKey'].includes(key)) && typeof anchor.genesisCoordinatorPublicKey === 'string' && anchor.genesisCoordinatorPublicKey && garden(route.originGarden) && route.originGarden.diagramId === anchor.diagramId, 'Pin the private agreement origin.'); // NEW
    safeId(position?.epoch); safeId(position?.deviceId); requireThat(Object.keys(position).every(key => ['epoch', 'sequence', 'hash', 'deviceId'].includes(key)) && Number.isSafeInteger(position.sequence) && position.sequence >= 0 && /^[a-f0-9]{64}$/.test(position.hash), 'Invalid accepted originating position.'); // NEW
    requireThat(Array.isArray(route.localGardens) && route.localGardens.length > 0 && route.localGardens.length <= 128 && route.localGardens.every(garden) && new Set(route.localGardens.map(value => canonical([value.diagramId, value.pageId || '', value.gardenId]))).size === route.localGardens.length, 'Choose distinct local agreement gardens.'); // NEW
    const record = route.coordinatorEndpoint, endpoint = record?.payload; // NEW
    requireThat(endpoint?.schema === SYNC_PROTOCOL.community && endpoint.kind === 'community-endpoint' && endpoint.deviceId === position.deviceId && Object.keys(endpoint).every(key => ['schema', 'kind', 'deviceId', 'publicKey', 'exchangeKey'].includes(key)) && verifyRecord(record, endpoint.publicKey), 'Invalid originating contact endpoint.'); // NEW
    try { const key = endpoint.exchangeKey; requireThat(key?.kty === 'EC' && key.crv === 'P-256' && Object.keys(key).every(field => ['kty', 'crv', 'x', 'y', 'ext', 'key_ops'].includes(field)) && crypto.createPublicKey({ key, format: 'jwk' }).asymmetricKeyDetails?.namedCurve === 'prime256v1', 'Invalid originating exchange key.'); } catch (_) { requireThat(false, 'Invalid originating exchange key.'); } // NEW
    return endpoint; // NEW
} // NEW
