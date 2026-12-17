// Load first in generated preview scripts, including when launched outside the runner.
const { guardConsole, recordFailure } = require('./electron-fixture-log.cjs');
guardConsole();
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const artifactRoot = path.resolve(__dirname, '../../.test-artifacts/electron-previews');
let failing = false;

function fail(error, stage = 'preview', details = {}) {
    if (failing) return;
    failing = true;
    try {
        let directory = process.env.TRELLIS_FIXTURE_LOG_DIR;
        if (!directory) {
            fs.mkdirSync(artifactRoot, { recursive: true });
            directory = fs.mkdtempSync(path.join(artifactRoot, 'standalone-'));
        }
        recordFailure(error, stage, { pid: process.pid, script: process.argv[1], ...details }, directory);
    } catch { /* Still try the console if the evidence directory is unavailable. */ }
    try { console.error(error?.stack || error); }
    finally { app.exit(1); }
}

process.on('uncaughtException', error => fail(error, 'uncaught exception'));
process.on('unhandledRejection', error => fail(error, 'unhandled rejection'));
app.on('render-process-gone', (_event, _contents, details) => {
    if (details.reason !== 'clean-exit') fail(Error('Renderer exited: ' + details.reason), 'renderer', { details });
});
module.exports = { fail };
