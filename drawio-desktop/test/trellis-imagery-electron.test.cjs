const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runElectronFixture}=require('./helpers/electron-shutdown.cjs');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');

test('Electron composites imports, aerial imagery and cropped satellite tiles in order',()=>run('--render-only'));
test('MapLibre and software zoom to warmed library imagery without another read',()=>run('--zoom-cache'));
async function run(mode){
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-imagery-'));
    const env={...process.env,TRELLIS_IMAGERY_TEST:dir};
    delete env.ELECTRON_RUN_AS_NODE;
    try {
        const {stdout,stderr,code}=await runElectronFixture([
            path.join(__dirname,'helpers/imagery-electron.mjs'),mode
        ],{env,windowsHide:true,timeout:env.TRELLIS_ZOOM_BENCHMARK==='1'?180000:60000});
        assert.equal(code,0,stderr);
        if(mode==='--zoom-cache') {
            assert.match(stdout,/Library zoom timing/);
            console.log(stdout.trim());
        } else assert.match(stdout,/Verified parent cropping/);
    } finally {
        await fs.rm(dir,{recursive:true,force:true,maxRetries:4});
    }
}
