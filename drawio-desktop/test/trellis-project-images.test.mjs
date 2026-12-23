/** Project image validation and the ordinary-save administrator boundary. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readPhoto, LIMITS } from '../src/main/trellis-input-policy.js';
import fixtures from './helpers/project-images.cjs'; // NEW
import { images, projectImages, withProjectImages, imageVersion } from '../src/main/trellis-project-images.js'; // NEW
import { validateProjectNameChange } from '../src/main/trellis-project-naming.js'; // NEW
import { projectSummary } from '../src/main/trellis-project-summary.js'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
const escape = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;'); // NEW
const xml = () => '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="garden" trellis_history_id="garden" trellis_users_json="' + escape(JSON.stringify({ usersEnabled: true, users: [{ id: 'admin', admin: true }, { id: 'member', admin: false }] })) + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
const record = () => ({ version: 1, full: fixtures.fullImage, thumbnail: fixtures.thumbnailImage }); // NEW

async function photoDirectory(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-photos-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    return { root, appBase: path.join(root, 'app') };
}

test('photo import reads JPEG headers independently of metadata and preserves editable project sources', async t => {
    const { root, appBase } = await photoDirectory(t);
    for (const [ext, bytes] of [['JPG', fixtures.noMetadata], ['jpeg', fixtures.baseline], ['Jfif', fixtures.baseline], ['jpe', fixtures.progressive]]) {
        const file = path.join(root, 'Garden.' + ext);
        await fs.writeFile(file, bytes);
        const sourceDataUrl = await readPhoto(file, appBase);
        assert.equal(sourceDataUrl, 'data:image/jpeg;base64,' + bytes.toString('base64'));
        const value = record();
        for (const target of ['full', 'thumbnail']) {
            value[target] = { ...value[target], editing: { ...value[target].editing, sourceDataUrl } };
        }
        const saved = projectImages(inspectDiagram(withProjectImages(xml(), value)));
        assert.equal(saved.full.editing.sourceDataUrl, sourceDataUrl);
        assert.equal(saved.thumbnail.editing.sourceDataUrl, sourceDataUrl);
    }
});

test('the photo reader keeps PNG and WebP sources intact', async t => {
    const { root, appBase } = await photoDirectory(t);
    const webp = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
    for (const [name, url] of [['photo.PNG', fixtures.png(1, 1)], ['photo.webp', webp]]) {
        const file = path.join(root, name);
        await fs.writeFile(file, Buffer.from(url.split(',')[1], 'base64'));
        assert.equal(await readPhoto(file, appBase), url);
    }
});

test('the photo reader rejects protected paths, invalid content and oversized files', async t => {
    const { root, appBase } = await photoDirectory(t);
    const file = path.join(root, 'photo.jpg');
    await assert.rejects(readPhoto(file, appBase), { code: 'ENOENT' });
    await assert.rejects(readPhoto(path.join(appBase, 'photo.jpg'), appBase), { code: 'IMAGE_ACCESS' });
    await assert.rejects(readPhoto(path.join(root, 'garden.drawio'), appBase), { code: 'INVALID_IMAGE' });
    for (const data of [Buffer.from('not a photo'), fixtures.noMetadata.subarray(0, 30),
        Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')]) {
        await fs.writeFile(file, data);
        await assert.rejects(readPhoto(file, appBase), { code: 'INVALID_IMAGE' });
    }
    const huge = Buffer.from(fixtures.noMetadata);
    const frame = huge.indexOf(Buffer.from([0xff, 0xc0]));
    huge.writeUInt16BE(6000, frame + 5);
    huge.writeUInt16BE(8000, frame + 7);
    await fs.writeFile(file, huge);
    await assert.rejects(readPhoto(file, appBase), { code: 'IMAGE_LIMIT' });
    await fs.truncate(file, LIMITS.raster + 1);
    await assert.rejects(readPhoto(file, appBase), { code: 'INPUT_LIMIT' });
});

test('landscape thumbnails round-trip their format and enforce the matching PNG dimensions', () => { // CHANGE
    const thumbnail = { ...fixtures.thumbnailImage, dataUrl: fixtures.png(96, 54), editing: { ...fixtures.thumbnailImage.editing, shape: 'landscape' } }; // CHANGE
    const saved = withProjectImages(xml(), { version: 1, full: fixtures.fullImage, thumbnail }); // CHANGE
    assert.equal(projectImages(inspectDiagram(saved)).thumbnail.editing.shape, 'landscape'); // CHANGE
    const summary = projectSummary(saved, [], true).projectImages; // CHANGE
    assert.equal(summary.thumbnail.shape, 'landscape'); assert.equal(summary.thumbnail.dataUrl, thumbnail.dataUrl); // CHANGE
    assert.doesNotMatch(JSON.stringify(summary), /sourceDataUrl|editing/); // CHANGE
    assert.throws(() => images.photo({ ...thumbnail, dataUrl: fixtures.png(96, 96) }, 'thumbnail'), /dimensions/); // CHANGE
    assert.throws(() => images.photo({ ...thumbnail, editing: { ...thumbnail.editing, shape: 'circle' } }, 'thumbnail'), /dimensions/); // CHANGE
    assert.doesNotThrow(() => validateProjectNameChange(xml(), saved, 'admin')); // CHANGE
    assert.throws(() => validateProjectNameChange(xml(), saved, 'member'), /administrator/); // CHANGE
}); // CHANGE
test('public project images preserve crops and masks without editing sources', () => { // NEW
    const value = record(); value.thumbnail = { ...value.thumbnail, editing: { ...value.thumbnail.editing, shape: 'hexagon' } }; // NEW
    const saved = withProjectImages(xml(), value), result = projectSummary(saved, [], true).projectImages; // NEW
    assert.equal(result.full.dataUrl, value.full.dataUrl); assert.equal(result.thumbnail.shape, 'hexagon'); // NEW
    assert.doesNotMatch(JSON.stringify(result), /sourceDataUrl|editing|centerX|zoom/); // NEW
    assert.equal(projectImages(inspectDiagram(saved)).thumbnail.editing.sourceDataUrl, value.thumbnail.editing.sourceDataUrl); // NEW
}); // NEW
test('only accepted active administrators may change or remove image metadata', () => { // NEW
    const initial = xml(), added = withProjectImages(initial, record()); // NEW
    assert.throws(() => validateProjectNameChange(initial, added, 'member'), /administrator/); // NEW
    assert.doesNotThrow(() => validateProjectNameChange(initial, added, 'admin')); // NEW
    const forgedAdmin = added.replace('&quot;admin&quot;:false', '&quot;admin&quot;:true'); // NEW
    assert.throws(() => validateProjectNameChange(initial, forgedAdmin, 'member'), /administrator/); // NEW
    assert.throws(() => validateProjectNameChange(added, initial, 'admin'), /instead of removing/); // NEW
    const duplicate = added.replace('</root>', '<object id="second" ' + images.ATTR + '="' + escape(JSON.stringify(record())) + '"><mxCell parent="1"/></object></root>'); // NEW
    assert.throws(() => projectImages(inspectDiagram(duplicate)), /one document identity/); // NEW
}); // NEW
test('legacy missing images and inherited thumbnails remain explicit', () => { // NEW
    assert.equal(projectImages(inspectDiagram(xml())), null); // NEW
    const fullOnly = { version: 1, full: fixtures.fullImage, thumbnail: null }; // NEW
    const first = withProjectImages(xml(), fullOnly), customized = withProjectImages(first, record()), reset = withProjectImages(customized, fullOnly); // NEW
    assert.doesNotThrow(() => validateProjectNameChange(customized, reset, 'admin')); // NEW
    assert.equal(projectImages(inspectDiagram(reset)).thumbnail, null); // NEW
    assert.equal(imageVersion(projectImages(inspectDiagram(reset)).full), imageVersion(images.normalize(fullOnly).full)); // NEW
}); // NEW
test('moving an image between same-ID metadata cells on different pages requires an administrator', () => { // NEW
    const model = withProjectImages(xml(), record()), bare = xml(); // NEW
    const before = '<mxfile><diagram id="first">' + model + '</diagram><diagram id="second">' + bare + '</diagram></mxfile>'; // NEW
    const after = '<mxfile><diagram id="first">' + bare + '</diagram><diagram id="second">' + model + '</diagram></mxfile>'; // NEW
    assert.throws(() => validateProjectNameChange(before, after, 'member'), /administrator/); // NEW
    assert.doesNotThrow(() => validateProjectNameChange(before, after, 'admin')); // NEW
}); // NEW
test('project photos reject remote references, invalid crop data and incorrect raster dimensions', () => { // NEW
    assert.throws(() => images.normalize({ version: 1 }), /required/); // NEW
    for (const dataUrl of ['https://example.test/image.png', fixtures.png(96, 96), 'data:image/png;base64,AAAA']) assert.throws(() => images.photo({ ...fixtures.fullImage, dataUrl }, 'full')); // NEW
    assert.throws(() => images.photo({ ...fixtures.fullImage, editing: { ...fixtures.fullImage.editing, zoom: 5 } }, 'full'), /crop/); // NEW
    assert.throws(() => images.photo({ ...fixtures.fullImage, editing: { ...fixtures.fullImage.editing, sourceDataUrl: fixtures.png(1025, 1) } }, 'full'), /dimensions/); // NEW
}); // NEW

/** Identical raw bytes share one address even when the signed display metadata changes. */ // NEW
test('public image references deduplicate bytes and separate missing assets from authorization metadata', async () => { // NEW
    const { publicProjectImages } = await import('../src/main/trellis-project-images.js'), { digest, canonical } = await import('../src/main/trellis-share-protocol.js'), written = new Map(), repository = { put: async (kind, bytes) => { const hash = digest(bytes); written.set(hash, Buffer.from(bytes)); return { version: 1, scope: { kind: 'project', id: 'garden' }, kind, hash, bytes: bytes.length }; } }; // NEW
    const first = await publicProjectImages(record(), repository), second = await publicProjectImages({ ...record(), full: { ...record().full, updatedAt: 'changed' } }, repository); // NEW
    assert.equal(first.version, 2); assert.equal(first.full.ref.hash, second.full.ref.hash); assert.equal(written.size, 2); assert.doesNotMatch(canonical(first), /dataUrl|sourceDataUrl|base64/); assert.deepEqual(images.display(first), first); // NEW
    assert.throws(() => images.display({ ...first, full: { ...first.full, ref: { ...first.full.ref, hash: '../escape' } } }), /address/); // NEW
    written.clear(); assert.deepEqual(images.display(first), first); // NEW: display metadata validation does not read image bytes.
}); // NEW
