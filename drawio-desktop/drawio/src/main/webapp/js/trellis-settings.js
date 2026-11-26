/** Shared Settings shell. Project drafts and immediate personal preferences have distinct save boundaries. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    function element(tag, text, parent) { const node = document.createElement(tag); if (text) node.textContent = text; parent?.append(node); return node; } // NEW
    function button(label, action, variant = 'open') { // NEW
        const node = element('button', label); node.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(node, variant); node.addEventListener('click', action); return node; // NEW
    } // NEW
    /** Layout only: action colors remain owned by the shared semantic button contract. */ // NEW
    function installStyles() { // NEW
        if (document.getElementById('trellis-settings-style')) return; // NEW
        const style = element('style'); style.id = 'trellis-settings-style'; // NEW
        style.textContent = `.trellis-settings-dialog{box-sizing:border-box;width:100%;min-width:0;flex:1;padding:16px;display:flex;flex-direction:column;max-height:calc(100vh - 100px);color:var(--trellis-surface-ink,#3D352C)}
.trellis-settings-dialog [hidden]{display:none!important}.trellis-settings-title{font-size:22px;font-weight:600;margin:0 0 18px}.trellis-settings-tabs{display:flex;gap:6px;border-bottom:1px solid var(--trellis-surface-border,#D7CBBA);padding-bottom:10px;flex-shrink:0}.trellis-settings-tabs button{white-space:nowrap}.trellis-settings-body{overflow:auto;min-height:0;flex:1;padding:0 2px 6px}.trellis-settings-section{margin:12px 0;padding:10px;border:1px solid var(--trellis-surface-border,#D7CBBA);border-radius:6px;background:var(--trellis-surface-base,#FFFDFA)}.trellis-settings-section h3{font-size:16px;margin:0 0 8px}.trellis-settings-section input:not([type=checkbox]),.trellis-settings-section select{box-sizing:border-box;min-width:0;max-width:100%;border:1px solid var(--trellis-control-border,#9b8c78);border-radius:4px;padding:3px 8px;background:var(--trellis-surface-base,#FFFDFA);color:var(--trellis-surface-ink,#3D352C)}.trellis-settings-section label{line-height:1.4}.trellis-settings-check{display:flex;align-items:center;gap:8px;margin:8px 0}.trellis-settings-note{font-size:12px;line-height:1.5;color:var(--trellis-surface-muted,#6B6054);margin:10px 0}.trellis-settings-error{color:var(--trellis-red,#b91c1c);margin:10px 0}.trellis-settings-footer{display:flex;justify-content:flex-end;gap:8px;flex-shrink:0;border-top:1px solid var(--trellis-surface-border,#D7CBBA);padding-top:12px}.trellis-settings-footer-note{margin-right:auto;max-width:70%;font-size:12px;line-height:1.4}.trellis-settings-location>label{display:flex;flex-direction:column;gap:8px}.trellis-settings-location .trellis-city-picker{width:100%}`; // NEW
        document.head.append(style); // NEW
    } // NEW
    /** Mount the existing preference controllers; never write personal choices to the graph. */ // NEW
    function mountPreferences(ui, panel, section) { // NEW
        const cleanups = [], controls = [], quickstart = ui.editor.graph.__trellisQuickstart || root.Trellis?.quickstart, theme = root.Trellis?.ui?.dialogTheme; // NEW
        element('p', 'Personal preferences save immediately. Cancel does not undo them.', panel).className = 'trellis-settings-note'; // NEW
        function checkbox(parent, label, get, set, available) { // NEW
            const wrap = element('label', null, parent); wrap.className = 'trellis-settings-check'; const input = element('input', null, wrap); input.type = 'checkbox'; wrap.append(document.createTextNode(label)); // NEW
            const refresh = () => { input.checked = !!get(); input.disabled = !available; }; refresh(); controls.push(refresh); // NEW
            input.addEventListener('change', () => { set(input.checked); refresh(); }); return input; // NEW
        } // NEW
        checkbox(section('preferences', 'Appearance'), 'Night mode', () => theme?.getNightMode(), value => theme.setNightMode(value), !!theme); // NEW
        const help = section('preferences', 'Help'); // NEW
        checkbox(help, 'Show contextual help', () => quickstart?.getShowHelp(), value => quickstart.setShowHelp(value), !!quickstart); // NEW
        checkbox(help, 'Hide Quickstart offers', () => quickstart?.getPreferences?.().suppressed, value => quickstart.setPreferences({ suppressed: value }), !!quickstart?.setPreferences); // NEW
        checkbox(section('preferences', 'Narration'), 'Read guidance aloud', () => quickstart?.getPreferences?.().readAloud, value => quickstart.setPreferences({ readAloud: value }), !!quickstart?.setPreferences); // NEW
        const refresh = () => controls.forEach(update => update()); // NEW
        for (const event of ['trellisDialogThemeChanged', 'trellisQuickstartPreferencesChanged', 'trellisQuickstartHelpChanged', 'trellisUsersSessionChanged']) { root.addEventListener(event, refresh); cleanups.push(() => root.removeEventListener(event, refresh)); } // NEW
        const location = section('preferences', 'Location'), content = element('div', null, location), status = element('p', 'Loading personal reference city…', location); status.className = 'trellis-settings-note'; status.setAttribute('role', 'status'); // NEW
        if (root.TrellisProfileUI && root.trellisIdentity?.getProfile) cleanups.push(root.TrellisProfileUI.mountSettings(section('preferences', 'Personal profile'))); // NEW
        let disposed = false, generation = 0, owner, identityGeneration; // NEW
        /** Async reads and saves stay bound to the identity that opened this preference form. */ // NEW
        async function loadLocation() { // NEW
            const version = ++generation; content.replaceChildren(); // NEW
            try { // NEW
                const session = await root.trellisIdentity?.getSession?.(); if (disposed || version !== generation) return; owner = session?.identityId; identityGeneration = session?.generation; // NEW
                if (!owner || !root.trellisGardenLibrary || !root.TrellisGardenHome?.homeCityField) { status.textContent = 'Log in to set your personal reference city.'; return; } // NEW
                const result = await root.trellisGardenLibrary.getReferenceCity(); if (disposed || version !== generation) return; // NEW
                const state = { session }, field = root.TrellisGardenHome.homeCityField(state, result.city); field.wrap.firstChild.textContent = 'Personal reference city'; content.className = 'trellis-settings-location'; content.append(field.wrap); // NEW
                element('p', "Used to find nearby projects. This does not change the project's growing location.", content).className = 'trellis-settings-note'; // NEW
                const save = button('Save reference city', async () => { // NEW
                    save.disabled = true; // NEW
                    try { // NEW
                        const cityId = field.value(), active = await root.trellisIdentity.getSession(); // NEW
                        if (disposed || version !== generation || active?.identityId !== owner || active?.generation !== identityGeneration) throw new Error('The active user changed. Reopen User Preferences.'); // NEW
                        await root.trellisGardenLibrary.setReferenceCity({ cityId }); if (disposed || version !== generation) return; // NEW
                        status.textContent = 'Reference city saved.'; root.dispatchEvent(new CustomEvent('trellisReferenceCityChanged')); // NEW
                    } catch (error) { if (!disposed && version === generation) status.textContent = error.message; } finally { if (!disposed) save.disabled = false; } // NEW
                }, 'add'); content.append(save); status.textContent = ''; // NEW
            } catch (error) { // NEW
                if (disposed || version !== generation) return; status.textContent = error.message; content.append(button('Retry reference city', loadLocation, 'neutral')); // NEW
            } // NEW
        } // NEW
        const unsubscribe = root.trellisIdentity?.onStatus?.(value => { if (value.session?.identityId !== owner || value.session?.generation !== identityGeneration) { status.textContent = 'Loading personal reference city…'; void loadLocation(); } }); // NEW
        void loadLocation(); return () => { disposed = true; generation++; unsubscribe?.(); cleanups.forEach(cleanup => cleanup()); }; // NEW
    } // NEW
    /** Build the shell without showing it so the existing settings owner can retain lifecycle/transaction control. */ // NEW
    function create(ui, { garden = null, project = true, onTabChange } = {}) { // NEW
        installStyles(); const div = element('div'); div.className = 'trellis-surfaces trellis-settings-dialog'; // NEW
        element('h2', 'Settings', div).className = 'trellis-settings-title'; // NEW
        const tabs = element('div', null, div); tabs.className = 'trellis-settings-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Settings'); // NEW
        const body = element('div', null, div); body.className = 'trellis-settings-body'; // NEW
        const error = element('div', null, body); error.className = 'trellis-settings-error'; error.setAttribute('role', 'alert'); error.hidden = true; // NEW
        const panels = {}, buttons = {}, token = root.crypto.randomUUID(); let preferenceCleanup, selected; // NEW
        for (const [key, label, enabled] of [['project', 'Project', project], ['garden', 'Garden', !!garden], ['preferences', 'User Preferences', true]]) { // NEW
            const tab = button(label, () => activate(key), 'mode'); tab.id = token + '-' + key; tab.dataset.settingsTab = key; tab.setAttribute('role', 'tab'); tab.disabled = !enabled; // NEW
            if (!enabled) tab.title = key === 'garden' ? 'Select a garden and reopen Settings to edit it.' : 'Open a project to edit its settings.'; // NEW
            const panel = element('div', null, body); panel.setAttribute('role', 'tabpanel'); panel.id = tab.id + '-panel'; panel.setAttribute('aria-labelledby', tab.id); tab.setAttribute('aria-controls', panel.id); panels[key] = panel; buttons[key] = tab; tabs.append(tab); // NEW
            tab.addEventListener('keydown', event => { // NEW
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); event.stopPropagation(); // NEW
                const available = Object.keys(buttons).filter(name => !buttons[name].disabled), index = available.indexOf(key), next = event.key === 'Home' ? available[0] : event.key === 'End' ? available.at(-1) : available[(index + (event.key === 'ArrowLeft' ? -1 : 1) + available.length) % available.length]; activate(next); buttons[next].focus(); // NEW
            }); // NEW
        } // NEW
        const footer = element('div', null, div); footer.className = 'trellis-settings-footer'; // NEW
        const note = element('span', 'OK saves Project and Garden changes together.', footer); note.className = 'trellis-settings-footer-note'; // NEW
        /** Tabs hide their mounted native controls rather than destroying unsaved form state. */ // NEW
        function activate(key) { // NEW
            if (!buttons[key] || buttons[key].disabled) return; selected = key; // NEW
            for (const name of Object.keys(panels)) { panels[name].hidden = name !== key; buttons[name].setAttribute('aria-selected', String(name === key)); buttons[name].tabIndex = name === key ? 0 : -1; root.Trellis?.ui?.applyButtonStyle?.(buttons[name], 'mode', { active: name === key }); } // NEW
            div.dataset.settingsTab = key; body.scrollTop = 0; onTabChange?.(key); // NEW
            if (key === 'preferences' && !preferenceCleanup) preferenceCleanup = mountPreferences(ui, panels.preferences, section); // NEW
        } // NEW
        function section(tab, title) { const group = element('section', null, panels[tab]); group.className = 'trellis-settings-section'; element('h3', title, group); return group; } // NEW
        function reveal(node) { const name = Object.keys(panels).find(key => panels[key].contains(node)); if (name) activate(name); } // NEW
        div.addEventListener('trellisSettingsReveal', event => reveal(event.detail?.target)); // NEW
        div.addEventListener('focusin', event => { if (event.target.closest('[role=tabpanel]')?.hidden) reveal(event.target); }); // NEW
        return { div, panels, footer, error, section, activate, reveal, get tab() { return selected; }, dispose() { preferenceCleanup?.(); } }; // NEW
    } // NEW
    /** Account entry works before a project is open; project forms retain their existing owner. */ // NEW
    async function open(ui, options = {}) { // NEW
        const graph = ui.editor.graph; // NEW
        if (ui.getCurrentFile?.() && graph.__trellisSettings) return graph.__trellisSettings.open(options); // NEW
        const shell = create(ui, { project: false }); shell.footer.append(button('Cancel', () => ui.hideDialog(), 'close'), button('OK', () => ui.hideDialog(), 'add')); // NEW
        ui.showDialog(shell.div, 700, Math.min(730, root.innerHeight - 120), true, true, () => shell.dispose()); shell.activate('preferences'); // NEW
    } // NEW
    root.TrellisSettings = Object.freeze({ create, open }); // NEW
})(window); // NEW
