// NEW: Exercise the actual desktop plugin and IPC allowlist with isolated DOM and identity services.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const read = filename => fs.readFileSync(path.join(root, filename), 'utf8');
const plugin = read('drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_API_Keys.js');
const { assertButtonContract } = require('./helpers/button-contract.cjs'); // CHANGE

function fixture(t, overrides = {}) {
    const dom = new JSDOM('<!doctype html><body></body>'); t.after(() => dom.window.close());
    vm.runInNewContext(read('drawio/src/main/webapp/js/trellis-personal-preferences.js'), { window: dom.window }); // NEW: the shared UI plugin depends on the current personal preferences runtime.
    vm.runInNewContext(read('drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), { window: dom.window, document: dom.window.document, Draw: { loadPlugin() {} } }); // CHANGE: exercise the production shared style helper.
    const actions = {}, calls = [], streams = { status: new Set(), locked: new Set() }; // CHANGE
    const listeners = Object.fromEntries(Object.entries(streams).map(([name, callbacks]) => [name, value => { for (const callback of callbacks) callback(value); }])); // NEW
    const result = { identityId: 'alice', username: 'Alice', sessionToken: 'session-a', providers: { openai: 'missing', fdc: 'configured' } };
    dom.window.trellisApiKeys = {
        status: async () => result,
        save: async payload => { calls.push({ ...payload }); result.providers[payload.provider] = 'configured'; return result; }, // CHANGE: subsequent status reads reflect the saved configuration.
        remove: async payload => { calls.push({ ...payload, removed: true }); result.providers[payload.provider] = 'missing'; return result; }, // CHANGE
        ...overrides
    };
    dom.window.trellisIdentity = { getSession: async () => ({ identityId: 'alice', generation: 1 }), onStatus: listener => { streams.status.add(listener); return () => streams.status.delete(listener); }, onLocked: listener => { streams.locked.add(listener); return () => streams.locked.delete(listener); } }; // CHANGE: generators and the key dialog subscribe independently.
    const extras = { funct(menu) { menu.push('existing'); } };
    const dialogs = []; // CHANGE: key setup must retain the underlying editor.
    const ui = {
        actions: { addAction(id, fn) { return actions[id] = { execute: fn, funct: fn }; }, get: id => actions[id] }, // CHANGE
        menus: { get: () => extras, addMenuItems: (menu, items) => menu.push(...items) },
        showDialog(element, _w, _h, _modal, _closable, closed) { dom.window.document.body.appendChild(element); dialogs.push({ element, closed }); ui.dialog = { container: element }; }, // CHANGE
        hideDialog(_cancel, _escape, match) { const dialog = dialogs.at(-1); if (!dialog || match && match !== dialog.element) return; dialogs.pop(); dialog.element.remove(); ui.dialog = dialogs.length ? { container: dialogs.at(-1).element } : null; dialog.closed?.(); }, // CHANGE
        confirm(_message, ok) { ok(); }
    };
    vm.runInNewContext(plugin, { window: dom.window, document: dom.window.document, Draw: { loadPlugin: install => install(ui) } });
    return { dom, actions, calls, listeners, ui, extras, result }; // CHANGE
}
const flush = () => new Promise(resolve => setImmediate(resolve));

/** Mount actual generation controllers and key dialogs with deterministic provider responses. */ // NEW
function generationFixture(t, kind = 'crop', providers = { openai: 'missing', fdc: 'missing' }) { // NEW
    const f = fixture(t), w = f.dom.window, doc = w.document, container = doc.createElement('main'), form = doc.createElement('form'), saveButton = doc.createElement('button'), calls = [], errors = []; // NEW
    Object.assign(f.result.providers, providers); container.className = 'trellis-surfaces'; container.style.cssText = 'max-width:900px;margin:24px auto;padding:16px;box-sizing:border-box'; container.append(form, saveButton); saveButton.type = 'button'; saveButton.textContent = 'Save'; // NEW
    const button = (text, fn) => { const node = doc.createElement('button'); node.type = 'button'; node.textContent = text; node.addEventListener('click', () => Promise.resolve(fn()).catch(error => errors.push(error.message))); return node; }; // NEW
    const city = { city_id: 1, city_name: 'Vancouver', country_name: 'Canada', country_code: 'CA', region_name: 'British Columbia', region_code: 'BC', latitude: 49.28, longitude: -123.12, timezone: 'America/Vancouver', gdd_annual: 100 }; // NEW
    const values = kind === 'city' ? city : { plant_name: 'Draft kale', days_maturity: '55' }, fields = {}; // NEW
    for (const [key, value] of Object.entries(values)) { const label = doc.createElement('label'); label.textContent = key.replaceAll('_', ' ') + ' '; const field = doc.createElement('input'); field.value = value; field.setAttribute('aria-label', key); label.append(field); form.append(label); fields[key] = field; } // NEW
    const readForm = () => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value])); // NEW
    const generated = name => ({ crop: { row: { plant_name: name, days_maturity: 60 }, provenance: { field_sources: [] } }, profiles: [], nutrition: null, templates: [], warnings: [], provenance: { generatedAt: '2026-11-27T00:00:00Z', sources: [], notes: '' } }); // CHANGE: include the review metadata returned by the production provider service.
    const context = { guard() {}, definitionEditor: true, store: { schema: { CityWeatherMonthly: { columns: [{ name: 'weather_month' }] }, CityWeatherForecastDaily: { columns: [{ name: 'forecast_date' }] } } } }; // NEW
    let api; // NEW
    if (kind === 'city') { // NEW
        new Function('globalThis', read('drawio/src/main/webapp/js/trellis-city-data.js'))(w); // NEW
        w.trellisCityData = { lookup: async () => ({ locations: [city] }), generate: async input => { calls.push(input); return { city: { gdd_annual: 1843 }, warnings: [], provenance: { history: { startYear: 2023, endYear: 2025 }, fetchedAt: '2026-11-27' } }; }, onProgress: () => () => {}, cancel: async () => {} }; // NEW
        api = w.TrellisCityData.installEditor({ ui: f.ui, container, before: form, context, fields, read: readForm, fill: row => { for (const [key, value] of Object.entries(row)) fields[key].value = value; }, existingId: () => 1, button, showError: message => errors.push(message) }); api.load(); // NEW
    } else { // NEW
        for (const file of ['trellis-crop-contract.js', 'trellis-crop-data-core.js', 'trellis-crop-data.js']) new Function('globalThis', read('drawio/src/main/webapp/js/' + file))(w); // NEW
        w.trellisCropData = { suggest: async input => { calls.push(input); return { crops: ['Kale', 'Chard'] }; }, generate: async input => { calls.push(input); if (input.name === 'Fail crop') throw new Error('Provider unavailable'); return generated(input.name); }, onProgress: () => () => {}, cancel: async () => {} }; // NEW
        api = w.TrellisCropData.installEditor({ ui: f.ui, container, form, context, saveButton, button, showError: message => errors.push(message), adapter: { // NEW
            methods: [{ method_id: 'direct_sow.field' }], boundKeys: Object.keys(fields), plantId: () => null, name: () => fields.plant_name.value, isVariety: () => false, baseline: () => null, listPlants: async () => [], fields: () => Object.values(fields), // NEW
            capture(bundle) { if (bundle) Object.assign(bundle.crop.row, readForm()); return readForm(); }, // NEW
            async apply(bundle, original) { for (const [key, value] of Object.entries(bundle?.crop.row || original || values)) fields[key].value = value; }, // NEW
            lockSelectors() {}, lockFields(locked) { for (const field of Object.values(fields)) field.disabled = locked; } // NEW
        } }); // NEW
    } // NEW
    f.ui.showDialog(container, 900, 650, true, true, () => api.dispose()); // NEW: install while detached, as the production editors do.
    t.after(() => api.dispose()); // NEW
    return { ...f, w, doc, container, fields, api, saveButton, generated, generationCalls: calls, errors, button: text => [...container.querySelectorAll('button')].find(node => node.textContent === text), setup: provider => container.querySelector('[data-api-key-provider="' + provider + '"] button') }; // CHANGE
} // NEW

