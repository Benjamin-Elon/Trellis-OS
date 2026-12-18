import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { setup } from './helpers/csa-integration.mjs'; // NEW
import { validatePublicListing } from '../src/main/trellis-exchange-discovery.js'; // NEW
test('reviewed member basket is opt-in, revision-bound and revocable before delivery', async t => {
    const f = await setup(t);
    await f.command('publish','csa.publish',f.data);
    assert.equal((await f.read('bob','basket')).basket,null);
    const { basket, previewDigest } = await f.read('alice','basketPreview');
    const data = {enabled:true,offerRevision:basket.offerRevision,previewDigest};
    await assert.rejects(f.command('wrong','csa.basket.share',{...data,previewDigest:'wrong'}),/review/i);
    await assert.rejects(f.command('foreign','csa.basket.share',data,'bob'),/owner|producer/i);
    await f.command('allow','csa.basket.share',data);
    const shared = (await f.read('bob','basket')).basket;
    assert.equal(shared.pickups[0].items[0].cropRef,f.cropRef);
    assert.doesNotMatch(JSON.stringify(shared),/recipe|yield|forecast|location|enrollments|kgPerPlant|allocations/);
    await assert.rejects(f.command('stale','csa.request',{id:'member',sizeId:'base',count:1,offerRevision:1,pickupId:shared.pickups[0].id},'bob'),/changed/);
    await assert.rejects(f.command('capacity','csa.request',{id:'member',sizeId:'base',count:2,offerRevision:2,pickupId:shared.pickups[0].id,reviewedPickupIds:shared.pickups.map(p=>p.id)},'bob'),/capacity/);
    await f.command('off','csa.basket.share',{enabled:false,offerRevision:shared.offerRevision});
    assert.equal((await f.read('bob','basket')).basket,null);
    await assert.rejects(f.owner.authorizeDelivery({seasonId:'season',identityId:'bob',endpoint:await f.bob.transport.endpoint()},false,shared),/sharing changed/);
});
test('producer availability publication preserves private recipes and commercial targets and is retry-safe', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data); // NEW
    const before = await f.read(), account = await f.alice.store.workspaceRead('csa', f.alice.userId); // NEW
    const rows = [{ id: 'tomato', cropRef: f.cropRef, name: 'Tomato', periods: [{ from: '2026-06-01', to: '2026-06-15' }, { from: '2026-06-29', to: '2026-06-29' }] }]; // NEW
    const result = await f.command('availability', 'csa.availability', { rows }); // NEW
    assert.equal(result.state, 'accepted'); assert.deepEqual(await f.command('availability', 'csa.availability', { rows }), result); // NEW
    const after = await f.read(); assert.deepEqual(after.season.cropAvailability, rows); assert.deepEqual(after.season.pickups, before.season.pickups); // NEW
    assert.equal(after.season.offerRevision, before.season.offerRevision + 1); // NEW
    assert.deepEqual((await f.alice.store.workspaceRead('csa', f.alice.userId)).value.plans, account.value.plans); // NEW
    assert.equal((await f.read('bob')).season.resources, undefined); // NEW
    await assert.rejects(f.command('bob-publish', 'csa.availability', { rows }, 'bob'), /producer|owner|Only/i); // NEW
    await assert.rejects(f.command('private-data', 'csa.availability', { rows: [{ ...rows[0], yield: 999 }] }), /Only crop/); // CHANGE: the production owner API throws its durably recorded rejection.
    await assert.rejects(f.command('private-data', 'csa.availability', { rows: [{ ...rows[0], yield: 999 }] }), /Only crop/); // NEW: exact retry retains the original negative outcome.
    await assert.rejects(f.command('outside', 'csa.availability', { rows: [{ ...rows[0], periods: [{ from: '2026-07-01', to: '2026-07-07' }] }] }), /within its calendar/); // CHANGE
}); // NEW
test('public catalogue validation rejects private fields, source changes and unknown nested fields', () => { // NEW
    const P = globalThis.TrellisProcurementCore; // NEW
    const catalogue = P.catalogue({ id: 'catalogue', owner: 'alice', projectId: 'project', revision: 1, name: 'Seeds', section: 'seeds', supplier: 'Supplier', currency: 'USD', items: [] }); // NEW
    const listing = { id: 'catalogue', owner: 'alice', communityId: 'community', garden: { diagramId: 'project', gardenId: 'garden' }, name: 'Seeds', catalogue }; // NEW
    assert.doesNotThrow(() => validatePublicListing('catalogue', listing)); // NEW
    assert.throws(() => validatePublicListing('catalogue', { ...listing, catalogue: { ...catalogue, orders: [] } }), /Unsupported catalogue|Invalid published/); // CHANGE
    assert.throws(() => validatePublicListing('catalogue', { ...listing, garden: { ...listing.garden, customer: 'private' } }), /source/); // NEW
}); // NEW

