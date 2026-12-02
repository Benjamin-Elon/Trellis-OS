/** Garden association decisions are current project state, independent of transport archives. */ // NEW
import { canonical, digest, inspectDiagram, safeId, hasCanvasAccess } from './trellis-share-protocol.js'; // NEW
import { communityCoordinator } from './trellis-community-protocol.js'; // NEW

/** Validate the authenticated personal author before applying one association intent. */ // NEW
export function applyCommunityProjectCommand(previous, proposal) { // NEW
    const command = proposal.command?.payload, parsed = inspectDiagram(previous.xml); // NEW
    const user = parsed.store.users?.find(user => user.id === proposal.userId && user.portableIdentityId === command?.actorIdentityId && user.admin && !user.disabled); // NEW
    if (!user || !hasCanvasAccess(parsed, user.id, proposal.at) || command?.schema !== 3 || command.authorDeviceId !== proposal.deviceId || command.id !== proposal.id || command.shareId !== proposal.shareId || command.diagramId !== proposal.diagramId) throw new Error('Garden association requires its authenticated administrator.'); // NEW
    if (command.baseCommunity !== digest(canonical(previous.community || null))) throw new Error('The garden association changed while this proposal was pending.'); // NEW
    const community = structuredClone(previous.community || { binding: null, bootstrap: null }); // NEW
    const data = command.data; safeId(data?.communityId); // NEW
    if (command.kind === 'bind') { // NEW
        if (community.binding?.communityId && community.binding.communityId !== data.communityId) throw new Error('Detach the garden from its current community first.'); // NEW
        safeId(data.generation); community.binding = { communityId: data.communityId, generation: community.binding?.communityId ? community.binding.generation : data.generation }; // NEW
    } else if (command.kind === 'unbind') { // NEW
        if (community.binding?.communityId !== data.communityId) throw new Error('Garden community changed.'); // NEW
        safeId(data.generation); community.binding = { communityId: null, generation: data.generation }; community.bootstrap = null; // NEW
    } else if (command.kind === 'bootstrap') { // NEW
        if (community.binding?.communityId !== data.communityId || data.entry?.id !== data.communityId) throw new Error('Garden community changed.'); // NEW
        communityCoordinator(data.entry); community.bootstrap = proposal.command; // NEW
    } else throw new Error('Unsupported garden association command.'); // NEW
    if (command.kind === 'unbind' && previous.backupConsents?.length) { // CHANGE: retain the revision floor while clearing eligibility in the same accepted decision.
        const backupConsents = previous.backupConsents.map(policy => policy.approval.payload.communityId === data.communityId ? { ...policy, acceptance: null, eligible: false, detached: true } : policy); // CHANGE
        return { ...previous, community, backupConsents }; // CHANGE
    } // CHANGE
    return { ...previous, community }; // NEW
} // NEW
