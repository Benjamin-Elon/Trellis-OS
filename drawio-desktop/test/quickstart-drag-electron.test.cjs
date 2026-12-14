const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const test = require('node:test'); // NEW

test('native Quickstart highlights opt-out after three dismissals and preserves focus, drafts and restoration', { timeout: 65000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--dismissal-hint'], { env, windowsHide: true, encoding: 'utf8', timeout: 60000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /Native Quickstart dismissal hint checks passed/); // NEW
}); // NEW

test('native contextual help preserves focused drafts, visibility choices, companion ownership and graph state', { timeout: 125000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--contextual-help'], { env, windowsHide: true, encoding: 'utf8', timeout: 120000 });
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n');
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /Native contextual Quickstart checks passed/);
});

test('native Modules overlay dismissal closes contextual Quickstart without measuring its hidden owner', { timeout: 65000 }, () => { // CHANGE: allow native renderer teardown after the assertions finish on busy Windows hosts.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--owner-lifecycle'], { env, windowsHide: true, encoding: 'utf8', timeout: 60000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native contextual owner lifecycle checks passed/); // NEW
}); // NEW

/** Exercise actual Chromium input independently of unrelated main-process startup code. */ // NEW
test('native Quickstart companions drag, follow dialogs, cancel before picker Escape, and preserve graph state', { timeout: 95000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 90000 }); // CHANGE: bound the expanded native gesture and screenshot scenarios on busy Windows hosts.
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart drag checks passed/); // NEW
}); // NEW

/** Keep real workspace-handle overlap checks independent of bundled speech playback. */ // NEW
test('native workspace handles stay behind Quickstart and remain draggable when uncovered', { timeout: 95000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--workspace-layering'], { env, windowsHide: true, encoding: 'utf8', timeout: 90000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native workspace handle layering checks passed/); // NEW
}); // NEW

/** Use real press and release events with a Quickstart refresh between them. */ // NEW
test('native Quickstart controls stay usable through canvas and dialog refreshes', { timeout: 65000 }, () => { // CHANGE: allow native renderer teardown on busy Windows hosts.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--refresh-input'], { env, windowsHide: true, encoding: 'utf8', timeout: 60000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart refresh input checks passed/); // NEW
}); // NEW

test('native Quickstart field groups retain keyboard edits at wide and narrow widths', { timeout: 95000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--field-groups'], { env, windowsHide: true, encoding: 'utf8', timeout: 90000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart field group checks passed/); // NEW
}); // NEW
