const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const PLUGIN_PATH = path.join(
    __dirname,
    "..",
    "drawio",
    "src",
    "main",
    "webapp",
    "plugins",
    "garden_planner_plugins",
    "Tidy_Context_Menu.js"
);

const ACTION_LABELS = {
    cut: "Cut",
    copy: "Copy",
    copyAsImage: "Copy As Image",
    copyAsSvg: "Copy As SVG",
    duplicate: "Duplicate",
    toFront: "To Front",
    toBack: "To Back",
    bringForward: "Bring Forward",
    sendBackward: "Send Backward",
    editStyle: "Edit Style",
    editData: "Edit Data",
    editLink: "Edit Link",
    editConnectionPoints: "Edit Connection Points",
    setAsDefaultStyle: "Set As Default Style"
};

class TestCell {
    constructor(attributes = {}) {
        this.attributes = new Map(Object.entries(attributes));
    }

    getAttribute(key) {
        return this.attributes.has(key) ? this.attributes.get(key) : null;
    }
}

class TestMenu {
    constructor(document) {
        this.document = document;
        this.table = document.createElement("table");
        this.tbody = document.createElement("tbody");
        this.table.appendChild(this.tbody);
        this.div = document.createElement("div");
        this.div.appendChild(this.table);
    }

    addItem(title, image, funct, parent, iconCls, enabled) { // CHANGE
        const owner = parent || this;
        if (!owner.tbody) {
            owner.tbody = this.document.createElement("tbody");
        }

        const row = this.document.createElement("tr");
        row.className = "mxPopupMenuItem";
        const icon = this.document.createElement("td");
        const label = this.document.createElement("td");
        label.textContent = title;
        if (enabled === false) label.className = "mxDisabled"; else if (funct) row.addEventListener("click", funct); // CHANGE
        row.appendChild(icon);
        row.appendChild(label);
        owner.tbody.appendChild(row);
        return row;
    }

    addSeparator(parent) {
        const owner = parent || this;
        if (!owner.tbody) {
            owner.tbody = this.document.createElement("tbody");
        }

        const row = this.document.createElement("tr");
        const cell = this.document.createElement("td");
        cell.className = "mxPopupMenuSeparator";
        row.appendChild(cell);
        owner.tbody.appendChild(row);
    }

    getTopLevelLabels() {
        return Array.from(this.tbody.children)
            .filter(row => row.style.display !== "none")
            .map(row => row.textContent.trim())
            .filter(Boolean);
    }

    getSubmenuLabels(title) {
        const parent = Array.from(this.tbody.children).find(row => row.textContent.trim() === title);
        if (!parent || !parent.tbody) return [];
        return Array.from(parent.tbody.children)
            .map(row => row.textContent.trim())
            .filter(Boolean);
    }
}

function seedStandardRows(menu) {
    Object.values(ACTION_LABELS).forEach(label => menu.addItem(label));
}

function loadTidyContributor(selectedCells = []) {
    const dom = new JSDOM("<!doctype html><body></body>");
    const contributors = [];
    const graph = {
        getSelectionCells() { return selectedCells; },
        getTooltipForCell() { return "tooltip"; }
    };
    const ui = {
        editor: { graph },
        actions: {
            get(actionKey) {
                return { label: ACTION_LABELS[actionKey] || actionKey, funct() {} };
            }
        }
    };
    const context = {
        window: dom.window,
        document: dom.window.document,
        console,
        Draw: { loadPlugin(callback) { callback(ui); } }
    };

    dom.window.console = console;
    dom.window.TrellisContextMenu = {
        install() {},
        register(contributor) { contributors.push(contributor); }
    };

    vm.runInNewContext(require("./helpers/fixture-source.cjs").pluginRuntime(), context);
    vm.runInNewContext(fs.readFileSync(PLUGIN_PATH, "utf8"), context, { filename: PLUGIN_PATH });
    assert.equal(contributors.length, 1);
    return { contributor: contributors[0], graph, document: dom.window.document, ui, window: dom.window }; // CHANGE
}

