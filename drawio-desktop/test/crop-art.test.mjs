import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { policy } from '../src/main/trellis-input-policy.js';
import { readVerifiedAsset, writeCropAssets } from '../src/main/trellis-asset-policy.js';
import { createCropDataService } from '../src/main/trellis-crop-data-service.js';
import { referenceCore as C } from '../src/main/trellis-reference-database.js';
import '../drawio/src/main/webapp/js/trellis-crop-catalog.js';
import '../drawio/src/main/webapp/js/trellis-crop-art.js';

const art = globalThis.TrellisCropArt, web = new URL('../drawio/src/main/webapp/', import.meta.url);
const sample = role => fs.readFile(new URL(art.source('Radish',role),web));
test('all packaged crops have four distinct 128px offline WebPs',async()=>{
    const db = new DatabaseSync(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url),{readOnly:true});
    const rows = db.prepare('SELECT plant_name FROM Plants').all();
    db.close();
    for(const {plant_name} of rows){
        const images = new Set();
        for(const role of art.roles){
            const src = art.source(plant_name,role);
            assert.ok(src,plant_name);
            const bytes = await fs.readFile(new URL(src,web));
            const info = policy.rasterInfo(bytes);
            assert.equal(info.mime,'image/webp');
            assert.equal(info.width,128); assert.equal(info.height,128);
            assert.ok(bytes.includes('ALPH') || bytes.includes('VP8L'));
            images.add(bytes.toString('base64'));
        }
        assert.equal(images.size,4);
    }
    assert.equal(art.source('Unknown','seedling'),'');
    assert.equal(art.source('Unknown','thumbnail',{thumbnail:'https://example.org/outside'}),'');
});
test('calendar thirds, transplants and established canopies use scheduler dates', async()=>{
    const sandbox={window:{}};
    vm.runInNewContext(await fs.readFile(new URL('plugins/garden_planner_plugins/Garden_Scheduler_Shared_Core.js',web),'utf8'),sandbox);
    const { calculatePlantGrowthState: estimate } = sandbox.window.USL.scheduler.sharedCore;
    const attrs={sow_date:'2026-01-01',germ_date:'2026-01-03',harvest_start:'2026-01-31',harvest_end:'2026-02-10'};
    for(const [date,role] of [['2025-12-30','seedling'],['2026-01-10','seedling'],['2026-01-11','growing'],['2026-01-30','growing'],['2026-01-31','harvest'],['2026-02-10','harvest']]){
        assert.equal(art.stage(estimate(attrs,{},date)),role);
    }
    const plug={...attrs,method_id:'transplant.purchased',transplant_date:'2026-01-21'};
    assert.equal(art.stage(estimate(plug,{},'2026-01-22')),'seedling');
    assert.equal(art.stage(estimate(plug,{},'2026-01-30')),'growing');
    assert.equal(art.stage(estimate({perennial:1,lifespan_start:'2024-01-01',days_maturity:365},{},'2026-02-05')),'harvest');
    assert.equal(art.stage(estimate({},{},'2026-01-31')),'growing');
});
test('managed WebPs survive offline owner review, immutable pins, and later data edits',async t=>{
    const dir = await fs.mkdtemp(path.join(os.tmpdir(),'trellis-crop-assets-'));
    t.after(()=>fs.rm(dir,{recursive:true,force:true}));
    const images={};
    for(const role of art.roles) images[role]='data:image/webp;base64,'+(await sample(role)).toString('base64');
    const saved=await writeCropAssets(dir,images,()=>{});
    assert.deepEqual(await writeCropAssets(dir,images,()=>{}),saved);
    assert.equal((await fs.readdir(path.join(dir,'assets'))).length,4);
    await assert.rejects(writeCropAssets(dir,{...images,thumbnail:'file:///test'},()=>{}));
    await assert.rejects(writeCropAssets(dir,images,()=>{throw Error('lost access')}),/lost access/);
    const schema={Plants:{columns:[{name:'plant_id',type:'INTEGER',pk:1},{name:'plant_name',type:'TEXT',pk:0}],pk:['plant_id'],foreignKeys:[]}};
    const base=C.capture({schema,tables:{Plants:[{plant_id:1,plant_name:'New crop'}]}});
    const candidate=C.capture(C.project(base),base,{source:'crop-generator',crops:[{plantName:'New crop',artwork:saved}]});
    const proposal=C.proposal(base,candidate,'editor',{},{}), id=proposal.changes[0].entityId;
    assert.equal(proposal.changes[0].candidate.provenance.crops[0].artwork,undefined);
    const accepted=C.review(base,proposal,[id]).store;
    assert.equal(art.lookup(accepted,1,base.current),undefined);
    assert.deepEqual(art.lookup(accepted,1),saved);
    const snapshot=C.project(accepted);
    snapshot.tables.Plants[0].plant_name='Renamed';
    const updated=C.capture(snapshot,accepted);
    assert.deepEqual(art.lookup(updated,1),saved);
    assert.ok(!JSON.stringify(updated).includes('base64'));
    for(const role of art.roles) assert.deepEqual((await readVerifiedAsset(path.join(dir,saved[role]),true)).bytes,await sample(role));
    proposal.changes[0].candidate.artwork.growing='assets/../unapproved.webp';
    assert.throws(()=>C.review(base,proposal,[id]),/Invalid crop artwork/);
});
test('paid provider request is explicit, cancellable and supports one-icon retry',async()=>{
    const session={identityId:'a',generation:1};
    const identities={onChange(){},session:()=>session,requireReadySession:async()=>session,cropDataKey:async()=> 'test'};
    const bodies=[];
    const service=createCropDataService({identities,fetcher:async (url,init)=>{
        assert.equal(url,'https://api.openai.com/v1/images/generations');
        bodies.push(JSON.parse(init.body));
        return new Response(JSON.stringify({data:[{b64_json:(await sample('growing')).toString('base64')}]}));
    }});
    for(const role of [undefined,'thumbnail']) assert.match(await service.request('w','illustrate',{name:'Plum',perennial:true,role,requestId:'r'}),/^data:image\/webp;base64,/);
    assert.match(bodies[0].prompt,/without fruit/);
    assert.doesNotMatch(bodies[1].prompt,/Top left/);
    assert.equal(bodies[0].background,'transparent');
    const pending=service.request('w','illustrate',{name:'Onion',requestId:'wait'});
    await new Promise(resolve=>setImmediate(resolve));
    service.cancel('w');
    await assert.rejects(pending,/abort/i);
});
