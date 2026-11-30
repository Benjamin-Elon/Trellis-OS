/** Exercise the shipped native diagnostic callback with the real journal owner and private failure text. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), vm = require('node:vm'); // CHANGE
const { parse } = require('@babel/parser'), traverse = require('@babel/traverse').default; // CHANGE
const { createJournalService } = require('../src/main/trellis-journal-service.js'); // CHANGE
const { digest } = require('../src/main/trellis-share-protocol.js'); // CHANGE
test('journal diagnostics retain bounded record context without logging private failures or identity values', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-journal-diagnostics-')); let service; // CHANGE
    t.after(async () => { await service?.stop(); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-journal-diagnostics-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    const source = await fs.readFile(path.join(__dirname, '../src/main/electron.js'), 'utf8'); let callback; // CHANGE
    traverse(parse(source, { sourceType: 'module' }), { CallExpression(entry) { if (entry.node.callee.name !== 'createJournalService') return; const property = entry.node.arguments[0].properties.find(property => property.key?.name === 'onError'); callback = source.slice(property.value.start, property.value.end); } }); // CHANGE
    assert.ok(callback); const logged = [], onError = vm.runInNewContext('(' + callback + ')', { log: { warn: (label, details) => logged.push({ label, details }) } }); // CHANGE
    let failure = Object.assign(Error('PRIVATE JOURNAL BODY'), { code: 'EIO' }); // CHANGE
    service = createJournalService({ identities: {}, sources: { all: async () => { const result = []; result.errors = [failure]; return result; } }, directory: root, protect: value => value, unprotect: value => value, onError }); // CHANGE
    await service.refresh('private-identity-value'); await service.refresh('private-identity-value'); assert.equal(logged.length, 1); // CHANGE
    const details = JSON.parse(JSON.stringify(logged[0].details)); // CHANGE
    assert.deepEqual(details, { phase: 'discovery', code: 'EIO', recordId: digest('contexts'), retryable: true }); // CHANGE
    assert.doesNotMatch(JSON.stringify(logged), /PRIVATE JOURNAL BODY|private-identity-value/); // CHANGE
    failure = null; await service.refresh('private-identity-value'); await service.refresh('private-identity-value'); // CHANGE
    assert.equal(logged.length, 2); assert.equal(logged[1].details.code, 'JOURNAL_OUTCOME_UNCERTAIN'); // CHANGE
}); // CHANGE
