/** Exercise actual Windows tray icons and production shutdown functions without loading a user's profile. */ // NEW
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), vm = require('node:vm'), assert = require('node:assert/strict'); // NEW
const { app, Tray, Menu, nativeImage } = require('electron'); // NEW
const { parse } = require('@babel/parser'); // NEW
const { createFixtureQuit } = require('./electron-shutdown.cjs'); // NEW
const profile = path.resolve(process.env.TRELLIS_TRAY_PROFILE || ''); // NEW
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('trellis-tray-')) throw Error('A disposable tray profile is required.'); // NEW
app.setPath('userData', profile); app.disableHardwareAcceleration(); // NEW
const mode = process.env.TRELLIS_TRAY_MODE, quitFixture = createFixtureQuit(app, require('electron').dialog); // NEW
const control = setInterval(() => { if (fs.existsSync(path.join(profile, 'quit'))) quitFixture(1); }, 100); // NEW
app.once('quit', () => clearInterval(control)); // NEW
app.whenReady().then(async () => { // NEW
    const { createSharingTray } = await import('../../src/main/trellis-sharing-tray.js'); // NEW
    const { createLifecycleCoordinator } = await import('../../src/main/trellis-lifecycle.js'); // NEW
    const root = path.resolve(__dirname, '../..'), source = fs.readFileSync(path.join(root, 'src/main/electron.js'), 'utf8'), ast = parse(source, { sourceType: 'module' }); // NEW
    const controller = await createSharingTray({ app, Tray, Menu, nativeImage, iconPath: path.join(root, 'drawio/src/main/webapp/images/window-icon.png'), service: { listStatus: () => [], onStatus: () => () => { if (mode === 'unsubscribe') throw Error('Expected unsubscribe failure'); } }, openWindow() {} }); // NEW
    const native = controller.tray; let canceled = false, approved = false, destructionAttempts = 0; // NEW
    if (mode === 'retry') { const destroy = native.destroy.bind(native); native.destroy = () => { if (++destructionAttempts === 1) throw Error('Expected native destruction failure'); destroy(); }; } // NEW
    const {waitUntil,createServiceWork}=await import('../../src/main/trellis-service-work.js');
    let mapResets = 0;
    const context = vm.createContext({ process, waitUntil,
        syncNotice: null,
        libraryMaps: { reset() { mapResets++; } },
        mapAuthorization:createServiceWork('Map authorization'), regionalMaps:{cancelExpired(){}},
        mapCostChecks: createServiceWork('Map network checks'),
        mobileGatewayService:null, deviceConnectionsService:null, invitationExchangesService:null,
        fieldWorker:null, journalService:null, eventsService:null, gardenCommunityService:null,
        log: { info() {}, warn() {}, error() {} }, sharingTray: controller, inviteMailService: null, clearInterval, identityRefreshTimer: null, memberHubService: null, sharingService: { stop: async () => { assert.equal(native.isDestroyed(), mode !== 'retry'); if (mode === 'service-error') throw Error('Expected service failure'); } }, identityTransports: new Map(), windowsRegistry: [], historyService: null, dbRegistry: new Map(), dbRegistryPaths: new Map() }); // NEW
    for (const name of ['disposeSharingTray', 'stopTrellisResources']) { const entry = ast.program.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === name); vm.runInContext(source.slice(entry.start, entry.end), context); } // NEW
    for (const entry of ast.program.body) { const call = entry.expression; if (call?.callee?.object?.name === 'app' && call.callee.property?.name === 'on' && ['will-quit', 'quit'].includes(call.arguments[0]?.value)) vm.runInNewContext(source.slice(entry.start, entry.end), { app, loadingWindows: new Map(), disposeSharingTray: context.disposeSharingTray }); } // NEW
    const window = { isDestroyed: () => false }; // NEW
    const lifecycle = createLifecycleCoordinator({ getWindows: () => [window], prepare: async () => approved ? {} : null, validate: async () => true, release: async () => {}, discard: async () => {}, destroy: async () => {}, stop: context.stopTrellisResources, exit: () => app.quit(), onError: error => { if (mode !== 'service-error') throw error; } }); // NEW
    assert.equal(await lifecycle.requestQuit(), false); canceled = !native.isDestroyed(); assert.equal(canceled, true); // NEW
    assert.equal(mapResets, 0, 'a cancelled quit keeps maps active');
    app.on('before-quit', event => { if (lifecycle.state !== 'ready to exit') { event.preventDefault(); void lifecycle.requestQuit(); } }); // NEW
    app.once('will-quit', () => { assert.equal(mapResets, 1); assert.equal(native.isDestroyed(), true); console.log('TRELLIS_TRAY_EXIT:' + JSON.stringify({ canceled, destroyed: native.isDestroyed(), mode })); }); // NEW
    approved = true; await lifecycle.requestQuit(); // NEW
}).catch(error => { console.error(error); quitFixture(1); }); // NEW
