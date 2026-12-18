if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
require('../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Production app driver, restricted to a test-owned temporary profile and local commands. */ // CHANGE
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const os = require('node:os'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, dialog, session, ipcMain } = require('electron');
const { createFixtureQuit } = require('./electron-shutdown.cjs'); // NEW
const { captureHiddenFrame } = require('./renderer-observation.cjs');
const quitFixture = createFixtureQuit(app, dialog); // NEW // CHANGE
const project = path.resolve(__dirname, '../..'), profile = path.resolve(process.env.TRELLIS_JOIN_TEST_PROFILE || ''); // NEW
if (path.dirname(profile) !== os.tmpdir() || !path.basename(profile).startsWith('trellis-garden-join-electron-')) throw new Error('Use an isolated garden join test profile.'); // NEW
for (const name of ['app-data', 'documents', 'session']) fs.mkdirSync(path.join(profile, name), { recursive: true }); // NEW
try { fs.unlinkSync(path.join(profile, 'driver-command.json')); } catch (error) { if (error.code !== 'ENOENT') throw error; } // NEW: restarting must not replay the previous process's quit command.
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('documents', path.join(profile, 'documents')); app.setPath('sessionData', path.join(profile, 'session')); // NEW
app.disableHardwareAcceleration(); // CHANGE: use Chromium's normal isolated GPU process, matching the other production native fixtures.
let window, lastCommand = 0, queue = Promise.resolve(), nativePort; // CHANGE
const stage = text => fs.appendFileSync(path.join(profile, 'driver-stage.log'), new Date().toISOString() + ' ' + text + '\n'); // CHANGE
const nativeFetch = globalThis.fetch; let failedRequests = 0; // CHANGE
// Preserve native failure context without recording REST credentials, queries, or payloads. // CHANGE
globalThis.fetch = async function(url, options) { const started = Date.now(); try { return await nativeFetch.apply(this, arguments); } catch(error) { if (++failedRequests <= 32) stage('Native request failed: ' + JSON.stringify({method:options?.method || 'GET',endpoint:new URL(url).pathname,elapsedMs:Date.now()-started,error:error.name})); throw error; } }; // CHANGE
function logRegistrations() { const root = path.join(app.getPath('userData'), 'trellis-identities'); for (const id of fs.existsSync(root) ? fs.readdirSync(root) : []) { const file = path.join(root, id, 'transport/canvases.json'); if (fs.existsSync(file)) { const saved = JSON.parse(fs.readFileSync(file, 'utf8')), records = Array.isArray(saved) ? saved : saved.entries; stage('Registrations: ' + JSON.stringify(records.map(({ shareId, diagramId, folderId, folderPath, diagramPath, filename, protocolVersion, pending, members }) => ({ shareId, diagramId, folderId, folderPath, diagramPath, filename, protocolVersion, pending, memberCount: members?.length })))); } } } // NEW: diagnostics omit invitations, credentials, and signing keys.
const nativeLog = require('electron-log'); nativeLog.hooks.push(message => { if (message.data?.[0] === 'Trellis peer:') stage('Peer timing: ' + JSON.stringify(message.data[1])); return message; }); // CHANGE: retain bounded production timing diagnostics with this fixture.
const quit = app.quit.bind(app); app.quit = () => { stage('Quit requested: ' + new Error().stack); return quit(); }; // NEW
ipcMain.on('rendererReq', (_event, args) => { if (['exit', 'trellisIdentity', 'trellisGardenLibrary', 'trellisGardenJoin', 'trellisShare', 'windowAction'].includes(args.action)) stage('IPC: ' + args.action + ' / ' + args.method); }); // CHANGE: retain operation names without invitation payloads or credentials.
// Bounded diagnostics for invitation claims. Never persist proposal XML, credentials or profile values.
const joinTransitions = [];
let joinPolicy;
ipcMain.on('rendererReq', (event, args) => { // CHANGE
    if (process.env.TRELLIS_JOIN_DIAGNOSTICS !== '1' || args.action !== 'trellisShare' || args.method !== 'collaborationAction' || !['claim', 'save'].includes(args.payload?.kind)) return; // CHANGE
    const reply = event.reply.bind(event), { kind, baseXml, xml, usersPolicyAction } = args.payload;
    const transition = { kind, usersPolicyAction: !!usersPolicyAction };
    if (joinTransitions.length >= 12) joinTransitions.shift();
    joinTransitions.push(transition);
    if (baseXml && xml && joinPolicy) {
        try { Object.assign(transition, joinPolicy(baseXml, xml)); } catch (error) { transition.error = error.name; }
    }
    event.reply = (channel, response) => { // CHANGE
        if (channel === 'mainResp' && response.reqId === args.reqId) { // CHANGE
            transition.ok = response.data?.ok;
            transition.code = response.data?.code;
            stage('Join transition: ' + JSON.stringify(transition));
        } // CHANGE
        return reply(channel, response); // CHANGE: diagnostics preserve the production reply unchanged.
    }; // CHANGE
}); // CHANGE
const childProcesses = require('node:child_process'), spawnProcess = childProcesses.spawn; childProcesses.spawn = (executable, args, options) => { const child = spawnProcess(executable, args, options); if (String(executable).includes('syncthing')) { nativePort = args.find(arg => arg.startsWith('--gui-address='))?.split(':').pop() || nativePort; stage('Spawn: ' + JSON.stringify(args) + ' / ' + child.pid); child.once('exit', code => stage('Child exit: ' + child.pid + ' / ' + code)); child.once('error', error => stage('Child error: ' + error.message)); } return child; }; require('node:module').syncBuiltinESMExports(); // CHANGE: observe the actual command-line GUI port; Syncthing does not save this override in config.xml.
app.on('browser-window-created', (_event, created) => { window = created; stage('Window created'); created.hide(); created.webContents.setBackgroundThrottling(false); created.webContents.on('console-message', event => { if (event.level === 'error') stage('Renderer: ' + event.message); }); created.webContents.on('did-finish-load', () => stage('Loaded ' + created.webContents.getURL())); created.webContents.on('did-fail-load', (_event, code, description) => stage('Load failed: ' + code + ' / ' + description)); created.webContents.on('render-process-gone', (_event, details) => stage('Renderer stopped: ' + JSON.stringify(details))); }); // CHANGE
const reply = (id, result, error) => process.stdout.write('JOIN_RPC:' + JSON.stringify({ id, result, error }) + '\n'); // NEW
process.on('unhandledRejection', error => { stage('Unhandled: ' + error.stack); reply('ready', null, error.stack); quitFixture(1); }); // NEW
async function evaluate(code) { return window.webContents.executeJavaScript(code, true); } // NEW
async function until(code) { // NEW
    const deadline = Date.now() + 90000; // NEW
    while (Date.now() < deadline) { if (window && await Promise.race([evaluate(code).catch(() => false), new Promise(resolve => setTimeout(() => resolve(false), 2000))])) return; await new Promise(resolve => setTimeout(resolve, 100)); } // CHANGE
    throw new Error('Production app readiness timed out: ' + code + ' / ' + window?.webContents.getURL()); // CHANGE
} // NEW
/** Only fixture-native REST credentials are read, and never returned to the parent or renderer. */ // NEW
async function nativeTransport(peer) { // NEW
    const identity = await evaluate('trellisIdentity.getSession()'); // NEW
    const folder = path.join(app.getPath('userData'), 'trellis-identities', identity.identityId, 'transport'); // NEW
    const configXml = fs.readFileSync(path.join(folder, 'syncthing/config.xml'), 'utf8'), logPath = path.join(folder, 'syncthing.log'), log = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : ''; // CHANGE: GUI address persists in config even when this binary does not create its requested log file.
    const candidates = [nativePort, ...[...log.matchAll(/(?:http:\/\/127\.0\.0\.1:|GUI and API listening on 127\.0\.0\.1:)(\d+)/g)].map(match => match[1]).reverse()].filter(Boolean); // CHANGE
    const gui = configXml.match(/<gui[\s\S]*?<address>127\.0\.0\.1:(\d+)<\/address>/); if (gui) candidates.push(gui[1]); // NEW
    const headers = { 'X-API-Key': fs.readFileSync(path.join(folder, 'api-key'), 'utf8') }; // NEW
    for (const port of [...new Set(candidates)]) { // NEW
        try { // NEW
            const base = 'http://127.0.0.1:' + port + '/rest/', response = await fetch(base + 'config', { headers, signal: AbortSignal.timeout(1000) }); if (!response.ok) continue; const config = await response.json(); // NEW
            if (peer) { // CHANGE: fixture discovery cannot replace a concurrent production folder configuration.
                const device = config.devices.find(device => device.deviceID === peer.deviceId); // CHANGE
                // Match the shared loopback fixture. A desktop restart changes the
                // listener port, so the normal WAN backoff can miss the entire join.
                if (device && config.options.reconnectionIntervalS > 5) {
                    const timing = await fetch(base + 'config/options', { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ reconnectionIntervalS: 5 }), signal: AbortSignal.timeout(3000) });
                    if (!timing.ok) throw Error('Could not configure fixture peer discovery.');
                }
                if (device && (device.numConnections !== 1 || device.addresses?.length !== 1 || device.addresses[0] !== peer.address)) { // CHANGE: avoid reapplying an unchanged loopback address on every readiness observation.
                    const updated = await fetch(base + 'config/devices/' + encodeURIComponent(peer.deviceId), { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ addresses: [peer.address], numConnections: 1 }), signal: AbortSignal.timeout(3000) }); // CHANGE: the documented scoped endpoint merges only the supplied device fields.
                    if (!updated.ok) throw new Error('Fixture peer-address update failed (' + updated.status + ').'); // CHANGE
                } // CHANGE
            } // CHANGE
            const status = await (await fetch(base + 'system/status', { headers, signal: AbortSignal.timeout(1000) })).json(), address = config.options.listenAddresses.find(address => address.startsWith('quic://')); // CHANGE: every fixture REST observation has a bound.
            return { deviceId: status.myID, address: address.replace('0.0.0.0', '127.0.0.1') }; // NEW
        } catch (_) {} // NEW
    } // NEW
    throw new Error('The isolated fixture transport API is not ready.'); // NEW
} // NEW
async function run() { // NEW
    stage('Electron ready'); await app.whenReady(); session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // CHANGE
    const acquireLock = app.requestSingleInstanceLock.bind(app); app.requestSingleInstanceLock = (...args) => { const locked = acquireLock(...args); stage('Instance lock: ' + locked + ' / ' + app.getPath('userData')); return locked; }; // NEW
    stage('Main import'); await import(pathToFileURL(path.join(project, 'src/main/electron.js'))); stage('Renderer bootstrap'); // CHANGE
    await until('!!window.Draw?.loadPlugin && !!window.TrellisGardenHome && !!window.trellisGardenJoin'); // NEW
    if (process.env.TRELLIS_JOIN_DIAGNOSTICS === '1') {
        const { inspectDiagram } = await import('../../src/main/trellis-share-protocol.js');
        const { permissions, permissionSnapshot } = await import('../../src/main/trellis-permission-policy.js');
        joinPolicy = (base, proposed) => {
            const before = permissionSnapshot(inspectDiagram(base)), after = permissionSnapshot(inspectDiagram(proposed));
            const actor = after.store.users.find(user => !before.store.users.some(old => old.id === user.id))?.id;
            if (!actor) return { newUser: false };
            const now = Date.now(), membership = permissions.analyzeMembershipTransition(before, after, actor, now);
            const validation = permissions.validateTransition(before, after, actor, now);
            return {
                rejectedProperties: validation.properties?.slice(0, 12),
                newUser: true, setup: permissions.invitationAcceptance(before, after, actor, now),
                membership: membership.allowed, automatic: membership.automatic,
                allowed: validation.allowed, changes: permissions.changes(before, after).length
            };
        };
    }
    stage('Plugin callback'); await evaluate('new Promise(resolve => Draw.loadPlugin(ui => { window.joinTestUi = ui; resolve(); }))'); stage('License launcher'); // CHANGE
    await evaluate("(()=>{const loaded=joinTestUi.fileLoaded;joinTestUi.fileLoaded=function(){const result=loaded.apply(this,arguments);Promise.resolve(result).then(()=>{window.joinInitialFileLoaded=true});return result}})()"); // CHANGE: plugin availability precedes the host's asynchronous startup file load.
    await until('!!document.querySelector(".trellis-identity-gate") || !!window.joinInitialFileLoaded && !joinTestUi.openingFile'); // CHANGE: first-run startup waits at the mandatory identity gate.
    // A remembered identity briefly paints the same gate as a fresh profile.
    // The splash captures all clicks until it removes inert from the Home dialog.
    if (process.env.TRELLIS_JOIN_REOPEN === '1') {
        await until('TrellisIdentityGate.isReady(joinTestUi) && !!window.joinInitialFileLoaded && !joinTestUi.openingFile && !joinTestUi.__trellisGardenOpening && !!joinTestUi.dialog?.container.querySelector("[data-join-project]:enabled:not([inert] *)")');
    } else await until("!!document.querySelector('.trellis-identity-gate:not([inert]) [data-onboarding-screen=login]')"); stage('Ready'); reply('ready', true); // CHANGE
} // NEW
const ready = run(); ready.catch(error => { stage('Startup failed: ' + error.stack); reply('ready', null, error.stack); quitFixture(1); }); // CHANGE
const commands = setInterval(() => { // CHANGE: Electron's Windows GUI entry does not reliably deliver piped stdin.
        let command; try { command = JSON.parse(fs.readFileSync(path.join(profile, 'driver-command.json'), 'utf8')); } catch (_) { return; } // NEW
        if (command.id === lastCommand) return; lastCommand = command.id; stage('Command ' + command.id + ': ' + (command.kind || 'evaluate')); // NEW
        if (command.kind === 'quit') { logRegistrations(); reply(command.id, true); quitFixture(0); return; } // CHANGE: shutdown must not wait behind a stalled renderer command.
        queue = queue.then(async () => { // NEW
            try { // NEW
                await ready; let result; // CHANGE
                if (command.kind === 'native') result = await nativeTransport(command.peer); // NEW
                else if (command.kind === 'join-policy' && joinPolicy) {
                    const [before, after] = await evaluate('[joinTestUi.getCurrentFile().data,joinTestUi.getFileData()]');
                    result = { transitions: joinTransitions, draft: joinPolicy(before, after) };
                }
                else if (command.kind === 'capture') { const filename = path.join(profile, 'join-guide.png'); fs.writeFileSync(filename, (await captureHiddenFrame(window.webContents)).toPNG()); result = filename; }
                else result = await evaluate(command.code); // NEW
                reply(command.id, result); stage('Completed ' + command.id); // CHANGE
            } catch (error) { logRegistrations(); reply(command.id, null, error.stack); } // NEW
        }); // NEW
}, 50); // CHANGE
app.once('will-quit', () => clearInterval(commands)); // NEW
