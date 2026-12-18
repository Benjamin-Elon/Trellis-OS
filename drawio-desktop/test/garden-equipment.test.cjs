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
    "Garden_Equipment.js"
);

class TestCell {
    constructor(id, value = "") {
        this.id = id;
        this.value = value;
        this.children = [];
    }

    getAttribute(key) {
        return this.value && this.value.nodeType === 1 ? this.value.getAttribute(key) : null;
    }
}

class TestModel {
    constructor(root) { this.root = root; this.valuesWritten = 0; }
    getRoot() { return this.root; }
    getParent(cell) { return cell && cell.parent ? cell.parent : null; }
    getChildCount(cell) { return cell && cell.children ? cell.children.length : 0; }
    getChildAt(cell, index) { return cell.children[index]; }
    setValue(cell, value) { cell.value = value; this.valuesWritten += 1; }
    beginUpdate() {}
    endUpdate() {}
}

function appendChild(parent, child) {
    child.parent = parent;
    parent.children.push(child);
    return child;
}

function makeXmlCell(document, id, attrs) {
    const node = document.implementation.createDocument("", "", null).createElement("object");
    Object.entries(attrs || {}).forEach(([key, value]) => node.setAttribute(key, value));
    return new TestCell(id, node);
}

function loadPlugin(options = {}) {
    const dom = new JSDOM("<!doctype html><body></body>");
    const document = dom.window.document;
    const root = new TestCell("root");
    const moduleCell = appendChild(root, makeXmlCell(document, "module", { garden_module: "1", label: "Garden", trellis_owner_user_id: "fixture-owner" })); // CHANGE: an editable inventory requires its current owner.
    const taskCell = appendChild(moduleCell, makeXmlCell(document, "task", { task_type_id: "pruning" }));
    const model = new TestModel(root);
    const actions = new Map();
    const graph = {
        popupMenuHandler: {}, // CHANGE
        __trellisUsers: { isEnabled: () => true, getCurrentUser: () => ({ id: "fixture-owner" }) }, // NEW: disclose authenticated owner setup; production checks remain enabled.
        getModel() { return model; },
        getSelectionCells() { return options.selectedCells || [moduleCell]; },
        fireEvent() {}
    };
    const ui = {
        editor: { graph },
        actions: {
            addAction(id, fn) { actions.set(id, { funct: fn, label: id }); },
            get(id) { return actions.get(id); }
        },
        menus: { get() { return { funct() {} }; }, addMenuItems() {} }
    };
    if (options.plantOptions) {
        dom.window.USL = { scheduler: { listPlantOptions: async () => options.plantOptions } };
    }
    if (options.bedConditionGroups) {
        dom.window.TrellisGardenBeds = { listConditionOptionGroups: () => options.bedConditionGroups };
    }
    const context = {
        window: dom.window,
        document,
        console,
        Blob: dom.window.Blob,
        URL: dom.window.URL,
        FileReader: dom.window.FileReader,
        CustomEvent: dom.window.CustomEvent,
        setTimeout(fn) { fn(); },
        alert(message) { context.lastAlert = message; },
        confirm(message) { context.lastConfirm = message; return options.confirmResult !== false; },
        prompt(message, value) { context.lastPrompt = message; return options.promptValue || value; },
        Draw: { loadPlugin(callback) { callback(ui); } }
    };
    require('./helpers/native-catalog-fixture.cjs').installNativeCatalogFixture(context, graph, moduleCell); // CHANGE
    let source = fs.readFileSync(PLUGIN_PATH, "utf8");
    if (options.doubleCatalogue) {
        // Exercise the real index, search, filters and selection with a larger fixture.
        source = source.replace('const PRESETS = new Map(', `
            EQUIPMENT_PRESETS.push(...EQUIPMENT_PRESETS.map(row => ({
                ...row, id: row.id + '_extra', presetId: row.id + '_extra', name: row.name + ' Extra'
            })));
            const PRESETS = new Map(`);
    }
    vm.runInNewContext(require('./helpers/fixture-source.cjs').pluginRuntime(), context);
    vm.runInNewContext(source, context, { filename: PLUGIN_PATH });
    for (const [kind, payload] of Object.entries(graph.__trellisEquipment.starterDefinitions())) moduleCell.value.setAttribute(kind, JSON.stringify(payload)); // CHANGE: new native garden fixtures start with explicit creation defaults.
    return { api: graph.__trellisEquipment, graph, model, root, moduleCell, taskCell, document, context, actions };
}

async function flushPromises() {
    for (let i = 0; i < 6; i++) await Promise.resolve();
}

function fieldElement(document, labelText) {
    const field = Array.from(document.querySelectorAll(".trellis-eq-field")).find(entry => {
        const label = entry.querySelector("label");
        return label && label.textContent === labelText;
    });
    assert.ok(field, "missing field " + labelText);
    return field;
}

function clickButton(document, label) {
    const button = Array.from(document.querySelectorAll("button")).find(entry => entry.textContent === label);
    assert.ok(button, "missing button " + label);
    button.click();
}

/** Open disclosures and the visible planning destinations. */ // CHANGE
function openSection(document, key) { // NEW
    const section = document.querySelector('.trellis-eq-section[data-section="' + key + '"]'); // NEW
    assert.ok(section, 'missing section ' + key); section.open = true; // NEW
} // NEW

function openPlanningSettings(document, key) { // NEW
    if (!document.querySelector('.trellis-eq-planning-tabs')) clickButton(document, 'Planning settings'); // CHANGE
    const tab = document.querySelector('[data-planning-tab="' + key + '"]'); assert.ok(tab, 'missing planning tab ' + key); tab.click(); // CHANGE
} // NEW

function clickText(document, selector, text) {
    const element = Array.from(document.querySelectorAll(selector)).find(entry => entry.textContent.includes(text));
    assert.ok(element, "missing text " + text);
    element.click();
    return element;
}

function fieldInput(document, labelText) {
    const field = Array.from(document.querySelectorAll(".trellis-eq-field")).find(entry => {
        const label = entry.querySelector("label");
        return label && label.textContent === labelText;
    });
    assert.ok(field, "missing field " + labelText);
    const input = field.querySelector("input, textarea, select");
    assert.ok(input, "missing input for " + labelText);
    return input;
}

function typeValue(document, input, value) {
    input.focus();
    input.value = value;
    input.dispatchEvent(new document.defaultView.Event("input", { bubbles: true }));
}

test("defaults normalize legacy frequency effects to hours multipliers", () => {
    const { api } = loadPlugin();
    const timer = api.defaults.equipment.find(item => item.id === "eq_drip_timer");
    assert.ok(timer, "expected drip timer default");
    assert.equal(timer.efficiencyEffects[0].effectType, "hours_multiplier");
    assert.match(timer.efficiencyEffects[0].notes, /Converted from frequency_multiplier/);
});

test("defaults include scheduler task type integration records", () => {
    const { api } = loadPlugin();
    const ids = new Set(api.defaults.taskTypes.map(item => item.id));
    ["general", "seedling_starting", "hardening_off", "thinning_check"].forEach(id => {
        assert.equal(ids.has(id), true, "missing task type " + id);
    });
});

test("yearly replacement reserve counts owned capital only", () => {
    const { api } = loadPlugin();
    assert.equal(api.__test.yearlyReplacementReserve({ status: "owned", replacementCost: 1200, resaleValue: 900, maintenanceCost: 99, expectedLifespanYears: 4 }), 300);
    assert.equal(api.__test.yearlyReplacementReserve({ status: "needs_repair", replacementCost: 600, expectedLifespanYears: 3 }), 200);
    ["rented", "borrowed", "wishlist", "unavailable"].forEach(status => {
        assert.equal(api.__test.yearlyReplacementReserve({ status, replacementCost: 1000, expectedLifespanYears: 1 }), 0);
    });
    assert.equal(api.__test.yearlyReplacementReserve({ status: "owned", replacementCost: 500, expectedLifespanYears: 0 }), 0);
    assert.equal(api.__test.yearlyReplacementReserve({ status: "owned", replacementCost: -500, expectedLifespanYears: 5 }), 0);
});

test("equipment dialog shows yearly reserve tile and native tooltips", () => {
    const { api, moduleCell, document } = loadPlugin();
    api.writeEquipmentInventory(moduleCell, [
        { id: "eq_owned", name: "Owned Tool", status: "owned", replacementCost: 1000, resaleValue: 900, maintenanceCost: 999, expectedLifespanYears: 5, capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] },
        { id: "eq_repair", name: "Repair Tool", status: "needs_repair", replacementCost: 600, expectedLifespanYears: 3, capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] },
        { id: "eq_rented", name: "Rented Tool", status: "rented", replacementCost: 1000, expectedLifespanYears: 1, capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] }
    ]);
    api.openDialog(moduleCell);
    const overlay = document.querySelector(".trellis-eq-overlay");
    assert.equal(document.defaultView.getComputedStyle(overlay).zIndex, "2000000000");
    const closeButton = document.querySelector(".trellis-eq-close"); // NEW
    assert.equal(closeButton.getAttribute("data-trellis-button-variant"), "close"); // NEW
    assert.match(closeButton.getAttribute("style") || "", /background:\s*(?:#fff|rgb\(255,\s*255,\s*255\))/); // NEW
    const title = document.querySelector(".trellis-eq-title");
    assert.equal(title.textContent, "Equipment");
    const reserveTile = Array.from(document.querySelectorAll(".trellis-eq-tile")).find(tile => tile.textContent.includes("Yearly Replacement"));
    assert.ok(reserveTile, "missing yearly replacement reserve tile");
    assert.match(reserveTile.textContent, /\$400/);
    assert.equal(reserveTile.title, "Estimated yearly reserve to replace owned equipment: replacement cost divided by expected lifespan.");
    assert.equal(document.querySelector(".trellis-eq-tab").title, "Configure tools and see their planned uses."); // NEW
    assert.equal(Array.from(document.querySelectorAll("button")).find(button => button.textContent === "Save").title, "Save equipment changes to the selected garden module.");
    openSection(document, 'maintenance'); // NEW
    assert.equal(fieldInput(document, "Replacement Cost ($)").title, "Gross future cost to replace this item; used in yearly replacement reserve estimates.");
    assert.equal(fieldInput(document, "Maintenance Cost ($)").title, "Recurring maintenance cost each interval; separate from replacement reserve.");
    openSection(document, 'taskTypes'); openSection(document, 'suitability'); // NEW
    assert.equal(document.querySelector(".trellis-eq-checklist-search").title, "Search visible options by display name.");
    assert.match(document.querySelector(".trellis-eq-check-group-head input").title, /Select or clear all/);
});

test("equipment inventory persists with existing module attribute schema", () => {
    const { api, moduleCell } = loadPlugin();
    const inventory = api.readEquipmentInventory(moduleCell);
    api.writeEquipmentInventory(moduleCell, inventory.slice(0, 1));
    const raw = JSON.parse(moduleCell.getAttribute(api.attrs.EQUIPMENT_INVENTORY_JSON));
    assert.equal(raw.version, 1);
    assert.equal(raw.items.length, 1);
    assert.equal(raw.items[0].id, inventory[0].id);
});

test("validation blocks missing references and invalid effect rows", () => {
    const { api } = loadPlugin();
    const report = api.__test.validateEquipmentState(
        [{ id: "eq_bad", name: "Bad", capabilities: ["missing_cap"], relevantTaskTypes: ["missing_task"], efficiencyEffects: [{ taskTypeId: "missing_task", effectType: "hours_multiplier", multiplier: 0, minimumScale: { value: 1, unit: "tasks" } }] }],
        [],
        []
    );
    assert.ok(report.errors >= 3);
    assert.match(report.items.map(item => item.message).join("\n"), /missing task type/); // CHANGE
    assert.doesNotMatch(report.items.map(item => item.message).join("\n"), /capability/); // CHANGE
});

