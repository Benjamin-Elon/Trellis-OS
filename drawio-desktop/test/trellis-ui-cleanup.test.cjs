const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const projectRoot = path.resolve(__dirname, "..");
const pluginPath = path.join(projectRoot, "drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js");

const HEADER_ICONS = { // NEW: mirror draw.io's anchor icons independently of localized tooltips.
    fullscreenImage: "fullscreen.svg", // NEW
    fullscreenExitImage: "fullscreen-exit.svg", // NEW
    chevronUpImage: "chevron-up.svg", // NEW
    chevronDownImage: "chevron-down.svg", // NEW
    rightPanelOpenImage: "format.svg" // NEW
}; // NEW

const ACTION_LABELS = {
    trellisGardenProjects: 'Garden Projects', save: 'Save', saveAs: 'Save As', import: 'Import', properties: 'Properties', trellisHome: 'Trellis Home', // CHANGE
    fitWindow: 'Fit', fitPage: 'Fit Page', fitTwoPages: 'Fit Two Pages', fitPageWidth: 'Fit Page Width', // CHANGE
    trellisQuickstart: 'Quickstart', keyboardShortcuts: 'Keyboard Shortcuts', trellisUpdatesLinks: 'Updates', about: 'About', openDevTools: 'Developer Tools', // CHANGE
    configuration: 'Configuration', trellisUsers: 'Members', trellisCanvasSync: 'Project Sync', trellisIncomingChanges: 'Review Incoming Changes', // CHANGE
    trellisGardenEquipment: 'Equipment', trellisGardenReferences: 'References', trellisRecoverRememberedView: 'Recover Remembered View', // CHANGE
    synchronize: "Synchronize",
    pageSetup: "Page Setup",
    close: "Close",
    exit: "Exit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    copyAsImage: "Copy As Image",
    copyAsSvg: "Copy As SVG",
    paste: "Paste",
    delete: "Delete",
    duplicate: "Duplicate",
    findReplace: "Find/Replace",
    editData: "Edit Data",
    editTooltip: "Edit Tooltip",
    editStyle: "Edit Style",
    editGeometry: "Edit Geometry",
    edit: "Edit",
    editLink: "Edit Link",
    openLink: "Open Link",
    selectVertices: "Select Vertices",
    selectEdges: "Select Edges",
    selectAll: "Select All",
    selectNone: "Select None",
    lockUnlock: "Lock/Unlock",
    grid: "Grid",
    guides: "Guides",
    format: "Format",
    toggleShapes: "Shapes",
    pageTabs: "Page Tabs",
    ruler: "Ruler",
    search: "Search",
    scratchpad: "Scratchpad",
    outline: "Outline",
    layers: "Layers",
    tags: "Tags",
    comments: "Comments",
    pageView: "Page View",
    pageScale: "Page Scale",
    tooltips: "Tooltips",
    animations: "Animations",
    connectionArrows: "Connection Arrows",
    connectionPoints: "Connection Points",
    resetView: "Reset View",
    zoomIn: "Zoom In",
    zoomOut: "Zoom Out",
    fullscreen: "Fullscreen",
    toFront: "To Front",
    toBack: "To Back",
    bringForward: "Bring Forward",
    sendBackward: "Send Backward",
    group: "Group",
    ungroup: "Ungroup",
    removeFromGroup: "Remove From Group",
    clearWaypoints: "Clear Waypoints",
    autosize: "Autosize",
    plugins: "Plugins",
    trellisRestoreBuiltInDatabase: "Restore Built-in Trellis Database...",
    desktopResetZoom: "Actual Size",
    desktopZoomIn: "Zoom In",
    desktopZoomOut: "Zoom Out"
};

class TestMenu {
    constructor(document) {
        this.document = document;
        this.table = document.createElement("table");
        this.tbody = document.createElement("tbody");
        this.table.appendChild(this.tbody);
        this.div = document.createElement("div");
        this.div.appendChild(this.table);
    }

    addItem(title, image, funct, parent, iconCls, enabled) { // CHANGE: model activation for enabled popup items.
        const owner = parent || this;
        if (!owner.tbody) owner.tbody = this.document.createElement("tbody");

        const row = this.document.createElement("tr");
        const icon = this.document.createElement("td");
        const label = this.document.createElement("td");
        label.textContent = title;
        if (enabled === false) label.className = "mxDisabled"; // NEW
        else if (funct) row.addEventListener("click", funct); // NEW
        row.appendChild(icon);
        row.appendChild(label);
        owner.tbody.appendChild(row);
        return row;
    }

    addSeparator(parent) {
        const owner = parent || this;
        if (!owner.tbody) owner.tbody = this.document.createElement("tbody");

        const row = this.document.createElement("tr");
        const cell = this.document.createElement("td");
        cell.className = "mxPopupMenuSeparator";
        row.appendChild(cell);
        owner.tbody.appendChild(row);
        return row;
    }

    getVisibleLabels(parent) {
        const owner = parent || this;
        return Array.from(owner.tbody.children)
            .filter(row => row.style.display !== "none")
            .map(row => row.textContent.trim())
            .filter(Boolean);
    }

    getSubmenu(title, parent) {
        const owner = parent || this;
        return Array.from(owner.tbody.children).find(row => row.textContent.trim() === title);
    }

    getSubmenuLabels(title, parent) {
        const submenu = this.getSubmenu(title, parent);
        if (!submenu || !submenu.tbody) return [];
        return this.getVisibleLabels(submenu);
    }
}

function readProjectFile(relPath) {
    return fs.readFileSync(path.join(projectRoot, relPath), "utf8");
}

function makeSubmenuEntry(label, childLabels = []) {
    return {
        funct(menu, parent) {
            childLabels.forEach(childLabel => menu.addItem(childLabel, null, null, parent));
        },
        isEnabled() {
            return true;
        },
        label
    };
}

