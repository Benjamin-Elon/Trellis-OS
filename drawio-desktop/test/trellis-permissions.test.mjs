/** Permission semantics are exercised through both runtime cores and the real journal reducer. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import { publishedGardenPoints } from '../src/main/trellis-map-publications.js';
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { permissions as C, permissionSnapshot, validatePermissionChanges } from '../src/main/trellis-permission-policy.js'; // NEW
import { diffObjects } from '../src/main/trellis-collaboration-protocol.js'; // CHANGE
import { transactCurrent } from './helpers/current-transaction.mjs'; // NEW: security protections run through the replacement validator.
import { invitationPolicyAction } from '../src/main/trellis-collaboration-protocol.js'; // CHANGE
const escaped = value => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); // NEW
const key = id => JSON.stringify(['', id]); // NEW
const gardenReferences = JSON.stringify(globalThis.TrellisReferenceCore.newStore({})); // CHANGE: permission fixtures use one stable current garden definition.
const users = [{ id: 'admin', name: 'Admin', admin: true }, { id: 'owner', name: 'Owner' }, { id: 'gardener', name: 'Gardener' }, { id: 'coordinator', name: 'Coordinator' }, { id: 'visitor', name: 'Visitor' }, { id: 'other', name: 'Other' }, { id: 'disabled', name: 'Disabled', disabled: true }]; // NEW
const store = { usersEnabled: true, users, pendingUsers: [], invites: [] }; // NEW
const grant = (userId, preset) => ({ userId, preset }); // NEW
/** Real XML fixtures keep page identities and dependency calculation on the production path. */ // NEW
function fixture(options = {}) { // NEW
    const values = options.grants || [grant('gardener', 'gardener'), grant('coordinator', 'coordinator'), grant('visitor', 'visitor'), grant('disabled', 'coordinator')]; // NEW
    const cell = (id, parent, attributes = {}, style = '') => '<object id="' + id + '" ' + Object.entries(attributes).map(([name, value]) => name + '="' + escaped(String(value)) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '" style="' + style + '"/></object>'; // NEW
    return '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escaped(JSON.stringify(store)) + '"><mxCell parent="0"/></object>' + // NEW
        cell('garden', '1', { garden_module: '1', trellis_references_json: gardenReferences, trellis_owner_user_id: 'owner', trellis_access_grants_json: JSON.stringify(values) }) + // NEW
        cell('own', 'garden', { tiler_group: '1', trellis_owner_user_id: 'gardener', label: 'Own', linkedTo: 'linked-task' }) + // NEW
        cell('foreign', 'garden', { tiler_group: '1', trellis_owner_user_id: 'other', label: 'Foreign' }) + // NEW
        cell('board', 'garden', { board_key: 'KANBAN_BOARD' }) + // NEW
        cell('own-task', 'board', { kanban_card: '1', createdByUserId: 'gardener', label: 'Own task' }) + // NEW
        cell('foreign-task', 'board', { kanban_card: '1', createdByUserId: 'other', label: 'Foreign task' }) + // NEW
        cell('linked-task', 'board', { kanban_card: '1', linkedTo: 'own', label: 'Linked task' }) + // NEW
        cell('team', '1', { trellis_team_section: '1', trellis_team_id: 'team-a', ...(options.archived ? { trellis_team_archived: '1' } : {}) }) + // NEW
        cell('role', 'team', { trellis_role_user_id: 'visitor', ...(options.inactive ? { trellis_role_inactive: '1' } : {}) }, 'role_card=1;') + '</root></mxGraphModel>'; // NEW
} // NEW
function transact(before, after, actor) { // NEW
    const delta = diffObjects(before, after), base = { schema: 6, userId: actor, sessionId: 'session', deviceId: 'device', at: 1000 }; // CHANGE
    const claim = { ...base, id: 'claim', kind: 'claim', targets: delta.targets, clock: 1, parents: [] }; // NEW
    const edit = { ...base, ...delta, id: 'edit', kind: 'edit', at: 1001, clock: 2, parents: ['claim'], claimIds: ['claim'] }; // NEW
    return transactCurrent(before, [claim, edit], 2000); // NEW
} // NEW

test('ownership preview preserves separate grants and leaves the accepted owner roster intact',()=>{
    const state=structuredClone(permissionSnapshot(inspectDiagram(fixture())));
    state.store.projectOwnership=1;
    state.store.users.find(u=>u.id==='coordinator').admin=true;
    for(const cell of Object.values(state.cells)) if(cell.attributes.garden_module==='1') delete cell.attributes.trellis_owner_user_id;
    const before=JSON.stringify(state.store.users);
    const result=C.ownershipReview(state,'coordinator',1001);
    assert.equal(result.role,'coordinator');
    assert.ok(result.scopes.some(r=>r.role==='Coordinator'));
    assert.deepEqual(result.remainingOwners,['Admin']);
    assert.equal(C.projectRole(state,'coordinator',1001),'owner');
    assert.equal(JSON.stringify(state.store.users),before);
});

test('co-owners can move published garden pins without assuming another publisher identity', () => {
    const store = { usersEnabled: true, projectOwnership: 1, users: ['alice', 'bob', 'visitor'].map(id =>
        ({ id, admin: id !== 'visitor', portableIdentityId: id })) };
    const diagram = (lng, owner, visibility = 'approximate') => {
        const grant = { v: 1, owner, communityId: 'community', generation: 'join-1', visibility };
        const anchor = { v: 1, lat: 48.234, lng, bearing: 45 };
        return inspectDiagram('<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' +
            escaped(JSON.stringify(store)) + '"><mxCell parent="0"/></object><object id="g" garden_module="1" trellis_geographic_anchor="' +
            escaped(JSON.stringify(anchor)) + '" trellis_geographic_publication="' + escaped(JSON.stringify(grant)) +
            '"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>');
    };
    const snapshot = (...args) => permissionSnapshot(diagram(...args));
    for (const publisher of ['alice', 'bob']) {
        const before = snapshot(11, publisher), after = snapshot(12, publisher);
        for (const actor of ['alice', 'bob', 'visitor']) {
            assert.equal(C.validateTransition(before, after, actor, 1000).allowed, actor !== 'visitor');
            assert.equal(C.validateTransition(before, snapshot(12, publisher, 'exact'), actor, 1000).allowed, actor === publisher);
        }
    }
    const points = () => publishedGardenPoints(diagram(12, 'bob'), { communityId: 'community', generation: 'join-1' }, [{ userId: 'bob' }]);
    assert.equal(points().length, 1);
    store.users[1].admin = false;
    assert.equal(C.validateTransition(snapshot(11, 'bob'), snapshot(12, 'bob'), 'alice', 1000).allowed, true);
    assert.equal(points().length, 0, 'moving a stale pin must not reactivate a former owner’s publication');
});

/** Only a validated new garden may supply planting creation authority before publication. */ // NEW
test('pending garden creation authorizes its creator without trusting proposed authority', () => { // NEW
    const before = permissionSnapshot(inspectDiagram(fixture())); // NEW
    const garden = { ...before.cells[key('garden')], id: 'new', key: key('new'), attributes: { garden_module: '1', trellis_owner_user_id: 'owner' } }; // NEW
    const project = (cell, accounts = before.store) => C.snapshot({ store: accounts, cells: [...Object.values(before.cells), cell] }); // NEW
    const pending = (after, actor = 'owner', target = garden.key) => C.authorizePendingCreation(before, after, actor, 'createPlanting', target, 1001, { policy: before }); // NEW
    assert.equal(pending(project(garden)).allowed, true); // NEW
    const adminGarden = { ...garden, attributes: { ...garden.attributes, trellis_owner_user_id: 'admin' } }; // NEW
    assert.equal(pending(project(adminGarden), 'admin').allowed, true); // NEW
    assert.equal(pending(project({ ...adminGarden, parent: key('missing') }), 'admin').allowed, false); // NEW
    const revoked = C.snapshot({ ...before, store: { ...before.store, users: before.store.users.map(user => user.id === 'owner' ? { ...user, disabled: true } : user) }, cells: Object.values(before.cells) }); // NEW
    assert.equal(C.authorizePendingCreation(before, project(garden), 'owner', 'createPlanting', garden.key, 1002, { policy: revoked }).allowed, false); // NEW
    assert.equal(pending(before).allowed, false); // NEW
    assert.equal(pending(project(garden), 'admin', key('garden')).allowed, false); // NEW
    for (const attributes of [{ garden_bed: '1' }, { garden_module: '1' }, { garden_module: '1', trellis_owner_user_id: 'other' }]) { // NEW
        assert.equal(pending(project({ ...garden, attributes }), 'admin').allowed, false); // NEW
    } // NEW
    const forged = { ...garden, attributes: { ...garden.attributes, trellis_access_grants_json: JSON.stringify([grant('visitor', 'gardener')]) } }; // NEW
    assert.equal(pending(project(forged), 'visitor').allowed, false); // NEW
    const promoted = { ...store, users: users.map(user => user.id === 'visitor' ? { ...user, admin: true } : user) }; // NEW
    assert.equal(pending(project({ ...garden, parent: key('foreign') }, promoted), 'visitor').allowed, false); // NEW
}); // NEW
/** Realistic companion facts exercise physical garden identity independently of stored role hints. */ // CHANGE
function membershipFixture(options = {}) { // CHANGE
    const original = permissionSnapshot(inspectDiagram(fixture())), facts = Object.values(original.cells).filter(cell => !['team', 'role'].includes(cell.id)).map(cell => ({ ...cell })); // CHANGE
    const make = (id, parent, attributes, style = '') => ({ key: key(id), id, pageId: '', parent: key(parent), attributes, style, vertex: true }); // CHANGE
    const garden = facts.find(cell => cell.id === 'garden'), human = [grant('coordinator', 'coordinator'), ...(options.individual ? [grant('visitor', options.individual)] : [])]; // CHANGE
    garden.attributes = { ...garden.attributes, trellis_team_module_id: 'people', trellis_access_grants_json: JSON.stringify([...human, { subjectType: 'team', teamId: 'a', preset: options.source || 'visitor' }, { subjectType: 'team', teamId: 'b', preset: options.target || 'coordinator' }]) }; // CHANGE
    facts.push(make('people', '1', { team_module: '1', trellis_garden_module_id: 'garden', trellis_owner_user_id: 'owner', trellis_access_grants_json: JSON.stringify(human) }), make('a', 'people', { trellis_team_section: '1', trellis_team_id: 'a', label: 'Propagation' }), make('b', 'people', { trellis_team_section: '1', trellis_team_id: 'b', label: 'Harvest' }), make('role', 'a', { trellis_role_user_id: 'visitor', trellis_role_garden_module_id: 'garden', trellis_role_team_module_id: 'people' }, 'role_card=1;')); // CHANGE
    if (options.external) facts.push(make('external', '1', { module: '1', label: 'South Garden board', trellis_owner_user_id: 'other', trellis_access_grants_json: JSON.stringify([{ subjectType: 'team', teamId: 'b', preset: 'gardener' }, ...(options.externalManager ? [grant('owner', 'coordinator')] : [])]) })); // CHANGE
    const before = C.snapshot({ store, cells: facts }), next = Object.values(before.cells).map(cell => cell.id === 'role' ? { ...cell, parent: key('b') } : cell); // CHANGE
    return { before, after: C.snapshot({ store, cells: next }) }; // CHANGE
} // CHANGE
function alterMembership(state, transform) { return C.snapshot({ store: state.store, cells: transform(Object.values(state.cells)) }); } // CHANGE
function membershipXml(state) { // CHANGE
    return '<mxGraphModel><root>' + Object.values(state.cells).map(cell => { // CHANGE
        const attrs = { ...cell.attributes, ...(cell.id === '1' ? { trellis_users_json: JSON.stringify(state.store) } : {}) }; delete attrs.id; // CHANGE
        return '<object id="' + cell.id + '" ' + Object.entries(attrs).map(([name, value]) => name + '="' + escaped(String(value)) + '"').join(' ') + '><mxCell ' + (cell.parent ? 'parent="' + state.cells[cell.parent].id + '" ' : '') + (cell.vertex ? 'vertex="1" ' : '') + 'style="' + escaped(cell.style) + '"/></object>'; // CHANGE
    }).join('') + '</root></mxGraphModel>'; // CHANGE
} // CHANGE

test('team transfers require garden-wide access management, including unchanged-access transfers', () => { // CHANGE
    for (const options of [{}, { individual: 'coordinator' }]) { // CHANGE
        const { before, after } = membershipFixture(options); // CHANGE
        for (const actor of ['admin', 'owner', 'coordinator']) assert.equal(C.validateTransition(before, after, actor, 1000).allowed, true, actor); // CHANGE
        for (const actor of ['gardener', 'visitor', 'other', 'disabled']) assert.equal(C.validateTransition(before, after, actor, 1000).allowed, actor === 'visitor' && options.individual === 'coordinator', actor); // CHANGE
        const report = C.analyzeMembershipTransition(before, after, 'owner', 1000); // CHANGE
        assert.equal(report.memberships.length, 1); assert.equal(report.accessChanges.length > 0, !options.individual); // CHANGE
    } // CHANGE
    const { before, after } = membershipFixture(), contentOnly = alterMembership(before, cells => cells.map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([{ userId: 'gardener', capabilities: ['manage_scope_content'] }]) } } : cell)); // CHANGE
    assert.equal(C.analyzeMembershipTransition(before, after, 'gardener', 1000, { policy: contentOnly }).allowed, false); // CHANGE
}); // CHANGE