test("capability rename repairs equipment and task type references", () => {
    const { api } = loadPlugin();
    const state = {
        capabilities: [{ id: "old_cap", name: "Old" }],
        inventory: [{ id: "eq", name: "Tool", capabilities: ["old_cap"], relevantTaskTypes: [], efficiencyEffects: [] }],
        taskTypes: [{ id: "task", name: "Task", requiredCapabilities: ["old_cap"], optionalCapabilities: [], recommendedCapabilities: [] }]
    };
    assert.equal(api.__test.renameCapabilityId(state, "old_cap", "new_cap"), true);
    assert.deepEqual(Array.from(state.inventory[0].capabilities), ["new_cap"]);
    assert.deepEqual(Array.from(state.taskTypes[0].requiredCapabilities), ["new_cap"]);
    assert.equal(state.capabilities[0].id, "new_cap");
});

test("task type delete removes dependent links and effects", () => {
    const { api } = loadPlugin();
    const state = {
        capabilities: [],
        inventory: [{ id: "eq", name: "Tool", capabilities: [], relevantTaskTypes: ["task"], efficiencyEffects: [{ taskTypeId: "task", effectType: "hours_multiplier", multiplier: 0.8, minimumScale: { value: 0, unit: "tasks" } }] }],
        taskTypes: [{ id: "task", name: "Task", requiredCapabilities: [], optionalCapabilities: [], recommendedCapabilities: [] }]
    };
    assert.equal(api.__test.deleteTaskTypeId(state, "task"), true);
    assert.deepEqual(Array.from(state.inventory[0].relevantTaskTypes), []);
    assert.deepEqual(Array.from(state.inventory[0].efficiencyEffects), []);
    assert.deepEqual(state.taskTypes, []);
});

test("import preview merges with imported records winning", () => {
    const { api } = loadPlugin();
    const state = {
        inventory: [{ id: "eq_a", name: "Old", capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] }, { id: "eq_b", name: "Keep", capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] }],
        taskTypes: [],
        capabilities: []
    };
    const preview = api.__test.buildImportPreview(state, { equipment: [{ id: "eq_a", name: "New", capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] }] });
    assert.equal(preview.report.errors, 0);
    assert.equal(preview.inventory.find(item => item.id === "eq_a").name, "New");
    assert.equal(preview.inventory.find(item => item.id === "eq_b").name, "Keep");
});

test("structured effect editor can add and persist an effect", () => {
    const { api, moduleCell, document } = loadPlugin();
    api.openDialog(moduleCell);
    openSection(document, 'effects'); // CHANGE
    clickButton(document, "Add Effect");
    clickButton(document, "Save");
    const saved = api.readEquipmentInventory(moduleCell);
    assert.ok(saved[0].efficiencyEffects.length >= 1);
    assert.equal(saved[0].efficiencyEffects.at(-1).effectType, "hours_multiplier");
});

test("typing names does not replace the focused input", () => {
    const { api, moduleCell, document } = loadPlugin();
    api.openDialog(moduleCell);
    const equipmentName = fieldInput(document, "Name");
    typeValue(document, equipmentName, "Wheelbarrow Pro");
    assert.equal(document.activeElement, equipmentName);
    assert.equal(document.body.contains(equipmentName), true);

    openPlanningSettings(document, 'taskTypes'); // NEW
    const taskName = fieldInput(document, "Name");
    typeValue(document, taskName, "Bed Prep Custom");
    assert.equal(document.activeElement, taskName);
    assert.equal(document.body.contains(taskName), true);

    assert.equal(document.querySelectorAll('[data-planning-tab]').length, 4); // CHANGE

});

test("typing checklist search and notes keeps focus", () => {
    const { api, moduleCell, document } = loadPlugin();
    api.openDialog(moduleCell);
    openSection(document, 'taskTypes'); openSection(document, 'suitability'); // NEW
    const search = document.querySelector(".trellis-eq-checklist-search");
    assert.ok(search, "missing checklist search");
    typeValue(document, search, "prun");
    assert.equal(document.activeElement, search);
    assert.equal(document.body.contains(search), true);

    openSection(document, 'notes'); // NEW
    const notes = fieldInput(document, "Notes");
    typeValue(document, notes, "Stored by the back gate");
    assert.equal(document.activeElement, notes);
    assert.equal(document.body.contains(notes), true);
});

test("Helps with shows task names and supports keyboard focus and category selection", () => { // CHANGE
    const h = loadPlugin(); h.api.openDialog(h.moduleCell); openSection(h.document, 'taskTypes'); // CHANGE
    const field = fieldElement(h.document, 'Helps with'); // CHANGE
    assert.match(field.textContent, /Pruning/); assert.doesNotMatch(field.textContent, /pruning_hand/); // CHANGE
    const option = field.querySelector('input[value="pruning"]'); option.focus(); option.click(); // CHANGE
    assert.equal(h.document.activeElement.value, 'pruning'); // CHANGE
    assert.equal(h.document.querySelector('[data-section="taskTypes"]').open, true); // NEW
    const group = h.document.querySelector('[data-section="taskTypes"] .trellis-eq-check-group-head input'); group.click(); // CHANGE
    clickButton(h.document, 'Save'); // CHANGE
    assert.equal(h.api.readEquipmentInventory(h.moduleCell)[0].taskTypeLinksVersion, 1); // CHANGE
});

test("task registry groups category first with canonical before other tasks", () => {
    const { api, moduleCell, document } = loadPlugin();
    const taskTypes = api.readTaskTypeRegistry(moduleCell);
    taskTypes.push({ id: "custom_planting", name: "Custom Planting", category: "planting", allowedQuantityBases: ["tasks"], defaultQuantityBasis: "tasks", baseHoursPerUnit: { tasks: 1 }, requiredCapabilities: [], optionalCapabilities: [], recommendedCapabilities: [] });
    api.writeTaskTypeRegistry(moduleCell, taskTypes);
    api.openDialog(moduleCell);
    openPlanningSettings(document, 'taskTypes'); // NEW
    const rows = Array.from(document.querySelectorAll(".trellis-eq-table tbody tr")).map(row => row.textContent);
    const plantingIndex = rows.findIndex(text => text === "Planting");
    assert.ok(plantingIndex >= 0, "missing planting category");
    assert.equal(rows[plantingIndex + 1], 'Built-in'); // CHANGE
    assert.ok(rows.findIndex(text => text.includes("Direct Sowing")) > plantingIndex + 1, "canonical task should follow canonical subheading");
    const otherIndex = rows.findIndex((text, index) => index > plantingIndex && text === 'Custom'); // CHANGE
    assert.ok(otherIndex > plantingIndex, "other tasks should be inside planting category");
    assert.ok(rows.findIndex(text => text.includes("Custom Planting")) > otherIndex, "custom task should be under other tasks");
});

test("loaded crop and bed checklists preserve unmatched legacy preferences on save", async () => { // NEW
    const { api, moduleCell, document } = loadPlugin({
        plantOptions: [{ id: "10", name: "Tomato", annual: 1, biennial: 0, perennial: 0 }]
    });
    api.writeEquipmentInventory(moduleCell, [{
        id: "eq_legacy", name: "Legacy Tool", category: "other", capabilities: [], relevantTaskTypes: [], relevantCropIds: ["10", "missing_crop"], relevantBedConditions: ["sunExposure:full_sun", "seasonExtension:greenhouse", "cropProtection:shade_cloth", "legacy_condition"], efficiencyEffects: []
    }]);
    api.openDialog(moduleCell);
    await flushPromises();
    clickButton(document, "Save");
    const saved = api.readEquipmentInventory(moduleCell)[0];
    assert.deepEqual(Array.from(saved.relevantCropIds), ["10", "missing_crop"]); // NEW
    assert.deepEqual(Array.from(saved.relevantBedConditions), ["sunExposure:full_sun", "seasonExtension:greenhouse", "cropProtection:shade_cloth", "legacy_condition"]); // NEW
});

test("equipment setup removes preference and capability controls without fetching crop catalogs", () => { // CHANGE
    const h = loadPlugin(); let requests = 0; h.context.window.USL = { scheduler: { listPlantOptions() { requests++; throw new Error('Not needed'); } } }; // CHANGE
    h.api.openDialog(h.moduleCell); openSection(h.document, 'suitability'); // CHANGE
    const labels = Array.from(h.document.querySelectorAll('.trellis-eq-field > label'), label => label.textContent); // CHANGE
    for (const removed of ['Relevant Crops', 'Relevant Bed Conditions', 'Capabilities', 'People required (minimum)', 'Supported operators (maximum)']) assert.equal(labels.includes(removed), false); // CHANGE
    assert.equal(h.document.querySelector('[data-section="capabilities"]'), null); assert.equal(requests, 0); // CHANGE
    assert.doesNotMatch(h.document.querySelector('.trellis-eq-top').textContent, /Missing Required|Capabilities|Recommended/); // CHANGE
    openPlanningSettings(h.document, 'taskTypes'); openSection(h.document, 'taskAdvanced'); // CHANGE
    assert.doesNotMatch(h.document.querySelector('.trellis-eq-editor-panel').textContent, /Required Capabilities|Optional Capabilities|Recommended Capabilities/); // CHANGE
});

test("legacy preferences and capabilities survive save while no longer appearing in setup", () => { // CHANGE
    const h = loadPlugin(); // CHANGE
    h.api.writeEquipmentInventory(h.moduleCell, [{ id: 'legacy', name: 'Legacy', capabilities: ['pruning_hand'], relevantCropIds: ['unknown_crop'], relevantBedConditions: ['unknown_condition'] }]); // CHANGE
    h.api.openDialog(h.moduleCell); clickButton(h.document, 'Save'); // CHANGE
    const saved = h.api.readEquipmentInventory(h.moduleCell)[0]; // CHANGE
    assert.deepEqual(Array.from(saved.relevantCropIds), ['unknown_crop']); assert.deepEqual(Array.from(saved.relevantBedConditions), ['unknown_condition']); assert.deepEqual(Array.from(saved.capabilities), ['pruning_hand']); // CHANGE
    assert.ok(saved.relevantTaskTypes.includes('pruning')); assert.equal(saved.taskTypeLinksVersion, 1); // CHANGE
});

test("equipment warnings describe saved selections without declaring capabilities required", () => { // CHANGE
    const h = loadPlugin(); h.api.writeEquipmentInventory(h.moduleCell, []); // CHANGE
    assert.equal(h.api.buildTaskEquipmentWarnings(h.taskCell, h.moduleCell).length, 0); // CHANGE
    h.api.writeEquipmentInventory(h.moduleCell, [{ id: 'broken', name: 'Broken pruners', status: 'needs_repair', relevantTaskTypes: ['pruning'] }]); h.taskCell.value.setAttribute('task_equipment_ids', '["broken"]'); // CHANGE
    const warnings = h.api.buildTaskEquipmentWarnings(h.taskCell, h.moduleCell); // CHANGE
    assert.match(warnings.map(warning => warning.message).join(' '), /Broken pruners.*repair/); // CHANGE
    assert.equal(warnings.some(warning => warning.capabilityId || warning.type === 'missing_required_equipment'), false); // CHANGE
    h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'warnings'); assert.match(h.document.querySelector('.trellis-eq-warning-list').textContent, /Broken pruners/); // CHANGE
});

