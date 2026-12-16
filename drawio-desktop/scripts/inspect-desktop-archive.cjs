/** Inspect the bytes shipped by an unpublished desktop build. Run from the project root. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');

const guides = [
    'docs/canvas-scheduling.md',
    'docs/garden-projects-library.md',
    'docs/garden-quickstart.md',
    'docs/task-recipes.md'
];

function inspectArchive(archive) {
    const entries = asar.listPackage(archive).map(name => name.split(path.sep).join('/').replace(/^\//, ''));
    assert.deepEqual(entries.filter(name => name.startsWith('docs/')).sort(), guides, 'Packaged guides changed');
    const files = [...guides, 'LICENSE', 'LICENSES.md', 'PERMISSIONS.md', 'SERVICES.md', 'drawio/LICENSE',
        'drawio/src/main/webapp/js/trellis-terms.js', 'drawio/src/main/webapp/js/trellis-sync-contract.js'];
    for (const file of files) {
        assert.deepEqual(asar.extractFile(archive, path.normalize(file)), fs.readFileSync(file), file);
    }
    const metadata = JSON.parse(fs.readFileSync('package.json'));
    for (const name of Object.keys(metadata.dependencies)) {
        assert.ok(entries.includes('node_modules/' + name + '/package.json'), 'Missing dependency ' + name);
    }
    for (const name of ['@xmldom/xmldom', 'better-sqlite3']) {
        const file = 'node_modules/' + name + '/package.json';
        const matches = entries.filter(entry => entry === file || entry.endsWith('/' + file));
        for (const entry of matches) {
            assert.equal(JSON.parse(asar.extractFile(archive, path.normalize(entry))).version, metadata.dependencies[name], entry);
        }
    }
    return { checkedFiles: files.length, dependencies: Object.keys(metadata.dependencies).length };
}

module.exports = { inspectArchive };
if (require.main === module) console.log(inspectArchive(path.resolve(process.argv[2])));
