/** Qualification policy must reject incomplete or unexpectedly skipped Linux evidence. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const { verifyReport, linuxSkips, invitationName } = require('../scripts/check-linux-qualification.cjs'); // NEW
/** Build an isolated report fixture matching the existing runner's public output. */ // NEW
function report(group) { // NEW
    const passed = group === 'focused' ? 68 : 1; // NEW
    const tests = Array.from({ length: passed }, (_, index) => ({ name: group === 'focused' ? 'Focused check ' + index : invitationName, status: 'passed' })); // NEW
    if (group === 'focused') tests.push(...linuxSkips.map(name => ({ name, status: 'skipped' }))); // NEW
    return { status: 'passed', counts: { tests: tests.length, passed, failed: 0, skipped: tests.length - passed, cancelled: 0, todo: 0 }, files: [{ tests }] }; // NEW
} // NEW
test('Linux acceptance records the six existing platform skips and complete passing workload', () => { // NEW
    assert.deepEqual(verifyReport('focused', report('focused')).expectedSkips, linuxSkips); // NEW
    assert.equal(verifyReport('invitation', report('invitation')).accepted, true); // NEW
}); // NEW
test('unexpected skip names fail even when totals remain unchanged', () => { // NEW
    const input = report('focused'); input.files[0].tests.at(-1).name = 'Unexpected skipped workload'; // NEW
    assert.throws(() => verifyReport('focused', input), /Unexpected skipped tests/); // NEW
}); // NEW
test('missing results and forged passing totals cannot qualify', () => { // NEW
    const missing = report('focused'); missing.files[0].tests.pop(); // NEW
    assert.throws(() => verifyReport('focused', missing)); // NEW
    const failed = report('focused'); failed.files[0].tests[0].status = 'failed'; // NEW
    assert.throws(() => verifyReport('focused', failed), /Individual results/); // NEW
}); // NEW
test('native acceptance requires the one intended invitation test without skips', () => { // NEW
    const wrong = report('invitation'); wrong.files[0].tests[0].name = 'Unrelated native test'; // NEW
    assert.throws(() => verifyReport('invitation', wrong), /Wrong native smoke/); // NEW
    const skipped = report('invitation'); skipped.counts.skipped = 1; // NEW
    assert.throws(() => verifyReport('invitation', skipped), /Unexpected skip count/); // NEW
}); // NEW
test('failed and empty reports cannot qualify', () => { // NEW
    const failed = report('focused'); failed.status = 'failed'; // NEW
    assert.throws(() => verifyReport('focused', failed), /must pass/); // NEW
    assert.throws(() => verifyReport('focused', {})); // NEW
}); // NEW