test('team membership cannot grant or revoke access outside the mover’s prior authority', () => { // CHANGE
    for (const externalManager of [false, true]) { // CHANGE
        const { before, after } = membershipFixture({ external: true, externalManager }); // CHANGE
        for (const [from, to] of [[before, after], [after, before]]) { // CHANGE
            const report = C.analyzeMembershipTransition(from, to, 'owner', 1000); // CHANGE
            assert.equal(report.allowed, externalManager); if (!externalManager) assert.match(report.reason, /South Garden board/); // CHANGE
            assert.equal(C.validateTransition(from, to, 'owner', 1000).allowed, externalManager); // CHANGE
            assert.equal(C.validateTransition(from, to, 'admin', 1000).allowed, true); // CHANGE
        } // CHANGE
    } // CHANGE
    const { before, after } = membershipFixture(), elevated = alterMembership(after, cells => cells.map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([grant('visitor', 'coordinator')]) } } : cell)); // CHANGE
    assert.equal(C.validateTransition(before, elevated, 'visitor', 1000).allowed, false); // CHANGE
}); // CHANGE

test('membership previews distinguish Visitor and None and account for secondary and individual grants', () => { // CHANGE
    const { before } = membershipFixture({ source: 'visitor', target: 'visitor' }); // CHANGE
    const noTeamGrant = alterMembership(before, cells => cells.map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([{ subjectType: 'team', teamId: 'a', preset: 'visitor' }]) } } : cell)); // CHANGE
    const left = alterMembership(noTeamGrant, cells => cells.map(cell => cell.id === 'role' ? { ...cell, parent: key('b') } : cell)); // CHANGE
    const delta = C.analyzeMembershipTransition(noTeamGrant, left, 'owner', 1000).accessChanges.find(change => change.key === key('garden')); // CHANGE
    assert.equal(delta.before.label, 'Visitor'); assert.equal(delta.after.label, 'None'); assert.deepEqual(delta.before.capabilities, delta.after.capabilities); // CHANGE
    const linked = alterMembership(noTeamGrant, cells => cells.map(cell => ['a', 'role'].includes(cell.id) ? { ...cell, attributes: { ...cell.attributes, linkedTo: cell.id === 'a' ? 'role' : 'a' } } : cell)); // CHANGE
    const retained = alterMembership(linked, cells => cells.map(cell => cell.id === 'role' ? { ...cell, parent: key('b') } : cell)); // CHANGE
    assert.deepEqual(C.analyzeMembershipTransition(linked, retained, 'owner', 1000).accessChanges, []); // CHANGE
    const { before: start } = membershipFixture(); // CHANGE
    const secondary = alterMembership(start, cells => cells.map(cell => ['b', 'role'].includes(cell.id) ? { ...cell, attributes: { ...cell.attributes, linkedTo: cell.id === 'b' ? 'role' : 'b' } } : cell)); // CHANGE
    assert.equal(C.analyzeMembershipTransition(start, secondary, 'owner', 1000).accessChanges.some(change => change.after.label === 'Coordinator'), true); // CHANGE
    assert.equal(C.validateTransition(start, secondary, 'visitor', 1000).allowed, false); // CHANGE
}); // CHANGE

test('membership review compares capabilities even when the displayed permission label is unchanged', () => { // CHANGE
    const { before } = membershipFixture(); // CHANGE
    const adminBefore = alterMembership(before, cells => cells.map(cell => cell.id === 'role' ? { ...cell, attributes: { ...cell.attributes, trellis_role_user_id: 'admin' } } : cell)); // CHANGE
    const adminAfter = alterMembership(adminBefore, cells => cells.map(cell => cell.id === 'role' ? { ...cell, parent: key('b') } : cell)); // CHANGE
    assert.deepEqual(C.analyzeMembershipTransition(adminBefore, adminAfter, 'admin', 1000).accessChanges, [], 'Coordinator to Coordinator with identical capabilities is not an access change'); // CHANGE
    const custom = alterMembership(before, cells => cells.map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([{ userId: 'visitor', capabilities: ['edit_task_details'] }, { subjectType: 'team', teamId: 'a', preset: 'visitor' }, { subjectType: 'team', teamId: 'b', preset: 'gardener' }]) } } : cell)); // CHANGE
    const moved = alterMembership(custom, cells => cells.map(cell => cell.id === 'role' ? { ...cell, parent: key('b') } : cell)); // CHANGE
    const change = C.analyzeMembershipTransition(custom, moved, 'admin', 1000).accessChanges.find(item => item.key === key('garden')); // CHANGE
    assert.equal(change.before.label, 'Gardener'); assert.equal(change.after.label, 'Gardener'); assert.ok(change.after.capabilities.some(capability => !change.before.capabilities.includes(capability))); // CHANGE
}); // CHANGE