test("tidy menu applies standard action submenus to regular cells", () => {
    const { contributor, document } = loadTidyContributor();
    const menu = new TestMenu(document);
    seedStandardRows(menu);

    contributor.addItems(menu, new TestCell(), null);

    assert.equal(menu.getTopLevelLabels().includes("Standard editor actions"), false); // CHANGE
    assert.deepEqual(menu.getTopLevelLabels().filter(label => [
        "Copy / Paste",
        "Move / Arrange",
        "Edit Shape",
        "Style"
    ].includes(label)), [
        "Copy / Paste",
        "Move / Arrange",
        "Edit Shape",
        "Style"
    ]);
    assert.deepEqual(menu.getSubmenuLabels("Copy / Paste"), [
        "Cut",
        "Copy",
        "Copy As Image",
        "Copy As SVG",
        "Duplicate"
    ]);
    assert.equal(menu.getTopLevelLabels().includes("Cut"), false);
    assert.equal(menu.getTopLevelLabels().includes("To Front"), false);
    assert.equal(menu.getTopLevelLabels().includes("Edit Style"), false);
});

test("tidy menu keeps Trellis cells under the standard actions parent", () => {
    const { contributor, document } = loadTidyContributor();
    const menu = new TestMenu(document);
    seedStandardRows(menu);

    contributor.addItems(menu, new TestCell({ garden_bed: "1" }), null);

    assert.ok(menu.getTopLevelLabels().includes("Standard editor actions")); // CHANGE
    assert.deepEqual(menu.getSubmenuLabels("Standard editor actions"), [ // CHANGE
        "Copy / Paste",
        "Move / Arrange",
        "Edit Shape",
        "Style"
    ]);
    assert.equal(menu.getTopLevelLabels().includes("Copy / Paste"), false);
});

test("tidy menu leaves blank canvas menus unchanged when no selection exists", () => {
    const { contributor, document } = loadTidyContributor();
    const menu = new TestMenu(document);
    seedStandardRows(menu);

    contributor.addItems(menu, null, null);

    assert.equal(menu.getTopLevelLabels().includes("Standard editor actions"), false); // CHANGE
    assert.equal(menu.getTopLevelLabels().includes("Cut"), true);
});

