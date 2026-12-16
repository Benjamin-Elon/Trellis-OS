/** Mirror only the native clipboard methods into the shipped draw.io runtimes. */
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { parse } from '@babel/parser';

const directory = new URL('../drawio/src/main/webapp/js/', import.meta.url);
const source = await fs.readFile(new URL('diagramly/EditorUi.js', directory), 'utf8');

function method(text, name, next) {
    const anchor = 'EditorUi.prototype.' + name;
    const from = text.indexOf(anchor), to = text.indexOf('EditorUi.prototype.' + next, from);
    if (from < 0 || from !== text.lastIndexOf(anchor) || to <= from) throw Error('Missing or ambiguous ' + name);
    const body = parse(text.slice(from, to)).program.body;
    if (body.length !== 1 || body[0].expression?.right?.type !== 'FunctionExpression') {
        throw Error('Unexpected method boundaries for ' + name);
    }
    return [from, from + body[0].end];
}

for (const name of ['app.min.js', 'integrate.min.js']) {
    const file = new URL(name, directory);
    const bundle = await fs.readFile(file, 'utf8');
    let updated = bundle;
    for (const [key, next] of [['installNativeClipboardHandler', 'setCurrentTheme'], ['copyCells', 'copyXml']]) {
        const replacement = source.slice(...method(source, key, next)).replace(/^[ \t]+$/gm, '');
        const [from, to] = method(updated, key, next);
        updated = updated.slice(0, from) + replacement + updated.slice(to);
    }
    new vm.Script(updated, {filename:name});
    if (updated !== bundle) await fs.writeFile(file, updated);
}
