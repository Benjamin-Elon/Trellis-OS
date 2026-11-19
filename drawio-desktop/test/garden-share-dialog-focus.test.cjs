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
    const boundsStart = source.indexOf('    function cellBoundsInModel(cell)'); // NEW
    const boundsEnd = source.indexOf('    function zoomGardenToViewport(', boundsStart); // NEW
    const timers = [];
    const canvas = dom.window.document.getElementById('graph'), cells = new Map(), highlights = new Set(); // NEW
    const selection = [{ id: 'original-selection' }], modelListeners = new Set(); // NEW
    Object.defineProperties(canvas, { clientWidth: { value: 1000 }, clientHeight: { value: 600 } }); // NEW
    canvas.scrollLeft = 82; canvas.scrollTop = 91; // NEW
    const model = { // NEW
        getCell: id => cells.get(id), // NEW
        addListener(event, listener) { assert.equal(event, 'change'); modelListeners.add(listener); }, // NEW
        removeListener(listener) { modelListeners.delete(listener); } // NEW
    }; // NEW
    const view = { // NEW
        scale: 0.85, translate: { x: 18, y: 32 }, // NEW
        scaleAndTranslate(scale, x, y) { this.scale = scale; this.translate = { x, y }; }, // NEW
        getState(cell) { // NEW
            if (!cell.visible) return null; // NEW
            const { x, y, width, height } = cell; // NEW
            return { cell, x: (x + this.translate.x) * this.scale, y: (y + this.translate.y) * this.scale, width: width * this.scale, height: height * this.scale }; // NEW
        } // NEW
    }; // NEW
    const ui = { getCurrentFile() { return file; }, currentPage: {} }; // NEW
    dom.window.requestAnimationFrame = callback => { timers.push(callback); return callback; }; // NEW
    dom.window.cancelAnimationFrame = callback => { const index = timers.indexOf(callback); if (index >= 0) timers.splice(index, 1); }; // NEW
    const context = vm.createContext({
        ui, // CHANGE
        document: dom.window.document,
        graph: { container: canvas, view, getModel: () => model, getSelectionCells: () => selection }, // CHANGE
        mxUtils: { hasScrollbars: () => false }, // NEW
        mxCellHighlight: class { // NEW
            highlight(state) { if (this.state) highlights.delete(this.state.cell.id); this.state = state; if (state) highlights.add(state.cell.id); } // NEW
            destroy() { if (this.state) highlights.delete(this.state.cell.id); } // NEW
        }, // NEW
        mxRectangle: class { // NEW
            constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } // NEW
            add(rect) { // NEW
                const right = Math.max(this.x + this.width, rect.x + rect.width), bottom = Math.max(this.y + this.height, rect.y + rect.height); // NEW
                this.x = Math.min(this.x, rect.x); this.y = Math.min(this.y, rect.y); // NEW
                this.width = right - this.x; this.height = bottom - this.y; // NEW
            } // NEW
        }, // NEW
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
    vm.runInContext(source.slice(boundsStart, boundsEnd) + source.slice(eventStart, eventEnd) + source.slice(start, end), context); // CHANGE
    return {
        window: dom.window,
        document: dom.window.document,
        graph: canvas, selection, editorGraph: context.graph, highlights, ui, // CHANGE
        viewport() { return { scale: view.scale, x: view.translate.x, y: view.translate.y, left: canvas.scrollLeft, top: canvas.scrollTop }; }, // NEW
        removeArea(id) { cells.delete(id); for (const listener of modelListeners) listener(); }, // NEW
        getAreaState(id) { return view.getState(cells.get(id)); }, // NEW
        openShare(scopes = [{ id: 'bed-1', label: 'Garden bed' }], choices = { roles: ['visitor', 'gardener', 'coordinator'], wholeGarden: false }) { // CHANGE
            scopes.forEach((scope, index) => cells.set(scope.id, { id: scope.id, x: 2500 * index, y: 60, width: 130, height: 100, visible: true })); // NEW
            context.openShareInviteDialog(scopes, {}, choices); // CHANGE
        }, // CHANGE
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
    assert.equal(document.querySelector('select'), null); assert.equal(document.querySelector('input[type=checkbox]').disabled, true); // CHANGE
});

