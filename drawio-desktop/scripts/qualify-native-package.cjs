/** Run exactly one package on a disposable Windows or macOS Actions runner. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { checkArchive, smoke } = require('./desktop-package-smoke.cjs');
const { until } = require('./qualify-linux-package.cjs');
const hash = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function exec(cmd, args) {
    // Installers can pass their console handles to long-lived Windows services.
    // Only plutil and lipo have output consumed by this driver.
    console.log('Running',path.basename(cmd));
    const capture = ['plutil','lipo'].includes(cmd);
    const result = execFileSync(cmd, args, { encoding:'utf8', timeout:180000, windowsHide:true,
        stdio:cmd === 'msiexec.exe' ? 'ignore' : ['ignore', capture ? 'pipe' : 'inherit','inherit'] });
    return result?.trim();
}

function macInstall(artifact, format, directory) {
    const app = path.join(directory, 'Trellis Studio.app');
    const mount = path.join(directory, 'mount');
    if (format === 'dmg') {
        exec('hdiutil', ['attach','-readonly','-nobrowse','-mountpoint',mount,artifact]);
        try { exec('ditto', [path.join(mount, path.basename(app)), app]); }
        finally { exec('hdiutil', ['detach',mount]); }
    } else exec('ditto', ['-x','-k',artifact,directory]);
    const resources = path.join(app, 'Contents/Resources');
    const plist = path.join(app, 'Contents/Info.plist');
    const name = exec('plutil',['-extract','CFBundleExecutable','raw','-o','-',plist]);
    const executable = path.join(app, 'Contents/MacOS', name);
    assert.match(exec('plutil', ['-p',plist]), /trellis-invite/);
    assert.equal(exec('lipo', ['-archs',executable]), process.arch === 'arm64' ? 'arm64' : 'x86_64');
    if (process.arch === 'arm64') exec('codesign',['--verify','--deep','--strict',app]);
    return { executable, resources, remove: () => fs.rmSync(app, {recursive:true}) };
}

function windowsInstall(artifact, format, directory) {
    if (format === 'portable') return { executable:artifact, remove: () => {} };
    const root = path.join(directory,'installation');
    const msi = format === 'msi';
    if (msi) exec('msiexec.exe', ['/i',artifact,'/qn','/norestart','APPLICATIONFOLDER=' + root,'/log',path.join(directory,'install.log')]);
    else exec(artifact, ['/S','/D=' + root]);
    const exe = 'Trellis Studio.exe';
    // WiX can redirect the per-user installation to LocalAppData.
    const destinations = [process.env.ProgramFiles, path.join(process.env.LOCALAPPDATA, 'Programs')];
    const names = ['Trellis Studio', 'TrellisOS', 'trellis-studio'];
    const install = [root, ...destinations.flatMap(parent => names.map(name => path.join(parent, name)))]
        .find(dir => fs.existsSync(path.join(dir,exe)));
    assert.ok(install, 'Installed executable is missing');
    const executable = path.join(install,exe);
    return { executable, resources:path.join(install,'resources'), async remove() {
        if (msi) exec('msiexec.exe',['/x',artifact,'/qn','/norestart','/log',path.join(directory,'remove.log')]);
        else {
            const uninstaller = fs.readdirSync(install).find(name => /^Uninstall .*\.exe$/i.test(name));
            assert.ok(uninstaller);
            exec(path.join(install,uninstaller), ['/S']);
        }
        await until(() => !fs.existsSync(executable), 'uninstall');
    } };
}

async function main() {
    const [format, arch] = process.argv.slice(2);
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.arch, arch);
    const mac = process.platform === 'darwin';
    assert.ok(mac || process.platform === 'win32');
    assert.ok((mac ? ['dmg','zip'] : ['nsis','msi','portable']).includes(format));
    const out = path.resolve('dist/qualification');
    const extension = ['nsis','portable'].includes(format) ? 'exe' : format;
    const files = fs.readdirSync(out).filter(file => file.endsWith('.' + extension));
    assert.equal(files.length,1);
    const artifact = path.join(out,files[0]);
    const report = { commit:process.env.GITHUB_SHA, platform:process.platform, arch, format, filename:files[0],
        sha256:hash(artifact), signedForDistribution:false, accepted:false };
    const persist = () => fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2) + '\n');
    const stage = name => { report.stage = name; persist(); };
    stage('prepared');
    const directory = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'trellis-qualification-'));
    const install = () => mac ? macInstall(artifact,format,directory) : windowsInstall(artifact,format,directory);
    const document = path.join(directory, 'RC garden.drawio');
    let saved;
    for (const reopen of [false,true]) {
        assert.equal(hash(artifact),report.sha256);
        report.reopen = reopen;
        stage('install');
        console.log(reopen ? 'Reinstalling' : 'Installing',format);
        let app;
        try { app = install(); }
        catch (error) {
            report.error = error.status ? 'Installer exit ' + error.status : 'Installed application could not be located or validated';
            persist();
            throw error;
        }
        console.log('Installed',format);
        try {
            stage('inspect');
            if (app.resources) {
                const checks = await checkArchive(app.resources, app.executable);
                if (reopen) assert.deepEqual(checks,report.archive);
                report.archive = checks;
            } else {
                // The portable wrapper extracts to a temporary path on every launch.
                const root = path.join(out, 'win-arm64-unpacked');
                report.unpackedBuild = await checkArchive(path.join(root,'resources'),path.join(root,'Trellis Studio.exe'));
            }
            stage('runtime');
            await smoke(app.executable,directory,reopen);
            if (!reopen) saved = hash(document);
            stage('remove');
        } finally { await app.remove(); console.log('Removed',format); }
        assert.equal(hash(document),saved);
    }
    report.accepted = true;
    stage('complete');
    console.log(JSON.stringify(report));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