function createHarness(withCanvasControls = false, headerIcons = ["fullscreenImage", "rightPanelOpenImage", "chevronUpImage"], withHoverIcons = false, beforeLoad) { // CHANGE
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    const document = dom.window.document;
    const calls = [];
    dom.window.setTimeout = fn => {
        fn();
        return 0;
    };

    const toolbarContainer = document.createElement("div");
    const mainToolbar = document.createElement("div");
    ["View", "Separator", "Zoom", "Undo", "Delete", "Insert"].forEach(label => {
        const node = document.createElement("button");
        node.textContent = label;
        if (label === "Zoom") node.className = "geZoomInput";
        mainToolbar.appendChild(node);
    });
    const originalDropdown = mainToolbar.firstElementChild, dropdownClick = () => calls.push(['panelDropdown']); // NEW
    originalDropdown.style.backgroundImage = 'url("panels.svg")'; originalDropdown.setAttribute('data-min-width', '720'); // NEW
    originalDropdown.style.display = 'none'; // NEW: native startup may have hidden the original control for a narrow window.
    for (const type of ['click', 'pointerdown']) originalDropdown.addEventListener(type, dropdownClick); // NEW
    if (withCanvasControls) { // NEW
        const controls = document.createElement('span'); controls.dataset.trellisCanvasViewControls = '1'; controls.textContent = 'Canvas view options'; // NEW
        mainToolbar.querySelector('.geZoomInput').after(controls); // NEW
    } // NEW

    const toolbarEnd = document.createElement("div");
    toolbarEnd.className = "geToolbarEnd";
    const nativeClick = () => calls.push(["nativeHeaderClick"]); // NEW
    const headerButtons = headerIcons.map(icon => { // CHANGE
        const node = document.createElement("a"); // CHANGE
        node.className = "geButton"; // CHANGE
        node.textContent = icon; // CHANGE
        node.style.backgroundImage = `url("${HEADER_ICONS[icon] || `${icon}.svg`}")`; // CHANGE
        node.addEventListener("click", nativeClick); // NEW
        toolbarEnd.appendChild(node); // CHANGE
        return node; // NEW
    }); // CHANGE
    toolbarContainer.appendChild(toolbarEnd);

    const menuEntries = {
        file: { funct(menu, parent) { // CHANGE: exercise native identifier-based additions, including omitted parents.
            ui.menus.addMenuItems(menu, ['new', 'open', 'synchronize', 'save', 'close', 'exit'], parent); // CHANGE
            ui.menus.addSubmenu('exportAs', menu, parent); // CHANGE
        } }, // CHANGE
        edit: { funct() {} }, view: { funct() {} }, arrange: { funct() {} }, // CHANGE
        extras: { funct(menu, parent) { ui.menus.addMenuItems(menu, ['plugins', 'configuration', 'trellisRestoreBuiltInDatabase'], parent); } }, // CHANGE
        help: { funct(menu, parent) { ui.menus.addMenuItems(menu, ['keyboardShortcuts', 'desktopResetZoom', 'desktopZoomIn', 'desktopZoomOut', 'about', 'trellisUpdatesLinks'], parent); } }, // CHANGE
        exportAs: makeSubmenuEntry('Export', ['PNG']), embed: makeSubmenuEntry('Embed', ['HTML']), // CHANGE
        newLibrary: makeSubmenuEntry("New Library", ["Blank Library"]),
        openLibraryFrom: makeSubmenuEntry("Open Library", ["Device"]),
        direction: makeSubmenuEntry("Direction"),
        turn: makeSubmenuEntry("Turn"),
        align: makeSubmenuEntry("Align"),
        distribute: makeSubmenuEntry("Distribute"),
        navigation: makeSubmenuEntry("Navigation"),
        insert: makeSubmenuEntry("Insert"),
        layout: makeSubmenuEntry("Layout"), language: makeSubmenuEntry("Language", ["English"]) // CHANGE
    };

    const actionEntries = Object.fromEntries(Object.keys(ACTION_LABELS).map(key => [key, { // NEW: native actions are stable objects with resource-key labels and state notifications.
        label: key, enabled: true, listeners: [], // NEW
        shortcut: ({ toggleShapes: 'Ctrl+Shift+K', outline: 'Ctrl+Shift+O', findReplace: 'Ctrl+F', layers: 'Ctrl+Shift+L', tags: 'Ctrl+K', format: 'Ctrl+Shift+P' })[key], // NEW
        getTitle() { return ACTION_LABELS[this.label]; }, // NEW
        isEnabled() { return this.enabled; }, // NEW
        addListener(_event, listener) { this.listeners.push(listener); }, // NEW
        setEnabled(enabled) { this.enabled = enabled; this.listeners.forEach(listener => listener()); }, // NEW
        funct() { calls.push(['action', key]); } // NEW
    }])); // NEW
    const listeners = new Map(); // NEW
    const ui = {
        addListener(name, listener) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(listener); }, // NEW
        fireEvent(name) { (listeners.get(name) || []).forEach(listener => listener()); }, // NEW
        dependsOnLanguage(listener) { listener(); this.addListener('languageChanged', listener); }, // NEW
        actions: {
            addAction(key, funct) { return actionEntries[key] = { label: key, funct }; }, // CHANGE
            get(actionKey) {
                return actionEntries[actionKey] || null; // CHANGE
            }
        },
        menus: {
            defaultMenuItems: ['file', 'edit', 'view', 'arrange', 'extras', 'help'], // CHANGE
            menuCreated(_entry, element) { element.className = 'geItem'; }, // CHANGE
            addMenuItem(menu, key, parent) { // CHANGE
                const action = actionEntries[key]; if (!action) return null; // CHANGE
                return menu.addItem(ACTION_LABELS[key] || action.label, null, action.funct, parent, null, action.enabled !== false); // CHANGE
            }, // CHANGE
            addMenuItems(menu, keys, parent) { for (const key of keys) key === '-' ? menu.addSeparator(parent) : this.addMenuItem(menu, key, parent); }, // CHANGE
            get(name) {
                return menuEntries[name] || null;
            },
            addSubmenu(name, menu, parent, label) {
                const entry = menuEntries[name];
                if (!entry) return null;
                const submenu = menu.addItem(label || entry.label || name, null, null, parent);
                entry.funct(menu, submenu);
                return submenu;
            }
        },
        toolbar: { container: mainToolbar },
        toolbarContainer,
        setCompactMode(active, remember, delay) {
            calls.push(["compact", active, remember, delay]);
        },
        toggleShapesPanel(show) {
            this.shapesVisible = show; // NEW
            calls.push(["shapes", show]);
        },
        toggleFormatPanel(show) {
            calls.push(["formatPanel", show]);
        }
    };
    ui.menubar = { container: document.createElement('div'), addMenu(label, callback, before) { // CHANGE
        const element = document.createElement('a'); element.textContent = label; element.addEventListener('click', () => callback(new TestMenu(document))); // CHANGE
        this.container.insertBefore(element, before || null); return element; // CHANGE
    } }; // CHANGE
    dom.window.TrellisSettings = { open(_ui, options) { calls.push(['settings', options.tab]); } }; // CHANGE
    actionEntries.toggleShapes.funct = () => { ui.toggleShapesPanel(!ui.shapesVisible); }; // NEW
    actionEntries.outline.funct = () => { // NEW
        const window = ui.actions.outlineWindow ||= { window: { visible: false, title: 'Outline', setTitle(title) { this.title = title; }, isVisible() { return this.visible; } } }; // NEW
        window.window.visible = !window.window.visible; ui.fireEvent('outline'); // NEW
    }; // NEW
    ui.addButton = (_sprite, _title, activate, container) => { // NEW: exercise the actual native Toolbar.addItem state and tooltip wiring below.
        const button = document.createElement('a'); button.className = 'geButton'; // NEW
        button.addEventListener('click', event => { if (!button.hasAttribute('disabled')) activate(event); }); // NEW
        container.appendChild(button); return button; // NEW
    }; // NEW

    const arrows = withHoverIcons ? Array.from({ length: 4 }, () => document.createElement('img')) : []; // NEW
    if (withHoverIcons) ui.hoverIcons = { visitNodes(visitor) { calls.push(['visitArrows']); arrows.forEach(visitor); } }; // NEW
    arrows.forEach(arrow => { arrow.style.cssText = 'position:absolute;left:12px;top:24px;opacity:.15;cursor:copy;'; }); // NEW
    const context = {
        window: dom.window,
        document,
        console,
        Editor: HEADER_ICONS, // NEW
        mxUtils: { bind: (owner, fn) => fn.bind(owner) }, // NEW
        mxEvent: { // CHANGE
            addListener: (node, type, listener) => node.addEventListener(type, listener), // NEW
            consume(event) { event.preventDefault(); event.stopPropagation(); }, // NEW
            removeAllListeners(node) { node.removeEventListener('click', nativeClick); for (const type of ['click', 'pointerdown']) node.removeEventListener(type, dropdownClick); } // CHANGE
        }, // CHANGE
        mxResources: { get: name => name === "exportAs" ? "Exporter en" : name === 'shapes' ? 'Shapes' : name }, // CHANGE
        Draw: {
            loadPlugin(callback) {
                callback(ui);
            }
        }
    };

    vm.runInNewContext(readProjectFile('drawio/src/main/webapp/js/grapheditor/Toolbar.js'), context); // NEW
    Object.setPrototypeOf(ui.toolbar, context.Toolbar.prototype); ui.toolbar.editorUi = ui; // NEW: use production action-button mechanics without constructing unrelated toolbar controls.
    vm.runInNewContext(readProjectFile("drawio/src/main/webapp/js/trellis-personal-preferences.js"), context); // NEW: match production bootstrap.
    beforeLoad?.({ ui, menuEntries, actionEntries, document, context }); // CHANGE
    vm.runInNewContext(readProjectFile("drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js"), context, { filename: pluginPath });
    return { document, ui, calls, menuEntries, mainToolbar, toolbarEnd, headerButtons, arrows, context, originalDropdown, actionEntries }; // CHANGE
}

