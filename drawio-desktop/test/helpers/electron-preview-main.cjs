// Register preview-only failure handling before Electron evaluates an external entry.
const preview = require('./electron-preview-guard.cjs');
const { app } = require('electron');
try {
    require('node:fs').mkdirSync(process.env.TRELLIS_PREVIEW_PROFILE);
    app.setPath('userData', process.env.TRELLIS_PREVIEW_PROFILE);
    app.setPath('sessionData', process.env.TRELLIS_PREVIEW_PROFILE);
    app.setAppPath(require('node:path').dirname(process.env.TRELLIS_FIXTURE_ENTRY));
    require('./electron-fixture-main.cjs');
} catch (error) {
    preview.fail(error, 'preview startup');
}
