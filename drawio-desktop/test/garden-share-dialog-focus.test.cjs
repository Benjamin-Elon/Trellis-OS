const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dashboardPath = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js');

/** Execute the production dialog builders without starting the rest of the dashboard. */
function createFixture(t, users = {}, file = { __trellisDisplayName: "Benny’s Garden", getTitle() { return "garden.drawio"; } }) { // CHANGE: exercise the production invitation-to-delivery handoff.
    const dom = new JSDOM('<!doctype html><body><div id="graph" tabindex="0"></div></body>');
    t.after(() => dom.window.close());
    const source = fs.readFileSync(dashboardPath, 'utf8');
    const start = source.indexOf('    function closeShareDialog(dialog,'); // CHANGE
    const end = source.indexOf('    async function openShareGardenCanvasDialog()', start);
    assert.ok(start >= 0 && end > start, 'Production share dialog builders must exist');
    const eventStart = source.indexOf('    function stopToolbarNativeControlEvent(evt)');
    const eventEnd = source.indexOf('    function taskManagerApi()', eventStart);
    const timers = [];
    const context = vm.createContext({
        ui: { getCurrentFile() { return file; } }, // CHANGE: production project display name.
        document: dom.window.document,
        graph: dom.window.document.getElementById('graph'), // CHANGE: production Create invitation also reads the optional Quickstart context.
        window: dom.window,
        TRELLIS_DIALOG_Z: 2000000000,
        setTimeout(callback) { timers.push(callback); },
        trellisUsersApi() { return users; }, // CHANGE
        createToolbarButton(label) {
            const button = dom.window.document.createElement('button');
            button.textContent = label;
            return button;
        },
        openShareGardenCanvasDialog() {}
    });
    vm.runInContext(source.slice(eventStart, eventEnd) + source.slice(start, end), context);
    return {
        window: dom.window,
        document: dom.window.document,
        graph: dom.window.document.getElementById('graph'),
        openShare(scopes = [{ id: 'bed-1', label: 'Garden bed' }]) { context.openShareInviteDialog(scopes, {}); }, // CHANGE
        openEnable() { context.openEnableUsersForShareDialog(); },
        flushTimers() { while (timers.length) timers.shift()(); }
    };
}

test('share fields keep native pointer and keyboard behavior away from editor handlers', (t) => {
    const fixture = createFixture(t);
    const { document, window, graph } = fixture;
    fixture.openShare();
    const email = document.querySelector('input[type=email]');
    let editorEvents = 0;
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'dblclick', 'keydown', 'keypress', 'keyup']) {
        document.addEventListener(type, (event) => {
            editorEvents++;
            event.preventDefault();
            graph.focus();
        });
        email.focus();
        const event = new window.Event(type, { bubbles: true, cancelable: true });
        email.dispatchEvent(event);
        assert.equal(event.defaultPrevented, false, type + ' must preserve native input defaults');
        assert.equal(document.activeElement, email, type + ' must not return focus to the graph');
    }
    assert.equal(editorEvents, 0);
    const gardener = document.querySelector('input[value=gardener]'); // CHANGE
    gardener.click(); // CHANGE
    assert.equal(gardener.checked, true, 'Radio cards retain native selection'); // CHANGE
    assert.equal(document.querySelectorAll('input:checked').length, 1); // CHANGE
    assert.equal(document.querySelector('input[type=checkbox], select'), null); // CHANGE
});

test('share initial focus follows queued editor focus restoration', (t) => {
    const fixture = createFixture(t);
    fixture.openShare();
    fixture.graph.focus();
    fixture.flushTimers();
    assert.equal(fixture.document.activeElement, fixture.document.querySelector('input[type=email]'));
});

test('enable-users setup also isolates input events and restores initial focus', (t) => {
    const fixture = createFixture(t);
    fixture.openEnable();
    fixture.graph.focus();
    fixture.flushTimers();
    const name = fixture.document.querySelector('input[type=text]');
    assert.equal(fixture.document.activeElement, name);
    fixture.document.addEventListener('mousedown', (event) => event.preventDefault());
    const event = new fixture.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    name.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
});