test("equipment date fields calculate replacement dates with override support", () => {
    const { api, moduleCell, document } = loadPlugin();
    api.openDialog(moduleCell);
    openSection(document, 'maintenance'); // NEW
    const lifespan = fieldInput(document, "Expected Lifespan (years)");
    const purchase = fieldInput(document, "Purchase Date");
    const override = fieldInput(document, "Override Replacement Date");
    const replacement = fieldInput(document, "Replacement Date");

    assert.equal(purchase.type, "date");
    assert.equal(replacement.type, "date");
    assert.equal(replacement.disabled, true);
    typeValue(document, lifespan, "1");
    typeValue(document, purchase, "2024-02-29");
    assert.equal(replacement.value, "2025-02-28");

    override.checked = true;
    override.dispatchEvent(new document.defaultView.Event("change", { bubbles: true }));
    assert.equal(replacement.disabled, false);
    typeValue(document, replacement, "2030-01-01");
    clickButton(document, "Save");
    const saved = api.readEquipmentInventory(moduleCell)[0];
    assert.equal(saved.replacementDateOverride, true);
    assert.equal(saved.replacementDate, "2030-01-01");
});

test("date normalization infers legacy overrides and blocks invalid saved dates", () => {
    const { api, moduleCell, document, context } = loadPlugin();
    assert.equal(api.__test.calculateReplacementDate("2024-02-29", 1), "2025-02-28");
    const calculated = api.__test.normalizeEquipment({ id: "eq_calc", name: "Calc", purchaseDate: "2020-01-15", expectedLifespanYears: 5 });
    assert.equal(calculated.replacementDateOverride, false);
    assert.equal(calculated.replacementDate, "2025-01-15");
    const overridden = api.__test.normalizeEquipment({ id: "eq_override", name: "Override", purchaseDate: "2020-01-15", expectedLifespanYears: 5, replacementDate: "2026-01-15" });
    assert.equal(overridden.replacementDateOverride, true);
    assert.equal(overridden.replacementDate, "2026-01-15");

    api.writeEquipmentInventory(moduleCell, [{ id: "eq_bad_date", name: "Bad Date", purchaseDate: "2024-02-31", capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] }]);
    api.openDialog(moduleCell);
    clickButton(document, "Save");
    assert.equal(context.lastAlert, "Fix equipment validation errors before saving.");
});

/** Real graph-linked tasks exercise the same context used by both interfaces. */ // NEW
function equipmentPlanningFixture() { // NEW
    const h = loadPlugin(); // NEW
    const bed = appendChild(h.moduleCell, makeXmlCell(h.document, 'bed', { garden_bed: '1', bed_conditions_json: JSON.stringify({ soilTexture: 'clay', sunExposure: 'full_sun' }) })); // NEW
    const source = appendChild(bed, makeXmlCell(h.document, 'planting', { tiler_group: '1', plant_id: '10', plant_count: '20', linkedTo: h.taskCell.id })); // NEW
    h.taskCell.value.setAttribute('linkedTo', source.id); // NEW
    h.taskCell.value.setAttribute('task_quantity_basis', 'plants'); // NEW
    h.taskCell.value.setAttribute('task_quantity_value', '20'); // NEW
    h.context.window.USL = { plantingGroup: { readPlantingFootprint: () => ({ x: 0, y: 0, width: 180, height: 90 }), graphUnitsToCm: units => units / 0.9 } }; // NEW
    return { ...h, bed, source }; // NEW
} // NEW

function planningTool(id, options = {}) { // NEW
    return { id, name: id, status: 'owned', capabilities: ['pruning_hand'], relevantTaskTypes: [], skillLevelRequired: 'none', efficiencyEffects: [], ...options }; // NEW
} // NEW

test('equipment ranking uses time rather than historical crop or bed preferences without mutating tasks', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [ // NEW
        planningTool('fit', { relevantCropIds: ['10'], relevantBedConditions: ['soilTexture:clay'], efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.9 }] }), // NEW
        planningTool('fast', { relevantCropIds: ['99'], efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.5 }] }), // NEW
        planningTool('wish', { status: 'wishlist' }) // NEW
    ]); // NEW
    const before = h.model.valuesWritten, value = h.taskCell.value.outerHTML; // NEW
    const result = h.api.recommendForTask(h.taskCell, h.moduleCell); // NEW
    assert.deepEqual(Array.from(result.available, item => item.equipment.id), ['fast', 'fit']); // NEW
    assert.doesNotMatch(result.available.flatMap(item => [...item.reasons, ...item.unknown]).join(' '), /crop|bed conditions|capability/i); // NEW
    assert.equal(result.opportunities[0].equipment.id, 'wish'); // NEW
    assert.equal(h.model.valuesWritten, before); assert.equal(h.taskCell.value.outerHTML, value); // NEW
}); // NEW

test('equipment context derives crop, bed, plants, area and an unknown crew from linked plan data', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    h.taskCell.value.removeAttribute('task_quantity_value'); // NEW
    let result = h.api.resolvePlanningContext(h.taskCell, h.moduleCell); // NEW
    assert.equal(result.cropId, '10'); assert.equal(result.bedConditions.soilTexture, 'clay'); // NEW
    assert.equal(result.quantities.plants, 20); assert.equal(result.quantities.m2, 2); assert.equal(result.quantities.beds, 1); // NEW
    assert.equal(result.quantity.value, 20); assert.equal(result.crewSize, null); // NEW
    h.taskCell.value.setAttribute('task_quantity_value', '0'); // NEW
    assert.equal(h.api.resolvePlanningContext(h.taskCell, h.moduleCell).quantity.value, 0); // NEW
    h.taskCell.value.setAttribute('task_quantity_basis', 'row_meters'); h.taskCell.value.removeAttribute('task_quantity_value'); // NEW
    assert.equal(h.api.resolvePlanningContext(h.taskCell, h.moduleCell).quantity, null); // NEW
}); // NEW

test('crew checks use distinct valid assignees and keep unknown skill and zero scale bounds conditional', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    const roles = ['r1', 'r2', 'r3'].map(id => appendChild(h.moduleCell, makeXmlCell(h.document, id, { role_card: '1' }))); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('crew', { crewSizeMin: 2, crewSizeMax: 2, skillLevelRequired: 'advanced', minimumUsefulScale: { value: 0, unit: 'row_meters' } })]); // NEW
    let result = h.api.recommendForTask(h.taskCell, h.moduleCell); // NEW
    assert.match(result.available[0].unknown.join(' '), /crew not assigned/); // NEW
    h.taskCell.value.setAttribute('task_assignee_role_ids_json', JSON.stringify(['r1', 'r1', 'deleted'])); // NEW
    assert.match(h.api.recommendForTask(h.taskCell, h.moduleCell).opportunities[0].unmet.join(' '), /1 assigned/); // NEW
    h.taskCell.value.setAttribute('task_assignee_role_ids_json', JSON.stringify(roles.map(role => role.id))); // NEW
    result = h.api.recommendForTask(h.taskCell, h.moduleCell); // NEW
    assert.equal(result.available.length, 1); assert.equal(result.context.crewSize, 3); // NEW
    assert.match(result.available[0].unknown.join(' '), /operator skill/); // NEW
    assert.doesNotMatch(result.available[0].unknown.join(' '), /job size/); // NEW
}); // NEW

test('selected tools retain legacy IDs, explicit no tools, suggestions and unavailable selections', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('a'), planningTool('b', { status: 'needs_repair' })]); // NEW
    h.taskCell.value.setAttribute('task_equipment_ids', 'a,b,deleted'); // NEW
    let result = h.api.recommendForTask(h.taskCell, h.moduleCell); // NEW
    assert.deepEqual(Array.from(result.selection), ['a', 'b', 'deleted']); // NEW
    assert.match(result.selected[1].unmet.join(' '), /repair/); assert.match(result.selected[2].unmet.join(' '), /Missing/); // NEW
    h.taskCell.value.setAttribute('task_planning_override_json', JSON.stringify({ equipmentIds: [] })); // NEW
    assert.equal(h.api.recommendForTask(h.taskCell, h.moduleCell).selection.length, 0); // NEW
    h.taskCell.value.setAttribute('task_planning_override_json', JSON.stringify({ equipmentIds: null })); // NEW
    assert.equal(h.api.recommendForTask(h.taskCell, h.moduleCell).selection, null); // NEW
}); // NEW

test('selected tool estimates use the best nonstackable effect, explicit stacking and one overhead per tool', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    const effect = (multiplier, stackable = false) => ({ taskTypeId: 'pruning', multiplier, stackable }); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('a', { setupTimeHours: 0.1, efficiencyEffects: [effect(0.8), effect(0.7)] }), planningTool('b', { cleanupTimeHours: 0.2, efficiencyEffects: [effect(0.5, true)] })]); // NEW
    const context = h.api.resolvePlanningContext(h.taskCell, h.moduleCell); // NEW
    const result = h.api.estimatePlanningSelection(context, ['a', 'a', 'b']); // NEW
    const type = context.taskType; // NEW
    assert.ok(Math.abs(result.estimatedHours - (20 * type.baseHoursPerUnit.plants * 0.35 + type.defaultSetupTimeHours + type.defaultCleanupTimeHours + 0.3)) < 1e-9); // NEW
    context.quantity = null; // NEW
    assert.equal(h.api.estimatePlanningSelection(context, ['a']).estimatedHours, null); // NEW
}); // NEW

test('draft equipment preview uses detached values and never replaces accepted task estimates', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('accepted')]); // NEW
    h.taskCell.value.setAttribute('task_estimated_hours', '7'); // NEW
    const before = h.model.valuesWritten; // NEW
    const preview = h.api.recommendForTask(h.taskCell, h.moduleCell, { inventory: [h.api.__test.normalizeEquipment(planningTool('draft', { efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.4 }] }))], draftPreview: true }); // NEW
    assert.equal(preview.context.draftPreview, true); assert.equal(preview.candidates[0].equipment.id, 'draft'); // NEW
    assert.equal(h.api.recommendForTask(h.taskCell, h.moduleCell).candidates[0].equipment.id, 'accepted'); // NEW
    assert.equal(h.taskCell.getAttribute('task_estimated_hours'), '7'); assert.equal(h.model.valuesWritten, before); // NEW
}); // NEW

test('equipment editor presets preserve inventory ownership and optional sections remain collapsed', () => { // NEW
    const h = loadPlugin(); // NEW
    const before = h.api.readEquipmentInventory(h.moduleCell); // NEW
    h.api.openDialog(h.moduleCell); // NEW
    assert.equal(h.document.querySelectorAll('.trellis-eq-editor-tab').length, 0); // NEW
    assert.equal(h.document.querySelector('[data-section="maintenance"]').open, false); // NEW
    assert.equal(h.document.querySelector('[data-section="notes"]').open, false); // NEW
    clickButton(h.document, '+ Add tool');
    h.document.querySelector('.trellis-eq-preset input[value="eq_wheelbarrow"]').click();
    clickButton(h.document, 'Add to wishlist (1)');
    clickButton(h.document, 'Save'); // NEW
    const saved = h.api.readEquipmentInventory(h.moduleCell); // NEW
    assert.equal(saved.length, before.length + 1); // NEW
    assert.equal(saved.at(-1).status, 'wishlist'); assert.notEqual(saved.at(-1).id, 'eq_wheelbarrow'); // NEW
    before.forEach(item => assert.equal(saved.find(value => value.id === item.id).status, item.status)); // NEW
}); // NEW

