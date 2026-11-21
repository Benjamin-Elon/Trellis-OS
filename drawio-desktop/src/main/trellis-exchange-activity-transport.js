/** Agreement-channel activity snapshots carry a short-lived, recipient-specific signed view. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, makeId, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { readJson } from './trellis-input-policy.js'; // NEW
import { activitySummary } from './trellis-exchange-activity-model.js'; // NEW
import { verifySeedChannelPolicy } from './trellis-exchange-channel-policy.js'; // NEW
import { requireExchangeAuthorityProgress, requireExchangePositionProgress } from './trellis-exchange-evidence.js'; // NEW

const LEASE_MS = 15000; // NEW
const endpointPath = (directory, device) => path.join(directory, 'activity', 'endpoints', digest(safeId(device)) + '.json'); // NEW
const viewPath = (directory, device) => path.join(directory, 'activity', 'views', digest(safeId(device)) + '.json'); // NEW
const channelId = id => 'exchange-activity-' + safeId(id); // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW
async function optional(filename) { return readJson(filename).catch(error => { if (error.code !== 'ENOENT') throw error; return null; }); } // NEW

/** Only the approved device can publish its own recipient endpoint, and publishing grants no access. */ // NEW
export async function announceActivityEndpoint(directory, transport, writeAtomic, publish) { // NEW
    const endpoint = await transport.endpoint(), filename = endpointPath(directory, endpoint.payload.deviceId); // NEW
    if (same(await optional(filename), endpoint)) return; // NEW
    await writeAtomic(filename, JSON.stringify(endpoint)); await publish([filename]); // NEW
} // NEW

/** The owner seals each view for exactly one current member device. The shared folder exposes only ciphertext. */ // NEW
export async function publishActivityViews({ directory, agreement, origin, readPolicy, transport, writeAtomic, publish, isOnline, now, sourceConnected = () => true }) { // NEW
    const nonce = makeId(), policy = await readPolicy(nonce), selected = verifySeedChannelPolicy(policy, agreement, nonce); // NEW
    const snapshot = await origin.read(agreement.id), own = await transport.endpoint(), issued = now(); // NEW
    if (snapshot.position.epoch !== selected.sources.find(source => same(source.anchor, agreement.originAnchor)).position.epoch) return; // NEW
    const staged = []; // CHANGE: encryption may yield while an accepted source revokes a recipient.
    for (const member of selected.members) { // NEW
        if (!isOnline()) return; // NEW
        const authorizedSources = selected.sources.filter(source => agreement.gardens.some(entry => same(entry.anchor, source.anchor) && member.gardens.some(garden => garden.diagramId === entry.garden.diagramId && (garden.pageId || '') === (entry.garden.pageId || '') && garden.gardenId === entry.garden.gardenId))); // NEW
        if (!authorizedSources.some(source => sourceConnected(source.evidence.payload.coordination.authority.payload.deviceId))) continue; // NEW
        const endpoint = member.deviceId === own.payload.deviceId ? own : await optional(endpointPath(directory, member.deviceId)).catch(() => null); // NEW
        if (endpoint?.payload?.deviceId !== member.deviceId || endpoint.payload.publicKey !== member.publicKey || !verifyRecord(endpoint, member.publicKey)) continue; // NEW
        const row = activitySummary(snapshot, member.identityId, member.gardens); // NEW
        const value = { version: 1, issued, agreement, policy, identityId: member.identityId, position: snapshot.position, row }; // NEW
        const sealed = await transport.seal(value, [endpoint], channelId(agreement.id)), filename = viewPath(directory, member.deviceId); // NEW
        if (!isOnline()) return; // NEW
        staged.push({member,filename,sealed}); // CHANGE
    } // NEW
    if (!staged.length || !isOnline()) return; // NEW
    const freshNonce = makeId(), fresh = verifySeedChannelPolicy(await readPolicy(freshNonce), agreement, freshNonce); // NEW
    const freshOrigin = fresh.sources.find(source => same(source.anchor, agreement.originAnchor)); // NEW
    if (fresh.coordinator.deviceId !== selected.coordinator.deviceId || fresh.coordinator.publicKey !== selected.coordinator.publicKey || freshOrigin.position.epoch !== snapshot.position.epoch) return; // NEW
    for (const source of fresh.sources) requireExchangeAuthorityProgress(selected.sources.find(prior => same(prior.anchor, source.anchor))?.evidence, source.evidence, source.anchor); // NEW
    const filenames = []; // NEW
    for (const {member,filename,sealed} of staged) { // NEW
        if (!isOnline()) return; // NEW
        const current = fresh.members.find(row => row.deviceId === member.deviceId && row.identityId === member.identityId && row.publicKey === member.publicKey); // NEW
        if (!current || !member.gardens.every(garden => current.gardens.some(ref => same(ref,garden)))) continue; // NEW
        await writeAtomic(filename, JSON.stringify(sealed)); filenames.push(filename); // NEW
    } // NEW
    if (filenames.length) await publish(filenames); // NEW
} // NEW

/** Verify pinned authority, recipient and expiry before indexing a summary. A stale file never extends its lease. */ // NEW
export async function readActivityView({ directory, route, identityId, deviceId, transport, previous, now }) { // NEW
    const sealed = await optional(viewPath(directory, deviceId)); if (!sealed) return null; // NEW
    if (sealed.payload?.envelopes?.length !== 1 || sealed.payload.envelopes[0].deviceId !== deviceId) return null; // NEW
    const value = await transport.open(sealed, channelId(route.agreementId)); // NEW
    if (value.version !== 1 || value.identityId !== identityId || value.agreement?.id !== route.agreementId || value.row?.id !== route.agreementId || !same(value.agreement.originAnchor, route.originAnchor) || !same(value.agreement.originGarden, route.originGarden) || !Number.isSafeInteger(value.issued) || value.issued > now() + 2000 || now() - value.issued >= LEASE_MS) return null; // NEW
    const selected = verifySeedChannelPolicy(value.policy, value.agreement, value.policy?.payload?.nonce); // NEW
    const member = selected.members.find(row => row.deviceId === deviceId && row.identityId === identityId); // NEW
    if (!member || !verifyRecord(sealed, selected.coordinator.publicKey) || sealed.payload.sender.payload.deviceId !== selected.coordinator.deviceId || !member.gardens.some(garden => route.localGardens.some(local => local.diagramId === garden.diagramId && (local.pageId || '') === (garden.pageId || '') && local.gardenId === garden.gardenId))) return null; // CHANGE: optional empty page IDs identify the same authorized garden.
    const origin = selected.sources.find(source => same(source.anchor, route.originAnchor)); // NEW
    requireExchangePositionProgress(route.originPosition, origin.evidence, route.originAnchor); // NEW
    if (value.position.epoch !== origin.position.epoch || value.position.sequence < origin.position.sequence || value.position.sequence === origin.position.sequence && value.position.hash !== origin.position.hash) return null; // NEW
    if (previous) { // NEW
        if (value.issued < previous.issued || value.position.epoch === previous.position.epoch && (value.position.sequence < previous.position.sequence || value.position.sequence === previous.position.sequence && value.position.hash !== previous.position.hash)) return null; // NEW
        for (const source of selected.sources) requireExchangeAuthorityProgress(previous.sources.find(entry => same(entry.anchor, source.anchor))?.evidence, source.evidence, source.anchor); // NEW
    } // NEW
    return { row: value.row, issued: value.issued, expires: value.issued + LEASE_MS, position: value.position, sources: selected.sources }; // NEW
} // NEW
