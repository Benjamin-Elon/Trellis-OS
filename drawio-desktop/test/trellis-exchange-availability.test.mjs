/** Availability, backup readiness and departure rules share the production decision function. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import { exchangeProjectAvailability as availability } from '../src/main/trellis-exchange-availability.js'; // CHANGE
const canvas = { coordinatorDeviceId: 'garden' }; // CHANGE
const policy = { eligible: true, approval: { payload: { communityId: 'community', bindingGeneration: 'association' } }, role: { deviceId: 'community-device' }, acceptance: { payload: { ready: true } } }; // CHANGE
const state = { community: { binding: { communityId: 'community', generation: 'association' } }, backupConsents: [policy] }; // CHANGE
const telemetry = { available: true, connections: { 'community-device': { connected: true } } }; // CHANGE
test('new commitments require accepted ready backup and recent contact', () => { // CHANGE
    assert.equal(availability(canvas, state, telemetry).newBusiness, true); // CHANGE
    for (const telemetry of [{}, { available: false }, { available: true, connections: {} }]) assert.equal(availability(canvas, state, telemetry).available, false); // CHANGE
    for (const changed of [{ eligible: false }, { detached: true }, { acceptance: { payload: { ready: false } } }, { approval: { payload: { communityId: 'other', bindingGeneration: 'association' } } }]) assert.equal(availability(canvas, { ...state, backupConsents: [{ ...policy, ...changed }] }, telemetry).newBusiness, false); // CHANGE
}); // CHANGE
test('active community replacement does not require a backup of its own', () => { // CHANGE
    assert.equal(availability({ coordinatorDeviceId: 'community-device' }, state, {}).newBusiness, true); // CHANGE
    assert.equal(availability(canvas, state, telemetry, false).available, false); // CHANGE
}); // CHANGE
test('departure permits local settlement without retaining community backup authority', () => { // CHANGE
    const result = availability(canvas, { community: { binding: { communityId: null } }, backupConsents: [policy] }, {}); // CHANGE
    assert.equal(result.available, true); assert.equal(result.newBusiness, false); // CHANGE
    assert.equal(availability({ ...canvas, paused: true }, state, telemetry).available, false); // CHANGE
}); // CHANGE