test('equipment library covers every job, keeps starters separate and resolves only packaged art', () => {
    const {api} = loadPlugin();
    const presets = api.listPresets(), types = api.defaults.taskTypes;
    assert.equal(presets.length, 65);
    assert.equal(types.filter(type => type.id !== 'general').length, 49);
    const art = new Set(presets.map(tool => tool.illustrationId));
    assert.equal(art.size, 65);
    const directory = path.resolve(path.dirname(PLUGIN_PATH), '../../img/equipment');
    const hashes = new Set();
    for (const id of art) {
        const raw = fs.readFileSync(path.join(directory,id+'.webp'));
        assert.equal(raw.toString('ascii',8,16), 'WEBPVP8X');
        assert.ok(raw[20] & 16, 'alpha channel for ' + id);
        assert.equal(raw.readUIntLE(24,3)+1,128);
        assert.equal(raw.readUIntLE(27,3)+1,128);
        hashes.add(require('node:crypto').createHash('sha256').update(raw).digest('hex'));
    }
    assert.equal(hashes.size,65);
    const care = require('../scripts/trellis_seed/catalogue/care_tasks.json');
    assert.equal(Object.keys(care).length,100);
    for (const [name,job] of Object.entries(care)) assert.ok(types.some(type=>type.id===job && job!=='general'),name);
    assert.equal(api.starterDefinitions().equipment_inventory_json.items.length, 4);
    const report = api.__test.validateEquipmentState(presets, types, api.defaults.capabilities);
    assert.equal(report.errors, 0, JSON.stringify(report.items));
    for (const task of types) if (task.id !== 'general')
        assert.ok(presets.some(tool => tool.relevantTaskTypes.includes(task.id)), task.id);
    for (const item of presets) {
        assert.equal(item.status, 'wishlist');
        assert.equal(item.acquisitionMode, 'wishlist');
        assert.equal(item.taskTypeLinksVersion, 1);
        assert.ok(item.notes && item.aliases && item.presetId === item.id);
        for (const rule of item.efficiencyEffects) {
            assert.ok(item.relevantTaskTypes.includes(rule.taskTypeId));
            assert.ok(types.find(type => type.id === rule.taskTypeId).allowedQuantityBases.includes(rule.minimumScale.unit));
        }
    }
    assert.equal(api.equipmentThumbnail({illustrationId:'../private'}, 20).querySelector('img'), null);
    assert.match(api.equipmentThumbnail({id:'eq_wheelbarrow'}, 28).querySelector('img').src, /wheelbarrow.webp$/);
    presets[0].name = 'Changed';
    assert.notEqual(api.listPresets()[0].name, 'Changed');
});

test('preset times and the research-backed packing rate retain their origin until edited', t => {
    const h = loadPlugin(), d = h.document;
    t.after(() => h.context.window.close());
    h.api.openDialog(h.moduleCell);
    clickButton(d,'+ Add tool');
    d.querySelector('[data-preset=eq_broadfork]').click();
    assert.match(d.querySelector('.eq-assumptions summary').textContent,/Estimated/);
    clickButton(d,'Back to inventory');
    openPlanningSettings(d,'taskTypes');
    clickText(d,'.trellis-eq-task-choice','Packing a CSA box');
    const panel = d.querySelector('.trellis-eq-editor-panel');
    assert.match(panel.textContent,/Research-based.*Weil et al\. \(2017\).*30 CSA boxes/);
    const rate = panel.querySelector('input[data-duration-key]');
    assert.equal(Number(rate.value),2);
    typeValue(d,rate,'3');
    assert.match(panel.textContent,/User-defined/);
    typeValue(d,rate,'2');
    assert.match(panel.textContent,/Research-based/);
});

test('catalogue filters, multi-add, custom illustration, duplicate and save round-trip', () => {
    const h = loadPlugin(), d = h.document;
    h.api.openDialog(h.moduleCell);
    clickButton(d, '+ Add tool');
    assert.equal(d.querySelectorAll('.trellis-eq-preset').length, 65);
    const search = d.querySelector('.trellis-eq-catalogue input[type="search"]');
    const find = value => { search.value = value; search.dispatchEvent(new d.defaultView.Event('input',{bubbles:true})); };
    find('grelinette');
    assert.equal(d.querySelectorAll('.trellis-eq-preset').length, 1);
    d.querySelector('.trellis-eq-preset input').click();
    find('pest scouting');
    d.querySelector('.trellis-eq-preset input[value="eq_hand_lens"]').click();
    clickButton(d, 'Add to wishlist (2)');
    clickButton(d, 'Custom tool');
    typeValue(d,fieldInput(d, 'Name'),'Hand tool');
    d.querySelector('.eq-choice input[value=wishlist]').click();
    clickButton(d,'Add tool');
    clickButton(d, 'Choose illustration');
    d.querySelector('.trellis-eq-preset img[src$="/trowel.webp"]').click();
    clickButton(d, 'Duplicate');
    clickButton(d, 'Save');
    const items = h.api.readEquipmentInventory(h.moduleCell);
    assert.equal(items.length, 8);
    assert.equal(items.filter(eq => eq.illustrationId === 'trowel').length, 2);
    assert.equal(items.find(eq => eq.presetId === 'eq_hand_lens').status, 'wishlist');
    assert.equal(items.find(eq => eq.presetId === 'eq_broadfork').efficiencyEffects[0].minimumScale.value, 5);
});


test('all 65 previews support independent work and tool filters in a 130-tool library', t => {
    const h = loadPlugin({doubleCatalogue:true}), d = h.document;
    t.after(() => h.context.window.close());
    h.api.openDialog(h.moduleCell);
    clickButton(d, '+ Add tool');
    const rows = () => [...d.querySelectorAll('.eq-result')];
    assert.equal(rows().length, 130);
    const original = rows().filter(button => !button.dataset.preset.endsWith('_extra'));
    assert.equal(original.length, 65);
    for (const button of original) {
        button.click();
        assert.equal(button.getAttribute('aria-current'), 'true');
        assert.equal(d.querySelector('.eq-intro .trellis-eq-section-title').textContent, button.childNodes[1].textContent);
        assert.equal(d.querySelector('.eq-preview-actions .eq-primary').disabled, true);
    }
    const search = d.querySelector('.eq-results input[type=search]');
    const [work, type] = d.querySelectorAll('.eq-results select');
    function filter(input, value) {
        input.value = value;
        input.dispatchEvent(new d.defaultView.Event('change', {bubbles:true}));
    }
    typeValue(d, search, 'grelinette');
    assert.equal(rows().length, 2);
    d.querySelector('input[value=eq_broadfork_extra]').click();
    typeValue(d, search, '');
    filter(type, 'hauling');
    const count = rows().length;
    assert.ok(count > 0 && count < 130);
    filter(work, work.options[1].value);
    const both = rows().map(row => row.dataset.preset);
    filter(type, '');
    assert.ok(rows().length > both.length);
    assert.ok(both.every(id => rows().some(row => row.dataset.preset === id)));
    typeValue(d, search, 'no such tool');
    assert.equal(rows().length, 0);
    clickButton(d, 'Clear filters');
    assert.equal(rows().length, 130);
    assert.equal(d.querySelector('input[value=eq_broadfork_extra]').checked, true);
    clickButton(d, 'Add to wishlist (1)');
    clickButton(d, 'Save');
    assert.ok(h.api.readEquipmentInventory(h.moduleCell).some(row => row.presetId === 'eq_broadfork_extra'));
});

test('Add another retains the search and stages explicit ownership, quantity and separate storage fields', t => {
    const h = loadPlugin(), d = h.document;
    t.after(() => h.context.window.close());
    h.api.writeEquipmentInventory(h.moduleCell, []);
    h.api.openDialog(h.moduleCell);
    clickButton(d, '+ Add tool');
    typeValue(d, d.querySelector('.eq-results input[type=search]'), 'grelinette');
    assert.equal(d.querySelector('.eq-choice input:checked'), null);
    d.querySelector('.eq-choice input[value=owned]').click();
    const qty = d.querySelector('.eq-stepper input');
    for (const invalid of ['0', '-1', '1.5', '']) {
        typeValue(d, qty, invalid);
        assert.ok(d.querySelector('.eq-preview-actions .eq-primary').disabled);
    }
    typeValue(d, qty, '3');
    typeValue(d, fieldInput(d,'Storage location'), 'North shed');
    clickButton(d,'Add another');
    assert.equal(h.api.readEquipmentInventory(h.moduleCell).length, 0);
    assert.equal(d.querySelector('.eq-results input[type=search]').value, 'grelinette');
    assert.match(d.querySelector('.eq-existing').textContent, /Owned.*3/i);
    clickButton(d, 'View in inventory');
    assert.equal(d.querySelector('.eq-stepper input').value, '3');
    typeValue(d, fieldInput(d,'Storage Notes'), 'Hang on hook');
    typeValue(d, fieldInput(d,'Notes'), 'Red handle');
    typeValue(d, fieldInput(d,'Last maintenance date'), '2024-02-29');
    for (const status of ['borrowed', 'rented']) {
        clickButton(d,'+ Add tool');
        d.querySelector('[data-preset=eq_wheelbarrow]').click();
        d.querySelector('.eq-choice input[value='+status+']').click();
        clickButton(d,'Add tool');
    }
    clickButton(d,'Save');
    const items = h.api.readEquipmentInventory(h.moduleCell);
    assert.deepEqual(Array.from(items, item => item.status).sort(), ['borrowed','owned','rented']);
    const tool = items.find(item => item.presetId === 'eq_broadfork');
    assert.equal(tool.quantity, 3);
    assert.equal(tool.lastMaintenanceDate, '2024-02-29');
    assert.equal(tool.storageLocation, 'North shed');
    assert.equal(tool.storageNotes, 'Hang on hook');
    assert.equal(tool.notes, 'Red handle');
    const preview = h.api.__test.buildImportPreview({ inventory:[], taskTypes:h.api.defaults.taskTypes, capabilities:h.api.defaults.capabilities }, {equipment:items});
    const restored = preview.inventory.find(item => item.id === tool.id);
    for (const field of ['quantity','storageLocation','storageNotes','notes','lastMaintenanceDate','illustrationId','presetId']) {
        assert.equal(restored[field], tool[field], field);
    }
});

test('owner inventory fields never become shared definitions or carry over to a new garden', t => {
    const h = loadPlugin(), core = h.context.window.TrellisReferenceCore;
    t.after(() => h.context.window.close());
    const kind = 'equipment_inventory_json';
    const data = {version:1,items:[{id:'a',name:'Custom',illustrationId:'trowel',quantity:2,storageLocation:'West',lastMaintenanceDate:'2023-12-12'}]};
    const definitions = core.catalogDefinition(kind,data), overlay = core.operationalOverlay(kind,data), reset = core.resetInventory(kind,data);
    for (const key of ['quantity','storageLocation','lastMaintenanceDate']) {
        assert.equal(definitions.items[0][key], undefined);
        assert.equal(reset.items[0][key], undefined);
        assert.equal(overlay.items[0][key], data.items[0][key]);
    }
    assert.equal(definitions.items[0].illustrationId, 'trowel');
    assert.equal(overlay.items[0].id,'a');
    assert.equal(reset.items[0].status,'wishlist');
});

