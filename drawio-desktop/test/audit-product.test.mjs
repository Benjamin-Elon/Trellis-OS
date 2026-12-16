import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { campaigns, validateEvidence } from '../scripts/audit-product.mjs';

test('product audit campaigns select existing, distinct suites', () => {
    const files = new Set(readdirSync(new URL('.', import.meta.url)));
    for (const file of ['global-catalogue.test.mjs', 'planting-independence.test.cjs', 'allocate-planner.test.cjs', 'bed-succession-navigator.test.cjs']) {
        assert.ok(campaigns.B.includes(file), file);
    }
    const selected = Object.values(campaigns).flat();
    assert.equal(new Set(selected).size, selected.length);
    for (const group of Object.values(campaigns)) {
        assert.ok(group.length);
        for (const file of group) {
            assert.match(file, /\.test\.[cm]js$/);
            assert.ok(files.has(file), file);
        }
    }
});

test('audit evidence requires every selected file to run and pass without gaps', () => {
    const files = ['example.test.mjs'];
    const entry = { file: 'test/' + files[0], counts: { tests: 2, passed: 2 } };
    const check = (results, status = 'passed') => validateEvidence(files, { files: results, status });
    assert.deepEqual(check([entry]), { incomplete: [], passed: true });
    assert.equal(check([entry], 'failed').passed, false);
    for (const results of [[], [entry, entry], [{ ...entry, counts: { tests: 0, passed: 0 } }]]) {
        assert.deepEqual(check(results), { incomplete: files, passed: false });
    }
    for (const outcome of ['skipped', 'cancelled', 'todo', 'failed']) {
        const results = [{ ...entry, counts: { tests: 2, passed: 1, [outcome]: 1 } }];
        assert.deepEqual(check(results), { incomplete: files, passed: false });
    }
});
