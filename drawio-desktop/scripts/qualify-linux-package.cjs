/** Drive the actual installed executable through localhost CDP; never substitute a development Electron runtime. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'); // NEW
const { launchElectronFixture } = require('../test/helpers/electron-shutdown.cjs');
const { execFileSync } = require('node:child_process'); // NEW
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
/** The identity gate may be ready before startup finishes restoring the previous file. */
async function openDocument(run, document) {
    const filename = JSON.stringify(document);
    const settled = '!packageUi.spinner?.active && !packageUi.__trellisCheckingDrafts && !window.__trellisClosing && !packageUi.__trellisGardenOpening && !packageUi.__trellisOpenOperation && !packageUi.openingFile';
    await until(() => run(settled), 'Startup file discovery');
    await run('packageUi.hideDialog();true');
    const opened = await run('TrellisGardenHome.openRequested(packageUi, {path:' + filename + '})');
    assert.equal(opened, true, 'The editor declined the native file request');
    await until(() => run(settled + ' && packageUi.getCurrentFile()?.fileObject?.path===' + filename), 'Native diagram opening');
    await run('(' + require('../test/helpers/diagram-view.cjs') + ')(packageUi.editor.graph)');
}

async function qualify(format, packagesDirectory, output) { // NEW
    assert.equal(process.platform, 'linux'); assert.ok(['x64', 'arm64'].includes(process.arch)); assert.ok(['AppImage', 'deb', 'rpm'].includes(format)); // NEW
    assert.notEqual(process.getuid(), 0, 'The packaged application must run as an ordinary user'); // NEW
    fs.mkdirSync(output, { recursive: true }); // NEW
    const manifest = JSON.parse(fs.readFileSync(path.join(packagesDirectory, 'manifest.json'))), item = manifest.packages.find(item => item.format === format); // NEW
    assert.ok(process.env.GITHUB_SHA); assert.equal(manifest.commit, process.env.GITHUB_SHA); assert.equal(manifest.arch, process.arch); assert.equal(manifest.platform, process.platform); assert.equal(manifest.published, false); assert.ok(item); // NEW
    const artifact = path.resolve(packagesDirectory, item.filename); assert.equal(hash(artifact), item.sha256); // NEW
    const report = { format, commit: manifest.commit, artifact: item, platform: process.platform, arch: process.arch, stages: [], accepted: false }; // NEW
    const record = (stage, details = {}) => { report.stages.push({ stage, ...details }); fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(report, null, 2) + '\n'); console.log(stage + ': ' + JSON.stringify(details)); }; // NEW
    const profile = path.join(process.env.RUNNER_TEMP, 'trellis-package-' + format), document = path.join(profile, 'Packaged garden.drawio'); fs.mkdirSync(profile, { recursive: true }); // NEW
    fs.writeFileSync(document, '<mxfile><diagram id="package"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // NEW
    const rpm = format === 'rpm';
    const packageAction = (action, outputFile) => {
        const args = rpm ? ['dnf', '-y', action, action === 'remove' ? 'trellis-studio' : artifact]
            : ['apt-get', '-y', action === 'remove' ? 'remove' : 'install', ...(action === 'reinstall' ? ['--reinstall'] : []), action === 'remove' ? 'trellis-studio' : artifact];
        command('sudo', args, path.join(output, outputFile));
    };
    let executable = artifact, installed = false, current, integrationDirectory, appImageInstalled = false; // CHANGE
    const policyValues = () => Object.fromEntries(['apparmor_restrict_unprivileged_userns', 'unprivileged_userns_clone'].filter(name => fs.existsSync('/proc/sys/kernel/' + name)).map(name => [name, fs.readFileSync('/proc/sys/kernel/' + name, 'utf8').trim()])); // NEW
    const initialPolicy = policyValues(); // NEW
    /** Start the original artifact as a normal user and connect only to its renderer debugger. */ // NEW
    async function launch(reopen = false) { // NEW
        const stale = findPort(process.env.XDG_CONFIG_HOME); if (stale) fs.rmSync(stale); // NEW
        const log = fs.openSync(path.join(output, 'application.log'), 'a'); // NEW
        const fixture = launchElectronFixture(['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--disable-gpu'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, NODE_OPTIONS: undefined }, executable, packaged: true, detached: true, stdio: ['ignore', log, log],
            requestStop: async () => { if (!state.exited && state.renderer) await state.renderer.evaluate('packageUi.actions.get("exit").funct();true'); },
            kill: child => process.kill(-child.pid, 'SIGKILL') }); // NEW
        const state = { child: fixture.child, fixture, exited: false, sessions: [], forced: false }; current = state;
        fixture.result.finally(() => { state.exited = true; fs.closeSync(log); }).catch(() => {});
        const portFile = await until(() => { if (state.exited) throw Object.assign(new Error('Packaged process exited before debugger startup; see application.log'), { fatal: true }); return findPort(process.env.XDG_CONFIG_HOME); }, 'Packaged debugger startup', 45000); // CHANGE
        const [port, browserPath] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/); // NEW
        state.browser = await DebugSession.connect('ws://127.0.0.1:' + port + browserPath); state.sessions.push(state.browser); // NEW
        const page = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(page => page.type === 'page' && page.url.includes('index.html')), 'Packaged editor target'); // NEW
        state.renderer = await DebugSession.connect(page.webSocketDebuggerUrl); state.sessions.push(state.renderer); const run = expression => state.renderer.evaluate(expression); // NEW
        await until(() => run('typeof Draw !== "undefined" && typeof trellisIdentity !== "undefined"'), 'Packaged preload and renderer readiness'); // NEW
        await run('new Promise(resolve => Draw.loadPlugin(ui => { window.packageUi = ui; resolve(true); }))'); // NEW
        const info = await run('trellisApp.getInfo()'); assert.equal(info.isPackaged, true); assert.equal(info.version, item.version); if (/-rc\./.test(item.version)) assert.equal(info.canCheckForUpdates, false); // NEW
        const processes = (await state.browser.send('SystemInfo.getProcessInfo')).processInfo.filter(process => process.type === 'renderer'); assert.ok(processes.length); // NEW
        const sandbox = processes.map(process => { const status = fs.readFileSync('/proc/' + process.id + '/status', 'utf8'), args = fs.readFileSync('/proc/' + process.id + '/cmdline', 'utf8'); assert.doesNotMatch(args, /--no-sandbox|--disable-setuid-sandbox/); const seccomp = Number(status.match(/^Seccomp:\s*(\d+)/m)?.[1]); assert.equal(seccomp, 2); const appArmor = fs.readFileSync('/proc/' + process.id + '/attr/current', 'utf8').trim(); if (format === 'AppImage') { assert.match(appArmor, /^trellis-os-appimage(?:\s|\/)/); assert.doesNotMatch(appArmor, /unprivileged_userns/); } return { pid: process.id, seccomp, noNewPrivileges: Number(status.match(/^NoNewPrivs:\s*(\d+)/m)?.[1]), appArmor }; }); // CHANGE: verify policy inheritance through the FUSE runtime into the real renderer.
        assert.equal(await run('typeof require'), 'undefined'); record('packaged-startup', { info, url: page.url, sandbox }); // NEW
        if (reopen) assert.ok(await run('trellisIdentity.getSession().then(Boolean)'), 'Identity did not survive restart');
        else await run('(async()=>{if(!await trellisIdentity.getSession()){const catalog=await trellisGardenLibrary.cities();const created=await trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:"Package Test",password:"isolated-package-test-password",keepLoggedIn:true,license:{version:"3",termsVersion: "3", declaration: "ordinary",oathCompletedAt:new Date().toISOString(),name:"Package Test",signature:"Package Test",email:"package@example.test"}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:"Package Test"}});}return true;})()'); // NEW
        await require('../test/helpers/identity-onboarding.cjs').resumeIdentity(run, (expression, label) => until(() => run(expression), label), 'packageUi');
        record('identity-prepared'); // NEW
        await until(() => run('!!window.packageUi && TrellisIdentityGate.isReady(packageUi) && !packageUi.openingFile'), 'Packaged identity login'); // NEW
        const cities = await run('trellisGardenLibrary.cities().then(result=>result.cities.length)'); assert.ok(cities > 0); record('native-sqlite-and-identity', { cities }); // NEW
        await openDocument(run, document);
        return state; // NEW
    } // NEW
    /** Normal Quit must complete before success; forced cleanup remains a recorded failure. */ // NEW
    async function stop(state, required) { // NEW
        if (!state) return; // NEW
        const { exit } = await state.fixture.stop();
        state.forced = exit.forced;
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
        record('kernel-security-policy', initialPolicy); // CHANGE
        if (format !== 'AppImage') { // NEW
            assert.equal(execFileSync(rpm ? 'rpm' : 'dpkg-deb', rpm ? ['-qp', '--qf', '%{NAME}', artifact] : ['-f', artifact, 'Package'], { encoding: 'utf8' }).trim(), 'trellis-studio'); installed = true; // NEW
            packageAction('install', 'installation.log'); executable = '/opt/TrellisOS/trellis-studio'; // NEW
            const desktop = '/usr/share/applications/trellis-studio.desktop', entry = fs.readFileSync(desktop, 'utf8'); assert.match(entry, /application\/vnd\.trellis\.invitation/); assert.doesNotMatch(entry, /--no-sandbox/); // NEW
            record('installed', { executable, desktop, sandboxHelperMode: (fs.statSync('/opt/TrellisOS/chrome-sandbox').mode & 0o7777).toString(8) }); // NEW
        } else { // CHANGE: qualify the distributed, executable-scoped integration rather than applying a test-only namespace exception.
            const integration = manifest.appImageIntegration; assert.ok(integration); // NEW
            const bundle = path.join(packagesDirectory, integration.filename); assert.equal(hash(bundle), integration.sha256); // NEW
            assert.deepEqual(execFileSync('tar', ['-tzf', bundle], { encoding: 'utf8' }).trim().split('\n').sort(), Object.keys(integration.files).sort()); // NEW
            integrationDirectory = path.join(profile, 'integration'); fs.mkdirSync(integrationDirectory, { recursive: true }); execFileSync('tar', ['-xzf', bundle, '-C', integrationDirectory]); // NEW
            for (const [name, digest] of Object.entries(integration.files)) assert.equal(hash(path.join(integrationDirectory, name)), digest); // NEW
            const installer = path.join(integrationDirectory, 'install.sh'); // NEW
            let rejected = false; try { command('bash', [installer, artifact], path.join(output, 'unprivileged-installer.log')); } catch (_) { rejected = true; } assert.equal(rejected, true); assert.match(fs.readFileSync(path.join(output, 'unprivileged-installer.log'), 'utf8'), /Run this installer with sudo/); assert.equal(fs.existsSync('/etc/apparmor.d/trellis-os-appimage'), false); // CHANGE: require the intended privilege-boundary failure.
            const invalid = path.join(profile, 'invalid.AppImage'); fs.writeFileSync(invalid, 'not an AppImage'); rejected = false; try { command('sudo', ['bash', installer, invalid], path.join(output, 'invalid-installer.log')); } catch (_) { rejected = true; } assert.equal(rejected, true); assert.match(fs.readFileSync(path.join(output, 'invalid-installer.log'), 'utf8'), /not an ELF AppImage/); assert.equal(fs.existsSync('/opt/trellis-os-appimage'), false); // CHANGE: invalid input must fail before privileged installation writes.
            command('sudo', ['install', '-d', '-o', 'root', '-g', 'root', '-m', '0777', '/opt/trellis-os-appimage'], path.join(output, 'unsafe-directory-setup.log')); // NEW: exercise the installer guard against a real writable destination, not a mock policy.
            rejected = false; try { command('sudo', ['bash', installer, artifact], path.join(output, 'unsafe-installer.log')); } catch (_) { rejected = true; } assert.equal(rejected, true); assert.match(fs.readFileSync(path.join(output, 'unsafe-installer.log'), 'utf8'), /existing AppImage directory is writable/); assert.equal(fs.existsSync('/etc/apparmor.d/trellis-os-appimage'), false); // NEW
            command('sudo', ['rmdir', '/opt/trellis-os-appimage'], path.join(output, 'unsafe-directory-setup.log')); record('integration-boundaries-verified', { administratorRequired: true, invalidInputRejected: true, writableDestinationRejected: true }); // NEW: remove only the empty test directory before the actual installation.
            appImageInstalled = true; command('sudo', ['bash', installer, artifact], path.join(output, 'appimage-installation.log')); executable = '/usr/local/bin/trellis-os-appimage'; // NEW
            assert.equal(hash('/opt/trellis-os-appimage/Trellis-OS.AppImage'), item.sha256); // NEW
            for (const filename of ['/opt/trellis-os-appimage', '/opt/trellis-os-appimage/Trellis-OS.AppImage', '/etc/apparmor.d/trellis-os-appimage']) { const stat = fs.statSync(filename); assert.equal(stat.uid, 0); assert.equal(stat.mode & 0o022, 0); } // NEW
            assert.equal(fs.statSync('/opt/trellis-os-appimage/Trellis-OS.AppImage').mode & 0o7777, 0o755); // NEW: the image itself receives no setuid privileges.
            assert.equal(hash('/etc/apparmor.d/trellis-os-appimage'), integration.files['trellis-os-appimage.profile']); assert.deepEqual(policyValues(), initialPolicy); // NEW
            record('appimage-integrated', { executable, installedImage: '/opt/trellis-os-appimage/Trellis-OS.AppImage', integrationSha256: integration.sha256, namespacePolicyUnchanged: true, administratorSetupRequired: true }); // NEW
        } // CHANGE
        const first = await launch(), run = expression => first.renderer.evaluate(expression); // NEW
        await run('(()=>{packageUi.editor.setAutosave(false);const graph=packageUi.editor.graph;graph.insertVertex(graph.getDefaultParent(),"package-marker","Packaged persisted marker",20,20,180,40);return true;})()'); // NEW
        await run('new Promise((resolve,reject)=>packageUi.getCurrentFile().save(false,()=>resolve(true),error=>reject(new Error(String(error)))))'); // NEW
        await until(() => run('!packageUi.getCurrentFile().isModified() && !packageUi.getCurrentFile().savingFile'), 'Durable packaged save'); // NEW
        const savedHash = hash(document); record('save', { documentSha256: savedHash, bytes: fs.statSync(document).size }); // NEW
        const invite = path.join(profile, 'Package invitation.trellis-invite'), payload = { schema: 2, contractRevision: manifest.contract.contractRevision, protocolVersion: manifest.contract.garden, shareId: 'share', diagramId: 'diagram', deviceId: Array(8).fill('AAAAAAA').join('-'), coordinatorPublicKey: 'key', folderId: 'trellis-v' + manifest.contract.garden + '-share', filename: 'Garden.drawio', label: 'Packaged invitation', inviteId: 'package-invite', pendingUserId: 'member', email: 'member@example.org', expiresAt: Date.now() + 86400000, code: 'test-invite-code' }; // NEW
        fs.writeFileSync(invite, '-----BEGIN TRELLIS INVITE-----\n' + Buffer.from(JSON.stringify(payload)).toString('base64') + '\n-----END TRELLIS INVITE-----'); // NEW
        if (format !== 'AppImage') { assert.equal(execFileSync('xdg-mime', ['query', 'filetype', invite], { encoding: 'utf8' }).trim(), 'application/vnd.trellis.invitation'); command('gio', ['launch', '/usr/share/applications/trellis-studio.desktop', invite], path.join(output, 'desktop-launch.log')); } // NEW
        else command(executable, [invite, '--disable-update'], path.join(output, 'invitation-launch.log')); // CHANGE: every AppImage launch goes through the registered root-owned path.
        await until(() => run('!!document.querySelector(".trellis-join-guide")?.textContent.includes("Packaged invitation")'), 'Packaged invitation handoff'); // NEW
        assert.equal(await run('packageUi.getCurrentFile().fileObject.path'), document); record('invitation-handoff', { existingDocumentPreserved: true, desktopAssociation: format !== 'AppImage' }); // NEW
        await run('packageUi.hideDialog();true'); const shot = await first.renderer.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(output, 'packaged-editor.png'), Buffer.from(shot.data, 'base64')); // NEW
        await stop(first, true); assert.equal(hash(document), savedHash); // NEW
        if (format !== 'AppImage') { packageAction('reinstall', 'reinstall.log'); record('same-version-reinstall', { documentPreserved: hash(document) === savedHash }); } // NEW
        else { const relocated = path.join(profile, 'TrellisOS relocated.AppImage'); fs.copyFileSync(artifact, relocated); assert.equal(hash(relocated), item.sha256); command('sudo', ['bash', path.join(integrationDirectory, 'install.sh'), relocated], path.join(output, 'appimage-update.log')); assert.equal(hash('/opt/trellis-os-appimage/Trellis-OS.AppImage'), item.sha256); assert.deepEqual(policyValues(), initialPolicy); record('relocated-source-reinstalled', { sha256: hash(relocated), installedPathUnchanged: true }); } // CHANGE: moving a downloaded update does not broaden or invalidate the fixed installed profile.
        const second = await launch(true); // NEW
        await until(() => second.renderer.evaluate('!!packageUi.editor.graph.model.getCell("package-marker")'), 'Saved graph after package restart'); // NEW
        await stop(second, true); assert.equal(hash(document), savedHash); record('reopen', { savedCellRecovered: true, documentPreserved: true }); // NEW
        report.accepted = true; // NEW
    } catch (error) { report.error = error.stack; record('failure', { message: error.message }); } // NEW
    finally { // NEW
        if (current) { try { await stop(current, false); } catch (error) { report.accepted = false; record('cleanup-failure', { message: error.message }); } } // NEW
        if (installed) { try { const savedHash = hash(document); packageAction('remove', 'uninstall.log'); assert.equal(hash(document), savedHash); assert.equal(fs.existsSync('/opt/TrellisOS/trellis-studio'), false); record('uninstalled', { documentPreserved: true }); } catch (error) { report.accepted = false; record('uninstall-failure', { message: error.message }); } } // NEW
        if (appImageInstalled) { try { const savedHash = hash(document); command('sudo', ['bash', path.join(integrationDirectory, 'install.sh'), '--remove'], path.join(output, 'appimage-uninstall.log')); assert.equal(hash(document), savedHash); for (const filename of ['/opt/trellis-os-appimage/Trellis-OS.AppImage', '/etc/apparmor.d/trellis-os-appimage', '/usr/local/bin/trellis-os-appimage']) assert.equal(fs.existsSync(filename), false); assert.doesNotMatch(execFileSync('sudo', ['cat', '/sys/kernel/security/apparmor/profiles'], { encoding: 'utf8' }), /^trellis-os-appimage\s/m); assert.deepEqual(policyValues(), initialPolicy); record('appimage-uninstalled', { documentPreserved: true, profileRemoved: true, namespacePolicyUnchanged: true }); } catch (error) { report.accepted = false; record('uninstall-failure', { message: error.message }); } } // NEW
        record('complete', { accepted: report.accepted }); // NEW
    } // NEW
    return report; // NEW
} // NEW
if (require.main === module) qualify(process.argv[2], path.resolve(process.argv[3]), path.resolve(process.argv[4])).then(report => { process.exitCode = report.accepted ? 0 : 1; setTimeout(() => process.exit(process.exitCode), 1000).unref(); }).catch(error => { console.error(error); process.exitCode = 1; }); // CHANGE: the diagnostic CDP client cannot keep the job alive after application retirement and synchronous evidence writes.
module.exports = { DebugSession, until, findPort, openDocument }; // NEW
