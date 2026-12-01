/** Layout and native keyboard checks use only an isolated hidden browser and fixture services. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('Members directory renders overview, profile, community and narrow layouts', { timeout: 60000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/member-directory-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 55000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /MEMBER_DIRECTORY_UI_RESULT:/); // NEW
}); // NEW
