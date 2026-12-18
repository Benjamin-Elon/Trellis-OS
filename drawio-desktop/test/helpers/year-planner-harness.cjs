const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const PLUGIN_PATH = path.join(
    __dirname,
    "..",
    "..",
    "drawio",
    "src",
    "main",
    "webapp",
    "plugins",
    "garden_planner_plugins",
    "Year_Planner.js"
);
const PLUGIN_SOURCE = fs.readFileSync(PLUGIN_PATH, "utf8");

/** Connect the shipped guard while keeping claims and persistence deterministic and in memory. */ // CHANGE
function installEditingHolds(context, graph, settings = {}) { // CHANGE
    const { window } = context, calls = [], statuses = [], editors = []; // CHANGE
    const managed = settings.managed !== false; let holds = [], nextClaim = 0; // CHANGE
    const source = path.resolve(path.dirname(PLUGIN_PATH), '../../js/trellis-editing-holds.js'); // CHANGE
    vm.runInContext(fs.readFileSync(source, 'utf8'), context, { filename: source }); // CHANGE
    const manager = window.TrellisEditingHolds.create({ editor: { graph } }, { // CHANGE
        isCollaborative: () => managed, status: message => statuses.push(message), validate() {}, // CHANGE
        async claim(targets) { // CHANGE
            calls.push({ kind: 'claim', targets: Array.from(targets) }); // CHANGE
            const result = await settings.claim?.(targets) || { ok: true }; // CHANGE
            if (result.ok) { // CHANGE
                holds = targets.map(key => ({ key, sessionId: 'local', claimId: String(++nextClaim), expiresAt: null })); // CHANGE
                manager.update(holds, 'local'); // CHANGE
            } // CHANGE
            return result; // CHANGE
        }, // CHANGE
        async release(targets, releaseOptions) { // CHANGE
            calls.push({ kind: 'release', targets: Array.from(targets) }); // CHANGE
            holds = holds.filter(hold => !targets.includes(hold.key) || releaseOptions?.claims?.get(hold.key) !== hold.claimId || releaseOptions?.shouldRelease?.(hold.key) === false); // CHANGE
            manager.update(holds, 'local'); // CHANGE
        }, // CHANGE
        async lose(targets, reason) { calls.push({ kind: 'lose', reason }); manager.freeze(targets, reason); }, // CHANGE
    }); // CHANGE
    window.Trellis = { sharing: { getInfo: () => ({ managed }), registerEditor(config) { // CHANGE
        const handle = manager.register(config); editors.push({ config, handle }); return handle; // CHANGE
    } } }; // CHANGE
    return { manager, calls, statuses, editors }; // CHANGE
} // CHANGE

/** Minimal mxCell-compatible object used by repository and diagram-reader tests. */
class TestCell {
    constructor(id, attributes = {}) {
        this.id = id;
        this.children = [];
        this.attributes = new Map(Object.entries(attributes).map(([key, value]) => [key, String(value)]));
        this.visible = true;
        this.connectable = true;
    }

    getId() {
        return this.id;
    }

    getAttribute(key) {
        return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    setVisible(value) {
        this.visible = Boolean(value);
    }

    setConnectable(value) {
        this.connectable = Boolean(value);
    }
}

function htmlEntities(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function createCanvasContext(operations) {
    const context = {
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        currentDash: [],
        arc(...args) { operations.push({ method: "arc", args }); },
        beginPath() { operations.push({ method: "beginPath" }); },
        clearRect() { operations.length = 0; },
        fill() { operations.push({ method: "fill", fillStyle: context.fillStyle }); },
        fillRect(...args) { operations.push({ method: "fillRect", args, fillStyle: context.fillStyle }); },
        fillText(text, ...args) { operations.push({ method: "fillText", text: String(text), args, fillStyle: context.fillStyle }); },
        lineTo(...args) { operations.push({ method: "lineTo", args }); },
        moveTo(...args) { operations.push({ method: "moveTo", args }); },
        setLineDash(dash) { context.currentDash = Array.from(dash || []); },
        stroke() { operations.push({ method: "stroke", strokeStyle: context.strokeStyle, lineWidth: context.lineWidth, dash: Array.from(context.currentDash) }); }
    };
    return context;
}

/**
 * Loads the production plugin into jsdom with deterministic graph and database adapters.
 * The returned helpers drive actual DOM events while keeping all persistence in memory.
 */
function createYearPlannerHarness(options = {}) {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "http://localhost/"
    });
    const { window } = dom;
    const { document } = window;
    const root = new TestCell("root");
    const moduleCell = new TestCell("module", { label: "Test Garden" });
    moduleCell.parent = root; // CHANGE
    root.children.push(moduleCell);
    const cells = new Map([[root.id, root], [moduleCell.id, moduleCell]]);
    const graphListeners = new Map();
    const confirmations = [];
    const selectionLog = []; // CHANGE
    const scrollLog = []; // CHANGE

