const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

async function launch(profile, phase) {
    const env = { ...process.env, TRELLIS_UPGRADE_PHASE: phase, TRELLIS_UPGRADE_PROFILE: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(process.execPath, [path.resolve(__dirname, '../scripts/run-production-smoke.cjs')], {env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let log = '';
    for (const stream of [child.stdout,child.stderr]) stream.on('data', data => {
        log += data;
        if (data.toString().includes('SMOKE_STAGE:')) console.log(data.toString().trim());
    });
    const code = await new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject);});
    assert.equal(code, 0, log);
    assert.match(log, /UPGRADE_RESULT:passed/);
    console.log('Passed launch', phase);
}
async function scenario(phases) {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-upgrade-'));
    try {
        for (const phase of phases) await launch(profile, phase);
    } finally {
        assert.equal(path.dirname(profile), path.resolve(os.tmpdir()));
        assert.match(path.basename(profile), /^trellis-upgrade-[a-zA-Z0-9]{6}$/);
        await fs.rm(profile, {recursive:true,force:true,maxRetries:5});
    }
}
test('create a garden before terms renewal, immediately after renewal and after restart', () => scenario(['previous','renew','restart']));
test('create a garden with a remembered Map or Aerial preference and current terms', async () => {
    const runs = process.env.TRELLIS_REPEAT_FRESH_LAUNCH === '1' ? 10 : 2;
    for (let i = 0; i < runs; i++) await scenario([i % 2 ? 'aerial' : 'map']);
});
test('reopen and finish a pending project with Map selected without duplicating it', () => scenario(['pending']));
test('create a garden with a fresh current identity', () => scenario(['fresh']));