test('share initial focus follows queued editor focus restoration', (t) => {
    const fixture = createFixture(t);
    fixture.openShare();
    fixture.graph.focus();
    fixture.flushTimers();
    assert.equal(fixture.document.activeElement, fixture.document.querySelector('input[type=email]'));
});

test('enable-users setup also isolates input events and restores initial focus', (t) => {
    const reason = 'Enter an admin name.'; // NEW
    const fixture = createFixture(t, { enableUsers: () => ({ ok: false, reason }) }); // CHANGE
    fixture.openEnable();
    fixture.graph.focus();
    fixture.flushTimers();
    const name = fixture.document.querySelector('input[type=text]');
    assert.equal(fixture.document.activeElement, name);
    fixture.document.addEventListener('mousedown', (event) => event.preventDefault());
    const event = new fixture.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    name.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    [...fixture.document.querySelectorAll('button')].find(button => button.textContent === 'Enable').click(); // NEW
    const feedback = [...fixture.document.querySelectorAll('[role=dialog] div')].find(node => node.textContent === reason); // NEW
    assert.equal(feedback?.style.color, 'var(--trellis-red,#b91c1c)'); // NEW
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
    const original = fixture.viewport(); // NEW
    fixture.openShare(); // NEW
    fixture.document.querySelector('input[value=gardener]').click(); // NEW
    assert.deepEqual([...fixture.highlights], ['bed-1']); // NEW
    fixture.document.querySelector('input[type=email]').value = 'grower@example.com'; // NEW
    const send = Array.from(fixture.document.querySelectorAll('button')).find(button => button.textContent === 'Create invitation'); // NEW
    send.click(); send.click(); // NEW
    assert.equal(created.length, 1); // NEW
    assert.equal(created[0].email, 'grower@example.com'); // NEW
    assert.equal(delivered[0], result); // NEW
    assert.equal(send.isConnected, false); // NEW
    assert.deepEqual(fixture.viewport(), original); assert.equal(fixture.highlights.size, 0); // NEW
}); // NEW

test('invalid invitation input leaves Create invitation available for correction', (t) => { // NEW
    const reason = 'Enter a complete recipient email address.'; // NEW
    const attempts = [], delivered = []; // NEW
    const fixture = createFixture(t, { // CHANGE
        createPendingInvite({ email }) { attempts.push(email); return email === 'grower@example.com' ? { ok: true, email } : { ok: false, reason }; }, // NEW
        openInviteDelivery(invitation) { delivered.push(invitation.email); return { ok: true }; } // NEW
    }); // CHANGE
    fixture.openShare(); // NEW
    const email = fixture.document.querySelector('input[type=email]'); // NEW
    const send = Array.from(fixture.document.querySelectorAll('button')).find(button => button.textContent === 'Create invitation'); // NEW
    for (const value of ['', 'grower@']) { // NEW
        email.value = value; send.click(); // NEW
        const feedback = [...fixture.document.querySelectorAll('[role=status]')].find(node => node.textContent === reason); // NEW
        assert.equal(feedback?.style.color, 'var(--trellis-red,#b91c1c)'); // NEW
        assert.equal(send.disabled, false); // NEW
        assert.equal(send.isConnected, true); // NEW
    } // NEW
    email.value = 'grower@example.com'; send.click(); // NEW
    assert.deepEqual(attempts, ['', 'grower@', 'grower@example.com']); // NEW
    assert.deepEqual(delivered, ['grower@example.com']); // NEW
    assert.equal(send.isConnected, false); // NEW
}); // NEW

