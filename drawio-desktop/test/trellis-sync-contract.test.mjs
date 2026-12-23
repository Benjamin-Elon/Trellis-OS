/** Independent workflow expectations prevent shared producer/consumer mistakes from agreeing silently. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { SYNC_PROTOCOL, encodeBlock } from '../src/main/trellis-share-protocol.js'; // NEW
import { parseGardenInvitation } from '../src/main/trellis-garden-join-service.js'; // NEW
import { createGardenCommunityService } from '../src/main/trellis-garden-community-service.js'; // NEW
import { canClaimCurrentActivity } from '../src/main/trellis-syncthing-service.js'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { permissionSnapshot } from '../src/main/trellis-permission-policy.js'; // NEW

test('only protocol 6 invitations and namespaces are supported', () => { // CHANGE
    assert.equal(SYNC_PROTOCOL.garden, 6); assert.deepEqual(SYNC_PROTOCOL.supportedGardens, [6]); assert.equal(SYNC_PROTOCOL.community, 3); assert.equal('newGarden' in SYNC_PROTOCOL, false); // CHANGE
    const invite = { schema: 2, contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: 6, deviceId: Array(8).fill('AAAAAAA').join('-'), shareId: 'garden', diagramId: 'diagram', folderId: 'trellis-v6-garden', inviteId: 'invite', pendingUserId: 'member', email: 'member@example.org', code: 'code', expiresAt: Date.now() + 60000, coordinatorPublicKey: 'key', filename: 'Garden.drawio' }; // CHANGE
    assert.equal(SYNC_PROTOCOL.gardenFolder('garden'), 'trellis-v6-garden'); // CHANGE
    assert.equal(parseGardenInvitation(encodeBlock('INVITE', invite)).folderId, 'trellis-v6-garden'); // CHANGE
    assert.throws(() => parseGardenInvitation(encodeBlock('INVITE', { ...invite, contractRevision: 1 })), /current contract/); // CHANGE
    assert.throws(() => parseGardenInvitation(encodeBlock('INVITE', { ...invite, contractRevision: 2 })), /current contract/);
    assert.throws(() => parseGardenInvitation(encodeBlock('INVITE', { ...invite, contractRevision: 3 })), /current contract/); // NEW // NEW: review-aware builds cannot silently share with the preceding contract.
    for (const protocolVersion of [3, 4, 5]) { // CHANGE
        assert.throws(() => SYNC_PROTOCOL.gardenFolder('garden', protocolVersion), /Only protocol 6/); // CHANGE
        assert.throws(() => parseGardenInvitation(encodeBlock('INVITE', { ...invite, protocolVersion, folderId: 'trellis-v' + protocolVersion + '-garden' })), /Only protocol 6/); // CHANGE
    } // CHANGE
    assert.throws(() => parseGardenInvitation(encodeBlock('INVITE', { ...invite, folderId: 'trellis-v4-garden' })), /invalid project details/); // CHANGE
}); // CHANGE

test('coordinator inventory support is explicit and immutable without adding a production capability override', () => { // NEW
    assert.deepEqual(SYNC_PROTOCOL.coordinatorExtensions, { mobileParticipation: 1, mobileCoordination: 1, messageAttachments: 1, offerInquiries: 1, publicDiscovery: 1, communityMembership: 1, fieldProcessing: 1, hostedCoordination: 1, coordinationPolicy: 1, changeReviews: 1, journals: 1, eventsCourses: 1, memberMessaging: 1, memberEditing: 2, memberNames: 3, memberDirectory: 1, csaSeasons: 2, csaCalendar: 1, fulfillment: 1, ownerWorkspaces: 2, projectOwnership: 1, procurement: 2, ownerSettlements: 1, ownerAccounting: 1, seedRequests: 1, seedRequestRecovery: 1, seedRequestWithdrawal: 1, boundedExchange: 1, privateCoordination: 1, ownerInventories: 1, inventory: 1, exchangeDiscovery: 1, exchangeDirectory: 1, exchangeInbox: 1, deviceRevocation: 1, personalProfiles: 1 }); assert.equal(Object.isFrozen(SYNC_PROTOCOL.coordinatorExtensions), true); // CHANGE: preserve independently added procurement support during the proof contract rollout.
    assert.equal(Object.keys(SYNC_PROTOCOL.capabilities).length, 9); // NEW
}); // NEW

test('an explicitly disabled community capability never starts transports or reads retained journals', async () => { // NEW
    const unexpected = () => { throw new Error('Retained community processing was invoked'); }; // NEW
    const service = createGardenCommunityService({ capabilities: { communities: false }, identities: { transport: unexpected, requireSession: unexpected }, library: { catalog: unexpected, verifiedRecords: unexpected } }); // NEW
    await service.refresh('identity'); // NEW
    assert.equal((await service.list()).inactive, true); // NEW
    await assert.rejects(service.create({}), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); // NEW
    assert.equal(Object.keys(SYNC_PROTOCOL.capabilities).length, 9); assert.equal(Object.values(SYNC_PROTOCOL.capabilities).every(value => value === true), true); // CHANGE
}); // NEW

test('cached activity authority expires with an invitation even when accepted XML is unchanged', () => { // NEW
    const store = { usersEnabled: true, users: [{ id: 'admin', admin: true }], invites: [{ pendingUserId: 'pending', status: 'pending', expiresAt: 2000 }] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + JSON.stringify(store).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object><object id="garden" garden_module="1"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const policy = { snapshot: permissionSnapshot(inspectDiagram(xml)), ranks: new Map(), storedUsers: new Set(['admin']), bootstrapKeys: new Set() }, key = '["","garden"]'; // NEW
    assert.equal(canClaimCurrentActivity(policy, 'pending', key, 1000), true); // NEW
    assert.equal(canClaimCurrentActivity(policy, 'pending', key, 2001), false); // NEW
    assert.equal(canClaimCurrentActivity(policy, 'admin', key, 2001), true); // NEW
    assert.equal(policy.ranks.size, 1, 'Only stable roster authority is cached.'); // NEW
}); // NEW
