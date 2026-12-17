const fs = require('node:fs');
const path = require('node:path');
const { launchElectronFixture } = require('../test/helpers/electron-shutdown.cjs');
const { guardConsole } = require('../test/helpers/electron-fixture-log.cjs');

const previewRoot = path.resolve(__dirname, '../.test-artifacts/electron-previews');
const guard = require.resolve('../test/helpers/electron-preview-guard.cjs');
const usage = 'Usage: node scripts/run-electron-preview.cjs [--timeout-ms N] <script> [args...]';

function launchPreview(script, args = [], { cwd = process.cwd(), timeout = 120000, signal,
    artifactRoot = previewRoot, live = true } = {}) {
    if (!script || !Number.isInteger(timeout) || timeout <= 0 || timeout > 2147483647) throw Error(usage);
    const entry = path.resolve(cwd, script);
    if (!fs.statSync(entry).isFile()) throw Error('Expected a preview script at ' + entry);
    const fixture = launchElectronFixture([entry, ...args], {
        preview: true, cwd, timeout, signal, artifactRoot: path.resolve(artifactRoot), live
    });
    return { ...fixture, profile: path.join(fixture.directory, 'profile') };
}

async function main(args) {
    guardConsole();
    if (args[0] === '--print-guard') {
        console.log('const preview = require(' + JSON.stringify(guard) + ');');
        return;
    }
    const timeout = args[0] === '--timeout-ms' ? Number(args.splice(0, 2)[1]) : undefined;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.on('SIGINT', cancel);
    process.on('SIGTERM', cancel);
    try {
        const { result } = launchPreview(args.shift(), args, { timeout, signal: controller.signal });
        const exit = await result;
        process.exitCode = exit.code ?? 1;
    } finally {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
    }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
    process.exitCode = 1;
    console.error(error);
});
module.exports = { launchPreview };
