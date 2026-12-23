/** Shared wire contract. Loaded before plugins and imported unchanged by the main process. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const garden = 6, community = 3; // CHANGE: explicit re-registration is required for previous garden contracts.
    const supportedGardens = Object.freeze([6]); // CHANGE: one current garden engine; retained data is not silently converted.
    const capabilities = Object.freeze({ peerProposals: true, communities: true, takeover: true, backup: true, handoff: true, devicePairing: true, invitationExchange: true, independentMembership: true, automaticField: true }); // CHANGE: unpublished collaboration candidate; distribution requires the exact-source final acceptance gate.
    const contractRevision = 6, submissionStatuses = Object.freeze(['preserved', 'awaiting', 'accepted', 'rejected', 'conflict']); // CHANGE: scoped hosted authority and policy-aware directory succession require matching participant builds.
    const coordinatorExtensions = Object.freeze({ mobileParticipation: 1, mobileCoordination: 1, messageAttachments: 1, offerInquiries: 1, publicDiscovery: 1, communityMembership: 1, fieldProcessing: 1, hostedCoordination: 1, coordinationPolicy: 1, changeReviews: 1, journals: 1, eventsCourses: 1, memberMessaging: 1, memberEditing: 2, memberNames: 3, memberDirectory: 1, csaSeasons: 2, csaCalendar: 1, fulfillment: 1, ownerWorkspaces: 2, projectOwnership: 1, procurement: 2, ownerSettlements: 1, ownerAccounting: 1, seedRequests: 1, seedRequestRecovery: 1, seedRequestWithdrawal: 1, boundedExchange: 1, privateCoordination: 1, ownerInventories: 1, inventory: 1, exchangeDiscovery: 1, exchangeDirectory: 1, exchangeInbox: 1, deviceRevocation: 1, personalProfiles: 1 }); // CHANGE: successors retain directory tenure and encrypted conversation names.
    const compatibility = Object.freeze({ contractRevision, garden, community, plotPolicy: 1, features: Object.freeze(Object.keys(capabilities).sort()) }); // CHANGE: signed participant heads bind this complete contract independently of development flags.
    /** Recreate the same immutable contract and helpers in an owner's verification worker. */ // NEW
    function forWorker(source) { // NEW
        if (!source || !Number.isSafeInteger(source.garden) || !Number.isSafeInteger(source.community) || !Number.isSafeInteger(source.contractRevision) || source.supportedGardens?.length !== 1 || source.supportedGardens[0] !== source.garden || source.compatibility?.garden !== source.garden || source.compatibility.community !== source.community || source.compatibility.contractRevision !== source.contractRevision) throw new Error('Invalid owner verification contract.'); // NEW
        const snapshot = { ...source, supportedGardens: Object.freeze([...source.supportedGardens]), capabilities: Object.freeze({ ...source.capabilities }), compatibility: Object.freeze({ ...source.compatibility, features: Object.freeze([...source.compatibility.features]) }), coordinatorExtensions: Object.freeze({ ...source.coordinatorExtensions }), submissionStatuses: Object.freeze([...source.submissionStatuses]) }; // NEW
        function gardenFolder(id, version = snapshot.garden) { // CHANGE
            if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid sharing identity.'); // NEW
            if (!snapshot.supportedGardens.includes(version)) throw new Error('Unsupported Trellis garden protocol. Only protocol ' + snapshot.garden + ' is supported.'); // CHANGE
            return 'trellis-v' + version + '-' + id; // CHANGE
        } // NEW
        function requireCapability(name) { if (snapshot.capabilities[name] !== true) throw Object.assign(new Error('This synchronization capability is not available until coordinator qualification is complete: ' + name + '.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); } // CHANGE
        return Object.freeze({ ...snapshot, gardenFolder, requireCapability, forWorker }); // NEW
    } // NEW
    root.TrellisSyncContract = forWorker({ garden, supportedGardens, community, capabilities, compatibility, coordinatorExtensions, contractRevision, submissionStatuses }); // CHANGE
})(globalThis); // NEW
