/** Private, display-only observations. Neither a role nor its absence authorizes any operation. */
import path from 'node:path';
import { canonical, digest, hasCanvasAccess, inspectDiagram, signRecord, verifyRecord } from './trellis-share-protocol.js';
import { permissions, permissionSnapshot } from './trellis-permission-policy.js';
import { newerAccessEvidence } from './trellis-access-notices.js';
import { readJson } from './trellis-input-policy.js';
import { writeAtomic } from './trellis-file-persistence.js';

export function currentRole(entry, identityId, next, prior = entry.viewerRole) {
    const valid = value => value && value.identityId === identityId && value.userId === entry.workerId &&
        value.shareId === entry.shareId && value.diagramId === entry.diagramId &&
        ['owner', 'coordinator', 'gardener', 'visitor', 'none'].includes(value.role) &&
        Number.isFinite(value.verifiedAt) && value.evidence?.source === 'garden:' + entry.shareId &&
        Number.isSafeInteger(value.evidence.sequence) && typeof value.evidence.epoch === 'string';
    if (!valid(prior)) return valid(next) ? next : null;
    return valid(next) && newerAccessEvidence(next.evidence, prior.evidence) ? next : prior;
}

export function displayRole(value, stale) {
    return value ? { projectOwnership: 1, accessRole: value.role, roleVerifiedAt: value.verifiedAt, roleStale: !!stale } : {};
}

// Build once per accepted document, even when several devices represent one user.
export function acceptedRoles(canvas, accepted, at, diagram = inspectDiagram(accepted.xml)) {
    if (diagram.store.projectOwnership !== 1) return () => null;
    const policy = permissionSnapshot(diagram), observations = new Map();
    const evidence = { source: 'garden:' + canvas.shareId, epoch: accepted.epoch, sequence: accepted.sequence,
        hash: accepted.headHash || '', membershipVersion: canvas.membershipVersion || 0,
        ancestors: (canvas.coordinatorAncestry || []).map(frame => frame.transition?.payload?.parent).filter(Boolean) };
    return userId => {
        if (observations.has(userId)) return observations.get(userId);
        const account = diagram.store.users.find(user => user.id === userId);
        if (!account?.portableIdentityId || account.pending) return null;
        const role = !hasCanvasAccess(diagram, userId, at) ? 'none' : permissions.projectRole(policy, userId, at);
        const value = role && { identityId: account.portableIdentityId, userId, diagramId: canvas.diagramId,
            shareId: canvas.shareId, verifiedAt: at, role, evidence };
        observations.set(userId, value);
        return value;
    };
}

// A distinct one-way folder per device pair. The public directory contains no
// role envelopes, recipient roster extensions or area grants.
export function createRoleDelivery({ profile, channels, localDevice, keys, now }) {
    const published = new Map(), delivered = new Map();
    async function channel(sender, target, shareId) {
        const id = digest(canonical(['project-role-v1', sender, target]));
        const directory = path.join(profile, 'project-roles', id), outgoing = sender === localDevice();
        await channels.configure({ kind: 'project-role', id, directory, devices: [outgoing ? target : sender], outgoing });
        return path.join(directory, digest(shareId) + '.json');
    }
    async function send(canvas, accepted, removed = []) {
        const sender = localDevice();
        if (!accepted || canvas.coordinatorDeviceId !== sender || canvas.pending || canvas.backupOnly) return;
        const stamp = [accepted.epoch, accepted.headHash, accepted.sequence, canvas.membershipVersion].join(':');
        if (!removed.length && published.get(canvas.shareId) === stamp) return;
        const targets = [...canvas.members, ...removed].filter(member => member.deviceId !== sender);
        if (targets.length) {
            const roleFor = acceptedRoles(canvas, accepted, now());
            for (const member of targets) {
                const observation = roleFor(member.userId);
                // A device retirement is not a loss of the human's role.
                if (!observation || (removed.includes(member) && observation.role !== 'none')) continue;
                const target = member.deviceId;
                const key = JSON.stringify([canvas.shareId, target]);
                const version = JSON.stringify([sender, accepted.epoch, canvas.membershipVersion, member.userId,
                    observation.identityId, observation.role]);
                if (delivered.get(key) === version) continue;
                const file = await channel(sender, target, canvas.shareId);
                const record = signRecord({ kind: 'project-role-v1', sender, target, observation }, keys().privateKey);
                await writeAtomic(file, JSON.stringify(record));
                delivered.set(key, version);
            }
        }
        published.set(canvas.shareId, stamp);
    }
    async function receive(entry, identityId) {
        const target = localDevice(), sender = entry.coordinatorDeviceId;
        if (!target || !sender || sender === target || !entry.members?.some(member =>
            member.deviceId === target && member.publicKey === keys().publicKey && member.userId === entry.workerId)) return null;
        const record = await readJson(await channel(sender, target, entry.shareId), 65536).catch(error => {
            if (error.code !== 'ENOENT') throw error;
            return null;
        });
        const data = record?.payload;
        if (data?.kind !== 'project-role-v1' || data.sender !== sender || data.target !== target ||
            !verifyRecord(record, entry.coordinatorPublicKey)) return null;
        return currentRole(entry, identityId, data.observation, null);
    }
    return { send, receive };
}