test('one role card per user and garden includes archives and cannot be bypassed with metadata changes', () => { // CHANGE
    const { before, after } = membershipFixture(), role = before.cells[key('role')]; // CHANGE
    for (const archive of [false, true]) { // CHANGE
        const duplicate = alterMembership(before, cells => [...cells, { ...role, key: key('duplicate'), id: 'duplicate', parent: key('b'), attributes: archive ? { ...role.attributes, trellis_role_user_id: '', trellis_role_archived_user_id: 'visitor', trellis_role_inactive: '1' } : role.attributes }]); // CHANGE
        assert.match(C.validateTransition(before, duplicate, 'admin', 1000).reason, /one role card/); // CHANGE
    } // CHANGE
    for (const attributes of [{ trellis_role_garden_module_id: 'foreign' }, { trellis_role_team_module_id: 'foreign' }]) { // CHANGE
        const forged = alterMembership(after, cells => cells.map(cell => cell.id === 'role' ? { ...cell, attributes: { ...cell.attributes, ...attributes } } : cell)); // CHANGE
        assert.match(C.validateTransition(before, forged, 'admin', 1000).reason, /does not match/); // CHANGE
    } // CHANGE
    const archived = alterMembership(before, cells => cells.map(cell => cell.id === 'role' ? { ...cell, attributes: { ...cell.attributes, trellis_role_user_id: '', trellis_role_archived_user_id: 'visitor', trellis_role_inactive: '1' } } : cell)); // CHANGE
    assert.equal(C.validateTransition(before, archived, 'owner', 1000).allowed, true); assert.equal(C.validateTransition(archived, before, 'owner', 1000).allowed, true); // CHANGE
    const deleted = alterMembership(before, cells => cells.filter(cell => cell.id !== 'role')); // CHANGE
    assert.equal(C.validateTransition(before, deleted, 'owner', 1000).allowed, true); assert.equal(C.validateTransition(before, deleted, 'visitor', 1000).allowed, false); // CHANGE
}); // CHANGE

test('standalone teams require an admin and membership policy agrees across browser, XML and signed transactions', t => { // CHANGE
    const { before, after } = membershipFixture(), standalone = state => alterMembership(state, cells => cells.map(cell => ['role', 'people'].includes(cell.id) ? { ...cell, attributes: Object.fromEntries(Object.entries(cell.attributes).filter(([name]) => !['trellis_garden_module_id', 'trellis_role_garden_module_id'].includes(name))) } : cell)); // CHANGE
    for (const actor of ['owner', 'coordinator', 'visitor']) assert.equal(C.analyzeMembershipTransition(standalone(before), standalone(after), actor, 1000).allowed, false); // CHANGE
    assert.equal(C.analyzeMembershipTransition(standalone(before), standalone(after), 'admin', 1000).allowed, true); // CHANGE
    const dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); dom.window.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/trellis-permission-core.js', import.meta.url), 'utf8')); // CHANGE
    const browser = dom.window.TrellisPermissionCore, input = JSON.stringify([before, after]); // CHANGE
    for (const actor of ['owner', 'coordinator', 'visitor', 'admin']) { // CHANGE
        assert.equal(JSON.stringify(browser.analyzeMembershipTransition(before, after, actor, 1000)), JSON.stringify(C.analyzeMembershipTransition(before, after, actor, 1000))); // CHANGE
        const from = membershipXml(before), to = membershipXml(after), allowed = actor !== 'visitor'; // CHANGE
        const result = validatePermissionChanges(from, to, actor, 1000); assert.equal(result.allowed, allowed, actor + ': ' + result.reason); assert.equal(transact(from, to, actor).accepted.includes('edit'), allowed); // CHANGE
    } // CHANGE
    assert.equal(JSON.stringify([before, after]), input); // CHANGE
}); // CHANGE

test('automatic Unassigned cards and team renames do not invent effective access changes', () => { // CHANGE
    const { before } = membershipFixture(), role = before.cells[key('role')]; // CHANGE
    const unassigned = alterMembership(before, cells => cells.filter(cell => cell.id !== 'role').map(cell => cell.id === 'a' ? { ...cell, attributes: { ...cell.attributes, trellis_team_unassigned: '1' } } : cell)); // CHANGE
    const joined = alterMembership(unassigned, cells => [...cells, role]); // CHANGE
    assert.deepEqual(C.analyzeMembershipTransition(unassigned, joined, 'owner', 1000).accessChanges, []); // CHANGE
    const renamed = alterMembership(before, cells => cells.map(cell => cell.id === 'a' ? { ...cell, attributes: { ...cell.attributes, label: 'Renamed team' } } : cell)); // CHANGE
    assert.deepEqual(C.analyzeMembershipTransition(before, renamed, 'gardener', 1000).memberships, []); // CHANGE
    const secondGarden = { ...before.cells[key('garden')], key: key('garden-two'), id: 'garden-two', attributes: { garden_module: '1', trellis_owner_user_id: 'admin', trellis_team_module_id: 'people-two' } }; // CHANGE
    const secondTeam = { ...before.cells[key('people')], key: key('people-two'), id: 'people-two', attributes: { team_module: '1', trellis_garden_module_id: 'garden-two', trellis_owner_user_id: 'admin' } }; // CHANGE
    const secondRole = { ...role, key: key('role-two'), id: 'role-two', parent: key('people-two'), attributes: { trellis_role_user_id: 'visitor', trellis_role_garden_module_id: 'garden-two', trellis_role_team_module_id: 'people-two' } }; // CHANGE
    const multiple = alterMembership(before, cells => [...cells, secondGarden, secondTeam, secondRole]); // CHANGE
    const result = C.validateTransition(before, multiple, 'admin', 1000); assert.equal(result.allowed, true, result.reason); // CHANGE
}); // CHANGE

test('current accepted grants and concurrent cards participate even when the canvas is stale', () => { // CHANGE
    const { before, after } = membershipFixture(), external = membershipFixture({ external: true }).before; // CHANGE
    const externalReport = C.analyzeMembershipTransition(before, after, 'owner', 1000, { policy: external }); // CHANGE
    assert.equal(externalReport.allowed, false); assert.match(externalReport.reason, /South Garden board/); // CHANGE
    const individual = membershipFixture({ individual: 'coordinator' }).before; // CHANGE
    assert.deepEqual(C.analyzeMembershipTransition(before, after, 'owner', 1000, { policy: individual }).accessChanges, []); // CHANGE
    const empty = alterMembership(before, cells => cells.filter(cell => cell.id !== 'role')), role = before.cells[key('role')]; // CHANGE
    const accepted = alterMembership(empty, cells => [...cells, { ...role, id: 'peer-role', key: key('peer-role') }]); // CHANGE
    const duplicate = C.analyzeMembershipTransition(empty, before, 'admin', 1000, { policy: accepted }); // CHANGE
    assert.equal(duplicate.allowed, false); assert.match(duplicate.reason, /one role card/); // CHANGE
}); // CHANGE

test('pending role associations use garden management authority without authorizing role scope grants', () => { // CHANGE
    const { before } = membershipFixture(), empty = alterMembership(before, cells => cells.filter(cell => cell.id !== 'role')); // CHANGE
    for (const actor of ['owner', 'coordinator', 'admin']) { // CHANGE
        assert.equal(C.authorizePendingCreation(empty, before, actor, 'manageTeamMembership', key('role'), 1000).allowed, true); // CHANGE
        assert.equal(C.validateTransition(empty, before, actor, 1000).allowed, true); // CHANGE
    } // CHANGE
    assert.equal(C.authorizePendingCreation(empty, before, 'gardener', 'manageTeamMembership', key('role'), 1000).allowed, false); // CHANGE
    const forged = alterMembership(before, cells => cells.map(cell => cell.id === 'role' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([grant('visitor', 'coordinator')]) } } : cell)); // CHANGE
    assert.equal(C.validateTransition(empty, forged, 'owner', 1000).allowed, false); // CHANGE
}); // CHANGE

test('invitation role ceiling is the intersection of the sender’s selected areas', () => { // CHANGE
    const snapshot = permissionSnapshot(inspectDiagram(fixture())); // CHANGE
    const second = { ...snapshot.cells[key('garden')], key: key('second'), id: 'second', attributes: { garden_module: '1', trellis_owner_user_id: 'other', trellis_access_grants_json: JSON.stringify([grant('owner', 'gardener')]) } }; // CHANGE
    const policy = C.snapshot({ store, cells: [...Object.values(snapshot.cells), second] }); // CHANGE
    assert.deepEqual(C.invitationOptions(policy, 'owner', [key('garden'), key('second')], 1000).roles, ['visitor']); // CHANGE
    assert.equal(C.invitationOptions(policy, 'owner', [key('garden'), key('second')], 1000).allowCoordination, false); // CHANGE
    assert.deepEqual(C.invitationOptions(policy, 'coordinator', [key('garden'), key('board')], 1000).roles, ['visitor', 'gardener']); // CHANGE
    assert.deepEqual(C.invitationOptions(policy, 'visitor', [key('garden')], 1000).roles, []); // CHANGE
    assert.deepEqual(C.invitationOptions(policy, 'admin', [key('garden'), key('second')], 1000).roles, ['visitor', 'gardener', 'coordinator']); // CHANGE
    assert.deepEqual(C.invitationOptions(policy, 'admin', [key('missing')], 1000).roles, []); // CHANGE
}); // CHANGE

