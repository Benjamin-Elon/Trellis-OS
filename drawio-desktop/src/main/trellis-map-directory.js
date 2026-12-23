/** Last verified locations are a display projection, never an access or download credential. */ // NEW
import { newerAccessEvidence } from './trellis-access-notices.js'; // NEW
import { communityMapPreview } from './trellis-community-protocol.js';

/** Derive the smallest map listing from the accepted community head. */
function projectCommunity(entry, current, identityId, authorized) {
    const joined = !current.archived && current.members.has(identityId) && authorized(current); // CHANGE
    const row = { id: entry.id, name: current.community.name, joined, gardens: [] };
    if (!joined) return row;
    for (const garden of current.gardens) {
        const proof = current.evidence.get(garden.anchor.shareId)?.payload;
        if (!proof || proof.deleted || proof.binding?.communityId !== entry.id ||
            proof.binding.generation !== garden.bindingGeneration) continue;
        const actor = proof.members.find(member => member.identityId === identityId);
        row.gardens.push({
            ...(proof.projectOwnership === 1 ? { projectOwnership: 1, membershipVersion: proof.descriptor?.membershipVersion || 0 } : {}),
            diagramId: garden.anchor.diagramId, name: proof.name || garden.name,
            ...(actor && garden.description ? { description: garden.description } : {}),
            bindingGeneration: garden.bindingGeneration, joined: !!actor, canAdminister: !!actor?.admin,
            mapPreviews: (proof.mapPreviews || []).map(communityMapPreview)
        });
    }
    return row;
}

/** A retained publication never grants access, even if the reader previously administered that project. */
function retained(row) {
    return { ...row, gardens: row.gardens.filter(g => g.mapPreviews.length).map(g => ({
        ...(g.projectOwnership === 1 ? { projectOwnership: 1, retained: true } : {}),
        diagramId: g.diagramId, name: g.name, bindingGeneration: g.bindingGeneration,
        mapPreviews: g.mapPreviews, joined: false, canAdminister: false
    })) };
}

/** The caller serializes per-identity reads so late work cannot undo a newer withdrawal. */
export async function mapDirectoryEntry({ entry, identityId, transport, read, active, authorized, now = Date.now }) {
    const repository = await transport.communities.proofRepositoryFor(entry);
    const key = { kind: 'community-map-v1', identityId, communityId: entry.id, genesis: entry.genesisHash };
    const prior = await repository.verification.load(key);
    active();
    const disconnected = ['paused', 'unavailable'].includes(transport.backgroundStatus?.().state); // NEW
    const status = disconnected ? { online: false } : await transport.communities.current({ entry, operation: 'availability' }).catch(() => null);
    const health = status?.online ? 'current' : status ? 'offline' : 'failed';
    const snapshot = await read().catch(error => {
        if (['ENOENT','PROOF_PENDING','PEER_DEPENDENCY_PENDING','ETIMEDOUT'].includes(error.code)) return null;
        throw error;
    });
    active();
    const pending = !snapshot || snapshot.pendingTransport;
    const previous = prior?.position, position = snapshot?.accessPosition;
    // NEW: a different head must advance the signed chain, including across coordinator changes.
    const unchanged = previous && position && previous.epoch === position.epoch &&
        previous.sequence === position.sequence && previous.hash === position.hash;
    const older = previous && position && !unchanged &&
        !newerAccessEvidence(position, { ...previous, source: position.source });
    if (pending || older) {
        return { row: prior?.row, status: health === 'offline' ? health : 'failed', lastSync: prior?.lastSync };
    }
    const row = projectCommunity(entry, snapshot, identityId, authorized);
    const revoked = prior?.row?.joined && !row.joined;
    const lastSync = health === 'current' || previous?.hash !== position.hash ? now() : prior?.lastSync;
    // Preserve a signed empty projection on loss or withdrawal so older replies cannot revive a pin.
    const saved = { position: { epoch: position.epoch, sequence: position.sequence, hash: position.hash },
        lastSync, row: retained(row) };
    if (revoked || lastSync !== prior?.lastSync || !unchanged) {
        active();
        await repository.verification.save(key, saved);
        active();
    }
    return { row: snapshot.archived ? null : row, status: revoked ? 'revoked' : health, lastSync };
}
