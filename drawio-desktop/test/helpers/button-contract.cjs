/** Assert production controls opt into the shared contract or a documented special geometry. */ // NEW
const assert = require('node:assert/strict'); // NEW
const exceptions = new Set(['avatar', 'chart', 'disclosure', 'drag-handle', 'help', 'picker', 'status', 'tab']); // NEW
function assertButtonContract(root) { // NEW
    for (const button of root.querySelectorAll('button,input[type="button"],input[type="submit"]')) { // NEW
        const exception = button.dataset.trellisButtonException; // NEW
        if (exception) { assert.ok(exceptions.has(exception), 'Unknown button exception: ' + exception); continue; } // NEW
        const variant = button.dataset.trellisButtonVariant; // NEW
        assert.ok(['open', 'add', 'close', 'danger', 'neutral', 'mode'].includes(variant), 'Missing semantic variant: ' + (button.getAttribute('aria-label') || button.textContent)); // NEW
        assert.ok(button.classList.contains('trellis-button') && button.classList.contains('trellis-button-' + variant), 'Missing shared button classes: ' + button.textContent); // NEW
    } // NEW
} // NEW
module.exports = { assertButtonContract, exceptions }; // NEW