    window.__USL_YEAR_PLANNER_TEST_HOOK__ = true;
    window.HTMLCanvasElement.prototype.getContext = function getContext() {
        if (!this.__canvasOperations) this.__canvasOperations = [];
        if (!this.__canvasContext) this.__canvasContext = createCanvasContext(this.__canvasOperations);
        return this.__canvasContext;
    };
    window.URL.createObjectURL = () => "blob:test";
    window.URL.revokeObjectURL = () => {};

    const model = {
        beginUpdate() {},
        endUpdate() {},
        getRoot: () => root,
        getCell: id => cells.get(String(id)) || null,
        getChildCount: cell => cell.children.length,
        getChildAt: (cell, index) => cell.children[index]
    };
    const graph = {
        getModel: () => model,
        getDefaultParent: () => root,
        insertVertex(parent, id, value) {
            const cell = new TestCell(id || `cell_${cells.size}`);
            cell.value = value;
            if (value && value.attributes) {
                for (const attribute of Array.from(value.attributes)) cell.attributes.set(attribute.name, attribute.value);
            }
            parent.children.push(cell);
            cells.set(cell.id, cell);
            return cell;
        },
        setSelectionCell(cell) { selectionLog.push(cell); }, // CHANGE
        scrollCellToVisible(cell, center) { scrollLog.push({ cell, center }); }, // CHANGE
        setAttributeForCell(cell, key, value) {
            if (value == null) cell.attributes.delete(key);
            else cell.attributes.set(key, String(value));
        },
        refresh() {},
        addListener(eventName, handler) {
            const handlers = graphListeners.get(eventName) || [];
            handlers.push(handler);
            graphListeners.set(eventName, handlers);
        },
        removeListener(handler) {
            for (const [eventName, handlers] of graphListeners) {
                graphListeners.set(eventName, handlers.filter(candidate => candidate !== handler));
            }
        },
        fireEvent(event) {
            for (const handler of (graphListeners.get(event.name) || [])) handler(graph, event);
        }
    };

    class TestMxEventObject {
        constructor(name, ...properties) {
            this.name = name;
            this.properties = new Map();
            for (let index = 0; index < properties.length; index += 2) {
                this.properties.set(properties[index], properties[index + 1]);
            }
        }

        getProperty(key) {
            return this.properties.get(key);
        }
    }

    const plannerUi = { editor: { graph }, currentPage: { getId: () => 'fixture-page' } }; // NEW
    const context = vm.createContext({
        Blob: window.Blob,
        CustomEvent: window.CustomEvent,
        Date,
        Event: window.Event,
        JSON,
        Map,
        Math,
        MouseEvent: window.MouseEvent,
        Number,
        Object,
        Option: window.Option,
        Promise,
        Set,
        String,
        URL: window.URL,
        clearTimeout,
        confirm(message) {
            confirmations.push(String(message));
            return options.confirmResult !== false;
        },
        console,
        document,
        mxEventObject: TestMxEventObject,
        mxUtils: { htmlEntities },
        prompt() {
            throw new Error("Native prompt must not be used by the Year Planner.");
        },
        setTimeout,
        window,
        Draw: {
            loadPlugin(callback) {
                callback(plannerUi);
            }
        }
    });

