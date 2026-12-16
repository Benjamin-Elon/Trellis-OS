// Run explicitly with node test/helpers/production-maps-live.cjs on unmetered Windows.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const { runElectronFixture } = require('./electron-shutdown.cjs');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'trellis-garden-home-production-'));
async function run() {
    for(const phase of ['online','offline']) {
        const env={...process.env,TRELLIS_MAP_PHASE:phase,TRELLIS_MAP_PROFILE:profile,TRELLIS_PHASE5_HIDDEN:'1'};
        delete env.ELECTRON_RUN_AS_NODE;
        const child=await runElectronFixture([path.join(__dirname,'garden-home-production-electron.cjs')],{env,windowsHide:true,stdio:'inherit',timeout:phase==='online'?2100000:240000});
        if(child.error) throw child.error;
        assert.equal(child.status,0,phase);
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