/** Save reviewable real controller DOM for the hidden Chromium containment check. */ // NEW
function writeGenerationVisual(f, name) { // NEW
    const output = path.join(root, '.test-artifacts/generation-api-keys'); fs.mkdirSync(output, { recursive: true }); // NEW
    const styles = read('drawio/src/main/webapp/styles/trellis-splash.css') + '\nbody{margin:0;padding:12px;background:var(--trellis-surface-base,#fffdfa);color:var(--trellis-surface-ink,#3d352c);font:16px Arial}main>form>label{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}main>form>label>input{min-width:0;max-width:100%;box-sizing:border-box}'; // CHANGE
    const clone = f.container.cloneNode(true), originals = [...f.container.querySelectorAll('input,select,textarea')]; // NEW
    [...clone.querySelectorAll('input,select,textarea')].forEach((field, index) => { const source = originals[index]; if (field.tagName === 'TEXTAREA') field.textContent = source.value; else if (field.tagName === 'SELECT') [...field.options].forEach(option => option.toggleAttribute('selected', option.value === source.value)); else { field.setAttribute('value', source.value); if (field.type === 'checkbox') field.toggleAttribute('checked', source.checked); } }); // NEW: serialize the real reviewed draft, rather than only default input attributes.
    fs.writeFileSync(path.join(output, name + '.html'), '<!doctype html><html data-trellis-dialog-theme="parchment" data-trellis-surface-theme="parchment"><head><meta charset="utf-8"><style>' + styles + '</style>' + f.doc.head.innerHTML + '</head><body class="trellis-surfaces">' + clone.outerHTML + '</body></html>'); // CHANGE
} // NEW