test('invitation identifies its project and selected areas with labeled canonical roles', t => { // CHANGE
    const fixture = createFixture(t); fixture.openShare([{ id: 'bed-1', label: 'North bed' }, { id: 'board-1', label: 'Harvest board' }]); // CHANGE
    const dialog = fixture.document.querySelector('[role=dialog]'); // CHANGE
    assert.equal(dialog.getAttribute('aria-label'), 'Invite to garden project');
    assert.equal(dialog.dataset.quickstartForm, 'share-invite'); // NEW
    assert.equal(dialog.querySelector('[data-trellis-quickstart="share-role"]'), dialog.querySelector('fieldset')); // NEW
    assert.equal(dialog.querySelector('[data-trellis-quickstart="share-submit"]').textContent, 'Create invitation'); // NEW // CHANGE
    assert.equal(dialog.getAttribute('aria-modal'), 'true'); // CHANGE
    assert.match(dialog.textContent, /Garden project: Benny’s Garden/); // CHANGE
    assert.doesNotMatch(dialog.textContent, /Approved devices receive the whole garden project/); // CHANGE
    assert.match(dialog.textContent, /VisitorView the garden project\./); // CHANGE
    assert.match(dialog.textContent, /Next, Trellis prepares an email draft for you to review and send/); // CHANGE
    assert.equal(fixture.document.querySelector('input[type=email]').labels[0].firstChild.textContent, 'Recipient email'); // CHANGE
    assert.deepEqual([...dialog.querySelectorAll('input[type=radio]')].map(input => input.value), ['visitor', 'gardener', 'coordinator']); // CHANGE
    assert.equal(dialog.querySelector('input:checked').value, 'visitor'); // CHANGE
    assert.equal(dialog.querySelector('fieldset legend').textContent, 'Access role'); // CHANGE
    const northBed = dialog.querySelector('button[aria-label="Focus North bed on canvas"]'); // NEW
    assert.ok(northBed.closest('[hidden]')); // NEW
    dialog.querySelector('input[value=gardener]').click(); // NEW
    assert.equal(northBed.closest('[hidden]'), null); // NEW
    assert.equal(dialog.querySelector('button[aria-label="Focus Harvest board on canvas"]').hidden, false); // NEW
}); // CHANGE

