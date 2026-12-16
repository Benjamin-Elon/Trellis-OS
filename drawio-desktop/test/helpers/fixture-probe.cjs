/** Disposable native process used only for harness failure injection. */
const { app } = require('electron');
const { recordFailure } = require('./electron-fixture-log.cjs');
const fs = require('node:fs'), path = require('node:path');
const profile = path.join(path.dirname(process.env.TRELLIS_FIXTURE_LOG_DIR), 'profile');
fs.mkdirSync(profile);
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.whenReady().then(() => {
    process.on('message', message => {
        if (message?.operation === 'drain') {
            require('node:child_process').execFile(message.node, ['-e',
                "setTimeout(() => require('fs').writeFileSync(process.argv[1], 'done'), 200)",
                path.join(profile, 'drained')], { windowsHide: true });
            app.exit(0);
        } else if (message === 'complete') {
            console.log('FINAL_OUTPUT');
            app.exit(0);
        } else if (message === 'broken') {
            console.log('write after reader closed');
            const error = Error('Original fixture failure');
            recordFailure(error, 'sample');
            console.error(error.stack);
            setTimeout(() => app.exit(1), 150);
        } else if (message === 'crash') {
            app.emit('render-process-gone', {}, {}, { reason: 'crashed', exitCode: 1 });
            app.exit(1);
        }
    });
    process.send({ ready: true, profile });
});