test('crop prerequisites block only generation and key setup preserves drafts without starting requests', async t => { // NEW
    const f = generationFixture(t); assert.equal(f.button('Generate crop data').disabled, true); await flush(); // NEW
    assert.match(f.container.textContent, /An OpenAI key is required/); assert.match(f.container.textContent, /shared demo quota/); assert.equal(f.button('Suggest crop list').disabled, true); assert.equal(f.saveButton.disabled, false); assert.equal(f.fields.plant_name.disabled, false); // NEW
    f.fields.days_maturity.value = '77'; f.container.querySelector('[aria-label="Shared notes (optional)"]').value = 'Keep my notes'; writeGenerationVisual(f, 'crop-missing'); // NEW
    f.setup('openai').click(); await flush(); const key = f.doc.querySelector('[aria-label="OpenAI API key"]'); assert.equal(f.doc.activeElement, key); assert.equal(f.container.isConnected, true); // NEW
    key.value = 'synthetic-added-key'; key.dispatchEvent(new f.w.Event('input')); key.parentElement.querySelector('button').click(); await flush(); f.ui.hideDialog(); await flush(); // NEW
    assert.equal(f.setup('openai'), null); assert.equal(f.button('Generate crop data').disabled, false); assert.equal(f.doc.activeElement, f.button('Generate crop data')); assert.ok(f.setup('fdc')); // NEW
    assert.equal(f.fields.days_maturity.value, '77'); assert.equal(f.container.querySelector('[aria-label="Shared notes (optional)"]').value, 'Keep my notes'); assert.equal(f.generationCalls.length, 0); // NEW
    f.button('Generate crop data').click(); await flush(); assert.equal(f.generationCalls.length, 1); assert.equal(f.fields.days_maturity.value, '60'); assert.deepEqual(f.errors, []); // NEW
}); // NEW