test('connection arrows keep native styling above badges and install only once', () => { // NEW
    const { arrows, context, calls } = createHarness(false, undefined, true); // NEW
    for (const arrow of arrows) { // NEW
        assert.equal(arrow.style.zIndex, '10010'); // NEW
        assert.equal(arrow.style.left, '12px'); assert.equal(arrow.style.top, '24px'); // NEW
        assert.equal(arrow.style.opacity, '0.15'); assert.equal(arrow.style.cursor, 'copy'); // NEW
    } // NEW
    vm.runInNewContext(fs.readFileSync(pluginPath, 'utf8'), context, { filename: pluginPath }); // NEW
    assert.equal(calls.filter(call => call[0] === 'visitArrows').length, 1); // NEW
}); // NEW

test('startup tolerates hosts without hover icons', () => { // NEW
    const { ui } = createHarness(); // NEW
    assert.equal(ui.hoverIcons, undefined); assert.equal(ui.__trellisUiCleanupInstalled, true); // NEW
}); // NEW

test('startup restores an installed sidebar controller without toggling its visibility', () => { // NEW
    const h = createHarness(); let restored = 0; h.ui.__trellisRightSidebar = { restore() { restored++; } }; // NEW
    delete h.ui.__trellisUiCleanupInstalled; // NEW: exercise startup when History installed before cleanup.
    vm.runInNewContext(fs.readFileSync(pluginPath, 'utf8'), h.context, { filename: pluginPath }); // NEW
    assert.equal(restored, 1); assert.equal(h.calls.some(call => call[0] === 'formatPanel'), false); // NEW
}); // NEW