test('pending grants match the invited person and cleanup survives loss of the sender’s access', () => { // CHANGE
    const before = fixture(), parsed = inspectDiagram(before), garden = parsed.cells.find(cell => cell.id === 'garden').node; // CHANGE
    const invite = { id: 'invite', pendingUserId: 'new-member', email: 'invite@example.org', preset: 'visitor', capabilities: [], createdBy: 'gardener', scopeCellIds: ['garden'], status: 'pending', expiresAt: 2000, codeSalt: 'salt', codeHash: 'hash' }; // CHANGE
    const metadata = parsed.cells.find(cell => cell.id === '1').node, priorGrants = JSON.parse(garden.getAttribute('trellis_access_grants_json')); // CHANGE
    const write = (nextStore, grants) => { metadata.setAttribute('trellis_users_json', JSON.stringify(nextStore)); garden.setAttribute('trellis_access_grants_json', JSON.stringify(grants)); return parsed.document.serialize(); }; // CHANGE
    const pending = { ...store, invites: [invite], pendingUsers: [{ id: invite.pendingUserId, email: invite.email, invitedBy: 'gardener' }] }; // CHANGE
    const selected = [...priorGrants, grant(invite.pendingUserId, 'visitor')]; // CHANGE
    const invited = write(pending, selected); // CHANGE
    assert.equal(validatePermissionChanges(before, invited, 'gardener', 1000).allowed, true); // CHANGE
    assert.equal(transact(before, invited, 'gardener').accepted.includes('edit'), true); // CHANGE
    assert.equal(validatePermissionChanges(before, write(pending, priorGrants), 'gardener', 1000).allowed, false); // CHANGE
    assert.equal(validatePermissionChanges(before, write(pending, [...priorGrants, grant(invite.pendingUserId, 'gardener')]), 'gardener', 1000).allowed, false); // CHANGE
    const duplicate = { ...invite, email: 'invite@example.org', pendingUserId: 'other' }; // CHANGE
    const invalid = { ...pending, invites: [duplicate], pendingUsers: [{ id: 'other', email: duplicate.email, invitedBy: 'gardener' }] }; // CHANGE
    assert.equal(validatePermissionChanges(before, write(invalid, [...priorGrants, grant('other', 'visitor')]), 'gardener', 1000).allowed, false); // CHANGE
    const downgraded = selected.filter(entry => entry.userId !== 'gardener'), revokedAuthority = write(pending, downgraded); // CHANGE
    assert.equal(C.validatePendingInvitation(permissionSnapshot(inspectDiagram(revokedAuthority)), invite, 1000).allowed, false); // CHANGE
    const cleaned = write({ ...pending, pendingUsers: [], invites: [{ ...invite, status: 'revoked' }] }, downgraded.filter(entry => entry.userId !== invite.pendingUserId)); // CHANGE
    assert.equal(validatePermissionChanges(revokedAuthority, cleaned, 'gardener', 1000).allowed, true); // CHANGE
    assert.equal(invitationPolicyAction(revokedAuthority, cleaned, 'gardener', 1000, [key('garden')]), true); // CHANGE
    assert.equal(invitationPolicyAction(revokedAuthority, cleaned, 'gardener', 1000, [key('board')]), false); // CHANGE
}); // CHANGE

test('only the garden owner or project admin may change personal coordination eligibility', () => { // CHANGE
    const before = fixture(), appointment = { ...grant('gardener', 'gardener'), capabilities: [C.COORDINATE] }; // CHANGE
    const after = fixture({ grants: [appointment, grant('coordinator', 'coordinator'), grant('visitor', 'visitor'), grant('disabled', 'coordinator')] }); // CHANGE
    assert.equal(validatePermissionChanges(before, after, 'owner', 1000).allowed, true); // CHANGE
    assert.equal(validatePermissionChanges(before, after, 'admin', 1000).allowed, true); // CHANGE
    assert.equal(validatePermissionChanges(before, after, 'coordinator', 1000).allowed, false); // CHANGE
    assert.equal(validatePermissionChanges(after, before, 'coordinator', 1000).allowed, false); // CHANGE
    assert.deepEqual(C.effectiveCapabilities(permissionSnapshot(inspectDiagram(after)), 'gardener', key('garden'), 1000), C.effectiveCapabilities(permissionSnapshot(inspectDiagram(before)), 'gardener', key('garden'), 1000)); // CHANGE
}); // CHANGE

test('browser and main cores agree on action permissions for every existing user category', t => { // NEW
    const dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); // NEW
    dom.window.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/trellis-permission-core.js', import.meta.url), 'utf8')); // NEW
    const server = permissionSnapshot(inspectDiagram(fixture())), browser = dom.window.TrellisPermissionCore; // NEW
    const represented = browser.snapshot({ store: server.store, cells: Object.values(server.cells) }); // NEW
    for (const [actor, action, target, expected] of [ // NEW
        ['admin', 'edit', 'foreign', true], ['gardener', 'edit', 'own', true], ['gardener', 'edit', 'foreign', false], // NEW
        ['coordinator', 'edit', 'foreign', true], ['visitor', 'edit', 'foreign', false], ['disabled', 'edit', 'foreign', false], // NEW
        ['other', 'edit', 'foreign', true], ['owner', 'manageAccess', 'garden', true], ['coordinator', 'transferOwnership', 'garden', false], // NEW
        ['gardener', 'editTaskDetails', 'own-task', true], ['gardener', 'editTaskDetails', 'foreign-task', false], // NEW
        ['gardener', 'editTaskDetails', 'linked-task', true], ['gardener', 'manageAccess', 'own', false], // NEW
        ['gardener', 'createPlanting', 'garden', true], ['gardener', 'add', 'garden', false], ['owner', 'configureCircleLimits', 'garden', true] // NEW
    ]) { // NEW
        assert.equal(C.authorize(server, actor, action, key(target), 1000).allowed, expected, actor + ':' + action + ':' + target); // NEW
        assert.equal(browser.authorize(represented, actor, action, key(target), 1000).allowed, expected); // NEW
    } // NEW
}); // NEW

test('a coordination rank cannot authorize changing another user’s planting or task', () => { // NEW
    const before = fixture(), snapshot = permissionSnapshot(inspectDiagram(before)); // NEW
    assert.equal(C.authority(snapshot, 'gardener', key('foreign'), 1000), 1); // NEW
    for (const label of ['Foreign', 'Foreign task']) { // NEW
        const after = before.replace('label="' + label + '"', 'label="Unauthorized"'); // NEW
        assert.equal(validatePermissionChanges(before, after, 'gardener', 1001).allowed, false); // NEW
        const result = transact(before, after, 'gardener'); assert.deepEqual(result.accepted, []); assert.equal(result.xml, before); // NEW
        assert.equal(transact(before, after, 'coordinator').accepted.includes('edit'), true); // NEW
    } // NEW
}); // NEW

test('team membership is authoritative even when stale derived mirrors remain stored', () => { // NEW
    const grants = [{ subjectType: 'team', teamId: 'team-a', preset: 'coordinator' }, { userId: 'visitor', derived: true, sourceTeamIds: ['team-a'], preset: 'coordinator' }]; // NEW
    for (const [options, expected] of [[{}, true], [{ archived: true }, false], [{ inactive: true }, false]]) { // NEW
        const xml = fixture({ grants, ...options }), snapshot = permissionSnapshot(inspectDiagram(xml)); // NEW
        assert.equal(C.authorize(snapshot, 'visitor', 'edit', key('foreign'), 1000).allowed, expected); // NEW
        assert.equal(transact(xml, xml.replace('label="Foreign"', 'label="Team edit"'), 'visitor').accepted.includes('edit'), expected); // NEW
    } // NEW
}); // NEW

test('combined changes reject atomically and a proposal cannot grant itself authority', () => { // NEW
    const before = fixture(), mixed = before.replace('label="Own"', 'label="Allowed"').replace('label="Foreign"', 'label="Forbidden"'); // NEW
    const result = transact(before, mixed, 'gardener'); assert.deepEqual(result.accepted, []); assert.equal(result.xml, before); // NEW
    const escalation = before.replace('trellis_owner_user_id="other" label="Foreign"', 'trellis_owner_user_id="gardener" label="Escalated"'); // NEW
    assert.equal(validatePermissionChanges(before, escalation, 'gardener', 1001).allowed, false); // NEW
    const transferred = before.replace('trellis_owner_user_id="owner"', 'trellis_owner_user_id="coordinator"'); // NEW
    assert.equal(validatePermissionChanges(before, transferred, 'coordinator', 1001).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, transferred, 'owner', 1001).allowed, false); // CHANGE: fixed garden ownership applies to owners and administrators alike.
}); // NEW