test('Visitor preserves the canvas while both editing roles preview the captured areas', t => { // NEW
    const fixture = createFixture(t), { document, highlights, editorGraph, selection } = fixture; // NEW
    const original = fixture.viewport(); // NEW
    fixture.graph.focus(); // NEW
    fixture.openShare([{ id: 'bed-1', label: 'North bed' }, { id: 'board-1', label: 'Harvest board' }]); // NEW
    fixture.flushTimers(); // NEW
    assert.deepEqual(fixture.viewport(), original); assert.equal(highlights.size, 0); // NEW
    document.querySelector('input[value=gardener]').click(); // NEW
    const overview = fixture.viewport(); // NEW
    const assertOverview = () => { // NEW
        const actual = fixture.viewport(); // NEW
        for (const key of Object.keys(overview)) assert.ok(Math.abs(actual[key] - overview[key]) < 1e-8, key + ' should match the overview'); // NEW
    }; // NEW
    assert.ok(overview.scale < 0.4); // NEW
    assert.deepEqual([...highlights], ['bed-1', 'board-1']); // NEW
    for (const id of highlights) { // NEW
        const state = fixture.getAreaState(id); // NEW
        assert.ok(state.x - overview.left >= 0 && state.x - overview.left + state.width <= 640); // NEW
    } // NEW
    const boardButton = document.querySelector('button[aria-label="Focus Harvest board on canvas"]'); // NEW
    boardButton.click(); // NEW
    assert.equal(boardButton.getAttribute('aria-pressed'), 'true'); // NEW
    assert.equal(fixture.viewport().scale, 1); // NEW
    document.querySelector('input[value=coordinator]').click(); // NEW
    assertOverview(); // NEW
    boardButton.click(); // NEW
    [...document.querySelectorAll('button')].find(button => button.textContent === 'Show all').click(); // NEW
    assertOverview(); // NEW
    document.querySelector('input[value=visitor]').click(); // NEW
    assert.deepEqual(fixture.viewport(), original); assert.equal(highlights.size, 0); // NEW
    document.querySelector('input[value=coordinator]').click(); // NEW
    assertOverview(); // NEW
    assert.deepEqual([...highlights], ['bed-1', 'board-1']); // NEW
    assert.strictEqual(editorGraph.getSelectionCells(), selection); // NEW
    assert.deepEqual(selection.map(cell => cell.id), ['original-selection']); // NEW
    [...document.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // NEW
    assert.deepEqual(fixture.viewport(), original); assert.equal(highlights.size, 0); // NEW
    assert.equal(document.activeElement, fixture.graph); // NEW
}); // NEW

test('an area removed during preview stays listed and the original IDs are revalidated', t => { // NEW
    const requests = [], fixture = createFixture(t, { createPendingInvite(request) { requests.push(request); return { ok: false, reason: 'One or more selected areas are no longer available.' }; } }); // NEW
    fixture.openShare([{ id: 'bed-1', label: 'North bed' }, { id: 'board-1', label: 'Harvest board' }]); // NEW
    fixture.flushTimers(); // NEW
    const { document, highlights } = fixture; // NEW
    document.querySelector('input[value=coordinator]').click(); // NEW
    document.querySelector('button[aria-label="Focus Harvest board on canvas"]').focus(); // NEW
    fixture.removeArea('board-1'); fixture.flushTimers(); // NEW
    assert.deepEqual([...highlights], ['bed-1']); // NEW
    assert.match(document.querySelector('[role=dialog]').textContent, /Harvest board · Unavailable in this view/); // NEW
    assert.equal(document.querySelector('button[aria-label="Focus Harvest board on canvas"]').hidden, true); // NEW
    assert.equal(document.activeElement.textContent, 'Show all'); // NEW
    [...document.querySelectorAll('button')].find(button => button.textContent === 'Create invitation').click(); // NEW
    assert.deepEqual(Array.from(requests[0].scopeCellIds), ['bed-1', 'board-1']); // NEW
    assert.match(document.querySelector('.trellis-invitation-body').textContent, /selected areas are no longer available/); // NEW
}); // NEW

test('closing after a page change clears outlines without restoring the other page viewport', t => { // NEW
    const fixture = createFixture(t), { document, editorGraph, highlights, ui } = fixture; // NEW
    fixture.openShare(); // NEW
    document.querySelector('input[value=gardener]').click(); // NEW
    assert.deepEqual([...highlights], ['bed-1']); // NEW
    ui.currentPage = {}; editorGraph.view.scaleAndTranslate(0.55, 90, 92); // NEW
    const otherPage = fixture.viewport(); // NEW
    [...document.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // NEW
    assert.deepEqual(fixture.viewport(), otherPage); assert.equal(highlights.size, 0); // NEW
}); // NEW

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
    [...buttons].find(button => button.textContent === 'Cancel').click(); assert.equal(fixture.document.activeElement, fixture.graph); // CHANGE
}); // CHANGE

test('unavailable delivery retains one saved invitation and provides recovery', t => { // CHANGE
    let created = 0; const fixture = createFixture(t, { createPendingInvite() { created++; return { ok: true }; } }); // CHANGE
    const original = fixture.viewport(); fixture.openShare(); // NEW
    fixture.document.querySelector('input[value=coordinator]').click(); // NEW
    const send = [...fixture.document.querySelectorAll('button')].find(button => button.textContent === 'Create invitation'); send.click(); send.click(); // CHANGE
    assert.equal(created, 1); assert.equal(send.disabled, true); // CHANGE
    const feedback = [...fixture.document.querySelectorAll('[role=status]')].find(node => node.textContent.startsWith('Invitation saved.')); // NEW
    assert.match(feedback?.textContent, /Invitation saved.*Use Resend in People & Access/); // CHANGE
    assert.equal(feedback.style.color, 'var(--trellis-red,#b91c1c)'); // NEW
    assert.deepEqual(fixture.viewport(), original); assert.equal(fixture.highlights.size, 0); // NEW
    fixture.graph.focus(); assert.equal(fixture.document.activeElement.textContent, 'Cancel'); // CHANGE
}); // CHANGE

