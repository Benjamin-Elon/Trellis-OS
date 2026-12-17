// Installed Windows and macOS packages only. Use a fresh hosted runner per format.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { launchElectronFixture } = require('../test/helpers/electron-shutdown.cjs');
const { DebugSession, until, findPort, openDocument } = require('./qualify-linux-package.cjs');
const { inspectArchive } = require('./inspect-desktop-archive.cjs');
const crypto = require('node:crypto');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function checkArchive(resources, binary) {
    const archive = path.join(resources, 'app.asar');
    const asar = require('@electron/asar');
    const fuses = require('@electron/fuses');
    const metadata = require('../package.json');
    const checks = inspectArchive(archive);
    assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, metadata.version);
    for (const file of ['src/main/electron.js', 'src/main/disableUpdate.js', 'drawio/src/main/webapp/index.html']) {
        assert.ok(asar.extractFile(archive, path.normalize(file)).equals(fs.readFileSync(file)), file);
    }
    const target = process.platform + '-' + process.arch;
    if (process.platform === 'win32') {
        const binding = path.join('node_modules/better-sqlite3/prebuilds', target + '.node');
        assert.equal(hash(path.join(resources, 'app.asar.unpacked', binding)), hash(binding));
    }
    const transport = path.join(resources, 'syncthing', target);
    const manifest = JSON.parse(fs.readFileSync(path.join(transport, 'manifest.json')));
    assert.equal(manifest.arch, process.arch);
    assert.equal(manifest.platform, process.platform);
    const sync = path.join(transport, process.platform === 'win32' ? 'syncthing.exe' : 'syncthing');
    if (process.platform === 'darwin') {
        const { unsignedMacHash } = await import('../src/main/trellis-binary-integrity.js');
        assert.equal(await unsignedMacHash(sync), manifest.unsignedMacSha256);
    } else assert.equal(hash(sync), manifest.binarySha256);
    assert.ok(execFileSync(sync, ['--version'], {encoding:'utf8'}).includes('v' + manifest.version));
    const wire = await fuses.getCurrentFuseWire(binary);
    for (const key of ['RunAsNode','EnableNodeOptionsEnvironmentVariable','EnableNodeCliInspectArguments']) {
        assert.equal(wire[fuses.FuseV1Options[key]], 48, key);
    }
    assert.equal(wire[fuses.FuseV1Options.OnlyLoadAppFromAsar], 49);
    return { ...checks, asarSha256: hash(archive), version: metadata.version, target };
}

async function smoke(executable, directory, reopen) {
    assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Use an ephemeral hosted runner only');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    const mac = process.platform === 'darwin';
    const data = mac ? path.join(os.homedir(), 'Library/Application Support') : process.env.APPDATA;
    const profiles = ['draw.io', 'TrellisOS', 'trellis-studio'].map(name => path.join(data, name));
    const portFile = () => profiles.map(root => findPort(root)).find(Boolean);
    assert.ok(!portFile(), 'A browser is already using the test profile');
    const document = path.join(directory, 'RC garden.drawio');
    if (!reopen) fs.writeFileSync(document, '<mxfile><diagram id="rc"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>', {flag:'wx'});
    const before = hash(document);
    let renderer, browser, ownedPort, endpoint, ended = false;
    const fixture = launchElectronFixture(['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--disable-gpu'], {
        executable, packaged:true, env:process.env,
        requestStop: async () => { if (renderer) await renderer.evaluate('packageUi.actions.get("exit").funct();true'); }
    });
    fixture.result.finally(() => { ended = true; }).catch(() => {});
    try {
        const file = await until(() => {
            if (ended) throw Object.assign(Error('Package exited before startup'), { fatal:true });
            return portFile();
        }, 'debugger', 45000);
        ownedPort = file;
        endpoint = fs.readFileSync(file,'utf8');
        const [port, route] = endpoint.trim().split(/\r?\n/);
        browser = await DebugSession.connect('ws://127.0.0.1:' + port + route);
        const page = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(p => p.type === 'page' && p.url.includes('index.html')), 'editor');
        renderer = await DebugSession.connect(page.webSocketDebuggerUrl);
        const run = expression => renderer.evaluate(expression);
        const wait = (expression, label) => until(() => run(expression), label);
        await wait('typeof Draw !== "undefined" && typeof trellisIdentity !== "undefined"', 'preload');
        await run('new Promise(resolve => Draw.loadPlugin(ui => { window.packageUi = ui; resolve(true); }))');
        const info = await run('trellisApp.getInfo()');
        assert.equal(info.isPackaged, true);
        assert.equal(info.version, require('../package.json').version);
        assert.equal(info.canCheckForUpdates, false);
        assert.equal(await run('typeof require'), 'undefined');
        if (reopen) assert.ok(await run('trellisIdentity.getSession().then(Boolean)'), 'Identity did not survive restart');
        else await run('(async()=>{if(!await trellisIdentity.getSession()){const catalog=await trellisGardenLibrary.cities();const created=await trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:"Package Test",password:"isolated-package-test-password",keepLoggedIn:true,license:{version:"3",termsVersion: "3", declaration: "ordinary",oathCompletedAt:new Date().toISOString(),name:"Package Test",signature:"Package Test",email:"package@example.test"}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:"Package Test"}});}return true;})()');
        await require('../test/helpers/identity-onboarding.cjs').resumeIdentity(run, wait, 'packageUi');
        await wait('!packageUi.openingFile', 'file readiness');
        assert.ok(await run('trellisGardenLibrary.cities().then(r => r.cities.length > 0)'));
        await openDocument(run, document);
        if (reopen) {
            await wait('!!packageUi.editor.graph.model.getCell("package-marker")', 'saved graph');
        } else {
            await run('(()=>{packageUi.editor.setAutosave(false);const graph=packageUi.editor.graph;graph.insertVertex(graph.getDefaultParent(),"package-marker","RC marker",20,20,180,40);return true;})()');
            await run('new Promise((resolve,reject)=>packageUi.getCurrentFile().save(false,()=>resolve(true),error=>reject(new Error(String(error)))))');
            await wait('!packageUi.getCurrentFile().isModified() && !packageUi.getCurrentFile().savingFile', 'save');
            assert.notEqual(hash(document), before);
        }
    } catch (error) {
        console.error('Package startup or document operation failed:', error.message);
        for (const stream of ['stdout.log', 'stderr.log']) {
            const log = path.join(fixture.directory, stream);
            if (fs.existsSync(log)) {
                const failures = fs.readFileSync(log,'utf8').match(/(?:ERR_[A-Z_]+|MODULE_NOT_FOUND|[A-Za-z]+Error:)/g) || [];
                console.error(stream, [...new Set(failures)]);
            }
        }
        throw error;
    } finally {
        const { exit } = await fixture.stop();
        renderer?.close();
        browser?.close();
        assert.equal(exit.forced, false);
        assert.equal(exit.code, 0);
        assert.equal(exit.signal, null);
        // Chromium leaves its port marker on disk after a clean quit. Remove only
        // the marker from this exact session once the fixture has confirmed exit.
        if (ownedPort && fs.existsSync(ownedPort) && fs.readFileSync(ownedPort,'utf8') === endpoint) fs.unlinkSync(ownedPort);
    }
    if (reopen) assert.equal(hash(document), before);
    console.log(JSON.stringify({ reopen, documentSha256: hash(document), cleanExit:true }));
}

module.exports = { checkArchive, smoke };
