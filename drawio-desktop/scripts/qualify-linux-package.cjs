/** Drive the actual installed executable through localhost CDP; never substitute a development Electron runtime. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'); // NEW
const { spawn, execFileSync } = require('node:child_process'); // NEW
const delay = ms => new Promise(resolve => setTimeout(resolve, ms)); // NEW
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW
/** Wait with a bounded deadline while retaining the last useful diagnosis. */ // NEW
async function until(check, label, timeout = 90000) { // NEW
    const end = Date.now() + timeout; let last; // NEW
    while (Date.now() < end) { try { const result = await check(); if (result) return result; } catch (error) { if (error.fatal) throw error; last = error; } await delay(300); } // CHANGE: an exited package is a launch failure, not a debugger timeout.
    throw new Error(label + ' timed out' + (last ? ': ' + last.message : '')); // NEW
} // NEW
/** A small protocol client with request deadlines and deterministic connection cleanup. */ // NEW
class DebugSession { // NEW
    constructor(socket) { // NEW
        this.socket = socket; this.sequence = 0; this.pending = new Map(); // NEW
        socket.addEventListener('message', event => { const message = JSON.parse(event.data), request = this.pending.get(message.id); if (!request) return; this.pending.delete(message.id); clearTimeout(request.timer); message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result); }); // NEW
        socket.addEventListener('close', () => { for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(new Error('Packaged debugger closed')); } this.pending.clear(); }); // NEW
    } // NEW
    static async connect(url) { // NEW
        const socket = new WebSocket(url); // NEW
        await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Debugger connection timeout')), 15000); socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true }); socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Debugger connection failed')); }, { once: true }); }); // NEW
        return new DebugSession(socket); // NEW
    } // NEW
    send(method, params = {}) { // NEW
        const id = ++this.sequence; // NEW
        return new Promise((resolve, reject) => { const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(method + ' timeout')); }, 45000); this.pending.set(id, { resolve, reject, timer }); this.socket.send(JSON.stringify({ id, method, params })); }); // NEW
    } // NEW
    async evaluate(expression) { // NEW
        const response = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); // NEW
        if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails)); return response.result.value; // NEW
    } // NEW
    close() { this.socket.close(); } // NEW
} // NEW
/** Electron writes its ephemeral debugger endpoint under the isolated XDG profile. */ // NEW
function findPort(directory, depth = 0) { // NEW
    if (depth > 3 || !fs.existsSync(directory)) return null; // NEW
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) { const filename = path.join(directory, entry.name); if (entry.name === 'DevToolsActivePort') return filename; if (entry.isDirectory()) { const found = findPort(filename, depth + 1); if (found) return found; } } // NEW
    return null; // NEW
} // NEW
/** Run installation commands without shell interpolation and retain their complete diagnostics. */ // NEW
function command(executable, args, output) { // NEW
    const log = fs.openSync(output, 'a'); // NEW
    try { return execFileSync(executable, args, { stdio: ['ignore', log, log], timeout: 180000 }); } finally { fs.closeSync(log); } // NEW
} // NEW
async function qualify(format, packagesDirectory, output) { // NEW
    assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64'); assert.ok(['AppImage', 'deb'].includes(format)); // NEW
    fs.mkdirSync(output, { recursive: true }); // NEW
    const manifest = JSON.parse(fs.readFileSync(path.join(packagesDirectory, 'manifest.json'))), item = manifest.packages.find(item => item.format === format); // NEW
    assert.equal(manifest.commit, process.env.GITHUB_SHA); assert.equal(manifest.published, false); assert.ok(item); // NEW
    const artifact = path.resolve(packagesDirectory, item.filename); assert.equal(hash(artifact), item.sha256); // NEW
    const report = { format, commit: manifest.commit, artifact: item, platform: process.platform, arch: process.arch, stages: [], accepted: false }; // NEW
    const record = (stage, details = {}) => { report.stages.push({ stage, ...details }); fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(report, null, 2) + '\n'); console.log(stage + ': ' + JSON.stringify(details)); }; // NEW
    const profile = path.join(process.env.RUNNER_TEMP, 'trellis-package-' + format), document = path.join(profile, 'Packaged garden.drawio'); fs.mkdirSync(profile, { recursive: true }); // NEW
    fs.writeFileSync(document, '<mxfile><diagram id="package"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // NEW
    let executable = artifact, installed = false, current; // NEW
    /** Start the original artifact as a normal user and connect only to its renderer debugger. */ // NEW
    async function launch() { // NEW
        const stale = findPort(process.env.XDG_CONFIG_HOME); if (stale) fs.rmSync(stale); // NEW
        const log = fs.openSync(path.join(output, 'application.log'), 'a'); // NEW
        const child = spawn(executable, ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--disable-update', '--disable-gpu', document], { env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, NODE_OPTIONS: undefined }, detached: true, stdio: ['ignore', log, log] }); fs.closeSync(log); // NEW
        const state = { child, exited: false, sessions: [], forced: false }; current = state; // NEW
        state.exit = new Promise(resolve => { child.once('exit', (code, signal) => { state.exited = true; resolve({ code, signal }); }); child.once('error', error => { state.exited = true; resolve({ error: error.message }); }); }); // NEW
        const portFile = await until(() => { if (state.exited) throw Object.assign(new Error('Packaged process exited before debugger startup; see application.log'), { fatal: true }); return findPort(process.env.XDG_CONFIG_HOME); }, 'Packaged debugger startup', 45000); // CHANGE
        const [port, browserPath] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/); // NEW
        state.browser = await DebugSession.connect('ws://127.0.0.1:' + port + browserPath); state.sessions.push(state.browser); // NEW
        const page = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(page => page.type === 'page' && page.url.includes('index.html')), 'Packaged editor target'); // NEW
        state.renderer = await DebugSession.connect(page.webSocketDebuggerUrl); state.sessions.push(state.renderer); const run = expression => state.renderer.evaluate(expression); // NEW
        await until(() => run('typeof Draw !== "undefined" && typeof trellisIdentity !== "undefined"'), 'Packaged preload and renderer readiness'); // NEW
        await run('new Promise(resolve => Draw.loadPlugin(ui => { window.packageUi = ui; resolve(true); }))'); // NEW
        const info = await run('trellisApp.getInfo()'); assert.equal(info.isPackaged, true); assert.equal(info.version, item.version); // NEW
        const processes = (await state.browser.send('SystemInfo.getProcessInfo')).processInfo.filter(process => process.type === 'renderer'); assert.ok(processes.length); // NEW
        const sandbox = processes.map(process => { const status = fs.readFileSync('/proc/' + process.id + '/status', 'utf8'), args = fs.readFileSync('/proc/' + process.id + '/cmdline', 'utf8'); assert.doesNotMatch(args, /--no-sandbox|--disable-setuid-sandbox/); const seccomp = Number(status.match(/^Seccomp:\s*(\d+)/m)?.[1]); assert.equal(seccomp, 2); return { pid: process.id, seccomp, noNewPrivileges: Number(status.match(/^NoNewPrivs:\s*(\d+)/m)?.[1]) }; }); // NEW
        assert.equal(await run('typeof require'), 'undefined'); record('packaged-startup', { info, url: page.url, sandbox }); // NEW
        await run('(async()=>{if(!await trellisIdentity.getSession()){const catalog=await trellisGardenLibrary.cities();const created=await trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:"Package Test",password:"isolated-package-test-password",keepLoggedIn:true,license:{version:"3",termsVersion:"2",oathCompletedAt:new Date().toISOString(),name:"Package Test",signature:"Package Test",email:"package@example.test"}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:"Package Test"}});}return true;})()'); // NEW
        await run('(()=>{const connect=[...document.querySelectorAll(".trellis-identity-gate button")].find(button=>button.textContent==="Connect existing identity");if(connect){connect.click();[...document.querySelectorAll(".trellis-identity-gate button")].find(button=>button.textContent==="Back to log in").click();}return true;})()'); // NEW: reuse the established lifecycle fixture navigation to refresh readiness after IPC-created test identities.
        record('identity-prepared'); // NEW
        await until(() => run('!!window.packageUi && TrellisIdentityGate.isReady(packageUi) && !packageUi.openingFile'), 'Packaged identity login'); // NEW
        const cities = await run('trellisGardenLibrary.cities().then(result=>result.cities.length)'); assert.ok(cities > 0); record('native-sqlite-and-identity', { cities }); // NEW
        await run('packageUi.hideDialog();TrellisGardenHome.openPath(packageUi,' + JSON.stringify(document) + ')'); // NEW
        await until(() => run('packageUi.getCurrentFile()?.fileObject?.path===' + JSON.stringify(document)), 'Native diagram opening'); // NEW
        return state; // NEW
    } // NEW
    /** Normal Quit must complete before success; forced cleanup remains a recorded failure. */ // NEW
    async function stop(state, required) { // NEW
        if (!state) return; // NEW
        try { if (!state.exited && state.renderer) await state.renderer.evaluate('packageUi.actions.get("exit").funct();true'); } catch (error) { if (!state.exited) console.log('Quit request: ' + error.message); } // NEW
        const exitWithin = async ms => { let timer; try { return await Promise.race([state.exit, new Promise(resolve => { timer = setTimeout(() => resolve(null), ms); })]); } finally { clearTimeout(timer); } }; // CHANGE: completed shutdown must not leave deadline timers behind in the driver.
        let exit = await exitWithin(30000); // CHANGE
        if (!exit) { state.forced = true; try { process.kill(-state.child.pid, 'SIGTERM'); } catch (_) {} exit = await exitWithin(5000); if (!exit) { try { process.kill(-state.child.pid, 'SIGKILL'); } catch (_) {} exit = await state.exit; } } // CHANGE
        for (const session of state.sessions) session.close(); record('shutdown', { ...exit, forced: state.forced }); // NEW
        const ownedProcesses = () => execFileSync('ps', ['-eo', 'pid=,pgid=,stat='], { encoding: 'utf8' }).trim().split('\n').map(line => line.trim().split(/\s+/)).filter(([, group, status]) => Number(group) === state.child.pid && !status.startsWith('Z')).map(([pid]) => Number(pid)); // NEW: check all still-live descendants in the recorded package process group.
        let remaining = ownedProcesses(); for (let attempt = 0; remaining.length && attempt < 10; attempt++) { await delay(300); remaining = ownedProcesses(); } // NEW
        if (remaining.length) { try { process.kill(-state.child.pid, 'SIGKILL'); } catch (_) {} state.forced = true; } // NEW: retain failed retirement as a failure while cleaning only the owned group.
        record('child-process-cleanup', { remaining, forced: state.forced }); // NEW
        if (required) { assert.equal(state.forced, false); assert.equal(exit.code, 0); assert.equal(exit.signal, null); } // NEW
        current = null; // NEW
    } // NEW
    try { // NEW
        record('artifact-verified', { sha256: item.sha256 }); // NEW
        const policies = {}; for (const name of ['apparmor_restrict_unprivileged_userns', 'unprivileged_userns_clone']) { const filename = '/proc/sys/kernel/' + name; if (fs.existsSync(filename)) policies[name] = fs.readFileSync(filename, 'utf8').trim(); } record('kernel-security-policy', policies); // NEW: inspect host policy without changing it.
        if (format === 'deb') { // NEW
            assert.equal(execFileSync('dpkg-deb', ['-f', artifact, 'Package'], { encoding: 'utf8' }).trim(), 'trellis-studio'); installed = true; // NEW
            command('sudo', ['apt-get', 'install', '-y', artifact], path.join(output, 'installation.log')); executable = '/opt/Trellis OS/trellis-studio'; // NEW
            const desktop = '/usr/share/applications/trellis-studio.desktop', entry = fs.readFileSync(desktop, 'utf8'); assert.match(entry, /application\/vnd\.trellis\.invitation/); assert.doesNotMatch(entry, /--no-sandbox/); // NEW
            record('installed', { executable, desktop, sandboxHelperMode: (fs.statSync('/opt/Trellis OS/chrome-sandbox').mode & 0o7777).toString(8) }); // NEW
        } else { fs.chmodSync(artifact, 0o755); record('portable-preconditions', { fuseDevice: fs.existsSync('/dev/fuse') }); } // NEW
        const first = await launch(), run = expression => first.renderer.evaluate(expression); // NEW
        await run('(()=>{packageUi.editor.setAutosave(false);const graph=packageUi.editor.graph;graph.insertVertex(graph.getDefaultParent(),"package-marker","Packaged persisted marker",20,20,180,40);return true;})()'); // NEW
        await run('new Promise((resolve,reject)=>packageUi.getCurrentFile().save(false,()=>resolve(true),error=>reject(new Error(String(error)))))'); // NEW
        await until(() => run('!packageUi.getCurrentFile().isModified() && !packageUi.getCurrentFile().savingFile'), 'Durable packaged save'); // NEW
        const savedHash = hash(document); record('save', { documentSha256: savedHash, bytes: fs.statSync(document).size }); // NEW
        const invite = path.join(profile, 'Package invitation.trellis-invite'), payload = { schema: 2, contractRevision: manifest.contract.contractRevision, protocolVersion: manifest.contract.garden, shareId: 'share', diagramId: 'diagram', deviceId: Array(8).fill('AAAAAAA').join('-'), coordinatorPublicKey: 'key', folderId: 'trellis-v' + manifest.contract.garden + '-share', filename: 'Garden.drawio', label: 'Packaged invitation', inviteId: 'package-invite', pendingUserId: 'member', email: 'member@example.org', expiresAt: Date.now() + 86400000, code: 'test-invite-code' }; // NEW
        fs.writeFileSync(invite, '-----BEGIN TRELLIS INVITE-----\n' + Buffer.from(JSON.stringify(payload)).toString('base64') + '\n-----END TRELLIS INVITE-----'); // NEW
        if (format === 'deb') { assert.equal(execFileSync('xdg-mime', ['query', 'filetype', invite], { encoding: 'utf8' }).trim(), 'application/vnd.trellis.invitation'); command('gio', ['launch', '/usr/share/applications/trellis-studio.desktop', invite], path.join(output, 'desktop-launch.log')); } // NEW
        else command(artifact, [invite, '--disable-update'], path.join(output, 'invitation-launch.log')); // NEW
        await until(() => run('!!document.querySelector(".trellis-join-guide")?.textContent.includes("Packaged invitation")'), 'Packaged invitation handoff'); // NEW
        assert.equal(await run('packageUi.getCurrentFile().fileObject.path'), document); record('invitation-handoff', { existingDocumentPreserved: true, desktopAssociation: format === 'deb' }); // NEW
        await run('packageUi.hideDialog();true'); const shot = await first.renderer.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(output, 'packaged-editor.png'), Buffer.from(shot.data, 'base64')); // NEW
        await stop(first, true); assert.equal(hash(document), savedHash); // NEW
        if (format === 'deb') { command('sudo', ['apt-get', 'install', '--reinstall', '-y', artifact], path.join(output, 'reinstall.log')); record('same-version-reinstall', { documentPreserved: hash(document) === savedHash }); } // NEW
        else { executable = path.join(profile, 'Trellis OS relocated.AppImage'); fs.copyFileSync(artifact, executable); fs.chmodSync(executable, 0o755); assert.equal(hash(executable), item.sha256); record('relocated', { sha256: hash(executable) }); } // NEW
        const second = await launch(); // NEW
        await until(() => second.renderer.evaluate('!!packageUi.editor.graph.model.getCell("package-marker")'), 'Saved graph after package restart'); // NEW
        await stop(second, true); assert.equal(hash(document), savedHash); record('reopen', { savedCellRecovered: true, documentPreserved: true }); // NEW
        report.accepted = true; // NEW
    } catch (error) { report.error = error.stack; record('failure', { message: error.message }); } // NEW
    finally { // NEW
        if (current) { try { await stop(current, false); } catch (error) { report.accepted = false; record('cleanup-failure', { message: error.message }); } } // NEW
        if (installed) { try { const savedHash = hash(document); command('sudo', ['apt-get', 'remove', '-y', 'trellis-studio'], path.join(output, 'uninstall.log')); assert.equal(hash(document), savedHash); assert.equal(fs.existsSync('/opt/Trellis OS/trellis-studio'), false); record('uninstalled', { documentPreserved: true }); } catch (error) { report.accepted = false; record('uninstall-failure', { message: error.message }); } } // NEW
        record('complete', { accepted: report.accepted }); // NEW
    } // NEW
    return report; // NEW
} // NEW
if (require.main === module) qualify(process.argv[2], path.resolve(process.argv[3]), path.resolve(process.argv[4])).then(report => { process.exitCode = report.accepted ? 0 : 1; setTimeout(() => process.exit(process.exitCode), 1000).unref(); }).catch(error => { console.error(error); process.exitCode = 1; }); // CHANGE: the diagnostic CDP client cannot keep the job alive after application retirement and synchronous evidence writes.
module.exports = { DebugSession, until }; // NEW
