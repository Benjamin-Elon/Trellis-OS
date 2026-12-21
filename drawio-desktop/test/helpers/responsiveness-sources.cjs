/** Freeze benchmark inputs and verify runtime resources without touching application data. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'); // CHANGE
const { fileURLToPath } = require('node:url'); // CHANGE
const hashFile = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // CHANGE
/** Enumerate the runtime and the policy which decides whether its evidence qualifies. */ // NEW
function sourceInventory(project) { // NEW
    const inventory = new Map(); // NEW
    function visit(directory, prefix) { // NEW
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) { // NEW
            if (entry.isDirectory() && entry.name === '__pycache__' && (prefix === 'qualification-scripts' || prefix.startsWith('qualification-scripts/'))) continue; // CHANGE: Python source remains frozen; interpreter bytecode is a generated cache.
            const filename = path.join(directory, entry.name), relative = prefix + '/' + entry.name; // NEW
            if (entry.isDirectory()) visit(filename, relative); else if (entry.isFile()) inventory.set(relative, filename); else throw Error('Unsupported qualification source: ' + relative); // NEW
        } // NEW
    } // NEW
    for (const [prefix, directory] of Object.entries({ main: 'src/main', 'browser-js': 'drawio/src/main/webapp/js', plugins: 'drawio/src/main/webapp/plugins/garden_planner_plugins', helpers: 'test/helpers', 'qualification-scripts': 'scripts' })) visit(path.join(project, directory), prefix); // NEW
    for (const entry of fs.readdirSync(path.join(project, 'test'), { withFileTypes: true })) if (entry.isFile() && /\.test\.(?:cjs|mjs)$/.test(entry.name)) inventory.set('qualification-tests/' + entry.name, path.join(project, 'test', entry.name)); // CHANGE: bind every executable root test, including canvas, naming and native regressions.
    for (const [relative, filename] of Object.entries({ 'package.json': 'package.json', 'mxClient.js': 'drawio/src/main/webapp/mxgraph/mxClient.js', 'index.html': 'drawio/src/main/webapp/index.html' })) inventory.set(relative, path.join(project, filename)); // CHANGE
    const locks = ['yarn.lock', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml'].filter(name => fs.existsSync(path.join(project, name))); // NEW
    if (!locks.length) throw new Error('Qualification requires the checkout dependency lockfile.'); // NEW
    if (fs.existsSync(path.join(project, '.npmrc'))) inventory.set('.npmrc', path.join(project, '.npmrc'));
    for (const name of locks) inventory.set(name, path.join(project, name)); // NEW: freeze every actual dependency lock; additions, removals and changed bytes invalidate the candidate.
    /** Preserve existing frozen aliases while covering every other editor resource and plugin. */ // CHANGE
    function resources(directory, prefix = '') { // CHANGE
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) { // CHANGE
            const relative = prefix + entry.name, filename = path.join(directory, entry.name); // CHANGE
            if (relative === 'js' || relative === 'plugins/garden_planner_plugins' || ['index.html', 'mxgraph/mxClient.js'].includes(relative)) continue; // CHANGE
            if (entry.isDirectory()) resources(filename, relative + '/'); else if (entry.isFile()) inventory.set('webapp-resources/' + relative, filename); else throw Error('Unsupported packaged resource: ' + relative); // CHANGE
        } // CHANGE
    } // CHANGE
    resources(path.join(project, 'drawio/src/main/webapp')); // CHANGE
    if (fs.existsSync(path.join(project, 'build'))) visit(path.join(project, 'build'), 'packaging-build'); // CHANGE
    for (const entry of fs.readdirSync(project, { withFileTypes: true })) if (entry.isFile() && (/^electron-builder.*\.json$/.test(entry.name) || /\.(?:cjs|mjs|js|html|css)$/.test(entry.name))) inventory.set('packaging-root/' + entry.name, path.join(project, entry.name)); // CHANGE
    const workflow = path.resolve(project, '../.github/workflows/release.yml'); // CHANGE
    if (fs.existsSync(workflow)) inventory.set('packaging-release-workflow.yml', workflow); // CHANGE
    const vendor = path.join(project, 'vendor/syncthing'); // CHANGE
    if (fs.existsSync(vendor)) for (const entry of fs.readdirSync(vendor, { withFileTypes: true })) if (entry.isDirectory()) { // CHANGE
        const manifest = path.join(vendor, entry.name, 'manifest.json'); if (fs.existsSync(manifest)) inventory.set('packaging-vendor/' + entry.name + '/manifest.json', manifest); // CHANGE
    } // CHANGE
    return inventory; // NEW
} // NEW
/** Manifest creation is also used once for the manually retained pre-edit checkpoint. */ // CHANGE
function manifestSources(destination) { // CHANGE
    const files = {}; // CHANGE
    function visit(directory) { for (const entry of fs.readdirSync(directory, { withFileTypes: true })) { const filename = path.join(directory, entry.name); if (entry.isDirectory()) visit(filename); else if (filename !== path.join(destination, 'manifest.json')) files[path.relative(destination, filename)] = hashFile(filename); } } // CHANGE
    visit(destination); fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(files, null, 2)); // CHANGE
} // CHANGE
/** Snapshots are write-once and include preload, native XML support, and test fixtures. */ // CHANGE
function captureSources(project, destination) { // CHANGE
    fs.mkdirSync(destination, { recursive: false }); // CHANGE
    for (const [relative, filename] of sourceInventory(project)) { const target = path.join(destination, relative); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(filename, target); } // CHANGE: capture policy and tests with the production sources.
    manifestSources(destination); return destination; // CHANGE
} // CHANGE
function verifySources(destination) { // CHANGE
    const manifest = JSON.parse(fs.readFileSync(path.join(destination, 'manifest.json'), 'utf8')), actual = new Set(); // CHANGE
    for (const entry of fs.readdirSync(destination, { recursive: true, withFileTypes: true })) { // NEW
        if (entry.isDirectory()) continue; if (!entry.isFile()) throw Error('Unsupported frozen benchmark source: ' + entry.name); // NEW
        const relative = path.relative(destination, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'); if (relative !== 'manifest.json') actual.add(relative); // CHANGE
    } // NEW
    if (actual.size !== Object.keys(manifest).length || Object.keys(manifest).some(relative => !actual.has(relative.replaceAll('\\', '/')))) throw Error('Frozen benchmark source inventory changed.'); // CHANGE
    for (const [relative, expected] of Object.entries(manifest)) if (hashFile(path.join(destination, relative)) !== expected) throw Error('Frozen benchmark input changed: ' + relative); // CHANGE
} // CHANGE
/** Record resources on first load and verify them before accepting a production result. */ // CHANGE
function resourceTracker() { // CHANGE
    const files = new Map(); // CHANGE
    return { files, observe(url) { if (!url.startsWith('file:')) return; const filename = fileURLToPath(url.split('?')[0]); if (!files.has(filename) && fs.existsSync(filename) && fs.statSync(filename).isFile()) files.set(filename, hashFile(filename)); }, verify() { for (const [filename, expected] of files) if (!fs.existsSync(filename) || hashFile(filename) !== expected) throw Error('Runtime benchmark resource changed: ' + filename); } }; // CHANGE
} // CHANGE
module.exports = { captureSources, manifestSources, verifySources, resourceTracker, sourceInventory }; // CHANGE
