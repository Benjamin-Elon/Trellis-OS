/** Exercise the actual loading-fixture transition with an ordinary document that acquired edits. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // NEW
test('loading fixture retires its disposable ordinary document before managed creation', async () => { // NEW
    const source = fs.readFileSync(path.join(__dirname, 'helpers/garden-loading-production.cjs'), 'utf8'); // NEW
    const boundary = source.indexOf('    const session = await run('); // NEW
    assert.ok(boundary > 0, 'The transition must precede managed identity and storage work.'); // NEW
    let currentFile = null; // NEW
    const files = new Set(), events = []; // NEW
    const fileSystem = { // NEW
        writeFileSync(name) { files.add(name); }, // NEW
        copyFileSync(from, to) { assert.ok(files.has(from)); files.add(to); }, // NEW
        existsSync(name) { return files.has(name); }, // NEW
        unlinkSync(name) { files.delete(name); } // NEW
    }; // NEW
    const window = { webContents: { // NEW
        async executeJavaScript(script) { // NEW
            if (script.includes('window.loadingSamples=[]')) currentFile = { modified: true }; // NEW: ordinary-file startup can produce incidental edits before replacement.
            if (script.includes('fileLoaded(null,true)')) { currentFile = null; events.push('retired'); } // NEW
            if (script === 'smokeUi.getCurrentFile()===null') return currentFile === null; // NEW
            if (script === "document.querySelector('.trellis-workspace-return').textContent") return 'Go to First'; // NEW
            if (script === "document.querySelector('.trellis-garden-dashboard-create-garden').getBoundingClientRect().width") return 0; // NEW
            if (script === 'smokeUi.pages.length') return 2; // NEW
            if (script.includes(".hasAttribute('value')")) return false; // NEW
            return true; // NEW: renderer-only focus, page progress and cancellation checks remain native assertions in the full scenario.
        }, // NEW
        async capturePage() { return { toPNG: () => Buffer.alloc(0) }; }, // NEW
        focus() {}, sendInputEvent() {} // NEW
    } }; // NEW
    const sandbox = { // NEW
        module: { exports: {} }, // NEW
        require(name) { if (name === 'node:fs') return fileSystem; if (name === './project-images.cjs') return { fullImage: 'isolated fixture cover' }; return require(name); }, // NEW
        setTimeout(callback) { callback(); return 0; } // NEW
    }; // NEW
    vm.runInNewContext(source.slice(0, boundary) + '\n};', sandbox, { filename: 'garden-loading-transition.cjs' }); // NEW: execute production-fixture orchestration up to the managed phase, rather than a duplicate transition.
    await sandbox.module.exports({ window, until: async (check, label) => assert.ok(await check(), label), profile: path.join(__dirname, 'disposable-profile'), output: path.join(__dirname, 'disposable-output') }); // NEW
    assert.equal(currentFile, null, 'The managed phase must not inherit the ordinary document and its discard prompt.'); // NEW
    assert.deepEqual(events, ['retired']); // NEW
}); // NEW
