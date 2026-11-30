(function () { // CHANGE: share the same isolated fixtures with native Chromium tests.
const fixtures = new WeakMap(); // CHANGE

/** Provide native identity sessions and identity-bound rosters to isolated plugin fixtures. */ // CHANGE
function register(users, window, graph = window.graph) { // CHANGE
    if (fixtures.has(users)) return fixtures.get(users); // CHANGE
    const state = { users, graph, window, session: null, generation: 0, nextId: 0 }; // CHANGE
    const listeners = new Set(); // CHANGE
    window.trellisIdentity = { // CHANGE
        getSession: async () => state.session, // CHANGE
        onStatus(listener) { listeners.add(listener); return () => listeners.delete(listener); }, // CHANGE
        async lock() { state.session = null; state.generation++; users._test.applyIdentitySession(null); for (const listener of listeners) listener({ session: null }); } // CHANGE
    }; // CHANGE
    state.emit = session => { state.session = session; users._test.applyIdentitySession(session); for (const listener of listeners) listener({ session }); }; // CHANGE
    fixtures.set(users, state); return state; // CHANGE
} // CHANGE

function fixture(users) { // CHANGE
    const state = fixtures.get(users); if (!state) throw new Error('Register the project identity fixture before seeding members.'); return state; // CHANGE
} // CHANGE

/** Seed accepted project data; this is fixture setup, never a production account-creation path. */ // CHANGE
function seedProject(users, name) { // CHANGE
    const state = fixture(users), user = { id: 'member-' + ++state.nextId, name, portableIdentityId: 'identity-' + name, admin: true, disabled: false, createdAt: Date.now() }; // CHANGE
    users.getDiagramKey({ create: true }); // CHANGE: identify the standalone fixture before enabling managed membership guards.
    const metadata = state.graph?.getDefaultParent(); if (!metadata) throw new Error('Register the fixture graph before loading accepted membership.'); // CHANGE
    const value = metadata.value?.nodeType === 1 ? metadata.value.cloneNode(true) : state.window.document.implementation.createDocument('', '', null).createElement('object'); // CHANGE
    value.setAttribute('trellis_users_json', JSON.stringify({ schemaVersion: 1, usersEnabled: true, users: [user], pendingUsers: [], invites: [], accessRequests: [], accessMessages: [] })); const seed=() => {metadata.value=value;}; if (state.graph.__trellisLocalView) state.graph.__trellisLocalView.apply(seed); else seed(); // CHANGE: trusted fixture genesis enters the authored boundary before any personal projection refresh.
    signIn(users, name); return { ok: true, enabled: true, user: users.getCurrentUser() }; // CHANGE
} // CHANGE

function addMember(users, name, admin) { // CHANGE
    const state = fixture(users), store = users._test.readStore(); // CHANGE
    const user = { id: 'member-' + ++state.nextId, name, portableIdentityId: 'identity-' + name, admin: !!admin, disabled: false, createdAt: Date.now() }; // CHANGE
    store.users.push(user); users._test.writeStore(store); return { ok: true, user }; // CHANGE
} // CHANGE

/** Select the authenticated identity, then let production code resolve its accepted membership. */ // CHANGE
function signIn(users, name) { // CHANGE
    const state = fixture(users), user = users._test.readStore().users.find(user => user.name === name); // CHANGE
    state.emit({ identityId: user?.portableIdentityId || 'identity-' + name, username: name, generation: ++state.generation }); // CHANGE
    return users.getCurrentUser() ? { ok: true, user: users.getCurrentUser() } : { ok: false, reason: 'No active project membership.' }; // CHANGE
} // CHANGE

async function acceptInvite(users, input) { // CHANGE
    const state = fixture(users), invite = users._test.readStore().invites.find(invite => invite.email === input.email); // CHANGE
    signIn(users, input.name); // CHANGE
    return users.finishIdentityJoin({ email: input.email, code: input.code, displayName: input.name, userId: invite?.pendingUserId, identityId: state.session.identityId, generation: state.session.generation }); // CHANGE
} // CHANGE

const api = { register, seedProject, addMember, signIn, acceptInvite }; // CHANGE
if (typeof module === 'object' && module.exports) module.exports = api; else globalThis.identityFixture = api; // CHANGE
})(); // CHANGE