test("tidy menu still suppresses Trellis tooltips without suppressing regular cells", () => {
    const { graph } = loadTidyContributor();

    assert.equal(graph.getTooltipForCell(new TestCell({ garden_bed: "1" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell({ task_module: "1" })), ""); // CHANGE: companion task modules suppress XML metadata hover tooltips
    assert.equal(graph.getTooltipForCell(new TestCell({ team_module: "1" })), ""); // CHANGE: companion team modules suppress XML metadata hover tooltips
    assert.equal(graph.getTooltipForCell(new TestCell({ lane_key: "TODO" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell({ irrigation_generated: "1" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell({ irrigation_assembly: "1" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell({ irrigation_pipe_edge: "1" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell({ irrigation_direct_link_edge: "1" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell({ irrigation_component: "1" })), "");
    assert.equal(graph.getTooltipForCell(new TestCell()), "tooltip");
});

test('role-card tooltips cover all descendants and follow model reparenting', t => { // CHANGE
    const h = loadTidyContributor(); t.after(() => h.window.close()); // CHANGE
    const role = new TestCell(), field = new TestCell(), label = new TestCell(), imageRow = new TestCell(), avatar = new TestCell(), status = new TestCell(); // CHANGE
    role.getStyle = () => 'shape=label;role_card=1;role_card_version=2'; // CHANGE
    const parents = new Map([[field, role], [label, role], [imageRow, role], [avatar, imageRow], [status, role]]); // CHANGE
    h.graph.getModel = () => ({ getParent: cell => parents.get(cell) || null }); // CHANGE
    for (const cell of [role, field, label, imageRow, avatar, status]) assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    parents.delete(field); // CHANGE
    assert.equal(h.graph.getTooltipForCell(field), 'tooltip'); // CHANGE
}); // CHANGE

test('role-card tooltips recognize cell fallbacks without matching unrelated flags', t => { // CHANGE
    const h = loadTidyContributor(); t.after(() => h.window.close()); // CHANGE
    const role = new TestCell({ role_card: '1' }), child = new TestCell(), nested = new TestCell(); // CHANGE
    child.parent = role; nested.getParent = () => child; // CHANGE
    for (const cell of [role, child, nested]) assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    for (const style of ['role_card=1', 'role_card=1;html=1', 'html=1;role_card=1']) { // CHANGE
        const cell = new TestCell(); cell.style = style; // CHANGE
        assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    } // CHANGE
    for (const style of ['', 'role_card=0;', 'role_card=10;', 'other_role_card=1;', 'role_card_version=1;', 'swimlane;']) { // CHANGE
        const cell = new TestCell(); cell.style = style; // CHANGE
        assert.equal(h.graph.getTooltipForCell(cell), 'tooltip'); // CHANGE
    } // CHANGE
    assert.equal(h.graph.getTooltipForCell(new TestCell({ role_name: '1' })), 'tooltip'); // CHANGE: detached fields retain host behavior.
    assert.equal(h.graph.getTooltipForCell(null), 'tooltip'); // CHANGE
}); // CHANGE

test('role-card suppression preserves context menus and unrelated roadmap tooltips', t => { // CHANGE
    const h = loadTidyContributor(); t.after(() => h.window.close()); // CHANGE
    const role = new TestCell(), field = new TestCell(), roadmap = new TestCell(); // CHANGE
    role.style = 'role_card=1;'; field.parent = role; // CHANGE
    const delegated = []; // CHANGE
    h.graph.__trellisRoadmapManager = { // CHANGE
        isRoadmapCell: cell => cell === roadmap || cell === field, // CHANGE
        getTooltipForCell(cell) { delegated.push(cell); return 'Roadmap details'; } // CHANGE
    }; // CHANGE
    assert.equal(h.graph.getTooltipForCell(field), ''); // CHANGE
    assert.equal(h.graph.getTooltipForCell(roadmap), 'Roadmap details'); // CHANGE
    assert.deepEqual(delegated, [roadmap]); // CHANGE
    for (const cell of [role, field]) { // CHANGE
        const menu = new TestMenu(h.document); seedStandardRows(menu); // CHANGE
        h.contributor.addItems(menu, cell, null); // CHANGE
        assert.equal(menu.getTopLevelLabels().includes('Standard editor actions'), false); // CHANGE
        assert.equal(menu.getTopLevelLabels().includes('Copy / Paste'), true); // CHANGE
    } // CHANGE
}); // CHANGE

test('team-section tooltips cover descendants and follow model reparenting', t => { // CHANGE
    const h = loadTidyContributor(); t.after(() => h.window.close()); // CHANGE
    const team = new TestCell(), section = new TestCell(), child = new TestCell(), nested = new TestCell(), ordinary = new TestCell(); // CHANGE
    team.attributes.set('team_module', '1'); // CHANGE
    section.getStyle = () => 'rounded=1;trellis_team_section=1;html=1'; // CHANGE
    const parents = new Map([[section, team], [child, section], [nested, child], [ordinary, team]]); // CHANGE
    h.graph.getModel = () => ({ getParent: cell => parents.get(cell) || null }); // CHANGE
    for (const cell of [section, child, nested]) assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    assert.equal(h.graph.getTooltipForCell(ordinary), 'tooltip'); // CHANGE
    parents.set(child, team); // CHANGE
    for (const cell of [child, nested]) assert.equal(h.graph.getTooltipForCell(cell), 'tooltip'); // CHANGE
    parents.set(child, section); // CHANGE
    assert.equal(h.graph.getTooltipForCell(nested), ''); // CHANGE
    child.attributes.set('role_card', '1'); parents.set(child, team); // CHANGE
    assert.equal(h.graph.getTooltipForCell(nested), ''); // CHANGE: role-card suppression remains independent of team ancestry.
}); // CHANGE

test('team-section tooltips recognize exact markers and cell-parent fallbacks', t => { // CHANGE
    const h = loadTidyContributor(); t.after(() => h.window.close()); // CHANGE
    const section = new TestCell({ trellis_team_section: '1' }), child = new TestCell(), nested = new TestCell(); // CHANGE
    child.parent = section; nested.getParent = () => child; // CHANGE
    for (const cell of [section, child, nested]) assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    for (const flags of [{ trellis_team_unassigned: '1' }, { trellis_team_archived: '1' }]) { // CHANGE
        assert.equal(h.graph.getTooltipForCell(new TestCell({ trellis_team_section: '1', ...flags })), ''); // CHANGE
    } // CHANGE
    for (const style of ['trellis_team_section=1', 'trellis_team_section=1;html=1', 'html=1;trellis_team_section=1']) { // CHANGE
        const cell = new TestCell(); cell.style = style; // CHANGE
        assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    } // CHANGE
    for (const style of ['', 'trellis_team_section=0;', 'trellis_team_section=10;', 'other_trellis_team_section=1;', 'trellis_team_section_version=1;']) { // CHANGE
        const cell = new TestCell(); cell.style = style; // CHANGE
        assert.equal(h.graph.getTooltipForCell(cell), 'tooltip'); // CHANGE
    } // CHANGE
    for (const value of ['0', '10']) assert.equal(h.graph.getTooltipForCell(new TestCell({ trellis_team_section: value })), 'tooltip'); // CHANGE
    assert.equal(h.graph.getTooltipForCell(null), 'tooltip'); // CHANGE
}); // CHANGE

test('team-section suppression preserves context menus and unrelated roadmap tooltips', t => { // CHANGE
    const h = loadTidyContributor(); t.after(() => h.window.close()); // CHANGE
    const section = new TestCell({ trellis_team_section: '1' }), child = new TestCell(), roadmap = new TestCell(); // CHANGE
    child.parent = section; // CHANGE
    const delegated = []; // CHANGE
    h.graph.__trellisRoadmapManager = { // CHANGE
        isRoadmapCell: cell => cell === roadmap || cell === section || cell === child, // CHANGE
        getTooltipForCell(cell) { delegated.push(cell); return 'Roadmap details'; } // CHANGE
    }; // CHANGE
    for (const cell of [section, child]) assert.equal(h.graph.getTooltipForCell(cell), ''); // CHANGE
    assert.equal(h.graph.getTooltipForCell(roadmap), 'Roadmap details'); // CHANGE
    assert.deepEqual(delegated, [roadmap]); // CHANGE
    for (const cell of [section, child]) { // CHANGE
        const menu = new TestMenu(h.document); seedStandardRows(menu); // CHANGE
        h.contributor.addItems(menu, cell, null); // CHANGE
        assert.equal(menu.getTopLevelLabels().includes('Standard editor actions'), false); // CHANGE
        assert.equal(menu.getTopLevelLabels().includes('Copy / Paste'), true); // CHANGE
    } // CHANGE
}); // CHANGE

test('context actions retain disabled explanations and reject stale activation without empty groups', t => { // CHANGE
    const h = loadTidyContributor([new TestCell()]); t.after(() => h.window.close()); // CHANGE
    let enabled = false, calls = 0; const action = { label: 'Cut', visible: true, isEnabled: () => enabled, funct() { calls++; } }; // CHANGE
    h.ui.actions.get = key => key === 'cut' ? action : { visible: false }; // CHANGE
    const menu = new TestMenu(h.document), items = [], add = menu.addItem.bind(menu); // CHANGE
    menu.addItem = (...args) => { const row = add(...args); items.push({ args, row }); return row; }; // CHANGE
    h.contributor.addItems(menu, new TestCell(), null); // CHANGE
    const cut = items.find(item => item.args[0] === 'Cut'); assert.ok(cut); assert.equal(cut.args[5], false); assert.ok(cut.row.textContent.includes('Unavailable')); // CHANGE
    cut.args[2](); assert.equal(calls, 0); enabled = true; cut.args[2](); assert.equal(calls, 1); action.visible = false; cut.args[2](); assert.equal(calls, 1); // CHANGE
    assert.ok(!items.some(item => item.args[0] === 'Style')); // CHANGE
    const empty = new TestMenu(h.document); h.contributor.addItems(empty, new TestCell({ garden_bed: '1' }), null); assert.deepEqual(empty.getTopLevelLabels(), []); // CHANGE
}); // CHANGE
