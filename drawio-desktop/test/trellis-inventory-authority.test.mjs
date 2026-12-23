/** Authority summaries distinguish unavailable projects, revoked access and business ownership. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInventoryService } from '../src/main/trellis-inventory-service.js';

/** Exercise the production XML reader and permission policy with disposable ordinary project files. */ // NEW
async function fixture(t, { admin = false, owner = 'u', disabled = false } = {}) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-help-authority-'));
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-help-authority-')); // NEW: verify the exact disposable cleanup target before registering recursive removal.
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const store = { usersEnabled: true, users: [{ id: 'u', name: 'Alice', portableIdentityId: 'alice', admin, disabled }], invites: [], pendingUsers: [] };
    const encoded = JSON.stringify(store).replaceAll('"', '&quot;');
    const xml = '<mxfile><diagram id="page"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0" trellis_users_json="' + encoded + '"/><object id="garden" label="Garden" garden_module="1" trellis_owner_user_id="' + owner + '" createdByUserId="' + owner + '"><mxCell vertex="1" parent="1" style="module=1;"><mxGeometry width="100" height="100" as="geometry"/></mxCell></object></root></mxGraphModel></diagram></mxfile>';
    const filename = path.join(directory, 'garden.drawio'); await fs.writeFile(filename, xml);
    let listing = { gardens: [{ diagramId: 'project', name: 'Project', workerId: 'u', available: true, path: filename }], errors: [] };
    const service = createInventoryService({ identities: { requireSession: async () => {}, session: () => ({ identityId: 'alice', generation: 1 }) }, library: { list: async () => listing } });
    return { service, filename, xml, directory, listing, setListing(value) { listing = value; } };
}

test('owner guide flags follow separate native decisions without changing the project', async t => { // NEW
    const f = await fixture(t), result = await f.service.list();
    assert.deepEqual(result.authorityProjects, [{ diagramId: 'project', complete: true }]); assert.equal(result.catalogComplete, true);
    assert.equal(result.gardens.length, 1); const garden = result.gardens[0];
    assert.equal(garden.canTrade, true); assert.equal(garden.canManageCsa, true); assert.equal(garden.canPublishCsa, true); assert.equal(garden.selfCreated, true);
    assert.equal(result.inventories[0].ownerIdentityId, 'alice'); assert.equal(await fs.readFile(f.filename, 'utf8'), f.xml);
});

test('garden picker names keep project and garden separators intact', async t => {
    const f = await fixture(t);
    f.listing.gardens[0].projectName = 'Cedar / Farm';
    await fs.writeFile(f.filename, f.xml.replace('label="Garden"', 'garden_name="Green / House"'));
    const { gardens: [garden] } = await f.service.list();
    assert.equal(garden.projectName, 'Cedar / Farm');
    assert.equal(garden.gardenName, 'Green / House');
    assert.equal(garden.name, 'Project / Green / House');
});

test('project administrator rank does not grant another owner’s business authority', async t => { // NEW
    const f = await fixture(t, { admin: true, owner: 'another-owner' }), result = await f.service.list();
    assert.equal(result.authorityProjects[0].complete, true); assert.equal(result.gardens.length, 1);
    assert.equal(result.gardens[0].canTrade, false); assert.equal(result.gardens[0].canManageCsa, false); assert.equal(result.gardens[0].canPublishCsa, false);
    assert.equal(result.inventories[0].ownerIdentityId, 'alice');
});

test('missing downloads and unreadable files remain unknown, while disabled accounts confirm no authority', async t => { // NEW
    const f = await fixture(t, { disabled: true });
    f.setListing({ gardens: [...f.listing.gardens, { diagramId: 'offline', available: false }, { diagramId: 'missing', available: true, path: path.join(f.directory, 'missing.drawio') }], errors: [] });
    const result = await f.service.list(); assert.equal(result.catalogComplete, true);
    assert.deepEqual(result.authorityProjects, [{ diagramId: 'project', complete: true }, { diagramId: 'offline', complete: false }, { diagramId: 'missing', complete: false }]);
    assert.equal(result.gardens.length, 0); assert.equal(result.inventories.length, 0); assert.equal(result.errors.length, 1);
    f.setListing({ gardens: [], errors: ['A registration could not be verified.'] }); assert.equal((await f.service.list()).catalogComplete, false);
});
