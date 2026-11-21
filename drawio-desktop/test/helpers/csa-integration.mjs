/** Fresh accepted CSA accounts for production service and native transport scenarios. */ // NEW
import { fixture } from './exchange-integration.mjs';
import { createCsaOwner } from '../../src/main/trellis-csa-owner.js';
import { writeImmutable } from '../../src/main/trellis-syncthing-service.js';

export async function setup(t, peers) {
    const f = await fixture(t, { ownerIntake: true, peers }); let time = Date.parse('2026-05-01T12:00:00Z');
    const plan = { year: 2026, crops: [{ id: 'tomato', plantId: '1', cropRef: f.cropRef, seedsReq: 0, kgPerPlant: 1, packages: [{ unit: 'kg', baseType: 'kg', baseQty: 1, price: 1 }] }], csa: { enabled: true, boxesPerWeek: 1, start: '2026-06-01', end: '2026-06-29', recurrence: { frequency: 'biweekly', weekday: 1 }, components: [{ cropId: 'tomato', qty: 1, unit: 'kg' }] } };
    const account = await f.alice.store.workspaceRead('csa', f.alice.userId);
    await f.alice.store.workspaceCommand('csa', f.alice.userId, { command: { kind: 'plan.publish', year: 2026, plan }, baseRevision: account.revision }, 'save-csa-plan', [await f.alice.transport.endpoint()]);
    const owner = createCsaOwner({ canvas: f.alice.canvas, store: f.alice.store, transport: f.alice.transport, writeImmutable, isOnline: () => true, now: () => time, authorize: async request => ({ identityId: request.identityId, deviceId: request.endpoint.payload.deviceId, member: true, memberIdentities: ['alice', 'bob'], entry: f.entry }) });
    const data = { garden: f.alice.garden, year: 2026, name: 'Summer CSA', capacity: 1, sizes: [{ id: 'base', name: 'Base', multiplier: 1, price: 10 }], currency: 'USD', timeZone: 'America/Los_Angeles', startTime: '09:00', endTime: '10:00', location: 'PRIVATE ADDRESS' };
    async function command(id, kind, data = {}, identityId = 'alice', seasonId = 'season') {
        const source = f.gardens[identityId];
        return owner.command({ seasonId, identityId, endpoint: await source.transport.endpoint(), communityId: f.entry.id, operation: { id, kind, data } });
    }
    async function read(identityId = 'alice', method = 'read', extra = {}) { return owner.read({ seasonId: 'season', identityId, endpoint: await f.gardens[identityId].transport.endpoint(), method, ...extra }); }
    f.profile.mark('csa-plan-and-owner'); f.profile.ready(); // CHANGE
    return { ...f, owner, plan, data, command, read, setTime: value => { time = value; } };
}