test('city key notices are optional and the targeted FoodData Central dialog preserves crop state', async t => { // NEW
    const city = generationFixture(t, 'city'); await flush(); assert.match(city.container.textContent, /city labels are optional/); assert.equal(city.setup('fdc'), null); assert.equal(city.button('Update city data').disabled, false); writeGenerationVisual(city, 'city-missing'); // NEW
    city.button('Update city data').click(); await flush(); assert.equal(city.generationCalls.length, 1); assert.equal(city.fields.gdd_annual.value, '1843'); // NEW
    const crop = generationFixture(t, 'crop', { openai: 'configured', fdc: 'missing' }); await flush(); crop.fields.plant_name.value = 'My crop'; crop.setup('fdc').click(); await flush(); // NEW
    assert.equal(crop.doc.activeElement.getAttribute('aria-label'), 'FoodData Central API key'); crop.ui.hideDialog(true, true); await flush(); // NEW
    assert.equal(crop.doc.activeElement, crop.setup('fdc')); assert.equal(crop.fields.plant_name.value, 'My crop'); assert.equal(crop.button('Generate crop data').disabled, false); assert.equal(crop.generationCalls.length, 0); // NEW
    const blocked = generationFixture(t); await flush(); blocked.setup('fdc').click(); await flush(); blocked.result.providers.fdc = 'configured'; blocked.ui.hideDialog(); await flush(); // NEW
    assert.equal(blocked.button('Generate crop data').disabled, true); assert.equal(blocked.doc.activeElement, blocked.setup('openai')); assert.equal(blocked.generationCalls.length, 0); // NEW: optional setup returns focus to the remaining required prerequisite.
}); // NEW

test('failed key status permits authoritative generation and distinguishes storage errors from missing keys', async t => { // NEW
    const f = generationFixture(t); await flush(); const refresh = f.ui.__trellisApiKeysUI; assert.ok(refresh); // NEW
    f.w.trellisApiKeys.status = async () => { throw new Error('synthetic-sensitive-error'); }; f.setup('openai').click(); await flush(); f.ui.hideDialog(); await flush(); // NEW
    assert.match(f.container.textContent, /Couldn’t check API keys/); assert.doesNotMatch(f.container.textContent, /synthetic-sensitive-error|An OpenAI key is required/); assert.equal(f.button('Generate crop data').disabled, false); // NEW
    f.w.trellisApiKeys.status = async () => ({ providers: { openai: 'storage-error', fdc: 'storage-error' } }); f.button('Retry').click(); await flush(); // NEW
    assert.equal(f.button('Generate crop data').disabled, true); assert.match(f.container.textContent, /OpenAI API key storage needs attention/); assert.equal(f.setup('fdc').textContent, 'Manage API keys'); assert.equal(f.saveButton.disabled, false); writeGenerationVisual(f, 'crop-storage-error'); // NEW
}); // NEW

test('batch entries, generated results and every retry survive missing-key setup without new requests', async t => { // NEW
    const f = generationFixture(t, 'crop', { openai: 'configured', fdc: 'missing' }); await flush(); f.button('Batch').click(); await flush(); // NEW
    f.container.querySelector('[aria-label="Crop list — one name per line"]').value = 'Kale\nFail crop'; f.button('Generate crops').click(); await flush(); await flush(); // NEW
    assert.equal(f.generationCalls.length, 2); assert.match(f.container.textContent, /1 ready · 1 failed/); f.button('Kale').click(); await flush(); f.fields.days_maturity.value = '88'; // CHANGE: reopening the reviewed result renders its idle per-entry retry controls.
    f.result.providers.openai = 'missing'; f.setup('fdc').click(); await flush(); f.ui.hideDialog(); await flush(); // NEW
    for (const label of ['Generate crops', 'Suggest crop list', 'Retry failed', 'Retry', 'Retry nutrition', 'Generate / retry task instructions']) { assert.ok(f.button(label), label); assert.equal(f.button(label).disabled, true, label); } // CHANGE
    assert.equal(f.button('Review crop list').disabled, false); assert.equal(f.saveButton.disabled, false); assert.equal(f.fields.days_maturity.value, '88'); assert.equal(f.container.querySelectorAll('.trellis-crop-queue-row').length, 2); // NEW
    for (const control of [...f.container.querySelectorAll('[data-crop-generation-action]'), f.button('Generate crops'), f.button('Suggest crop list'), f.button('Retry failed')]) control.dispatchEvent(new f.w.Event('click')); await flush(); assert.equal(f.generationCalls.length, 2); // CHANGE: every provider entry point also rejects programmatic activation.
    f.setup('openai').click(); await flush(); f.result.providers.openai = 'configured'; f.ui.hideDialog(); await flush(); // NEW
    assert.equal(f.fields.days_maturity.value, '88'); assert.equal(f.button('Retry failed').disabled, false); assert.equal(f.generationCalls.length, 2); writeGenerationVisual(f, 'crop-batch'); // NEW
}); // NEW

