const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'); // CHANGE
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-ui-messages.js'), 'utf8'); // CHANGE
/** Run the same presentation module in browser and phone-style global environments. */ // CHANGE
for (const browser of [true, false]) { // CHANGE
    test(`${browser ? 'desktop' : 'phone'} errors retain validation and distinguish unconfirmed changes`, () => { // CHANGE
        const context = browser ? { window: {} } : {}; vm.createContext(context); vm.runInContext(source, context); // CHANGE
        const format = (browser ? context.window : context).TrellisUIMessages.errorMessage; // CHANGE
        assert.equal(format(Error('Enter a quantity greater than zero.'), 'Save failed.'), 'Enter a quantity greater than zero.'); // CHANGE
        assert.equal(format(Error("Error invoking remote method 'save': Error: Your access was removed."), 'Save failed.'), 'Your access was removed.'); // CHANGE
        for (const code of ['PEER_PENDING', 'COORDINATOR_HANDOFF_PENDING']) assert.equal(format({ code, message: 'Coordinator epoch awaiting proof.' }), 'Confirmation pending. Check status before retrying.'); // CHANGE
        assert.equal(format({ code: 'JOURNAL_CONFLICT' }), 'This post changed elsewhere. Review the latest version.'); // CHANGE
        const error = Object.assign(Error('Accepted content hash mismatch.'), { code: 'CONTENT_CHECK_FAILED' }), original = error.message; // CHANGE
        assert.equal(format(error, 'Could not load this project.'), 'Could not load this project.'); assert.equal(error.message, original); assert.equal(error.code, 'CONTENT_CHECK_FAILED'); // CHANGE
        assert.equal(format(undefined), ''); assert.equal(format(Error('Unsupported garden storage protocol.')), 'Could not complete this action. Your changes have not been confirmed.'); // CHANGE
        assert.equal(format({ message: 'Cannot read properties of undefined (reading schema)' }, 'Could not load this project.'), 'Could not load this project.'); // CHANGE
        assert.equal(format('Saved on this device · confirmation pending.'), 'Saved on this device · confirmation pending.'); // CHANGE
    }); // CHANGE
} // CHANGE
