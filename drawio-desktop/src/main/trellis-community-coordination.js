/** Directory coordination uses the existing signed administrator commands and accepted metadata. */ // NEW
import { canonical, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { updateHosting, hostingScope } from './trellis-hosting-policy.js'; // NEW
import { validateUptimeReport, validateUptimeProgress } from './trellis-coordination-state.js'; // NEW

/** Authentication comes from current admitted evidence, never a claimed administrator identity. */ // NEW
export function applyCommunityCoordination(previous, record, genesisHash, coordinator) { // NEW
    const p = record.payload, command = p.data, at = command?.at; // NEW
    if (!previous || previous.archived || p.communityId !== previous.community.id || p.clock !== previous.clock + 1 || canonical(p.parents) !== canonical(previous.heads) || !Number.isSafeInteger(at) || at < 0) throw new Error('Invalid community coordination position.'); // NEW
    const before = previous.coordination || { version: 1, revision: 0, policyRevision: 0, policy: { community: false, hosted: false, preset: 'availability' }, approvals: {}, requests: {}, withdrawn: {}, reports: {}, at }; // NEW
    const next = structuredClone(before), devices = previous.gardens.flatMap(garden => { // NEW
        const proof = previous.evidence.get(garden.anchor.shareId)?.payload; // NEW
        return proof?.binding?.communityId === previous.community.id && proof.binding.generation === garden.bindingGeneration ? proof.members.flatMap(member => member.devices.map(device => ({ ...device, userId: member.identityId }))) : []; // NEW
    }); // NEW
    const member = devices.find(device => device.deviceId === p.authorDeviceId && device.userId === p.actorIdentityId), admin = member && previous.administrators.includes(member.userId) && verifyRecord(record, member.publicKey); // NEW
    const relay = p.actorIdentityId === null && p.authorDeviceId === coordinator?.deviceId && verifyRecord(record, coordinator.publicKey); // NEW
    const scope = hostingScope({ id: p.communityId, genesisHash }, true); // NEW
    if (command.operation === 'report') { // NEW
        if (!relay) throw new Error('Only the accepted directory coordinator may relay uptime.'); // NEW
        const report = command.report, id = report?.payload?.deviceId, source = devices.find(device => device.deviceId === id), host = before.hosting?.offer.payload; // NEW
        validateUptimeReport(report, { shareId: p.communityId, diagramId: p.communityId }, source?.publicKey || (host?.deviceId === id ? host.publicKey : null), at); // NEW
        if (validateUptimeProgress(before.reports[id], report)) next.reports[id] = report; // NEW
    } else { // NEW
        if (!admin || command.revision !== before.policyRevision) throw new Error('Current community-administrator approval and policy revision are required.'); // NEW
        if (command.operation === 'hosting') { // NEW
            const incoming = command.hosting?.enabled === false && before.hosting ? { ...before.hosting, enabled: false, disabledAt: at } : command.hosting; // NEW
            if (before.hosting?.offer.payload.deviceId === coordinator?.deviceId && (!incoming?.enabled || incoming.offer?.payload.deviceId !== before.hosting.offer.payload.deviceId || incoming.offer?.payload.operatorPublicKey !== before.hosting.offer.payload.operatorPublicKey)) throw new Error('Hand off directory coordination before replacing or disabling active hosting.'); // NEW
            next.hosting = { ...updateHosting(before.hosting, incoming, scope, at), approvedBy: member.userId }; next.policy.hosted = next.hosting.enabled; // NEW
        } else if (command.operation === 'policy') { // NEW
            if (!['availability', 'project-first'].includes(command.preset)) throw new Error('Invalid community handoff preference.'); // NEW
            next.policy.preset = command.preset; // NEW
        } else throw new Error('Unsupported community coordination operation.'); // NEW
        next.policyRevision++; // NEW
    } // NEW
    next.revision++; next.at = Math.max(before.at, at); // NEW
    return { ...previous, coordination: next, clock: p.clock, heads: [p.id] }; // NEW
} // NEW
