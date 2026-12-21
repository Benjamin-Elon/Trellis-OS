const test=require('node:test');
const assert=require('node:assert/strict');
const { runElectronFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs');
const path=require('node:path');

const journeyTimeout=90000;
test('globe journey is reversible and isolated from the saved Earth camera',
    {timeout:journeyTimeout+PARENT_SHUTDOWN_MS+2*OUTER_MARGIN_MS}, async t=>{
    const result=await runElectronFixture([require.resolve('./helpers/geographic-electron.cjs'),'--globe-journey'],
        {timeout:journeyTimeout,signal:t.signal});
    assert.equal(result.code,0,result.stdout+result.stderr);
    assert.match(result.stdout,/PASS globe journey/);
});

for (const backend of ['globe','flat','software']) test('Zoom to fits all US states, the selected state and rotated gardens on '+backend,{timeout:280000},async ()=>{
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=await runElectronFixture([path.join(__dirname,'helpers/geographic-electron.cjs'),'--zoom-framing','--'+backend],{env,timeout:185000});
    assert.ifError(result.error);
    assert.equal(result.status,0,result.stdout+result.stderr);
    for (const mode of ['Map','Aerial']) assert.ok(result.stdout.includes('PASS zoom framing '+mode));
});

test('garden zoom and pin saves work with MapLibre and the software renderer',{timeout:310000 + 100000},async ()=>{
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=await runElectronFixture([path.join(__dirname,'helpers/geographic-electron.cjs'),'--garden-navigation'], { env, timeout: 305000 });
    assert.ifError(result.error);
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.ok(result.stdout.includes('rotated bed and folded garden match placement, saved map and Diagram'));
    for (const mode of ['Map','Aerial']) assert.ok(result.stdout.includes('north-up globe zoom in '+mode));
    for (const name of ['MapLibre','software']) {
        assert.ok(result.stdout.includes('pin drag and save with '+name));
        for (const mode of ['Map','Aerial'])
            assert.ok(result.stdout.includes('Diagram to Garden to Project in '+mode+' with '+name));
    }
});
