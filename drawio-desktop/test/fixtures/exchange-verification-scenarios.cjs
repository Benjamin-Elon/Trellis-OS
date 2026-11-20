/** Deliberate failures are reachable only by the verification runner's focused self-tests. */ // CHANGE
const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
test('selected parent [literal].', async t => { // CHANGE
    await t.test('first child', () => assert.ok(true)); // CHANGE
    await t.test('second child', () => assert.ok(true)); // CHANGE
}); // CHANGE
test('selected parent [literal]. suffix', () => assert.fail('Exact selection ran a similarly named scenario.')); // CHANGE
test('parent with skipped child', async t => { await t.test('selected skipped child', { skip: true }, () => {}); }); // CHANGE
test('parent with failed child', async t => { await t.test('selected failed child', () => assert.fail('Expected child failure.')); }); // CHANGE
test('duplicate parent', () => {}); // CHANGE
test('duplicate parent', () => {}); // CHANGE