test('late key-status responses and setup-close callbacks cannot update a disposed or replaced login', async t => { // NEW
    for (const change of ['disposed', 'identity']) { // NEW
        const f = generationFixture(t); await flush(); let finish; f.w.trellisApiKeys.status = () => new Promise(resolve => { finish = resolve; }); // NEW
        f.setup('openai').click(); await flush(); f.ui.hideDialog(); await flush(); // NEW
        if (change === 'disposed') f.api.dispose(); else f.listeners.status({ session: { identityId: 'bob', generation: 2 } }); // NEW
        const before = f.container.textContent; finish({ providers: { openai: 'configured', fdc: 'configured' } }); await flush(); // NEW
        assert.equal(f.container.textContent, before); assert.equal(f.container.querySelector('.trellis-api-key-notice'), null); assert.equal(f.generationCalls.length, 0); // NEW
    } // NEW
}); // NEW

test('removing a required key during a batch preserves its current result and stops subsequent requests', async t => { // NEW
    const f = generationFixture(t, 'crop', { openai: 'configured', fdc: 'missing' }); await flush(); let finish; // NEW
    f.w.trellisCropData.generate = input => { f.generationCalls.push(input); return new Promise(resolve => { finish = resolve; }); }; // NEW
    f.button('Batch').click(); await flush(); f.container.querySelector('[aria-label="Crop list — one name per line"]').value = 'Kale\nChard'; f.button('Generate crops').click(); await flush(); assert.equal(f.generationCalls.length, 1); // NEW
    f.result.providers.openai = 'missing'; f.setup('fdc').click(); await flush(); f.ui.hideDialog(); await flush(); finish(f.generated('Kale')); await flush(); await flush(); // NEW
    assert.equal(f.generationCalls.length, 1); assert.equal(f.button('Generate crops').disabled, true); assert.equal(f.saveButton.disabled, false); assert.match(f.container.querySelector('.trellis-crop-queue').textContent, /KaleReadyChardWaiting/); // NEW
    f.setup('openai').click(); await flush(); f.result.providers.openai = 'configured'; f.ui.hideDialog(); await flush(); assert.equal(f.generationCalls.length, 1); // NEW
    f.button('Generate crops').click(); await flush(); assert.equal(f.generationCalls.length, 2); assert.equal(f.generationCalls[1].name, 'Chard'); finish(f.generated('Chard')); await flush(); // NEW
}); // NEW

test('configured and optional storage-error states gate only required crop credentials', async t => { // NEW
    for (const [kind, providers, blocked, visible] of [ // NEW
        ['crop', { openai: 'configured', fdc: 'configured' }, false, false], // NEW
        ['crop', { openai: 'missing', fdc: 'configured' }, true, true], // NEW
        ['crop', { openai: 'configured', fdc: 'storage-error' }, false, true], // NEW
        ['city', { openai: 'storage-error', fdc: 'missing' }, false, true] // NEW
    ]) { // NEW
        const f = generationFixture(t, kind, providers); await flush(); const generation = f.button(kind === 'crop' ? 'Generate crop data' : 'Update city data'); // NEW
        assert.equal(generation.disabled, blocked); assert.equal(f.container.querySelector('.trellis-api-key-notice').hidden, !visible); assert.equal(f.saveButton.disabled, false); assert.equal(f.fields[Object.keys(f.fields)[0]].disabled, false); // NEW
    } // NEW
}); // NEW

