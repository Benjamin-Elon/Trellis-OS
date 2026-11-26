/** Visual previews reuse production parsing and permissions without exposing project metadata. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { projectPreviewModel } from '../src/main/trellis-project-preview.js'; // NEW

const escape = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;'); // NEW
function diagram({ users = { usersEnabled: false, users: [] }, gardenAttributes = '', extra = '' } = {}) { // NEW
    return inspectDiagram('<mxGraphModel><root><mxCell id="0" trellis_users_json="' + escape(JSON.stringify(users)) + '"/><mxCell id="1" parent="0"/><object id="garden" label="Herbs" garden_module="1" private_note="secret" ' + gardenAttributes + '><mxCell parent="1" vertex="1"><mxGeometry x="0" y="0" width="400" height="200" as="geometry"/></mxCell></object><object id="bed" label="Basil" secret="recipe"><mxCell parent="garden" vertex="1" style="fillColor=#99cc66;image=https://private.example/image.png"><mxGeometry x="20" y="20" width="80" height="40" as="geometry"/></mxCell></object>' + extra + '</root></mxGraphModel>'); // NEW
} // NEW

test('preview keeps garden geometry and labels, strips metadata and remote images, and omits other workspaces', () => { // NEW
    const state = diagram({ extra: '<object id="tasks" label="Private work"><mxCell parent="1" vertex="1"/></object>' }), xml = projectPreviewModel(state, 'alice'); // NEW
    assert.match(xml, /value="Herbs"/); assert.match(xml, /value="Basil"/); assert.match(xml, /width="400"/); // NEW
    assert.doesNotMatch(xml, /trellis_users|private_note|secret|private\.example|Private work|tasks/); // NEW
    assert.equal(inspectDiagram(xml).cells.find(cell => cell.id === '1').node.getAttribute('visible'), '1'); // NEW
}); // NEW

test('preview enforces identity and garden access, including an administrator identity binding', () => { // NEW
    const member = { id: 'u', portableIdentityId: 'alice' }, users = { usersEnabled: true, users: [member] }; // NEW
    assert.equal(projectPreviewModel(diagram({ users }), 'alice', 'u'), null); // NEW
    const visible = diagram({ users, gardenAttributes: 'trellis_access_user_ids_json="[&quot;u&quot;]"' }); // NEW
    assert.match(projectPreviewModel(visible, 'alice', 'u'), /value="Basil"/); assert.equal(projectPreviewModel(visible, 'bob', 'u'), null); // NEW
    assert.equal(projectPreviewModel(diagram({ users: { usersEnabled: false, users: [member] } }), 'bob', 'u'), null); // NEW
}); // NEW

test('preview chooses the first readable garden instead of including a hidden neighboring module', () => { // NEW
    const state = diagram({ users: { usersEnabled: true, users: [{ id: 'u', portableIdentityId: 'alice' }] }, extra: '<object id="allowed" label="Allowed" garden_module="1" trellis_access_open="1"><mxCell parent="1" vertex="1"/></object>' }); // NEW
    const xml = projectPreviewModel(state, 'alice', 'u'); assert.match(xml, /value="Allowed"/); assert.doesNotMatch(xml, /Basil|Herbs|recipe/); // NEW
}); // NEW

test('preview handles ordinary diagrams and refuses oversized visual models', () => { // NEW
    const state = diagram(); for (const cell of state.cells) cell.node.removeAttribute('garden_module'); // NEW
    assert.match(projectPreviewModel(state, 'alice'), /Basil/); // NEW
    const many = diagram(); many.cells.push(...Array(2501).fill(many.cells.at(-1))); assert.equal(projectPreviewModel(many, 'alice'), null); // NEW
}); // NEW
