const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

test('native Quickstart highlights opt-out after three dismissals and preserves focus, drafts and restoration', { timeout: 65000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--dismissal-hint'], { env, timeout: 60000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /Native Quickstart dismissal hint checks passed/); // NEW
}); // NEW

test('native contextual help preserves focused drafts, visibility choices, companion ownership and graph state', { timeout: 125000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--contextual-help'], { env, timeout: 120000 });
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n');
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /Native contextual Quickstart checks passed/);
});

test('native Modules overlay dismissal closes contextual Quickstart without measuring its hidden owner', { timeout: 65000 + 100000 }, async () => { // CHANGE: allow native renderer teardown after the assertions finish on busy Windows hosts.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--owner-lifecycle'], { env, timeout: 60000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native contextual owner lifecycle checks passed/); // NEW
}); // NEW

/** Exercise actual Chromium input independently of unrelated main-process startup code. */ // NEW
test('native Quickstart companions drag, follow dialogs, cancel before picker Escape, and preserve graph state', { timeout: 95000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs')], { env, timeout: 90000 }); // CHANGE: bound the expanded native gesture and screenshot scenarios on busy Windows hosts.
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart drag checks passed/); // NEW
}); // NEW

/** Keep real workspace-handle overlap checks independent of bundled speech playback. */ // NEW
test('native workspace handles stay behind Quickstart and remain draggable when uncovered', { timeout: 95000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--workspace-layering'], { env, timeout: 90000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native workspace handle layering checks passed/); // NEW
}); // NEW

/** Use real press and release events with a Quickstart refresh between them. */ // NEW
test('native Quickstart controls stay usable through canvas and dialog refreshes', { timeout: 65000 + 100000 }, async () => { // CHANGE: allow native renderer teardown on busy Windows hosts.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--refresh-input'], { env, timeout: 60000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart refresh input checks passed/); // NEW
}); // NEW

test('native Quickstart field groups retain keyboard edits at wide and narrow widths', { timeout: 95000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--field-groups'], { env, timeout: 90000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart field group checks passed/); // NEW
}); // NEW