test('pure snapshots and repeated queries never mutate their inputs or use wall-clock time', () => { // NEW
    const state = permissionSnapshot(inspectDiagram(fixture())), input = { store: state.store, cells: Object.values(state.cells) }, original = JSON.stringify(input), snapshot = C.snapshot(input); // NEW
    for (let i = 0; i < 5; i++) { C.effectiveCapabilities(snapshot, 'gardener', key('own'), 1000); C.validateTransition(snapshot, snapshot, 'gardener', 1000); } // NEW
    assert.equal(JSON.stringify(input), original); assert.throws(() => { snapshot.cells[key('own')].attributes.label = 'Mutated'; }, TypeError); // NEW
    assert.equal(C.invitationStatus({ status: 'pending', expiresAt: 1000 }, 999), 'pending'); // NEW
    assert.equal(C.invitationStatus({ status: 'pending', expiresAt: 1000 }, 1000), 'expired'); // NEW
    assert.equal(C.invitationStatus({ status: 'pending', expiresAt: 1000 }, 1001), 'expired'); // NEW
}); // NEW
test('resident permission facts match full snapshots and invalidate changed, removed and reparented objects', () => { // NEW
    const resident = new Map(), original = fixture(), first = permissionSnapshot(inspectDiagram(original), resident); // NEW
    const nextXml = original.replace('label="Own"', 'label="Updated"'), next = permissionSnapshot(inspectDiagram(nextXml), resident), full = permissionSnapshot(inspectDiagram(nextXml)); // NEW
    assert.deepEqual(next, full); assert.equal(first.cells[key('garden')], next.cells[key('garden')]); assert.notEqual(first.cells[key('own')], next.cells[key('own')]); // NEW
    const removed = nextXml.replace(/<object id="own"[^]*?<\/object>/, ''); permissionSnapshot(inspectDiagram(removed), resident); assert.equal(resident.has(key('own')), false); // NEW
}); // NEW

test('comments retain author restrictions even for administrators and combined metadata edits', () => { // NEW
    const record = { id: 'comment', authorUserId: 'other', authorName: 'Other', html: '<p>Original</p>', createdAt: 900, updatedAt: 900, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, isAlert: false }; // NEW
    const before = fixture().replace('label="Own"', 'label="Own" trellis_comments_json="' + escaped(JSON.stringify({ version: 2, comments: [record] })) + '"'); // NEW
    const after = before.replace(escaped('<p>Original</p>'), escaped('<p>Rewritten</p>')); // NEW
    assert.equal(validatePermissionChanges(before, after, 'admin', 1001).allowed, false); // NEW
    const resolved = before.replace(escaped(JSON.stringify(record)), escaped(JSON.stringify({ ...record, resolvedAt: 1001, resolvedByUserId: 'admin', resolvedByName: 'Admin' }))); // NEW
    assert.equal(validatePermissionChanges(before, resolved, 'admin', 1001).allowed, true); // NEW
    assert.deepEqual(transact(before, after, 'admin').accepted, []); // NEW
}); // NEW

test('generated children require an authorized planting and cannot borrow a foreign parent', () => { // NEW
    const before = fixture(), summary = parent => before.replace('</root>', '<object id="summary" lod_summary="1" label="Summary"><mxCell parent="' + parent + '" vertex="1"/></object></root>'); // NEW
    assert.equal(validatePermissionChanges(before, summary('own'), 'gardener', 1001).allowed, true); // NEW
    assert.equal(validatePermissionChanges(before, summary('foreign'), 'gardener', 1001).allowed, false); // NEW
    const malformed = C.snapshot; assert.throws(() => malformed({ store, cells: [{ key: 'a', parent: 'b' }, { key: 'b', parent: 'a' }] }), /Cyclic/); // NEW
}); // NEW

/** Model-only attributes must not disappear from the XML authorization projection. */ // NEW
test('model attribute changes cannot bypass object permission checks', () => { // NEW
    const before = fixture(), state = inspectDiagram(before), foreign = state.cells.find(cell => cell.id === 'foreign'); // NEW
    foreign.node.getElementsByTagName('mxCell')[0].setAttribute('connectable', '0'); // NEW
    assert.equal(validatePermissionChanges(before, state.document.serialize(), 'gardener', 1001).allowed, false); // NEW
}); // NEW

test('delayed project saves retain authored comments while rejecting future timestamps and impersonation', () => { // NEW
    const before = fixture(), at = 180000, record = { id: 'delayed-comment', authorUserId: 'gardener', authorName: 'Gardener', html: '<p>Authored earlier</p>', createdAt: 1000, updatedAt: 1000, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, isAlert: false }; // NEW
    const withComment = value => before.replace('label="Own"', 'label="Own" trellis_comments_json="' + escaped(JSON.stringify({ version: 2, comments: [value] })) + '"'); // NEW
    assert.equal(validatePermissionChanges(before, withComment(record), 'gardener', at).allowed, true); // NEW
    assert.equal(validatePermissionChanges(before, withComment({ ...record, createdAt: at + 1, updatedAt: at + 1 }), 'gardener', at).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, withComment({ ...record, authorUserId: 'other', authorName: 'Other' }), 'gardener', at).allowed, false); // NEW
}); // NEW

/** Access fields require the same real scopes as the renderer, even for administrators. */ // NEW
test('access fields require real scopes and the last active administrator is retained', () => { // NEW
    const before = fixture(), state = inspectDiagram(before), layer = state.cells.find(cell => cell.id === '1'); // NEW
    layer.node.setAttribute('trellis_access_open', '1'); // NEW
    assert.equal(validatePermissionChanges(before, state.document.serialize(), 'admin', 1001).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, state.document.serialize(), 'gardener', 1001).allowed, false); // NEW
    layer.node.setAttribute('trellis_access_grants_json', JSON.stringify([grant('gardener', 'coordinator')])); // NEW
    assert.equal(validatePermissionChanges(before, state.document.serialize(), 'admin', 1001).allowed, false); // NEW
    layer.node.removeAttribute('trellis_access_open'); layer.node.removeAttribute('trellis_access_grants_json'); state.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_access_open', '1'); // NEW
    assert.equal(validatePermissionChanges(before, state.document.serialize(), 'admin', 1001).allowed, true); // NEW
    const prior = permissionSnapshot(inspectDiagram(before)), disabled = C.snapshot({ store: { ...prior.store, users: prior.store.users.map(user => user.id === 'admin' ? { ...user, disabled: true } : user) }, cells: Object.values(prior.cells) }); // NEW
    assert.equal(C.validateTransition(prior, disabled, 'admin', 1001).allowed, false); // NEW
}); // NEW

/** New objects cannot introduce comments attributed to somebody else, including through admin publication. */ // NEW
test('new-object comments require the actual author and ordinary creation permission', () => { // NEW
    const before = fixture(), record = { id: 'new-comment', authorUserId: 'admin', authorName: 'Admin', html: '<p>Created</p>', createdAt: 1000, updatedAt: 1000, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, isAlert: false }; // NEW
    const proposal = value => before.replace('</root>', '<object id="new-object" trellis_comments_json="' + escaped(JSON.stringify({ version: 2, comments: [value] })) + '"><mxCell parent="garden" vertex="1"/></object></root>'); // NEW
    assert.equal(validatePermissionChanges(before, proposal(record), 'admin', 1001).allowed, true); // NEW
    assert.equal(validatePermissionChanges(before, proposal({ ...record, authorUserId: 'other', authorName: 'Other' }), 'admin', 1001).allowed, false); // NEW
    assert.deepEqual(transact(before, proposal({ ...record, authorUserId: 'other', authorName: 'Other' }), 'admin').accepted, []); // NEW
}); // NEW

/** XML values may contain non-model data; it receives ordinary object authorization. */ // NEW
test('nested XML value changes cannot bypass permission checks with unchanged attributes', () => { // NEW
    const before = fixture(); // NEW
    for (const [target, allowed] of [['own', true], ['foreign', false]]) { // NEW
        const parsed = inspectDiagram(before), cell = parsed.cells.find(cell => cell.id === target), note = cell.node.ownerDocument.createElement('note'); // NEW
        note.appendChild(cell.node.ownerDocument.createTextNode('Nested value')); cell.node.appendChild(note); // NEW
        const after = parsed.document.serialize(); assert.equal(validatePermissionChanges(before, after, 'gardener', 1001).allowed, allowed); // NEW
        assert.equal(transact(before, after, 'gardener').accepted.includes('edit'), allowed); // NEW
    } // NEW
}); // NEW

/** A real layout source may update foreign presentation, never unrelated generated-child structure. */ // NEW
test('generated presentation cannot authorize hidden model or XML payload changes', () => { // NEW
    const before = fixture().replace('</root>', '<object id="foreign-circle" label="Circle"><mxCell parent="foreign" vertex="1" style="plant_tiler=1;auto=1;"/></object></root>'); // NEW
    function proposal(mode) { // NEW
        const parsed = inspectDiagram(before); parsed.cells.find(cell => cell.id === 'own').node.setAttribute('spacing_cm', '20'); // NEW
        const circle = parsed.cells.find(cell => cell.id === 'foreign-circle'); // NEW
        if (mode === 'label') circle.node.setAttribute('label', 'Recomputed'); // NEW
        if (mode === 'model') circle.node.getElementsByTagName('mxCell')[0].setAttribute('connectable', '0'); // NEW
        if (mode === 'payload') circle.node.appendChild(circle.node.ownerDocument.createElement('hidden')); // NEW
        return parsed.document.serialize(); // NEW
    } // NEW
    assert.equal(validatePermissionChanges(before, proposal('label'), 'gardener', 1001).allowed, true); // NEW
    for (const mode of ['model', 'payload']) { // NEW
        const after = proposal(mode); assert.equal(validatePermissionChanges(before, after, 'gardener', 1001).allowed, false); // NEW
        assert.deepEqual(transact(before, after, 'gardener').accepted, []); // NEW
    } // NEW
}); // NEW

