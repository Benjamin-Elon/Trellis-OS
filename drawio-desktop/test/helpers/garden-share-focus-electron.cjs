// NEW: Run with Electron to verify browser-default focus and typing in production share fields.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');
const profile = path.join(app.getPath('temp'), 'trellis-share-focus-' + process.pid);
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);

/** Click through Chromium rather than dispatching synthetic DOM events. */
async function click(window, selector) {
    const point = await window.webContents.executeJavaScript(`(() => {
        const target = document.querySelector(${JSON.stringify(selector)}); target.scrollIntoView({ block: 'center' }); // CHANGE: expanded help can move controls outside the scroll viewport.
        const rect = target.getBoundingClientRect(); // CHANGE
        return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`);
    window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
    window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
    await new Promise(resolve => setTimeout(resolve, 50)); // NEW: native input is queued separately from executeJavaScript.
}

/** Wait for the hidden Electron window and the renderer to both finish resizing. */ // NEW
async function waitForLayout(window, expression) { // NEW
    const deadline = Date.now() + 5000; // NEW
    while (Date.now() < deadline) { // NEW
        if (await window.webContents.executeJavaScript(expression)) return; // NEW
        await new Promise(resolve => setTimeout(resolve, 40)); // NEW
    } // NEW
    assert.fail('Timed out waiting for layout: ' + expression); // NEW
} // NEW

/** Exercise the production color palette without depending on OS input delivery. */ // NEW
async function verifyWarningColors(window, webapp) { // NEW
    const pluginPath = name => path.join(webapp, 'plugins/garden_planner_plugins', name); // NEW
    const theme = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(pluginPath('Trellis_UI_Cleanup.js'), 'utf8')).split('Draw.loadPlugin(')[0]; // NEW: use the production palette without launching the dashboard.
    await window.webContents.executeJavaScript(theme + '\nvoid 0;'); // NEW
    const irrigation = fs.readFileSync(pluginPath('Garden_Irrigation_Planner.js'), 'utf8'); // NEW
    const equipment = fs.readFileSync(pluginPath('Garden_Equipment.js'), 'utf8'); // NEW
    const warningStart = irrigation.indexOf('    function hudWarning('), warningEnd = irrigation.indexOf('    function hudActions(', warningStart); // NEW
    const badgeStyle = equipment.match(/^\.trellis-eq-badge\.warn \{[^\n]+\}/m)?.[0]; // NEW
    assert.ok(warningStart >= 0 && warningEnd > warningStart && badgeStyle); // NEW
    const colors = await window.webContents.executeJavaScript(`(() => { // NEW
        ${irrigation.slice(warningStart, warningEnd)}
        const panel = document.querySelector('.trellis-invitation-body');
        const error = panel.querySelector(':scope > [role=status]');
        const guidance = [...panel.children].find(node => node.textContent.startsWith('Next, Trellis prepares'));
        const sample = document.createElement('section'), badge = document.createElement('span'), styles = document.createElement('style');
        sample.className = 'trellis-surfaces'; sample.hidden = true; badge.className = 'trellis-eq-badge warn'; styles.textContent = ${JSON.stringify(badgeStyle)};
        const warning = hudWarning('Connected parts are included, but hydraulic checks are incomplete.');
        sample.append(styles, warning, badge); document.body.append(sample);
        [...document.querySelectorAll('button')].find(button => button.textContent === 'Create invitation').click();
        const snapshots = [false, true].map(night => {
            Trellis.ui.dialogTheme.setNightMode(night);
            return { message: error.textContent, error: getComputedStyle(error).color, warning: getComputedStyle(warning).color, badge: getComputedStyle(badge).color, guidance: getComputedStyle(guidance).color, ordinary: getComputedStyle(panel).color };
        });
        Trellis.ui.dialogTheme.setNightMode(false); sample.remove();
        [...panel.parentElement.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click();
        return snapshots;
    })()`); // NEW
    for (const [index, expected] of [['rgb(185, 28, 28)', 'rgb(133, 77, 14)'], ['rgb(252, 165, 165)', 'rgb(253, 230, 138)']].entries()) { // NEW
        assert.equal(colors[index].message, 'Enter a complete recipient email address.'); // NEW
        assert.deepEqual([colors[index].error, colors[index].warning, colors[index].badge], [expected[0], expected[1], expected[1]]); // NEW
        assert.equal(colors[index].guidance, colors[index].ordinary); // NEW
    } // NEW
} // NEW

