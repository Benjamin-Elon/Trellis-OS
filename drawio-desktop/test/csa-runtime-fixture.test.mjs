/** Native CSA workflows must resolve a lost reply without duplicating or changing the retained command. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import vm from 'node:vm'; // CHANGE

const source = await fs.readFile(new URL('./trellis-csa-runtime.test.mjs', import.meta.url), 'utf8'); // CHANGE
const begin = source.indexOf('async function submit(service, input)'), end = source.indexOf("\n    for (const identityId", begin); // CHANGE
assert.ok(begin >= 0 && end > begin, 'Exercise the actual native workflow submission function.'); // CHANGE
const submit = vm.runInNewContext('(' + source.slice(begin, end) + '\n)', { assert, Date, setTimeout }); // CHANGE
const command = { kind: 'csa.message', target: 'season', operationId: 'retained-message', data: { text: 'Keep this exact message.' } }; // CHANGE

test('native CSA resolves an accepted message outcome without resending its lost reply', async () => { // CHANGE
    let commands = 0, retired = 0; // CHANGE
    const service = { // CHANGE
        command: async input => { assert.equal(input, command); commands++; return { state: 'awaiting-validation', operationId: command.operationId }; }, // CHANGE
        read: async input => { assert.deepEqual({ ...input }, { seasonId: command.target, method: 'outcome', operationId: command.operationId }); return { outcome: { state: 'accepted', operationId: command.operationId } }; }, // CHANGE
        pendingActions: async () => { retired++; return { actions: [] }; }, // CHANGE
        retry: async () => { assert.fail('An accepted command must never be resent.'); } // CHANGE
    }; // CHANGE
    assert.equal((await submit(service, command)).state, 'accepted'); assert.equal(commands, 1); assert.equal(retired, 1); // CHANGE
}); // CHANGE

test('native CSA uses explicit exact-outcome eligibility before retrying retained contents', async () => { // CHANGE
    let commands = 0, retries = 0, checked = false; // CHANGE
    const service = { // CHANGE
        command: async () => { commands++; return { state: 'awaiting-validation', operationId: command.operationId }; }, // CHANGE
        read: async () => ({ outcome: { state: 'unknown', operationId: command.operationId } }), // CHANGE
        pendingActions: async () => { checked = true; return { actions: [{ operationId: command.operationId, state: 'unknown', eligible: true }] }; }, // CHANGE
        retry: async input => { assert.equal(checked, true); assert.deepEqual({ ...input }, { operationId: command.operationId }); retries++; return { state: 'accepted', operationId: command.operationId }; } // CHANGE
    }; // CHANGE
    assert.equal((await submit(service, command)).state, 'accepted'); assert.equal(commands, 1); assert.equal(retries, 1); // CHANGE
}); // CHANGE

test('native CSA rejects an outcome for another operation', async () => { // CHANGE
    const service = { command: async () => ({ state: 'awaiting-validation', operationId: command.operationId }), read: async () => ({ outcome: { state: 'accepted', operationId: 'another-operation' } }) }; // CHANGE
    await assert.rejects(submit(service, command), /exact operation/); // CHANGE
}); // CHANGE

test('native CSA leaves uncertain delivery pending instead of resending it', async () => { // CHANGE
    let clock = 0, commands = 0; // CHANGE
    const boundedSubmit = vm.runInNewContext('(' + source.slice(begin, end) + '\n)', { assert, Date: { now: () => clock }, setTimeout: resolve => { clock += 60000; resolve(); } }); // CHANGE: advance only the fixture's clock, without a real minute-long wait.
    const service = { // CHANGE
        command: async () => { commands++; return { state: 'awaiting-validation', operationId: command.operationId }; }, // CHANGE
        read: async () => ({ state: 'awaiting-validation' }), // CHANGE
        pendingActions: async () => ({ actions: [{ operationId: command.operationId, state: 'pending', eligible: false }] }), // CHANGE
        retry: async () => { assert.fail('Uncertain delivery cannot authorize a retry.'); } // CHANGE
    }; // CHANGE
    await assert.rejects(boundedSubmit(service, command), /awaiting-validation/); assert.equal(commands, 1); // CHANGE
}); // CHANGE