test('startup collapses header and shapes while preserving the right sidebar preference', () => { // CHANGE
    const { calls, mainToolbar, toolbarEnd } = createHarness();

    assert.deepEqual(calls.filter(call => call[0] !== "action"), [
        ["compact", true, false, 0],
        ['shapes', false] // CHANGE: Format visibility belongs to the tabbed sidebar controller.
    ]);
    assert.deepEqual(Array.from(mainToolbar.children).map(node => node.getAttribute('aria-label') || node.textContent), ["Shapes", "Zoom"]); // CHANGE
    assert.ok(mainToolbar.children[1].classList.contains("geZoomInput"));
    assert.deepEqual(Array.from(toolbarEnd.children).map(node => node.textContent), ["rightPanelOpenImage"]); // CHANGE
});

test("header cleanup removes the compact chevron and native fullscreen in any order", () => { // NEW
    const { toolbarEnd, headerButtons, calls } = createHarness(false, // NEW
        ["Profile", "chevronDownImage", "rightPanelOpenImage", "History", "fullscreenExitImage"]); // NEW
    assert.deepEqual(Array.from(toolbarEnd.children).map(node => node.textContent), ["Profile", "rightPanelOpenImage", "History"]); // NEW
    headerButtons[1].click(); // NEW: the short-screen callback can still reach the detached chevron.
    assert.equal(calls.some(([kind]) => kind === "nativeHeaderClick"), false); // NEW
}); // NEW

test('startup cleanup preserves the canvas controls beside zoom', () => { // NEW
    const { mainToolbar } = createHarness(true); // NEW
    assert.deepEqual(Array.from(mainToolbar.children).map(node => node.getAttribute('aria-label') || node.textContent), ['Shapes', 'Zoom', 'Canvas view options']); // CHANGE
    assert.equal(mainToolbar.querySelector('.geZoomInput').nextSibling.dataset.trellisCanvasViewControls, '1'); // NEW
}); // NEW

test('Shapes replaces the dropdown once, preserving its icon, breakpoint, native state, and keyboard activation', t => { // NEW
    const h = createHarness(); t.after(() => h.context.window.close()); // NEW
    const button = h.mainToolbar.firstElementChild, action = h.actionEntries.toggleShapes; // NEW
    assert.equal(button.dataset.trellisShapesToggle, '1'); assert.equal(button.style.backgroundImage, h.originalDropdown.style.backgroundImage); // NEW
    assert.equal(button.style.display, h.originalDropdown.style.display); // NEW
    assert.equal(button.getAttribute('data-min-width'), '720'); assert.equal(button.getAttribute('aria-label'), 'Shapes'); // NEW
    assert.equal(button.title, 'Shapes (Ctrl+Shift+K)'); assert.equal(button.getAttribute('role'), 'button'); assert.equal(button.tabIndex, 0); // NEW
    h.originalDropdown.click(); h.originalDropdown.dispatchEvent(new h.context.window.Event('pointerdown')); // NEW
    button.click(); assert.equal(h.ui.shapesVisible, true); button.click(); assert.equal(h.ui.shapesVisible, false); // NEW
    let graphKeys = 0; h.mainToolbar.addEventListener('keydown', () => graphKeys++); // NEW
    for (const key of ['Enter', ' ']) button.dispatchEvent(new h.context.window.KeyboardEvent('keydown', { key, cancelable: true, bubbles: true })); // NEW
    assert.equal(graphKeys, 0); // NEW
    assert.equal(h.ui.shapesVisible, false); assert.deepEqual(h.calls.filter(([kind]) => kind === 'shapes').map(([, visible]) => visible), [false, true, false, true, false]); // NEW
    action.setEnabled(false); button.click(); assert.equal(h.ui.shapesVisible, false); assert.equal(button.getAttribute('disabled'), 'disabled'); // NEW
    action.setEnabled(true); button.click(); assert.equal(h.ui.shapesVisible, true); // NEW
    const listeners = action.listeners.length; vm.runInNewContext(fs.readFileSync(pluginPath, 'utf8'), h.context); // NEW
    assert.equal(h.mainToolbar.firstElementChild, button); assert.equal(action.listeners.length, listeners); assert.equal(h.mainToolbar.querySelectorAll('[data-trellis-shapes-toggle]').length, 1); // NEW
    assert.equal(h.calls.some(([kind]) => kind === 'panelDropdown'), false); // NEW
}); // NEW

test('Minimap names the native outline action and window on every open without replacing its shortcut or toggle', t => { // NEW
    const h = createHarness(); t.after(() => h.context.window.close()); const action = h.actionEntries.outline; // NEW
    assert.equal(action.label, 'Minimap'); assert.equal(action.getTitle(), 'Minimap'); assert.equal(action.shortcut, 'Ctrl+Shift+O'); // NEW
    action.funct(); // CHANGE: panel commands are opened through their separate workflow, not View.
    const window = h.ui.actions.outlineWindow.window; assert.equal(window.title, 'Minimap'); assert.equal(window.visible, true); // NEW
    action.funct(); assert.equal(window.visible, false); window.title = 'Outline'; action.funct(); // NEW
    assert.equal(window.visible, true); assert.equal(window.title, 'Minimap'); // NEW
}); // NEW

