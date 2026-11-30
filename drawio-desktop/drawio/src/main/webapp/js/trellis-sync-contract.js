/** Shared wire contract. Loaded before plugins and imported unchanged by the main process. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const garden = 5, community = 2; // CHANGE: explicit re-registration is required for previous garden contracts.
    const supportedGardens = Object.freeze([5]); // CHANGE: one current garden engine; retained data is not silently converted.
    const capabilities = Object.freeze({ peerProposals: true, communities: true, takeover: true, backup: true, handoff: true }); // CHANGE: unpublished collaboration candidate; distribution requires the exact-source final acceptance gate.
    const contractRevision = 3, submissionStatuses = Object.freeze(['preserved', 'awaiting', 'accepted', 'rejected', 'conflict']); // CHANGE: scoped review and audited reversals require matching participant builds.
    const coordinatorExtensions = Object.freeze({ changeReviews: 1, journals: 1, memberMessaging: 1, memberEditing: 2, csaSeasons: 2, csaCalendar: 1, ownerWorkspaces: 2, ownerSettlements: 1, ownerAccounting: 1, seedRequests: 1, seedRequestRecovery: 1, seedRequestWithdrawal: 1, boundedExchange: 1, privateCoordination: 1, ownerInventories: 1, inventory: 1, exchangeDiscovery: 1, exchangeDirectory: 1, exchangeInbox: 1, deviceRevocation: 1, personalProfiles: 1 }); // CHANGE: successors must implement all accepted domains before acknowledging handoff.
    const compatibility = Object.freeze({ contractRevision, garden, community, features: Object.freeze(Object.keys(capabilities).sort()) }); // CHANGE: signed participant heads bind this complete contract independently of development flags.
    function gardenFolder(id, version = garden) { // CHANGE
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid sharing identity.'); // NEW
        if (!supportedGardens.includes(version)) throw new Error('Unsupported Trellis garden protocol. Only protocol 5 is supported. Only protocol 5 is supported.'); // CHANGE
        return 'trellis-v' + version + '-' + id; // CHANGE
    } // NEW
    function requireCapability(name) { // NEW
        if (capabilities[name] !== true) throw Object.assign(new Error('This synchronization capability is not available until coordinator qualification is complete: ' + name + '.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); // NEW
    } // NEW
    root.TrellisSyncContract = Object.freeze({ garden, supportedGardens, community, capabilities, compatibility, coordinatorExtensions, contractRevision, submissionStatuses, gardenFolder, requireCapability }); // CHANGE
})(globalThis); // NEW
