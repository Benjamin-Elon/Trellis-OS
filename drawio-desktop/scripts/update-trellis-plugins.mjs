/** Generate the Trellis tables and dependency loader without rebuilding unrelated draw.io code. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import manifest from './trellis-plugins.cjs';

const traverse = traverseModule.default || traverseModule;
const root = fileURLToPath(new URL('../drawio/src/main/webapp/', import.meta.url));
const { desktop, migrations, defaults, aliases, inventory, consumers, registry, base, roadmap, scheduler } = manifest;
const ids = defaults.map(([id]) => id);
const deps = inventory.map(([file, name]) => [file, name]);
const all = [...Object.keys(desktop), ...ids, ...Object.keys(aliases), ...inventory.map(row => row[2]).filter(Boolean)];
if (new Set(all).size !== all.length || [...consumers, roadmap.core, roadmap.manager].some(id => !ids.includes(id)) ||
    migrations.some(([id, key]) => !key || !(ids.includes(id) || Object.hasOwn(desktop, id))) ||
    new Set(migrations.map(([, key]) => key)).size !== migrations.length ||
    ids.indexOf(roadmap.core) >= ids.indexOf(roadmap.manager) ||
    new Set(deps.map(row => row[1])).size !== deps.length) throw Error('Invalid Trellis plugin IDs or exports');
for (const file of [...Object.values(desktop), ...Object.values(registry), ...[...deps, ...scheduler].map(([file]) => base + file)]) {
    if (!file?.startsWith(base) || path.dirname(file) !== base.slice(0, -1) ||
        !fs.statSync(path.join(root, file)).isFile()) throw Error('Invalid plugin file ' + file);
}

const settings = ['trellisDefaultPluginIds', 'trellisDefaultPluginPaths'];
const app = ['pluginRegistry', 'publicPlugin', 'inventoryPluginId', 'loadInventoryPlugin', 'loadRoadmapPlugin', 'loadPlugins'];
const loaders = new Map();
const updates = [];
function stageTables(relative, tables) {
    const filename = path.join(root, relative);
    const source = fs.readFileSync(filename, 'utf8');
    let updated = source;
    for (const [name, value] of Object.entries(tables)) {
        const pattern = new RegExp('const ' + name + ' = [^\\r\\n]*?;');
        if (!pattern.test(updated)) throw Error('Missing ' + name + ' in ' + relative);
        updated = updated.replace(pattern, () => 'const ' + name + ' = ' + JSON.stringify(value) + ';');
    }
    if (source !== updated) {
        new vm.Script(updated, { filename });
        updates.push({ filename, source, updated });
    }
}
stageTables(registry.gardenScheduler, { CORE_DEPENDENCIES: scheduler });
stageTables('js/diagramly/ElectronApp.js', { desktopPlugins: desktop, migrations });
for (const file of ['diagramly/App.js', 'diagramly/Settings.js', 'app.min.js', 'integrate.min.js']) {
    const filename = path.join(root, 'js', file);
    const source = fs.readFileSync(filename, 'utf8');
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const nodes = new Map(), edits = [];
    function identify(key, node) {
        if (nodes.has(key)) throw Error(file + ': ambiguous ' + key);
        nodes.set(key, node);
    }
    traverse(parse(source, { attachComment: false }), {
        noScope: true,
        AssignmentExpression({ node }) {
            const left = node.left;
            if (left.object?.name === 'App' && app.includes(left.property?.name)) identify(left.property.name, node.right);
        },
        VariableDeclarator({ node }) {
            if (node.id.name !== 'mxSettings') return;
            for (const property of node.init.properties) {
                const key = property.key.name || property.key.value;
                if (settings.includes(key)) identify(key, property.value);
            }
        }
    });
    const expected = file.endsWith('Settings.js') ? settings : file.endsWith('App.js') ? app : [...app, ...settings];
    const code = node => source.slice(node.start, node.end);
    for (const key of expected) {
        const node = nodes.get(key);
        if (!node) throw Error(file + ': missing ' + key);
        let replacement;
        if (key === 'pluginRegistry' || key === 'trellisDefaultPluginPaths') {
            const other = node.properties.filter(p => !p.value.value?.startsWith(base));
            if (other.some(p => Object.hasOwn(registry, p.key.name || p.key.value))) throw Error('Foreign plugin ID collision');
            const entries = [...other.map(code), ...Object.entries(registry).map(([id, url]) => JSON.stringify(id) + ': ' + JSON.stringify(url))];
            replacement = '{\n    ' + entries.join(',\n    ') + '\n}';
        } else if (key === 'publicPlugin' || key === 'trellisDefaultPluginIds') {
            replacement = JSON.stringify(ids, null, 4);
        } else {
            // Only the source App owns loader behavior. Preserve the generic upstream loop in each bundle.
            const text = code(node).replace(/\r\n/g, '\n');
            if (key === 'loadPlugins') {
                const guard = /if\s*\([^\n{}]*\)\s*\{\s*App\.loadInventoryPlugin\(plugins\[i\]\);\s*continue;\s*\}/;
                if (!guard.test(text)) throw Error(file + ': missing dependency dispatch');
                replacement = text.replace(guard, 'if (' + JSON.stringify(consumers) + '.indexOf(plugins[i]) >= 0) { App.loadInventoryPlugin(plugins[i]); continue; }');
                const roadmaps = /if\s*\([^\n{}]*\)\s*\{\s*App\.loadRoadmapPlugin\(plugins\[i\]\);\s*continue;\s*\}/;
                if (!roadmaps.test(replacement)) throw Error(file + ': missing roadmap dispatch');
                replacement = replacement.replace(roadmaps, 'if (' + JSON.stringify([roadmap.core, roadmap.manager]) +
                    '.indexOf(plugins[i]) >= 0) { App.loadRoadmapPlugin(plugins[i]); continue; }');
            } else if (key === 'loadRoadmapPlugin') {
                if (file === 'diagramly/App.js') {
                    const table = /var dependency = \{[^\n]*?\};/;
                    if (!table.test(text)) throw Error('Missing roadmap dependency table');
                    loaders.set(key, text.replace(table, 'var dependency = ' + JSON.stringify(roadmap) + ';'));
                }
                replacement = loaders.get(key);
            } else {
                if (file === 'diagramly/App.js') {
                    const pattern = key === 'inventoryPluginId' ? /return \[[^\n]*?\]\.filter/ : /var dependencies = \[.*?\];/;
                    if (!pattern.test(text)) throw Error('Missing loader table in ' + key);
                    loaders.set(key, text.replace(pattern, key === 'inventoryPluginId' ?
                        'return ' + JSON.stringify(consumers) + '.filter' : 'var dependencies = ' + JSON.stringify(deps) + ';'));
                }
                replacement = loaders.get(key);
            }
        }
        if (file === 'diagramly/Settings.js') replacement = replacement.replace(/\n/g, '\n\t');
        edits.push({ start: node.start, end: node.end, replacement: replacement.replace(/\r?\n/g, newline) });
    }
    let updated = source;
    for (const edit of edits.sort((a, b) => b.start - a.start))
        updated = updated.slice(0, edit.start) + edit.replacement + updated.slice(edit.end);
    if (source !== updated) {
        new vm.Script(updated, { filename });
        updates.push({ filename, source, updated });
    }
}
if (process.argv.includes('--check') && updates.length)
    throw Error('Run npm run plugins:sync to update ' + updates.map(item => path.basename(item.filename)).join(', '));
for (const { filename, source, updated } of updates) {
    if (fs.readFileSync(filename, 'utf8') !== source) throw Error('File changed during generation: ' + filename);
    fs.writeFileSync(filename, updated);
    console.log('Updated ' + filename);
}
