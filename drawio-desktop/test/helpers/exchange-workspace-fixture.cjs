/** Disclosed renderer fixtures exercise presentation without replacing transaction tests. */ // NEW
function installExchangeWorkspaceFixture(window) { // NEW
    const garden = { diagramId: 'alice-project', gardenId: 'garden', name: 'Riverside Garden', canTrade: true }; // NEW
    const otherGarden = { diagramId: 'bob-project', gardenId: 'garden', name: 'Maple Plot' }; // NEW
    const pickup = { id: 'pickup-leap', plannedDate: '2028-02-29', date: '2028-02-29', start: '09:00', end: '10:00', location: '24 Meadow Lane', window: { opensAt: 1, closesAt: 2 } }; // NEW
    const size = { id: 'large', name: 'Large', multiplier: 1, price: 24 }; // NEW
    const quote = { total: 24, currency: 'USD', pickupIds: [pickup.id] }; // NEW
    function season(id, name, owner, member) { // NEW
        const enrollment = { id: id + '-enrollment', member, status: 'accepted', count: 1, sizeId: size.id, quote, collections: {} }; // NEW
        return { id, revision: 1, name, state: 'active', currency: 'USD', communityId: 'community-a', visible: true, acceptedEver: true, sizes: [size], pickups: [{ ...pickup }], enrollments: owner ? { [enrollment.id]: enrollment } : [enrollment], timeZone: 'America/Los_Angeles', capacity: 8, allocations: { [pickup.id]: [{ cropKey: 'Carrots', rows: [{ allocated: 12 }], unit: 'kg' }] }, activityByEnrollment: {} }; // NEW
    } // NEW
    const memberSeason = season('member-season', 'Maple Spring CSA', false, 'alice'), secondSeason = season('second-season', 'Cedar Spring CSA', false, 'alice'), ownerSeason = season('owner-season', 'Riverside Spring CSA', true, 'charlie'); // NEW
    for (const subscriber of [memberSeason, secondSeason]) subscriber.pickups[0].window = { opensAt: Date.UTC(2028,1,29,17), closesAt: Date.UTC(2028,1,29,18) };
    ownerSeason.enrollments.pending = { id: 'pending', member: 'dan', count: 1, status: 'requested', quote, sizeId: size.id }; // NEW
    ownerSeason.pickups.push({ ...pickup, id: 'pickup-future', date: '2030-01-01', plannedDate: '2030-01-01', window: { opensAt: 1893488400000, closesAt: 1893492000000 } }); // NEW
    const seasons = [memberSeason, secondSeason, ownerSeason], records = seasons.map(row => ({ seasonId: row.id, owner: row === ownerSeason, season: row })); // NEW
    const listeners = new Set(), identityListeners = new Set(), lockListeners = new Set(); // NEW
    const offer = { id: 'tomato', name: 'Black Krim tomato', cropRef: 'tomato-crop', varietyRef: '', seeds: 40, owner: 'bob', garden: otherGarden, area: 'Northside', description: 'Saved from our summer crop.', terms: { kind: 'sale', price: { amount: 0 } }, listingDigest: 'a'.repeat(64) }; // NEW
    const ownOffer = { ...offer, id: 'beans', name: 'Blue Lake beans', owner: 'alice', garden, terms: { kind: 'barter' } }; // NEW
    const wanted = { ...offer, id: 'wanted', name: 'Wanted lettuce', owner: 'bob', terms: undefined }; // NEW
    const program = { id: 'public-season', name: 'Oakwood CSA', area: 'Oakwood', currency: 'USD', sizes: [size], pickupDates: [pickup], offerRevision: 1 }; // NEW
    const trade = { id: 'trade', status: 'accepted', parties: ['alice', 'bob'], approvals: ['alice', 'bob'], partyGardens: { alice: [garden] }, termsDigest: 'b'.repeat(64), lines: [{ from: garden, to: otherGarden, seeds: 20, name: 'Blue Lake beans' }, { from: otherGarden, to: garden, seeds: 10, name: 'Black Krim tomato' }], handovers: [0, 1], receipts: [] }; // NEW
    const fixture = { commands: [], reads: [], identity: 'alice', seasons, records, garden, listeners, identityListeners, lockListeners }; // NEW
    window.alert = message => { throw Error(message); }; window.confirm = () => { throw Error('Navigation must preserve session drafts.'); }; // NEW
    window.trellisIdentity = { getSession: async () => ({ identityId: fixture.identity }), onStatus(callback) { identityListeners.add(callback); return () => identityListeners.delete(callback); }, onLocked(callback) { lockListeners.add(callback); return () => lockListeners.delete(callback); } }; // NEW
    window.trellisInventories = { list: async () => ({ gardens: [garden] }), read: async () => ({ garden, canTrade: true, references: {}, seeds: { items: [] }, plans: {} }) }; // NEW
    window.trellisExchange = { // NEW
        status: async () => ({ identityId: fixture.identity, qualified: true, online: true, available: true, currency: 'USD', workflows: { activity: true, csa: true, seedRequests: true, privateCoordination: true } }), // NEW
        list: async input => input?.agreementId ? { trades: [trade], activity: { status: 'Confirm receipt of the seeds.', action: 'trade.receive', line: 1 } } : input?.communityId ? { discovery: { offers: input.communityId === 'community-a' ? [offer, ownOffer] : [{ ...ownOffer, id: 'other-community-listing', name: 'Calendula' }], wants: [wanted], programs: [] } } : { communities: [{ id: 'community-a', name: 'Oakwood' }, { id: 'community-b', name: 'Cedar' }], agreements: [{ id: trade.id, name: 'Maple Plot', garden }] }, // NEW
        inbox: async () => ({ unread: 2, complete: true, rows: [{ id: trade.id, type: 'trade', garden: 'Maple Plot', action: 'trade.receive', line: 1, status: 'Confirm receipt of seeds.', unread: 1 }, { id: 'waiting', type: 'trade', garden: 'Cedar Garden', status: 'Waiting for connection confirmation.' }, { id: 'update', type: 'enrollment', garden: memberSeason.name, seasonId: memberSeason.id, enrollmentId: memberSeason.enrollments[0].id, status: 'Message from producer', unread: 1 }] }), // NEW
        notifications: async input => ({ desktop: input?.desktop === true }), onStatus(callback) { listeners.add(callback); return () => listeners.delete(callback); }, // NEW
        thread: async () => ({ entries: [], next: null }), markRead: async () => ({}), // NEW
        csaList: async input => { fixture.reads.push(input || {}); return { enrollments: input?.communityId === 'community-b' ? [] : records, offers: input?.communityId ? [program] : [], errors: [] }; }, // NEW
        csaRead: async input => { fixture.reads.push(input); const record = records.find(row => row.seasonId === input.seasonId); return { ...record, page: { entries: [], next: null } }; }, // NEW
        csaPending: async () => ({ actions: [] }), operationStatus: async () => ({ state: 'accepted' }), ackActivity: async () => ({ state: 'accepted' }), // NEW
        command: async input => { fixture.commands.push(JSON.parse(JSON.stringify(input))); return { state: 'accepted' }; } // NEW
    }; window.exchangeFixture = fixture; return fixture; // NEW
} // NEW
module.exports = { installExchangeWorkspaceFixture }; // NEW