test('shared wishlist approval is batched, cancellable and retryable without republishing', async t => {
    const h = loadPlugin(), w = h.context.window, C = w.TrellisReferenceCore, d = h.document;
    t.after(() => w.close());
    const starters = h.api.starterDefinitions();
    const garden = {diagramId:'project', gardenId:'garden', name:'Benny Garden'};
    let base = C.putCatalogBatch(C.newStore({}), starters), approvals = 0, attempts = 0, saved;
    const read = async () => ({garden, references:base, workspaceReferences:[base], canEdit:true, revision:'one',
        equipment:{items:[]}, taskTypes:starters.task_type_registry_json, capabilities:starters.equipment_capability_registry_json});
    w.trellisInventories = {read, async approveEquipment(input) {
        assert.equal(input.manifest, base.current);
        const {updates} = C.equipmentChanges(base, [base], input.catalogs);
        const result = C.equipmentApproval(base, updates, 'owner', garden);
        assert.ok(!JSON.stringify(result.request).includes('purchaseCost'));
        approvals++;
        base = result.store;
    }};
    const settle = () => new Promise(resolve => setImmediate(resolve));
    w.TrellisEquipmentEditor.open(await read(), async catalogs => {
        if (++attempts === 1) throw Error('Inventory offline');
        saved = catalogs.equipment_inventory_json;
    });
    clickButton(d, '+ Add tool');
    for (const preset of h.api.listPresets().slice(0, 18)) d.querySelector('input[value="' + preset.id + '"]').click();
    clickButton(d, 'Add to wishlist (18)');
    clickButton(d, 'Save & Close');
    await settle();
    assert.match(d.querySelector('.eq-approval').textContent, /Benny Garden/);
    const expected = h.api.listPresets().slice(0,18).filter(p => !starters.equipment_inventory_json.items.some(row => row.id === p.id));
    assert.equal(d.querySelectorAll('.eq-approval li').length, expected.length);
    clickButton(d, 'Review details');
    assert.ok(!d.querySelector('.eq-approval-details').hidden);
    clickButton(d, 'Back to editing');
    await settle();
    assert.equal(attempts + approvals, 0);
    clickButton(d, 'Save & Close');
    clickButton(d, 'Save & Close');
    await settle();
    clickButton(d, 'Approve & save');
    await settle();
    assert.equal(approvals, 1);
    assert.match(d.querySelector('.eq-save-error').textContent, /Inventory offline/);
    clickButton(d, 'Save & Close');
    await settle();
    assert.equal(approvals, 1);
    assert.equal(attempts, 2);
    assert.equal(saved.items.length, 18);
    assert.ok(saved.items.every(item => item.status === 'wishlist'));
    assert.equal(d.querySelector('.trellis-eq-dialog'), null);
});

test('reviewed equipment reuses the approved identity and keeps private stock edits out of proposals', async t => {
    const h = loadPlugin(), w = h.context.window, c = w.TrellisReferenceCore, d = h.document;
    t.after(() => w.close());
    const catalogs = h.api.starterDefinitions();
    const reviewed = {...h.api.listPresets().find(row => row.id === 'eq_broadfork'), id:'reviewed_fork', name:'Market fork'};
    catalogs.equipment_inventory_json.items = [reviewed];
    const references = c.putCatalogBatch(c.newStore({}), catalogs);
    const snapshot = { garden:{gardenId:'garden',diagramId:'diagram'},references,canEdit:true,
        equipment:{items:[]},taskTypes:catalogs.task_type_registry_json,capabilities:catalogs.equipment_capability_registry_json };
    let saved;
    w.TrellisEquipmentEditor.open(snapshot,async payload => { saved = payload; });
    clickButton(d,'+ Add tool');
    d.querySelector('[data-preset=eq_broadfork]').click();
    assert.equal(d.querySelector('.eq-intro .trellis-eq-section-title').textContent,'Market fork');
    d.querySelector('.eq-choice input[value=owned]').click();
    typeValue(d, d.querySelector('.eq-stepper input'),'4');
    typeValue(d, fieldInput(d,'Storage location'),'Tool room');
    clickButton(d,'Add tool');
    clickButton(d,'Review definitions');
    await flushPromises();
    assert.match(h.context.lastAlert,/No new definitions/);
    clickButton(d,'Save');
    await flushPromises();
    const [stock] = saved.equipment_inventory_json.items;
    assert.equal(stock.id,reviewed.id);
    assert.equal(stock.quantity,4);
    assert.equal(stock.storageLocation,'Tool room');
    assert.equal(snapshot.equipment.items.length,0);
});

test('quantities scale service and replacement totals and calendar service clamps leap dates', t => {
    const h = loadPlugin(), api = h.api.__test;
    t.after(() => h.context.window.close());
    const eq = {status:'owned',quantity:3,maintenanceTimeHours:2,maintenanceCost:10,maintenanceFrequency:{basis:'year',every:2},
        lastMaintenanceDate:'2024-02-29',expectedLifespanYears:5,replacementCost:100};
    assert.equal(api.annualMaintenanceHours(eq),3);
    assert.equal(api.annualMaintenanceCost(eq),15);
    assert.equal(api.yearlyReplacementReserve(eq),60);
    assert.equal(api.nextMaintenance(eq),'2026-02-28');
    assert.equal(api.annualMaintenanceCost({...eq,quantity:undefined}),5);
    assert.equal(api.annualMaintenanceCost({...eq,status:'wishlist'}),0);
    assert.equal(api.yearlyReplacementReserve({...eq,status:'rented'}),0);
    eq.maintenanceFrequency = {basis:'year', every:0.5};
    assert.equal(api.nextMaintenance(eq),'2024-08-29');
    assert.equal(api.annualMaintenanceCost(eq),60);
    assert.equal(api.annualMaintenanceHours(eq),12);
    for (const basis of ['season','hours_used','task_count']) {
        eq.maintenanceFrequency.basis = basis;
        assert.equal(api.nextMaintenance(eq),'');
    }
});

test('potential savings compare against applied tools with setup and never change the task', t => {
    const h = equipmentPlanningFixture(), d = h.document;
    t.after(() => h.context.window.close());
    appendChild(h.moduleCell,makeXmlCell(d,'helper',{role_card:'1'}));
    h.taskCell.value.setAttribute('task_assignee_role_ids_json','["helper"]');
    h.taskCell.value.setAttribute('task_equipment_ids','["b"]');
    const registry = h.api.readTaskTypeRegistry(h.moduleCell);
    registry.find(row => row.id === 'pruning').baseHoursPerUnit.plants = 0.1;
    h.api.writeTaskTypeRegistry(h.moduleCell,registry);
    const tool = (id,multiplier,setupTimeHours) => planningTool(id,{taskTypeLinksVersion:1,relevantTaskTypes:['pruning'],setupTimeHours,cleanupTimeHours:0,
        efficiencyEffects:[{taskTypeId:'pruning',multiplier,stackable:false}]});
    h.api.writeEquipmentInventory(h.moduleCell,[tool('a',0.5,0.1),tool('b',0.75,0)]);
    const before = h.taskCell.value.outerHTML;
    h.api.openDialog(h.moduleCell);
    const planned = () => d.querySelector('[data-section=plannedTasks]').textContent;
    assert.match(planned(), /24 min potential savings/);
    assert.match(planned(), /54 minutes saved compared with no tools/);
    d.querySelectorAll('.eq-item-title')[1].click();
    assert.match(planned(), /Already selected/);
    assert.doesNotMatch(planned(), /potential savings/);
    assert.equal(h.taskCell.value.outerHTML,before);
    h.taskCell.value.removeAttribute('task_assignee_role_ids_json');
    d.querySelector('.eq-item-title').click();
    assert.match(planned(), /24 min if requirements are met/);
    assert.doesNotMatch(planned(), /min potential savings/);
});

test('missing preset tasks are offered before adding and declining keeps the draft intact', t => {
    for (const confirmResult of [false,true]) {
        const h = loadPlugin({confirmResult}), d = h.document;
        t.after(() => h.context.window.close());
        h.api.writeEquipmentInventory(h.moduleCell,[]);
        const type = h.api.listPresets().find(row => row.id === 'eq_hand_lens').relevantTaskTypes[0];
        h.api.writeTaskTypeRegistry(h.moduleCell,h.api.readTaskTypeRegistry(h.moduleCell).filter(row => row.id !== type));
        h.api.openDialog(h.moduleCell);
        clickButton(d,'+ Add tool');
        d.querySelector('[data-preset=eq_hand_lens]').click();
        d.querySelector('.eq-choice input[value=owned]').click();
        clickButton(d,'Add tool');
        assert.match(h.context.lastConfirm,/Also add required task types/);
        if (!confirmResult) {
            assert.ok(d.querySelector('.eq-choice input[value=owned]').checked);
            clickButton(d,'Back to inventory');
        } else {
            clickButton(d,'Choose illustration');
            clickButton(d,'Use category icon');
        }
        clickButton(d,'Save');
        const items = h.api.readEquipmentInventory(h.moduleCell);
        assert.equal(items.length, confirmResult ? 1 : 0);
        if (confirmResult) assert.equal(items[0].illustrationId,'');
        assert.equal(h.api.readTaskTypeRegistry(h.moduleCell).some(row => row.id === type),confirmResult);
    }
});

test('equipment planned task lists exclude completed work and other gardens', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    const other = appendChild(h.root, makeXmlCell(h.document, 'other', { garden_module: '1' })); // NEW
    appendChild(other, makeXmlCell(h.document, 'foreign-task', { task_type_id: 'pruning' })); // NEW
    appendChild(h.moduleCell, makeXmlCell(h.document, 'done-task', { task_type_id: 'pruning', status: 'DONE' })); // NEW
    assert.deepEqual(Array.from(h.api.listPlanningTasks(h.moduleCell), item => item.id), ['task']); // NEW
}); // NEW


test('public task-hour estimates never automatically use merely available equipment', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('fast', { efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.5 }] })]); // NEW
    const advisory = h.api.estimateTaskHours({ cell: h.taskCell }, { moduleCell: h.moduleCell }); // NEW
    const selected = h.api.estimateTaskHours({ cell: h.taskCell, equipmentIds: ['fast'] }, { moduleCell: h.moduleCell }); // NEW
    assert.ok(selected.estimatedHours < advisory.estimatedHours); // NEW
    h.taskCell.value.setAttribute('task_quantity_basis', 'row_meters'); h.taskCell.value.removeAttribute('task_quantity_value'); // NEW
    assert.equal(h.api.estimateTaskHours({ cell: h.taskCell }, { moduleCell: h.moduleCell }).estimatedHours, null); // NEW
}); // NEW

test('legacy link conversion preserves direct, effect and capability matches without writing accepted values', () => { // NEW
    const h = loadPlugin(); // NEW
    const types = ['required', 'optional', 'recommended'].map(kind => ({ id: 'custom_' + kind, name: kind, [kind + 'Capabilities']: ['legacy_cutting'] })); // NEW
    h.api.writeTaskTypeRegistry(h.moduleCell, [...types, ...h.api.defaults.taskTypes.filter(type => ['pruning', 'harvesting'].includes(type.id))]); // CHANGE: links need explicit definitions in the native registry.
    const legacy = { version: 1, items: [{ id: 'legacy', name: 'Legacy', capabilities: ['legacy_cutting'], relevantTaskTypes: ['pruning'], efficiencyEffects: [{ taskTypeId: 'harvesting', multiplier: 0.5 }] }] }; // NEW
    h.moduleCell.value.setAttribute(h.api.attrs.EQUIPMENT_INVENTORY_JSON, JSON.stringify(legacy)); // NEW
    const before = h.moduleCell.value.outerHTML, writes = h.model.valuesWritten; // NEW
    const converted = h.api.readEquipmentInventory(h.moduleCell)[0]; // NEW
    assert.deepEqual(Array.from(converted.relevantTaskTypes).sort(), ['custom_optional', 'custom_recommended', 'custom_required', 'harvesting', 'pruning']); // NEW
    assert.equal(converted.taskTypeLinksVersion, 1); assert.equal(h.model.valuesWritten, writes); assert.equal(h.moduleCell.value.outerHTML, before); // NEW
    h.api.openDialog(h.moduleCell); assert.equal(h.moduleCell.value.outerHTML, before); clickButton(h.document, 'Save'); // NEW
    const stored = JSON.parse(h.moduleCell.getAttribute(h.api.attrs.EQUIPMENT_INVENTORY_JSON)).items[0]; // NEW
    assert.equal(stored.taskTypeLinksVersion, 1); assert.deepEqual(Array.from(stored.capabilities), ['legacy_cutting']); // NEW
    h.document.querySelector('.trellis-eq-close').click(); stored.relevantTaskTypes = []; h.api.writeEquipmentInventory(h.moduleCell, [stored]); // NEW
    h.api.openDialog(h.moduleCell); clickButton(h.document, 'Save'); // NEW
    assert.deepEqual(Array.from(h.api.readEquipmentInventory(h.moduleCell)[0].relevantTaskTypes), []); // NEW
}); // NEW
test('detached task-type editing cannot mutate the accepted snapshot used by Home', () => { // NEW
    const h = loadPlugin(); // NEW
    const snapshot = { garden: { gardenId: 'garden' }, canEdit: true, equipment: { items: h.api.readEquipmentInventory(h.moduleCell) }, taskTypes: { items: h.api.readTaskTypeRegistry(h.moduleCell) }, capabilities: { items: h.api.readCapabilityRegistry(h.moduleCell) } }; // NEW
    const baseline = JSON.stringify(snapshot); h.context.window.TrellisEquipmentEditor.open(snapshot, async () => {}); // NEW
    openPlanningSettings(h.document, 'taskTypes'); const name = fieldElement(h.document, 'Name').querySelector('input'); // NEW
    name.value = 'Edited draft'; name.dispatchEvent(new h.document.defaultView.Event('input', { bubbles: true })); // NEW
    assert.equal(JSON.stringify(snapshot), baseline); h.context.window.close(); // NEW
}); // NEW

