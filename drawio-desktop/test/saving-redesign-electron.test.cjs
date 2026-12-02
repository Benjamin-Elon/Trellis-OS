/** Real editor regression for the reported bed-then-Dill trigger, using private identities and files. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // CHANGE
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('bed then Dill stays stable during pointer input in protocol 6', { timeout: 600000 + PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS + 10000 }, async () => { // CHANGE: preserve ten minutes of work and budget owned cleanup independently.
    const env = { ...process.env, TRELLIS_REDESIGN_PROTOCOL: '6' }; delete env.ELECTRON_RUN_AS_NODE; delete env.TRELLIS_REDESIGN_INCIDENT; // CHANGE: permanent tests do not depend on private incident data.
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'), env, 600000, ['--saving-redesign']); // CHANGE
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').slice(-1024 * 1024); console.log(output); // CHANGE
    assert.equal(result.timedOut, false, output); assert.equal(result.forced, false, output); assert.equal(result.signal, null, output); assert.equal(result.code, 0, output); // CHANGE
    assert.match(output, /"mutations":0,"stable":true/); assert.match(output, /"rejections":\[\]/); // CHANGE
}); // NEW
