// The afterPack copy lives outside electron-builder's Windows signing scan.
// Check the actual app signature: the Windows afterSign hook also runs on unsigned builds.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Arch } = require('electron-builder');
const { Data, NtExecutable, NtExecutableResource, Resource } = require('resedit');

const run = promisify(execFile);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function signature(filename) {
    if (process.platform !== 'win32') {
        // Only unsigned cross-builds are supported. The parser rejects certificate data by default.
        NtExecutable.from(await fs.readFile(filename));
        return { status: 'NotSigned' };
    }
    const powershell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', [
        "$ErrorActionPreference = 'Stop'",
        '$env:PSModulePath = "$PSHOME\\Modules"', // A PowerShell 7 parent can otherwise inject incompatible modules.
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '$s = Get-AuthenticodeSignature -LiteralPath $env:TRELLIS_VERIFY_FILE',
        '@{status=$s.Status.ToString(); subject=$s.SignerCertificate.Subject; thumbprint=$s.SignerCertificate.Thumbprint} | ConvertTo-Json -Compress'
    ].join('\n')], { windowsHide: true, timeout: 60000, env: { ...process.env, TRELLIS_VERIFY_FILE: filename } });
    return JSON.parse(stdout.trim());
}

function brand(bytes, icon) {
    // Resource changes invalidate the upstream signature. Only this staged copy is re-signed.
    const pe = NtExecutable.from(bytes, { ignoreCert: true });
    const resources = NtExecutableResource.from(pe);
    const versions = Resource.VersionInfo.fromEntries(resources.entries);
    const groups = Resource.IconGroupEntry.fromEntries(resources.entries);
    const icons = Data.IconFile.from(icon).icons.map(item => item.data);
    if (!versions.length || !groups.length || !icons.length) throw Error('Missing Trellis Sync branding resources.');
    for (const version of versions) {
        const languages = version.getAllLanguagesForStringValues();
        if (!languages.length) throw Error('Missing Syncthing version strings.');
        for (const language of languages) {
            version.setStringValues(language, {
                FileDescription: 'Trellis Sync', ProductName: 'Trellis Sync',
                InternalName: 'Trellis Sync', OriginalFilename: 'Trellis Sync.exe'
            });
        }
        version.outputToResourceEntries(resources.entries);
    }
    for (const group of groups) Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
    resources.outputResource(pe);
    return Buffer.from(pe.generate());
}

async function finalizeWindowsSync(context, inspect) {
    const { appOutDir, packager } = context;
    const arch = Arch[context.arch];
    if (context.electronPlatformName !== 'win32' || !['x64', 'arm64'].includes(arch)) return;
    const { originalHelper, brandedHelper } = await import('../src/main/trellis-windows-sync.js');
    const app = await inspect(path.join(appOutDir, packager.appInfo.productFilename + '.exe'));
    const options = packager.platformSpecificBuildOptions;
    const signing = options.signtoolOptions;
    const expectsSignature = packager.forceCodeSigning || options.azureSignOptions || signing?.sign || signing?.certificateFile ||
        signing?.certificateSubjectName || signing?.certificateSha1 || packager.getCscLink?.('WIN_CSC_LINK');
    if (app.status === 'NotSigned' && !expectsSignature) return;
    if (app.status !== 'Valid' || !app.subject || !app.thumbprint) throw Error('Trellis app signature verification failed: ' + app.status);

    const directory = path.join(appOutDir, 'resources', 'syncthing', 'win32-' + arch);
    const source = path.join(directory, originalHelper);
    const destination = path.join(directory, brandedHelper);
    const manifestPath = path.join(directory, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    const upstream = await fs.readFile(source);
    if (manifest.binaryName !== originalHelper || manifest.arch !== arch || manifest.platform !== 'win32' ||
        manifest.binarySha256 !== manifest.upstreamBinarySha256 || digest(upstream) !== manifest.upstreamBinarySha256) {
        throw Error('Staged Syncthing integrity check failed.');
    }
    const icon = await fs.readFile(path.join(packager.projectDir, 'build/icon.ico'));
    await fs.writeFile(destination, brand(upstream, icon), { flag: 'wx' });
    try {
        if (!await packager.signIf(destination)) throw Error('Trellis Sync signing was skipped.');
        const signed = await inspect(destination);
        // Cloud signing can rotate short-lived certificates between files in the same job.
        if (signed.status !== 'Valid' || !signed.thumbprint || signed.subject !== app.subject ||
            (!options.azureSignOptions && signed.thumbprint !== app.thumbprint)) {
            throw Error('Trellis Sync must have a valid signature from the Trellis publisher.');
        }
        manifest.binaryName = brandedHelper;
        manifest.binarySha256 = digest(await fs.readFile(destination));
        await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
        await fs.unlink(source);
    } catch (error) {
        await fs.unlink(destination);
        throw error;
    }
}

module.exports = context => finalizeWindowsSync(context, signature);
module.exports.finalizeWindowsSync = finalizeWindowsSync;