test('an initial pending status blocks only crop generation and routine identity hints preserve its response', async t => { // NEW
    const f = generationFixture(t); let finish; f.w.trellisApiKeys.status = () => new Promise(resolve => { finish = resolve; }); await flush(); // NEW
    assert.equal(f.button('Generate crop data').disabled, true); assert.equal(f.saveButton.disabled, false); f.fields.plant_name.value = 'Still editable'; // NEW
    f.listeners.status({ session: { identityId: 'alice', generation: 1 } }); finish({ providers: { openai: 'configured', fdc: 'configured' } }); await flush(); // NEW
    assert.equal(f.button('Generate crop data').disabled, false); assert.equal(f.fields.plant_name.value, 'Still editable'); assert.equal(f.generationCalls.length, 0); // NEW
}); // NEW

test('provider targeting and completion callbacks preserve the underlying dialog and fire once on every close path', async t => { // NEW
    for (const path of ['button', 'escape', 'dismissal']) { // NEW
        const f = fixture(t), underlying = f.dom.window.document.createElement('main'); f.ui.showDialog(underlying); let closed = 0; // NEW
        await f.actions.trellisApiKeys.execute({ provider: 'fdc', onClose() { closed++; } }); assert.equal(f.dom.window.document.activeElement.getAttribute('aria-label'), 'FoodData Central API key'); // NEW
        if (path === 'button') [...f.dom.window.document.querySelectorAll('button')].find(node => node.textContent === 'Close').click(); else f.ui.hideDialog(true, path === 'escape'); // NEW
        await flush(); f.listeners.locked(); await flush(); assert.equal(closed, 1); assert.equal(underlying.isConnected, true); assert.equal(f.ui.dialog.container, underlying); // NEW
    } // NEW
}); // NEW

test('Extras dialog masks input, shows status only, saves and removes keys', async t => {
    const f = fixture(t); const menu = []; f.extras.funct(menu);
    assert.deepEqual(menu, ['existing', '-', 'trellisApiKeys']);
    await f.actions.trellisApiKeys.execute();
    const document = f.dom.window.document;
    assertButtonContract(document); assert.equal(document.querySelector('fieldset button').dataset.trellisButtonVariant, 'add'); assert.equal(document.querySelectorAll('fieldset button')[1].dataset.trellisButtonVariant, 'danger'); assert.equal([...document.querySelectorAll('button')].at(-1).dataset.trellisButtonVariant, 'close'); // CHANGE
    assert.match(document.body.textContent, /Profile: Alice/);
    const input = document.querySelector('input');
    assert.equal(input.type, 'password'); assert.equal(input.value, '');
    input.value = 'synthetic-renderer-key'; input.dispatchEvent(new f.dom.window.Event('input'));
    document.querySelector('fieldset button').click();
    assert.equal(input.value, ''); await flush();
    assert.equal(f.calls[0].value, 'synthetic-renderer-key');
    assert.equal(f.calls[0].sessionToken, 'session-a');
    assert.equal(document.body.textContent.includes('synthetic-renderer-key'), false);
    document.querySelectorAll('fieldset button')[1].click(); await flush();
    assert.equal(f.calls[1].removed, true);
    input.value = 'unsaved'; f.listeners.locked(); assert.equal(input.value, ''); assert.equal(document.querySelector('input'), null);
});

test('close, profile changes, pending responses, and failed saves discard sensitive input', async t => {
    let finish;
    const f = fixture(t, { save: () => new Promise(resolve => { finish = resolve; }) });
    await f.actions.trellisApiKeys.execute();
    let input = f.dom.window.document.querySelector('input');
    input.value = 'synthetic-pending'; input.dispatchEvent(new f.dom.window.Event('input'));
    f.dom.window.document.querySelector('fieldset button').click();
    f.listeners.status({ session: { identityId: 'bob' } }); assert.equal(input.value, '');
    finish({ username: 'Alice', providers: { openai: 'configured', fdc: 'missing' } }); await flush();
    assert.equal(f.dom.window.document.body.textContent, '');
    await f.actions.trellisApiKeys.execute(); input = f.dom.window.document.querySelector('input');
    input.value = 'unsaved-close'; f.ui.hideDialog(); assert.equal(input.value, '');
    f.dom.window.trellisApiKeys.save = async () => { throw new Error('synthetic-sensitive-error'); };
    await f.actions.trellisApiKeys.execute(); input = f.dom.window.document.querySelector('input');
    input.value = 'failed-key'; input.dispatchEvent(new f.dom.window.Event('input')); f.dom.window.document.querySelector('fieldset button').click(); await flush();
    assert.equal(input.value, ''); assert.match(f.dom.window.document.body.textContent, /Key change failed/);
    assert.equal(f.dom.window.document.body.textContent.includes('synthetic-sensitive-error'), false);
});