test("shared Trellis button helper applies semantic variants and preserves button state", () => {
    const { document } = createHarness();
    const shared = document.defaultView.Trellis.ui;
    const button = document.createElement("button");
    button.className = "custom-class";
    button.disabled = true;

    assert.equal(shared.classForVariant("open"), "trellis-button trellis-button-open");
    assert.equal(shared.classForVariant("close"), "trellis-button trellis-button-close"); // NEW
    shared.applyButtonStyle(button, "open", { compact: true });
    assert.ok(button.classList.contains("custom-class"));
    assert.ok(button.classList.contains("trellis-button-open"));
    assert.ok(button.classList.contains("trellis-button-compact"));
    assert.equal(button.getAttribute("data-trellis-button-variant"), "open");
    assert.equal(button.disabled, true);

    shared.applyButtonStyle(button, "close"); // NEW
    assert.equal(button.classList.contains("trellis-button-open"), false);
    assert.equal(button.classList.contains("trellis-button-compact"), false);
    assert.ok(button.classList.contains("trellis-button-close")); // NEW
    assert.equal(button.getAttribute("data-trellis-button-variant"), "close"); // NEW

    shared.applyButtonStyle(button, "danger"); // CHANGE
    assert.equal(button.classList.contains("trellis-button-close"), false); // NEW
    assert.ok(button.classList.contains("trellis-button-danger"));
    assert.equal(button.getAttribute("data-trellis-button-variant"), "danger");

    const made = shared.button("Save", "add", () => {}, { title: "Save changes" });
    assert.equal(made.textContent, "Save");
    assert.equal(made.title, "Save changes");
    assert.ok(made.classList.contains("trellis-button-add"));
    assert.equal(made.getAttribute("data-trellis-button-variant"), "add");
});

test("joined mode segments preserve control behavior and clear their style when reused", () => { // CHANGE
    const { document } = createHarness(); // CHANGE
    const shared = document.defaultView.Trellis.ui, button = document.createElement("button"); // CHANGE
    let clicks = 0; button.addEventListener("click", () => clicks++); // CHANGE
    button.title = "Show spacing"; button.setAttribute("aria-pressed", "true"); // CHANGE
    shared.applyButtonStyle(button, "mode", { compact: true, active: true }); // CHANGE
    assert.equal(parseFloat(button.style.borderRadius), 0); // CHANGE: DOM engines may serialize a zero radius with or without units.
    assert.equal(button.style.fontWeight, "700"); // CHANGE
    button.click(); assert.equal(clicks, 1); // CHANGE
    assert.equal(button.title, "Show spacing"); assert.equal(button.getAttribute("aria-pressed"), "true"); // CHANGE
    button.disabled = true; shared.applyButtonStyle(button, "mode", { compact: true }); // CHANGE
    button.click(); assert.equal(clicks, 1); assert.equal(button.disabled, true); // CHANGE
    assert.equal(button.classList.contains("trellis-button-active"), false); // CHANGE
    shared.applyButtonStyle(button, "open", { compact: true, active: true }); // CHANGE
    assert.equal(button.classList.contains("trellis-button-mode"), false); // CHANGE
    assert.equal(button.style.borderRadius, "6px"); // CHANGE
}); // CHANGE

test('Project offers selection sharing and messages only when Member Hub is unavailable', t => {
    for (const hub of [false, true]) {
        const h = createHarness(false, undefined, false, ({ context }) => {
            if (hub) Object.assign(context.window, { trellisMemberHub: {}, TrellisMemberHub: {}, trellisIdentity: {} });
        });
        t.after(() => h.context.window.close());
        const called = [];
        let enabled = true;
        const share = h.ui.actions.addAction('trellisShareGardenProject', () => called.push('share'));
        share.label = 'Share selected areas';
        share.isEnabled = () => enabled;
        share.getAvailability = () => ({ ok: enabled, reason: 'Invitation access denied.' });
        h.ui.actions.addAction('trellisAccessMessages', () => called.push('messages')).label = 'Messages';
        const menu = new TestMenu(h.document);
        h.menuEntries.file.funct(menu);
        const sharing = menu.getSubmenu('Sharing & Sync');
        for (const label of ['Messages', 'Share selected areas']) assert.equal(menu.getVisibleLabels(sharing).includes(label), !hub);
        if (hub) continue;
        menu.getSubmenu('Messages', sharing).click();
        const invite = menu.getSubmenu('Share selected areas', sharing);
        invite.click();
        enabled = false;
        invite.click();
        assert.deepEqual(called, ['messages', 'share']);
        const updated = new TestMenu(h.document);
        h.menuEntries.file.funct(updated);
        const denied = updated.getSubmenu('Share selected areas', updated.getSubmenu('Sharing & Sync'));
        assert.equal(denied.getAttribute('aria-disabled'), 'true');
        assert.equal(denied.title, 'Invitation access denied.');
    }
});

test('Project ranks common actions, Member Hub, file tools and direct Home without retired resources or page setup', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); // CHANGE
    const menu = new TestMenu(h.document); h.menuEntries.file.funct(menu); // CHANGE
    assert.deepEqual(menu.getVisibleLabels(), ['Garden Projects…', 'Save', 'Export & Print', 'Sharing & Sync', 'File Tools', 'Trellis Home']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('File Tools'), ['Save As', 'Import Diagram or Image…', 'Properties']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('Sharing & Sync'), ['Member Hub', 'Project Sync', 'Review Incoming Changes']); // CHANGE
    assert.equal(menu.getSubmenu('Garden Resources'), undefined); // CHANGE
    const exports = menu.getSubmenu('Export & Print'); // CHANGE
    assert.deepEqual(menu.getVisibleLabels(exports), ['Export Diagram', 'Embed']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('Export Diagram', exports), ['PNG']); // CHANGE
    const original = h.menuEntries.file.funct; h.menuEntries.file.funct = function(menu, parent) { original(menu, parent); menu.addItem('Project extension', null, () => {}, parent); }; // NEW
    const extended = new TestMenu(h.document); h.menuEntries.file.funct(extended); assert.deepEqual(extended.getVisibleLabels().slice(-2), ['Additional Commands', 'Trellis Home']); assert.deepEqual(extended.getSubmenuLabels('Additional Commands'), ['Project extension']); // NEW: Home remains last even with late project contributors.
}); // CHANGE

