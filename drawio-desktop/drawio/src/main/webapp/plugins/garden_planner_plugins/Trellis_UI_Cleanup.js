/**
 * Trellis plugin: UI Cleanup
 *
 * Keeps Trellis' primary drawing surface compact with a direct Shapes toggle, // CHANGE
 * ranked command groups and Grid as its exposed drawing aid. // CHANGE
 */

(function () {
    if (typeof window === 'undefined') return;

    window.Trellis = window.Trellis || {};
    window.Trellis.ui = window.Trellis.ui || {};

    const BUTTON_TOKENS = Object.freeze({
        open: { border: '#2563eb', color: '#1d4ed8', background: '#fff', hoverBackground: '#eff6ff' },
        add: { border: '#188038', color: '#166534', background: '#fff', hoverBackground: '#f0fdf4' },
        close: { border: '#b91c1c', color: '#b91c1c', background: '#fff', hoverBackground: '#fef2f2' }, // NEW
        danger: { border: '#b91c1c', color: '#fff', background: '#b91c1c', hoverBackground: '#991b1b' }, // CHANGE: destructive actions are red filled
        neutral: { border: '#6b7280', color: '#111827', background: '#fff', hoverBackground: '#f9fafb' },
        mode: { color: '#374151', background: '#fff', hoverBackground: '#ecfeff', activeColor: '#155e75' }, // CHANGE: joined view selectors share the irrigation Build/Analysis palette.
        focus: 'rgba(37, 99, 235, 0.28)',
        disabledOpacity: '0.55'
    });

    function normalizeButtonVariant(variant) {
        return BUTTON_TOKENS[variant] ? variant : 'neutral';
    }

    function classForVariant(variant) {
        return 'trellis-button trellis-button-' + normalizeButtonVariant(variant);
    }

    function ensureButtonStyles(doc) {
        const owner = doc || (typeof document !== 'undefined' ? document : null);
        if (!owner || owner.getElementById('trellis-shared-button-styles')) return;

        const style = owner.createElement('style');
        style.id = 'trellis-shared-button-styles';
        style.textContent = [
            '.trellis-button{box-sizing:border-box;border-radius:6px;cursor:pointer;font:12px Arial,sans-serif;padding:6px 10px;background:var(--trellis-button-background,var(--trellis-surface-base,#fff));transition:background-color 120ms ease,border-color 120ms ease,color 120ms ease}', // CHANGE: class-based consumers retain theme support when a component replaces layout styles.
            '.trellis-button-open{border:1px solid var(--trellis-button-border,var(--trellis-blue-border,#2563eb));color:var(--trellis-button-ink,var(--trellis-blue,#1d4ed8))}', // CHANGE
            '.trellis-button-open:hover{--trellis-button-background:var(--trellis-blue-soft,#eff6ff);background:var(--trellis-button-background,#eff6ff)}', // CHANGE: inline semantic backgrounds consume the hover token in every host.
            '.trellis-button-open.trellis-button-active{background:var(--trellis-button-background,var(--trellis-blue-soft,#eff6ff));color:var(--trellis-button-ink,var(--trellis-blue,#1e3a8a));font-weight:700}', // CHANGE: active class-based consumers also retain the owning palette.
            '.trellis-button-open.trellis-button-active:hover{background:var(--trellis-button-background,var(--trellis-blue-soft,#eff6ff))}', // CHANGE
            '.trellis-button-add{border:1px solid var(--trellis-button-border,var(--trellis-green-border,#188038));color:var(--trellis-button-ink,var(--trellis-green,#166534))}', // CHANGE
            '.trellis-button-add:hover{--trellis-button-background:var(--trellis-green-soft,#f0fdf4);background:var(--trellis-button-background,#f0fdf4)}', // CHANGE
            '.trellis-button-add.trellis-button-filled{background:#188038;color:#fff}',
            '.trellis-button-add.trellis-button-filled:hover{--trellis-button-background:#166534;background:var(--trellis-button-background,#166534)}', // CHANGE
            '.trellis-button-close{border:1px solid var(--trellis-button-border,var(--trellis-red-border,#b91c1c));color:var(--trellis-button-ink,var(--trellis-red,#b91c1c))}', // CHANGE
            '.trellis-button-close:hover{--trellis-button-background:var(--trellis-red-soft,#fef2f2);background:var(--trellis-button-background,#fef2f2)}', // CHANGE
            '.trellis-button-danger{border:1px solid var(--trellis-button-border,#b91c1c);background:var(--trellis-button-background,#b91c1c);color:var(--trellis-button-ink,#fff)}', // CHANGE
            '.trellis-button-danger:hover{--trellis-button-background:#991b1b;--trellis-button-border:#991b1b;background:var(--trellis-button-background,#991b1b)}', // CHANGE
            '.trellis-button-neutral{border:1px solid var(--trellis-button-border,var(--trellis-control-border,#6b7280));color:var(--trellis-button-ink,var(--trellis-surface-ink,#111827))}', // CHANGE
            '.trellis-button-neutral:hover{--trellis-button-background:var(--trellis-surface-inset,#f9fafb);background:var(--trellis-button-background,#f9fafb)}', // CHANGE
            '.trellis-button-compact{padding:3px 6px;font-size:12px}',
            '.trellis-button:disabled,.trellis-button[aria-disabled="true"]{opacity:.55;cursor:not-allowed}',
            '.trellis-button:focus-visible{outline:2px solid #2563eb;outline-offset:2px;box-shadow:0 0 0 3px rgba(37,99,235,.28)}', // CHANGE: mode selectors override the external focus ring below.
            '.trellis-mode-toggle{display:inline-flex;align-items:stretch;gap:0;max-width:100%;min-width:0;flex-shrink:0;overflow-x:auto;border:1px solid var(--trellis-control-border,#c7c7cc);border-radius:4px;box-sizing:border-box}', // CHANGE: shared Planting Group selector geometry; long groups scroll without clipping segments.
            '.trellis-mode-toggle>.trellis-button-mode{flex:0 0 auto}', // CHANGE
            '.trellis-button-mode{border:0;border-radius:0;color:var(--trellis-button-ink,var(--trellis-surface-ink,#374151));white-space:nowrap}', // CHANGE: the containing selector owns the rounded border.
            '.trellis-button-mode.trellis-button-active{background:var(--trellis-button-background,var(--trellis-teal-soft,#ecfeff));color:var(--trellis-button-ink,var(--trellis-teal,#155e75));font-weight:700}', // CHANGE
            '.trellis-button-mode:focus-visible{outline:2px solid #155e75;outline-offset:-2px;box-shadow:none}' // CHANGE: keep keyboard focus visible inside the selector's clipped border.
        ].join('\n');
        (owner.head || owner.documentElement || owner.body).appendChild(style);
    }

    /** Style semantic buttons; the mode variant uses borderless segments inside a joined selector, with options.active marking the selected view. */ // CHANGE
    function applyButtonStyle(button, variant, options) {
        if (!button || !button.style) return button;
        const opts = options || {};
        const normalized = normalizeButtonVariant(variant);
        const tokens = BUTTON_TOKENS[normalized];
        ensureButtonStyles(button.ownerDocument);

        const active = opts.active === true && (normalized === 'open' || normalized === 'mode'); // CHANGE: open buttons and joined mode selectors support active styling.
        ['trellis-button', 'trellis-button-open', 'trellis-button-add', 'trellis-button-close', 'trellis-button-danger', 'trellis-button-neutral', 'trellis-button-mode', 'trellis-button-compact', 'trellis-button-filled', 'trellis-button-active'].forEach(function (className) { // CHANGE: clear prior active and semantic state when restyling.
            if (button.classList) button.classList.remove(className);
        });
        if (button.classList) {
            button.classList.add('trellis-button', 'trellis-button-' + normalized);
            if (opts.compact) button.classList.add('trellis-button-compact');
            if (opts.filled) button.classList.add('trellis-button-filled');
            if (active) button.classList.add('trellis-button-active'); // CHANGE: expose active state to shared CSS.
        }
        button.setAttribute('data-trellis-button-variant', normalized);
        button.type = button.type || 'button';
        button.style.border = normalized === 'mode' ? '0' : '1px solid var(--trellis-button-border,' + tokens.border + ')'; // CHANGE: dialog-scoped colors retain host-toolbar fallbacks.
        button.style.borderRadius = normalized === 'mode' ? '0' : opts.radius || '6px'; // CHANGE: keep segment edges joined.
        button.style.background = 'var(--trellis-button-background,' + (active ? tokens.hoverBackground : (opts.filled && normalized === 'add' ? tokens.border : tokens.background)) + ')'; // CHANGE: CSS owns theme and hover colors without rebuilding controls.
        button.style.color = 'var(--trellis-button-ink,' + (active ? tokens.activeColor || '#1e3a8a' : (opts.filled && normalized === 'add' ? '#fff' : tokens.color)) + ')'; // CHANGE
        button.style.removeProperty('cursor'); // CHANGE: CSS tracks later disabled-state changes without restyling.
        button.style.font = opts.font || '12px Arial, sans-serif';
        button.style.fontWeight = active ? '700' : (opts.fontWeight || ''); // CHANGE: emphasize the selected view.
        button.style.padding = opts.compact ? '3px 6px' : (opts.padding || '6px 10px');
        button.style.boxSizing = 'border-box';
        return button;
    }

    function button(label, variant, onClick, options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = String(label == null ? '' : label);
        applyButtonStyle(b, variant, options);
        if (options && options.title != null && String(options.title).trim() !== b.textContent.trim()) b.title = String(options.title); // CHANGE: a label already names its action; retain tooltips that add context or consequences.
        if (options && options.ariaLabel != null) b.setAttribute('aria-label', String(options.ariaLabel));
        if (typeof onClick === 'function') b.addEventListener('click', onClick);
        return b;
    }

    window.Trellis.ui.buttonTokens = BUTTON_TOKENS;
    window.Trellis.ui.applyButtonStyle = window.Trellis.ui.applyButtonStyle || applyButtonStyle;
    window.Trellis.ui.button = window.Trellis.ui.button || button;
    window.Trellis.ui.classForVariant = window.Trellis.ui.classForVariant || classForVariant;
    window.Trellis.ui.ensureButtonStyles = window.Trellis.ui.ensureButtonStyles || ensureButtonStyles;

    /** Hide connection affordances without disabling constraint hit testing or connector creation. */ // NEW
    function hideConstraintMarkers(handler) { // NEW
        if (!handler || handler.__trellisMarkersHidden || typeof handler.update !== 'function') return; // NEW
        for (const name of ['update', 'setFocus', 'redraw']) { // CHANGE: native connection previews can set focus after update returns.
            const original = handler[name]; // CHANGE
            if (typeof original !== 'function') continue; // CHANGE
            handler[name] = function () { // CHANGE
                const result = original.apply(this, arguments); // CHANGE
                for (const shape of [...(this.focusIcons || []), this.focusHighlight]) { // CHANGE
                    if (shape?.node) shape.node.style.visibility = 'hidden'; // CHANGE: hit testing still uses the original bounds.
                } // CHANGE
                return result; // CHANGE
            }; // CHANGE
        } // CHANGE
        handler.__trellisMarkersHidden = true; // NEW
        handler.reset?.(); // NEW: remove markers painted before the policy was installed.
    } // NEW

    /** Native edge handlers create reconnection constraints lazily, after selection and handler construction. */ // CHANGE
    function hideEdgeConstraintMarkers(handler) { // CHANGE
        if (!handler || handler.__trellisMarkersHidden) return; // CHANGE
        const create = handler.createConstraintHandler; // CHANGE
        if (typeof create === 'function') handler.createConstraintHandler = function () { // CHANGE
            const constraints = create.apply(this, arguments); // CHANGE
            hideConstraintMarkers(constraints); // CHANGE
            return constraints; // CHANGE
        }; // CHANGE
        hideConstraintMarkers(handler.constraintHandler); // CHANGE
        handler.__trellisMarkersHidden = true; // CHANGE
    } // CHANGE

    /** Product drawing controls are presentation state; applying them never edits the document or saved preferences. */ // NEW
    function applyDrawingControls(ui) { // NEW
        const graph = ui?.editor?.graph; // NEW
        if (!graph) return; // NEW
        if (graph.graphHandler) graph.graphHandler.guidesEnabled = false; // NEW
        graph.connectionArrowsEnabled = false; // NEW
        graph.connectionHandler?.setEnabled?.(true); // NEW: native permissions still decide whether editing is allowed.
        hideConstraintMarkers(graph.connectionHandler?.constraintHandler); // NEW
        if (!graph.__trellisConstraintMarkersInstalled && typeof graph.createEdgeHandler === 'function') { // NEW
            const create = graph.createEdgeHandler; // NEW
            graph.createEdgeHandler = function () { // NEW
                const handler = create.apply(this, arguments); // NEW
                hideEdgeConstraintMarkers(handler); // CHANGE
                return handler; // NEW
            }; // NEW
            graph.__trellisConstraintMarkersInstalled = true; // NEW
        } // NEW
        for (const handler of Object.values(graph.selectionCellsHandler?.handlers?.map || {})) hideEdgeConstraintMarkers(handler); // CHANGE
        ui.hoverIcons?.reset?.(); // NEW
        if (ui.isRulerVisible?.()) ui.setRulerVisible(false); // NEW
    } // NEW
    window.Trellis.ui.applyDrawingControls = applyDrawingControls; // NEW: preference restoration uses this same instance-scoped policy.

    /** Personal workspace appearance belongs to the local user, never to the diagram or its undo history. */ // CHANGE
    function installDialogTheme() { // NEW
        if (window.Trellis.ui.dialogTheme) return window.Trellis.ui.dialogTheme; // NEW: one controller and listener set per window.
        const preferences = new Map(), documents = new Set(); // CHANGE
        const defaults = Object.freeze({ light: '#ffffff', midnight: '#202729' }); // NEW
        let appliedState = ''; // CHANGE

        /** Match the existing workspace preference scope, including a separate signed-out choice. */ // NEW
        function scopeKey() { // NEW
            return window.TrellisPreferences.global().bucket('appearance', [], { global: true }).key('night'); // CHANGE
        } // NEW
        function readPreference(field, fallback) { // CHANGE
            const bucket = window.TrellisPreferences.global().bucket('appearance', [], { global: true }), key = bucket.key(field); // NEW
            if (!preferences.has(key)) { // NEW
                let value = fallback; // CHANGE
                try { value = bucket.read(field, fallback); } catch (_) { /* Local storage can be unavailable. */ } // CHANGE
                preferences.set(key, value); // NEW
            } // NEW
            return preferences.get(key); // NEW
        } // NEW
        /** The settings picker stores opaque sRGB colors, never arbitrary CSS. */ // NEW
        function canvasField(theme) { // NEW
            if (!Object.hasOwn(defaults, theme)) throw new Error('Choose light or midnight.'); // NEW
            return theme === 'light' ? 'canvasLight' : 'canvasMidnight'; // NEW
        } // NEW
        function canvasColor(theme) { // NEW
            const value = readPreference(canvasField(theme), defaults[theme]); // NEW
            return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : defaults[theme]; // NEW
        } // NEW
        /** Keep an in-memory choice when persistence is unavailable; bucket notifications invalidate cached reads. */ // NEW
        function writePreference(field, value) { // NEW
            const bucket = window.TrellisPreferences.global().bucket('appearance', [], { global: true }); // NEW
            try { bucket.patch({ [field]: value }); } catch (_) { /* Retain this session's choice. */ } // NEW
            preferences.set(bucket.key(field), value); refresh(); // NEW
        } // NEW
        /** Update CSS only: existing controls, drafts, focus, and layout stay mounted. */ // NEW
        function refresh() { // NEW
            const scope = scopeKey(), nightMode = readPreference('night', false) === true; // CHANGE
            const canvasColors = { light: canvasColor('light'), midnight: canvasColor('midnight') }; // NEW
            for (const doc of documents) { // NEW
                if (doc.defaultView?.closed) { documents.delete(doc); continue; } // NEW
                doc.documentElement?.setAttribute('data-trellis-dialog-theme', nightMode ? 'midnight' : 'parchment'); // NEW
            } // NEW
            const state = JSON.stringify([scope, nightMode, canvasColors]); // NEW
            if (state === appliedState) return; appliedState = state; // CHANGE
            if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisDialogThemeChanged', { detail: { nightMode, canvasColors } })); // CHANGE
        } // NEW
        const controller = Object.freeze({ // NEW
            /** Return the active user's preference; new users default to Warm Parchment. */ // NEW
            getNightMode() { return readPreference('night', false) === true; }, // CHANGE
            /** Persist locally when possible; retain an independent in-memory value otherwise. */ // NEW
            setNightMode(enabled) { // NEW
                writePreference('night', enabled === true); // CHANGE
            }, // NEW
            getCanvasColor: canvasColor, // NEW
            setCanvasColor(theme, color) { // NEW
                const field = canvasField(theme); // NEW
                if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Choose a six-digit hex color.'); // NEW
                writePreference(field, color.toLowerCase()); // NEW
            }, // NEW
            resetCanvasColor(theme) { writePreference(canvasField(theme), defaults[theme]); }, // NEW
            /** Shared styles may also be installed in a separate owner document. */ // NEW
            registerDocument(doc) { documents.add(doc); refresh(); } // NEW
        }); // NEW
        window.Trellis.ui.dialogTheme = controller; // NEW: publish before notifying consumers.
        for (const event of ['trellisUsersSessionChanged', 'trellisUsersStoreChanged', 'trellisGardenToolsReady']) window.addEventListener(event, refresh); // NEW
        window.addEventListener('storage', event => { // NEW
            if (event.key != null && !event.key.startsWith('trellis.personal.v1:')) return; // CHANGE
            if (event.key == null) preferences.clear(); else preferences.delete(event.key); // NEW
            refresh(); // NEW
        }); // NEW
        window.TrellisPreferences.global().subscribe(() => { preferences.clear(); refresh(); }); // NEW
        controller.registerDocument(window.document); // NEW
        return controller; // NEW
    } // NEW
    installDialogTheme(); // NEW: restore before installing the first dialog styles.

    /** Resolve a renderer color without inheriting draw.io's full-palette inversion. */ // NEW
    function lightColor(color) { // NEW
        return color == null || color === 'none' ? color : window.mxUtils.getLightDarkColor(color).light; // NEW
    } // NEW
    function neutralColor(color) { // NEW
        const value = lightColor(color), rgb = value && window.mxUtils.parseColor(value); // NEW
        return rgb && rgb.a === 1 && rgb.r === rgb.g && rgb.g === rgb.b && (rgb.r === 0 || rgb.r === 255) ? rgb.r : null; // NEW
    } // NEW
    /** WCAG relative luminance chooses the more legible of the two workspace inks. */ // NEW
    function contrastInk(background) { // NEW
        const rgb = window.mxUtils.parseColor(lightColor(background) || '#ffffff'); // NEW
        if (!rgb) return '#111827'; // NEW
        const channels = [rgb.r, rgb.g, rgb.b].map(value => { const s = value / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }); // NEW
        return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722 > .179 ? '#111827' : '#edf3f1'; // NEW
    } // NEW

    /** Install personal appearance only on this editor's live render targets. Export canvases retain native paint. */ // NEW
    function installWorkspaceAppearance(ui) { // NEW
        const graph = ui?.editor?.graph, container = graph?.container, theme = window.Trellis.ui.dialogTheme; // NEW
        if (!container || !graph.cellRenderer || !graph.view || !ui.setDarkMode || graph.__trellisWorkspaceAppearance) return; // NEW
        const doc = container.ownerDocument, renderer = graph.cellRenderer, view = graph.view, restores = [], listeners = []; // NEW
        container.dataset.trellisWorkspace = '1'; // NEW
        let disposed = false, refreshing = false, outputDepth = 0; // NEW
        const live = () => !disposed && !outputDepth && graph.container === container; // NEW
        const canvasColor = () => lightColor(graph.background) && graph.background !== 'none' ? lightColor(graph.background) : theme.getCanvasColor(theme.getNightMode() ? 'midnight' : 'light'); // NEW
        const darkCanvas = () => contrastInk(canvasColor()) === '#edf3f1'; // NEW
        /** Keep black and white distinct, while preserving all chromatic fills and alpha. */ // NEW
        function fillColor(color) { // NEW
            const neutral = neutralColor(color); // NEW
            return neutral == null ? lightColor(color) : neutral === 0 ? (darkCanvas() ? '#edf3f1' : '#000000') : (darkCanvas() ? '#2a3335' : '#ffffff'); // NEW
        } // NEW
        function stateBackground(state) { // NEW
            const ancestors = [], visited = new Set(); // CHANGE
            for (let current = state; current && !visited.has(current.cell);) { // CHANGE
                visited.add(current.cell); ancestors.unshift(current); // CHANGE
                const parent = graph.model.getParent(current.cell); current = parent ? view.getState(parent) : null; // NEW: lightweight hosts can return a sentinel state for null; never follow it back into the tree.
            } // NEW
            let background = canvasColor(); // NEW
            for (const current of ancestors) { // NEW
                const fill = current.style?.fillColor; if (!fill || fill === 'none') continue; // NEW
                const color = window.mxUtils.parseColor(fillColor(fill)), behind = window.mxUtils.parseColor(background); // NEW
                if (!color || !behind) continue; // NEW
                const alpha = color.a * Number(current.style.opacity ?? 100) * Number(current.style.fillOpacity ?? 100) / 10000; // NEW
                background = 'rgb(' + ['r', 'g', 'b'].map(key => Math.round(color[key] * alpha + behind[key] * (1 - alpha))).join(',') + ')'; // NEW
            } // NEW
            return background; // NEW
        } // NEW
        function foreground(color, background) { return neutralColor(color) == null ? lightColor(color) : contrastInk(background); } // NEW
        /** Remember original instance methods so destruction cannot leave listeners or adapters behind. */ // NEW
        function replace(owner, key, replacement) { // NEW
            const original = owner[key], owned = Object.hasOwn(owner, key); // NEW
            owner[key] = replacement(original); restores.push(() => { if (owned) owner[key] = original; else delete owner[key]; }); // NEW
        } // NEW
        function listen(owner, event, handler) { owner.addListener?.(event, handler); listeners.push(() => owner.removeListener?.(handler)); } // NEW
        /** Editor.isDarkMode is consulted synchronously by native output builders; never toggle the live editor to export. */ // NEW
        function output(operation) { // NEW
            const original = window.Editor.isDarkMode; outputDepth++; window.Editor.isDarkMode = () => false; // NEW
            try { return operation(); } finally { window.Editor.isDarkMode = original; outputDepth--; } // NEW: synchronous nesting and multiple editor instances restore the exact previous function.
        } // NEW

        /** SVG shape factories are used for live paint, while native image export supplies its own canvas. */ // NEW
        function decorateShape(shape, state) { // CHANGE
            if (!shape || shape.__trellisAppearance) return shape; // NEW
            shape.__trellisAppearance = true; // NEW
            const create = shape.createSvgCanvas; // NEW
            if (create) shape.createSvgCanvas = function () { // NEW
                const canvas = create.apply(this, arguments); // NEW
                if (!live() || !container.contains(this.node)) return canvas; // NEW
                canvas.getLightDarkColor = color => { // NEW
                    const value = fillColor(color); // CHANGE: backgrounds and gradients retain fill semantics even on a text canvas.
                    return { light: value, dark: value, cssText: value }; // NEW
                }; // NEW
                const stroke = canvas.setStrokeColor; // NEW
                canvas.setStrokeColor = function (color) { return stroke.call(this, foreground(color, stateBackground(state))); }; // NEW
                const font = canvas.setFontColor; // NEW
                canvas.setFontColor = function (color) { // NEW
                    const labelBackground = state.style?.labelBackgroundColor; // NEW
                    const background = labelBackground && labelBackground !== 'none' ? fillColor(labelBackground) : stateBackground(state); // NEW
                    return font.call(this, foreground(color, background)); // NEW
                }; // NEW
                return canvas; // NEW
            }; // NEW
            return shape; // NEW
        } // NEW
        for (const key of ['createShape', 'createTextShape']) replace(renderer, key, original => function (state) { return decorateShape(original.apply(this, arguments), state); }); // CHANGE

        /** Only rendered label DOM is adapted. state.text.value and the saved HTML remain native, including for export. */ // NEW
        const labelStyles = new WeakMap(); // NEW
        function restoreLabel(node) { // NEW
            for (const [element, styles] of labelStyles.get(node) || []) for (const [key, value, priority] of styles) element.style.setProperty(key, value, priority); // NEW
            labelStyles.delete(node); // NEW
        } // NEW
        // Task cards keep pastel fills in both themes. Their "swimlane" fill is a reference, not a color.
        function taskTextColor(state) {
            return state.cell?.getAttribute?.('kanban_card') === '1' ? '#000000' : null;
        }
        function labelColors(node, state, apply) {
            if (!node) return; // NEW
            const taskColor = taskTextColor(state);
            function visit(element, parentBackground) { // NEW
                let localBackground = parentBackground; // NEW
                const backgroundValue = element.style.getPropertyValue('background-color'); // NEW
                if (backgroundValue && backgroundValue !== 'transparent') localBackground = fillColor(backgroundValue); // NEW
                if (taskColor && element.localName === 'text') apply(element, 'fill', taskColor);
                for (const key of ['background-color', 'color', 'border-color']) { // NEW
                    const value = element.style.getPropertyValue(key) || (key === 'color' && element.nodeName === 'FONT' ? element.getAttribute('color') : ''); // NEW
                    if (!value) continue;
                    if (key === 'color' && taskColor) apply(element, key, taskColor);
                    else apply(element, key, key === 'background-color' ? fillColor(value) : foreground(value, localBackground));
                } // NEW
                for (const child of element.children) visit(child, localBackground); // NEW
            } // NEW
            visit(node, stateBackground(state));
        } // NEW
        function adaptLabel(state) { // NEW
            const node = state.text?.node; if (!node || !container.contains(node)) return; // NEW
            const saved = new Map(); // NEW
            labelColors(node, state, (element, key, value) => {
                if (value == null) return; // NEW
                if (!saved.has(element)) saved.set(element, []); // NEW
                saved.get(element).push([key, element.style.getPropertyValue(key), element.style.getPropertyPriority(key)]); // NEW
                element.style.setProperty(key, value); // NEW
            }); // NEW
            labelStyles.set(node, saved); // NEW
        } // NEW
        replace(renderer, 'redraw', original => function (state) { // NEW
            if (live()) { restoreLabel(state.text?.node); decorateShape(state.shape, state); decorateShape(state.text, state); } // CHANGE
            const result = original.apply(this, arguments); // NEW
            if (live()) adaptLabel(state); return result; // NEW
        }); // NEW

        /** Editor colors live in a separate stylesheet: no color changes enter editable HTML or its Undo history. */ // NEW
        const editorStyles = doc.createElement('style'); editorStyles.dataset.trellisAppearanceEditor = '1'; (doc.head || doc.documentElement).append(editorStyles); // NEW
        const cellEditor = graph.cellEditor; // NEW
        function refreshEditor() { // NEW
            const area = cellEditor?.textarea, state = cellEditor?.editingCell && view.getState(cellEditor.editingCell); // NEW
            editorStyles.textContent = ''; if (!area || !state) return; // NEW
            area.id = area.id || 'trellis-live-cell-editor'; area.style.colorScheme = 'light'; // NEW
            const background = fillColor(cellEditor.getBackgroundColor?.(state)); // NEW
            area.style.backgroundColor = background || 'transparent';
            area.style.color = taskTextColor(state) || foreground(state.style.fontColor || '#000000', background || stateBackground(state));
            const rules = []; // NEW
            labelColors(area, state, (element, key, value) => {
                let selector = ''; // NEW
                for (let current = element; current !== area; current = current.parentElement) selector = '> :nth-child(' + (Array.prototype.indexOf.call(current.parentElement.children, current) + 1) + ')' + selector; // NEW
                if (element !== area && value != null) rules.push('#' + area.id + selector + '{' + key + ':' + value + '!important}'); // NEW
            }); // NEW
            editorStyles.textContent = rules.join('\n'); // NEW
        } // NEW
        if (cellEditor?.startEditing) { // NEW
            replace(cellEditor, 'startEditing', original => function () { const result = original.apply(this, arguments); refreshEditor(); return result; }); // NEW
            replace(cellEditor, 'stopEditing', original => function () { editorStyles.textContent = ''; return original.apply(this, arguments); }); // NEW
            container.addEventListener('input', refreshEditor); listeners.push(() => container.removeEventListener('input', refreshEditor)); // NEW
        } // NEW

        /** Native background validation owns grid geometry; personal colors change only its rendered surfaces. */ // NEW
        replace(view, 'validateBackgroundStyles', original => function () { // NEW
            const result = original.apply(this, arguments); // NEW
            if (live()) { // NEW
                const svg = view.canvas?.ownerSVGElement || view.canvas, page = view.backgroundPageShape?.node; // NEW
                const color = canvasColor(); // NEW
                container.style.setProperty('--trellis-workspace-canvas', color); // NEW
                if (page) { page.style.backgroundColor = color; page.style.borderColor = darkCanvas() ? '#506063' : '#d6d9dc'; } else if (svg) svg.style.backgroundColor = color; // NEW
                if (svg) svg.style.colorScheme = 'light'; // NEW
                if (page) page.style.colorScheme = 'light'; // NEW
            } // NEW
            return result; // NEW
        }); // NEW
        /** Change only the live grid ink; native grid geometry and exported grid colors stay untouched. */ // NEW
        if (view.createSvgGrid) replace(view, 'createSvgGrid', original => function (color, factor) { // NEW
            if (!live()) return original.apply(this, arguments); // NEW
            const background = window.mxUtils.parseColor(canvasColor()), ink = window.mxUtils.parseColor(contrastInk(canvasColor())); // NEW
            if (background && ink) color = 'rgb(' + ['r', 'g', 'b'].map(key => Math.round(background[key] * .84 + ink[key] * .16)).join(',') + ')'; // NEW
            return original.call(this, color, factor); // NEW
        }); // NEW
        replace(ui, 'setDarkMode', original => function () { // NEW
            const enabled = theme.getNightMode(); // NEW
            const node = this.container || container; // NEW
            if (window.Editor.darkMode !== enabled || node.style.colorScheme !== (enabled ? 'dark' : 'light') || node.classList.contains('geDarkMode') !== enabled) return original.call(this, enabled); // CHANGE
        }); // NEW
        replace(ui, 'setAndPersistDarkMode', () => function (enabled) { if (enabled !== 'auto') theme.setNightMode(enabled === true || enabled === '1' || enabled === 1); }); // CHANGE
        replace(ui, 'isAutoDarkMode', () => () => false); // NEW
        const automaticAction = ui.actions?.get?.('autoMode'); // NEW
        if (automaticAction) { const visible = automaticAction.visible, enabled = automaticAction.isEnabled(); automaticAction.visible = false; automaticAction.setEnabled(false); restores.push(() => { automaticAction.visible = visible; automaticAction.setEnabled(enabled); }); } // NEW: the workspace deliberately has two explicit themes, never an OS-controlled third choice.

        /** Explicit output themes remain available; defaults always describe the saved artwork, not personal viewing colors. */ // NEW
        if (graph.getSvg) replace(graph, 'getSvg', original => function (...args) { if (args[11] == null) args[11] = 'light'; return output(() => original.apply(this, args)); }); // NEW
        if (ui.editor.exportToCanvas) replace(ui.editor, 'exportToCanvas', original => function (...args) { if (args[15] == null) args[15] = 'light'; return output(() => original.apply(this, args)); }); // CHANGE
        for (const key of ['showExportDialog', 'downloadRequestBuilder', 'print']) if (ui[key]) replace(ui, key, original => function () { const args = arguments; return output(() => original.apply(this, args)); }); // NEW

        function refresh() { // NEW
            if (disposed || refreshing) return; refreshing = true; // NEW
            try { // NEW
                ui.setDarkMode(theme.getNightMode()); // NEW
                if (window.mxSettings?.settings) window.mxSettings.settings.darkMode = theme.getNightMode(); // NEW: native checkmarks reflect the shared preference without saving a second copy.
                view.validateBackground?.(); // NEW
                view.states?.visit?.((_key, state) => renderer.redraw(state, true)); // NEW
                graph.selectionCellsHandler?.refresh?.(); refreshEditor(); // NEW
            } finally { refreshing = false; } // NEW
        } // NEW
        window.addEventListener('trellisDialogThemeChanged', refresh); listeners.push(() => window.removeEventListener('trellisDialogThemeChanged', refresh)); // NEW
        for (const event of ['fileLoaded', 'pageSelected']) listen(ui.editor, event, refresh); // NEW
        listen(ui, 'currentThemeChanged', refresh); // NEW
        function dispose() { // NEW
            if (disposed) return; disposed = true; // NEW
            for (const remove of listeners) remove(); for (const restore of restores.reverse()) restore(); // NEW
            editorStyles.remove(); delete container.dataset.trellisWorkspace; delete graph.__trellisWorkspaceAppearance; // NEW
        } // NEW
        graph.__trellisWorkspaceAppearance = Object.freeze({ refresh, dispose }); // NEW
        listen(graph, window.mxEvent?.DESTROY || 'destroy', dispose); refresh(); // NEW
    } // NEW
    window.Trellis.ui.installWorkspaceAppearance = installWorkspaceAppearance; // NEW

    /** Surface roles own colors; opt-in dialog tab classes own tab geometry and reuse native selection attributes. */ // CHANGE
    function ensureSurfaceStyles(doc) { // NEW
        const owner = doc || window.document; // NEW
        if (!owner) return; // CHANGE
        window.Trellis.ui.dialogTheme.registerDocument(owner); // NEW
        if (owner.getElementById('trellis-shared-surface-styles')) return; // CHANGE
        const style = owner.createElement('style'); // NEW
        style.id = 'trellis-shared-surface-styles'; // NEW
        style.textContent = `
            :root[data-trellis-dialog-theme="midnight"]{--ge-dark-panel-color:#2a3335;--dark-toolbar-color:#2a3335;--dark-header-color:#354244;--dark-border-color:#506063;--dark-text-color:#edf3f1;--dark-color:#202729;--dark-accent-text-color:#93c5fd;--dark-accent-color:#263d58;--dark-active-accent-color:#354f64;--dark-highlight-color:#354244} /* NEW: native menus, toolbars, dialogs and sidebars share Midnight tokens. */
            :root[data-trellis-dialog-theme="midnight"] .geEditor{accent-color:#60a5fa;scrollbar-color:#7c9295 #2a3335} /* NEW */
            :root[data-trellis-dialog-theme="midnight"] .geEditor :is(button,a,[tabindex]):focus-visible{outline:2px solid #60a5fa;outline-offset:2px} /* NEW */
            .geDiagramContainer[data-trellis-workspace]{background-color:var(--trellis-workspace-canvas)!important} /* NEW: the graph's saved background is never overwritten. */
            :is(.trellis-surfaces,.geDialog:has(.trellis-surfaces)){color-scheme:light;--trellis-surface-base:var(--trellis-parchment-surface-base,#fffdfa);--trellis-surface-ink:var(--trellis-parchment-surface-ink,#3d352c);--trellis-surface-canvas:var(--trellis-parchment-surface-canvas,#faf7f0);--trellis-surface-header:var(--trellis-parchment-surface-header,#f2ece2);--trellis-surface-inset:var(--trellis-parchment-surface-inset,#faf7f0);--trellis-surface-border:var(--trellis-parchment-surface-border,#e2d9cc);--trellis-surface-muted:var(--trellis-parchment-surface-muted,#6b6054);--trellis-control-border:var(--trellis-parchment-control-border,#8c7a65);--trellis-focus:var(--trellis-parchment-focus,#2563eb);--trellis-blue:var(--trellis-parchment-blue,#1d4ed8);--trellis-blue-border:var(--trellis-parchment-blue-border,#2563eb);--trellis-blue-soft:var(--trellis-parchment-blue-soft,#eff6ff);--trellis-green:var(--trellis-parchment-green,#166534);--trellis-green-border:var(--trellis-parchment-green-border,#188038);--trellis-green-soft:var(--trellis-parchment-green-soft,#f0fdf4);--trellis-red:var(--trellis-parchment-red,#b91c1c);--trellis-red-border:var(--trellis-parchment-red-border,#b91c1c);--trellis-red-soft:var(--trellis-parchment-red-soft,#fef2f2);--trellis-warning:var(--trellis-parchment-warning,#854d0e);--trellis-warning-border:var(--trellis-parchment-warning-border,#a16207);--trellis-warning-soft:var(--trellis-parchment-warning-soft,#fffbeb);--trellis-teal:var(--trellis-parchment-teal,#155e75);--trellis-teal-soft:var(--trellis-parchment-teal-soft,#ecfeff);--trellis-surface-shadow:var(--trellis-parchment-surface-shadow,0 1px 3px rgba(0,0,0,.12));--trellis-photo-outline:var(--trellis-parchment-photo-outline,rgba(0,0,0,.30));--trellis-photo-shadow:var(--trellis-parchment-photo-shadow,0 2px 6px rgba(0,0,0,.08));--trellis-surface-section-shadow:none;--trellis-surface-inset-border:0 solid transparent;--trellis-surface-inset-radius:0;--trellis-surface-inset-header:var(--trellis-surface-header);--trellis-surface-chrome:var(--trellis-surface-canvas);--trellis-surface-tabs:var(--trellis-surface-canvas)} /* CHANGE: Parchment groups share one canvas; distinct cards retain quiet borders. */
            :root[data-trellis-dialog-theme="midnight"] :is(.trellis-surfaces,.geDialog:has(.trellis-surfaces)):not([data-trellis-surface-theme="parchment"]):not([data-trellis-surface-theme="parchment"] *):not(.geDialog:has([data-trellis-surface-theme="parchment"])){color-scheme:dark;--trellis-surface-base:#2a3335;--trellis-surface-ink:#edf3f1;--trellis-surface-canvas:#202729;--trellis-surface-header:#354244;--trellis-surface-inset:#253033;--trellis-surface-border:#506063;--trellis-surface-muted:#b9c6c3;--trellis-control-border:#7c9295;--trellis-focus:#60a5fa;--trellis-blue:#93c5fd;--trellis-blue-border:#60a5fa;--trellis-blue-soft:#263d58;--trellis-green:#86efac;--trellis-green-border:#4ade80;--trellis-green-soft:#244132;--trellis-red:#fca5a5;--trellis-red-border:#f87171;--trellis-red-soft:#492d32;--trellis-warning:#fde68a;--trellis-warning-border:#d8b44a;--trellis-warning-soft:#453d22;--trellis-teal:#67e8f9;--trellis-teal-soft:#16424a;--trellis-surface-shadow:0 1px 3px rgba(0,0,0,.35);--trellis-photo-outline:rgba(255,255,255,.25);--trellis-photo-shadow:0 2px 6px rgba(0,0,0,.08);--trellis-surface-section-shadow:var(--trellis-surface-shadow);--trellis-surface-inset-border:1px solid var(--trellis-surface-border);--trellis-surface-inset-radius:6px;--trellis-surface-inset-header:var(--trellis-surface-inset);--trellis-surface-chrome:var(--trellis-surface-header);--trellis-surface-tabs:var(--trellis-surface-base)} /* CHANGE: Midnight retains its existing fills, borders and section elevation. */
            .trellis-surfaces{color:var(--trellis-surface-ink);accent-color:var(--trellis-blue-border)} /* NEW */
            html body .geDialog:has(.trellis-surfaces){background:var(--trellis-surface-canvas);color:var(--trellis-surface-ink);border-color:var(--trellis-surface-border)} /* NEW: only Trellis-hosting native shells participate, even in a dark editor. */
            .trellis-surfaces :where(button:not([data-trellis-button-variant])),.trellis-surfaces .geBtn{background:var(--trellis-surface-base);color:var(--trellis-surface-ink);border-color:var(--trellis-control-border)} /* NEW */
            .trellis-surfaces .gePrimaryBtn{background:var(--trellis-blue-soft);color:var(--trellis-blue);border-color:var(--trellis-blue-border)} /* NEW */
            .trellis-surfaces :is(input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range]),select,textarea){background-color:var(--trellis-surface-base);color:var(--trellis-surface-ink);border-color:var(--trellis-control-border)} /* NEW */
            .trellis-surfaces :is(button,input,select,textarea){--trellis-surface-border:var(--trellis-control-border)} /* NEW: inline decorative-border fallbacks become stronger on essential controls. */
            .trellis-surfaces ::placeholder{color:var(--trellis-surface-muted);opacity:1} /* NEW */
            .trellis-surfaces :is(input,select,textarea,button,a,[tabindex]):focus-visible{outline:2px solid var(--trellis-focus);outline-offset:2px} /* NEW */
            .trellis-surfaces a{color:var(--trellis-blue)} /* NEW */
            .trellis-dialog-tabs{box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:4px;flex-shrink:0;min-width:0;padding:10px 0 8px;border-bottom:1px solid var(--trellis-surface-border,#e2d9cc);background:var(--trellis-surface-tabs,var(--trellis-surface-canvas,#faf7f0))} /* CHANGE: light navigation shares the canvas; Midnight retains its existing tab surface. */
            .trellis-dialog-tabs > .trellis-dialog-tab{box-sizing:border-box;flex:0 1 auto;min-width:0!important;max-width:100%;height:auto!important;padding:8px 12px!important;border:1px solid transparent!important;border-radius:6px 6px 0 0!important;background:transparent!important;color:var(--trellis-surface-muted,#6b6054)!important;font:12px Arial,sans-serif!important;white-space:normal!important;overflow-wrap:anywhere;cursor:pointer;box-shadow:none!important} /* NEW: override semantic button inline paint without changing its handlers or selection state. */
            .trellis-dialog-tabs > .trellis-dialog-tab:hover{background:var(--trellis-surface-inset,#f2ece2)!important} /* NEW */
            .trellis-dialog-tabs > .trellis-dialog-tab:is([aria-selected=true],[aria-current=page],[aria-pressed=true],[data-active=true]){border-bottom:3px solid var(--trellis-blue,#1d4ed8)!important;background:var(--trellis-blue-soft,#eff6ff)!important;color:var(--trellis-surface-ink,#3d352c)!important;font-weight:700!important} /* NEW: each dialog retains its existing source of selection state. */
            .trellis-dialog-tabs > .trellis-dialog-tab:focus-visible{outline:2px solid var(--trellis-blue,#1d4ed8)!important;outline-offset:-2px;box-shadow:none!important} /* NEW: keep the Year Planner focus color when semantic button rules also match. */
            .trellis-dialog-tabs > .trellis-dialog-tab:is(:disabled,[aria-disabled=true]){opacity:.55;cursor:not-allowed} /* NEW */
            .trellis-surfaces [data-trellis-button-variant]{--trellis-button-background:var(--trellis-surface-base);--trellis-button-ink:var(--trellis-surface-ink);--trellis-button-border:var(--trellis-control-border)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="open"]{--trellis-button-ink:var(--trellis-blue);--trellis-button-border:var(--trellis-blue-border)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="add"]{--trellis-button-ink:var(--trellis-green);--trellis-button-border:var(--trellis-green-border)} /* NEW */
            .trellis-surfaces :is([data-trellis-button-variant="close"],[data-trellis-button-variant="danger"]){--trellis-button-ink:var(--trellis-red);--trellis-button-border:var(--trellis-red-border)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="open"]:is(:hover,.trellis-button-active){--trellis-button-background:var(--trellis-blue-soft)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="add"]:hover{--trellis-button-background:var(--trellis-green-soft)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="close"]:hover{--trellis-button-background:var(--trellis-red-soft)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="neutral"]:hover{--trellis-button-background:var(--trellis-surface-inset)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="mode"].trellis-button-active{--trellis-button-background:var(--trellis-teal-soft);--trellis-button-ink:var(--trellis-teal)} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="add"].trellis-button-filled{--trellis-button-background:#188038;--trellis-button-ink:#fff;--trellis-button-border:#188038} /* NEW: solid semantic actions keep white text in both palettes. */
            .trellis-surfaces [data-trellis-button-variant="add"].trellis-button-filled:hover{--trellis-button-background:#166534;--trellis-button-border:#166534} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="danger"]{--trellis-button-background:#b91c1c;--trellis-button-ink:#fff;--trellis-button-border:#b91c1c} /* NEW */
            .trellis-surfaces [data-trellis-button-variant="danger"]:hover{--trellis-button-background:#991b1b;--trellis-button-border:#991b1b} /* NEW */
            .trellis-surfaces .trellis-button:focus-visible{outline-color:var(--trellis-focus);box-shadow:none} /* NEW */
            .trellis-surfaces .trellis-button-mode:focus-visible{outline-color:var(--trellis-teal);outline-offset:-2px;box-shadow:none} /* CHANGE: joined segments retain their inset ring despite generic surface focus rules. */
            .trellis-surfaces[data-trellis-surface="canvas"],.trellis-surfaces [data-trellis-surface="canvas"]{background:var(--trellis-surface-canvas)} /* NEW */
            .trellis-surfaces[data-trellis-surface="group"],.trellis-surfaces [data-trellis-surface="group"]{box-sizing:border-box;background:var(--trellis-surface-canvas);border:0;border-radius:0;box-shadow:none} /* NEW: structural groups retain an opaque canvas without becoming nested cards. */
            .trellis-surfaces[data-trellis-surface="section"],.trellis-surfaces [data-trellis-surface="section"]{box-sizing:border-box;background:var(--trellis-surface-base);border:1px solid var(--trellis-surface-border);border-radius:8px;box-shadow:var(--trellis-surface-section-shadow,var(--trellis-surface-shadow))} /* CHANGE: card elevation is separate from floating-surface shadows. */
            .trellis-surfaces[data-trellis-surface="header"],.trellis-surfaces [data-trellis-surface="header"]{background:var(--trellis-surface-header)} /* NEW */
            .trellis-surfaces[data-trellis-surface="inset"],.trellis-surfaces [data-trellis-surface="inset"]{box-sizing:border-box;background:var(--trellis-surface-inset);border:var(--trellis-surface-inset-border);border-radius:var(--trellis-surface-inset-radius)} /* CHANGE: Parchment insets flatten; Midnight retains its bordered groups. */
            .trellis-surfaces[data-trellis-surface="entry"],.trellis-surfaces [data-trellis-surface="entry"]{background:var(--trellis-surface-base);border-color:var(--trellis-surface-border)} /* NEW */
            .trellis-surfaces [data-trellis-surface="inset"] > [data-trellis-surface="header"]{background:var(--trellis-surface-inset-header)} /* CHANGE: quiet Parchment header bands remain visible within flat groups. */
            .trellis-surfaces :is([data-trellis-surface="section"],[data-trellis-surface="inset"]) > [data-trellis-surface="header"]:first-child{border-start-start-radius:inherit;border-start-end-radius:inherit} /* NEW: round header fills without clipping controls or focus outlines. */
        `; // NEW
        (owner.head || owner.documentElement).appendChild(style); // NEW
    } // NEW
    window.Trellis.ui.ensureSurfaceStyles = ensureSurfaceStyles; // NEW
    ensureSurfaceStyles(); // NEW: install before plugin callbacks so existing and later-built surfaces share the same rules.

    let overlayGraphSequence = 0; // NEW

    // Only a live geographic session coordinates the map HUD and the editable graph.
    // Keep selection panels mounted so a temporary switch never discards their drafts.
    function geographicControls(graph, selector, blocked) {
        const doc = graph.container.ownerDocument, selection = graph.getSelectionModel();
        const style = doc.createElement('style');
        const roots = selector + '[data-trellis-selection-control]';
        // Keep dimensions measurable for deferred layout, including children with explicit visibility.
        const hidden = roots + ',' + roots + ' *{visibility:hidden!important;pointer-events:none!important}';
        style.textContent = hidden;
        (doc.head || doc.documentElement).appendChild(style);
        let owner = null, close = null, revision = 0, disposed = false;
        let cells = graph.getSelectionCells(), restoring = false;

        function activate(next, dismiss) {
            if (disposed || (next && next !== 'selection' && blocked())) return false;
            if (owner === next) return true;
            const previous = close;
            owner = next;
            close = dismiss;
            revision++;
            style.textContent = next === 'selection' ? '' : hidden;
            previous?.();
            return true;
        }
        function release(current) {
            if (owner === current) {
                close = null; // The owner is already closing itself.
                activate(null);
            }
        }
        function changed() {
            const next = graph.getSelectionCells();
            if (cells.length === next.length && cells.every((cell, i) => cell === next[i])) return;
            cells = next;
            if (restoring) return;
            if (cells.length) activate('selection');
            else release('selection');
        }
        function selectionVisible() {
            return Array.from(doc.querySelectorAll(roots)).some(node => {
                const computed = doc.defaultView.getComputedStyle(node);
                return computed.display !== 'none' && computed.visibility !== 'hidden';
            });
        }
        function escape(event) {
            if (event.key !== 'Escape' || !owner || owner === 'pin' || blocked() || event.defaultPrevented ||
                event.target.closest?.('input,textarea,select,[contenteditable=true],[role=dialog],[role=alertdialog],[data-trellis-popup]') ||
                (owner === 'selection' && !selectionVisible())) return;
            event.preventDefault();
            event.stopPropagation();
            activate(null);
        }
        selection.addListener(mxEvent.CHANGE, changed);
        doc.addEventListener('keydown', escape, true);
        return {
            activate, release,
            restoreSelection(cell) {
                restoring = true;
                try { graph.setSelectionCell(cell); }
                finally { restoring = false; }
            },
            toggleSelection() { activate(owner === 'selection' ? null : 'selection'); },
            owns: name => !disposed && owner === name,
            previewToken() {
                if (disposed || blocked() || owner === 'creation' || (owner === 'selection' && selectionVisible())) return null;
                return revision;
            },
            dispose() {
                if (disposed) return;
                activate(null);
                disposed = true;
                selection.removeListener(changed);
                doc.removeEventListener('keydown', escape, true);
                style.remove();
            }
        };
    }

    /** Keep informational DOM alive, but remove it from rendering and hit-testing during manipulation. */ // NEW
    function installOverlayVisibility(graph) { // NEW
        if (!graph || !graph.container) return; // NEW
        if (graph.__trellisOverlayVisibility) return graph.__trellisOverlayVisibility; // NEW
        const doc = graph.container.ownerDocument, win = doc.defaultView; // NEW
        const owner = 'trellis-overlay-' + (++overlayGraphSequence); // NEW
        const selector = '[data-trellis-overlay-owner="' + owner + '"]'; // NEW
        const style = doc.createElement('style'), sources = new Set(); // NEW
        let suppressed = false, pendingFrame = null, destroyed = false; // NEW
        (doc.head || doc.documentElement).appendChild(style); // NEW
        const requestFrame = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : callback => win.setTimeout(callback, 0); // NEW
        const cancelFrame = win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : win.clearTimeout.bind(win); // NEW

        /** Owners reposition after normal view validation; CSS is removed before the browser paints. */ // NEW
        function notify() { // NEW
            if (graph.fireEvent && typeof mxEventObject !== 'undefined') graph.fireEvent(new mxEventObject('trellisOverlayVisibilityChanged', 'suppressed', suppressed)); // NEW
        } // NEW
        function restoreSoon() { // NEW
            if (!suppressed || pendingFrame != null || destroyed) return; // NEW
            pendingFrame = requestFrame(function () { // NEW
                pendingFrame = null; // NEW
                if (sources.size || destroyed) return; // NEW
                suppressed = false; style.textContent = ''; // NEW: preserve each owner's inline display and visibility policies.
                notify(); // NEW: synchronous measurement is now possible, before this frame paints.
            }); // NEW
        } // NEW
        // Scheduling outlives pointer release and blur. Suppress only this graph's informational roots.
        const scheduling = doc.createElement('style');
        const api = graph.__trellisOverlayVisibility = {
            beginGeographic(blocked) {
                if (destroyed) return;
                api.endGeographic();
                return api.geographic = geographicControls(graph, selector, blocked);
            },
            endGeographic() {
                api.geographic?.dispose();
                api.geographic = null;
            },
            setScheduling(active) {
                if (!active || destroyed) { scheduling.remove(); return; }
                scheduling.textContent = selector + '{display:none!important;pointer-events:none!important}';
                (doc.head || doc.documentElement).appendChild(scheduling);
            }, // NEW
            mark(node, group) {
                if (node?.setAttribute && !destroyed) {
                    node.setAttribute('data-trellis-overlay-owner', owner);
                    if (group === 'selection') node.setAttribute('data-trellis-selection-control', '');
                }
                return node;
            },
            begin(source) { // NEW
                if (destroyed || source == null) return; // NEW
                sources.add(source); // NEW
                if (pendingFrame != null) { cancelFrame(pendingFrame); pendingFrame = null; } // NEW
                if (!suppressed) { // NEW
                    suppressed = true; // NEW
                    style.textContent = selector + ':not([data-trellis-popup]:popover-open):not([data-trellis-popup]:popover-open *):not(:has([data-trellis-popup]:popover-open)), ' + selector + ':has([data-trellis-popup]:popover-open)>:not([data-trellis-popup]:popover-open):not(:has([data-trellis-popup]:popover-open)){display:none!important;pointer-events:none!important}'; // CHANGE: active popup ancestors remain laid out while their ordinary overlay siblings stay suppressed. // NEW
                    notify(); // NEW
                } // NEW
            }, // NEW
            end(source) { sources.delete(source); if (!sources.size) restoreSoon(); }, // NEW
            isSuppressed() { return suppressed; } // NEW
        }; // NEW
        function release() { sources.clear(); restoreSoon(); } // NEW
        function cancel() { // NEW
            const active = Array.from(sources); sources.clear(); // NEW
            try { active.forEach(source => { if (source && typeof source.reset === 'function') source.reset(); }); } // NEW
            finally { restoreSoon(); } // NEW
        } // NEW
        const releases = ['mouseup', 'pointerup', 'touchend']; // NEW
        const cancellations = ['pointercancel', 'touchcancel', 'blur']; // NEW
        releases.forEach(name => win.addEventListener(name, release)); // NEW: bubble after native document commits.
        cancellations.forEach(name => win.addEventListener(name, cancel)); // NEW
        function destroy() { // NEW
            if (destroyed) return; // NEW
            destroyed = true; suppressed = false; sources.clear(); // NEW
            api.endGeographic();
            if (pendingFrame != null) cancelFrame(pendingFrame); // NEW
            style.remove(); scheduling.remove();
            releases.forEach(name => win.removeEventListener(name, release)); // NEW
            cancellations.forEach(name => win.removeEventListener(name, cancel)); // NEW
            if (graph.removeListener) { graph.removeListener(cancel); graph.removeListener(destroy); } // NEW
        } // NEW
        if (graph.addListener && typeof mxEvent !== 'undefined') { // NEW
            graph.addListener(mxEvent.ESCAPE, cancel); graph.addListener(mxEvent.DESTROY, destroy); // NEW
        } // NEW
        const graphDestroy = graph.destroy; // NEW
        if (typeof graphDestroy === 'function') graph.destroy = function () { // NEW: stock mxGraph does not emit a DESTROY event.
            try { cancel(); return graphDestroy.apply(this, arguments); } // NEW
            finally { destroy(); } // NEW
        }; // NEW
        installOverlayGestureHooks(); // NEW
        return api; // NEW
    } // NEW

    /** Wrap shared handlers once, resolving the graph-local controller on every call. */ // NEW
    function installOverlayGestureHooks() { // NEW
        function wrap(prototype, method, before, after) { // NEW
            if (!prototype || typeof prototype[method] !== 'function') return; // NEW
            const original = prototype[method]; // NEW
            prototype[method] = function () { // NEW
                const api = (this.graph || this.currentGraph)?.__trellisOverlayVisibility; // NEW
                if (before) before.call(this, api, arguments); // NEW
                try { return original.apply(this, arguments); } // NEW
                finally { if (after) after.call(this, api, arguments); } // NEW
            }; // NEW
        } // NEW
        function end(api) { if (api) api.end(this); } // NEW
        if (typeof mxGraphHandler !== 'undefined' && !mxGraphHandler.prototype.__trellisOverlayGestureHooks) { // NEW
            const prototype = mxGraphHandler.prototype; prototype.__trellisOverlayGestureHooks = true; // NEW
            wrap(prototype, 'mouseMove', function (api, args) { // NEW
                const me = args[1], graph = this.graph; // NEW
                if (!api || !me || me.isConsumed() || !graph.isMouseDown || !this.cell || this.suspended) return; // NEW
                const delta = this.first ? this.getDelta(me) : null, evt = me.getEvent(); // NEW
                const dx = delta ? delta.x : mxEvent.getClientX(evt) - this.mouseDownX; // NEW
                const dy = delta ? delta.y : mxEvent.getClientY(evt) - this.mouseDownY; // NEW
                if ((this.first || this.delayedSelection) && (Math.abs(dx) > graph.tolerance || Math.abs(dy) > graph.tolerance)) api.begin(this); // NEW: hide before native drop-target evaluation, including handle-delayed starts.
            }); // NEW
            ['mouseUp', 'reset', 'destroy'].forEach(method => wrap(prototype, method, null, end)); // NEW
        } // NEW
        if (typeof mxVertexHandler !== 'undefined' && !mxVertexHandler.prototype.__trellisOverlayGestureHooks) { // NEW
            const prototype = mxVertexHandler.prototype; prototype.__trellisOverlayGestureHooks = true; // NEW
            wrap(prototype, 'mouseMove', function (api, args) { // NEW
                const me = args[1]; // NEW
                if (!api || !me || me.isConsumed() || this.index == null || !(this.index >= 0 || this.index === mxEvent.ROTATION_HANDLE)) return; // NEW
                const dx = me.getGraphX() - this.startX, dy = me.getGraphY() - this.startY; // NEW
                const moved = dx !== 0 || dy !== 0; // NEW
                if (moved && (!this.inTolerance || mxEvent.isMouseEvent(me.getEvent()) || Math.abs(dx) > this.graph.tolerance || Math.abs(dy) > this.graph.tolerance)) api.begin(this); // NEW: match native mouse/touch resize tolerance without treating a press as movement.
            }); // NEW
            ['mouseUp', 'reset', 'destroy'].forEach(method => wrap(prototype, method, null, end)); // NEW
        } // NEW
        if (typeof mxDragSource !== 'undefined' && !mxDragSource.prototype.__trellisOverlayGestureHooks) { // NEW
            const prototype = mxDragSource.prototype; prototype.__trellisOverlayGestureHooks = true; // NEW
            wrap(prototype, 'dragEnter', function (_api, args) { args[0]?.__trellisOverlayVisibility?.begin(this); }); // NEW
            wrap(prototype, 'dragExit', null, function (api, args) { (args[0]?.__trellisOverlayVisibility || api)?.end(this); }); // NEW
            ['mouseUp', 'reset'].forEach(method => wrap(prototype, method, null, end)); // NEW
        } // NEW
    } // NEW
    window.Trellis.ui.installOverlayVisibility = window.Trellis.ui.installOverlayVisibility || installOverlayVisibility; // NEW: retain graph ownership sequencing if the plugin is loaded twice.
})();