/** Run the same saved-invitation delivery view in both Electron scenarios. */ // NEW
async function openDeliveryFixture(window, webapp) { // NEW
    const usersSource = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js'), 'utf8'); // NEW
    const deliveryStart = usersSource.indexOf('    /** Explain browser-profile and mail-handler failures'); // NEW
    const deliveryEnd = usersSource.indexOf('    function currentFileEditable(', deliveryStart); // CHANGE: delivery now ends before classified project-access handling.
    const shellStart = usersSource.indexOf('    function makeAccessDialogShell('); // NEW
    const shellEnd = usersSource.indexOf('    function openAccessRequestDialog(', shellStart); // NEW
    const buttonStart = usersSource.indexOf('    function makeButton('); // NEW
    const buttonEnd = usersSource.indexOf('    function makeInput(', buttonStart); // NEW
    assert.ok(deliveryStart >= 0 && deliveryEnd > deliveryStart && shellStart >= 0 && shellEnd > shellStart && buttonStart >= 0 && buttonEnd > buttonStart); // NEW
    await window.webContents.executeJavaScript(` // NEW
        const USERS_UI_LAYER_Z = 2000000000; // NEW
        function applyUsersButtonStyle() {} // NEW
        ${usersSource.slice(buttonStart, buttonEnd)}
        ${usersSource.slice(shellStart, shellEnd)}
        ${usersSource.slice(deliveryStart, deliveryEnd)}
        window.launches = 0; window.preparations = 0; window.editorEvents = 0; // CHANGE: isolate delivery from keyup after the invitation dialog closes.
        window.Trellis ||= {}; window.Trellis.sharing = { async prepareInvite(result) { window.preparations++; return { ...result.emailDraft, body: 'You have been invited to a shared garden.\\n\\nTRELLIS INVITE\\nComplete setup block: jalapeño 🌱\\nEND INVITE' }; } }; // CHANGE
        window.trellisShare = { async openEmailDraft() { return ++window.launches > 1 ? { ok: true } : { ok: false, reason: 'Your mail app could not be opened. See Email didn’t open? or use Copy Invitation.' }; } }; // CHANGE
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(value) { window.copiedInvitation = value; } } }); // NEW
        openInviteDelivery({ ok: true, invite: { id: 'original-invite' }, code: 'ORIGINAL', emailDraft: { to: 'grower@example.com', subject: 'Garden invitation', body: 'Base message' } }); // NEW
        document.getElementById('graph').focus(); // NEW
        void 0; // NEW
    `); // NEW
} // NEW

/** Failed draft launch and successful retry must paint the same status region differently. */ // NEW
async function verifyRetryColors(window) { // NEW
    const retryColors = await window.webContents.executeJavaScript(`(async () => { // NEW
        const dialog = document.querySelector('.trellis-invite-delivery-dialog');
        const retry = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Open email draft');
        const status = dialog.querySelector('[role=status]');
        const ordinary = getComputedStyle(status.parentElement).color;
        retry.click(); await new Promise(resolve => setTimeout(resolve, 0));
        const failed = { text: status.textContent, color: getComputedStyle(status).color };
        retry.click(); await new Promise(resolve => setTimeout(resolve, 0));
        return { failed, recovered: { text: status.textContent, color: getComputedStyle(status).color }, ordinary };
    })()`); // NEW
    assert.match(retryColors.failed.text, /could not be opened/); assert.equal(retryColors.failed.color, 'rgb(185, 28, 28)'); // NEW
    assert.match(retryColors.recovered.text, /handed to your mail app/); assert.equal(retryColors.recovered.color, retryColors.ordinary); // NEW
} // NEW