test('garden export is compact, context-sensitive and rechecks stale menu state', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); let available = false, downloads = 0; // CHANGE
    h.ui.editor = { graph: { __trellisGardenDashboard: { canExportGardenData: () => available, exportGardenData: () => downloads++ } } }; // CHANGE
    for (const enabled of [false, true]) { // CHANGE
        available = enabled; const menu = new TestMenu(h.document); h.menuEntries.file.funct(menu); // CHANGE
        const row = menu.getSubmenu('Export Garden Data…', menu.getSubmenu('Export & Print')); // CHANGE
        assert.equal(!!row.querySelector('.mxDisabled'), !enabled); row.click(); assert.equal(downloads, Number(enabled)); // CHANGE
        available = false; row.click(); assert.equal(downloads, Number(enabled)); // CHANGE
    } // CHANGE
}); // CHANGE

test('Edit exposes everyday commands and groups occasional editing without a singleton overflow', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); const menu = new TestMenu(h.document); // CHANGE
    h.menuEntries.edit.funct(menu); // CHANGE
    assert.deepEqual(menu.getVisibleLabels(), ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Duplicate', 'Delete', 'Find & Select', 'Arrange', 'Insert', 'Text & Links', 'Advanced Editing']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('Find & Select'), ['Find/Replace', 'Select All', 'Select None', 'Select Vertices', 'Select Edges']); // CHANGE
    assert.ok(menu.getSubmenuLabels('Arrange').includes('Group')); // CHANGE
    assert.ok(menu.getSubmenuLabels('Advanced Editing').includes('Edit Style')); // CHANGE
}); // CHANGE

test('View promotes navigation and Grid while omitting panel and retired drawing controls', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); const menu = new TestMenu(h.document); // CHANGE
    h.menuEntries.view.funct(menu); // CHANGE
    assert.deepEqual(menu.getVisibleLabels(), ['Zoom In', 'Zoom Out', 'Fit Diagram', 'Fullscreen', 'Grid', 'Page Display', 'Interface Zoom']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('Interface Zoom'), ['Actual Size', 'Zoom In', 'Zoom Out']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('Page Display'), ['Page View', 'Page Scale', 'Page Tabs', 'Reset View', 'Fit Page', 'Fit Two Pages', 'Fit Page Width', 'Tooltips', 'Animations']); // CHANGE
}); // CHANGE

test('Settings opens the shared preferences tab and groups extensions, advanced settings and maintenance', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); const menu = new TestMenu(h.document); // CHANGE
    h.menuEntries.extras.funct(menu); // CHANGE
    assert.deepEqual(menu.getVisibleLabels(), ['Settings…', 'Extensions & Libraries', 'Advanced Settings', 'Maintenance']); // CHANGE
    menu.getSubmenu('Settings…').click(); assert.deepEqual(h.calls.at(-1), ['settings', 'preferences']); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels('Maintenance'), ['Restore Built-in Trellis Database...', 'Recover Remembered View']); // CHANGE
    assert.ok(menu.getSubmenuLabels('Extensions & Libraries').includes('Plugins')); // CHANGE
    assert.ok(menu.getSubmenuLabels('Advanced Settings').includes('Configuration')); // CHANGE
}); // CHANGE

test('Help contains Trellis guidance and developer tools without draw.io help or interface zoom', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); const menu = new TestMenu(h.document); // CHANGE
    h.menuEntries.help.funct(menu); // CHANGE
    assert.deepEqual(menu.getVisibleLabels(), ['Quickstart', 'Keyboard Shortcuts', 'Updates & Links', 'About', 'Developer Tools']); // CHANGE
}); // CHANGE

test("plugin install guard prevents duplicate wrapping", () => {
    const harness = createHarness();
    const { document, menuEntries, ui } = harness;
    const context = {
        window: document.defaultView,
        document,
        console,
        Draw: {
            loadPlugin(callback) {
                callback(ui);
            }
        }
    };
    const menu = new TestMenu(document);

    vm.runInNewContext(readProjectFile("drawio/src/main/webapp/js/trellis-personal-preferences.js"), context); // NEW: match production bootstrap.
    vm.runInNewContext(readProjectFile("drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js"), context, { filename: pluginPath });
    menuEntries.view.funct(menu, null);

    assert.deepEqual(menu.getVisibleLabels(), ['Zoom In', 'Zoom Out', 'Fit Diagram', 'Fullscreen', 'Grid', 'Page Display', 'Interface Zoom']); // CHANGE
});

