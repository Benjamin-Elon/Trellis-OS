const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {runElectronFixture}=require('./helpers/electron-shutdown.cjs');

test('offline pan, zoom and mode switches reuse detail and accept targeted tile updates',async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-nav-'));
    try {
        const result=await runElectronFixture([path.join(__dirname,'helpers/map-navigation.cjs')],{
            env:{...process.env,TRELLIS_NAV_PROFILE:dir},timeout:60000
        });
        assert.equal(result.status,0,result.stdout+result.stderr);
        const stats=[...result.stdout.matchAll(/NAV (\{.*\})/g)].map(m=>JSON.parse(m[1]));
        assert.deepEqual(stats.map(s=>s.renderer),['MapLibre','software']);
        for(const data of stats) {
            console.log(data);
            assert.equal(data.removed,0);
            // Baselines on the original adapter were 186 and 215 duplicate reads.
            assert.ok(data.repeated<=(data.renderer==='MapLibre'?93:107));
        }
    } finally {
        await fs.rm(dir,{recursive:true,force:true,maxRetries:4});
    }
});
