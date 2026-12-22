const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const { runProductionFixture } = require('./helpers/electron-shutdown.cjs');

test('development identity opens an editable project and browses the busy Exchange in the desktop app', { timeout: 240000 }, async () => {
    const result = await runProductionFixture(path.join(__dirname, 'helpers/garden-home-production-electron.cjs'), {
        TRELLIS_DEV_SESSION: require('node:crypto').randomUUID(), TRELLIS_DEVELOPMENT_MARKET: 'populate',
        TRELLIS_MARKET_TEST: '1', TRELLIS_PHASE5_HIDDEN: '1'
    }, 140000);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /MARKET_RESULT:passed/);
    console.log(result.stdout.split('\n').filter(line => line.includes('MARKET_TIMING')).join('\n'));
});
