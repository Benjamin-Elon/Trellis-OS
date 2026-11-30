/** Actual process interruption complements deterministic write-error injection. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { fork } from 'node:child_process'; // CHANGE
import { fileURLToPath } from 'node:url'; // CHANGE
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE

for (const kind of ['atomic', 'immutable']) for (const edge of ['partial', 'flushed', 'published']) test(kind + ' survives process loss at ' + edge + ' publication boundary', { timeout: 15000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-publication-crash-')), filename = path.join(root, 'record.json'); let closed = false; // CHANGE
    t.after(async () => { assert.equal(closed, true, 'Do not delete a profile while its worker may still run.'); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-publication-crash-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    if (kind === 'atomic') await fs.writeFile(filename, 'old valid revision'); // CHANGE
    const child = fork(fileURLToPath(new URL('./helpers/robustness-publication-crash.mjs', import.meta.url)), [root, kind, edge], { windowsHide: true, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); // CHANGE
    let stderr = '', marked = false, timedOut = false; child.stderr.on('data', data => { stderr = (stderr + data).slice(-4096); }); // CHANGE
    const abort = () => { child.kill('SIGKILL'); }; t.signal.addEventListener('abort', abort, { once: true }); // CHANGE
    const timer = setTimeout(() => { timedOut = true; abort(); }, 10000); // CHANGE
    child.once('message', message => { marked = message.edge === edge; abort(); }); // CHANGE
    const exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => { closed = true; resolve({ code, signal }); }); }).finally(() => { clearTimeout(timer); t.signal.removeEventListener('abort', abort); }); // CHANGE
    assert.equal(timedOut, false, stderr); assert.equal(marked, true, stderr); assert.ok(exit.signal || exit.code !== 0); // CHANGE
    if (kind === 'atomic' || edge === 'published') assert.equal(await fs.readFile(filename, 'utf8'), edge === 'published' ? 'complete new revision' : 'old valid revision'); // CHANGE
    else await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); // CHANGE
    if (kind === 'atomic') await writeAtomic(filename, 'complete new revision'); else await writeImmutable(filename, 'complete new revision', { canonicalText: true }); // CHANGE
    assert.equal(await fs.readFile(filename, 'utf8'), 'complete new revision'); // CHANGE
}); // CHANGE
