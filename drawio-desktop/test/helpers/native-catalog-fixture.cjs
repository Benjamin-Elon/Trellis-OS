/** Explicit catalog projection for plugin unit tests; native revision and rollback tests use Garden_References. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE

function installNativeCatalogFixture(context, graph, garden) { // CHANGE
    context.crypto = require('node:crypto').webcrypto; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../drawio/src/main/webapp/js/trellis-reference-core.js'), 'utf8'), context); // CHANGE
    const core = context.window.TrellisReferenceCore = context.TrellisReferenceCore; // CHANGE
    garden.value.setAttribute(core.ATTR, JSON.stringify(core.newStore({}))); // CHANGE
    const references = { // CHANGE
        isDraftReady: () => true, read: cell => JSON.parse(cell.getAttribute(core.ATTR)), // CHANGE
        scopeForConsumer: cell => cell, // CHANGE
        catalog(cell, kind) { return JSON.parse(cell.getAttribute(kind) || '{"version":1,"items":[]}'); }, // CHANGE
        saveCatalog(cell, kind, payload) { // CHANGE
            const node = cell.value.cloneNode(true); node.setAttribute(kind, JSON.stringify(payload)); graph.getModel().setValue(cell, node); // CHANGE
        }, // CHANGE
        saveCatalogBatch(cell, catalogs) { // CHANGE
            const node = cell.value.cloneNode(true); for (const [kind, payload] of Object.entries(catalogs)) node.setAttribute(kind, JSON.stringify(payload)); graph.getModel().setValue(cell, node); return true; // CHANGE
        } // CHANGE
    }; // CHANGE
    graph.__trellisReferences = references; return references; // CHANGE
} // CHANGE

module.exports = { installNativeCatalogFixture }; // CHANGE
