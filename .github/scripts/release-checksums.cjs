const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function requiredAssets(version) {
    return [
        `TrellisOS-${version}-windows-installer.exe`, `TrellisOS-${version}.msi`,
        `TrellisOS-arm64-${version}-windows-arm64-installer.exe`,
        `TrellisOS-arm64-${version}-windows-arm64-no-installer.exe`,
        ...['x64', 'arm64'].flatMap(arch => [`TrellisOS-${arch}-${version}.dmg`, `TrellisOS-${arch}-${version}.zip`]),
        ...['x86_64', 'arm64'].map(arch => `TrellisOS-${arch}-${version}.AppImage`),
        ...['amd64', 'arm64'].map(arch => `TrellisOS-${arch}-${version}.deb`),
        ...['x86_64', 'aarch64'].map(arch => `TrellisOS-${arch}-${version}.rpm`),
        'trellis-os-appimage-integration.tar.gz',
    ].sort();
}

function packages(draft, version) {
    assert.equal(draft.isDraft, true, 'Refusing to modify a published release');
    assert.equal(draft.tagName, 'v' + version);
    return requiredAssets(version).map(name => {
        const matches = draft.assets.filter(asset => asset.name === name);
        assert.equal(matches.length, 1, 'Expected exactly one ' + name);
        const { id, size, state, digest } = matches[0];
        assert.ok(id && size > 0 && state === 'uploaded', 'Incomplete asset: ' + name);
        return { name, id, size, digest };
    });
}

async function checksums(directory, assets) {
    const lines = [];
    for (const { name, size, digest } of assets) {
        const file = path.join(directory, name);
        assert.equal(fs.statSync(file).size, size, 'Wrong size: ' + name);
        const hash = createHash('sha256');
        for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
        const hex = hash.digest('hex');
        if (digest) assert.equal('sha256:' + hex, digest, 'Wrong digest: ' + name);
        lines.push(hex + '  ' + name);
    }
    return lines.join('\n') + '\n';
}

async function main() {
    const { version } = require('../../drawio-desktop/package.json');
    const tag = process.env.RELEASE_TAG;
    assert.equal(tag, 'v' + version);
    const gh = (operation, ...args) => execFileSync('gh', ['release', operation, tag, '--repo', process.env.GITHUB_REPOSITORY, ...args], { encoding: 'utf8' });
    const inspect = () => packages(JSON.parse(gh('view', '--json', 'isDraft,tagName,assets')), version);
    const assets = inspect();
    const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'trellis-draft-'));
    gh('download', '--dir', dir, ...assets.flatMap(({ name }) => ['--pattern', name]));
    const output = path.join(dir, 'SHA256SUMS');
    fs.writeFileSync(output, await checksums(dir, assets));
    assert.deepEqual(inspect(), assets, 'Release changed while hashing downloads');
    gh('upload', output, '--clobber');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { requiredAssets, packages, checksums };
