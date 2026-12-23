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
        let disposed = false; // CHANGE
        function disposePerformance() { if (disposed) return; disposed = true; unsubscribe(); listeners.clear(); performanceControllers.delete(ui); } // CHANGE
        const graph = ui.editor.graph, destroyPerformanceGraph = graph.destroy; // CHANGE
        graph.addListener?.(root.mxEvent?.DESTROY || 'destroy', disposePerformance); // CHANGE
        if (typeof destroyPerformanceGraph === 'function') graph.destroy = function () { disposePerformance(); return destroyPerformanceGraph.apply(this, arguments); }; // CHANGE
        performanceControllers.set(ui,api); return api; // CHANGE
    } // CHANGE
    root.TrellisPerformance = Object.freeze({ install: installPerformance, defaults: performanceDefaults }); // NEW
    function element(tag, text, parent) { const node = document.createElement(tag); if (text) node.textContent = text; parent?.append(node); return node; } // NEW
    function button(label, action, variant = 'open', tooltip) { // NEW // CHANGE: P2 tooltip scope and prerequisites.
        const node = element('button', label); node.type = 'button'; if (tooltip) node.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(node, variant); node.addEventListener('click', action); return node; // NEW // CHANGE: P2 tooltip scope and prerequisites.
    } // NEW
    /** One native picker serves both personal canvas colors; only the active trigger owns its non-modal popover. */ // NEW
    function mountCanvasColors(parent, theme) { // NEW
        const shell = parent.closest('.trellis-settings-dialog'), body = shell.querySelector('.trellis-settings-body'), rows = new Map(); // NEW
        const available = !!theme?.getCanvasColor && !!theme?.setCanvasColor && typeof root.ColorPicker === 'function' && typeof parent.showPopover === 'function'; // NEW
        const popover = element('div', null, parent); popover.className = 'trellis-surfaces trellis-canvas-color-popover'; popover.setAttribute('popover', 'manual'); popover.setAttribute('role', 'dialog'); // NEW
        popover.id = 'trellis-canvas-color-' + root.crypto.randomUUID(); // NEW
        let active = null, dirty = false, disposed = false; // NEW
        const header = element('div', null, popover); header.className = 'trellis-canvas-color-header'; // NEW
        const title = element('strong', null, header); title.id = popover.id + '-title'; popover.setAttribute('aria-labelledby', title.id); // NEW
        const closeButton = button('×', () => close(true), 'neutral'); closeButton.setAttribute('aria-label', 'Close canvas color picker'); header.append(closeButton); // NEW
        const picker = available ? new root.ColorPicker() : null; // NEW
        if (picker) { picker.div.classList.add('trellis-canvas-color-picker'); picker.div.style.colorScheme = 'light'; popover.append(picker.div); } // NEW: native hue/saturation and brightness controls retain their actual colors.
        const hexLabel = element('label', 'Hex color ', popover), hex = element('input', null, hexLabel); hex.type = 'text'; hex.spellcheck = false; hex.autocomplete = 'off'; hex.setAttribute('aria-label', 'Canvas color hex value'); hex.placeholder = '#202729'; // NEW
        const error = element('div', 'Enter a six-digit hex color, such as #202729.', popover); error.id = popover.id + '-error'; error.className = 'trellis-settings-error'; error.hidden = true; error.setAttribute('role', 'status'); hex.setAttribute('aria-describedby', error.id); // NEW
        const presets = element('div', null, popover); presets.className = 'trellis-canvas-color-presets'; presets.setAttribute('role', 'group'); presets.setAttribute('aria-label', 'Canvas color presets'); // NEW
        element('span', 'Presets', presets); const swatches = []; // NEW
        for (const [name, color] of [ // CHANGE: Balanced Spectrum has six light choices followed by six dark choices.
            ['White', '#ffffff'], ['Sage', '#dce6cc'], ['Mint', '#cfe7dd'], ['Sky', '#d5e5f2'], ['Lavender', '#e7dcf0'], ['Peach', '#f0d7c3'], // NEW
            ['Midnight', '#202729'], ['Forest', '#243d30'], ['Teal', '#214047'], ['Navy', '#26364d'], ['Plum', '#432f49'], ['Clay', '#4b342e'] // NEW
        ]) { // NEW
            const swatch = button('', () => commit(color), 'neutral'); swatch.classList.add('trellis-canvas-swatch'); swatch.style.background = color; swatch.title = name + ' ' + color; swatch.setAttribute('aria-label', name); swatch.dataset.canvasColorPreset = color; presets.append(swatch); swatches.push([swatch, color]); // NEW
        } // NEW
        const reset = button('Reset to default', () => { // NEW
            if (!active || disposed) return; dirty = false; // NEW
            if (theme.getCanvasColor(active) !== (active === 'light' ? '#ffffff' : '#202729')) theme.resetCanvasColor(active); // NEW
            refresh(); // NEW
        }, 'neutral'); reset.disabled = !theme?.resetCanvasColor; popover.append(reset); // NEW
        reset.setAttribute('aria-label', 'Reset canvas color to default'); // NEW
        for (const [mode, label] of [['light', 'Light canvas color'], ['midnight', 'Midnight canvas color']]) { // NEW
            const row = element('div', null, parent); row.className = 'trellis-canvas-color-row'; element('span', label, row); // NEW
            const trigger = button('', () => open(mode), 'neutral'); trigger.classList.add('trellis-canvas-color-trigger'); trigger.dataset.canvasColorTrigger = mode; trigger.dataset.colorAvailable = String(available); trigger.disabled = !available; // NEW
            trigger.setAttribute('aria-label', label); trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', popover.id); trigger.setAttribute('aria-expanded', 'false'); // NEW
            const swatch = element('span', null, trigger); swatch.className = 'trellis-canvas-color-preview'; swatch.setAttribute('aria-hidden', 'true'); // NEW
            const value = element('span', null, trigger); value.id = popover.id + '-' + mode; trigger.setAttribute('aria-describedby', value.id); // NEW
            element('span', '▾', trigger).setAttribute('aria-hidden', 'true'); row.append(trigger); rows.set(mode, { trigger, swatch, value, label }); // NEW
        } // NEW
        /** Quiet native updates avoid picker → preference → picker feedback and preserve partial hex drafts. */ // NEW
        function refresh() { // NEW
            if (disposed) return; // NEW
            for (const [mode, row] of rows) { const color = theme?.getCanvasColor?.(mode) || (mode === 'light' ? '#ffffff' : '#202729'); row.swatch.style.background = color; row.value.textContent = color; } // NEW
            if (!active) return; const color = theme.getCanvasColor(active); picker.fromString(color, true); // NEW
            if (!dirty) { hex.value = color; hex.removeAttribute('aria-invalid'); error.hidden = true; } // NEW
            for (const [swatch, preset] of swatches) swatch.setAttribute('aria-pressed', String(color === preset)); // NEW
            position(); // NEW
        } // NEW
        function commit(color) { // NEW
            if (!active || disposed || !/^#[0-9a-f]{6}$/i.test(color)) return; dirty = false; color = color.toLowerCase(); // NEW
            if (theme.getCanvasColor(active) !== color) theme.setCanvasColor(active, color); refresh(); // NEW
        } // NEW
        /** Top-layer coordinates are viewport-relative even though the Settings dialog is transformed and clips children. */ // NEW
        function position() { // NEW
            if (!active || disposed) return; const anchor = rows.get(active).trigger.getBoundingClientRect(); // NEW
            const width = Math.min(270, Math.max(0, root.innerWidth - 16)); popover.style.width = width + 'px'; popover.style.maxHeight = Math.max(0, root.innerHeight - 16) + 'px'; // NEW
            const height = popover.getBoundingClientRect().height, below = anchor.bottom + 6, top = below + height <= root.innerHeight - 8 ? below : anchor.top - height - 6; // NEW
            popover.style.left = Math.max(8, Math.min(anchor.left, root.innerWidth - width - 8)) + 'px'; popover.style.top = Math.max(8, Math.min(top, root.innerHeight - height - 8)) + 'px'; // NEW
        } // NEW
        function close(restoreFocus = false) { // NEW
            if (!active) return; const trigger = rows.get(active).trigger; active = null; dirty = false; trigger.setAttribute('aria-expanded', 'false'); // CHANGE
            picker.div.dispatchEvent(new root.MouseEvent('mouseleave')); if (popover.isConnected) popover.hidePopover(); // NEW: cancel the native picker's private drag state before reusing it for another theme.
            if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true }); // NEW
        } // NEW
        function open(mode) { // NEW
            if (!available || disposed) return; if (active === mode) { close(true); return; } close(); // NEW
            active = mode; dirty = false; title.textContent = rows.get(mode).label; rows.get(mode).trigger.setAttribute('aria-expanded', 'true'); // NEW
            refresh(); popover.showPopover(); position(); hex.focus({ preventScroll: true }); hex.select(); // NEW
        } // NEW
        const onPickerChange = (_sender, event) => commit(event.getProperty('color')); // NEW
        picker?.addListener('change', onPickerChange); // NEW
        hex.addEventListener('input', () => { // NEW
            const value = hex.value.trim(); dirty = true; // NEW
            if (/^#?[0-9a-f]{6}$/i.test(value)) commit(value.startsWith('#') ? value : '#' + value); // NEW
            else { hex.setAttribute('aria-invalid', 'true'); error.hidden = false; position(); } // CHANGE
        }); // NEW
        hex.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); }); // NEW: Settings must not treat hex entry as dialog confirmation.
        const outside = event => { if (active && !popover.contains(event.target) && ![...rows.values()].some(row => row.trigger.contains(event.target))) close(); }; // NEW
        const escape = event => { if (active && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(true); } }; // NEW
        const dismiss = () => close(); // NEW
        const isolate = event => event.stopPropagation(); // NEW
        const events = [[document, 'pointerdown', outside, true], [document, 'focusin', outside, true], [document, 'keydown', escape, true], [body, 'scroll', dismiss], [shell, 'trellisSettingsTabChanged', dismiss], [root, 'resize', position], [root, 'trellisUsersSessionChanged', dismiss]]; // NEW
        for (const name of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup']) events.push([popover, name, isolate]); // NEW: picker gestures never reach graph shortcuts or the native dialog Escape handler.
        for (const [target, name, handler, capture] of events) target.addEventListener(name, handler, capture); // NEW
        refresh(); // NEW
        return { refresh, dispose() { close(); disposed = true; for (const [target, name, handler, capture] of events) target.removeEventListener(name, handler, capture); picker?.removeListener(onPickerChange); root.mxEvent?.release?.(popover); popover.remove(); } }; // NEW
    } // NEW
    /** Shared by Add Garden and first settings. Only authorized templates can be copied. */
    function gardenSourcePicker() {
        const picker = root.TrellisGardenPicker.single('Start from'), choices = new Map();
        const { control } = picker;
        const options = { defaults: 'Trellis defaults', grouped: true };
        picker.setOptions([], options);
        picker.setValue('');
        control.disabled = true;
        async function populate(sources) {
            for (const template of sources) choices.set(JSON.stringify(template.source), template);
            const communities = choices.size ? await root.TrellisGardenPicker.directory() : [];
            picker.setOptions(Array.from(choices, ([key, template]) => ({
                key, diagramId: template.source.diagramId, projectName: template.projectName || 'Current project',
                name: template.gardenName || template.name
            })), { ...options, communities });
            control.disabled = false;
        }
        return { control, populate, close: picker.close, get selected() { return choices.get(control.value); } };
    }
    /** Layout only: action colors remain owned by the shared semantic button contract. */ // NEW
    function installStyles() { // NEW
        if (document.getElementById('trellis-settings-style')) return; // NEW
        const style = element('style'); style.id = 'trellis-settings-style'; // NEW
        style.textContent = `.trellis-settings-dialog{box-sizing:border-box;width:100%;min-width:0;flex:1;padding:16px;display:flex;flex-direction:column;max-height:calc(100vh - 100px);color:var(--trellis-surface-ink,#3D352C)}
.trellis-settings-dialog [hidden]{display:none!important}.trellis-settings-title{font-size:22px;font-weight:600;margin:0 0 18px}.trellis-settings-tabs{display:flex;gap:6px;border-bottom:1px solid var(--trellis-surface-border,#D7CBBA);padding-bottom:10px;flex-shrink:0}.trellis-settings-tabs button{white-space:nowrap}.trellis-settings-body{overflow:auto;min-height:0;flex:1;padding:0 2px 6px}.trellis-settings-section{margin:12px 0;padding:10px;border:1px solid var(--trellis-surface-border,#D7CBBA);border-radius:6px;background:var(--trellis-surface-base,#FFFDFA)}.trellis-settings-section h3{font-size:16px;margin:0 0 8px}.trellis-settings-section input:not([type=checkbox]),.trellis-settings-section select{box-sizing:border-box;min-width:0;max-width:100%;border:1px solid var(--trellis-control-border,#9b8c78);border-radius:4px;padding:3px 8px;background:var(--trellis-surface-base,#FFFDFA);color:var(--trellis-surface-ink,#3D352C)}.trellis-settings-section label{line-height:1.4}.trellis-settings-check{display:flex;align-items:center;gap:8px;margin:8px 0}.trellis-settings-note{font-size:12px;line-height:1.5;color:var(--trellis-surface-muted,#6B6054);margin:10px 0}.trellis-settings-error{color:var(--trellis-red,#b91c1c);margin:10px 0}.trellis-settings-footer{display:flex;justify-content:flex-end;gap:8px;flex-shrink:0;border-top:1px solid var(--trellis-surface-border,#D7CBBA);padding-top:12px}.trellis-settings-footer-note{margin-right:auto;max-width:70%;font-size:12px;line-height:1.4}.trellis-settings-location>label{display:flex;flex-direction:column;gap:8px}.trellis-settings-location .trellis-city-picker{width:100%}`; // NEW
        style.textContent += `
.trellis-canvas-color-row{display:flex;align-items:center;flex-wrap:wrap;gap:12px;margin:12px 0}.trellis-canvas-color-trigger{display:inline-flex;align-items:center;gap:8px;min-width:142px;justify-content:space-between}.trellis-canvas-color-preview{display:inline-block;width:20px;height:20px;border:1px solid var(--trellis-control-border,#8c7a65);border-radius:3px;flex-shrink:0} /* NEW */
.trellis-canvas-color-popover{position:fixed;inset:auto;margin:0;box-sizing:border-box;padding:12px;max-width:calc(100vw - 16px);overflow:auto;border:1px solid var(--trellis-surface-border,#e2d9cc);border-radius:8px;background:var(--trellis-surface-base,#fffdfa);color:var(--trellis-surface-ink,#3d352c);box-shadow:0 4px 20px #0003;font:12px Arial,sans-serif}.trellis-canvas-color-header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}.trellis-canvas-color-header button{font-size:18px;padding:0 6px}.trellis-canvas-color-popover>label{display:flex;align-items:center;gap:8px;margin:10px 0}.trellis-canvas-color-popover input{width:110px} /* NEW */
.trellis-canvas-color-presets{display:grid;grid-template-columns:repeat(6,28px);align-items:center;gap:8px;margin:12px 0}.trellis-canvas-color-presets>span{grid-column:1/-1}.trellis-canvas-color-presets .trellis-canvas-swatch{box-sizing:border-box;width:28px;height:28px;padding:0;border:2px solid var(--trellis-control-border,#8c7a65);color-scheme:light}.trellis-canvas-swatch[aria-pressed=true]{outline:2px solid var(--trellis-focus,#2563eb);outline-offset:2px} /* CHANGE: keep the twelve presets in two rows of six at every interface scale. */
.trellis-settings-dialog.trellis-setup{height:min(730px,calc(100vh - 120px))}
.trellis-setup .trellis-settings-title{margin-bottom:4px}
.trellis-setup-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--trellis-surface-muted)}
.trellis-setup-steps{display:flex;list-style:none;align-items:center;padding:0 0 12px;margin:14px 0 0;border-bottom:1px solid var(--trellis-surface-border);font-size:14px}
.trellis-setup-steps li{display:flex;align-items:center;gap:6px}
.trellis-setup-steps li+li{flex:1}
.trellis-setup-steps li+li:before{content:'';flex:1;height:2px;background:var(--trellis-surface-border);margin-left:6px}
.trellis-setup-steps span{border:1px solid var(--trellis-control-border);border-radius:50%;width:22px;line-height:22px;text-align:center;flex:none}
.trellis-setup-steps [aria-current]{font-weight:bold;color:var(--trellis-teal,#155e75)}
.trellis-setup-steps [aria-current] span{background:var(--trellis-teal-soft,#ecfeff);border-color:currentColor}
.trellis-setup select{flex:1}
.trellis-setup-beds{display:grid;gap:4px 24px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));margin:6px 0 10px;border-bottom:1px solid var(--trellis-surface-border);padding-bottom:8px}
.trellis-setup-beds label{flex:1!important}
.trellis-setup input:disabled{opacity:.6}
.trellis-setup input[type=checkbox]{accent-color:var(--trellis-teal,#155e75)}
.trellis-setup [data-setup-panel=project]>h3{margin:12px 0 4px}
.trellis-setup [data-setup-panel=project]>.trellis-settings-note{margin:0 0 10px}
.trellis-setup .trellis-location summary{padding:2px 0}
.trellis-setup .trellis-climate-info{font-weight:600}
.trellis-setup-frost{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px;margin:0;padding:9px 12px;background:var(--trellis-teal-soft,#ecfeff);border-radius:6px}
.trellis-setup-frost dt{font-size:12px}
.trellis-setup-frost dd{margin:3px 0 0;font-size:16px;font-weight:600}
.trellis-setup details>summary{cursor:pointer}
.trellis-setup-use{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px;margin-bottom:14px}
.trellis-setup-use label{border:1px solid var(--trellis-control-border);padding:14px;border-radius:6px;cursor:pointer;display:grid;align-content:start;gap:10px}
.trellis-setup-use label:has(:checked){background:var(--trellis-teal-soft,#ecfeff);box-shadow:inset 0 0 0 2px var(--trellis-teal,#155e75);border-color:transparent}
.trellis-setup-use strong{font-size:16px}
.trellis-setup-use input[type=radio]{margin:0 8px 0 0;accent-color:var(--trellis-teal,#155e75)}
.trellis-setup-use span{white-space:pre-line}
.trellis-setup .trellis-settings-footer{align-items:center}
.trellis-setup .trellis-settings-footer>:first-child{margin-right:auto}
`; // NEW
        document.head.append(style); // NEW
    } // NEW
    function currencyControls(parent, preference, saveChoice) {
        const { country, automatic, override, codes } = preference;
        const names = new Intl.DisplayNames(undefined, { type: 'currency' });
        const options = codes.map(code => [code, code + ' — ' + names.of(code)]);
        const info = automatic ? country + ' · ' + automatic + ' (' + names.of(automatic) + ')' :
            (country || 'No home country') + ' · Choose a currency manually or update your reference city.';
        element('p', info, parent).className = 'trellis-settings-note';
        const row = element('div', null, parent);
        row.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px';
        const search = element('input', null, row), select = element('select', null, row);
        search.type = 'search';
        search.placeholder = 'Search currencies';
        search.setAttribute('aria-label', 'Search currencies');
        search.style.cssText = 'min-width:0;flex:1 1 130px';
        select.setAttribute('aria-label', 'Preferred currency');
        select.style.cssText = 'min-width:0;flex:2 1 245px';
        const save = button('Save currency', async () => {
            search.disabled = select.disabled = save.disabled = true;
            try { await saveChoice(select.value || null); }
            catch (error) { message.textContent = error.message; }
            finally { search.disabled = select.disabled = false; update(); }
        }, 'add');
        row.append(save);
        const message = element('p', null, parent);
        message.setAttribute('role', 'status');
        message.className = 'trellis-settings-note';
        const update = () => {
            save.disabled = select.selectedIndex < 0 || (!automatic && !select.value) || (select.value || null) === override;
        };
        function filter() {
            const query = search.value.trim().toLocaleLowerCase();
            const selected = select.value || override || '';
            select.replaceChildren();
            if (!query) {
                const auto = element('option', automatic ? 'Automatic — based on home country' : 'Choose a currency', select);
                auto.value = '';
                auto.disabled = !automatic;
            }
            for (const [code, label] of options) {
                if (label.toLocaleLowerCase().includes(query)) element('option', label, select).value = code;
            }
            select.value = selected;
            if (select.selectedIndex < 0 && select.length) select.selectedIndex = 0;
            message.textContent = !select.length ? 'No matching currencies.' :
                'Your choice syncs across linked desktops. Existing prices and payments stay in their original currencies.';
            update();
        }
        search.addEventListener('input', filter);
        select.addEventListener('change', update);
        filter();
        return message;
    }
    /** Mount the existing preference controllers; never write personal choices to the graph. */ // NEW
    function mountPreferences(ui, panel, section) { // NEW
        const cleanups = [], controls = [], quickstart = ui.editor.graph.__trellisQuickstart || root.Trellis?.quickstart, theme = root.Trellis?.ui?.dialogTheme; // NEW
        element('p', 'Performance and other toggles save immediately. Cancel does not undo them. Save your profile, reference city and currency in their own sections.', panel).className = 'trellis-settings-note';
        if (root.TrellisProjectLicense?.preferenceField) {
            const defaults = section('preferences', 'New projects');
            const preference = root.TrellisProjectLicense.preferenceField(ui);
            defaults.append(preference.label);
            preference.input.addEventListener('change', () => preference.save());
            controls.push(preference.refresh);
            cleanups.push(root.TrellisPreferences.install(ui).subscribe(reason => {
                if (reason.reset) preference.refresh();
            }));
        }
        cleanups.push(mountPerformance(ui, section('preferences', 'Performance'))); // NEW
        function checkbox(parent, label, get, set, available) { // NEW
            const wrap = element('label', null, parent); wrap.className = 'trellis-settings-check'; const input = element('input', null, wrap); input.type = 'checkbox'; wrap.append(document.createTextNode(label)); // NEW
            const refresh = () => { input.checked = !!get(); input.disabled = !available; }; refresh(); controls.push(refresh); // NEW
            input.addEventListener('change', () => { set(input.checked); refresh(); }); return input; // NEW
        } // NEW
        const appearance = section('preferences', 'Appearance'); // NEW
        checkbox(appearance, 'Night mode', () => theme?.getNightMode(), value => theme.setNightMode(value), !!theme); // CHANGE
        const geographic = root.TrellisGeographic?.install(ui); // NEW
        if (geographic) cleanups.push(geographic.mount(appearance, mode => {
            for (const trigger of appearance.querySelectorAll(".trellis-canvas-color-trigger")) trigger.disabled = mode !== "Diagram" || trigger.dataset.colorAvailable !== "true"; // NEW
        })); // NEW
        const canvasColors = mountCanvasColors(appearance, theme); controls.push(canvasColors.refresh); cleanups.push(canvasColors.dispose); geographic?.refreshControls(); // CHANGE // CHANGE
        element('p', 'Night mode switches the whole workspace. Canvas colors are personal and do not change saved artwork or exports. Saved diagram backgrounds take precedence.', appearance).className = 'trellis-settings-note'; // NEW
        const fixedShell = element('p', 'Editor layout and language are application-wide.', appearance); fixedShell.className = 'trellis-settings-note'; // CHANGE
        for (const [label, value] of [['Editor layout', 'Trellis'], ['Language', 'System language']]) { const row = element('label', label + ' ', appearance), control = element('select', null, row); element('option', value, control); control.disabled = true; control.setAttribute('aria-label', label); } // NEW
        if (root.TrellisPreferences.mountEditorPreferenceStatus) { // CHANGE
            cleanups.push(root.TrellisPreferences.mountEditorPreferenceStatus(ui, element('div', null, appearance))); // CHANGE: the banner and Settings share explanations, ownership guards, Retry, and Discard.
        } // NEW
        // CHANGE: Display units is mounted with Garden controls, above Your layout defaults.
        const resetSection=section('preferences','Reset your device preferences'), resetStatus=element('p',null,resetSection); resetStatus.setAttribute('role','status'); // NEW
        resetSection.append(button('Reset your preferences', async () => { try { const owner=root.TrellisPreferences.global().context(), session=await root.trellisIdentity?.getSession?.(); if (session) await root.trellisIdentity.devicePreferences({...session,reset:true}); root.TrellisPreferences.resetCurrent(owner); root.TrellisPreferences.applyEditorPreferences?.(ui); resetStatus.textContent='Your device preferences were reset and applied.'; } catch(error) { resetStatus.textContent=error.message; } },'danger', "Reset the current identity’s preferences on this device and apply the defaults.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        const help = section('preferences', 'Help'); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'preferences-switches': help }); // NEW
        const automatic = checkbox(help, 'Show Quickstart automatically', () => quickstart?.getPreferences?.().automatic !== false, value => quickstart.setPreferences({ automatic: value }), !!quickstart?.setPreferences); // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'preferences-automatic': automatic }); // CHANGE
        checkbox(section('preferences', 'Narration'), 'Read guidance aloud', () => quickstart?.getPreferences?.().readAloud, value => quickstart.setPreferences({ readAloud: value }), !!quickstart?.setPreferences); // NEW
        const refresh = () => controls.forEach(update => update()); // NEW
        for (const event of ['trellisDialogThemeChanged', 'trellisQuickstartPreferencesChanged', 'trellisQuickstartHelpChanged', 'trellisUsersSessionChanged']) { root.addEventListener(event, refresh); cleanups.push(() => root.removeEventListener(event, refresh)); } // NEW
        const location = section('preferences', 'Location'), content = element('div', null, location), status = element('p', 'Loading personal reference city…', location); status.className = 'trellis-settings-note'; status.setAttribute('role', 'status'); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'preferences-location': location }); // CHANGE
        const currency = element('div', null, section('preferences', 'Currency'));
        let currencyVersion = 0;
        async function loadCurrency(version, changed = false) {
            const token = ++currencyVersion;
            const active = () => !disposed && version === generation && token === currencyVersion;
            function show(preference) {
                currency.replaceChildren();
                const message = currencyControls(currency, preference, async override => {
                    if (!active()) return;
                    const saved = await root.trellisGardenLibrary.setCurrencyPreference({ identityId: owner, generation: identityGeneration, override });
                    if (!active()) return;
                    show(saved).textContent = 'Currency saved · ' + (saved.currency || 'Choose a currency manually.');
                    notify(saved);
                });
                return message;
            }
            function notify({ currency }) {
                root.dispatchEvent(new CustomEvent('trellisCurrencyChanged', { detail: { identityId: owner, currency } }));
            }
            try {
                const preference = await root.trellisGardenLibrary.getCurrencyPreference();
                if (!active()) return;
                show(preference);
                if (changed) notify(preference);
            } catch (error) {
                if (!active()) return;
                currency.textContent = error.message;
                currency.append(button('Retry currency', () => loadCurrency(version, changed)));
            }
        }
        if (root.trellisInviteMail && root.TrellisInvitations?.mailSettings) root.TrellisInvitations.mailSettings(section('preferences', 'Invitation email')); // NEW
        if (root.TrellisProfileUI && root.trellisIdentity?.getProfile) { const profile = section('preferences', 'Personal profile'); root.TrellisQuickstartCatalog?.bindControls({ 'preferences-profile': profile }); cleanups.push(root.TrellisProfileUI.mountSettings(profile, { ui })); } // CHANGE
        let disposed = false, generation = 0, owner, identityGeneration; // NEW
        /** Async reads and saves stay bound to the identity that opened this preference form. */ // NEW
        async function loadLocation() { // NEW
            const version = ++generation; content.replaceChildren(); // NEW
            currency.replaceChildren();
            try { // NEW
                const session = await root.trellisIdentity?.getSession?.(); if (disposed || version !== generation) return; owner = session?.identityId; identityGeneration = session?.generation; // NEW
                if (!owner || !root.trellisGardenLibrary || !root.TrellisGardenHome?.homeCityField) { status.textContent = 'Log in to set your personal reference city.'; return; } // NEW
                void loadCurrency(version);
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
                        void loadCurrency(version, true);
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
    // A starter keeps the same mounted controls and save owner as ordinary Settings.
    function setupShell(ui, div, tabs, body, error, onTabChange, gardenOnly) {
        div.classList.add('trellis-setup');
        div.querySelector('h2').textContent = gardenOnly ? 'Create a new garden' : 'Set up your project';
        const projectName = ui.getCurrentFile?.()?.getTitle?.()?.replace(/\.drawio$/i, '') || '';
        const name = element('div', projectName);
        name.className = 'trellis-setup-name';
        const steps = element('ol');
        steps.className = 'trellis-setup-steps';
        steps.setAttribute('aria-label', 'Setup progress');
        tabs.replaceWith(name, steps);
        const panels = {}, keys = gardenOnly ? ['garden', 'layout'] : ['project', 'garden', 'use'];
        const labels = gardenOnly ? ['Garden details', 'Layout defaults'] : ['Location', 'Garden', 'Project use'];
        const headings = gardenOnly ? ['Tell us about your garden', 'Set up your garden layout'] :
            ['Where are you growing?', 'Set up your first garden', 'How will you use this project?'];
        const markers = keys.map((key, index) => {
            const step = element('li', null, steps), marker = element('span', null, step);
            step.append(labels[index]);
            const panel = panels[key] = element('div', null, body);
            panel.hidden = true;
            panel.dataset.setupPanel = key;
            element('h3', headings[index], panel);
            return marker;
        });
        const footer = element('div', null, div);
        footer.className = 'trellis-settings-footer';
        const first = gardenOnly ? button('Cancel', () => ui.hideDialog(), 'close') : element('span', 'Step 1 of 3');
        footer.append(first);
        let index = 0, finish, validate;
        const back = button('← Back', () => activate(keys[index - 1]), 'neutral');
        const next = button('Continue →', () => {
            error.hidden = true;
            if (validate(keys[index])) activate(keys[index + 1]);
        });
        next.dataset.setupNext = 'true';
        back.dataset.setupBack = 'true';
        footer.append(back, next);
        function focusLocation() {
            const address = panels.project.querySelector('.trellis-location-fields:not([hidden]) [aria-label="Project address"]');
            (address || panels.project.querySelector('.trellis-city-picker summary'))?.focus({ preventScroll:true });
        }
        function activate(key, keepError = false) {
            if (!keys.includes(key)) return;
            index = keys.indexOf(key);
            if (!keepError) error.hidden = true;
            markers.forEach((marker, i) => {
                marker.textContent = i < index ? '✓' : String(i + 1);
                if (i === index) marker.parentNode.setAttribute('aria-current', 'step');
                else marker.parentNode.removeAttribute('aria-current');
                panels[keys[i]].hidden = i !== index;
            });
            first.hidden = !gardenOnly && index !== 0;
            back.hidden = !index;
            if (gardenOnly) first.style.marginRight = index ? '0' : 'auto';
            back.style.marginRight = 'auto';
            next.hidden = index === keys.length - 1;
            finish.hidden = !next.hidden;
            div.dataset.settingsTab = key;
            body.scrollTop = 0;
            if (gardenOnly) name.textContent = [index && panels.garden.querySelector('input[type=text]')?.value.trim(), projectName].filter(Boolean).join(' · ');
            onTabChange?.(key);
            if (!keepError) {
                if (key === 'project') focusLocation();
                else if (key === 'layout') panels.layout.querySelector('select')?.focus({ preventScroll:true });
                else panels[key].querySelector('input:checked, input[type=text]')?.focus({ preventScroll:true });
            }
        }
        function reveal(node) {
            const key = keys.find(k => panels[k].contains(node));
            if (key) activate(key, true);
            for (let parent = node.parentElement; parent && parent !== body; parent = parent.parentElement)
                if (parent.tagName === 'DETAILS') parent.open = true;
        }
        function section(key, title) {
            const group = element('section', null, panels[key]);
            group.className = 'trellis-settings-section';
            if (title) element('h3', title, group);
            return group;
        }
        function start(save, check) {
            finish = save; validate = check;
            activate(keys[0]);
        }
        return { div, panels, footer, error, section, activate, reveal, start, focusLocation, get tab() { return keys[index]; },
            dispose() {} };
    }
    /** Build the shell without showing it so the existing settings owner can retain lifecycle/transaction control. */ // NEW
    function create(ui, { garden = null, project = true, onTabChange, setup = false } = {}) { // NEW
        installStyles(); const div = element('div'); div.className = 'trellis-surfaces trellis-settings-dialog'; // NEW
        element('h2', 'Settings', div).className = 'trellis-settings-title'; // NEW
        const tabs = element('div', null, div); tabs.className = 'trellis-settings-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Settings'); // NEW
        const body = element('div', null, div); body.className = 'trellis-settings-body'; // NEW
        const error = element('div', null, body); error.className = 'trellis-settings-error'; error.setAttribute('role', 'alert'); error.hidden = true; // NEW
        if (setup) return setupShell(ui, div, tabs, body, error, onTabChange, setup === 'garden');
        const panels = {}, buttons = {}, token = root.crypto.randomUUID(); let preferenceCleanup, deviceMaps, selected; // NEW
        for (const [key, label, enabled] of [['project', 'Project', project], ['garden', 'Garden', !!garden], ['preferences', 'User Preferences', true], ...(project && root.trellisMapStorage && root.TrellisMapStorage ? [['device','Device',true]] : [])]) { // NEW
            const tab = button(label, () => activate(key), 'mode'); tab.id = token + '-' + key; tab.dataset.settingsTab = key; tab.setAttribute('role', 'tab'); tab.disabled = !enabled; // NEW
            if (!enabled) tab.title = key === 'garden' ? 'Select a garden and reopen Settings to edit it.' : 'Open a project to edit its settings.'; // NEW
            const panel = element('div', null, body); panel.setAttribute('role', 'tabpanel'); panel.id = tab.id + '-panel'; panel.setAttribute('aria-labelledby', tab.id); tab.setAttribute('aria-controls', panel.id); panels[key] = panel; buttons[key] = tab; tabs.append(tab); // NEW
            if (key !== 'garden') { panel.dataset.quickstartInline = '1'; root.TrellisQuickstartCatalog?.bindSurface(panel, key === 'project' ? 'project-settings' : 'preferences'); } // CHANGE
            tab.addEventListener('keydown', event => { // NEW
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); event.stopPropagation(); // NEW
                const available = Object.keys(buttons).filter(name => !buttons[name].disabled), index = available.indexOf(key), next = event.key === 'Home' ? available[0] : event.key === 'End' ? available.at(-1) : available[(index + (event.key === 'ArrowLeft' ? -1 : 1) + available.length) % available.length]; activate(next); buttons[next].focus(); // NEW
            }); // NEW
        } // NEW
        if (project && root.Trellis?.sharing?.showCoordinationSettings) { // NEW
            const coordination = element('section', null, panels.project); coordination.className = 'trellis-settings-section'; element('h3', 'Collaboration', coordination); // NEW
            coordination.append(button('Sharing settings', () => root.Trellis.sharing.showCoordinationSettings(), 'open')); // NEW // CHANGE: plain-language UI.
        } // NEW
        const footer = element('div', null, div); footer.className = 'trellis-settings-footer'; // NEW
        const note = element('span', 'OK saves Project and Garden changes together.', footer); note.className = 'trellis-settings-footer-note'; // NEW
        /** Tabs hide their mounted native controls rather than destroying unsaved form state. */ // NEW
        function activate(key) { // NEW
            if (!buttons[key] || buttons[key].disabled) return; const changed = selected !== key; selected = key; // CHANGE
            if (changed) div.dispatchEvent(new root.CustomEvent('trellisSettingsTabChanged', { detail: { tab: key } })); // NEW
            for (const name of Object.keys(panels)) { panels[name].hidden = name !== key; buttons[name].setAttribute('aria-selected', String(name === key)); buttons[name].tabIndex = name === key ? 0 : -1; root.Trellis?.ui?.applyButtonStyle?.(buttons[name], 'mode', { active: name === key }); } // NEW
            div.dataset.settingsTab = key; body.scrollTop = 0; onTabChange?.(key); // NEW
            if(key==='device' && !deviceMaps) { // NEW
                const panel=section('device','Offline Maps');
                deviceMaps=root.TrellisMapStorage.create(ui,panel,()=>[],()=>{},()=>true,false);
                panel.querySelector('details').open=true;
            }
            if (key === 'preferences' && !preferenceCleanup) preferenceCleanup = mountPreferences(ui, panels.preferences, section);
        } // NEW
        function section(tab, title) { const group = element('section', null, panels[tab]); group.className = 'trellis-settings-section'; element('h3', title, group); return group; } // NEW
        function reveal(node) { const name = Object.keys(panels).find(key => panels[key].contains(node)); if (name) activate(name); } // NEW
        div.addEventListener('trellisSettingsReveal', event => reveal(event.detail?.target)); // NEW
        div.addEventListener('focusin', event => { if (event.target.closest('[role=tabpanel]')?.hidden) reveal(event.target); }); // NEW
        return { div, panels, footer, error, section, activate, reveal, get tab() { return selected; }, dispose() { deviceMaps?.dispose(); preferenceCleanup?.(); } }; // NEW
    } // NEW
    /** Account entry works before a project is open; project forms retain their existing owner. */ // NEW
    async function open(ui, options = {}) { // NEW
        const graph = ui.editor.graph; // NEW
        if (ui.getCurrentFile?.() && graph.__trellisSettings) return graph.__trellisSettings.open(options); // NEW
        const shell = create(ui, { project: false }); shell.footer.append(button('Cancel', () => ui.hideDialog(), 'close'), button('OK', () => ui.hideDialog(), 'add')); // NEW
        ui.showDialog(shell.div, 700, Math.min(730, root.innerHeight - 120), true, true, () => shell.dispose()); shell.activate('preferences'); // NEW
    } // NEW
    root.TrellisSettings = Object.freeze({ create, open, gardenSourcePicker });
})(window); // NEW
