import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import manifest from '../scripts/trellis-plugins.cjs';
import { gardenKey, sameGarden } from '../src/main/trellis-garden-reference.js';
import '../drawio/src/main/webapp/js/trellis-field-protocol.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = 'drawio/src/main/webapp/';
const read = file => readFileSync(path.join(root, file), 'utf8');
const plugin = id => read(web + manifest.registry[id]);
const traverse = traverseModule.default || traverseModule;

test('desktop installs and releases use the committed npm lockfile', () => {
    assert.equal(existsSync(path.join(root, 'yarn.lock')), false, 'Remove the desktop yarn.lock');
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages[''].version, pkg.version);
    for (const group of ['dependencies', 'devDependencies']) {
        assert.deepEqual(lock.packages[''][group], pkg[group]);
    }
    const workflows = '../.github/workflows/';
    const files = readdirSync(path.join(root, workflows)).filter(name => /\.ya?ml$/.test(name)).map(name => workflows + name);
    files.push('scripts/release-prepare.mjs', 'scripts/package-hosted-pilot.mjs', 'scripts/audit-product.mjs', 'deploy/Dockerfile.hosted');
    for (const file of files) assert.doesNotMatch(read(file), /\byarn(?:pkg)?\b/i, file);
    for (const [name, command] of Object.entries(pkg.scripts)) assert.doesNotMatch(command, /\byarn(?:pkg)?\b/i, name);
});

