/** Project declarations remain shared metadata, independently authorized from personal acceptance. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { validateProjectNameChange } from '../src/main/trellis-project-naming.js'; // NEW
import { projectSummary } from '../src/main/trellis-project-summary.js'; // NEW
import { licenseRecord } from '../src/main/trellis-license.js'; // NEW
import { validatePermissionChanges } from '../src/main/trellis-permission-policy.js'; // NEW
import { loadPlantTilerMxGraph } from './helpers/plant-tiler-mxgraph-harness.cjs'; // NEW
const api = globalThis.TrellisProjectLicense, declaration = { version: 1, category: 'commercial', organization: 'Garden cooperative' }; // NEW
const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="garden" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;member&quot;}]}"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
function documentWith(value, cellId = '1') { const state = inspectDiagram(xml); state.cells.find(cell => cell.id === cellId).node.setAttribute(api.ATTR, JSON.stringify(value)); return state.document.serialize(); } // NEW
test('project use is validated, shared in summaries, and absent on legacy projects', () => { // NEW
    assert.equal(projectSummary(xml, [], false).projectUse, null); assert.deepEqual(projectSummary(documentWith(declaration), [], false).projectUse, declaration); // NEW
    assert.throws(() => api.normalize({ ...declaration, category: 'approved' }), /category/); assert.throws(() => api.normalize({ ...declaration, approval: true }), /category/); // NEW
    assert.throws(() => validateProjectNameChange(xml, documentWith(declaration, '0'), 'admin'), /identity metadata/); // NEW
}); // NEW
test('only an existing project admin can change or remove use declarations', () => { // NEW
    const after = documentWith(declaration); assert.doesNotThrow(() => validateProjectNameChange(xml, after, 'admin')); // NEW
    assert.equal(validatePermissionChanges(xml, after, 'admin').allowed, true); assert.match(validatePermissionChanges(xml, after, 'member').reason, /administrator/); // NEW: enforce the same boundary in the shared browser/main policy.
    assert.throws(() => validateProjectNameChange(xml, after, 'member'), /administrator/); assert.throws(() => validateProjectNameChange(after, xml, 'member'), /administrator/); // NEW
    const state = inspectDiagram(after), copy = state.cells.find(cell => cell.id === '1').node.cloneNode(true); copy.setAttribute('id', 'duplicate'); state.cells[0].node.parentNode.appendChild(copy); // NEW
    assert.throws(() => validateProjectNameChange(xml, state.document.serialize(), 'admin'), /one document/); // NEW
}); // NEW
test('personal acceptance validates terms version and contains no project category or organisation', () => { // NEW
    const value = { version: '3', termsVersion: '3', declaration: 'ordinary', name: 'Alice', email: 'alice@example.test', signature: 'Alice', oathCompletedAt: '2026-11-25T00:00:00Z' }; // NEW
    assert.deepEqual(licenseRecord({ ...value, path: 'commercial', organization: 'Unrelated company' }), value); // NEW
    for (const changed of [{ termsVersion: 'unknown' }, { email: 'invalid' }, { signature: '' }, { oathCompletedAt: 'invalid' }]) assert.throws(() => licenseRecord({ ...value, ...changed }), /license/); // NEW
}); // NEW
test('moving use metadata between pages requires administration while ordinary file wrapping does not', () => { // NEW
    const declared = documentWith(declaration), page = (id, model) => '<diagram id="' + id + '" name="Garden">' + model + '</diagram>'; // NEW
    const before = '<mxfile>' + page('a', declared) + page('b', xml) + '</mxfile>', after = '<mxfile>' + page('a', xml) + page('b', declared) + '</mxfile>'; // NEW
    assert.throws(() => validateProjectNameChange(before, after, 'member'), /administrator/); assert.doesNotThrow(() => validateProjectNameChange(before, after, 'admin')); // NEW
    assert.doesNotThrow(() => validateProjectNameChange(declared, '<mxfile>' + page('a', declared) + '</mxfile>', 'member')); // NEW
}); // NEW
function fixture(t) { // NEW
    const f = loadPlantTilerMxGraph(); t.after(() => f.close()); const w = f.window; // NEW
    for (const name of ['trellis-project-location.js', 'trellis-project-license.js']) w.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/' + name, import.meta.url), 'utf8')); // NEW
    const node = w.mxUtils.createXmlDocument().createElement('object'); node.setAttribute('trellis_users_diagram_id', 'garden'); f.graph.getModel().setValue(f.graph.getDefaultParent(), node); // NEW
    f.graph.insertVertex(f.graph.getDefaultParent(), 'plain', 'Plain label', 0, 0, 30, 30); return f; // NEW
} // NEW
test('project use saves with native undo, survives reload, and rejects stale Settings drafts', t => { // NEW
    const f = fixture(t), A = f.window.TrellisProjectLicense, values = [], host = f.window.document.createElement('div'); f.window.document.body.append(host); // NEW
    const settings = A.settings(f.ui, (label, control) => { values.push([label, control]); host.append(control); }, true); // NEW
    const toggle = host.querySelector('[aria-label="Project use"]'), organization = host.querySelector('[aria-label="Project organisation (optional)"]'); assert.equal(toggle.getAttribute('role'), 'group'); assert.equal(toggle.querySelector('button').getAttribute('aria-pressed'), 'true'); assert.equal(host.querySelector('input[readonly]'), null); assert.equal(host.querySelector('select'), null); // CHANGE
    f.ui.confirm = (_message, yes) => yes(); host.querySelectorAll('button')[1].click(); organization.value = 'Garden cooperative'; settings.validate(); settings.apply(); // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(A.summary(A.read(f.ui)))), declaration); f.undoManager.undo(); assert.equal(A.read(f.ui), null); f.undoManager.redo(); // CHANGE
    const saved = f.window.mxUtils.getXml(new f.window.mxCodec().encode(f.graph.getModel())), doc = f.window.mxUtils.parseXml(saved); new f.window.mxCodec(doc).decode(doc.documentElement, f.graph.getModel()); // NEW
    assert.deepEqual(JSON.parse(JSON.stringify(A.summary(A.read(f.ui)))), declaration); assert.throws(() => settings.validate(), /changed/); // CHANGE
    f.graph.__trellisUsers = { isEnabled: () => true, getCurrentUser: () => ({ admin: false }) }; assert.throws(() => A.write(f.ui, declaration), /administrator/); // NEW
    const viewer = f.window.document.createElement('div'), viewerSettings = A.settings(f.ui, (_label, control) => viewer.append(control), false); assert.equal(viewer.querySelector('button').disabled, true); assert.equal(viewerSettings.changed(), false); viewerSettings.validate(); // CHANGE
}); // NEW
test('ordinary local files acquire one stable metadata identity when project use is first saved', t => { // NEW
    const f = fixture(t), A = f.window.TrellisProjectLicense, layer = f.graph.getDefaultParent(); f.graph.getModel().setValue(layer, 'Local garden'); // NEW
    A.write(f.ui, declaration); const id = layer.getAttribute('trellis_history_id'); assert.ok(id); assert.equal(layer.getAttribute('label'), 'Local garden'); assert.deepEqual(JSON.parse(JSON.stringify(A.read(f.ui))), declaration); // NEW
    A.write(f.ui, { ...declaration, category: 'education' }); assert.equal(layer.getAttribute('trellis_history_id'), id); // NEW
}); // NEW
test('project city catalog changes require administration and one valid identity metadata owner', () => { // NEW
    const C = globalThis.TrellisReferenceCore, catalog = C.capture({ schema: {}, tables: {} }), key = globalThis.TrellisProjectLocation.CATALOG, state = inspectDiagram(xml); // NEW
    state.cells.find(cell => cell.id === '1').node.setAttribute(key, JSON.stringify(catalog)); const after = state.document.serialize(); // NEW
    assert.doesNotThrow(() => validateProjectNameChange(xml, after, 'admin')); assert.equal(validatePermissionChanges(xml, after, 'admin').allowed, true); // NEW
    assert.throws(() => validateProjectNameChange(xml, after, 'member'), /administrator/); assert.throws(() => validateProjectNameChange(after, xml, 'member'), /administrator/); assert.match(validatePermissionChanges(xml, after, 'member').reason, /administrator/); // NEW
    const invalid = inspectDiagram(after); invalid.cells.find(cell => cell.id === '1').node.setAttribute(key, '{}'); assert.throws(() => validateProjectNameChange(after, invalid.document.serialize(), 'admin')); // NEW
    const misplaced = inspectDiagram(xml); misplaced.cells.find(cell => cell.id === '0').node.setAttribute(key, JSON.stringify(catalog)); assert.throws(() => validateProjectNameChange(xml, misplaced.document.serialize(), 'admin'), /identity metadata/); // NEW
}); // NEW
