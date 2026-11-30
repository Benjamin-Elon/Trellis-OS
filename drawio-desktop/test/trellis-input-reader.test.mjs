/** Exercise the actual bounded reader with controlled Windows sharing violations and byte-limited handles. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import vm from 'node:vm'; // CHANGE
import { LIMITS, fail } from '../src/main/trellis-input-policy.js'; // CHANGE

const source = await fs.readFile(new URL('../src/main/trellis-input-policy.js', import.meta.url), 'utf8'); // CHANGE
const begin = source.indexOf('export async function readBounded('), end = source.indexOf('\nexport async function readJson(', begin); // CHANGE
assert.ok(begin >= 0 && end > begin); // CHANGE
const reader = '(' + source.slice(begin, end).replace(/^export /, '') + '\n)'; // CHANGE

/** Supply filesystem and platform boundaries without changing the production reading or limit logic. */ // CHANGE
function controlled(open, platform = 'win32') { // CHANGE
    const delays = []; // CHANGE
    const read = vm.runInNewContext(reader, { fs: { open }, process: { platform }, LIMITS, fail, Buffer, setTimeout: (resolve, delay) => { delays.push(delay); resolve(); } }); // CHANGE
    return { read, delays }; // CHANGE
} // CHANGE

/** Model a single open handle, including a dishonest stat result and observable closure. */ // CHANGE
function handleFor(text, reportedSize = Buffer.byteLength(text)) { // CHANGE
    const data = Buffer.from(text); let position = 0, closed = 0; // CHANGE
    return { get closed() { return closed; }, handle: { stat: async () => ({ isFile: () => true, size: reportedSize }), read: async buffer => { const bytesRead = Math.min(buffer.length, data.length - position); data.copy(buffer, 0, position, position + bytesRead); position += bytesRead; return { bytesRead }; }, close: async () => { closed++; } } }; // CHANGE
} // CHANGE

test('bounded Windows reads recover transient open locks without consuming the byte budget', async () => { // CHANGE
    const file = handleFor('{"ok":true}'); let attempts = 0; // CHANGE
    const f = controlled(async () => { if (++attempts <= 2) throw Object.assign(new Error('replacement in progress'), { code: attempts === 1 ? 'EPERM' : 'EBUSY' }); return file.handle; }); // CHANGE
    const budget = { maximum: 64, used: 0 }; // CHANGE
    assert.equal(await f.read('reply.json', 64, 'utf8', budget), '{"ok":true}'); // CHANGE
    assert.equal(attempts, 3); assert.deepEqual(f.delays, [25, 57]); assert.equal(file.closed, 1); assert.equal(budget.used, 11); assert.equal(budget.pending, 0); // CHANGE
}); // CHANGE

test('bounded Windows reads propagate a persistent permission denial after a finite retry budget', async () => { // CHANGE
    const denied = Object.assign(new Error('denied'), { code: 'EACCES' }); let attempts = 0; // CHANGE
    const f = controlled(async () => { attempts++; throw denied; }); // CHANGE
    await assert.rejects(f.read('reply.json'), error => error === denied); // CHANGE
    assert.equal(attempts, 9); assert.equal(f.delays.length, 8); assert.equal(f.delays.reduce((sum, value) => sum + value, 0), 1096); // CHANGE
}); // CHANGE

test('bounded reads never retry non-Windows access errors or unrelated storage failures', async () => { // CHANGE
    for (const [platform, code] of [['linux', 'EPERM'], ['win32', 'EIO'], ['win32', 'ENOENT'], ['win32', 'ENOSPC']]) { // CHANGE
        const failure = Object.assign(new Error(code), { code }); let attempts = 0; // CHANGE
        const f = controlled(async () => { attempts++; throw failure; }, platform); // CHANGE
        await assert.rejects(f.read('reply.json'), error => error === failure); assert.equal(attempts, 1); assert.deepEqual(f.delays, []); // CHANGE
    } // CHANGE
}); // CHANGE

test('a recovered read still rejects actual bytes beyond a dishonest stat and closes its handle', async () => { // CHANGE
    const file = handleFor('oversized', 0); let attempts = 0; // CHANGE
    const f = controlled(async () => { if (++attempts === 1) throw Object.assign(new Error('locked'), { code: 'EPERM' }); return file.handle; }); // CHANGE
    await assert.rejects(f.read('reply.json', 4), error => error.code === 'INPUT_LIMIT'); assert.equal(attempts, 2); assert.equal(file.closed, 1); // CHANGE
}); // CHANGE