/** The first save may wrap a standalone model without deleting its logical page or bypassing its prior authority. */ // NEW
test('standalone first-save wrapping preserves object authority and journal validation', () => { // NEW
    const before = fixture(), wrapped = '<mxfile><diagram id="first-page" name="Page-1">' + before.replace('label="Own"', 'label="Wrapped"') + '</diagram></mxfile>'; // NEW
    const wrapping = validatePermissionChanges(before, wrapped, 'admin', 1001); assert.equal(wrapping.allowed, true, wrapping.reason); // CHANGE: retain the rejection cause when first-save authorization regresses.
    assert.equal(transact(before, wrapped, 'admin').accepted.includes('edit'), true); // NEW
    const snapshot = permissionSnapshot(inspectDiagram(before)), after = permissionSnapshot(inspectDiagram(before.replace('</root>', '<object id="new" trellis_owner_user_id="gardener" trellis_access_grants_json="' + escaped(JSON.stringify([grant('gardener', 'coordinator')])) + '"><mxCell parent="foreign" vertex="1"/></object></root>'))); // NEW
    assert.equal(C.authorizePendingCreation(snapshot, after, 'gardener', 'edit', key('new'), 1001, { policy: snapshot }).allowed, false); // NEW
    assert.equal(C.authorizePendingCreation(snapshot, snapshot, 'admin', 'edit', key('foreign'), 1001, { policy: snapshot }).allowed, false); // NEW
}); // NEW

test('pending planting management agrees across browser and main cores without mutating authority', t => { // CHANGE
    const dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); // CHANGE
    dom.window.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/trellis-permission-core.js', import.meta.url), 'utf8')); // CHANGE
    const before = permissionSnapshot(inspectDiagram(fixture())); // CHANGE
    for (const actor of ['admin', 'owner', 'gardener', 'coordinator', 'visitor', 'other', 'disabled']) { // CHANGE
        const planting = { key: key('pending'), id: 'pending', parent: key('garden'), vertex: true, attributes: { tiler_group: '1', trellis_owner_user_id: actor } }; // CHANGE
        const tile = { key: key('pending-tile'), id: 'pending-tile', parent: planting.key, vertex: true, attributes: { plant_tiler: '1', auto: '1' } }; // CHANGE
        const after = C.snapshot({ ...before, cells: [...Object.values(before.cells), planting, tile] }), original = JSON.stringify([before, after]); // CHANGE
        for (const core of [C, dom.window.TrellisPermissionCore]) for (const target of [planting.key, tile.key]) { // CHANGE
            const result = core.authorizePendingCreation(before, after, actor, 'managePlanting', target, 1001, { policy: before }); // CHANGE
            assert.equal(result.allowed, ['admin', 'owner', 'gardener', 'coordinator'].includes(actor), actor + ' managing ' + target + ': ' + result.reason); // CHANGE
        } // CHANGE
        assert.equal(JSON.stringify([before, after]), original); // CHANGE
    } // CHANGE
}); // CHANGE

test('pending scheduling retains normal management rights and rejects proposed authority', () => { // CHANGE
    const base = permissionSnapshot(inspectDiagram(fixture())); // CHANGE
    const before = C.snapshot({ ...base, cells: Object.values(base.cells).map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([{ userId: 'gardener', capabilities: ['create_plantings'] }]) } } : cell) }); // CHANGE
    const planting = { key: key('pending'), id: 'pending', parent: key('garden'), vertex: true, attributes: { tiler_group: '1' } }; // CHANGE
    const proposal = (target, extras = {}) => C.snapshot({ ...before, ...extras, cells: [...Object.values(before.cells), target] }); // CHANGE
    const after = proposal(planting); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'gardener', 'edit', planting.key, 1001).allowed, true, 'creation initialization remains allowed'); // CHANGE
    assert.equal(C.authorize(after, 'gardener', 'managePlanting', planting.key, 1001).allowed, false); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'gardener', 'managePlanting', planting.key, 1001).allowed, false, 'creation alone cannot supply management rights'); // CHANGE
    const forged = proposal({ ...planting, attributes: { ...planting.attributes, trellis_access_grants_json: JSON.stringify([grant('gardener', 'coordinator')]) } }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, forged, 'gardener', 'managePlanting', planting.key, 1001).allowed, false); // CHANGE
    const promoted = proposal(planting, { store: { ...before.store, users: before.store.users.map(user => user.id === 'gardener' ? { ...user, admin: true } : user) } }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, promoted, 'gardener', 'managePlanting', planting.key, 1001).allowed, false, 'a proposed account promotion is not accepted authority'); // CHANGE
    const injectedParent = C.snapshot({ ...before, cells: [...Object.values(before.cells).map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([grant('gardener', 'coordinator')]) } } : cell), planting] }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, injectedParent, 'gardener', 'managePlanting', planting.key, 1001).allowed, false, 'proposed changes cannot replace an accepted ancestor'); // CHANGE
    const module = { key: key('pending-module'), id: 'pending-module', parent: key('1'), vertex: true, attributes: { module: '1', trellis_access_grants_json: JSON.stringify([grant('gardener', 'coordinator')]) } }; // CHANGE
    const pendingGrant = C.snapshot({ ...before, cells: [...Object.values(before.cells), module, { ...planting, parent: module.key }] }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, pendingGrant, 'gardener', 'edit', planting.key, 1001).allowed, true, 'a new module may legitimately initialize grants'); // CHANGE
    assert.equal(C.authorize(pendingGrant, 'gardener', 'managePlanting', planting.key, 1001).allowed, true); // CHANGE
    assert.equal(C.authorizePendingCreation(before, pendingGrant, 'gardener', 'managePlanting', planting.key, 1001).allowed, false, 'new ancestor grants still cannot supply pre-save scheduling authority'); // CHANGE
    const teamPolicy = C.snapshot({ ...before, cells: Object.values(before.cells).map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: JSON.stringify([{ userId: 'gardener', capabilities: ['create_plantings'] }, { subjectType: 'team', teamId: 'forged-team', preset: 'coordinator' }]) } } : cell) }); // CHANGE
    const forgedMembership = C.snapshot({ ...teamPolicy, memberships: { ...teamPolicy.memberships, gardener: ['forged-team'] }, cells: [...Object.values(teamPolicy.cells), planting] }); // CHANGE
    assert.equal(C.authorize(forgedMembership, 'gardener', 'managePlanting', planting.key, 1001).allowed, true); // CHANGE
    assert.equal(C.authorizePendingCreation(teamPolicy, forgedMembership, 'gardener', 'managePlanting', planting.key, 1001).allowed, false, 'only accepted team membership supplies authority'); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'admin', 'managePlanting', key('foreign'), 1001).allowed, false, 'an existing planting is not pending creation evidence'); // CHANGE
    const ordinary = proposal({ ...planting, attributes: {} }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, ordinary, 'admin', 'managePlanting', planting.key, 1001).allowed, false); // CHANGE
    assert.equal(C.authorizePendingCreation(before, before, 'admin', 'managePlanting', planting.key, 1001).allowed, false); // CHANGE
}); // CHANGE

test('pending scheduling uses the latest accepted revocation and validates new ancestors', () => { // CHANGE
    const before = permissionSnapshot(inspectDiagram(fixture())), actor = 'gardener'; // CHANGE
    const planting = { key: key('pending'), id: 'pending', parent: key('garden'), vertex: true, attributes: { tiler_group: '1', trellis_owner_user_id: actor } }; // CHANGE
    const after = C.snapshot({ ...before, cells: [...Object.values(before.cells), planting] }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, actor, 'managePlanting', planting.key, 1001).allowed, true); // CHANGE
    for (const policy of [ // CHANGE
        C.snapshot({ ...before, cells: Object.values(before.cells).map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_access_grants_json: '[]' } } : cell) }), // CHANGE
        C.snapshot({ ...before, store: { ...before.store, users: before.store.users.map(user => user.id === actor ? { ...user, disabled: true } : user) }, cells: Object.values(before.cells) }) // CHANGE
    ]) assert.equal(C.authorizePendingCreation(before, after, actor, 'managePlanting', planting.key, 1002, { policy }).allowed, false); // CHANGE
    const container = { key: key('pending-container'), id: 'pending-container', parent: key('garden'), vertex: true, attributes: {} }; // CHANGE
    const nestedPlanting = { ...planting, parent: container.key, attributes: { ...planting.attributes, trellis_owner_user_id: 'owner' } }; // CHANGE
    const nested = C.snapshot({ ...before, cells: [...Object.values(before.cells), container, nestedPlanting] }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, nested, 'owner', 'managePlanting', planting.key, 1001).allowed, true); // CHANGE
    const forged = C.snapshot({ ...before, cells: [...Object.values(before.cells), { ...container, attributes: { trellis_owner_user_id: 'other' } }, nestedPlanting] }); // CHANGE
    assert.equal(C.authorizePendingCreation(before, forged, 'owner', 'managePlanting', planting.key, 1001).allowed, false, 'every new ancestor must have valid creation provenance'); // CHANGE
}); // CHANGE