test('explicit task links prevent capabilities or inactive effects from restoring removed matches', () => { // NEW
    const h = equipmentPlanningFixture(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('inactive', { taskTypeLinksVersion: 1, relevantTaskTypes: [], efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.5 }] })]); // NEW
    h.taskCell.value.setAttribute('task_equipment_ids', '["inactive"]'); // NEW
    let result = h.api.recommendForTask(h.taskCell, h.moduleCell); // NEW
    assert.equal(result.candidates.length, 0); assert.equal(result.selection[0], 'inactive'); assert.equal(result.selected[0].relevant, false); // NEW
    assert.equal(result.estimate.estimatedHours, result.estimate.baselineHours); assert.match(result.estimate.problems.join(' '), /excluded/); // NEW
    const inventory = h.api.readEquipmentInventory(h.moduleCell); inventory[0].relevantTaskTypes = ['pruning']; h.api.writeEquipmentInventory(h.moduleCell, inventory); // NEW
    result = h.api.recommendForTask(h.taskCell, h.moduleCell); assert.equal(result.candidates.length, 1); assert.ok(result.estimate.estimatedHours < result.estimate.baselineHours); // NEW
}); // NEW

test('time rules target linked types and stay saved but inactive when a link is removed', () => { // NEW
    const h = loadPlugin(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [{ id: 'tool', name: 'Tool', taskTypeLinksVersion: 1, relevantTaskTypes: ['pruning'], efficiencyEffects: [{ taskTypeId: 'harvesting', multiplier: 0.4 }] }]); // NEW
    h.api.openDialog(h.moduleCell); openSection(h.document, 'effects'); // NEW
    assert.match(h.document.querySelector('[data-section="effects"]').textContent, /Inactive: Harvesting/); // NEW
    const select = h.document.querySelector('.trellis-eq-row-editor select'); // NEW
    assert.deepEqual(Array.from(select.options).filter(option => !option.disabled).map(option => option.value), ['pruning']); // NEW
    assert.equal(h.document.querySelector('.trellis-eq-row-editor input').disabled, true); // NEW
    clickButton(h.document, 'Add Effect'); clickButton(h.document, 'Save'); // NEW
    let saved = h.api.readEquipmentInventory(h.moduleCell)[0]; assert.equal(saved.efficiencyEffects[0].multiplier, 0.4); assert.equal(saved.efficiencyEffects[1].taskTypeId, 'pruning'); // NEW
    saved.relevantTaskTypes = []; h.api.writeEquipmentInventory(h.moduleCell, [saved]); h.document.querySelector('.trellis-eq-close').click(); h.api.openDialog(h.moduleCell); openSection(h.document, 'effects'); // NEW
    assert.equal(Array.from(h.document.querySelectorAll('button')).find(button => button.textContent === 'Add Effect').disabled, true); // NEW
    assert.equal(h.api.readEquipmentInventory(h.moduleCell)[0].efficiencyEffects.length, 2); // NEW
}); // NEW

test('crew controls share an accessible operator range and retain focus while maintaining whole-number bounds', () => { // NEW
    const h = loadPlugin(); h.api.openDialog(h.moduleCell); openSection(h.document, 'suitability'); // NEW
    const group = h.document.querySelector('fieldset.trellis-eq-crew-range'), inputs = group.querySelectorAll('input'); // NEW
    assert.equal(group.querySelector('legend').textContent, 'People required to operate this tool'); // NEW
    const [minimum, maximum] = inputs; assert.notEqual(minimum.getAttribute('aria-label'), maximum.getAttribute('aria-label')); // NEW
    assert.equal(minimum.min, '1'); assert.equal(minimum.step, '1'); assert.equal(minimum.value, '1'); assert.equal(maximum.value, '1'); // NEW
    typeValue(h.document, minimum, '3'); assert.equal(maximum.value, '3'); assert.equal(maximum.min, '3'); assert.equal(h.document.activeElement, minimum); // NEW
    assert.match(h.document.querySelector('[data-section="suitability"] > summary').textContent, /3 operators/); // NEW
    typeValue(h.document, maximum, '2'); assert.equal(maximum.value, '3'); typeValue(h.document, maximum, '4.4'); assert.equal(maximum.value, '4'); // NEW
    typeValue(h.document, minimum, '0'); assert.equal(minimum.value, '1'); typeValue(h.document, minimum, '2'); // NEW
    clickButton(h.document, 'Save'); const tool = h.api.readEquipmentInventory(h.moduleCell)[0]; assert.equal(tool.crewSizeMin, 2); assert.equal(tool.crewSizeMax, 4); // NEW
    for (const bounds of [{ crewSizeMin: 0, crewSizeMax: 1 }, { crewSizeMin: 2, crewSizeMax: 1 }, { crewSizeMin: 1.5, crewSizeMax: 2 }]) assert.ok(h.api.__test.validateEquipmentState([{ id: 'bad', name: 'Bad', ...bounds }], [], []).errors > 0); // NEW
}); // NEW

test('import conversion uses the merged registry and respects explicit empty links on repeated round trips', () => { // NEW
    const h = loadPlugin(), state = { inventory: [], taskTypes: [], capabilities: [] }; // NEW
    const payload = { equipment: [{ id: 'legacy', name: 'Legacy', capabilities: ['custom_cap'], relevantCropIds: ['saved_crop'], relevantBedConditions: ['saved_condition'] }], taskTypes: [{ id: 'custom_task', name: 'Custom', requiredCapabilities: ['custom_cap'] }], capabilities: [{ id: 'custom_cap', name: 'Legacy capability' }] }; // NEW
    const preview = h.api.__test.buildImportPreview(state, payload); assert.equal(preview.report.errors, 0); assert.deepEqual(Array.from(preview.inventory[0].relevantTaskTypes), ['custom_task']); // NEW
    preview.inventory[0].relevantTaskTypes = []; // NEW
    const repeated = h.api.__test.buildImportPreview(state, { equipment: preview.inventory, taskTypes: preview.taskTypes, capabilities: preview.capabilities }); // NEW
    assert.deepEqual(Array.from(repeated.inventory[0].relevantTaskTypes), []); assert.deepEqual(Array.from(repeated.inventory[0].relevantCropIds), ['saved_crop']); assert.deepEqual(Array.from(repeated.inventory[0].relevantBedConditions), ['saved_condition']); assert.equal(repeated.capabilities[0].id, 'custom_cap'); // NEW
}); // NEW

test('legacy conversion uses only scoped task definitions and keeps unknown direct links as saved values', () => { // NEW
    const h = loadPlugin(), raw = { id: 'tool', name: 'Tool', capabilities: ['pruning_hand'], relevantTaskTypes: ['retired_type'] }; // NEW
    const result = h.api.__test.normalizePlanningEquipment(raw, [{ id: 'scoped', optionalCapabilities: ['pruning_hand'] }]); // NEW
    assert.deepEqual(Array.from(result.relevantTaskTypes), ['retired_type', 'scoped']); assert.equal(result.relevantTaskTypes.includes('pruning'), false); assert.equal(raw.taskTypeLinksVersion, undefined); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [result]); h.taskCell.value.setAttribute('task_type_id', 'retired_type'); // NEW
    assert.match(h.api.recommendForTask(h.taskCell, h.moduleCell).context.problems.join(' '), /available task type/); // NEW
}); // NEW

test('export retains conversion markers and historical fields for a repeatable import round trip', () => { // NEW
    const h = loadPlugin(); // NEW
    h.api.writeEquipmentInventory(h.moduleCell, [{ id: 'exported', name: 'Exported', taskTypeLinksVersion: 1, relevantTaskTypes: [], capabilities: ['pruning_hand'], relevantCropIds: ['crop'], relevantBedConditions: ['condition'], efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.5 }] }]); // NEW
    let payload; h.context.Blob = class { constructor(parts) { payload = JSON.parse(parts.join('')); } }; // NEW
    h.context.URL = { createObjectURL: () => 'blob:equipment-export', revokeObjectURL() {} }; h.document.defaultView.HTMLAnchorElement.prototype.click = function () {}; // NEW
    h.api.openDialog(h.moduleCell); clickButton(h.document, 'Export…'); // NEW
    assert.equal(payload.equipment[0].taskTypeLinksVersion, 1); assert.deepEqual(payload.equipment[0].capabilities, ['pruning_hand']); assert.deepEqual(payload.equipment[0].relevantCropIds, ['crop']); assert.deepEqual(payload.equipment[0].relevantBedConditions, ['condition']); // NEW
    const restored = h.api.__test.buildImportPreview({ inventory: [], taskTypes: [], capabilities: [] }, payload); // NEW
    assert.equal(restored.report.errors, 0); assert.deepEqual(Array.from(restored.inventory[0].relevantTaskTypes), []); assert.equal(restored.inventory[0].efficiencyEffects[0].multiplier, 0.5); assert.equal(restored.capabilities.length, payload.capabilities.length); // NEW
}); // NEW

test('equipment section changes resolve drafts and Commit releases a clean open editor', async t => { // CHANGE
    const h = loadPlugin(), window = h.context.window; t.after(() => window.close()); // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-editing-holds.js'), 'utf8'), { window }); // CHANGE
    let choice = 'stay'; const registry = window.TrellisEditingHolds.create({}, { isCollaborative: () => false, status() {}, release: async () => {}, decide: async () => choice }); // CHANGE
    h.graph.__trellisSharing = { registerEditor: config => registry.register(config), transitionEditor: operation => registry.transition(operation) }; // CHANGE
    h.api.writeEquipmentInventory(h.moduleCell, [{ id: 'tool', name: 'Original tool', capabilities: [], relevantTaskTypes: [], efficiencyEffects: [] }]); // CHANGE
    await h.api.openDialog(h.moduleCell); // CHANGE
    const name = fieldElement(h.document, 'Name').querySelector('input'); name.value = 'Unfinished tool'; name.dispatchEvent(new window.Event('input', { bubbles: true })); // CHANGE
    clickButton(h.document, 'Planning settings'); await flushPromises(); assert.equal(fieldElement(h.document, 'Name').querySelector('input').value, 'Unfinished tool'); // CHANGE
    choice = 'discard'; clickButton(h.document, 'Planning settings'); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(h.api.readEquipmentInventory(h.moduleCell)[0].name, 'Original tool'); // CHANGE
    clickButton(h.document, 'My tools'); await new Promise(resolve => setImmediate(resolve)); const next = fieldElement(h.document, 'Name').querySelector('input'); assert.equal(next.value, 'Original tool'); // CHANGE
    next.value = 'Committed tool'; next.dispatchEvent(new window.Event('input', { bubbles: true })); choice = 'commit'; clickButton(h.document, 'Planning settings'); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(h.api.readEquipmentInventory(h.moduleCell)[0].name, 'Committed tool'); assert.deepEqual(Array.from(registry.pinnedTargets()), []); assert.ok(h.document.querySelector('.trellis-eq-dialog')); // CHANGE
}); // CHANGE

