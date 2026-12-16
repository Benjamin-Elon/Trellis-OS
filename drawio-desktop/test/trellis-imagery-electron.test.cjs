const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runElectronFixture}=require('./helpers/electron-shutdown.cjs');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');

test('Electron composites imports, aerial imagery and cropped satellite tiles in order',async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-imagery-'));
    const env={...process.env,TRELLIS_IMAGERY_TEST:dir};
    delete env.ELECTRON_RUN_AS_NODE;
    try {
        const {stdout,stderr,code}=await runElectronFixture([
            path.join(__dirname,'helpers/imagery-electron.mjs'),'--render-only'
        ],{env,windowsHide:true,timeout:60000});
        assert.equal(code,0,stderr);
        assert.match(stdout,/Verified parent cropping/);
    } finally {
        await fs.rm(dir,{recursive:true,force:true,maxRetries:4});
    }
});
