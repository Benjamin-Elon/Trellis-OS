/** A disposable hidden Chromium window exercises the actual preload and native journal IPC. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawn } = require('node:child_process'); // NEW
test('journal reader, shared composer, publication, community images and narrow layouts work in Chromium', { timeout: 180000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/journal-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; }); // NEW
    const timer = setTimeout(() => child.kill(), 80000); // NEW
    try { const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); assert.equal(code, 0, output); assert.match(output, /JOURNAL_ELECTRON_OK/); } finally { clearTimeout(timer); const match = output.match(/JOURNAL_PROFILE ("[^\r\n]+")/); if (match && child.exitCode !== null) { const profile = JSON.parse(match[1]), os = require('node:os'); assert.equal(path.dirname(profile), path.resolve(os.tmpdir())); assert.ok(path.basename(profile).startsWith('trellis-journal-electron-')); await require('node:fs/promises').rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } } // NEW
}); // NEW