test('Escape closes share and cancelled dialogs cannot steal focus later', (t) => {
    const fixture = createFixture(t);
    fixture.openShare();
    const email = fixture.document.querySelector('input[type=email]');
    let editorEscapes = 0;
    fixture.document.addEventListener('keydown', () => editorEscapes++);
    email.dispatchEvent(new fixture.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(email.isConnected, false);
    assert.equal(editorEscapes, 0);
    fixture.graph.focus();
    fixture.flushTimers();
    assert.equal(fixture.document.activeElement, fixture.graph);

    fixture.openEnable();
    const cancel = Array.from(fixture.document.querySelectorAll('button')).find((button) => button.textContent === 'Cancel');
    cancel.click();
    fixture.flushTimers();
    assert.equal(fixture.document.activeElement, fixture.graph);
});

test('Create invitation hands one saved invite to the retained delivery view', (t) => { // NEW
    const result = { ok: true, invite: { id: 'invite-1' }, code: 'ORIGINAL', emailDraft: { body: 'Invitation' } }; // NEW
    const created = [], delivered = []; // NEW
    const fixture = createFixture(t, { // NEW
        createPendingInvite(options) { created.push(options); return result; }, // NEW
        openInviteDelivery(invite) { delivered.push(invite); return { ok: true }; } // NEW
    }); // NEW
    fixture.openShare(); // NEW
    fixture.document.querySelector('input[type=email]').value = 'grower@example.com'; // NEW
    const send = Array.from(fixture.document.querySelectorAll('button')).find(button => button.textContent === 'Create invitation'); // NEW
    send.click(); send.click(); // NEW
    assert.equal(created.length, 1); // NEW
    assert.equal(created[0].email, 'grower@example.com'); // NEW
    assert.equal(delivered[0], result); // NEW
    assert.equal(send.isConnected, false); // NEW
}); // NEW

test('invalid invitation input leaves Create invitation available for correction', (t) => { // NEW
    const fixture = createFixture(t, { createPendingInvite() { return { ok: false, reason: 'Enter a complete recipient email address.' }; } }); // NEW
    fixture.openShare(); // NEW
    const send = Array.from(fixture.document.querySelectorAll('button')).find(button => button.textContent === 'Create invitation'); // NEW
    send.click(); // NEW
    assert.equal(send.disabled, false); // NEW
    assert.equal(send.isConnected, true); // NEW
    assert.match(fixture.document.body.textContent, /complete recipient email/); // NEW
}); // NEW

test('invitation identifies its project and selected areas with labeled canonical roles', t => { // CHANGE
    const fixture = createFixture(t); fixture.openShare([{ id: 'bed-1', label: 'North bed' }, { id: 'board-1', label: 'Harvest board' }]); // CHANGE
    const dialog = fixture.document.querySelector('[role=dialog]'); // CHANGE
    assert.equal(dialog.getAttribute('aria-label'), 'Invite to garden project'); // CHANGE
    assert.equal(dialog.getAttribute('aria-modal'), 'true'); // CHANGE
    assert.match(dialog.textContent, /Garden project: Benny’s Garden/); // CHANGE
    assert.match(dialog.textContent, /Selected areas: North bed, Harvest board/); // CHANGE
    assert.match(dialog.textContent, /Approved devices receive the whole garden project/); // CHANGE
    assert.match(dialog.textContent, /Editing permissions apply to the selected areas/); // CHANGE
    assert.match(dialog.textContent, /Next, Trellis prepares an email draft for you to review and send/); // CHANGE
    assert.equal(fixture.document.querySelector('input[type=email]').labels[0].firstChild.textContent, 'Recipient email'); // CHANGE
    assert.deepEqual([...dialog.querySelectorAll('input[type=radio]')].map(input => input.value), ['visitor', 'gardener', 'coordinator']); // CHANGE
    assert.equal(dialog.querySelector('input:checked').value, 'visitor'); // CHANGE
    assert.equal(dialog.querySelector('fieldset legend').textContent, 'Access role'); // CHANGE
}); // CHANGE

test('project identity falls back to filename without rendering names as HTML', t => { // CHANGE
    const fixture = createFixture(t, {}, { getTitle() { return '<Garden>.drawio'; } }); fixture.openShare(); // CHANGE
    assert.match(fixture.document.body.textContent, /Garden project: <Garden>\.drawio/); // CHANGE
    assert.equal(fixture.document.querySelector('garden'), null); // CHANGE
}); // CHANGE

for (const preset of ['visitor', 'gardener', 'coordinator']) test('invitation submits only the canonical ' + preset + ' role and original selected areas', t => { // CHANGE
    const created = []; const fixture = createFixture(t, { createPendingInvite(options) { created.push(options); return { ok: false, reason: 'Permission changed.' }; } }); // CHANGE
    fixture.openShare(); fixture.document.querySelector('input[type=email]').value = 'recipient@example.com'; fixture.document.querySelector('input[value=' + preset + ']').click(); // CHANGE
    [...fixture.document.querySelectorAll('button')].find(button => button.textContent === 'Create invitation').click(); // CHANGE
    assert.equal(created.length, 1); assert.equal(created[0].preset, preset); assert.equal(Object.hasOwn(created[0], 'capabilities'), false); // CHANGE
    assert.deepEqual(Array.from(created[0].scopeCellIds), ['bed-1']); // CHANGE
    assert.equal(fixture.document.querySelector('input[type=email]').value, 'recipient@example.com'); assert.equal(fixture.document.querySelector('input:checked').value, preset); // CHANGE
    assert.match(fixture.document.body.textContent, /Permission changed/); // CHANGE
}); // CHANGE

test('Tab wraps inside the dialog and cancellation restores its opener', t => { // CHANGE
    const fixture = createFixture(t); fixture.graph.focus(); fixture.openShare(); fixture.flushTimers(); // CHANGE
    const email = fixture.document.querySelector('input[type=email]'), buttons = fixture.document.querySelectorAll('button'), last = buttons[buttons.length - 1]; // CHANGE
    email.dispatchEvent(new fixture.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })); assert.equal(fixture.document.activeElement, last); // CHANGE
    last.dispatchEvent(new fixture.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.equal(fixture.document.activeElement, email); // CHANGE
    fixture.graph.focus(); assert.equal(fixture.document.activeElement, email); // CHANGE
    buttons[0].click(); assert.equal(fixture.document.activeElement, fixture.graph); // CHANGE
}); // CHANGE

test('unavailable delivery retains one saved invitation and provides recovery', t => { // CHANGE
    let created = 0; const fixture = createFixture(t, { createPendingInvite() { created++; return { ok: true }; } }); fixture.openShare(); // CHANGE
    const send = [...fixture.document.querySelectorAll('button')].find(button => button.textContent === 'Create invitation'); send.click(); send.click(); // CHANGE
    assert.equal(created, 1); assert.equal(send.disabled, true); // CHANGE
    assert.match(fixture.document.body.textContent, /Invitation saved.*Use Resend in People & Access/); // CHANGE
    fixture.graph.focus(); assert.equal(fixture.document.activeElement.textContent, 'Cancel'); // CHANGE
}); // CHANGE
