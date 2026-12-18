/** Synchronize only the details toolbar and startup registrations into committed production bundles. */
import './update-trellis-plugins.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import generatorModule from '@babel/generator';
const traverse = traverseModule.default || traverseModule, generate = generatorModule.default || generatorModule;
const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drawio/src/main/webapp/js');
const assignments = new Map();
/** Stable member names identify the small set of source definitions mirrored in shipped bundles. */
function memberName(node) {
    if (node.type === 'Identifier') return node.name;
    if (node.type === 'MemberExpression' && !node.computed) return memberName(node.object) + '.' + node.property.name;
    return '';
}
for (const name of ['grapheditor/Toolbar.js']) {
    const source = await fs.readFile(path.join(directory, name), 'utf8');
    traverse(parse(source), {
        noScope: true,
        AssignmentExpression({ node }) {
            const key = memberName(node.left);
            if (['Toolbar.prototype.createTextToolbar', 'Toolbar.prototype.addItem'].includes(key)) assignments.set(key, node.right);
        }
    });
}
for (const filename of ['app.min.js', 'integrate.min.js']) {
    const fullPath = path.join(directory, filename), source = await fs.readFile(fullPath, 'utf8'), edits = [], found = new Set();
    function replace(node, replacement, key) {
        found.add(key);
        const code = generate(replacement, { compact: true, comments: false }).code;
        if (source.slice(node.start, node.end) !== code) edits.push({ start: node.start, end: node.end, code });
    }
    traverse(parse(source), {
        noScope: true,
        AssignmentExpression({ node }) { const key = memberName(node.left); if (assignments.has(key)) replace(node.right, assignments.get(key), key); }
    });
    if (found.size !== 2) throw new Error(filename + ': runtime anchors are missing.');
    let updated = source; for (const edit of edits.sort((a, b) => b.start - a.start)) updated = updated.slice(0, edit.start) + edit.code + updated.slice(edit.end);
    new vm.Script(updated, { filename });
    if (updated !== source) await fs.writeFile(fullPath, updated);
    console.log(filename + ': details toolbar synchronized.');
}