test('promoted commands retain shortcut rendering, selection, availability, and native activation guards', t => { // NEW
    const h = createHarness(); t.after(() => h.context.window.close()); let selected = false, shortcuts = 0, checkmarks = 0; // NEW
    const fullscreen = h.actionEntries.fullscreen; fullscreen.toggleAction = true; fullscreen.isSelected = () => selected; fullscreen.funct = () => { selected = !selected; }; // NEW
    h.ui.menus.addShortcut = (_row, action) => { if (['Ctrl+F', 'Ctrl+Shift+O'].includes(action.shortcut)) shortcuts++; }; // NEW
    let view = new TestMenu(h.document); h.menuEntries.view.funct(view); view.getSubmenu('Fullscreen').click(); assert.equal(selected, true); // NEW
    view = new TestMenu(h.document); view.addCheckmark = () => { checkmarks++; }; h.menuEntries.view.funct(view); assert.equal(checkmarks, 1); // NEW
    const row = view.getSubmenu('Fullscreen'); fullscreen.setEnabled(false); row.click(); assert.equal(selected, true); // NEW
    const unavailable = new TestMenu(h.document); h.menuEntries.view.funct(unavailable); assert.ok(Array.from(unavailable.tbody.children).find(row => row.textContent.startsWith('Fullscreen')).querySelector('.mxDisabled')); // NEW
    fullscreen.visible = false; const hidden = new TestMenu(h.document); h.menuEntries.view.funct(hidden); assert.equal(hidden.getSubmenu('Fullscreen'), undefined); // NEW
    const edit = new TestMenu(h.document); h.menuEntries.edit.funct(edit); edit.getSubmenu('Find/Replace', edit.getSubmenu('Find & Select')).click(); // NEW
    assert.equal(h.calls.filter(([kind, key]) => kind === 'action' && key === 'findReplace').length, 1); assert.equal(shortcuts, 1); // NEW
    for (const key of ['layers', 'tags', 'format']) { assert.equal(h.actionEntries[key].enabled, true); h.actionEntries[key].funct(); } // NEW
    assert.equal(h.actionEntries.layers.shortcut, 'Ctrl+Shift+L'); assert.equal(h.actionEntries.tags.shortcut, 'Ctrl+K'); assert.equal(h.actionEntries.format.shortcut, 'Ctrl+Shift+P'); // NEW
}); // NEW

test('top menu actions preserve native state, explanations, shortcuts, checkmarks, and stale guards', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); let enabled = false, calls = 0, marks = 0, shortcuts = 0; // CHANGE
    const action = { label: 'Cut', visible: true, toggleAction: true, isSelected: () => true, isEnabled: () => enabled, funct() { calls++; } }; // CHANGE
    h.ui.actions.get = key => key === 'cut' ? action : { visible: false }; h.ui.menus.addShortcut = () => { shortcuts++; }; // CHANGE
    const menu = new TestMenu(h.document), items = [], add = menu.addItem.bind(menu); menu.addCheckmark = () => { marks++; }; // CHANGE
    menu.addItem = (...args) => { const row = add(...args); items.push({ args, row }); return row; }; h.menuEntries.edit.funct(menu); // CHANGE
    const cut = items.find(item => item.args[0] === 'Cut'); assert.ok(cut); assert.equal(cut.args[5], false); assert.ok(cut.row.querySelector('.mxDisabled')); assert.ok(cut.row.getAttribute('aria-description')); // CHANGE
    assert.equal(shortcuts, 1); assert.equal(marks, 1); cut.args[2](); assert.equal(calls, 0); enabled = true; cut.args[2](); assert.equal(calls, 1); action.visible = false; cut.args[2](); assert.equal(calls, 1); // CHANGE
    const empty = new TestMenu(h.document); h.menuEntries.edit.funct(empty); assert.equal(empty.getSubmenu('Cut'), undefined); assert.equal(empty.getSubmenu('Find & Select'), undefined); // CHANGE // CHANGE
}); // CHANGE

/** Legacy contributors may load on either side of cleanup; every known command still has exactly one home. */ // CHANGE
test('early and late contributors retain unknown commands without duplicating curated or removed entries', t => { // CHANGE
    const h = createHarness(false, undefined, false, ({ ui, menuEntries, actionEntries }) => { // CHANGE
        actionEntries.earlyExtension = { label: 'Early extension', funct() {} }; // CHANGE
        const original = menuEntries.extras.funct; menuEntries.extras.funct = function (menu, parent) { original(menu, parent); ui.menus.addMenuItems(menu, ['earlyExtension', 'guides'], parent); }; // CHANGE
    }); t.after(() => h.context.window.close()); // CHANGE
    h.actionEntries.lateExtension = { label: 'Late extension', funct() {} }; // CHANGE
    const original = h.menuEntries.extras.funct; h.menuEntries.extras.funct = function (menu, parent) { original(menu, parent); h.ui.menus.addMenuItems(menu, ['lateExtension', 'trellisUsers', 'close', 'pageSetup', 'trellisGardenEquipment', 'trellisGardenReferences'], parent); }; // CHANGE
    const second = h.menuEntries.extras.funct; h.menuEntries.extras.funct = function (menu, parent) { second(menu, parent); menu.addItem('Raw extension', null, () => {}, parent); for (const title of ['Exit', 'Garden Resources', 'Garden references…', 'Trellis Users']) menu.addItem(title, null, () => {}, parent); const retired = menu.addItem('Garden Resources', null, null, parent); menu.addItem('Nested extension', null, () => {}, retired); }; // CHANGE: retired raw groups must preserve unclassified extension children without restoring their heading.
    for (let i = 0; i < 2; i++) { // CHANGE
        const menu = new TestMenu(h.document); h.menuEntries.extras.funct(menu); // CHANGE
        assert.deepEqual(menu.getSubmenuLabels('Additional Commands'), ['Early extension', 'Late extension', 'Raw extension', 'Nested extension']); // CHANGE
        assert.equal(menu.getVisibleLabels().includes('Members'), false); // CHANGE
        assert.equal(menu.getSubmenuLabels('Extensions & Libraries').filter(label => label === 'Plugins').length, 1); // CHANGE
    } // CHANGE
}); // CHANGE

