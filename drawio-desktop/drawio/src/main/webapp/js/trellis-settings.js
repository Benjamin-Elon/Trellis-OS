/** Shared Settings shell. Project drafts and immediate personal preferences have distinct save boundaries. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const performanceDefaults = Object.freeze({ perPlanting: 200, total: 1000, expandedGroups: 2 }); // NEW
    const performanceRanges = Object.freeze({ perPlanting: [0, 1000], total: [0, Number.MAX_SAFE_INTEGER], expandedGroups: [1, 10] }); // NEW
    const performanceSessions = new Map(), performanceControllers = new WeakMap(); // NEW
    const performancePrefix = 'trellis.performance.v1:'; // NEW
    /** Performance limits reuse authenticated, field-addressed device preferences. */ // CHANGE
    function installPerformance(ui) { // CHANGE
        if (performanceControllers.has(ui)) return performanceControllers.get(ui); const prefs=root.TrellisPreferences.install(ui), listeners=new Set(); // CHANGE
        const bucket=() => prefs.bucket('performance', [], {global:true}); // CHANGE
        const api={ // CHANGE
            get() { const current=bucket(), result={ ...performanceDefaults }; for (const [field,[min,max]] of Object.entries(performanceRanges)) { const value=current.read(field,result[field]); if (Number.isSafeInteger(value) && value>=min && value<=max) result[field]=value; } return {...result,ready:prefs.context().ready,warning:current.warning}; }, // CHANGE
            set(patch) { for (const [field,value] of Object.entries(patch)) { const range=performanceRanges[field]; if (!range || !Number.isSafeInteger(value) || value<range[0] || value>range[1]) throw new Error('Enter a whole number from '+(range?.[0] ?? 0)+' to '+(range?.[1] ?? 0)+'.'); } bucket().patch(patch); return api.get(); }, // CHANGE
            subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } // CHANGE
        }; // CHANGE
        const unsubscribe=prefs.subscribe(reason => { if (reason.identity || reason.reset || reason.storage != null || reason.changed?.includes('\"performance\"')) for (const listener of listeners) listener(api.get()); }); // CHANGE
        ui.editor.graph.addListener?.(root.mxEvent?.DESTROY || 'destroy', () => { unsubscribe(); listeners.clear(); performanceControllers.delete(ui); }); performanceControllers.set(ui,api); return api; // CHANGE
    } // CHANGE
    root.TrellisPerformance = Object.freeze({ install: installPerformance, defaults: performanceDefaults }); // NEW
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
        element('p', 'Performance and other toggles save immediately. Cancel does not undo them. Use Save profile or Save reference city for those sections.', panel).className = 'trellis-settings-note'; // CHANGE: include immediate performance saves while retaining explicit profile/location actions.
        cleanups.push(mountPerformance(ui, section('preferences', 'Performance'))); // NEW
        function checkbox(parent, label, get, set, available) { // NEW
            const wrap = element('label', null, parent); wrap.className = 'trellis-settings-check'; const input = element('input', null, wrap); input.type = 'checkbox'; wrap.append(document.createTextNode(label)); // NEW
            const refresh = () => { input.checked = !!get(); input.disabled = !available; }; refresh(); controls.push(refresh); // NEW
            input.addEventListener('change', () => { set(input.checked); refresh(); }); return input; // NEW
        } // NEW
        const appearance = section('preferences', 'Appearance'); // NEW
        checkbox(appearance, 'Night mode', () => theme?.getNightMode(), value => theme.setNightMode(value), !!theme); // CHANGE
        const fixedShell = element('p', 'Editor layout and language are application-wide. Personal theme and language choices are unavailable for now.', appearance); fixedShell.className = 'trellis-settings-note'; // NEW
        for (const [label, value] of [['Editor layout', 'Trellis'], ['Language', 'System language']]) { const row = element('label', label + ' ', appearance), control = element('select', null, row); element('option', value, control); control.disabled = true; control.setAttribute('aria-label', label); } // NEW
        if (root.TrellisPreferences.mountEditorPreferenceStatus) { // CHANGE
            cleanups.push(root.TrellisPreferences.mountEditorPreferenceStatus(ui, element('div', null, appearance))); // CHANGE: the banner and Settings share explanations, ownership guards, Retry, and Discard.
        } // NEW
        // CHANGE: Display units is mounted with Garden controls, above Your layout defaults.
        const resetSection=section('preferences','Reset your device preferences'), resetStatus=element('p',null,resetSection); resetStatus.setAttribute('role','status'); // NEW
        resetSection.append(button('Reset your preferences', async () => { try { const owner=root.TrellisPreferences.global().context(), session=await root.trellisIdentity?.getSession?.(); if (session) await root.trellisIdentity.devicePreferences({...session,reset:true}); root.TrellisPreferences.resetCurrent(owner); root.TrellisPreferences.applyEditorPreferences?.(ui); resetStatus.textContent='Your device preferences were reset and applied.'; } catch(error) { resetStatus.textContent=error.message; } },'danger')); // CHANGE
        const help = section('preferences', 'Help'); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'preferences-switches': help }); // NEW
        checkbox(help, 'Show contextual help', () => quickstart?.getShowHelp(), value => quickstart.setShowHelp(value), !!quickstart); // NEW
        checkbox(help, 'Hide Quickstart offers', () => quickstart?.getPreferences?.().suppressed, value => quickstart.setPreferences({ suppressed: value }), !!quickstart?.setPreferences); // NEW
        checkbox(section('preferences', 'Narration'), 'Read guidance aloud', () => quickstart?.getPreferences?.().readAloud, value => quickstart.setPreferences({ readAloud: value }), !!quickstart?.setPreferences); // NEW
        const refresh = () => controls.forEach(update => update()); // NEW
        for (const event of ['trellisDialogThemeChanged', 'trellisQuickstartPreferencesChanged', 'trellisQuickstartHelpChanged', 'trellisUsersSessionChanged']) { root.addEventListener(event, refresh); cleanups.push(() => root.removeEventListener(event, refresh)); } // NEW
        const location = section('preferences', 'Location'), content = element('div', null, location), status = element('p', 'Loading personal reference city…', location); status.className = 'trellis-settings-note'; status.setAttribute('role', 'status'); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'preferences-location': location }); // CHANGE
        if (root.TrellisProfileUI && root.trellisIdentity?.getProfile) { const profile = section('preferences', 'Personal profile'); root.TrellisQuickstartCatalog?.bindControls({ 'preferences-profile': profile }); cleanups.push(root.TrellisProfileUI.mountSettings(profile, { ui })); } // CHANGE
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
    /** Immediate local controls mirror the established preference save boundary and dialog styling. */ // NEW
    function mountPerformance(ui, parent) { // NEW
        const controller = installPerformance(ui), inputs = []; // NEW
        element('p', 'Applies to your projects on this device. Each open project has its own budget.', parent).className = 'trellis-settings-note'; // NEW
        for (const [key, label] of [['perPlanting', 'Maximum circles per planting:'], ['total', 'Maximum circles per project:'], ['expandedGroups', 'Maximum expanded garden/workspace groups:']]) { // NEW
            const row = element('div', null, parent); row.style.cssText = 'display:flex;align-items:center;gap:8px;margin:8px 0'; // NEW
            const caption = element('label', label, row); caption.style.cssText = 'flex:0 0 48%;min-width:0'; // NEW
            const input = element('input', null, row); input.type = 'number'; input.step = '1'; [input.min, input.max] = performanceRanges[key].map(String); input.style.cssText = 'flex:1;width:0;min-width:0'; // NEW
            input.id = 'trellis-performance-' + root.crypto.randomUUID(); input.dataset.performanceSetting = key; caption.htmlFor = input.id; // NEW
            const error = element('p', null, parent); error.className = 'trellis-settings-error'; error.id = input.id + '-error'; error.hidden = true; error.setAttribute('role', 'alert'); input.setAttribute('aria-describedby', error.id); // NEW
            input.addEventListener('change', () => { // NEW
                try { if (!input.value.trim()) throw new Error('Enter a whole number.'); controller.set({ [key]: Number(input.value) }); error.hidden = true; input.removeAttribute('aria-invalid'); } // NEW
                catch (failure) { error.textContent = failure.message; error.hidden = false; input.setAttribute('aria-invalid', 'true'); } // NEW
            }); // NEW
            inputs.push({ key, input, error }); // NEW
        } // NEW
        for (const text of ['The active garden gets priority. Other plantings use summaries when limits are reached.', 'Set either circle limit to 0 to use summaries only.', 'Linked garden and workspace modules count as one group. Range: 1–10.']) element('p', text, parent).className = 'trellis-settings-note'; // NEW
        const warning = element('p', null, parent); warning.className = 'trellis-settings-note'; warning.setAttribute('role', 'status'); // NEW
        const refresh = values => { // NEW
            for (const { key, input, error } of inputs) { input.value = String(values[key]); input.disabled = !values.ready; error.hidden = true; input.removeAttribute('aria-invalid'); } // NEW
            warning.textContent = values.warning; warning.hidden = !values.warning; // NEW
        }; // NEW
        refresh(controller.get()); return controller.subscribe(refresh); // NEW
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
            if (key !== 'garden') { panel.dataset.quickstartInline = '1'; root.TrellisQuickstartCatalog?.bindSurface(panel, key === 'project' ? 'project-settings' : 'preferences'); } // CHANGE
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