// Follow local static imports and re-exports without starting Electron, services or a database.
test('main-process imports are acyclic and service utilities do not pull in a runtime', () => {
    const visited = new Map();
    function visit(file, chain = []) {
        assert.ok(!chain.includes(file), [...chain, file].join(' -> '));
        if (visited.has(file)) return visited.get(file);
        const dependencies = new Set();
        const source = read(file);
        const { program } = parse(source, { sourceType: 'unambiguous', attachComment: false });
        for (const node of program.body) {
            const url = node.source?.value;
            if (!url?.startsWith('.') || !/\.[cm]?js$/.test(url)) continue;
            const next = path.posix.join(path.posix.dirname(file), url);
            dependencies.add(next);
            for (const dependency of visit(next, [...chain, file])) dependencies.add(dependency);
        }
        visited.set(file, dependencies);
        return dependencies;
    }
    const main = name => 'src/main/trellis-' + name + '.js';
    for (const name of readdirSync(path.join(root, 'src/main'))) {
        if (!/\.[cm]?js$/.test(name)) continue;
        const file = 'src/main/' + name;
        visit(file);
        if (file !== main('garden-reference')) {
            // Page-local snapshot lookups have a separate, two-part identity inside their own function.
            assert.doesNotMatch(read(file), /^(?:export )?(?:function |(?:const|let|var) )(?:sameGarden|gardenKey)\b/m, file);
        }
    }
    for (const name of ['hosting-lock', 'exchange-broker', 'hosted-mail', 'recovery-authority', 'csa-service']) {
        const dependencies = visit(main(name));
        for (const runtime of ['hosted-pilot', 'syncthing-service'])
            assert.ok(!dependencies.has(main(runtime)), name + ' depends on ' + runtime);
    }
    for (const name of ['identity-service', 'garden-library-service', 'garden-join-service', 'project-trash', 'exchange-rates', 'exchange-broker'])
        assert.match(read(main(name)), /from ['"]\.\/trellis-file-persistence\.js['"]/, name);
});

test('garden keys retain the persisted tuple and missing-page convention', () => {
    const garden = { diagramId: 'project', gardenId: 'bed' };
    assert.equal(gardenKey(garden), '["project","","bed"]');
    assert.ok(sameGarden(garden, { ...garden, pageId: '' }));
    for (const field of ['diagramId', 'pageId', 'gardenId']) {
        const other = { ...garden, [field]: 'other' };
        assert.equal(sameGarden(garden, other), false);
        assert.notEqual(gardenKey(garden), gardenKey(other));
    }
});

test('plugins delegate domain calculations and classification to their owners', () => {
    const owners = new Map([
        ['gardenScheduler', ['parseISODateUTCValue', 'asUTCDate', 'dateFromDOY', 'resolveHarvestWindowDays',
            'estimateSoilTempC', 'firstSoilReadyDate', 'sowDateInWindow', 'resolveMethodBehavior']],
        ...['plantingGroup', 'gardenLinking'].map(id => [id, ['getTaskDateRange', 'parseTaskOverlayDate',
            'getLaneColorForCard', 'compareTaskCardsByStartDate', 'getLaneStatusKeyForTask', 'sideToward', 'anchorOnSide']])
    ]);
    for (const [id] of manifest.defaults) {
        const source = plugin(id);
        if (id !== 'trellisContextMenu') assert.doesNotMatch(source, /TrellisContextMenu\.register\(/, id);
        if (id === 'trellisUsers') continue; // Permission checks have a separate contract.
        if (!owners.has(id) && !/function (isGardenModule|isGardenBed|findGardenModuleAncestor)\(/.test(source)) continue;
        const names = new Set(owners.get(id));
        traverse(parse(source, { attachComment: false }), {
            noScope: true,
            FunctionDeclaration({ node }) {
                const name = node.id?.name;
                assert.ok(!names.has(name), id + ' reimplements ' + name);
                if (['isGardenModule', 'isGardenBed', 'findGardenModuleAncestor'].includes(name))
                    assert.match(source.slice(node.start, node.end), /TrellisSpatial\./, id + ' ' + name);
            }
        });
    }
});

test('core dependencies expose their declared scheduler APIs in production order', () => {
    const window = vm.createContext({});
    window.window = window;
    for (const [file, key, exports] of manifest.scheduler) {
        vm.runInContext(read(web + manifest.base + file), window, { filename: file });
        for (const name of exports) assert.equal(typeof window.USL.scheduler[key][name], 'function', file + ' ' + name);
    }
});

test('editor scripts load in order and early menu contributors share one load and can retry', () => {
    const html = read(web + 'index.html');
    const window = {}, requests = [], registered = [];
    let previous = -1;
    for (const name of ['spatial', 'plugin-ui', 'task-overlay']) {
        const file = 'js/trellis-' + name + '.js';
        const index = html.indexOf('src="' + file + '"');
        assert.ok(index > previous, file);
        previous = index;
        vm.runInNewContext(read(web + file), { window, mxscript: (...args) => requests.push(args) });
    }
    const ui = { dialog: { bg: { style: {} }, container: { style: {} } } };
    const { elevateDialog, registerContextMenu } = window.TrellisPluginUI;
    elevateDialog(ui);
    assert.equal(ui.dialog.container.style.zIndex, '2000000000');
    assert.equal(ui.dialog.bg.style.zIndex, '1999999999');
    registerContextMenu(ui, 'failed');
    requests[0][5]();
    registerContextMenu(ui, 'planting');
    registerContextMenu(ui, 'linking');
    assert.equal(requests.length, 2);
    assert.equal(requests[1][0], manifest.registry.trellisContextMenu);
    window.TrellisContextMenu = { install: editor => assert.equal(editor, ui), register: value => registered.push(value) };
    requests[1][1]();
    requests[1][1]();
    registerContextMenu(ui, 'tasks');
    assert.deepEqual(registered, ['planting', 'linking', 'tasks']);
});

test('the native storage adapter uses the Field protocol byte limit', () => {
    const protocol = globalThis.TrellisFieldProtocol;
    const java = read('android-companion/android/app/src/main/java/studio/trellis/field/TrellisSyncPlugin.java');
    const factors = java.match(/\bMAX_BYTES\s*=\s*([\d\s*]+);/)[1].split('*').map(Number);
    assert.equal(factors.reduce((n, factor) => n * factor), protocol.MAX_BYTES);
    assert.match(java, /getBytes\(StandardCharsets\.UTF_8\)\.length > MAX_BYTES/);
});
