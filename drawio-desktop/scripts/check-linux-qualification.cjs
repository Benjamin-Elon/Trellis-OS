/** Validate focused Ubuntu evidence; expected platform skips remain explicit acceptance gaps. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const linuxSkips = Object.freeze([ // NEW: these existing fixtures exercise Windows login APIs or mock a tray without Linux DBus.
    'tray Open action never interprets Electron MenuItem as a diagram filename', // NEW
    'unsupported sign-in registration is reported without persisting a success flag', // NEW
    'a native menu failure disposes the partial tray and its status subscription', // NEW
    'tray disposal destroys the native icon despite unsubscribe failure and suppresses late callbacks', // NEW
    'native destruction can retry without repeating unsubscribe or reviving callbacks', // NEW
    'partial tray initialization preserves its original error when cleanup also fails', // NEW
]); // NEW
const invitationName = 'cold and running production editors review invitation files without replacing documents'; // NEW
/** Reject missing, skipped, incomplete, or unexpectedly changed workloads, even when the child exited zero. */ // NEW
function verifyReport(group, report) { // NEW
    assert.ok(['focused', 'invitation'].includes(group), 'Unknown Linux qualification group'); // NEW
    assert.equal(report.status, 'passed', 'Test report must pass'); // NEW
    const counts = report.counts, tests = report.files.flatMap(file => file.tests); // NEW
    for (const name of ['failed', 'cancelled', 'todo']) assert.equal(counts[name], 0, name + ' tests are not accepted'); // NEW
    const expectedSkips = group === 'focused' ? linuxSkips : []; // NEW
    assert.equal(counts.tests, group === 'focused' ? 74 : 1, 'Unexpected or missing tests'); // NEW
    assert.equal(counts.passed, group === 'focused' ? 68 : 1, 'Unexpected passing test count'); // NEW
    assert.equal(counts.skipped, expectedSkips.length, 'Unexpected skip count'); // NEW
    assert.deepEqual(tests.filter(test => test.status === 'skipped').map(test => test.name).sort(), [...expectedSkips].sort(), 'Unexpected skipped tests'); // NEW
    assert.equal(tests.length, counts.tests, 'Every counted test needs an individual result'); // NEW
    assert.equal(tests.filter(test => test.status === 'passed').length, counts.passed, 'Individual results must match passing totals'); // NEW
    if (group === 'invitation') assert.equal(tests[0].name, invitationName, 'Wrong native smoke test'); // NEW
    return { group, accepted: true, counts, expectedSkips, limitations: ['Focused source checks do not qualify installed packages, native tray behavior, or the full release.'] }; // NEW
} // NEW
if (require.main === module) { // NEW
    const [group, filename] = process.argv.slice(2); // NEW
    const resultFile = path.join(path.dirname(filename), 'acceptance.json'); // NEW
    fs.mkdirSync(path.dirname(resultFile), { recursive: true }); // NEW: retain a failed acceptance result when setup never produced a report.
    try { // NEW
        const result = verifyReport(group, JSON.parse(fs.readFileSync(filename, 'utf8'))); // NEW
        fs.writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result)); // NEW
    } catch (error) { // NEW
        fs.writeFileSync(resultFile, JSON.stringify({ group, accepted: false, error: error.message }, null, 2) + '\n'); // NEW
        console.error(error); process.exitCode = 1; // NEW
    } // NEW
} // NEW
module.exports = { verifyReport, linuxSkips, invitationName }; // NEW
