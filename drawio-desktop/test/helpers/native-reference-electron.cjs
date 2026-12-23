/** Real database scopes and Garden_References initialization for isolated Chromium graph fixtures. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // CHANGE
const referencePreload = path.join(__dirname, 'native-reference-preload.cjs'); // CHANGE

/** Register once per fixture process; production account and document IPC remain outside this host. */ // CHANGE
async function installNativeReferenceService() { // CHANGE
    const { ipcMain } = require('electron'), { createReferenceDatabaseService } = await import('../../src/main/trellis-reference-database.js'), Database = require('better-sqlite3'); // CHANGE
    const service = createReferenceDatabaseService({ Database, readDefaults: () => new Database(path.resolve(__dirname, '../../trellis_database/Trellis_database.sqlite'), { readonly: true }) }); // CHANGE
    ipcMain.handle('trellis-test-reference', (event, method, payload) => service.request(String(event.sender.id), method, payload)); // CHANGE: database handles cannot cross renderer owners.
} // CHANGE

/** Initialize through the same captured defaults, catalogs, validation and apply boundary as a new garden. */ // CHANGE
async function initializeNativeGarden(win, gardenExpression = 'garden') { // CHANGE
    const run = source => win.webContents.executeJavaScript(source + '\n;void 0;'); // CHANGE
    await run('window.trellisReferenceDatabase={request:window.trellisTestReferenceRequest}'); // CHANGE: expose the same reference-only bridge consumed by the shipped plugin.
    await run(require('./fixture-source.cjs').pluginRuntime());
    for (const file of ['js/trellis-reference-core.js', 'js/trellis-garden-picker.js', 'js/trellis-reference-drafts.js', 'plugins/garden_planner_plugins/Garden_References.js']) await run(fs.readFileSync(path.join(webapp, file), 'utf8')); // CHANGE
    await win.webContents.executeJavaScript(`(async()=>{const target=${gardenExpression};const prepared=await graph.__trellisReferences.initialize(target);const cities=TrellisReferenceCore.project(prepared.store).tables.Cities;const city=cities.find(row=>row.timezone)||cities[0];prepared.finalize(city.city_id);prepared.apply();return true;})()`); // CHANGE: await initialization before the fixture can query its catalogs.
} // CHANGE

module.exports = { referencePreload, installNativeReferenceService, initializeNativeGarden }; // CHANGE