test('coordination opt-in follows the selected role and scope', t => { // CHANGE
    const submitted = []; // CHANGE
    const fixture = createFixture(t, { createPendingInvite(options) { submitted.push(options); return { ok: false, reason: 'Try again.' }; } }); // CHANGE
    fixture.openShare([{ id: 'garden', label: 'West garden' }, { id: 'bed', label: 'East bed' }], { roles: ['visitor', 'gardener', 'coordinator'], wholeGarden: true, allowCoordination: true }); // CHANGE
    const { document, window } = fixture, checkbox = document.querySelector('input[type=checkbox]'); // CHANGE
    const label = checkbox.closest('label'); // CHANGE
    const send = [...document.querySelectorAll('button')].find(button => button.textContent === 'Create invitation'); // CHANGE
    assert.equal(window.getComputedStyle(label).display, 'none'); // CHANGE
    assert.equal(checkbox.disabled, true); // CHANGE
    document.querySelector('input[value=gardener]').click(); // CHANGE
    assert.equal(window.getComputedStyle(label).display, 'block'); // CHANGE
    assert.equal(checkbox.disabled, false); assert.equal(checkbox.checked, false); // CHANGE
    checkbox.click(); // CHANGE
    send.click(); // CHANGE
    assert.equal(submitted[0].coordinateCollaboration, true); // CHANGE
    document.querySelector('input[value=coordinator]').click(); // CHANGE
    assert.equal(window.getComputedStyle(label).display, 'block'); // CHANGE
    assert.equal(checkbox.disabled, true); assert.equal(checkbox.checked, true); // CHANGE
    checkbox.click(); // CHANGE
    assert.equal(checkbox.checked, true); // CHANGE
    assert.match(label.nextElementSibling.textContent, /coordinate the whole garden project/); // CHANGE
    send.click(); // CHANGE
    assert.equal(submitted[1].preset, 'coordinator'); // CHANGE
    assert.equal(Object.hasOwn(submitted[1], 'coordinateCollaboration'), false); // CHANGE
    document.querySelector('input[value=gardener]').click(); // CHANGE
    assert.equal(checkbox.disabled, false); assert.equal(checkbox.checked, false); // CHANGE
    checkbox.click(); // CHANGE
    document.querySelector('input[value=visitor]').click(); // CHANGE
    assert.equal(window.getComputedStyle(label).display, 'none'); // CHANGE
    assert.equal(checkbox.disabled, true); assert.equal(checkbox.checked, false); // CHANGE
}); // CHANGE

test('bed-only Coordinators see the scope limit and the dialog offers only permitted roles', t => { // CHANGE
    const bed = createFixture(t); bed.openShare(); // CHANGE
    bed.document.querySelector('input[value=coordinator]').click(); // CHANGE
    const label = bed.document.querySelector('input[type=checkbox]').closest('label'); // CHANGE
    assert.equal(bed.window.getComputedStyle(label).display, 'none'); // CHANGE
    assert.equal(label.parentElement.hidden, false); // CHANGE
    assert.match(label.nextElementSibling.textContent, /requires a grant on a whole garden/); // CHANGE
    const restricted = createFixture(t); restricted.openShare(undefined, { roles: ['visitor'], wholeGarden: true }); // CHANGE
    assert.deepEqual([...restricted.document.querySelectorAll('input[type=radio]')].map(input => input.value), ['visitor']); // CHANGE
}); // CHANGE
