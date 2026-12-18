/** A visible file path can precede native opening completion; logout must start with settled fixture state. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE

test('logout and signed-out restart require an interactive password form after splash handoff', () => {
    const source = fs.readFileSync(path.join(__dirname, 'helpers/identity-login-production-electron.cjs'), 'utf8');
    const begin = source.indexOf('const gate = '), end = source.indexOf('async function capture(', begin);
    assert.ok(begin >= 0 && end > begin);
    const condition = vm.runInNewContext(source.slice(begin, end) + '\nloginReady');
    let splash = true, password = true;
    const gate = { textContent: 'Log in to continue', inert: false, querySelector: selector => selector === 'input[type=password]' && password };
    const document = { querySelector: selector => selector === '.trellis-identity-gate' ? gate : splash };
    const ready = () => vm.runInNewContext(condition, { document });
    assert.equal(ready(), false);
    splash = false;
    gate.inert = true;
    assert.equal(ready(), false);
    gate.inert = false;
    assert.equal(ready(), true);
    password = false;
    assert.equal(ready(), false);
    assert.match(source, /until\(loginReady, 'logout returns to the gate'/);
    assert.match(source, /until\(loginReady, 'signed-out restart gate'/);
});

test('login sample waits for the opening promise before allowing draft and logout edits', async () => { // CHANGE
    const source = fs.readFileSync(path.join(__dirname, 'helpers/identity-login-production-electron.cjs'), 'utf8'), begin = source.indexOf('async function openSample()'), end = source.indexOf('\n    if (phase ===', begin); // CHANGE
    assert.ok(begin >= 0 && end > begin, 'Exercise the actual native login sample loader.'); // CHANGE
    const gardenPath = '/fixture/Logout test.drawio', sample = { fileObject: { path: '/fixture/startup.drawio' }, savingFile: false, __trellisLocalSavePending: false }; // CHANGE
    let finishOpening, settled = false; const observedStages = []; // CHANGE
    const renderer = { loginTestUi: { editor: { graph: { __trellisGeographic: { active: () => false } } }, getCurrentFile: () => sample }, TrellisGardenHome: { openRequested: async ui => { // CHANGE
        sample.fileObject.path = gardenPath; ui.__trellisGardenOpening = {}; // CHANGE: production assigns the file before asynchronous initialization finishes.
        await new Promise(resolve => { finishOpening = () => { settled = true; ui.__trellisGardenOpening = null; resolve(); }; }); // CHANGE
        return true; // CHANGE
    } } }; renderer.window = renderer; vm.createContext(renderer); // CHANGE
    const run = script => vm.runInContext(script, renderer); // CHANGE
    const openSample = vm.runInNewContext('(() => { let stage; return ' + source.slice(begin, end) + '\n; })()', { // CHANGE
        require: name => { assert.equal(name, './diagram-view.cjs'); return require('./helpers/diagram-view.cjs'); },
        window: { webContents: { executeJavaScript: async script => run(script) } }, gardenPath, output: '/fixture/output', phase: 'restore', path, fs: { writeFileSync: () => {} }, // CHANGE
        until: async (expression, label) => { // CHANGE
            observedStages.push(label); // CHANGE
            for (let attempt = 0; attempt < 4; attempt++) { if (run(expression)) return; if (finishOpening) finishOpening(); await new Promise(resolve => setImmediate(resolve)); } // CHANGE
            throw new Error('Fixture did not reach ' + label); // CHANGE
        } // CHANGE
    }); // CHANGE
    await openSample(); assert.equal(settled, true, 'A matching path must not expose the editor while its opening promise is pending.'); // CHANGE
    assert.equal(sample.isAutosave(), false); assert.ok(observedStages.includes('sample save idle')); assert.ok(observedStages.includes('Diagram mode')); // CHANGE: explicit logout-save coverage remains isolated from automatic saving.
}); // CHANGE