/** Seed one predictable task type, including intentionally incomplete rates. */ // CHANGE
function seedPlanningType(h, overrides = {}) { // CHANGE
    h.api.writeEquipmentInventory(h.moduleCell, []); // CHANGE: a focused task registry fixture has no tools referencing other task types.
    h.api.writeTaskTypeRegistry(h.moduleCell, [{ id: 'pruning', name: 'A pruning', category: 'crop_care', allowedQuantityBases: ['plants'], defaultQuantityBasis: 'plants', baseHoursPerUnit: { plants: 0.015 }, defaultSetupTimeHours: 0, defaultCleanupTimeHours: 0, complexityModifiers: {}, ...overrides }]); // CHANGE
} // CHANGE

test('planning navigation, disclosures and time preferences do not mutate a clean draft or acquire holds', t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); seedPlanningType(h, { allowedQuantityBases: ['plants', 'beds'], baseHoursPerUnit: { plants: 0.015, old_unit: 0.123456789 } }); // CHANGE
    let registration, touches = 0; // CHANGE
    h.graph.__trellisSharing = { registerEditor(config) { registration = config; return { transition: operation => operation(), checkpoint() {}, touch() { touches++; } }; } }; // CHANGE
    h.api.openDialog(h.moduleCell); const baseline = JSON.stringify(registration.capture()); const writes = h.model.valuesWritten; // CHANGE
    openPlanningSettings(h.document, 'taskTypes'); // CHANGE
    assert.equal(h.document.querySelectorAll('[data-planning-tab]').length, 4); assert.equal(h.document.querySelector('.trellis-eq-overview').open, false); // CHANGE
    clickButton(h.document, 'Planning settings'); assert.ok(h.document.querySelector('[data-work-unit="plants"]')); // CHANGE
    openSection(h.document, 'taskOverhead'); openSection(h.document, 'taskAdvanced'); // CHANGE
    const display = h.document.querySelector('[aria-label="Display time in"]'); display.value = 'hours'; display.dispatchEvent(new h.document.defaultView.Event('change', { bubbles: true })); // CHANGE
    const search = h.document.querySelector('[aria-label="Search task types or categories"]'); typeValue(h.document, search, 'crop'); assert.equal(h.document.activeElement, search); // CHANGE
    openPlanningSettings(h.document, 'maintenance'); assert.equal(JSON.stringify(registration.capture()), baseline); // CHANGE
    assert.equal(registration.isDirty(), false); assert.equal(touches, 0); assert.equal(h.model.valuesWritten, writes); // CHANGE
    clickButton(h.document, 'My tools'); clickButton(h.document, 'Planning settings'); assert.equal(h.document.querySelector('[data-planning-tab="maintenance"]').getAttribute('aria-current'), 'page'); // CHANGE
}); // CHANGE

test('blank unit rates persist as unknown while explicit zero calculates zero work', async t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); seedPlanningType(h); h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'taskTypes'); // CHANGE
    let add = h.document.querySelector('[aria-label="Unit to add"]'); add.value = 'beds'; clickButton(h.document, 'Add unit'); // CHANGE
    let rate = h.document.querySelector('[data-work-unit="beds"] input[type="number"]'); // CHANGE
    assert.equal(rate.value, ''); assert.match(rate.parentElement.textContent, /Not estimated yet/); // CHANGE
    clickButton(h.document, 'Save'); await flushPromises(); // CHANGE
    let saved = h.api.readTaskTypeRegistry(h.moduleCell)[0]; assert.equal(Object.hasOwn(saved.baseHoursPerUnit, 'beds'), false); // CHANGE
    assert.equal(h.api.estimateTaskHours({ taskTypeId: 'pruning', quantityBasis: 'beds', quantityValue: 2 }, { moduleCell: h.moduleCell }).estimatedHours, null); // CHANGE
    typeValue(h.document, rate, '0'); assert.doesNotMatch(rate.parentElement.textContent, /Not estimated yet/); clickButton(h.document, 'Save'); await flushPromises(); // CHANGE
    saved = h.api.readTaskTypeRegistry(h.moduleCell)[0]; assert.equal(saved.baseHoursPerUnit.beds, 0); // CHANGE
    assert.equal(h.api.estimateTaskHours({ taskTypeId: 'pruning', quantityBasis: 'beds', quantityValue: 2 }, { moduleCell: h.moduleCell }).estimatedHours, 0); // CHANGE
    typeValue(h.document, rate, ''); clickButton(h.document, 'Save'); await flushPromises(); // CHANGE
    assert.equal(Object.hasOwn(h.api.readTaskTypeRegistry(h.moduleCell)[0].baseHoursPerUnit, 'beds'), false); // CHANGE
}); // CHANGE

test('removing a unit retains its rate and requires another default before removal', async t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); seedPlanningType(h, { allowedQuantityBases: ['plants', 'beds'], baseHoursPerUnit: { plants: 0.015, beds: 0.75, legacy_rows: 0.123456789 } }); // CHANGE
    h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'taskTypes'); // CHANGE
    assert.equal(h.document.querySelector('[data-work-unit="plants"] button').disabled, true); // CHANGE
    h.document.querySelector('[data-work-unit="beds"] input[type="radio"]').click(); // CHANGE
    h.document.querySelector('[data-work-unit="plants"] button').click(); assert.equal(h.document.querySelector('[data-work-unit="plants"]'), null); // CHANGE
    assert.equal(h.document.querySelector('[data-work-unit="beds"] button').disabled, true); // CHANGE
    openSection(h.document, 'taskAdvanced'); assert.match(h.document.querySelector('[data-section="taskAdvanced"]').textContent, /Retained rates/); // CHANGE
    clickButton(h.document, 'Save'); await flushPromises(); let saved = h.api.readTaskTypeRegistry(h.moduleCell)[0]; // CHANGE
    assert.deepEqual(Array.from(saved.allowedQuantityBases), ['beds']); assert.equal(saved.baseHoursPerUnit.plants, 0.015); assert.equal(saved.baseHoursPerUnit.legacy_rows, 0.123456789); // CHANGE
    assert.equal(h.api.estimateTaskHours({ taskTypeId: 'pruning', quantityBasis: 'plants', quantityValue: 2 }, { moduleCell: h.moduleCell }).estimatedHours, 0.03); // CHANGE
    let add = h.document.querySelector('[aria-label="Unit to add"]'); add.value = 'plants'; clickButton(h.document, 'Add unit'); // CHANGE
    assert.equal(Number(h.document.querySelector('[data-work-unit="plants"] input[type="number"]').value), 0.9); // CHANGE
    add = h.document.querySelector('[aria-label="Unit to add"]'); add.value = 'legacy_rows'; clickButton(h.document, 'Add unit'); // CHANGE
    assert.match(h.document.querySelector('[data-work-unit="legacy_rows"]').textContent, /Legacy Rows/); // CHANGE
    clickButton(h.document, 'Save'); await flushPromises(); saved = h.api.readTaskTypeRegistry(h.moduleCell)[0]; assert.equal(saved.baseHoursPerUnit.legacy_rows, 0.123456789); // CHANGE
}); // CHANGE

test('switching displayed time preserves precision, focus, rates, overhead and retained values', async t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); const precise = 0.123456789123; // CHANGE
    seedPlanningType(h, { baseHoursPerUnit: { plants: precise, legacy: 0.25 }, defaultSetupTimeHours: 0.05, defaultCleanupTimeHours: 0.1 }); // CHANGE
    h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'taskTypes'); openSection(h.document, 'taskOverhead'); openSection(h.document, 'taskAdvanced'); // CHANGE
    const rate = h.document.querySelector('[data-work-unit="plants"] input[type="number"]'); const display = h.document.querySelector('[aria-label="Display time in"]'); display.focus(); // CHANGE
    for (let i = 0; i < 12; i++) { display.value = i % 2 ? 'minutes' : 'hours'; display.dispatchEvent(new h.document.defaultView.Event('change', { bubbles: true })); } // CHANGE
    assert.equal(h.document.activeElement, display); assert.equal(h.document.querySelector('[data-work-unit="plants"] input[type="number"]'), rate); // CHANGE
    assert.ok(Math.abs(Number(rate.value) - precise * 60) < 1e-12); assert.equal(fieldInput(h.document, 'Setup time').value, '3'); // CHANGE
    assert.equal(h.document.querySelector('[data-retained-rate="legacy"]').textContent, '15'); // CHANGE
    display.value = 'hours'; display.dispatchEvent(new h.document.defaultView.Event('change', { bubbles: true })); // CHANGE
    assert.equal(h.document.querySelector('[data-retained-rate="legacy"]').textContent, '0.25'); // CHANGE
    typeValue(h.document, rate, '0.4'); typeValue(h.document, fieldInput(h.document, 'Setup time'), '0.2'); clickButton(h.document, 'Save'); await flushPromises(); // CHANGE
    let saved = h.api.readTaskTypeRegistry(h.moduleCell)[0]; assert.equal(saved.baseHoursPerUnit.plants, 0.4); assert.equal(saved.defaultSetupTimeHours, 0.2); assert.equal(saved.defaultCleanupTimeHours, 0.1); // CHANGE
    typeValue(h.document, rate, String(precise)); clickButton(h.document, 'Save'); await flushPromises(); saved = h.api.readTaskTypeRegistry(h.moduleCell)[0]; assert.equal(saved.baseHoursPerUnit.plants, precise); // CHANGE
}); // CHANGE

test('negative task times block save and keep the invalid draft available for correction', async t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); seedPlanningType(h); h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'taskTypes'); // CHANGE
    typeValue(h.document, h.document.querySelector('[data-work-unit="plants"] input[type="number"]'), '-3'); const writes = h.model.valuesWritten; // CHANGE
    clickButton(h.document, 'Save'); await flushPromises(); // CHANGE
    assert.equal(h.model.valuesWritten, writes); assert.match(h.document.querySelector('.trellis-eq-validation').textContent, /zero or more/); // CHANGE
    assert.equal(h.document.querySelector('[data-work-unit="plants"] input[type="number"]').value, '-3'); // CHANGE
    typeValue(h.document, h.document.querySelector('[data-work-unit="plants"] input[type="number"]'), '3'); // CHANGE
    openSection(h.document, 'taskOverhead'); typeValue(h.document, fieldInput(h.document, 'Setup time'), '-2'); clickButton(h.document, 'Save'); await flushPromises(); assert.equal(h.model.valuesWritten, writes); // CHANGE
}); // CHANGE

