const test=require('node:test');
const assert=require('node:assert/strict');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');
const path=require('node:path');

test('garden zoom and pin saves work with MapLibre and the software renderer',{timeout:190000 + 100000},async ()=>{
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=await runElectronFixture([path.join(__dirname,'helpers/geographic-electron.cjs'),'--garden-navigation'], { env, timeout: 185000 });
    assert.ifError(result.error);
    assert.equal(result.status,0,result.stdout+result.stderr);
    for (const name of ['MapLibre','software']) assert.ok(result.stdout.includes('pin drag and save with '+name));
});