Draw.loadPlugin(function (ui) {
    window.TrellisLocalView?.install(ui); // NEW: folding is local even when collaboration is disabled.
    window.Trellis.ui.installWorkspaceAppearance(ui); // NEW: share Night mode before native controls and menus are rebuilt.
    /** Native XML values already contain encoded data; avoid a failed DOM-constructor codec probe for every cell. */ // CHANGE
    function installXmlNodeEncoding() { // CHANGE
        if (typeof mxCodec === 'undefined' || typeof mxCodecRegistry === 'undefined') return; // CHANGE
        if (!mxCodecRegistry.__trellisCodecNames) { // CHANGE
            const getCodec = mxCodecRegistry.getCodec; // CHANGE
            mxCodecRegistry.getCodec = function (constructor) { // CHANGE
                if (typeof constructor === 'string') return mxCodecRegistry.codecs[mxCodecRegistry.aliases[constructor] ?? constructor]; // CHANGE: decodeCell passes tag names; strings cannot be constructed for automatic codec registration.
                return getCodec.apply(this, arguments); // CHANGE
            }; // CHANGE
            mxCodecRegistry.__trellisCodecNames = true; // CHANGE
        } // CHANGE
        if (mxCodec.prototype.__trellisXmlNodeEncoding) return; // CHANGE
        const encode = mxCodec.prototype.encode; // CHANGE
        mxCodec.prototype.encode = function (object) { // CHANGE
            if (object?.constructor && mxUtils.isNode(object)) { // CHANGE
                if (this.isObjectIgnored(object)) return null; // CHANGE
                const name = mxUtils.getFunctionName(object.constructor), registered = mxCodecRegistry.codecs[mxCodecRegistry.aliases[name] ?? name]; // CHANGE
                return registered ? registered.encode(this, object) : mxUtils.importNode(this.document, object, true); // CHANGE: retain dynamic custom-codec precedence and native XML import semantics.
            } // CHANGE
            return encode.apply(this, arguments); // CHANGE
        }; // CHANGE
        mxCodec.prototype.__trellisXmlNodeEncoding = true; // CHANGE
    } // CHANGE
    installXmlNodeEncoding(); // CHANGE
    /** Native sizeDidChange redraws every page separator even when an interior cell cannot change their layout. */ // CHANGE
    function installPageBreakReuse(graph) { // CHANGE
        if (!graph?.updatePageBreaks || graph.__trellisPageBreakReuse) return; // CHANGE
        const update = graph.updatePageBreaks; let previous = null; // CHANGE
        graph.updatePageBreaks = function (visible) { // CHANGE
            const bounds = this.getGraphBounds(), view = this.view, format = this.pageFormat; // CHANGE
            const inputs = [visible, bounds.x, bounds.y, bounds.width, bounds.height, view.scale, view.translate.x, view.translate.y, format.width, format.height, this.pageScale, this.minPageBreakDist, this.pageBreakColor, this.pageBreakDashed, this.dialect, this.useCssTransforms, view.backgroundPane, this.isDarkMode?.()]; // CHANGE: retain native updates for geometry, zoom, theme, page settings, and replaced render targets.
            if (previous && inputs.every((value, index) => Object.is(value, previous.inputs[index])) && this.horizontalPageBreaks === previous.horizontal && this.verticalPageBreaks === previous.vertical && this.horizontalPageBreaks?.length === previous.horizontalCount && this.verticalPageBreaks?.length === previous.verticalCount) return; // CHANGE
            previous = null; const result = update.apply(this, arguments); // CHANGE: a failed native render must remain retryable.
            previous = { inputs, horizontal: this.horizontalPageBreaks, vertical: this.verticalPageBreaks, horizontalCount: this.horizontalPageBreaks?.length, verticalCount: this.verticalPageBreaks?.length }; // CHANGE
            return result; // CHANGE
        }; // CHANGE
        graph.__trellisPageBreakReuse = true; // CHANGE
    } // CHANGE
    installPageBreakReuse(ui?.editor?.graph); // CHANGE
    if (!ui || ui.__trellisUiCleanupInstalled) {
        return;
    }

    ui.__trellisUiCleanupInstalled = true;
    ui.hoverIcons?.visitNodes?.(node => { node.style.zIndex = '10010'; }); // CHANGE: native connection arrows sit above authorship/status badges and below floating controls.
    window.TrellisOverlayViewport?.install(ui.editor?.graph);
    window.Trellis.ui.installOverlayVisibility(ui.editor && ui.editor.graph); // NEW

    /** Keep mxGraph's native targets and click handlers intact, including during a batch fold. */
    function installFoldVisibility(graph) {
        const renderer = graph?.cellRenderer, container = graph?.container;
        if (!container || !renderer?.redrawControl || !graph.getSelectionModel) return;
        const doc = container.ownerDocument, win = doc.defaultView, style = doc.createElement('style');
        style.textContent = `
            [data-trellis-fold="hidden"] { opacity:0 }
            [data-trellis-fold="hidden"], [data-trellis-fold="hidden"] * { pointer-events:none!important }
            [data-trellis-fold="collapsed"] { opacity:.44 }
            @media (prefers-reduced-motion:no-preference) {
                [data-trellis-fold] { transition:opacity 110ms ease-out }
            }`;
        doc.head.appendChild(style);

        const owners = new WeakMap(), selection = graph.getSelectionModel();
        const redraw = renderer.redrawControl, destroy = graph.destroy;
        let hovered = null, leaveTimer = null, selected = new Set(graph.getSelectionCells());

        // At overview zoom a parent's button can cover its child's button. Keep
        // selected targets stationary as the pointer moves between them.
        function nestedOffset(state) {
            const bounds = state.control.bounds;
            if (!bounds || !selected.size) return 0;
            let offset = 0;
            function avoid(cell) {
                const control = graph.view.getState(cell)?.control, other = control?.bounds;
                if (other && Math.abs(bounds.y - other.y) < other.height &&
                    Math.abs(bounds.x - other.x) < other.width) {
                    const shift = parseFloat(control.node.style.translate) || 0;
                    offset = Math.max(offset, other.x + shift + other.width + 4 - bounds.x);
                }
            }
            if (!selected.has(state.cell)) {
                for (const cell of selected) avoid(cell);
            } else {
                for (let cell = graph.model.getParent(state.cell); cell; cell = graph.model.getParent(cell)) {
                    if (selected.has(cell)) avoid(cell);
                }
            }
            return offset;
        }

        function update(state) {
            const node = state?.control?.node;
            if (!node) return;
            const active = hovered === state.cell || selected.has(state.cell);
            const mode = active ? 'active' : graph.isCellCollapsed(state.cell) ? 'collapsed' : 'hidden';
            if (node.getAttribute('data-trellis-fold') !== mode) node.setAttribute('data-trellis-fold', mode);
            const offset = active && nestedOffset(state);
            if (offset || node.style.translate) node.style.translate = offset ? offset + 'px' : '';
        }

        // Register the actual painted nodes, including separate HTML labels. Pointer motion
        // then needs only the event's ancestor chain, even on a large, deeply nested page.
        function register(state) {
            if (state.shape?.node) owners.set(state.shape.node, state.cell);
            if (state.text?.node) owners.set(state.text.node, state.cell);
            if (state.control?.node) {
                owners.set(state.control.node, state.cell);
                update(state);
            }
        }
        renderer.redrawControl = function (state) {
            const result = redraw.apply(this, arguments);
            register(state);
            return result;
        };
        graph.view.states?.visit?.((_key, state) => register(state));

        function selectChanged() {
            const previous = selected;
            selected = new Set(graph.getSelectionCells());
            for (const cell of previous) if (!selected.has(cell)) update(graph.view.getState(cell));
            for (const cell of selected) update(graph.view.getState(cell));
            if (hovered && !selected.has(hovered)) update(graph.view.getState(hovered));
        }
        function hover(cell) {
            if (leaveTimer != null) {
                win.clearTimeout(leaveTimer);
                leaveTimer = null;
            }
            if (hovered === cell) return;
            const previous = hovered;
            hovered = cell;
            if (previous) update(graph.view.getState(previous));
            if (cell) update(graph.view.getState(cell));
        }
        function clear() { hover(null); }
        function move(event) {
            if (event.pointerType === 'touch' || event.buttons) return;
            let cell = null;
            for (let node = event.target; node && node !== container; node = node.parentNode) {
                if ((cell = owners.get(node))) break;
            }
            while (cell && !graph.view.getState(cell)?.control) cell = graph.model.getParent(cell);
            if (hovered && hovered !== cell) {
                // The four-pixel gap can belong to the parent rather than the canvas.
                // Use screen bounds so the same bridge works with CSS zoom and rotation.
                const box = graph.view.getState(hovered)?.control?.node?.getBoundingClientRect();
                if (box && event.clientX >= box.left - 6 && event.clientX <= box.right + 6 &&
                    event.clientY >= box.top - 6 && event.clientY <= box.bottom + 6) {
                    hover(hovered);
                    return;
                }
                if (!cell) {
                    if (leaveTimer == null) leaveTimer = win.setTimeout(clear, 180);
                    return;
                }
            }
            hover(cell);
        }
        selection.addListener(mxEvent.CHANGE, selectChanged);
        container.addEventListener('pointermove', move, true);
        container.addEventListener('pointerleave', clear);
        container.addEventListener('pointercancel', clear, true);
        container.addEventListener('scroll', clear);
        win.addEventListener('blur', clear);
        graph.destroy = function () {
            win.clearTimeout(leaveTimer);
            selection.removeListener(selectChanged);
            container.removeEventListener('pointermove', move, true);
            container.removeEventListener('pointerleave', clear);
            container.removeEventListener('pointercancel', clear, true);
            container.removeEventListener('scroll', clear);
            win.removeEventListener('blur', clear);
            style.remove();
            renderer.redrawControl = redraw;
            return destroy.apply(this, arguments);
        };
    }
    installFoldVisibility(ui.editor?.graph);

    /** Rebind replaced labels so native stopEditing restores the live node without restarting the draft. */ // NEW
    function installEditingLabelGuard(graph) { // NEW
        const renderer = graph && graph.cellRenderer; // NEW
        if (!renderer || renderer.__trellisEditingLabelGuard || typeof renderer.redrawLabel !== 'function') return; // NEW
        const redrawLabel = renderer.redrawLabel; // NEW
        renderer.redrawLabel = function (state) { // NEW
            const result = redrawLabel.apply(this, arguments); // NEW: preserve the renderer's normal creation, sizing and visibility policy first.
            const editor = graph.cellEditor, text = state && state.text; // NEW
            if (editor && state && editor.editingCell === state.cell && text && text.node && // NEW
                typeof editor.isHideLabel === 'function' && editor.isHideLabel(state)) { // NEW
                editor.textShape = text; editor.textNode = text.node; // NEW: resize and completion must refer to the replacement, never the destroyed label.
                text.node.style.visibility = 'hidden'; // NEW: apply synchronously before the browser can paint the saved label beneath the draft.
            } // NEW
            return result; // NEW
        }; // NEW
        renderer.__trellisEditingLabelGuard = true; // NEW: graph-local installation leaves other graphs and shared prototypes untouched.
    } // NEW
    installEditingLabelGuard(ui.editor && ui.editor.graph); // NEW

    /** Enroll new edges only; keep anchors and U legs in the initiating edit, never in a render-time edit. */ // NEW
    function installEdgeAttachmentGuard(graph) { // NEW
        if (!graph || !graph.model || typeof graph.model.addListener !== 'function' || graph.__trellisEdgeAttachmentGuard) return; // NEW
        const model = graph.model, view = graph.view, flag = 'trellisPreserveAttachment'; // NEW
        const known = new WeakSet(), pending = new Set(); // NEW
        let activeRoutes = null, endpointGesture = null, adjusting = false; // CHANGE

        /** Remember identity rather than IDs: pasted clones are new, undo and reparenting are not. */ // NEW
        function visit(cell, callback) { // NEW
            if (!cell) return; // NEW
            callback(cell); // NEW
            for (let i = 0; i < model.getChildCount(cell); i++) visit(model.getChildAt(cell, i), callback); // NEW
        } // NEW
        visit(model.getRoot(), cell => { known.add(cell); if (participates(cell)) pending.add(cell); }); // NEW
        function participates(edge) { return model.isEdge(edge) && graph.getCellStyle(edge)[flag] == '1'; } // NEW: read persisted style even before model notifications refresh rendered states.
        function finite(point) { return point && Number.isFinite(point.x) && Number.isFinite(point.y); } // NEW
        function world(point) { return new mxPoint(point.x / view.scale - view.translate.x, point.y / view.scale - view.translate.y); } // NEW
        function local(point, state) { return new mxPoint(point.x - state.origin.x, point.y - state.origin.y); } // NEW

        const sides = { west: { x: -1, y: 0, mask: 1 }, north: { x: 0, y: -1, mask: 2 }, south: { x: 0, y: 1, mask: 4 }, east: { x: 1, y: 0, mask: 8 } }; // NEW
        function sideKey(source) { return source ? 'sourcePortConstraint' : 'targetPortConstraint'; } // NEW

        /** Convert a shape-local attachment normal through the same rotation/direction/flip mechanics as its point. */ // NEW
        function constraintSide(terminal, constraint, fallback) { // NEW
            if (!terminal || !constraint || !finite(constraint.point)) return fallback || null; // NEW
            const p = constraint.point, distances = { west: Math.abs(p.x), east: Math.abs(1 - p.x), north: Math.abs(p.y), south: Math.abs(1 - p.y) }; // NEW
            const name = Object.keys(sides).sort((a, b) => distances[a] - distances[b])[0]; // NEW
            if (distances[name] > 0.25) return fallback || null; // NEW: interior/custom ports use their declared port restrictions.
            const probe = p.clone(); probe.x += sides[name].x * 0.01; probe.y += sides[name].y * 0.01; // NEW
            const a = graph.getConnectionPoint(terminal, new mxConnectionConstraint(p, false), false); // NEW
            const b = graph.getConnectionPoint(terminal, new mxConnectionConstraint(probe, false), false); // NEW
            if (!finite(a) || !finite(b)) return fallback || null; // NEW
            return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? (b.x < a.x ? 'west' : 'east') : (b.y < a.y ? 'north' : 'south'); // NEW
        } // NEW

        /** Shape/port restrictions have priority; edge styles represent the explicit gesture side otherwise. */ // NEW
        function allowedSide(state, terminal, source, desired) { // NEW
            if (!terminal) return desired; // CHANGE
            const port = view.getTerminalPort(state, terminal, source); // NEW
            if (!port || port.style.portConstraint == null) return desired; // NEW
            const mask = mxUtils.getPortConstraints(port, state, source, mxConstants.DIRECTION_MASK_ALL); // NEW
            return desired && (mask & sides[desired].mask) ? desired : Object.keys(sides).find(name => mask & sides[name].mask) || null; // CHANGE
        } // NEW

        /** Write only the preview cell's style; a live model cell is never changed by rendering. */ // NEW
        function previewSide(state, terminal, source, constraint) { // NEW
            if (!state) return; // NEW
            const port = terminal && view.getTerminalPort(state, terminal, source); // NEW
            const name = constraint && finite(constraint.point) ? allowedSide(state, terminal, source, constraintSide(port, constraint)) : null; // CHANGE
            const key = sideKey(source); // NEW
            if (name) { state.style[key] = name; state.style[flag] = '1'; } else delete state.style[key]; // NEW
            if (!model.contains(state.cell)) { // NEW
                state.cell.style = mxUtils.setStyle(state.cell.style, key, name); // NEW
                if (name) state.cell.style = mxUtils.setStyle(state.cell.style, flag, '1'); // NEW
            } // NEW
        } // NEW

        /** Resolve persisted side intent into screen-facing cardinal directions as shapes rotate or flip. */ // NEW
        function endpointSide(state, terminal, source) { // NEW
            const saved = state.style[sideKey(source)]; // NEW
            if (state.style[flag] != '1' || !sides[saved] || !terminal) return null; // NEW
            const port = view.getTerminalPort(state, terminal, source); // NEW
            const constraint = graph.getConnectionConstraint(state, terminal, source); // NEW
            const name = allowedSide(state, terminal, source, constraintSide(port, constraint, saved)); // NEW
            return name && { name, terminal: port, ...sides[name] }; // NEW
        } // NEW

        /** Remove redundant points without removing a deliberate reversal around a terminal. */ // NEW
        function simplifyPoints(points, tolerance) { // NEW
            const result = []; // NEW
            points.forEach(point => { // NEW
                if (!finite(point)) return; // NEW
                const last = result[result.length - 1]; // NEW
                if (last && Math.abs(last.x - point.x) < tolerance && Math.abs(last.y - point.y) < tolerance) return; // NEW
                result.push(point.clone()); // NEW
                while (result.length >= 3) { // NEW
                    const [a, b, c] = result.slice(-3); // NEW
                    const vertical = Math.abs(a.x - b.x) < tolerance && Math.abs(b.x - c.x) < tolerance && (b.y - a.y) * (c.y - b.y) >= 0; // NEW
                    const horizontal = Math.abs(a.y - b.y) < tolerance && Math.abs(b.y - c.y) < tolerance && (b.x - a.x) * (c.x - b.x) >= 0; // NEW
                    if (!vertical && !horizontal) break; // NEW
                    result.splice(result.length - 2, 1); // NEW
                } // NEW
            }); // NEW
            return result; // NEW
        } // NEW

        /** Replace a conflicting terminal leg with an outward jetty and bends outside that terminal's bounds. */ // NEW
        function outwardPoints(points, side, clearance) { // NEW
            if (!side || points.length < 2 || !finite(points[0]) || !finite(points[1])) return points; // NEW
            const [p, q, r] = points, axis = side.x ? 'x' : 'y', other = side.x ? 'y' : 'x', sign = side[axis], tolerance = 0.15; // NEW
            if (Math.abs(q[other] - p[other]) < tolerance && (q[axis] - p[axis]) * sign >= clearance - tolerance) return points; // NEW
            const terminal = side.terminal, jetty = p.clone(); // NEW
            const near = axis === 'x' ? terminal.x : terminal.y, size = axis === 'x' ? terminal.width : terminal.height; // NEW
            jetty[axis] = sign > 0 ? Math.max(p[axis] + clearance, near + size + clearance) : Math.min(p[axis] - clearance, near - clearance); // NEW
            if (!r) { // NEW
                const corner = jetty.clone(); corner[other] = q[other]; return [p, jetty, corner, q]; // NEW
            } // NEW
            if (Math.abs(q[axis] - p[axis]) < tolerance) { // NEW: preserve an existing crossbar while shifting its adjoining leg outside the chosen side.
                const corner = jetty.clone(); corner[other] = q[other]; return [p, jetty, corner, ...points.slice(2)]; // NEW
            } // NEW
            const boundary = other === 'x' ? terminal.x : terminal.y, extent = other === 'x' ? terminal.width : terminal.height; // NEW
            const detour = r[other] < p[other] ? boundary - clearance : boundary + extent + clearance; // NEW
            const first = jetty.clone(), last = q.clone(); first[other] = detour; last[other] = detour; // NEW
            return [p, jetty, first, last, ...points.slice(2)]; // NEW: an old waypoint behind the chosen side must route around, not back through, the terminal.
        } // NEW

        /** Native SegmentConnector ignores direction masks, so enforce endpoint clearance on its rendered result too. */ // NEW
        function enforceSides(state, source, target) { // NEW
            if (state.style[flag] != '1' || !sides[state.style.sourcePortConstraint] && !sides[state.style.targetPortConstraint]) return; // NEW
            if (!graph.isOrthogonal(state) || !state.absolutePoints || state.absolutePoints.some(point => !finite(point))) return; // NEW
            const departure = endpointSide(state, source, true), arrival = endpointSide(state, target, false); // NEW
            if (!departure && !arrival) return; // NEW
            let points = simplifyPoints(state.absolutePoints, 0.15); // NEW
            points = outwardPoints(points, departure, Math.max(10, Number(mxEdgeStyle.getJettySize(state, true)) || 0) * view.scale); // NEW
            points = outwardPoints(points.reverse(), arrival, Math.max(10, Number(mxEdgeStyle.getJettySize(state, false)) || 0) * view.scale).reverse(); // NEW
            state.absolutePoints = simplifyPoints(points, 0.15); // NEW
        } // NEW

        /** Collapse duplicate/collinear points, then require opposite parallel legs and one crossbar. */ // NEW
        function uRoute(state) { // NEW
            if (!state || !state.absolutePoints || !graph.isOrthogonal(state) || !state.visibleSourceState || !state.visibleTargetState) return null; // NEW
            if (state.absolutePoints.some(point => !finite(point))) return null; // NEW
            const points = simplifyPoints(state.absolutePoints, 0.15).map(world), tolerance = 0.15 / view.scale; // CHANGE
            const source = points[0], target = points[points.length - 1]; // NEW
            const maxStart = sides[state.style.sourcePortConstraint] ? 3 : 0, maxEnd = sides[state.style.targetPortConstraint] ? 3 : 0; // NEW
            for (let start = 0; start <= maxStart; start++) { // NEW
                const end = points.length - start - 4; // NEW
                if (end < 0 || end > maxEnd) continue; // NEW
                const [a, b, c, d] = points.slice(start, start + 4); // NEW
                const vertical = Math.abs(a.x - b.x) < tolerance && Math.abs(b.y - c.y) < tolerance && Math.abs(c.x - d.x) < tolerance; // NEW
                const horizontal = Math.abs(a.y - b.y) < tolerance && Math.abs(b.x - c.x) < tolerance && Math.abs(c.y - d.y) < tolerance; // NEW
                if (!vertical && !horizontal) continue; // NEW
                const axis = vertical ? 'y' : 'x', sign = Math.sign(b[axis] - a[axis]); // NEW
                if (!sign || sign !== Math.sign(c[axis] - d[axis])) continue; // NEW
                return { source, target, axis, sign, bar: b[axis], sourceInset: new mxPoint(a.x - source.x, a.y - source.y), targetInset: new mxPoint(d.x - target.x, d.y - target.y), origin: state.origin.clone() }; // CHANGE: retain the U's core beyond endpoint clearance bends.
            } // NEW
            return null; // NEW
        } // NEW

        /** Collect through groups and ports without scanning unrelated diagram edges on each drag. */ // NEW
        function captureRoutes(cells) { // NEW
            const edges = new Set(), routes = new Map(); // NEW
            (cells || []).forEach(cell => visit(cell, child => { // NEW
                if (model.isVertex(child)) model.getEdges(child).forEach(edge => edges.add(edge)); // NEW
            })); // NEW
            edges.forEach(edge => { // NEW
                if (!participates(edge) || (cells || []).includes(edge)) return; // NEW: explicit edge dragging owns its bends.
                const route = uRoute(view.getState(edge)); // NEW
                if (route) routes.set(edge, route); // NEW
            }); // NEW
            return routes; // NEW
        } // NEW

        /** Use current fixed endpoints; translate a shared move once and retain the bar for independent moves. */ // NEW
        function routePoints(state, route) { // NEW
            const absolute = state.absolutePoints; // NEW
            if (!absolute || !finite(absolute[0]) || !finite(absolute[absolute.length - 1])) return null; // NEW
            const source = world(absolute[0]), target = world(absolute[absolute.length - 1]), axis = route.axis; // NEW
            const ds = source[axis] - route.source[axis], dt = target[axis] - route.target[axis]; // NEW
            let bar = route.bar + (Math.abs(ds - dt) < 0.01 ? ds : state.origin[axis] - route.origin[axis]); // NEW
            const limit = route.sign > 0 ? Math.max(source[axis], target[axis]) : Math.min(source[axis], target[axis]); // NEW
            const clearance = Math.max(10, Number(mxEdgeStyle.getJettySize(state, true)) || 0, Number(mxEdgeStyle.getJettySize(state, false)) || 0); // NEW
            if ((bar - limit) * route.sign < clearance) bar = limit + route.sign * clearance; // NEW: a box crossing the bar must not reverse the attachment's outgoing leg.
            const first = source.clone(), last = target.clone(); // NEW
            first.x += route.sourceInset.x; first.y += route.sourceInset.y; last.x += route.targetInset.x; last.y += route.targetInset.y; // NEW
            first[axis] = bar; last[axis] = bar; // NEW
            return [local(first, state), local(last, state)]; // NEW
        } // NEW

        const updatePoints = view.updatePoints; // NEW
        view.updatePoints = function (state, points, source, target) { // NEW
            if (!activeRoutes && !endpointGesture && (state.style[flag] != '1' || !sides[state.style.sourcePortConstraint] && !sides[state.style.targetPortConstraint])) return updatePoints.apply(this, arguments); // NEW
            if (endpointGesture && state.style[flag] == '1') { // NEW
                const gesture = endpointGesture; // NEW
                if (gesture.isSource || gesture.isTarget) { // CHANGE
                    delete state.style[gesture.isSource ? 'sourcePort' : 'targetPort']; // NEW: a previous endpoint's child port cannot determine the new terminal's side.
                    previewSide(state, gesture.isSource ? source : target, gesture.isSource, gesture.getConstraintHandler().currentConstraint); // NEW
                } // NEW
            } // NEW
            const route = activeRoutes && activeRoutes.get(state.cell); // NEW
            const adjusted = route && routePoints(state, route); // NEW
            if (adjusted) route.points = adjusted; // NEW: preview and commit share this pure calculation.
            const originalStyle = state.style, resolved = { ...originalStyle }; // NEW
            for (const isSource of [true, false]) { const side = endpointSide(state, isSource ? source : target, isSource); if (side) resolved[sideKey(isSource)] = side.name; } // NEW
            try { state.style = resolved; updatePoints.call(this, state, adjusted || points, source, target); enforceSides(state, source, target); } // CHANGE
            finally { state.style = originalStyle; } // NEW: rotation changes routing direction, never persisted styles during rendering.
        }; // NEW
        const updateFloating = view.updateFloatingTerminalPoints; // NEW
        view.updateFloatingTerminalPoints = function (state, source, target) { // NEW
            updateFloating.apply(this, arguments); enforceSides(state, source, target); // NEW: body drops obtain their target point only after waypoint routing finishes.
        }; // NEW

        /** Hover-arrow gestures choose a side before routing; ordinary explicit points use their actual constraints. */ // NEW
        const connection = graph.connectionHandler, hover = ui.hoverIcons; // NEW
        if (hover && connection && typeof hover.drag === 'function') { // NEW
            const drag = hover.drag; // NEW
            hover.drag = function (event) { // CHANGE
                const arrow = event && (event.currentTarget || event.target); // NEW
                const direction = arrow === this.arrowLeft ? 'west' : arrow === this.arrowRight ? 'east' : arrow === this.arrowUp ? 'north' : arrow === this.arrowDown ? 'south' : this.getDirection(); // NEW: touch may begin without a preceding mouseenter.
                const state = this.currentState, result = drag.apply(this, arguments); // CHANGE
                if (!state || connection.previous !== state || !sides[direction] || !connection.edgeState) return result; // NEW
                const vector = sides[direction], center = new mxPoint(state.getCenterX(), state.getCenterY()); // NEW
                const far = new mxPoint(center.x + vector.x * (state.width + state.height + 100), center.y + vector.y * (state.width + state.height + 100)); // NEW
                const probe = connection.edgeState.clone(); probe.absolutePoints = [null, far]; // NEW
                const point = view.getFloatingTerminalPoint(probe, state, null, true); // NEW
                connection.sourceConstraint = graph.getOutlineConstraint(point, state); // NEW
                connection.first = graph.getConnectionPoint(state, connection.sourceConstraint, false); // NEW
                previewSide(connection.edgeState, state, true, connection.sourceConstraint); // NEW
                return result; // NEW
            }; // NEW
        } // NEW
        if (connection && typeof connection.updateEdgeState === 'function') { // NEW
            const update = connection.updateEdgeState, connect = connection.connect; // NEW
            connection.updateEdgeState = function (current, constraint) { // NEW
                previewSide(this.edgeState, this.previous, true, this.sourceConstraint); // NEW
                previewSide(this.edgeState, this.currentState, false, constraint); // NEW
                return update.apply(this, arguments); // NEW
            }; // NEW
            connection.connect = function (_source, target) { // NEW
                if (!this.edgeState) this.edgeState = this.createEdgeState(null); // NEW
                previewSide(this.edgeState, this.previous || view.getState(_source), true, this.sourceConstraint); // NEW
                previewSide(this.edgeState, target && view.getState(target), false, this.constraintHandler.currentConstraint); // NEW
                return connect.apply(this, arguments); // NEW: native insertion copies preview styles into the same creation transaction.
            }; // NEW
        } // NEW

        /** Reconnection previews resolve outline constraints inside the native handler; commits replace only the edited end. */ // NEW
        const createEdgeHandler = graph.createEdgeHandler; // NEW
        if (typeof createEdgeHandler === 'function') graph.createEdgeHandler = function () { // NEW
            const edgeHandler = createEdgeHandler.apply(this, arguments); // NEW
            if (!edgeHandler) return edgeHandler; // NEW
            const update = edgeHandler.updatePreviewState, connect = edgeHandler.connect; // NEW
            edgeHandler.updatePreviewState = function () { // NEW
                const previous = endpointGesture; // NEW
                try { endpointGesture = this; return update.apply(this, arguments); } finally { endpointGesture = previous; } // NEW
            }; // NEW
            edgeHandler.connect = function (edge, terminal, source) { // NEW
                if (!participates(edge)) return connect.apply(this, arguments); // NEW
                const constraint = this.getConstraintHandler().currentConstraint, terminalState = terminal && view.getState(terminal); // NEW
                const preview = this.state.clone(); delete preview.style[source ? 'sourcePort' : 'targetPort']; // NEW
                const name = constraint && finite(constraint.point) ? allowedSide(preview, terminalState, source, constraintSide(terminalState, constraint)) : null; // CHANGE
                model.beginUpdate(); // NEW
                try { graph.setCellStyles(sideKey(source), name, [edge]); return connect.apply(this, arguments); } finally { model.endUpdate(); } // NEW
            }; // NEW
            return edgeHandler; // NEW
        }; // NEW

        /** Validate changed states before taking coordinates; model notifications have not run yet. */ // NEW
        function validateChanges(changes) { // NEW
            changes.forEach(change => { // NEW
                const cell = change.cell || change.child, state = cell && view.getState(cell); // NEW
                if (state && change instanceof mxStyleChange) state.invalidStyle = true; // NEW: a reconnect may have just removed a cached constraint.
                if (cell) view.invalidate(cell); // NEW
            }); // NEW
            view.validate(); // NEW
        } // NEW

        /** Resolve only actual visible terminals, never substitute a collapsed group's perimeter for a hidden child. */ // NEW
        function pinEndpoint(edge, state, source) { // NEW
            const terminal = model.getTerminal(edge, source); // NEW
            if (!terminal) return true; // NEW: dangling ends stay free until attached.
            const constraint = graph.getConnectionConstraint(state, view.getState(terminal), source); // NEW
            if (constraint && finite(constraint.point)) return true; // NEW: ports, offsets and explicit off-center intent win.
            const terminalState = view.getState(terminal), visible = state.getVisibleTerminalState(source); // NEW
            if (!terminalState || visible !== terminalState) return false; // NEW
            const port = view.getTerminalPort(state, terminalState, source), points = state.absolutePoints; // NEW
            const point = points && points[source ? 0 : points.length - 1]; // NEW
            if (!port || !finite(point) || port.width <= 0 || port.height <= 0) return false; // NEW
            const inferred = graph.getOutlineConstraint(point, port); // NEW
            if (!inferred || !finite(inferred.point)) return false; // NEW
            graph.setConnectionConstraint(edge, terminal, source, inferred); // NEW
            return true; // NEW
        } // NEW

        model.addListener(mxEvent.BEFORE_UNDO, function (_sender, event) { // NEW
            const changes = event.getProperty('edit').changes.slice(); // NEW
            if (changes.some(change => change instanceof mxRootChange)) { // NEW: loading/replacing a document is not edge creation.
                pending.clear(); visit(model.getRoot(), cell => { known.add(cell); if (participates(cell)) pending.add(cell); }); return; // NEW
            } // NEW
            const added = new Set(), reconnecting = new Set(); // NEW
            changes.forEach(change => { // NEW
                if (change instanceof mxChildChange && model.contains(change.child)) visit(change.child, cell => { // NEW
                    if (!known.has(cell) && model.isEdge(cell)) added.add(cell); // NEW
                    known.add(cell); // NEW
                }); // NEW
                if (change instanceof mxTerminalChange && participates(change.cell)) reconnecting.add(change.cell); // NEW
            }); // NEW
            if (!added.size && !pending.size && !reconnecting.size) return; // NEW
            added.forEach(edge => { graph.setCellStyles(flag, '1', [edge]); pending.add(edge); }); // NEW
            reconnecting.forEach(edge => pending.add(edge)); // NEW
            validateChanges(event.getProperty('edit').changes); // NEW: include the newly written enrollment styles, even for already-rendered imported cells.
            pending.forEach(edge => { // NEW
                if (!model.contains(edge) || !participates(edge)) { pending.delete(edge); return; } // NEW
                const state = view.getState(edge); // NEW
                if (!state) return; // NEW
                const geometry = model.getGeometry(edge); // NEW
                if (edge.source && edge.source === edge.target && geometry && (!geometry.points || !geometry.points.length) && uRoute(state)) { // NEW
                    const next = geometry.clone(); next.points = state.absolutePoints.slice(1, -1).map(point => local(world(point), state)); model.setGeometry(edge, next); // NEW: fixed constraints disable the native loop style, so retain its already-rendered bends.
                } // NEW
                const sourcePinned = pinEndpoint(edge, state, true), targetPinned = pinEndpoint(edge, state, false); // NEW
                if (sourcePinned && targetPinned) pending.delete(edge); // NEW
            }); // NEW
        }); // NEW

        /** Keep route edits within native move/resize transactions, including direct plugin calls to cellsMoved. */ // NEW
        ['cellsMoved', 'cellsResized'].forEach(method => { // NEW
            const original = graph[method]; // NEW
            graph[method] = function (cells) { // NEW
                if (adjusting) return original.apply(this, arguments); // NEW
                if (method === 'cellsMoved' && !arguments[1] && !arguments[2]) return original.apply(this, arguments); // NEW
                const routes = captureRoutes(cells); // NEW
                if (!routes.size) return original.apply(this, arguments); // NEW
                model.beginUpdate(); adjusting = true; // NEW
                try { // NEW
                    const result = original.apply(this, arguments); // NEW
                    activeRoutes = routes; // NEW
                    (cells || []).forEach(cell => view.invalidate(cell)); view.validate(); // NEW
                    routes.forEach((route, edge) => { // NEW
                        const geometry = model.getGeometry(edge); // NEW
                        if (!geometry || !route.points || !model.contains(edge)) return; // NEW
                        const current = geometry.points; // NEW
                        if (current && current.length === route.points.length && current.every((p, i) => p && p.equals(route.points[i]))) return; // NEW
                        const next = geometry.clone(); next.points = route.points.map(point => point.clone()); model.setGeometry(edge, next); // NEW
                    }); // NEW
                    return result; // NEW
                } finally { activeRoutes = null; adjusting = false; model.endUpdate(); } // NEW
            }; // NEW
        }); // NEW

        const handler = graph.graphHandler; // NEW
        if (handler && typeof handler.updateLivePreview === 'function') { // NEW
            let previewRoutes = null; // NEW
            const start = handler.start, reset = handler.reset, update = handler.updateLivePreview; // NEW
            handler.start = function () { const result = start.apply(this, arguments); previewRoutes = captureRoutes(this.cells); return result; }; // NEW
            handler.reset = function () { try { return reset.apply(this, arguments); } finally { previewRoutes = null; } }; // NEW
            handler.updateLivePreview = function () { // NEW
                const previous = activeRoutes; // NEW
                try { activeRoutes = this.cloning ? null : previewRoutes; return update.apply(this, arguments); } // NEW
                finally { activeRoutes = previous; } // NEW: never persist geometry or leave a routing override active after a canceled gesture.
            }; // NEW
        } // NEW
        /** Resize handlers are per selection; wrap their live preview locally rather than changing shared prototypes. */ // NEW
        const createVertexHandler = graph.createVertexHandler; // NEW
        if (typeof createVertexHandler === 'function') graph.createVertexHandler = function (state) { // NEW
            const vertexHandler = createVertexHandler.apply(this, arguments); // NEW
            if (!vertexHandler || typeof vertexHandler.updateLivePreview !== 'function') return vertexHandler; // NEW
            let resizeRoutes = null; // NEW
            const start = vertexHandler.start, reset = vertexHandler.reset, update = vertexHandler.updateLivePreview; // NEW
            vertexHandler.start = function () { resizeRoutes = captureRoutes([state.cell]); return start.apply(this, arguments); }; // NEW
            vertexHandler.reset = function () { try { return reset.apply(this, arguments); } finally { resizeRoutes = null; } }; // NEW
            vertexHandler.updateLivePreview = function () { // NEW
                const previous = activeRoutes; // NEW
                try { activeRoutes = resizeRoutes; return update.apply(this, arguments); } // NEW
                finally { activeRoutes = previous; } // NEW
            }; // NEW
            return vertexHandler; // NEW
        }; // NEW
        graph.__trellisEdgeAttachmentGuard = true; // NEW
    } // NEW
    installEdgeAttachmentGuard(ui.editor && ui.editor.graph); // NEW

    const menus = ui.menus;
    const actions = ui.actions;

    /** Frequent actions stay direct; occasional and technical commands are ranked within purpose-based groups. */ // CHANGE
    const MENU_CATALOG = { // CHANGE
        file: [ // CHANGE
            'trellisGardenProjects', 'save', '-', // CHANGE
            { label: 'Export & Print', items: [{ custom: 'gardenExport' }, { menu: 'exportAs', label: 'Export Diagram' }, { menu: 'embed' }, '-', 'print'] }, // CHANGE: paper setup belongs to the print job.
            { label: 'Sharing & Sync', items: [
                'trellisUsers',
                ...(window.trellisMemberHub && window.TrellisMemberHub && window.trellisIdentity ? [] : ['trellisAccessMessages', 'trellisShareGardenProject']),
                'trellisCanvasSync', 'trellisIncomingChanges'
            ] },
            { label: 'File Tools', items: ['saveAs', 'import', 'properties'] }, { additional: true }, '-', 'trellisHome' // CHANGE: inventories own equipment access; Home follows even unclassified commands.
        ], // CHANGE
        edit: [ // CHANGE
            'undo', 'redo', '-', 'cut', 'copy', 'paste', '-', 'duplicate', 'delete', '-', // CHANGE
            { label: 'Find & Select', items: ['findReplace', '-', 'selectAll', 'selectNone', 'selectVertices', 'selectEdges'] }, // CHANGE
            { menu: 'arrange', label: 'Arrange' }, { menu: 'insert', label: 'Insert' }, // CHANGE
            { label: 'Text & Links', items: ['edit', 'editTooltip', '-', 'editLink', 'openLink'] }, // CHANGE
            { label: 'Advanced Editing', items: ['copyAsImage', 'copyAsSvg', '-', 'editData', 'editStyle', 'editGeometry', 'editDiagram'] } // CHANGE
        ], // CHANGE
        view: [ // CHANGE
            'zoomIn', 'zoomOut', 'fitWindow', 'fullscreen', '-', 'grid', '-', // CHANGE
            { label: 'Page Display', items: ['pageView', 'pageScale', 'pageTabs', '-', 'resetView', 'fitPage', 'fitTwoPages', 'fitPageWidth', '-', 'tooltips', 'animations'] }, // CHANGE
            { label: 'Interface Zoom', items: ['desktopResetZoom', 'desktopZoomIn', 'desktopZoomOut'] } // CHANGE
        ], // CHANGE
        arrange: [ // CHANGE
            'toFront', 'toBack', 'bringForward', 'sendBackward', '-', // CHANGE
            'group', 'ungroup', 'removeFromGroup', 'lockUnlock', '-', // CHANGE
            { menu: 'align' }, { menu: 'distribute' }, { menu: 'direction' }, { menu: 'turn' }, { menu: 'layout' }, { menu: 'navigation' }, '-', 'clearWaypoints', 'autosize' // CHANGE
        ], // CHANGE
        extras: [ // CHANGE
            { custom: 'settings' }, '-', // CHANGE
            { label: 'Extensions & Libraries', items: ['plugins', { custom: 'newLibrary' }, { custom: 'openLibrary' }] }, // CHANGE
            { label: 'Advanced Settings', items: [{ menu: 'language' }, { menu: 'appearance' }, { menu: 'theme' }, { menu: 'units' }, { menu: 'adaptiveColors' }, { menu: 'diagramLanguage' }, '-', 'trellisApiKeys', 'configuration', '-', 'copyConnect', 'collapseExpand', 'googleFonts', 'spellCheck', 'autoBkp', 'drafts', 'autosave', 'showStartScreen', 'mathematicalTypesetting', 'showRemoteCursors', 'shareCursor'] }, // CHANGE
            { label: 'Maintenance', items: ['trellisRestoreBuiltInDatabase', 'trellisRecoverRememberedView'] } // CHANGE
        ], // CHANGE
        help: ['trellisQuickstart', 'keyboardShortcuts', 'trellisUpdatesLinks', 'about', '-', { label: 'Developer Tools', items: ['openDevTools', { menu: 'testDevelop' }] }] // CHANGE
    }; // CHANGE
    const ACTION_LABELS = { // CHANGE
        trellisGardenProjects: 'Garden Projects…', import: 'Import Diagram or Image…', fitWindow: 'Fit Diagram', // CHANGE
        trellisQuickstart: 'Quickstart', trellisUpdatesLinks: 'Updates & Links', trellisUsers: 'Member Hub', // CHANGE
        newLibrary: 'New Library…', openLibrary: 'Open Library…', openLibraryFrom: 'Open Library…', // CHANGE
        desktopResetZoom: 'Actual Size', desktopZoomIn: 'Zoom In', desktopZoomOut: 'Zoom Out' // CHANGE
    }; // CHANGE
    /** Commands deliberately removed from the menu cannot leak back through legacy or third-party contributors. */ // CHANGE
    const claimedCommands = new Set([ // CHANGE
        'new', 'open', 'openFrom', 'openRecent', 'close', 'exit', 'synchronize', 'trellisAddToGardenLibrary', // CHANGE
        'pageSetup', 'trellisGardenEquipment', 'trellisGardenReferences', // CHANGE: retired menu entries cannot return through contributor fallbacks.
        'trellisJoinSharedCanvas', 'trellisJoinGardenProject', 'guides', 'ruler', 'connectionArrows', 'connectionPoints', // CHANGE
        'format', 'toggleShapes', 'outline', 'layers', 'tags', 'search', 'scratchpad', 'comments', 'chatWindowTitle', 'viewPanels', 'panels', 'trellisChangeMapHistory', // CHANGE: History remains reachable through its existing sidebar control.
        'quickStart', 'website', 'support', 'downloadDesktop', 'help', 'newLibrary', 'openLibrary', 'openLibraryFrom' // CHANGE
    ]); // CHANGE
    function claimCommands(entries) { // CHANGE
        for (const entry of entries) { // CHANGE
            if (typeof entry === 'string') claimedCommands.add(entry); // CHANGE
            else if (entry.menu) claimedCommands.add(entry.menu); // CHANGE
            else if (entry.items) claimCommands(entry.items); // CHANGE
        } // CHANGE
    } // CHANGE
    Object.values(MENU_CATALOG).forEach(claimCommands); // CHANGE

    function getMenu(name) {
        return menus && typeof menus.get === 'function' ? menus.get(name) : null;
    }

    function getAction(actionKey) {
        return actions && typeof actions.get === 'function' ? actions.get(actionKey) : null;
    }

    function getActionLabel(actionKey) {
        const action = getAction(actionKey);
        const title = action && typeof action.getTitle === 'function' ? action.getTitle() : null; // CHANGE: native labels may be resource keys.
        return ACTION_LABELS[actionKey] || title || (action && action.label) || actionKey; // CHANGE: retain custom labels when no translation exists.
    }

    function getRows(menu, parent) {
        const owner = parent || menu; // CHANGE: an empty submenu has no tbody; never mistake it for the menu root.
        const tbody = owner && owner.tbody;
        return tbody ? Array.prototype.slice.call(tbody.children || []) : [];
    }

    function isSeparator(row) {
        return !!(row && row.querySelector && row.querySelector('.mxPopupMenuSeparator, hr')); // CHANGE: native mxPopupMenu separators contain an hr rather than a separator class.
    }

    function normalizeLabel(value) {
        return String(value || '').replace(/\.\.\.|…/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function cleanSeparators(menu, parent) {
        const rows = getRows(menu, parent);
        let previousVisibleWasSeparator = true;
        let lastVisibleSeparator = null;

        rows.forEach(function (row) {
            if (row.style && row.style.display === 'none') return;

            if (isSeparator(row)) {
                if (previousVisibleWasSeparator) {
                    row.style.display = 'none';
                } else {
                    lastVisibleSeparator = row;
                    previousVisibleWasSeparator = true;
                }
                return;
            }

            lastVisibleSeparator = null;
            previousVisibleWasSeparator = false;
        });

        if (lastVisibleSeparator) {
            lastVisibleSeparator.style.display = 'none';
        }
    }

    function addSeparator(menu, parent) {
        if (menu && typeof menu.addSeparator === 'function') {
            menu.addSeparator(parent || null);
        }
    }

    function addSubmenu(menu, parent, label) {
        if (!menu || typeof menu.addItem !== 'function') {
            return null;
        }

        return menu.addItem(label, null, null, parent || null);
    }

    /** Explain facts we can establish; native actions without a reason retain an honest fallback. */ // CHANGE
    function unavailableActionReason(actionKey) {
        if (actionKey === 'trellisShareGardenProject') {
            const reason = getAction(actionKey)?.getAvailability?.()?.reason;
            if (reason) return reason;
        }
        if (actionKey === 'trellisAccessMessages') return 'Select a garden to review access messages.';
        if (actionKey === 'undo' && ui.canUndo && !ui.canUndo()) return 'There are no changes to undo.'; // CHANGE
        if (actionKey === 'redo' && ui.canRedo && !ui.canRedo()) return 'There are no changes to redo.'; // CHANGE
        const graph = ui.editor && ui.editor.graph; // CHANGE
        if (graph?.isEnabled && !graph.isEnabled()) return 'Editing is disabled in this editor.'; // CHANGE
        const selectionActions = ['cut', 'copy', 'delete', 'duplicate', 'edit', 'editData', 'editStyle', 'editGeometry', 'toFront', 'toBack']; // CHANGE
        if (graph?.isSelectionEmpty?.() && selectionActions.includes(actionKey)) return 'Select an appropriate object first.'; // CHANGE
        return 'Unavailable in the current editor state.'; // CHANGE
    } // CHANGE

    /** Preserve native action state while keeping blocked commands discoverable and rechecking stale menus. */ // CHANGE
    function addActionItem(menu, parent, actionKey, labelOverride) { // CHANGE
        const action = getAction(actionKey); // CHANGE
        if (!action || action.visible === false || !menu || typeof menu.addItem !== 'function') return false; // CHANGE
        const enabled = typeof action.isEnabled === 'function' ? !!action.isEnabled() : action.enabled !== false; // CHANGE
        const row = menu.addItem(labelOverride || getActionLabel(actionKey), null, function (event) { // CHANGE
            const current = getAction(actionKey); // CHANGE
            if (!current || current.visible === false || (typeof current.isEnabled === 'function' ? !current.isEnabled() : current.enabled === false)) return; // CHANGE
            try { if (typeof current.funct === 'function') current.funct(null, event); } // CHANGE
            catch (error) { ui.handleError?.(error); } // CHANGE: retain the native menu's synchronous error reporting.
        }, parent || null, null, enabled); // CHANGE
        if (row) { // CHANGE
            row.setAttribute('aria-disabled', String(!enabled));
            if (actionKey === 'trellisShareGardenProject') row.setAttribute('data-trellis-quickstart', 'share');
            if (ui.menus && ui.menus.addShortcut) ui.menus.addShortcut(row, action, menu.hideShortcuts); // CHANGE: unavailable explanations take precedence over shortcut tooltips below.
            if (!enabled) { // CHANGE
                const reason = unavailableActionReason(actionKey); // CHANGE
                row.title = reason; row.setAttribute('aria-description', reason); // CHANGE: explanations do not add height to compact menu rows.
            } // CHANGE
            if (action.toggleAction && action.isSelected && action.isSelected() && menu.addCheckmark && typeof Editor !== 'undefined') menu.addCheckmark(row, Editor.checkmarkImage); // CHANGE
        } // CHANGE
        return true; // CHANGE
    } // CHANGE

    function addNamedSubmenu(menu, parent, menuKey, labelOverride) {
        if (!menus || typeof menus.addSubmenu !== 'function') {
            return false;
        }

        if (typeof menus.get === 'function' && !menus.get(menuKey)) {
            return false;
        }

        menus.addSubmenu(menuKey, menu, parent || null, labelOverride || null);
        return true;
    }

    function addMenuOverflow(menu, parent, label, buildItems) {
        const submenu = addSubmenu(menu, parent, label);
        if (submenu && typeof buildItems === 'function') {
            buildItems(submenu);
            cleanSeparators(menu, submenu);
            if (!submenu.tbody || !getRows(menu, submenu).some(row => row.style.display !== 'none' && !isSeparator(row))) submenu.remove(); // CHANGE
        }
        return submenu;
    }

    /** Add context-sensitive commands using their current controller, not a captured document or selection. */ // CHANGE
    function addCustomItem(menu, parent, kind) { // CHANGE
        if (kind === 'newLibrary' || kind === 'openLibrary') { // CHANGE
            const key = kind === 'newLibrary' ? 'newLibrary' : 'openLibraryFrom'; // CHANGE
            if (getMenu(key)) addNamedSubmenu(menu, parent, key, ACTION_LABELS[key]); // CHANGE
            else addActionItem(menu, parent, kind, ACTION_LABELS[kind]); // CHANGE
            return; // CHANGE
        } // CHANGE
        if (kind === 'settings') { // CHANGE
            if (typeof window.TrellisSettings?.open !== 'function') return; // CHANGE
            menu.addItem('Settings…', null, function () { // CHANGE
                Promise.resolve(window.TrellisSettings.open(ui, { tab: 'preferences' })).catch(error => ui.handleError?.(error)); // CHANGE
            }, parent); // CHANGE
            return; // CHANGE
        } // CHANGE
        const dashboard = ui.editor?.graph?.__trellisGardenDashboard; // CHANGE
        if (!dashboard?.exportGardenData || window.TrellisContentPolicy?.isWorkspace?.(ui) === false) return; // CHANGE
        const enabled = !!dashboard.canExportGardenData(); // CHANGE
        const row = menu.addItem('Export Garden Data…', null, function () { // CHANGE
            const current = ui.editor?.graph?.__trellisGardenDashboard; // CHANGE
            if (current?.canExportGardenData()) current.exportGardenData(); // CHANGE
        }, parent, null, enabled); // CHANGE
        if (row) { // CHANGE
            row.setAttribute('aria-disabled', String(!enabled)); // CHANGE
            row.title = enabled ? 'Download a CSV for the selected garden and year.' : 'Select a garden in the Garden workspace to export its data.'; // CHANGE
            if (!enabled) row.setAttribute('aria-description', row.title); // CHANGE
        } // CHANGE
    } // CHANGE

    /** Reuse native submenus and action mechanics; empty optional groups disappear automatically. */ // CHANGE
    function buildMenu(menu, parent, entries) { // CHANGE
        for (const entry of entries) { // CHANGE
            if (entry === '-') addSeparator(menu, parent); // CHANGE
            else if (typeof entry === 'string') addActionItem(menu, parent, entry); // CHANGE
            else if (entry.menu) addNamedSubmenu(menu, parent, entry.menu, entry.label); // CHANGE
            else if (entry.custom) addCustomItem(menu, parent, entry.custom); // CHANGE
            else addMenuOverflow(menu, parent, entry.label, submenu => buildMenu(menu, submenu, entry.items)); // CHANGE
        } // CHANGE
        cleanSeparators(menu, parent); // CHANGE
    } // CHANGE

    /** Collect only unclassified extension commands, scoped to one synchronous native menu build. */ // CHANGE
    function collectAdditional(menu, parent, original, receiver) { // CHANGE
        const addItem = menu.addItem, separator = menu.addSeparator; // CHANGE
        const addAction = menus.addMenuItem, addSubmenu = menus.addSubmenu; // CHANGE
        const methods = [[menu, 'addItem'], [menu, 'addSeparator'], [menus, 'addMenuItem'], [menus, 'addSubmenu']].map(([owner, key]) => ({ owner, key, descriptor: Object.getOwnPropertyDescriptor(owner, key) })); // CHANGE: preserve inheritance as well as function identity when restoring interception.
        const labels = new Set(['Garden Resources', 'Garden References', 'Trellis Users'].map(normalizeLabel)); // CHANGE: historical raw-label contributors cannot recreate retired destinations or the old Hub name.
        for (const key of claimedCommands) { // CHANGE
            labels.add(normalizeLabel(getActionLabel(key))); // CHANGE
            labels.add(normalizeLabel(mxResources.get(key))); // CHANGE
        } // CHANGE
        labels.add(normalizeLabel(mxResources.get('search') + ':')); // CHANGE
        menu.addItem = function (title, icon, callback, owner, ...rest) { // CHANGE
            const row = addItem.call(this, title, icon, callback, owner && !owner.__trellisExcluded ? owner : parent, ...rest); // CHANGE: preserve unknown extension children by flattening a retired raw-label group into Additional Commands.
            if (row) { // CHANGE
                row.__trellisHasCommand = typeof callback === 'function'; // CHANGE
                if (labels.has(normalizeLabel(title))) { row.__trellisExcluded = true; row.remove(); } // CHANGE
            } // CHANGE
            return row; // CHANGE
        }; // CHANGE
        menu.addSeparator = function (owner, ...rest) { return separator.call(this, owner && !owner.__trellisExcluded ? owner : parent, ...rest); }; // CHANGE
        if (addAction) menus.addMenuItem = function (popup, key, owner, ...rest) { // CHANGE
            if (popup === menu && claimedCommands.has(key)) return null; // CHANGE
            return addAction.call(this, popup, key, owner || (popup === menu ? parent : null), ...rest); // CHANGE
        }; // CHANGE
        if (addSubmenu) menus.addSubmenu = function (key, popup, owner, ...rest) { // CHANGE
            if (popup === menu && claimedCommands.has(key)) return null; // CHANGE
            return addSubmenu.call(this, key, popup, owner || (popup === menu ? parent : null), ...rest); // CHANGE
        }; // CHANGE
        collectingAdditional = true; // CHANGE
        try { original.call(receiver, menu, parent); } // CHANGE
        catch (error) { console.error('Trellis additional menu commands failed:', error); } // CHANGE: an optional contributor cannot remove the curated menu.
        finally { // CHANGE
            collectingAdditional = false; // CHANGE
            for (const { owner, key, descriptor } of methods) { // CHANGE
                if (descriptor) Object.defineProperty(owner, key, descriptor); // CHANGE
                else delete owner[key]; // CHANGE: late native/prototype extensions remain visible to this editor.
            } // CHANGE
        } // CHANGE
        function prune(owner) { // CHANGE
            for (const row of getRows(menu, owner)) { // CHANGE
                if (isSeparator(row)) continue; // CHANGE
                if (row.tbody) prune(row); // CHANGE
                if (row.__trellisExcluded || (row.tbody ? !getRows(menu, row).some(child => child.style.display !== 'none' && !isSeparator(child)) : !row.__trellisHasCommand)) row.remove(); // CHANGE
            } // CHANGE
            cleanSeparators(menu, owner); // CHANGE
        } // CHANGE
        prune(parent); // CHANGE
    } // CHANGE
    let collectingAdditional = false; // CHANGE

    /** Preserve Menu identity and legacy wrapper chains, including contributors registered after cleanup. */ // CHANGE
    function installMenu(menuKey, entries) { // CHANGE
        const entry = getMenu(menuKey); // CHANGE
        if (!entry) return; // CHANGE
        function compose(original) { // CHANGE
            return function (menu, parent) { // CHANGE
                if (collectingAdditional) return original.apply(this, arguments); // CHANGE
                menu.showDisabled = true; // CHANGE: native submenus retain disabled commands just like curated action rows.
                const fallback = entries.findIndex(entry => entry && entry.additional); // CHANGE: the catalog may reserve a fallback position before its final navigation command.
                buildMenu(menu, parent || null, fallback < 0 ? entries : entries.slice(0, fallback)); // CHANGE
                addMenuOverflow(menu, parent, 'Additional Commands', owner => collectAdditional(menu, owner, original, this)); // CHANGE
                if (fallback >= 0) buildMenu(menu, parent || null, entries.slice(fallback + 1)); // CHANGE
                cleanSeparators(menu, parent); // CHANGE
            }; // CHANGE
        } // CHANGE
        let current = compose(typeof entry.funct === 'function' ? entry.funct : function () {}); // CHANGE
        Object.defineProperty(entry, 'funct', { // CHANGE
            configurable: true, enumerable: true, // CHANGE
            get() { return current; }, // CHANGE
            set(next) { if (typeof next === 'function' && next !== current) current = compose(next); } // CHANGE
        }); // CHANGE
    } // CHANGE

    /** Keep product labels instance-local; native theme/language rebuilds still use the original Menu objects. */ // CHANGE
    function installMenubar() { // CHANGE
        if (!menus) return; // CHANGE: lightweight embedded hosts can omit the menubar entirely.
        const headings = { file: 'Project', extras: 'Settings' }; // CHANGE
        menus.defaultMenuItems = ['file', 'edit', 'view', 'extras', 'help']; // CHANGE
        const created = menus.menuCreated; // CHANGE
        menus.menuCreated = function (entry, element, ...rest) { // CHANGE
            const result = created?.call(this, entry, element, ...rest); // CHANGE
            for (const [key, label] of Object.entries(headings)) { // CHANGE
                if (entry === getMenu(key) && element) { element.textContent = label; element.setAttribute('title', label); } // CHANGE
            } // CHANGE
            return result; // CHANGE
        }; // CHANGE
        const menubar = ui.menubar; // CHANGE
        if (!menubar?.container || typeof menubar.addMenu !== 'function') return; // CHANGE
        for (const child of Array.from(menubar.container.children)) { // CHANGE
            if (child.classList.contains('geItem')) { mxEvent.removeAllListeners?.(child); child.remove(); } // CHANGE
        } // CHANGE
        const anchor = menubar.container.firstChild; // CHANGE
        for (const key of menus.defaultMenuItems) { // CHANGE
            const entry = getMenu(key); // CHANGE
            if (!entry) continue; // CHANGE
            const element = menubar.addMenu(headings[key] || mxResources.get(key), function () { return entry.funct.apply(menus, arguments); }, anchor); // CHANGE
            menus.menuCreated(entry, element); // CHANGE
        } // CHANGE
    } // CHANGE

    /** Desktop zoom actions were previously registered only when Help opened; View must work first. */ // CHANGE
    function installInterfaceZoom() { // CHANGE
        for (const key of ['desktopResetZoom', 'desktopZoomIn', 'desktopZoomOut']) { // CHANGE
            if (!getAction(key) && typeof ui[key] === 'function' && actions?.addAction) { // CHANGE
                const action = actions.addAction(key, () => ui[key]()); // CHANGE
                action.label = ACTION_LABELS[key]; // CHANGE
            } // CHANGE
        } // CHANGE
    } // CHANGE

    /** Retired aid shortcuts cannot restore hidden controls or toggle connector creation off. */ // CHANGE
    function installDrawingControls() { // CHANGE
        for (const key of ['guides', 'ruler', 'connectionArrows', 'connectionPoints']) { // CHANGE
            const action = getAction(key); // CHANGE
            if (action) { action.visible = false; action.shortcut = null; action.funct = function () {}; } // CHANGE
        } // CHANGE
        for (const bindings of [ui.altShiftActions, ui.ctrlShiftActions, ui.ctrlActions, ui.altActions]) { // CHANGE
            if (!bindings) continue; // CHANGE
            for (const key of Object.keys(bindings)) if (['guides', 'ruler', 'connectionArrows', 'connectionPoints'].includes(bindings[key])) delete bindings[key]; // CHANGE
        } // CHANGE
        window.Trellis.ui.applyDrawingControls(ui); // CHANGE
        for (const event of ['pageSelected', 'fileLoaded']) ui.editor?.addListener?.(event, () => window.Trellis.ui.applyDrawingControls(ui)); // CHANGE
    } // CHANGE

    /** Keep the native outline action and shortcut, naming its command and floating window consistently. */ // NEW
    function installMinimapLabel() { // NEW
        const action = getAction('outline'); // NEW
        if (!action) return; // NEW
        action.label = 'Minimap'; // NEW
        action.getTitle = function () { return this.label; }; // NEW: this product label is not a draw.io resource key.
        function updateTitle() { // NEW
            actions.outlineWindow?.window.setTitle('Minimap'); // NEW: the native outline event also covers keyboard activation.
        } // NEW
        ui.addListener('outline', updateTitle); // NEW
        updateTitle(); // NEW: handle a window that was already created before plugin installation.
    } // NEW

    function removeChild(child) {
        if (child && child.parentNode) {
            child.parentNode.removeChild(child);
        }
    }

    function shouldPreserveMainToolbarChild(child, index) {
        return index === 0 || !!(child && child.classList && child.classList.contains('geZoomInput')) || !!(child && child.dataset && child.dataset.trellisCanvasViewControls === '1'); // CHANGE: preserve personal view controls alongside native zoom.
    }

    /** Replace the panel dropdown with a native Shapes action button, preserving its icon and responsive breakpoint. */ // NEW
    function installShapesToggle() { // NEW
        const toolbar = ui.toolbar, original = toolbar?.container?.firstElementChild; // NEW
        if (!original || original.dataset.trellisShapesToggle === '1' || !getAction('toggleShapes') || typeof toolbar.addItem !== 'function') return; // NEW
        const button = toolbar.addItem(null, 'toggleShapes'); // NEW: reuse native activation, tooltip, and enabled-state handling.
        button.dataset.trellisShapesToggle = '1'; // NEW
        button.style.backgroundImage = original.style.backgroundImage; // NEW
        button.style.display = original.style.display; // NEW: preserve the native startup decision on narrow screens until the next resize.
        const minWidth = original.getAttribute('data-min-width'); // NEW
        if (minWidth != null) button.setAttribute('data-min-width', minWidth); // NEW
        button.setAttribute('role', 'button'); // NEW
        button.setAttribute('tabindex', '0'); // NEW
        ui.dependsOnLanguage(function () { button.setAttribute('aria-label', mxResources.get('shapes')); }); // NEW
        mxEvent.addListener(button, 'keydown', function (event) { // NEW: native toolbar anchors need keyboard activation when made focusable.
            if (event.key === 'Enter' || event.key === ' ') { button.click(); mxEvent.consume(event); } // NEW: do not also run graph keyboard commands.
        }); // NEW
        mxEvent.removeAllListeners(original); // NEW: detached dropdowns must not respond to queued pointer events.
        original.replaceWith(button); // NEW
    } // NEW

    function pruneMainToolbar() {
        const container = ui.toolbar && ui.toolbar.container;
        if (!container || !container.children) {
            return;
        }

        installShapesToggle(); // CHANGE: repeat pruning safely without replacing an already installed Shapes button.
        Array.prototype.slice.call(container.children).forEach(function (child, index) {
            if (!shouldPreserveMainToolbarChild(child, index)) {
                removeChild(child);
            }
        });
    }

    function pruneHeaderToolbar() {
        const container = ui.toolbarContainer;
        if (!container || !container.querySelector) {
            return;
        }

        const toolbarEnd = container.querySelector('.geToolbarEnd');
        if (!toolbarEnd || !toolbarEnd.children) {
            return;
        }

        if (typeof Editor === 'undefined') return; // CHANGE: native toolbar icons are defined by the host editor.
        const hiddenIcons = [Editor.chevronUpImage, Editor.chevronDownImage, // CHANGE: identify native controls independently of order and language.
            Editor.fullscreenImage, Editor.fullscreenExitImage].filter(Boolean); // CHANGE
        for (const child of Array.from(toolbarEnd.children)) { // CHANGE
            if (child.matches('a.geButton') && hiddenIcons.some(icon => child.style.backgroundImage.includes(icon))) { // CHANGE
                mxEvent.removeAllListeners(child); // CHANGE: draw.io may have queued a compact-toggle click for a short screen.
                removeChild(child); // CHANGE
            } // CHANGE
        } // CHANGE
    }

    function pruneToolbar() {
        pruneMainToolbar();
        pruneHeaderToolbar();
    }

    function applyStartupLayout() {
        if (typeof ui.setCompactMode === 'function') {
            ui.setCompactMode(true, false, 0); // CHANGE: plugin startup follows draw.io's saved layout restoration.
        }

        if (typeof ui.toggleShapesPanel === 'function') {
            ui.toggleShapesPanel(false);
        }

        ui.__trellisRightSidebar?.restore(); // CHANGE: restore personal tabs and visibility instead of forcing the sidebar closed.

        pruneToolbar();

        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
            window.setTimeout(pruneToolbar, 0);
        }
    }

    installMinimapLabel(); // CHANGE: preserve native Minimap naming and its existing shortcut outside these menus.
    installInterfaceZoom(); // CHANGE
    Object.entries(MENU_CATALOG).forEach(([key, entries]) => installMenu(key, entries)); // CHANGE
    installMenubar(); // CHANGE
    applyStartupLayout();
    installDrawingControls(); // CHANGE: run after the initial native layout has been restored.
});