test('cached pending creation evidence expires with invitations and cannot retain revoked policy', () => { // NEW
    const base = permissionSnapshot(inspectDiagram(fixture())), actor = 'invited', pending = { id: actor, name: 'Invited' }; // NEW
    const input = { store: { ...base.store, invites: [{ pendingUserId: actor, status: 'pending', expiresAt: 2000 }] }, cells: Object.values(base.cells).map(cell => cell.id === 'garden' ? { ...cell, attributes: { ...cell.attributes, trellis_owner_user_id: actor } } : cell), provisionalUsers: [pending] }; // NEW
    const before = C.snapshot(input), after = C.snapshot({ ...input, cells: [...input.cells, { key: key('created'), id: 'created', parent: key('garden'), vertex: true, attributes: { label: 'New', tiler_group: '1', trellis_owner_user_id: actor }, style: '' }] }); // CHANGE: exercise scheduling against the same expiring invitation evidence.
    assert.equal(C.authorizePendingCreation(before, after, actor, 'managePlanting', key('created'), 1999, { policy: before }).allowed, true); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, actor, 'managePlanting', key('created'), 2000, { policy: before }).allowed, false); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, actor, 'edit', key('created'), 1999, { policy: before }).allowed, true); // NEW
    assert.equal(C.authorizePendingCreation(before, after, actor, 'edit', key('created'), 2000, { policy: before }).allowed, false); // NEW
    const revoked = C.snapshot({ ...input, store: { ...input.store, invites: [] } }); // NEW
    assert.equal(C.authorizePendingCreation(before, after, actor, 'edit', key('created'), 1999, { policy: revoked }).allowed, false); // NEW
}); // NEW


test('task planning attributes use task-detail permissions and cannot authorize a foreign task or planting', () => { // NEW
    const before = fixture(); // NEW
    function planning(taskId) { // NEW
        const state = inspectDiagram(before), cell = state.cells.find(cell => cell.id === taskId); // NEW
        for (const [name, value] of Object.entries({ task_type_id: 'pruning', task_equipment_ids: '["pruners"]', task_planning_override_json: JSON.stringify({ equipmentIds: ['pruners'] }), task_quantity_basis: 'plants', task_quantity_value: '20', task_estimated_hours: '1.5', task_equipment_estimate_note: 'Check operator skill.' })) cell.node.setAttribute(name, value); // NEW
        return state.document.serialize(); // NEW
    } // NEW
    assert.equal(validatePermissionChanges(before, planning('own-task'), 'gardener', 1001).allowed, true); // NEW
    assert.equal(validatePermissionChanges(before, planning('linked-task'), 'gardener', 1001).allowed, true); // NEW
    assert.equal(validatePermissionChanges(before, planning('foreign-task'), 'gardener', 1001).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, planning('own-task'), 'visitor', 1001).allowed, false); // NEW
    const mixed = inspectDiagram(planning('own-task')); // NEW
    mixed.cells.find(cell => cell.id === 'foreign').node.setAttribute('task_template_json', '{"version":2,"rules":[]}'); // NEW
    assert.equal(validatePermissionChanges(before, mixed.document.serialize(), 'gardener', 1001).allowed, false); // NEW
}); // NEW

test('inventory and Exchange permissions belong only to the current garden owner despite legacy grants', () => { // NEW
    const state = permissionSnapshot(inspectDiagram(fixture({ grants: [{ userId: 'gardener', preset: 'visitor', capabilities: ['manage_seed_exchange'] }] }))); // NEW
    assert.equal(C.authorize(state, 'gardener', 'manage_seed_exchange', key('garden'), 1000).allowed, false); // NEW
    for (const action of ['manage_csa', 'publish_csa', 'manageContent']) assert.equal(C.authorize(state, 'gardener', action, key('garden'), 1000).allowed, false, action); // NEW
    const csa = permissionSnapshot(inspectDiagram(fixture({ grants: [{ userId: 'gardener', preset: 'visitor', capabilities: ['manage_csa'] }] }))); // NEW
    assert.equal(C.authorize(csa, 'gardener', 'manage_csa', key('garden'), 1000).allowed, false); assert.equal(C.authorize(csa, 'gardener', 'publish_csa', key('garden'), 1000).allowed, false); // NEW
    const coordinator = permissionSnapshot(inspectDiagram(fixture({ grants: [{ userId: 'gardener', preset: 'coordinator' }] }))); // NEW
    assert.equal(C.authorize(coordinator, 'gardener', 'manage_seed_exchange', key('garden'), 1000).allowed, false); // NEW
    for (const actor of ['owner', 'admin', 'gardener']) for (const action of ['manage_inventory', 'manage_seed_exchange', 'manage_csa', 'publish_csa']) assert.equal(C.authorize(state, actor, action, key('garden'), 1000).allowed, actor === 'owner'); // CHANGE
    const inherited = fixture({ grants: [] }).replace('<object id="1"', '<object id="1" trellis_access_grants_json="' + escaped(JSON.stringify([{ userId: 'gardener', preset: 'visitor', capabilities: ['manage_seed_exchange'] }])) + '"'); // NEW
    assert.equal(C.authorize(permissionSnapshot(inspectDiagram(inherited)), 'gardener', 'manage_seed_exchange', key('garden'), 1000).allowed, false, 'a document grant cannot become authority over every garden'); // NEW
}); // NEW

/** Pending task reflow is checked against creation authority, never proposed ownership or grants. */ // CHANGE
test('new task movement initialization requires authorized native creation and cannot bless an existing task', () => { // CHANGE
    const xml = fixture(), before = permissionSnapshot(inspectDiagram(xml)); // CHANGE
    const added = '<object id="new-task" kanban_card="1" title="Water"><mxCell parent="board" vertex="1"/></object>'; // CHANGE
    const after = permissionSnapshot(inspectDiagram(xml.replace('</root>', added + '</root>'))); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'admin', 'moveTask', key('new-task'), 1001, { policy: before }).allowed, true); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'visitor', 'moveTask', key('new-task'), 1001, { policy: before }).allowed, false); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'gardener', 'moveTask', key('foreign-task'), 1001, { policy: before }).allowed, false); // CHANGE
    assert.equal(C.authorizePendingCreation(before, after, 'admin', 'moveTask', key('foreign'), 1001, { policy: before }).allowed, false); // CHANGE
}); // CHANGE

test('combined task completion and quantity correction require both existing permissions on the same task', () => { // NEW
    function completeAndCorrect(before, id = 'own-task', extra = false) { // NEW
        const parsed = inspectDiagram(before), cell = parsed.cells.find(cell => cell.id === id); // NEW
        cell.node.setAttribute('workflow_state', 'DONE'); cell.node.setAttribute('completed', '2026-06-01'); cell.node.setAttribute('trellis_seed_quantity', '50'); // NEW
        if (extra) cell.node.setAttribute('unrelated_setting', 'forged'); // NEW
        return parsed.document.serialize(); // NEW
    } // NEW
    for (const capabilities of [['move_tasks'], ['edit_task_details'], ['move_tasks', 'edit_task_details']]) { // NEW
        const before = fixture({ grants: [{ userId: 'gardener', capabilities }] }); // NEW
        assert.equal(validatePermissionChanges(before, completeAndCorrect(before), 'gardener', 1001).allowed, capabilities.length === 2); // NEW
        assert.equal(validatePermissionChanges(before, completeAndCorrect(before, 'foreign-task'), 'gardener', 1001).allowed, false); // NEW
        assert.equal(validatePermissionChanges(before, completeAndCorrect(before, 'own-task', true), 'gardener', 1001).allowed, false); // NEW
    } // NEW
}); // NEW

/** General editing and reference exceptions must not become inventory-management authority. */ // CHANGE
test('canvas inventory edits require the previous current owner, including mixed ownership transfers', () => { // CHANGE
    for (const attribute of ['trellis_seeds_json', 'equipment_inventory_json']) { // CHANGE
        const parsed = inspectDiagram(fixture({ grants: [{ userId: 'gardener', preset: 'coordinator' }] })); // CHANGE
        const garden = parsed.cells.find(cell => cell.id === 'garden'); // CHANGE
        if (attribute === 'equipment_inventory_json') garden.node.setAttribute('trellis_references_json', JSON.stringify(globalThis.TrellisReferenceCore.putCatalog(JSON.parse(gardenReferences), attribute, { version: 1, items: [{ id: 'spade', name: 'Spade' }] }))); // CHANGE: tool definitions are already accepted; this test edits owner stock status.
        garden.node.setAttribute(attribute, attribute === 'trellis_seeds_json' ? JSON.stringify({ version: 1, initialized: true, items: [], usage: {}, reservations: {}, receipts: {} }) : JSON.stringify({ version: 1, items: [{ id: 'spade', name: 'Spade', status: 'wishlist' }] })); // CHANGE
        const before = parsed.document.serialize(); garden.node.setAttribute(attribute, attribute === 'trellis_seeds_json' ? JSON.stringify({ version: 1, initialized: true, items: [{ cropRef: 'tomato', varietyRef: 'roma', seeds: 20 }], usage: {}, reservations: {}, receipts: {} }) : JSON.stringify({ version: 1, items: [{ id: 'spade', name: 'Spade', status: 'owned' }] })); // CHANGE
        const after = parsed.document.serialize(); // CHANGE
        const ownership = validatePermissionChanges(before, after, 'owner', 1001); assert.equal(ownership.allowed, true, attribute + ': ' + ownership.reason); // CHANGE
        for (const actor of ['admin', 'gardener', 'visitor']) assert.equal(validatePermissionChanges(before, after, actor, 1001).allowed, false, actor + ':' + attribute); // CHANGE
        garden.node.setAttribute('trellis_owner_user_id', 'admin'); // CHANGE
        assert.equal(validatePermissionChanges(before, parsed.document.serialize(), 'admin', 1001).allowed, false, 'ownership transfer cannot authorize inventory edits in the same transaction'); // CHANGE
    } // CHANGE
}); // CHANGE