test('signed-out dialog disables writes and browser mode installs no action', async t => {
    const f = fixture(t, { status: async () => { throw new Error('Log in'); } });
    await f.actions.trellisApiKeys.execute();
    assert.match(f.dom.window.document.body.textContent, /Sign in/);
    assert.equal(f.dom.window.document.querySelector('input').disabled, true);
    let added = false;
    vm.runInNewContext(plugin, { window: {}, Draw: { loadPlugin: callback => callback({ actions: { addAction: () => { added = true; } } }) } });
    assert.equal(added, false);
});

test('desktop bridge and dispatcher permit status/save/remove but no secret retrieval', async () => {
    const source = read('src/main/electron.js');
    const start = source.indexOf("case 'trellisApiKeys':");
    const block = source.slice(start, source.indexOf("case 'trellisIdentity':", start));
    assert.ok(start > source.indexOf('if (!validateSender(event.senderFrame)) return null;', source.indexOf('ipcMain.on("rendererReq"')));
    for (const method of ['status', 'save', 'remove', 'read', 'export', '__proto__']) {
        const expected = ['status', 'save', 'remove'].includes(method);
        let called = false;
        const result = vm.runInNewContext('(async () => { let ret; switch(args.action) {' + block + '} return ret; })()', {
            args: { action: 'trellisApiKeys', method, payload: {} },
            getIdentityService: async () => ({ apiKeys: async operation => { called = true; return operation; } })
        });
        if (expected) assert.equal(await result, method); else await assert.rejects(result, /Unsupported/);
        assert.equal(called, expected);
    }
    const preload = read('src/main/electron-preload.js');
    const exposed = {};
    const bridgeStart = preload.indexOf("contextBridge.exposeInMainWorld('trellisApiKeys'");
    vm.runInNewContext(preload.slice(bridgeStart, preload.indexOf("contextBridge.exposeInMainWorld('trellisIdentity'", bridgeStart)), { contextBridge: { exposeInMainWorld: (name, methods) => { exposed[name] = methods; } }, identityRequest: () => {} });
    assert.deepEqual(Object.keys(exposed.trellisApiKeys), ['status', 'save', 'remove']);
});

test('desktop startup installs API keys without overwriting saved plugin choices', () => {
    const source = read('drawio/src/main/webapp/js/diagramly/ElectronApp.js');
    const start = source.indexOf("\t\t// Generated from scripts/trellis-plugins.cjs");
    assert.ok(start >= 0);
    const snippet = source.slice(start, source.indexOf('\t\tApp.initPluginCallback();', start));
    const values = new Map(), context = { App: { pluginRegistry: { ...require('../scripts/trellis-plugins.cjs').registry }, publicPlugin: [] }, plugins: ['existing-plugin'], localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }, mxSettings: { setPlugins: () => {}, save: () => {} } };
    vm.runInNewContext(snippet, context); assert.equal(context.plugins[0], 'existing-plugin'); // CHANGE: other independent migrations may also install plugins.
    const apiKeysPlugin = context.App.pluginRegistry.trellisApiKeys; // CHANGE
    assert.ok(apiKeysPlugin); assert.equal(context.plugins.filter(plugin => plugin === apiKeysPlugin).length, 1); // CHANGE: assert API-key installation without coupling to Quickstart.
    const installed = Array.from(context.plugins); vm.runInNewContext(snippet, context); assert.deepEqual(Array.from(context.plugins), installed); // CHANGE: migrations remain idempotent.
    context.plugins = ['deliberate-user-choice']; vm.runInNewContext(snippet, context); assert.deepEqual(context.plugins, ['deliberate-user-choice']);
});
