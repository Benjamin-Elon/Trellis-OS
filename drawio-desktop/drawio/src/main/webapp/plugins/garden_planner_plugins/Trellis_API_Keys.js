/** Profile API key management. Saved secrets are never read back into the renderer. */ // NEW
Draw.loadPlugin(function (ui) {
    'use strict';
    const bridge = window.trellisApiKeys;
    if (!bridge || ui.__trellisApiKeysInstalled) return; // NEW: desktop only, installed once.
    ui.__trellisApiKeysInstalled = true;
    let current = null;

    function close() {
        if (!current) return;
        const view = current;
        view.clear();
        current = null;
        ui.hideDialog(null, null, view.root); view.finish(); // CHANGE: all close paths notify the originating editor once.
    }
    async function show(options = {}) { // CHANGE: existing Extras invocation still opens the untargeted dialog.
        close();
        const root = document.createElement('div');
        root.style.cssText = 'padding:20px;box-sizing:border-box;';
        const title = document.createElement('h2'); title.textContent = 'API keys'; root.appendChild(title);
        window.TrellisQuickstartCatalog?.bindSurface(root, 'api-keys', {}, title); // NEW
        root.classList.add('trellis-surfaces'); root.dataset.trellisSurface = 'canvas'; // NEW: shared surface hierarchy.
        const profile = document.createElement('p'); profile.textContent = 'Loading profile…'; root.appendChild(profile);
        const note = document.createElement('p'); note.textContent = 'Keys are encrypted on this device for your Trellis profile. Enter a new key to replace a saved key.'; root.appendChild(note);
        const message = document.createElement('p'); message.setAttribute('role', 'status'); root.appendChild(message);
        const inputs = [], controls = [], rows = {};
        let snapshot = null, busy = false;
        let finished = false; // NEW
        const view = { root, clear() { for (const input of inputs) input.value = ''; }, finish() { // CHANGE
            if (finished) return; finished = true; view.clear(); if (current === view) current = null; // NEW
            if (typeof options?.onClose === 'function') Promise.resolve().then(options.onClose).catch(() => {}); // NEW: callback failures cannot interrupt secret cleanup or dialog dismissal.
        } }; // CHANGE
        current = view;
        function enable() {
            for (const control of controls) control.disabled = busy || !snapshot;
            for (const row of Object.values(rows)) { row.save.disabled = busy || !snapshot || !row.input.value.trim(); row.save.title = busy ? 'Wait for the current key operation to finish.' : !snapshot ? 'Wait for this profile’s API key settings to load.' : !row.input.value.trim() ? 'Enter the ' + row.label + ' API key before saving.' : 'Save or replace the ' + row.label + ' API key for this profile on this device.'; row.remove.title = busy ? 'Wait for the current key operation to finish.' : !snapshot ? 'Wait for this profile’s API key settings to load.' : 'Remove the ' + row.label + ' API key for this profile on this device.'; } // CHANGE: P2 tooltip scope and prerequisites.
        }
        function render(result) {
            if (current !== view) return;
            snapshot = result;
            profile.textContent = 'Profile: ' + result.username;
            for (const [provider, row] of Object.entries(rows)) { // CHANGE
                const state = result.providers[provider]; // CHANGE
                row.status.style.color = state === 'configured' || state === 'missing' ? '' : 'var(--trellis-red,#b91c1c)'; // CHANGE
                row.status.textContent = state === 'configured' ? 'Configured' : state === 'missing' ? 'Missing' : 'Storage error — remove and replace'; // CHANGE
            } // CHANGE
        }
        async function change(method, provider, input) {
            if (busy || !snapshot || current !== view) return;
            busy = true;
            const payload = { provider, sessionToken: snapshot.sessionToken };
            if (method === 'save') payload.value = input.value;
            view.clear(); enable(); message.style.color = ''; message.textContent = ''; // CHANGE
            try {
                const result = await bridge[method](payload);
                if (current !== view) return;
                render(result); message.textContent = method === 'save' ? 'Key saved.' : 'Key removed.';
            } catch (_) {
                if (current === view) { // CHANGE
                    message.style.color = 'var(--trellis-red,#b91c1c)'; // CHANGE
                    message.textContent = 'Key change failed. Check your profile session and secure storage, then reopen this dialog.'; // CHANGE
                } // CHANGE
            } finally { delete payload.value; busy = false; if (current === view) enable(); }
        }
        for (const [provider, label] of [['openai', 'OpenAI'], ['fdc', 'FoodData Central']]) {
            const group = document.createElement('fieldset'); group.style.cssText = 'margin:12px 0;padding:12px;';
            group.dataset.trellisSurface = 'section'; // NEW: shared surface hierarchy.
            const legend = document.createElement('legend'); legend.textContent = label; group.appendChild(legend);
            const status = document.createElement('span'); status.textContent = 'Loading…'; group.appendChild(status);
            const input = document.createElement('input'); input.type = 'password'; input.autocomplete = 'new-password'; input.spellcheck = false; input.setAttribute('aria-label', label + ' API key'); input.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:8px 0;'; group.appendChild(input); inputs.push(input);
            const save = document.createElement('button'); save.type = 'button'; save.textContent = 'Save / replace'; window.Trellis?.ui?.applyButtonStyle?.(save, 'add'); // CHANGE: shared button contract.
            save.addEventListener('click', () => change('save', provider, input)); group.appendChild(save);
            const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove'; window.Trellis?.ui?.applyButtonStyle?.(remove, 'danger'); // CHANGE: shared button contract.
            remove.addEventListener('click', () => { if (!busy && snapshot) ui.confirm('Remove the ' + label + ' key for this profile on this device?', () => change('remove', provider, input)); }); group.appendChild(remove);
            controls.push(input, save, remove); rows[provider] = { status, input, save, remove, label }; // CHANGE: P2 tooltip scope and prerequisites.
            window.TrellisQuickstartCatalog?.bindControls({ 'keys-provider': legend, 'keys-value': input, 'keys-save': [save, remove], 'keys-status': status }); // NEW: semantic guide targets retain native behavior.
            input.addEventListener('input', enable); root.appendChild(group);
        }
        const done = document.createElement('button'); done.type = 'button'; window.Trellis?.ui?.applyButtonStyle?.(done, 'close'); // CHANGE: shared button contract.
        done.textContent = 'Close'; done.addEventListener('click', close); root.appendChild(done);
        enable();
        ui.showDialog(root, 500, 455, true, true, () => view.finish()); // CHANGE
        try { render(await bridge.status()); }
        catch (_) { if (current === view) { profile.textContent = 'Sign in to your Trellis profile to manage API keys.'; message.textContent = 'If you are already signed in, check that your profile is available and reopen this dialog.'; } }
        finally { if (current === view) { enable(); const input = rows[options?.provider]?.input; input?.focus(); input?.scrollIntoView?.({ block: 'nearest' }); } } // CHANGE: target only the requested provider after its input becomes usable.
    }
    /** One status-only prerequisite controller serves city and crop editors without owning their drafts. */ // NEW
    function installNotice({ container, kind, isActive, onChange, focusTarget }) { // NEW
        const doc = container.ownerDocument, host = doc.createElement('div'), style = doc.createElement('style'), messages = doc.createElement('div'); // NEW
        host.className = 'trellis-api-key-notice'; messages.setAttribute('role', 'status'); // NEW
        style.textContent = '.trellis-api-key-notice{overflow-wrap:anywhere}.trellis-api-key-notice p{margin:8px 0}.trellis-api-key-notice button{display:inline;margin:0;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;color:var(--trellis-green,#15803d);font:inherit;text-align:inherit;text-decoration:underline;text-underline-offset:2px;white-space:normal;cursor:pointer}.trellis-api-key-notice button:focus-visible{outline:2px solid var(--trellis-focus,#2563eb);outline-offset:2px}'; // NEW
        host.append(style, messages); container.append(host); // NEW
        const providers = kind === 'city' ? ['openai'] : ['openai', 'fdc']; let checking = true, states = null, failed = false, disposed = false, version = 0; // NEW
        function active() { if (disposed || !container.isConnected) return false; try { return isActive(); } catch (_) { return false; } } // NEW
        function canGenerate() { return active() && (kind !== 'crop' || !checking && !['missing', 'storage-error'].includes(states?.openai)); } // NEW: failed status reads defer to native generation; only checking and confirmed prerequisites block crops.
        function render() { // NEW
            messages.replaceChildren(); // NEW
            if (checking) { messages.textContent = 'Checking API keys…'; host.hidden = false; return; } // NEW
            if (failed) { const row = doc.createElement('p'); row.append(doc.createTextNode('Couldn’t check API keys. ')); const retry = doc.createElement('button'); retry.type = 'button'; retry.textContent = 'Retry'; window.Trellis?.ui?.applyButtonStyle?.(retry, 'action'); retry.setAttribute('aria-label', 'Retry API key status check'); retry.addEventListener('click', () => refresh()); row.append(retry); messages.append(row); } // CHANGE
            else for (const provider of providers) { // NEW
                const state = states[provider]; if (state === 'configured') continue; // NEW
                const label = provider === 'openai' ? 'OpenAI' : 'FoodData Central', row = doc.createElement('p'), link = doc.createElement('button'); row.dataset.apiKeyProvider = provider; // NEW
                const text = state === 'storage-error' ? label + ' API key storage needs attention. ' : provider === 'fdc' ? 'Nutrition lookup uses a shared demo quota. A personal key provides your own quota. ' : kind === 'city' ? 'OpenAI city labels are optional. ' : 'An OpenAI key is required for crop generation. '; // NEW
                row.append(doc.createTextNode(text)); link.type = 'button'; window.Trellis?.ui?.applyButtonStyle?.(link, 'open'); link.textContent = state === 'storage-error' ? 'Manage API keys' : 'Add ' + label + ' key'; link.setAttribute('aria-label', state === 'storage-error' ? 'Manage ' + label + ' API key' : 'Add ' + label + ' API key'); // CHANGE
                link.addEventListener('click', () => { // NEW
                    if (!active()) return; // NEW
                    const action = ui.actions.get('trellisApiKeys'); if (!action) return; // NEW
                    action.funct({ provider, async onClose() { // NEW: retain the mounted editor and recheck before restoring focus; never start generation here.
                        await refresh(); if (!active() || ui.dialog && !ui.dialog.container.contains(container)) return; // NEW
                        const target = messages.querySelector('[data-api-key-provider="' + provider + '"] button') || focusTarget(), focus = target && !target.disabled ? target : messages.querySelector('button'); focus?.focus(); // CHANGE: an optional key can disappear while the required OpenAI action is still disabled.
                    } }); // NEW
                }); // NEW
                row.append(link); messages.append(row); // NEW
            } // NEW
            host.hidden = !messages.children.length; // NEW
        } // NEW
        /** Request ownership and the editor's existing scope guard reject stale profile/editor responses. */ // NEW
        async function refresh() { // NEW
            if (!active()) return; const request = ++version, owns = () => request === version && active(); // NEW
            checking = true; failed = false; states = null; render(); onChange(); // NEW
            try { // NEW
                const result = await bridge.status(); if (!owns()) return; // NEW
                if (!providers.every(provider => ['configured', 'missing', 'storage-error'].includes(result.providers?.[provider]))) throw new Error('Invalid key status.'); // NEW
                states = Object.fromEntries(providers.map(provider => [provider, result.providers[provider]])); // NEW: retain no identity token or secret values.
            } catch (_) { if (owns()) failed = true; } // NEW
            finally { if (owns()) { checking = false; render(); onChange(); } } // NEW
        } // NEW
        const mounting = new window.MutationObserver(() => { if (container.isConnected) { mounting.disconnect(); refresh(); } }); // NEW: editor controllers are installed before their native dialog is mounted.
        render(); if (container.isConnected) refresh(); else mounting.observe(doc.body, { childList: true, subtree: true }); // NEW
        return { canGenerate, refresh, dispose() { disposed = true; version++; mounting.disconnect(); host.remove(); } }; // NEW
    } // NEW
    ui.__trellisApiKeysUI = { installNotice }; // NEW: scoped to this editor UI, with no new native or secret-reading API.
    // NEW: discard unsaved inputs on any authentication change, including re-login to the same profile.
    const keyDisposers = window.trellisIdentity ? [window.trellisIdentity.onStatus(close), window.trellisIdentity.onLocked(close)] : []; // CHANGE
    function disposeKeys() { close(); keyDisposers.splice(0).forEach(unsubscribe => unsubscribe?.()); } // CHANGE
    const graph = ui.editor?.graph, destroyKeysGraph = graph?.destroy; // CHANGE
    if (graph) graph.destroy = function () { disposeKeys(); return destroyKeysGraph?.apply(this, arguments); }; // CHANGE
    (ui.destroyFunctions ||= []).push(disposeKeys); // CHANGE: Settings-only hosts and the native editor share an idempotent disposer.
    const action = ui.actions.addAction('trellisApiKeys', show); action.label = 'API keys…';
    const extras = ui.menus.get('extras');
    if (extras) { const original = extras.funct; extras.funct = function (menu, parent) { original.apply(this, arguments); ui.menus.addMenuItems(menu, ['-', 'trellisApiKeys'], parent); }; }
});