app.whenReady().then(async () => {
    const window = new BrowserWindow({ show: false, width: 1000, height: 750, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE: match the existing restricted-environment Electron fixtures.
    window.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // NEW
    try {
        await window.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><body><div id="graph" tabindex="0" style="position:fixed;inset:28px 24px 12px;overflow:auto;"></div></body>')); // CHANGE: exercise the measured canvas, including scrollbar panning.
        const webapp = path.join(__dirname, '../../drawio/src/main/webapp'); // NEW
        await window.webContents.executeJavaScript('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await window.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8') + '\nvoid 0;'); // NEW
        const source = fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Dashboard.js'), 'utf8'); // CHANGE
        const eventStart = source.indexOf('    function stopToolbarNativeControlEvent(evt)');
        const eventEnd = source.indexOf('    function taskManagerApi()', eventStart);
        const boundsStart = source.indexOf('    function cellBoundsInModel(cell)'); // NEW
        const boundsEnd = source.indexOf('    function zoomGardenToViewport(', boundsStart); // NEW
        const start = source.indexOf('    function closeShareDialog(dialog,'); // CHANGE
        const end = source.indexOf('    async function openShareGardenCanvasDialog()', start);
        await window.webContents.executeJavaScript(`try { // CHANGE
            const TRELLIS_DIALOG_Z = 2000000000;
            const file = { __trellisDisplayName: "Benny’s Backyard", getTitle() { return 'b2.drawio'; } }; // NEW
            const ui = { getCurrentFile() { return file; } }; // CHANGE
            window.graph = new mxGraph(document.getElementById('graph')); // NEW
            graph.isSpecialColor = () => false; // NEW: base mxGraph uses the draw.io renderer's color hook.
            graph.minimumGraphSize = new mxRectangle(0, 0, 12000, 12000); // NEW: leave room for the fixture's distant scopes at overview zoom.
            const model = graph.getModel(); // NEW
            const garden = graph.insertVertex(graph.getDefaultParent(), 'garden', 'Whole garden', 300, 250, 210, 120); // NEW
            const board = graph.insertVertex(graph.getDefaultParent(), 'board', 'Harvest board', 1600, 380, 160, 90); // NEW
            graph.setSelectionCell(garden); // NEW
            graph.view.scaleAndTranslate(0.85, 480, 280); graph.container.scrollLeft = 500; graph.container.scrollTop = 250; // NEW
            window.viewport = () => [graph.view.scale, graph.view.translate.x, graph.view.translate.y, graph.container.scrollLeft, graph.container.scrollTop]; // NEW
            const originalViewport = viewport(); // NEW
            function trellisUsersApi() { return { createPendingInvite: () => ({ ok: false, reason: 'Enter a complete recipient email address.' }) }; } // CHANGE: leave the dialog open for color and retry checks.
            function createToolbarButton(label, title) { const button = document.createElement('button'); button.textContent = label; button.title = title || label; return button; } // CHANGE
            function openShareGardenCanvasDialog() {}
            ${source.slice(boundsStart, boundsEnd)}
            ${source.slice(eventStart, eventEnd)}
            ${source.slice(start, end)}
            window.editorEvents = 0;
            ['mousedown', 'mouseup', 'click', 'keydown', 'keypress', 'keyup'].forEach(type => document.addEventListener(type, event => {
                window.editorEvents++;
                event.preventDefault();
                document.getElementById('graph').focus();
            }));
            openShareInviteDialog([{ id: 'garden', label: 'Whole garden' }, { id: 'board', label: 'Harvest board' }], {}, { roles: ['visitor', 'gardener', 'coordinator'], wholeGarden: true, allowCoordination: true }); // CHANGE
            window.previewLayout = function () { // NEW
                const canvas = graph.container, panel = document.querySelector('.trellis-garden-share-dialog > div'); // NEW
                const bounds = canvas.getBoundingClientRect(), box = panel.getBoundingClientRect(); // NEW
                const body = panel.querySelector('.trellis-invitation-body'); // NEW
                return { // NEW
                    canvas: { left: bounds.left, top: bounds.top, right: bounds.left + canvas.clientWidth, bottom: bounds.top + canvas.clientHeight, height: canvas.clientHeight }, // NEW
                    panel: { left: box.left, top: box.top, right: box.right, bottom: box.bottom, height: box.height }, // NEW
                    footerBottom: panel.lastElementChild.getBoundingClientRect().bottom, scrollable: body.scrollHeight > body.clientHeight, // NEW
                    scopes: [garden, board].map(cell => { // NEW
                        const rect = graph.view.getState(cell).shape.node.getBoundingClientRect(); // NEW
                        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }; // NEW
                    }), // NEW
                    markers: graph.view.getOverlayPane().querySelectorAll('[stroke="#2563eb"]').length, // NEW
                    selected: graph.getSelectionCells().map(cell => cell.id), viewport: viewport(), originalViewport // NEW
                }; // NEW
            }; // NEW
            document.getElementById('graph').focus();
            void 0;
        } catch (error) { console.error(error.stack); throw error; }`); // CHANGE
        if (process.argv.includes('--warning-colors')) { // NEW
            await verifyWarningColors(window, webapp); // NEW
            await openDeliveryFixture(window, webapp); // NEW
            await waitForLayout(window, "document.querySelector('.trellis-invite-delivery-dialog textarea').value.includes('END INVITE')"); // NEW
            await verifyRetryColors(window); // NEW
            console.log('WARNING_COLORS:passed'); // NEW
            window.destroy(); app.exit(0); return; // NEW
        } // NEW
        await new Promise(resolve => setTimeout(resolve, 50));
        await click(window, 'input[type=email]');
        await window.webContents.insertText('recipient@example.com'); // CHANGE: wait for Chromium's native text insertion in the focused input.
        const result = await window.webContents.executeJavaScript(`({
            focused: document.activeElement === document.querySelector('input[type=email]'),
            value: document.querySelector('input[type=email]').value,
            editorEvents: window.editorEvents
        })`);
        assert.equal(result.focused, true);
        assert.equal(result.value, 'recipient@example.com');
        assert.equal(result.editorEvents, 0);
        const visitor = await window.webContents.executeJavaScript('previewLayout()'); // NEW
        assert.deepEqual(visitor.viewport, visitor.originalViewport); assert.equal(visitor.markers, 0); // NEW
        await click(window, '.trellis-garden-share-dialog'); // NEW: the exposed canvas is covered by the input-blocking backdrop.
        assert.equal(await window.webContents.executeJavaScript('document.activeElement.type'), 'email'); // NEW
        assert.deepEqual((await window.webContents.executeJavaScript('previewLayout()')).selected, visitor.selected); // NEW
        await click(window, 'input[value=visitor]'); // CHANGE
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        assert.equal(await window.webContents.executeJavaScript("document.querySelector('input[value=gardener]').checked"), true); // CHANGE
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.type"), 'checkbox'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.checked"), false); // CHANGE
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.checked"), true); // CHANGE
        const docked = await window.webContents.executeJavaScript('previewLayout()'); // NEW
        assert.equal(docked.panel.top, docked.canvas.top); assert.equal(docked.panel.right, docked.canvas.right); // NEW
        assert.equal(docked.panel.bottom, docked.canvas.bottom); assert.ok(docked.panel.left > docked.canvas.left); // NEW
        assert.equal(docked.markers, 2); assert.deepEqual(docked.selected, ['garden']); // NEW
        for (const rect of docked.scopes) assert.ok(rect.left > docked.canvas.left && rect.right < docked.panel.left, JSON.stringify(docked)); // NEW
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // NEW
        await new Promise(resolve => setTimeout(resolve, 50)); // NEW
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.getAttribute('aria-label')"), 'Focus Whole garden on canvas'); // NEW
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); // NEW
        await new Promise(resolve => setTimeout(resolve, 50)); // NEW
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.getAttribute('aria-pressed')"), 'true'); // NEW
        const closeup = await window.webContents.executeJavaScript('previewLayout()'); // NEW
        assert.ok(closeup.viewport[0] > docked.viewport[0]); // NEW
        assert.equal(closeup.markers, 2); // NEW
        await click(window, 'button[title="Show all affected areas on canvas"]'); // NEW
        assert.deepEqual((await window.webContents.executeJavaScript('previewLayout()')).viewport, docked.viewport); // NEW
        await window.webContents.executeJavaScript("document.querySelector('input[type=email]').focus(); void 0;"); // CHANGE
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['shift'] }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers: ['shift'] }); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('document.activeElement.textContent'), 'Create invitation'); // CHANGE
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('document.activeElement.type'), 'email'); // CHANGE
        if (process.env.TRELLIS_INVITATION_SCREENSHOT) fs.writeFileSync(process.env.TRELLIS_INVITATION_SCREENSHOT, (await window.webContents.capturePage()).toPNG()); // CHANGE
        window.setSize(480, 420); // CHANGE: force form overflow and exercise the real window resize.
        await waitForLayout(window, `(() => { // NEW
            const { canvas, panel } = previewLayout(); // NEW
            return graph.container.clientWidth < 720 && panel.left === canvas.left && panel.height <= canvas.height / 2; // NEW
        })()`); // NEW
        const stacked = await window.webContents.executeJavaScript('previewLayout()'); // CHANGE
        assert.equal(stacked.panel.left, stacked.canvas.left); assert.equal(stacked.panel.right, stacked.canvas.right); // NEW
        assert.equal(stacked.panel.bottom, stacked.canvas.bottom); assert.ok(stacked.panel.height <= stacked.canvas.height / 2); // NEW
        assert.ok(stacked.footerBottom <= stacked.panel.bottom); assert.equal(stacked.scrollable, true, JSON.stringify(stacked)); // NEW
        assert.equal(stacked.markers, 2); // NEW
        for (const rect of stacked.scopes) assert.ok(rect.top > stacked.canvas.top && rect.bottom < stacked.panel.top, JSON.stringify(stacked)); // NEW
        if (process.env.TRELLIS_INVITATION_SCREENSHOT) fs.writeFileSync(process.env.TRELLIS_INVITATION_SCREENSHOT.replace('.png', '-small.png'), (await window.webContents.capturePage()).toPNG()); // CHANGE
        await click(window, 'input[type=email]'); // CHANGE: restore native focus after capturing/resizing the hidden fixture.
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        assert.equal(await window.webContents.executeJavaScript("document.querySelector('.trellis-garden-share-dialog') === null"), true); // CHANGE
        assert.deepEqual(await window.webContents.executeJavaScript('viewport()'), visitor.originalViewport); // NEW
        assert.equal(await window.webContents.executeJavaScript(`graph.view.getOverlayPane().querySelectorAll('[stroke="#2563eb"]').length`), 0); // NEW
        window.setSize(1000, 750); // CHANGE
        await waitForLayout(window, 'innerWidth >= 720'); // NEW
        await openDeliveryFixture(window, webapp); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 50)); // NEW
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.textContent"), 'Done'); // NEW
        await click(window, '.trellis-invite-delivery-dialog summary'); // NEW
        await click(window, '.trellis-invite-delivery-dialog textarea'); // NEW
        assert.equal(await window.webContents.executeJavaScript("document.activeElement.tagName"), 'TEXTAREA'); // NEW
        const delivery = await window.webContents.executeJavaScript(`({ // NEW
            readonly: document.querySelector('.trellis-invite-delivery-dialog textarea').readOnly, // NEW
            launches: window.launches, preparations: window.preparations, editorEvents: window.editorEvents, // NEW
            help: document.querySelector('.trellis-invite-delivery-dialog details').open // NEW
        })`); // NEW
        assert.equal(delivery.readonly, true); assert.equal(delivery.help, true); // NEW
        assert.equal(delivery.launches, 0); assert.equal(delivery.preparations, 1); assert.equal(delivery.editorEvents, 0); // CHANGE: the dialog prepares the review before any explicit email action.
        window.setSize(480, 640); // NEW
        await waitForLayout(window, 'innerWidth < 720'); // CHANGE
        const layout = await window.webContents.executeJavaScript(`(() => { // NEW
            const box = document.querySelector('.trellis-invite-delivery-dialog > div'), rect = box.getBoundingClientRect(); // NEW
            return { left: rect.left, right: rect.right, bottom: rect.bottom, width: innerWidth, height: innerHeight, scrollable: box.scrollHeight > box.clientHeight }; // NEW
        })()`); // NEW
        assert.ok(layout.left >= 0 && layout.right <= layout.width && layout.bottom <= layout.height); // NEW
        assert.equal(layout.scrollable, true); // NEW
        if (process.env.TRELLIS_DELIVERY_SCREENSHOT) fs.writeFileSync(process.env.TRELLIS_DELIVERY_SCREENSHOT, (await window.webContents.capturePage()).toPNG()); // NEW
        await window.webContents.executeJavaScript("Array.from(document.querySelectorAll('.trellis-invite-delivery-dialog button')).find(button => button.textContent === 'Copy Invitation').scrollIntoView({ block: 'center' }); void 0;"); // NEW
        const copySelector = await window.webContents.executeJavaScript("(() => { const button = Array.from(document.querySelectorAll('.trellis-invite-delivery-dialog button')).find(button => button.textContent === 'Copy Invitation'); button.id = 'copy-invitation'; return '#copy-invitation'; })()"); // NEW
        await click(window, copySelector); // NEW
        const copyDiagnostics = await window.webContents.executeJavaScript("({status:document.querySelector('.trellis-invite-delivery-dialog [role=status]').textContent,disabled:document.getElementById('copy-invitation').disabled,active:document.activeElement.outerHTML.slice(0,160)})"); // NEW
        assert.match(await window.webContents.executeJavaScript('window.copiedInvitation'), /To: grower@example.com\nSubject: Garden invitation\n\n.*\nEND INVITE/s, JSON.stringify(copyDiagnostics)); // CHANGE: retain native diagnostics for asynchronous delivery failures.
        await window.webContents.executeJavaScript("document.addEventListener('keydown', event => { window.deliveryKey = { key: event.key, target: event.target.outerHTML.slice(0, 120) }; }, true); void 0;"); // NEW
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); // NEW
        window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // NEW
        await new Promise(resolve => setTimeout(resolve, 50)); // NEW
        assert.equal(await window.webContents.executeJavaScript("document.querySelector('.trellis-invite-delivery-dialog') === null"), true, JSON.stringify(await window.webContents.executeJavaScript("({ key: window.deliveryKey, active: document.activeElement.outerHTML.slice(0, 120) })"))); // NEW
        console.log('INVITE_DELIVERY:passed'); // NEW
        console.log('INVITE_PREVIEW:passed'); // NEW
        console.log(JSON.stringify({ ok: true, ...result, radioSelected: true })); // CHANGE
        window.destroy();
        app.exit(0);
    } catch (error) {
        console.error(error);
        window.destroy();
        app.exit(1);
    }
});

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