    const editing = options.editingHolds ? installEditingHolds(context, graph, options.editingHolds) : null; // CHANGE: opt in to real navigation and claim lifecycles.
    window.Trellis ||= {}; window.Trellis.users = { getCurrentUser: () => ({ id: 'fixture-member', portableIdentityId: 'fixture-identity' }), getDiagramKey: () => 'fixture-document' }; // NEW
    vm.runInContext(fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), 'Trellis_Allocation_Core.js'), 'utf8'), context); // NEW
    vm.runInContext(require('./fixture-source.cjs').pluginRuntime(), context);
    vm.runInContext(fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), 'Trellis_Planner_Core.js'), 'utf8'), context); // NEW
    vm.runInContext(fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), '../../js/trellis-personal-preferences.js'), 'utf8'), context); // NEW
    vm.runInContext(fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), '../../js/trellis-popup.js'), 'utf8'), context); // NEW
    vm.runInContext(PLUGIN_SOURCE, context, { filename: PLUGIN_PATH });
    if (options.allocate) { // CHANGE: integration tests drive the real Allocate/Year Plan event transition in one window.
        graph.container = document.createElement('div'); document.body.appendChild(graph.container); // CHANGE
        const allocatePath = path.join(path.dirname(PLUGIN_PATH), 'Allocate_Planner.js'); // CHANGE
        vm.runInContext(fs.readFileSync(allocatePath, 'utf8'), context, { filename: allocatePath }); // CHANGE
    } // CHANGE
    const api = window.__uslYearPlannerTestApi;
    const closeWindow = window.close.bind(window); window.close = () => { api.SessionController.close(); closeWindow(); }; // CHANGE: pending native reads must see a closed session before jsdom disposes its document.
    const plants = options.plants || [{
        plant_id: 1,
        plant_name: "Tomato",
        yield_per_plant_kg: 1,
        default_planting_method: "direct_sow.field",
        default_planting_method_category: "direct_sow",
        annual: 1,
        biennial: 0,
        perennial: 0
    }];

    graph.__trellisReferences = { // CHANGE: modal fixtures supply a garden-scoped read projection.
        consumerCell(garden, manifestId) { return { parent: garden, getAttribute: key => key === 'trellis_reference_pin' ? manifestId : null }; }, // CHANGE
        sqlContext(cell) { // CHANGE
            return { garden: moduleCell, manifestId: cell?.getAttribute?.('trellis_reference_pin') || 'fixture-reference', filterRows: (_table, rows) => rows, release: async () => {}, bridge: { // CHANGE
                open: async () => ({ dbId: 'native-view' }), close: async () => ({}), // CHANGE
                async query(_id, sql, params = []) { // CHANGE
                    let rows = []; // CHANGE
                    if (/FROM Plants/i.test(sql)) rows = options.getPlantsBasicCached ? await options.getPlantsBasicCached() : plants; // CHANGE
                    else if (/FROM PlantVarieties/i.test(sql)) rows = typeof options.varietiesByPlantId === 'function' ? await options.varietiesByPlantId(String(params[0])) : options.varietiesByPlantId ? options.varietiesByPlantId[String(params[0])] || [] : options.varieties || []; // CHANGE
                    else if (/FROM PlantingMethods/i.test(sql)) rows = options.methods || [{ method_id: 'direct_sow.field', method_name: 'Direct sow', method_category_id: 'direct_sow' }]; // CHANGE
                    else if (/FROM PlantNutritionMappings/i.test(sql)) rows = options.nutritionByPlantIds?.mappings || []; // CHANGE
                    else if (/FROM PlantNutritionValues/i.test(sql)) rows = options.nutritionByPlantIds?.values || []; // CHANGE
                    else if (/FROM NutritionRequirements/i.test(sql)) rows = options.nutritionRequirements?.requirements || []; // CHANGE
                    return { rows }; // CHANGE
                } // CHANGE
            } }; // CHANGE
        } // CHANGE
    }; // CHANGE

    function addCell(parent, cell) {
        cell.parent = parent; // CHANGE
        parent.children.push(cell);
        cells.set(cell.id, cell);
        return cell;
    }

    async function settle(delayMs = 0) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
        await Promise.resolve();
    }

    async function openModal(year = 2026) {
        const session = api.YearPlanModalController.open(moduleCell, year);
        await settle();
        return session;
    }

    function findButton(label) {
        return Array.from(document.querySelectorAll("button"))
            .find(button => button.textContent.trim() === label) || null;
    }

    function setControlValue(control, value, eventType = "input") {
        control.value = String(value);
        control.dispatchEvent(new window.Event(eventType, { bubbles: true }));
    }

    return {
        api,
        addCell,
        confirmations,
        document,
        dom,
        editing, // CHANGE
        findButton,
        graph,
        moduleCell,
        openModal,
        root,
        scrollLog, // CHANGE
        selectionLog, // CHANGE
        setControlValue,
        settle,
        TestCell,
        window
    };
}

/** Creates a valid crop suitable for modal interaction tests. */
function makePlanCrop(overrides = {}) {
    return {
        id: "crop_1",
        plantId: "1",
        plant: "Tomato",
        varietyId: null,
        variety: "",
        method: "direct_sow.field",
        methodCategoryId: "direct_sow",
        harvestStart: "2026-06-01",
        harvestEnd: "2026-09-30",
        useActualHarvest: false,
        syncharvest: false,
        shelfLifeDays: 0,
        baseKgPerPlant: 1,
        kgPerPlant: 1,
        kgPerPlantMode: "auto",
        actualPlants: 0,
        germRate: 0.8,
        packages: [{ unit: "kg", baseType: "kg", baseQty: 1, price: null }],
        ...overrides
    };
}

module.exports = {
    createYearPlannerHarness,
    makePlanCrop,
    PLUGIN_PATH,
    PLUGIN_SOURCE,
    TestCell
};