/** Removal is a stock mutation too, including removal through a parent deletion. */ // CHANGE
test('administrators cannot remove another owner inventory by deleting its garden', () => { // CHANGE
    const parsed = inspectDiagram(fixture()), original = parsed.cells.find(cell => cell.id === 'garden'), garden = original.node.cloneNode(true); garden.setAttribute('id', 'inventory-garden'); garden.setAttribute('equipment_inventory_json', JSON.stringify({ version: 1, items: [] })); original.node.parentNode.appendChild(garden); // CHANGE
    const before = parsed.document.serialize(); garden.parentNode.removeChild(garden); const after = parsed.document.serialize(); // CHANGE
    assert.equal(validatePermissionChanges(before, after, 'admin', 1001).allowed, false); // CHANGE
    assert.equal(validatePermissionChanges(before, after, 'owner', 1001).allowed, true); // CHANGE
}); // CHANGE


test('first project-profile sharing changes only the active member snapshot and retains native authorization', () => { // NEW
    const before = fixture(), parsed = inspectDiagram(before); for (const user of parsed.store.users) user.portableIdentityId = 'identity-' + user.id; // NEW
    const layer = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')); layer.node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); const initial = parsed.document.serialize(); // NEW
    const profile = globalThis.TrellisPersonalProfile.snapshot({ displayName: 'Garden Member', email: '', phone: '555' }); // NEW
    function change(actor, mutate) { const next = inspectDiagram(initial); mutate(next.store.users.find(user => user.id === actor)); next.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(next.store)); return next.document.serialize(); } // NEW
    const shared = change('gardener', user => { user.projectProfile = profile; }); assert.equal(validatePermissionChanges(initial, shared, 'gardener', 1000).allowed, true); // NEW
    assert.equal(transact(initial, shared, 'gardener').xml, shared); // NEW
    const forged = change('owner', user => { user.projectProfile = profile; }); assert.equal(validatePermissionChanges(initial, forged, 'gardener', 1000).allowed, false); // NEW
    const escalated = change('gardener', user => { user.projectProfile = profile; user.admin = true; }); assert.equal(validatePermissionChanges(initial, escalated, 'gardener', 1000).allowed, false); // NEW
    const suspended = change('disabled', user => { user.projectProfile = profile; }); assert.equal(validatePermissionChanges(initial, suspended, 'disabled', 1000).allowed, false); // NEW
    const privateSource = change('gardener', user => { user.projectProfile = { ...profile, avatar: { version: '1', dataUrl: 'https://invalid.example/photo.png', editing: { sourceDataUrl: 'private' } } }; }); assert.equal(validatePermissionChanges(initial, privateSource, 'gardener', 1000).allowed, false); // NEW
}); // NEW


test('later profile publication permits only the active member avatar through native journal validation', () => { // NEW
    const parsed = inspectDiagram(fixture()), core = globalThis.TrellisPersonalProfile; for (const user of parsed.store.users) { user.portableIdentityId = 'identity-' + user.id; user.projectProfile = core.snapshot({ displayName: user.name, email: 'contact@example.test', aboutMe: 'Project introduction' }); } // NEW
    parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); const initial = parsed.document.serialize(), avatar = core.snapshot({ avatar: { version: '1', dataUrl: 'data:image/png;base64,AAAA', shape: 'hexagon' } }).avatar; // NEW
    function updated(target, modify) { const next = inspectDiagram(initial); modify(next.store.users.find(user => user.id === target)); next.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(next.store)); return next.document.serialize(); } // NEW
    const photoOnly = updated('gardener', user => { user.projectProfile.avatar = avatar; }); assert.equal(validatePermissionChanges(initial, photoOnly, 'gardener', 1000).allowed, true); assert.equal(transact(initial, photoOnly, 'gardener').xml, photoOnly); // NEW
    for (const modify of [user => { user.admin = true; }, user => { user.email = 'changed@example.test'; }, user => { user.projectProfile.aboutMe = 'Changed text'; }, user => { user.portableIdentityId = 'forged'; }, user => { user.disabled = true; }]) { const mixed = updated('gardener', user => { user.projectProfile.avatar = avatar; modify(user); }); assert.equal(validatePermissionChanges(initial, mixed, 'gardener', 1000).allowed, false); } // NEW
    assert.equal(validatePermissionChanges(initial, updated('other', user => { user.projectProfile.avatar = avatar; }), 'gardener', 1000).allowed, false); // NEW
    assert.equal(validatePermissionChanges(initial, updated('disabled', user => { user.projectProfile.avatar = avatar; }), 'disabled', 1000).allowed, false); // NEW
    const privateSource = updated('gardener', user => { user.projectProfile.avatar = { ...avatar, editing: { sourceDataUrl: avatar.dataUrl, shape: 'circle', zoom: 1, centerX: 0.5, centerY: 0.5 } }; }); assert.equal(validatePermissionChanges(initial, privateSource, 'gardener', 1000).allowed, false); // NEW
}); // NEW

test('geographic publication is owner-controlled, tracks moves and expires on detachment', async () => { // NEW
    const {publishedGardenPoints}=await import('../src/main/trellis-map-publications.js');
    const binding={communityId:'community',generation:'join-1'}, members=[{userId:'owner'}];
    function located(lng,visibility) {
        const anchor=escaped(JSON.stringify({v:1,lat:48.234,lng,bearing:45}));
        const grant=escaped(JSON.stringify({v:1,...binding,visibility,owner:'owner'}));
        return inspectDiagram(fixture().replace('garden_module="1"','garden_module="1" trellis_geographic_anchor="'+anchor+'"'+
            (visibility?' trellis_geographic_publication="'+grant+'"':'')));
    }
    const privateGarden=located(11.02), shared=located(11.02,'approximate'), moved=located(11.86,'approximate');
    const allow=(from,to,user)=>C.validateTransition(permissionSnapshot(from),permissionSnapshot(to),user,1000).allowed;
    assert.equal(allow(privateGarden,shared,'owner'),true);
    assert.equal(allow(privateGarden,shared,'admin'),false);
    assert.equal(allow(shared,privateGarden,'admin'),true);
    assert.equal(allow(shared,privateGarden,'gardener'),false);
    assert.equal(allow(shared,moved,'admin'),false);
    assert.equal(allow(shared,moved,'owner'),true);
    assert.deepEqual(publishedGardenPoints(moved,binding,members),[{lat:48.2,lng:11.9,visibility:'approximate'}]);
    assert.deepEqual(publishedGardenPoints(located(11.86,'exact'),binding,members),[{lat:48.234,lng:11.86,visibility:'exact'}]);
    assert.deepEqual(publishedGardenPoints(moved,{...binding,generation:'join-2'},members),[]);
    assert.deepEqual(publishedGardenPoints(moved,binding,[]),[]);
    assert.deepEqual(publishedGardenPoints(privateGarden,binding,members),[]);
});

test('project browse role follows the highest active area permission and ignores transport duties', () => {
    const team = { subjectType: 'team', teamId: 'team-a', preset: 'coordinator' };
    const policy = options => {
        const current = permissionSnapshot(inspectDiagram(fixture({
            grants: [grant('visitor', 'gardener'), team, grant('other', 'visitor')], ...options
        })));
        return C.snapshot({ store: { ...current.store, projectOwnership: 1 }, cells: Object.values(current.cells) });
    };
    const state = policy({});
    assert.equal(C.projectRole(state, 'admin', 100), 'owner');
    assert.equal(C.projectRole(state, 'visitor', 100), 'coordinator');
    assert.equal(C.projectRole(state, 'other', 100), 'visitor');
    assert.equal(C.projectRole(state, 'disabled', 100), null);
    for (const option of [{ inactive: true }, { archived: true }]) {
        assert.equal(C.projectRole(policy(option), 'visitor', 100), 'gardener');
    }
    const inherited = policy({ archived: true, grants: [grant('visitor', 'coordinator'), team] });
    assert.equal(C.membershipAccess(inherited, 'visitor', key('board'), 100).label, 'Coordinator');
    assert.equal(C.projectRole(inherited, 'visitor', 100), 'coordinator');
    assert.equal(C.projectRole(permissionSnapshot(inspectDiagram(fixture())), 'admin', 100), null);
});
