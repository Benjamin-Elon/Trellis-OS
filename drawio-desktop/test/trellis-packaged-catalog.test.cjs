/** Native SQLite must receive a materialized file, including before the first editor seeds app data. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../src/main/electron.js'), 'utf8'), ast = require('@babel/parser').parse(source, { sourceType: 'module' }); // NEW
const callbacks = {}; let seedFunction; // NEW
require('@babel/traverse').default(ast, { noScope: true, FunctionDeclaration({ node }) { if (node.id?.name === 'ensureSeededDb') seedFunction = source.slice(node.start, node.end); }, ObjectProperty({ node }) { const name = node.key.name, code = source.slice(node.value.start, node.value.end); if (name === 'readDefaults' || name === 'listCities' && code.includes('SELECT * FROM Cities')) callbacks[name] = code; } }); // NEW
/** Electron's fs can read an ASAR member, while a native SQLite open cannot. */ // NEW
async function fixture(t) { // NEW
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'trellis-packaged-catalog-')); t.after(() => fs.promises.rm(root, { recursive: true, force: true })); // NEW
    const directory = path.join(root, 'app.asar/src/main'), seed = path.resolve(directory, '../../trellis_database/Trellis_database.sqlite'), live = path.join(root, 'profile/catalog.sqlite'); let copies = 0; // NEW
    const catalogFs = { ...fs, existsSync: filename => filename === seed || fs.existsSync(filename), copyFileSync(from, to) { assert.equal(from, seed); copies++; fs.writeFileSync(to, 'bundled catalog'); } }; // NEW
    class NativeDatabase { // NEW
        constructor(filename, options) { assert.equal(filename, live, 'Native SQLite must not open the virtual ASAR path'); assert.ok(fs.existsSync(filename)); assert.deepEqual(JSON.parse(JSON.stringify(options)), { readonly: true, fileMustExist: true }); } // NEW
        prepare() { return { all: () => [{ city_name: 'Test city' }] }; } close() {} // NEW
    } // NEW
    const context = vm.createContext({ fs: catalogFs, path, __dirname: directory, TRELLIS_BUILT_IN_DB_REL_PATH: '../../trellis_database/Trellis_database.sqlite', getLiveDbPath: () => live, Database: NativeDatabase }); // NEW
    vm.runInContext(seedFunction, context); // NEW
    return { live, copies: () => copies, readDefaults: vm.runInContext('(' + callbacks.readDefaults + ')', context), listCities: vm.runInContext('(' + callbacks.listCities + ')', context) }; // NEW
} // NEW
test('fresh packaged city lookup materializes the bundled database before native open', async t => { // NEW
    const input = await fixture(t); assert.equal(input.listCities()[0].city_name, 'Test city'); assert.equal(input.copies(), 1); // NEW
    assert.equal(fs.readFileSync(input.live, 'utf8'), 'bundled catalog'); // NEW
}); // NEW
test('reference defaults seed once and preserve an existing customized live catalog', async t => { // NEW
    const input = await fixture(t); input.readDefaults().close(); fs.writeFileSync(input.live, 'customized live catalog'); input.readDefaults().close(); input.listCities(); // NEW
    assert.equal(input.copies(), 1); assert.equal(fs.readFileSync(input.live, 'utf8'), 'customized live catalog'); // NEW
}); // NEW