test('report actions open the matching tool section and maintenance viewing does not reorder inventory', t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); // CHANGE
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('z_tool', { name: 'Z tool', relevantTaskTypes: ['pruning'], efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 0.5, maximumScale: { value: 20, unit: 'plants' }, stackable: true }] }), planningTool('a_tool', { name: 'A tool', relevantTaskTypes: [], efficiencyEffects: [{ taskTypeId: 'pruning', multiplier: 1.2 }] })]); // CHANGE
    let config; h.graph.__trellisSharing = { registerEditor(value) { config = value; return { transition: operation => operation(), checkpoint() {} }; } }; // CHANGE
    h.api.openDialog(h.moduleCell); const original = JSON.stringify(config.capture()); openPlanningSettings(h.document, 'maintenance'); // CHANGE
    assert.equal(JSON.stringify(config.capture()), original); // CHANGE
    clickButton(h.document, 'Edit maintenance'); assert.equal(fieldInput(h.document, 'Name').value, 'A tool'); assert.equal(h.document.querySelector('[data-section="maintenance"]').open, true); // CHANGE
    openPlanningSettings(h.document, 'efficiency'); const report = h.document.querySelector('.trellis-eq-warning-list').textContent; // CHANGE
    assert.match(report, /50% less work time/); assert.match(report, /20% more work time/); assert.match(report, /Up to 20 Plants/); assert.match(report, /Inactive/); // CHANGE
    [...h.document.querySelectorAll('.trellis-eq-table tbody tr')].find(row => row.textContent.includes('Z tool')).querySelector('button').click(); assert.equal(fieldInput(h.document, 'Name').value, 'Z tool'); assert.equal(h.document.querySelector('[data-section="effects"]').open, true); // CHANGE
    clickButton(h.document, 'Planning settings'); assert.equal(h.document.querySelector('[data-planning-tab="efficiency"]').getAttribute('aria-current'), 'page'); // CHANGE
}); // CHANGE

test('warnings name the affected saved task and open it through the existing task manager', t => { // CHANGE
    const h = equipmentPlanningFixture(); t.after(() => h.context.window.close()); // CHANGE
    h.api.writeEquipmentInventory(h.moduleCell, [planningTool('broken', { status: 'needs_repair' })]); h.taskCell.value.setAttribute('task_equipment_ids', '["broken"]'); h.taskCell.value.setAttribute('title', 'Prune tomatoes'); // CHANGE
    let opened; h.graph.__trellisTaskManager = { openTaskCard: task => { opened = task; } }; // CHANGE
    h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'warnings'); assert.match(h.document.querySelector('.trellis-eq-warning-list').textContent, /Prune tomatoes/); // CHANGE
    clickButton(h.document, 'Open task'); assert.equal(opened, h.taskCell); assert.equal(h.document.querySelector('.trellis-eq-dialog'), null); // CHANGE
}); // CHANGE

test('read-only snapshots allow browsing and search while disabling catalog modifications', t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); // CHANGE
    const snapshot = { garden: { gardenId: 'garden' }, canEdit: false, equipment: { items: h.api.readEquipmentInventory(h.moduleCell) }, taskTypes: { items: h.api.readTaskTypeRegistry(h.moduleCell) }, capabilities: { items: h.api.readCapabilityRegistry(h.moduleCell) } }; // CHANGE
    const baseline = JSON.stringify(snapshot); h.context.window.TrellisEquipmentEditor.open(snapshot, async () => assert.fail('read-only save must not run'));
    clickButton(h.document, 'Browse equipment');
    assert.equal(h.document.querySelector('.trellis-eq-catalogue input[type="search"]').disabled,false);
    assert.ok([...h.document.querySelectorAll('.trellis-eq-preset input')].every(input=>input.disabled));
    clickButton(h.document, 'Back to inventory');
    openPlanningSettings(h.document, 'taskTypes');
    assert.equal(fieldInput(h.document, 'Name').disabled, true); // CHANGE
    const search = h.document.querySelector('[aria-label="Search task types or categories"]'); assert.equal(search.disabled, false); typeValue(h.document, search, 'prun'); // CHANGE
    assert.equal(h.document.querySelector('.trellis-eq-task-choice').disabled, false); // CHANGE
    for (const label of ['Save', 'Import…', 'Add missing built-in tools and task types', 'Add task type']) assert.equal([...h.document.querySelectorAll('button')].find(button => button.textContent === label).disabled, true); // CHANGE
    openPlanningSettings(h.document, 'efficiency'); const edit = [...h.document.querySelectorAll('button')].find(button => button.textContent === 'Edit tool time rules'); assert.equal(edit.disabled, false); edit.click(); assert.equal(fieldInput(h.document, 'Name').disabled, true); // CHANGE
    assert.equal(JSON.stringify(snapshot), baseline); clickButton(h.document, 'Cancel'); assert.equal(h.document.querySelector('.trellis-eq-dialog'), null); // CHANGE
}); // CHANGE

test('failed detached saves retain task form values, including blank rates', async t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); seedPlanningType(h, { allowedQuantityBases: ['plants', 'beds'] }); // CHANGE
    const snapshot = { garden: { gardenId: 'garden' }, canEdit: true, equipment: { items: h.api.readEquipmentInventory(h.moduleCell) }, taskTypes: { items: h.api.readTaskTypeRegistry(h.moduleCell) }, capabilities: { items: h.api.readCapabilityRegistry(h.moduleCell) } }; // CHANGE
    h.context.window.TrellisEquipmentEditor.open(snapshot, async () => { throw new Error('Save unavailable'); }); openPlanningSettings(h.document, 'taskTypes'); // CHANGE
    typeValue(h.document, fieldInput(h.document, 'Name'), 'My pruning'); typeValue(h.document, h.document.querySelector('[data-work-unit="plants"] input[type="number"]'), '4.5'); clickButton(h.document, 'Save & Close'); await flushPromises(); // CHANGE
    assert.ok(h.document.querySelector('.trellis-eq-dialog')); assert.equal(fieldInput(h.document, 'Name').value, 'My pruning'); assert.equal(h.document.querySelector('[data-work-unit="plants"] input[type="number"]').value, '4.5'); assert.equal(h.document.querySelector('[data-work-unit="beds"] input[type="number"]').value, ''); assert.match(h.document.querySelector('.eq-save-error').textContent, /Save unavailable/); // CHANGE
}); // CHANGE

test('task type selection keeps shared Stay, validation failure, Discard and Commit behavior', async t => { // CHANGE
    const h = loadPlugin(), window = h.context.window; t.after(() => window.close()); // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-editing-holds.js'), 'utf8'), { window }); // CHANGE
    let choice = 'stay', decisions = 0; // CHANGE
    const registry = window.TrellisEditingHolds.create({}, { isCollaborative: () => false, status() {}, release: async () => {}, decide: async () => { decisions++; return choice; } }); // CHANGE
    h.graph.__trellisSharing = { registerEditor: config => registry.register(config), transitionEditor: operation => registry.transition(operation) }; // CHANGE
    await h.api.openDialog(h.moduleCell); clickButton(h.document, 'Planning settings'); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    const originalName = fieldInput(h.document, 'Name').value; // CHANGE
    typeValue(h.document, fieldInput(h.document, 'Name'), 'Unfinished task type'); openSection(h.document, 'taskAdvanced'); // CHANGE
    const display = h.document.querySelector('[aria-label="Display time in"]'); display.value = 'hours'; display.dispatchEvent(new window.Event('change', { bubbles: true })); assert.equal(decisions, 0); // CHANGE
    const selectOther = () => [...h.document.querySelectorAll('.trellis-eq-task-choice')].find(button => button.textContent !== originalName && button.textContent !== 'Unfinished task type').click(); // CHANGE
    selectOther(); await new Promise(resolve => setImmediate(resolve)); assert.equal(fieldInput(h.document, 'Name').value, 'Unfinished task type'); // CHANGE
    choice = 'commit'; typeValue(h.document, h.document.querySelector('[data-work-unit] input[type="number"]'), '-1'); selectOther(); await new Promise(resolve => setImmediate(resolve)); assert.equal(fieldInput(h.document, 'Name').value, 'Unfinished task type'); // CHANGE
    choice = 'discard'; selectOther(); await new Promise(resolve => setImmediate(resolve)); assert.notEqual(fieldInput(h.document, 'Name').value, 'Unfinished task type'); assert.equal(h.api.readTaskTypeRegistry(h.moduleCell).some(item => item.name === 'Unfinished task type'), false); // CHANGE
    const selectedName = fieldInput(h.document, 'Name').value; typeValue(h.document, fieldInput(h.document, 'Name'), 'Committed task type'); choice = 'commit'; // CHANGE
    [...h.document.querySelectorAll('.trellis-eq-task-choice')].find(button => button.textContent !== selectedName).click(); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(h.api.readTaskTypeRegistry(h.moduleCell).some(item => item.name === 'Committed task type'), true); assert.deepEqual(Array.from(registry.pinnedTargets()), []); // CHANGE
    clickButton(h.document, 'Add task type'); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(fieldInput(h.document, 'Name').value, 'Custom Task Type'); // CHANGE
    choice = 'discard'; openPlanningSettings(h.document, 'maintenance'); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    openPlanningSettings(h.document, 'taskTypes'); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.notEqual(fieldInput(h.document, 'Name').value, 'Custom Task Type'); // CHANGE
    assert.doesNotMatch(h.document.querySelector('.trellis-eq-registry-list').textContent, /Custom Task Type/); // CHANGE
}); // CHANGE

test('reference-backed planning edits submit through the catalog draft and leave accepted rates intact', async t => { // CHANGE
    const h = loadPlugin(); t.after(() => h.context.window.close()); seedPlanningType(h, { allowedQuantityBases: ['plants', 'beds'] }); // CHANGE
    const accepted = h.api.readTaskTypeRegistry(h.moduleCell); // CHANGE
    h.moduleCell.value.setAttribute('trellis_references_json', '{}'); // CHANGE
    let proposal; // CHANGE
    h.graph.__trellisReferences = { // CHANGE
        isDraftReady: () => true, // CHANGE
        catalog: (_cell, kind) => kind === 'task_type_registry_json' ? { items: JSON.parse(JSON.stringify(accepted)) } : null, // CHANGE
        saveCatalogBatch(cell, payloads) { assert.equal(cell, h.moduleCell); proposal = payloads.task_type_registry_json; return true; } // CHANGE
    }; // CHANGE
    h.api.openDialog(h.moduleCell); openPlanningSettings(h.document, 'taskTypes'); // CHANGE
    typeValue(h.document, h.document.querySelector('[data-work-unit="plants"] input[type="number"]'), '6'); // CHANGE
    clickButton(h.document, 'Save'); await flushPromises(); // CHANGE
    const submitted = proposal.items.find(item => item.id === 'pruning'); // CHANGE
    assert.equal(submitted.baseHoursPerUnit.plants, 0.1); // CHANGE
    assert.equal(Object.hasOwn(submitted.baseHoursPerUnit, 'beds'), false); // CHANGE
    assert.equal(h.api.readTaskTypeRegistry(h.moduleCell).find(item => item.id === 'pruning').baseHoursPerUnit.plants, 0.015); // CHANGE
}); // CHANGE

test('equipment modal contains keyboard focus and restores its opener', () => { // NEW
    const h = loadPlugin(), w = h.context.window, opener = h.document.createElement('button'); h.document.body.append(opener); opener.focus(); h.api.openDialog(h.moduleCell); // NEW
    const overlay = h.document.querySelector('.trellis-eq-overlay'); // NEW
    assert.equal(overlay.getAttribute('role'), 'dialog'); assert.equal(overlay.getAttribute('aria-modal'), 'true'); // NEW
    assert.ok(overlay.contains(h.document.activeElement)); // NEW
    const buttons = [...overlay.querySelectorAll('button')].filter(button => !button.disabled), first = buttons[0], last = buttons.at(-1); // NEW
    last.focus(); const tab = new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); last.dispatchEvent(tab); // NEW
    assert.equal(tab.defaultPrevented, true); assert.equal(h.document.activeElement, first); // NEW
    first.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // NEW
    assert.equal(overlay.isConnected, false); assert.equal(h.document.activeElement, opener); w.close(); // NEW
}); // NEW