test('five headings survive rebuilds and preserve unrelated menubar controls', t => { // CHANGE
    const h = createHarness(false, undefined, false, ({ ui, document }) => { // CHANGE
        for (const key of ui.menus.defaultMenuItems) { const old = document.createElement('a'); old.className = 'geItem'; old.textContent = key; ui.menubar.container.append(old); } // CHANGE
        const account = document.createElement('button'); account.id = 'account'; account.textContent = 'Account'; ui.menubar.container.append(account); // CHANGE
    }); t.after(() => h.context.window.close()); // CHANGE
    const labels = () => Array.from(h.ui.menubar.container.querySelectorAll('.geItem')).map(node => node.textContent); // CHANGE
    assert.deepEqual(labels(), ['Project', 'edit', 'view', 'Settings', 'help']); // CHANGE
    assert.ok(h.ui.menubar.container.querySelector('#account')); // CHANGE
    for (const event of ['languageChanged', 'currentThemeChanged']) { // CHANGE
        for (const node of h.ui.menubar.container.querySelectorAll('.geItem')) node.remove(); // CHANGE
        for (const key of h.ui.menus.defaultMenuItems) { const node = h.ui.menubar.addMenu(key, () => {}); h.ui.menus.menuCreated(h.menuEntries[key], node); } // CHANGE
        h.ui.fireEvent(event); assert.deepEqual(labels(), ['Project', 'edit', 'view', 'Settings', 'help']); // CHANGE
    } // CHANGE
}); // CHANGE

test('retired aid actions cannot re-enable markers and do not remove Synchronize or panel shortcuts', t => { // CHANGE
    const h = createHarness(false, undefined, false, ({ ui }) => { ui.altShiftActions = { 65: 'connectionArrows', 79: 'connectionPoints', 83: 'synchronize' }; }); // CHANGE
    t.after(() => h.context.window.close()); // CHANGE
    for (const key of ['guides', 'ruler', 'connectionArrows', 'connectionPoints']) { // CHANGE
        assert.equal(h.actionEntries[key].visible, false); h.actionEntries[key].funct(); assert.equal(h.calls.some(call => call[0] === 'action' && call[1] === key), false); // CHANGE
    } // CHANGE
    assert.deepEqual(Object.values(h.ui.altShiftActions), ['synchronize']); // CHANGE
    assert.equal(h.actionEntries.outline.shortcut, 'Ctrl+Shift+O'); // CHANGE
}); // CHANGE

test('disabled rows stay one line while retaining accessible explanations', t => { // CHANGE
    const h = createHarness(); t.after(() => h.context.window.close()); h.actionEntries.copy.enabled = false; // CHANGE
    const menu = new TestMenu(h.document); h.menuEntries.edit.funct(menu); const row = menu.getSubmenu('Copy'); // CHANGE
    assert.equal(row.textContent, 'Copy'); assert.equal(row.querySelector('span'), null); assert.ok(row.title); assert.equal(row.getAttribute('aria-description'), row.title); // CHANGE
}); // CHANGE

test('a failing optional contributor cannot discard curated menus or leave interception installed', t => { // CHANGE
    const h=createHarness();t.after(()=>h.context.window.close());const errors=[];h.context.console={error:(...args)=>errors.push(args)}; // CHANGE
    const add=h.ui.menus.addMenuItem,submenu=h.ui.menus.addSubmenu,original=h.menuEntries.file.funct; // CHANGE
    h.menuEntries.file.funct=function(menu,parent){original(menu,parent);throw new Error('Optional plugin unavailable');}; // CHANGE
    const menu=new TestMenu(h.document);h.menuEntries.file.funct(menu);assert.ok(menu.getSubmenu('Garden Projects…'));assert.equal(errors.length,1); // CHANGE
    assert.equal(h.ui.menus.addMenuItem,add);assert.equal(h.ui.menus.addSubmenu,submenu);const edit=new TestMenu(h.document);h.menuEntries.edit.funct(edit);assert.ok(edit.getSubmenu('Copy')); // CHANGE
}); // CHANGE

test('Help offers one working Quickstart action with and without a project', t => {
    const h = createHarness();
    t.after(() => h.context.window.close());
    for (const file of [null, {}]) {
        h.ui.getCurrentFile = () => file;
        const menu = new TestMenu(h.document);
        h.menuEntries.help.funct(menu);
        assert.equal(menu.getVisibleLabels().filter(label => label === 'Quickstart').length, 1);
        const before = h.calls.length;
        menu.getSubmenu('Quickstart').click();
        assert.deepEqual(h.calls.slice(before), [['action', 'trellisQuickstart']]);
    }
});

test('cleanup tolerates lightweight hosts that omit native menus', t => { // CHANGE
    const h=createHarness(false,undefined,false,({ui})=>{delete ui.menus;});t.after(()=>h.context.window.close()); // CHANGE
    assert.equal(h.ui.__trellisUiCleanupInstalled,true);assert.equal(h.ui.menus,undefined); // CHANGE
}); // CHANGE

test('collecting extensions restores inherited native methods without shadowing later prototype updates', t => { // CHANGE
    const h=createHarness();t.after(()=>h.context.window.close());const prototype={addMenuItem:h.ui.menus.addMenuItem,addSubmenu:h.ui.menus.addSubmenu}; // CHANGE
    delete h.ui.menus.addMenuItem;delete h.ui.menus.addSubmenu;Object.setPrototypeOf(h.ui.menus,prototype); // CHANGE
    const menu=new TestMenu(h.document);h.menuEntries.file.funct(menu); // CHANGE
    for(const key of ['addMenuItem','addSubmenu'])assert.equal(Object.hasOwn(h.ui.menus,key),false); // CHANGE
    assert.equal(Object.hasOwn(menu,'addItem'),false);assert.equal(Object.hasOwn(menu,'addSeparator'),false); // CHANGE
    const replacement=function(){};prototype.addMenuItem=replacement;assert.equal(h.ui.menus.addMenuItem,replacement); // CHANGE
}); // CHANGE
