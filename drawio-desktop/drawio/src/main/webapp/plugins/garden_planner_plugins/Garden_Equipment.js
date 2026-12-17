/**
 * Trellis plugin: Garden Equipment
 *
 * Purpose
 * - Stores garden equipment inventory on a Trellis garden module.
 * - Stores task type and capability registries used by Scheduler/Workload plugins.
 * - Checks scheduler tasks for missing required equipment and optional equipment opportunities.
 * - Exposes a small public API at graph.__trellisEquipment for other Trellis plugins.
 *
 * MVP Scope
 * - Standalone menu/dialog entry point.
 * - Equipment inventory editor.
 * - Task type registry editor.
 * - Capability registry editor.
 * - Equipment warnings scanner.
 * - Simple task hour estimation helper.
 *
 * Expected Trellis conventions
 * - Garden modules are mxCells with garden_module="1" or trellis_garden_module="1".
 * - Scheduler task cells may store task_type_id, task_quantity_basis, task_quantity_value,
 *   task_complexity, and task_equipment_ids as XML attributes.
 */
Draw.loadPlugin(function (ui) {
    const graph = ui && ui.editor && ui.editor.graph;
    if (!graph || graph.__trellisEquipmentInstalled) return;
    graph.__trellisEquipmentInstalled = true;

    const model = graph.getModel && graph.getModel();
    if (!model) return;

    const equipmentModalDisposers = new Set(), destroyEquipmentGraph = graph.destroy; // CHANGE
    const disposeEquipmentModals = () => { for (const dispose of [...equipmentModalDisposers]) dispose({ ownerDisposed: true }); }; // CHANGE
    graph.destroy = function () { disposeEquipmentModals(); return destroyEquipmentGraph?.apply(this, arguments); }; // CHANGE
    (ui.destroyFunctions ||= []).push(disposeEquipmentModals); // CHANGE

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    const PLUGIN_VERSION = 1;
    const STYLE_ID = "trellis-garden-equipment-style";
    const ACTION_ID = "trellisGardenEquipment";
    const TRELLIS_DIALOG_Z = 2000000000;

    function applyEquipmentButtonStyle(button, variant, options) {
        if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === "function") {
            window.Trellis.ui.applyButtonStyle(button, variant, options);
        } else if (button) {
            const normalized = variant || "neutral"; // CHANGE
            const activeOpen = normalized === "open" && options && options.active === true; // NEW
            const style = { open: ["#2563eb", activeOpen ? "#1e3a8a" : "#1d4ed8", activeOpen ? "#eff6ff" : "#fff"], add: ["#188038", "#166534", "#fff"], close: ["#b91c1c", "#b91c1c", "#fff"], danger: ["#b91c1c", "#fff", "#b91c1c"], neutral: ["#6b7280", "#111827", "#fff"] }[normalized] || ["#6b7280", "#111827", "#fff"]; // NEW
            button.setAttribute("data-trellis-button-variant", normalized); // CHANGE
            button.style.border = "1px solid " + style[0]; // NEW
            button.style.color = style[1]; // NEW
            button.style.background = style[2]; // NEW
            if (activeOpen) button.style.fontWeight = "700"; // NEW
        }
        return button;
    }

    const ATTRS = {
        EQUIPMENT_INVENTORY_JSON: "equipment_inventory_json",
        TASK_TYPE_REGISTRY_JSON: "task_type_registry_json",
        CAPABILITY_REGISTRY_JSON: "equipment_capability_registry_json",
        WORKLOAD_MODEL_JSON: "workload_model_json"
    };

    const TASK_ATTRS = {
        TASK_TYPE_ID: "task_type_id",
        TASK_QUANTITY_BASIS: "task_quantity_basis",
        TASK_QUANTITY_VALUE: "task_quantity_value",
        TASK_COMPLEXITY: "task_complexity",
        TASK_EQUIPMENT_IDS: "task_equipment_ids",
        TASK_PLANNING_OVERRIDE: "task_planning_override_json", // NEW: occurrence choices survive scheduler regeneration.
        TASK_ESTIMATED_HOURS: "task_estimated_hours"
    };

    const EVENTS = {
        EQUIPMENT_CHANGED: "trellisEquipmentChanged",
        TASK_TYPES_CHANGED: "trellisTaskTypesChanged",
        CAPABILITIES_CHANGED: "trellisEquipmentCapabilitiesChanged",
        WORKLOAD_ASSUMPTIONS_CHANGED: "trellisWorkloadAssumptionsChanged"
    };

    const EQUIPMENT_STATUSES = [
        "owned",
        "rented",
        "borrowed",
        "unavailable",
        "wishlist",
        "needs_repair"
    ];

    const AVAILABLE_STATUSES = new Set(["owned", "rented", "borrowed"]);

    const EQUIPMENT_CATEGORIES = [
        "hand_tool",
        "pruning",
        "sowing",
        "hauling",
        "digging",
        "irrigation",
        "soil_amendments",
        "harvesting",
        "maintenance",
        "tillage",
        "storage",
        "automation",
        "safety",
        "other"
    ];

    const SKILL_LEVELS = ["none", "basic", "intermediate", "advanced", "specialist"];

    const QUANTITY_BASES = [
        "plants",
        "m2",
        "row_meters",
        "beds",
        "harvest_kg",
        "tasks",
        "irrigation_zones"
    ];

    const EFFECT_TYPES = ["hours_multiplier"];
    const COMPLEXITY_KEYS = ["simple", "normal", "difficult", "restoration"];
    const FIELD_TOOLTIPS = {
        "Purchase Cost ($)": "Original purchase price for reference; it is not included in the yearly replacement reserve.",
        "Rental Cost / Day ($)": "Daily rental price for rented equipment; it is not included in the yearly replacement reserve.",
        "Replacement Cost ($)": "Gross future cost to replace this item; used in yearly replacement reserve estimates.",
        "Expected Lifespan (years)": "Expected service life in whole years. Replacement reserve is zero when this is zero.",
        "Purchase Date": "Optional purchase date used to calculate the replacement date.",
        "Override Replacement Date": "Enable this to manually set replacement date instead of calculating it from purchase date and lifespan.",
        "Replacement Date": "Calculated from purchase date and lifespan unless override is enabled.",
        "Maintenance Basis": "How recurring maintenance is scheduled for this item.",
        "Maintenance Every": "Frequency interval for the selected maintenance basis.",
        "Maintenance Time (hours)": "Labor required each maintenance interval.",
        "Maintenance Cost ($)": "Recurring maintenance cost each interval; separate from replacement reserve.",
        "ID": "Stable internal ID used by saved equipment links and cross-plugin references."
    };
    const ROW_FIELD_TOOLTIPS = {
        "Task Type": "Task type this efficiency rule applies to.",
        "Type": "Efficiency effect type. Equipment currently supports hours multipliers.",
        "Multiplier": "Task hours multiplier. Values below 1 reduce estimated hours; values above 1 increase them.",
        "Minimum": "Minimum task scale before this efficiency rule applies.",
        "Unit": "Quantity unit for the minimum scale.",
        "Stack": "Allow this effect to stack with the best non-stackable equipment effect.",
        "Maximum Scale": "Optional maximum task scale for this rule. Leave zero for no maximum.",
        "Max Unit": "Quantity unit for the maximum scale.",
        "Key": "Quantity basis key for this task type.",
        "Value": "Hours value for this quantity basis."
    };

    const DEFAULT_CAPABILITIES = [
        cap("pruning_hand", "Hand Pruning", "pruning", "Cutting and pruning small stems, vines, herbs, and vegetables."),
        cap("pruning_woody", "Woody Pruning", "pruning", "Cutting woody stems or larger perennial growth."),
        cap("direct_sowing_hand", "Hand Direct Sowing", "sowing", "Direct sowing seeds by hand."),
        cap("direct_sowing_precision", "Precision Direct Sowing", "sowing", "Faster or more consistent direct sowing with a seeder or template."),
        cap("seedling_tray_starting", "Seedling Tray Starting", "propagation", "Starting seeds in trays, blocks, or modules."),
        cap("bulk_material_hauling", "Bulk Material Hauling", "hauling", "Moving compost, mulch, soil, harvest bins, or other heavy materials."),
        cap("compost_spreading", "Compost Spreading", "soil_amendments", "Applying compost or amendments across beds."),
        cap("mulch_spreading", "Mulch Spreading", "soil_amendments", "Applying mulch over beds or paths."),
        cap("digging", "Digging", "bed_prep", "Digging holes, trenches, and small bed-prep areas."),
        cap("soil_tilling", "Soil Tilling", "bed_prep", "Broad area soil turning or tillage."),
        cap("broadforking", "Broadforking", "bed_prep", "Loosening compacted soil without inversion."),
        cap("weeding_hand", "Hand Weeding", "maintenance", "Removing weeds manually or with small hand tools."),
        cap("weeding_precision", "Precision Weeding", "maintenance", "Close weeding around crop rows or dense plantings."),
        cap("weed_control_power", "Powered Weed Control", "maintenance", "Using powered tools for weed or edge control."),
        cap("irrigation_manual", "Manual Irrigation", "irrigation", "Watering manually with hose, can, or wand."),
        cap("irrigation_drip", "Drip Irrigation", "irrigation", "Maintaining or using drip irrigation lines."),
        cap("irrigation_timer", "Irrigation Timer", "irrigation", "Reducing recurring watering labor through automated timing."),
        cap("irrigation_zone_control", "Irrigation Zone Control", "irrigation", "Managing multiple watering zones."),
        cap("harvest_cutting", "Harvest Cutting", "harvesting", "Cutting greens, herbs, flowers, or fruiting crops."),
        cap("harvest_transport", "Harvest Transport", "harvesting", "Moving harvested crops from beds to wash/pack/storage."),
        cap("trellising", "Trellising", "crop_care", "Installing or maintaining supports, stakes, cages, or string systems."),
        cap("cleanup_debris", "Debris Cleanup", "maintenance", "Cleaning leaves, trimmings, plant debris, or spent crops.")
    ];

    // Work categories are independent of physical tool classifications.
    const WORK_CATEGORIES = new Map([
        ['bed_prep', 'Soil & bed preparation'], ['soil_amendments', 'Compost & amendments'],
        ['propagation', 'Propagation'], ['planting', 'Planting'], ['irrigation', 'Irrigation'],
        ['crop_care', 'Crop care'], ['protection', 'Crop protection'], ['harvesting', 'Harvesting'],
        ['post_harvest', 'Post-harvest'], ['maintenance', 'Site & equipment maintenance'], ['general', 'General']
    ]);

    // Minutes of active labor per default unit. Keep unestimated alternatives blank.
    function work(id, name, category, unit, minutes, notes = '') {
        return taskType({ id, name, category, defaultQuantityBasis: unit,
            allowedQuantityBases: uniqueStrings([unit, 'tasks']),
            baseHoursPerUnit: { [unit]: minutes / 60 }, notes });
    }

    const PACKING_SOURCE = 'Weil et al. (2017), Table 6, hand packing 30 CSA boxes per person-hour. One task is one box.';

    const DEFAULT_TASK_TYPES = [
        work('soil_testing', 'Soil testing', 'bed_prep', 'tasks', 20),
        work('aeration', 'Soil aeration', 'bed_prep', 'm2', 3),
        work('cultivation', 'Cultivation', 'bed_prep', 'm2', 4),
        work('hilling', 'Hilling', 'bed_prep', 'row_meters', 3),
        work('compost_turning', 'Compost turning', 'soil_amendments', 'tasks', 25),
        work('fertilizing', 'Fertilizing', 'soil_amendments', 'm2', 2),
        work('tray_preparation', 'Tray preparation', 'propagation', 'tasks', 6, 'One task per tray.'),
        work('rooting_cuttings', 'Rooting cuttings', 'propagation', 'plants', 2),
        work('potting_up', 'Potting up', 'propagation', 'plants', 2),
        work('seedling_inspection', 'Seedling inspection', 'propagation', 'tasks', 5),
        work('bulb_planting', 'Bulb and tuber planting', 'planting', 'plants', 1.5),
        work('irrigation_inspection', 'Irrigation inspection', 'irrigation', 'irrigation_zones', 10),
        work('irrigation_maintenance', 'Irrigation maintenance', 'irrigation', 'irrigation_zones', 25),
        work('training', 'Plant training', 'crop_care', 'plants', 3),
        work('growth_inspection', 'Growth inspection', 'crop_care', 'tasks', 8),
        work('establishment_inspection', 'Establishment inspection', 'crop_care', 'tasks', 10),
        work('seasonal_inspection', 'Seasonal inspection', 'crop_care', 'tasks', 15),
        work('pest_scouting', 'Pest scouting', 'protection', 'beds', 8),
        work('disease_inspection', 'Disease inspection', 'protection', 'beds', 8),
        work('cover_installation', 'Installing covers', 'protection', 'beds', 15),
        work('frost_protection', 'Frost protection', 'protection', 'beds', 12),
        work('harvest_transport', 'Harvest transport', 'harvesting', 'tasks', 10),
        work('washing', 'Produce washing', 'post_harvest', 'harvest_kg', 2),
        work('sorting', 'Sorting and grading', 'post_harvest', 'harvest_kg', 2),
        work('weighing', 'Weighing', 'post_harvest', 'tasks', 1),
        work('packing', 'Packing produce', 'post_harvest', 'harvest_kg', 2),
        work('csa_packing', 'Packing a CSA box', 'post_harvest', 'tasks', 2, PACKING_SOURCE),
        work('curing', 'Curing inspection', 'post_harvest', 'tasks', 10),
        work('storage_inspection', 'Storage inspection', 'post_harvest', 'tasks', 10),
        work('mowing', 'Mowing', 'maintenance', 'm2', 0.4),
        work('path_care', 'Path maintenance', 'maintenance', 'row_meters', 3),
        work('tool_cleaning', 'Tool cleaning', 'maintenance', 'tasks', 5),
        work('tool_maintenance', 'Tool maintenance', 'maintenance', 'tasks', 15),
        taskType({
            id: "general",
            name: "General Task",
            category: "general",
            defaultQuantityBasis: "tasks",
            allowedQuantityBases: ["tasks"],
            baseHoursPerUnit: { tasks: 0.5 },
            requiredCapabilities: [],
            optionalCapabilities: [],
            recommendedCapabilities: [],
            defaultSetupTimeHours: 0,
            defaultCleanupTimeHours: 0
        }),
        taskType({
            id: "direct_sowing",
            name: "Direct Sowing",
            category: "planting",
            defaultQuantityBasis: "row_meters",
            allowedQuantityBases: ["row_meters", "m2", "beds", "tasks"],
            baseHoursPerUnit: { row_meters: 0.08, m2: 0.12, beds: 0.35, tasks: 0.5 },
            requiredCapabilities: ["direct_sowing_hand"],
            optionalCapabilities: ["direct_sowing_precision"],
            recommendedCapabilities: ["direct_sowing_precision"],
            defaultSetupTimeHours: 0.05,
            defaultCleanupTimeHours: 0.05
        }),
        taskType({
            id: "transplanting",
            name: "Transplanting",
            category: "planting",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "m2", "beds", "tasks"],
            baseHoursPerUnit: { plants: 0.04, m2: 0.18, beds: 0.5, tasks: 0.5 },
            requiredCapabilities: ["digging"],
            optionalCapabilities: ["bulk_material_hauling"],
            recommendedCapabilities: ["bulk_material_hauling"],
            defaultSetupTimeHours: 0.08,
            defaultCleanupTimeHours: 0.08
        }),
        taskType({
            id: "watering",
            name: "Watering",
            category: "irrigation",
            defaultQuantityBasis: "m2",
            allowedQuantityBases: ["m2", "beds", "irrigation_zones", "tasks"],
            baseHoursPerUnit: { m2: 0.04, beds: 0.25, irrigation_zones: 0.2, tasks: 0.25 },
            requiredCapabilities: ["irrigation_manual"],
            optionalCapabilities: ["irrigation_timer", "irrigation_drip", "irrigation_zone_control"],
            recommendedCapabilities: ["irrigation_timer"],
            defaultSetupTimeHours: 0.03,
            defaultCleanupTimeHours: 0.03
        }),
        taskType({
            id: "harvesting",
            name: "Harvesting",
            category: "harvesting",
            defaultQuantityBasis: "harvest_kg",
            allowedQuantityBases: ["harvest_kg", "plants", "m2", "beds", "tasks"],
            baseHoursPerUnit: { harvest_kg: 0.18, plants: 0.03, m2: 0.10, beds: 0.4, tasks: 0.5 },
            requiredCapabilities: [],
            optionalCapabilities: ["harvest_cutting", "harvest_transport", "bulk_material_hauling"],
            recommendedCapabilities: ["harvest_transport"],
            defaultSetupTimeHours: 0.05,
            defaultCleanupTimeHours: 0.12
        }),
        taskType({
            id: "pruning",
            name: "Pruning",
            category: "crop_care",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "m2", "beds", "tasks"],
            baseHoursPerUnit: { plants: 0.08, m2: 0.12, beds: 0.5, tasks: 0.5 },
            requiredCapabilities: ["pruning_hand"],
            optionalCapabilities: ["pruning_woody"],
            recommendedCapabilities: ["pruning_woody"],
            defaultSetupTimeHours: 0.05,
            defaultCleanupTimeHours: 0.08
        }),
        taskType({
            id: "trellising",
            name: "Trellising",
            category: "crop_care",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "row_meters", "beds", "tasks"],
            baseHoursPerUnit: { plants: 0.10, row_meters: 0.18, beds: 0.65, tasks: 0.75 },
            requiredCapabilities: ["trellising"],
            optionalCapabilities: ["bulk_material_hauling"],
            recommendedCapabilities: ["bulk_material_hauling"],
            defaultSetupTimeHours: 0.15,
            defaultCleanupTimeHours: 0.10
        }),
        taskType({
            id: "hardening_off",
            name: "Hardening Off",
            category: "propagation",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "tasks"],
            baseHoursPerUnit: { plants: 0.02, tasks: 0.25 },
            requiredCapabilities: [],
            optionalCapabilities: ["seedling_tray_starting", "bulk_material_hauling"],
            recommendedCapabilities: [],
            defaultSetupTimeHours: 0.03,
            defaultCleanupTimeHours: 0.03
        }),
        taskType({
            id: "thinning_check",
            name: "Thinning Check",
            category: "crop_care",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "row_meters", "beds", "tasks"],
            baseHoursPerUnit: { plants: 0.015, row_meters: 0.05, beds: 0.25, tasks: 0.25 },
            requiredCapabilities: [],
            optionalCapabilities: ["weeding_hand", "weeding_precision"],
            recommendedCapabilities: [],
            defaultSetupTimeHours: 0.02,
            defaultCleanupTimeHours: 0.03
        }),
        taskType({
            id: "bed_preparation",
            name: "Bed Preparation",
            category: "bed_prep",
            defaultQuantityBasis: "m2",
            allowedQuantityBases: ["m2", "beds", "tasks"],
            baseHoursPerUnit: { m2: 0.18, beds: 0.75, tasks: 0.75 },
            requiredCapabilities: ["digging"],
            optionalCapabilities: ["broadforking", "soil_tilling", "bulk_material_hauling"],
            recommendedCapabilities: ["broadforking"],
            defaultSetupTimeHours: 0.10,
            defaultCleanupTimeHours: 0.10
        }),
        taskType({
            id: "compost_application",
            name: "Compost Application",
            category: "soil_amendments",
            defaultQuantityBasis: "m2",
            allowedQuantityBases: ["m2", "beds", "tasks"],
            baseHoursPerUnit: { m2: 0.14, beds: 0.6, tasks: 0.75 },
            requiredCapabilities: [],
            optionalCapabilities: ["bulk_material_hauling", "compost_spreading"],
            recommendedCapabilities: ["bulk_material_hauling"],
            defaultSetupTimeHours: 0.10,
            defaultCleanupTimeHours: 0.12
        }),
        taskType({
            id: "mulching",
            name: "Mulching",
            category: "soil_amendments",
            defaultQuantityBasis: "m2",
            allowedQuantityBases: ["m2", "beds", "tasks"],
            baseHoursPerUnit: { m2: 0.12, beds: 0.55, tasks: 0.75 },
            requiredCapabilities: [],
            optionalCapabilities: ["bulk_material_hauling", "mulch_spreading"],
            recommendedCapabilities: ["bulk_material_hauling"],
            defaultSetupTimeHours: 0.10,
            defaultCleanupTimeHours: 0.12
        }),
        taskType({
            id: "weeding",
            name: "Weeding",
            category: "crop_care",
            defaultQuantityBasis: "m2",
            allowedQuantityBases: ["m2", "beds", "row_meters", "tasks"],
            baseHoursPerUnit: { m2: 0.10, beds: 0.45, row_meters: 0.07, tasks: 0.5 },
            requiredCapabilities: ["weeding_hand"],
            optionalCapabilities: ["weeding_precision", "weed_control_power"],
            recommendedCapabilities: ["weeding_precision"],
            defaultSetupTimeHours: 0.04,
            defaultCleanupTimeHours: 0.08
        }),
        taskType({
            id: "seed_starting",
            name: "Seed Starting",
            category: "propagation",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "tasks"],
            baseHoursPerUnit: { plants: 0.025, tasks: 0.5 },
            requiredCapabilities: ["seedling_tray_starting"],
            optionalCapabilities: [],
            recommendedCapabilities: [],
            defaultSetupTimeHours: 0.12,
            defaultCleanupTimeHours: 0.12
        }),
        taskType({
            id: "seedling_starting",
            name: "Seedling Starting",
            category: "propagation",
            defaultQuantityBasis: "plants",
            allowedQuantityBases: ["plants", "tasks"],
            baseHoursPerUnit: { plants: 0.025, tasks: 0.5 },
            requiredCapabilities: ["seedling_tray_starting"],
            optionalCapabilities: [],
            recommendedCapabilities: [],
            defaultSetupTimeHours: 0.12,
            defaultCleanupTimeHours: 0.12
        }),
        taskType({
            id: "irrigation_setup",
            name: "Irrigation Setup",
            category: "irrigation",
            defaultQuantityBasis: "irrigation_zones",
            allowedQuantityBases: ["irrigation_zones", "beds", "tasks"],
            baseHoursPerUnit: { irrigation_zones: 0.75, beds: 0.5, tasks: 1.0 },
            requiredCapabilities: ["irrigation_drip"],
            optionalCapabilities: ["irrigation_timer", "irrigation_zone_control"],
            recommendedCapabilities: ["irrigation_timer"],
            defaultSetupTimeHours: 0.25,
            defaultCleanupTimeHours: 0.15
        }),
        taskType({
            id: "cleanup",
            name: "Garden Cleanup",
            category: "maintenance",
            defaultQuantityBasis: "beds",
            allowedQuantityBases: ["beds", "m2", "tasks"],
            baseHoursPerUnit: { beds: 0.4, m2: 0.08, tasks: 0.5 },
            requiredCapabilities: [],
            optionalCapabilities: ["cleanup_debris", "bulk_material_hauling"],
            recommendedCapabilities: ["cleanup_debris"],
            defaultSetupTimeHours: 0.05,
            defaultCleanupTimeHours: 0.10
        })
    ];

    const DEFAULT_EQUIPMENT = [
        equipment({
            id: "eq_wheelbarrow",
            name: "Wheelbarrow",
            category: "hauling",
            status: "owned",
            purchaseCost: 120,
            expectedLifespanYears: 10,
            purchaseDate: "",
            setupTimeHours: 0.05,
            cleanupTimeHours: 0.05,
            capabilities: ["bulk_material_hauling", "harvest_transport"],
            relevantTaskTypes: ["compost_application", "mulching", "harvesting", "cleanup"],
            efficiencyEffects: [effect("compost_application", "hours_multiplier", 0.6, "m2", 1), effect("mulching", "hours_multiplier", 0.65, "m2", 1)],
            storageNotes: "",
            notes: "Standard single-wheel wheelbarrow. Best on level or gently sloped paths."
        }),
        equipment({
            id: "eq_bypass_pruners",
            name: "Bypass Pruners",
            category: "pruning",
            status: "owned",
            purchaseCost: 45,
            expectedLifespanYears: 8,
            setupTimeHours: 0.03,
            cleanupTimeHours: 0.05,
            capabilities: ["pruning_hand", "harvest_cutting"],
            relevantTaskTypes: ["pruning", "harvesting"],
            efficiencyEffects: [effect("pruning", "hours_multiplier", 0.9, "plants", 1)]
        }),
        equipment({
            id: "eq_shovel_round_point",
            name: "Shovel (Round Point)",
            category: "digging",
            status: "owned",
            purchaseCost: 35,
            expectedLifespanYears: 8,
            setupTimeHours: 0.03,
            cleanupTimeHours: 0.05,
            capabilities: ["digging"],
            relevantTaskTypes: ["transplanting", "bed_preparation", "irrigation_setup"]
        }),
        equipment({
            id: "eq_drip_timer",
            name: "Drip Irrigation Timer",
            category: "irrigation",
            status: "wishlist",
            purchaseCost: 65,
            expectedLifespanYears: 5,
            setupTimeHours: 0.2,
            cleanupTimeHours: 0.05,
            capabilities: ["irrigation_timer", "irrigation_zone_control"],
            relevantTaskTypes: ["watering", "irrigation_setup"],
            efficiencyEffects: [effect("watering", "frequency_multiplier", 0.35, "m2", 1)]
        })
    ];

    // The offline illustration manifest and presets share a key. Inventory copies have independent IDs.
    function preset(key, name, category, jobs, setupMinutes, cleanupMinutes, aliases, notes, rule) {
        const id = 'eq_' + key;
        const starter = DEFAULT_EQUIPMENT.find(item => item.id === id);
        const powered = ['rotary_tiller', 'trimmer', 'mower'].includes(key);
        const shared = ['trellis_kit', 'row_cover', 'packing_bench', 'grading_table', 'insect_net'].includes(key);
        return equipment({
            id, presetId: id, illustrationId: key, name, category, aliases, notes,
            status: 'wishlist', acquisitionMode: 'wishlist', taskTypeLinksVersion: 1,
            relevantTaskTypes: jobs.split(' '), crewSizeMax: shared ? 2 : 1,
            skillLevelRequired: powered ? 'intermediate' : 'basic',
            expectedLifespanYears: starter?.expectedLifespanYears || 0,
            purchaseCost: starter?.purchaseCost || 0,
            setupTimeHours: starter?.setupTimeHours ?? setupMinutes / 60,
            cleanupTimeHours: starter?.cleanupTimeHours ?? cleanupMinutes / 60,
            efficiencyEffects: starter ? clone(starter.efficiencyEffects) : rule ? [rule] : []
        });
    }

    const EQUIPMENT_PRESETS = [
        preset("soil_test", "Soil testing kit", "hand_tool", "soil_testing", 5, 5, "pH nutrients", "Compare soil samples before choosing amendments. Keep the kit dry."),
        preset("soil_probe", "Soil probe", "hand_tool", "soil_testing aeration", 1, 3, "soil sampler corer", "Collect narrow cores at a consistent depth. Clean between sampling sites."),
        preset("garden_fork", "Garden fork", "digging", "bed_preparation aeration cultivation", 1, 4, "digging fork spading fork", "Loosen compacted beds and break clods. Brush soil from the tines."),
        preset("broadfork", "Broadfork", "tillage", "aeration bed_preparation", 2, 5, "grelinette", "Loosen a wide strip without turning the soil. Allow space for both handles.", effect("aeration", "hours_multiplier", 0.8, "m2", 5)),
        preset("shovel_round_point", "Shovel (Round Point)", "digging", "bed_preparation transplanting irrigation_setup hilling compost_turning", 2, 3, "spade roundpoint", "Dig planting holes and move loose material. Store with the blade dry."),
        preset("landscape_rake", "Landscape rake", "hand_tool", "bed_preparation compost_application mulching path_care", 1, 3, "soil rake leveling levelling", "Level seedbeds and distribute loose dressings across open ground."),
        preset("rotary_tiller", "Rotary tiller", "tillage", "bed_preparation cultivation", 12, 15, "rototiller power tiller", "Prepare larger open beds with adequate turning room. Allow time for inspection and cleaning.", effect("cultivation", "hours_multiplier", 0.6, "m2", 25)),
        preset("compost_fork", "Compost fork", "soil_amendments", "compost_turning compost_application mulching", 1, 4, "pitchfork manure fork", "Lift fibrous mulch and turn loose compost. Clear the tines after use."),
        preset("compost_aerator", "Compost aerator", "soil_amendments", "compost_turning", 2, 4, "corkscrew compost turner", "Mix a small compost bin where there is little room for a fork."),
        preset("spreader", "Fertilizer spreader", "soil_amendments", "fertilizing", 6, 8, "broadcast spreader", "Distribute dry granular amendments over broad areas. Empty and dry after use.", effect("fertilizing", "hours_multiplier", 0.8, "m2", 30)),
        preset("wheelbarrow", "Wheelbarrow", "hauling", "compost_application mulching harvesting harvest_transport cleanup bed_preparation", 3, 3, "barrow", "Move compost and harvest bins along narrow, reasonably level paths."),
        preset("garden_cart", "Garden cart", "hauling", "harvest_transport mulching compost_application cleanup", 2, 4, "wagon four wheel cart", "Carry several bins on wide paths. Check tire pressure before heavy loads."),
        preset("seed_trays", "Seed trays", "sowing", "seed_starting seedling_starting tray_preparation hardening_off potting_up", 2, 5, "plug flats cell trays", "Organize seedlings into cells and carry them outdoors for hardening. Wash between batches."),
        preset("soil_blocker", "Soil blocker", "sowing", "seed_starting seedling_starting tray_preparation", 5, 6, "block maker", "Press moist mix into freestanding blocks for starting seeds without pots."),
        preset("heat_mat", "Heat mat", "automation", "seed_starting seedling_starting rooting_cuttings", 4, 2, "propagation heating pad", "Provide bottom heat to trays. Check the temperature for the chosen crop."),
        preset("grow_lights", "Grow lights", "automation", "seed_starting seedling_starting rooting_cuttings", 5, 2, "LED plant lamps", "Provide supplemental light for indoor propagation. Allow room to adjust height."),
        preset("propagation_dome", "Propagation dome", "sowing", "seed_starting seedling_starting rooting_cuttings", 1, 4, "humidity lid propagator", "Cover a propagation tray to retain moisture. Check airflow and wash between batches."),
        preset("potting_bench", "Potting bench", "hand_tool", "potting_up tray_preparation rooting_cuttings", 4, 6, "potting table", "Keep medium, trays and pots together at working height. Clear the surface after use."),
        preset("nursery_cart", "Nursery cart", "hauling", "hardening_off potting_up transplanting", 3, 3, "plant trolley greenhouse cart", "Move multiple trays between sheltered and outdoor spaces on smooth paths."),
        preset("dibber", "Dibber", "sowing", "direct_sowing transplanting bulb_planting", 1, 1, "dibble planting stick", "Make individual planting holes in prepared soil at a consistent depth."),
        preset("planting_grid", "Planting grid", "sowing", "direct_sowing transplanting bulb_planting", 2, 2, "spacing template square foot", "Mark regular planting positions in a bed before sowing or planting plugs."),
        preset("hand_seeder", "Hand seeder", "sowing", "direct_sowing seed_starting", 2, 2, "dial seed dispenser", "Meter small seed into short rows or cells. Empty before changing varieties."),
        preset("push_seeder", "Precision push seeder", "sowing", "direct_sowing", 8, 6, "row planter garden seeder", "Sow longer straight rows in a fine seedbed. Match the plate to seed size.", effect("direct_sowing", "hours_multiplier", 0.7, "row_meters", 15)),
        preset("trowel", "Transplanting trowel", "digging", "transplanting potting_up bulb_planting weeding", 1, 2, "hand shovel", "Open small holes for plugs in tight beds and containers."),
        preset("bulb_planter", "Bulb planter", "digging", "bulb_planting", 1, 3, "bulb corer", "Remove a plug of loose soil for a bulb or small tuber."),
        preset("watering_can", "Watering can", "irrigation", "watering hardening_off seedling_starting", 2, 1, "watering pot rose", "Water containers and small beds gently where a hose cannot reach."),
        preset("hose", "Garden hose", "irrigation", "watering irrigation_setup irrigation_maintenance", 3, 3, "hosepipe", "Reach several beds from one tap. Allow time to drain and coil the hose."),
        preset("wand", "Watering wand", "irrigation", "watering seedling_starting", 1, 1, "shower lance", "Reach across beds and water trays with a gentle shower."),
        preset("sprinkler", "Sprinkler", "irrigation", "watering irrigation_setup", 5, 3, "oscillating sprinkler", "Cover an open block of beds. Count active setup and repositioning labor.", effect("watering", "hours_multiplier", 0.8, "m2", 20)),
        preset("drip_system", "Drip irrigation system", "irrigation", "watering irrigation_setup irrigation_maintenance", 5, 3, "dripline tubing emitters", "Deliver water along established rows. Check emitters and flush lines as needed.", effect("watering", "hours_multiplier", 0.7, "m2", 15)),
        preset("drip_timer", "Drip Irrigation Timer", "automation", "watering irrigation_setup irrigation_inspection", 12, 3, "water controller tap timer", "Schedule watering cycles. Check batteries and verify zone operation."),
        preset("moisture_meter", "Moisture meter", "irrigation", "irrigation_inspection watering growth_inspection seedling_inspection establishment_inspection", 1, 1, "moisture sensor probe", "Compare moisture across beds or trays. Wipe the probe between readings."),
        preset("stirrup_hoe", "Stirrup hoe", "hand_tool", "weeding cultivation", 1, 3, "oscillating scuffle hoe", "Remove young weeds on open ground using shallow passes.", effect("weeding", "hours_multiplier", 0.85, "m2", 5)),
        preset("wheel_hoe", "Wheel hoe", "tillage", "weeding cultivation hilling", 4, 5, "push hoe", "Cultivate long paths between evenly spaced rows. Check implement width.", effect("weeding", "hours_multiplier", 0.75, "row_meters", 15)),
        preset("hand_weeder", "Hand weeder", "hand_tool", "weeding thinning_check", 1, 2, "dandelion fork", "Remove individual weeds close to established plants."),
        preset("cultivator", "Hand cultivator", "hand_tool", "cultivation weeding hilling", 1, 2, "claw scratcher", "Break surface crust and loosen soil between plants."),
        preset("bypass_pruners", "Bypass Pruners", "pruning", "pruning harvesting rooting_cuttings training", 2, 3, "secateurs shears", "Trim live stems and collect cuttings. Clean and dry before storage."),
        preset("loppers", "Loppers", "pruning", "pruning cleanup", 2, 4, "branch cutters", "Reach woody growth with long handles. Allow clearance on both sides."),
        preset("thinning_scissors", "Thinning scissors", "pruning", "thinning_check pruning", 1, 2, "seedling snips", "Thin crowded seedlings while limiting disturbance to adjoining roots."),
        preset("tie_tool", "Plant tying tool", "hand_tool", "trellising training", 3, 2, "tapener vine tape", "Secure stems to existing supports. Check tape supply before working down a row."),
        preset("trellis_kit", "Trellis installation kit", "hand_tool", "trellising training", 5, 4, "stakes netting supports", "Set up supports for climbing crops. Two people can position longer frames."),
        preset("hand_lens", "Hand lens", "hand_tool", "pest_scouting disease_inspection growth_inspection seasonal_inspection seedling_inspection establishment_inspection", 1, 1, "loupe magnifier", "Inspect small details on leaves, flowers and growing tips. Store in a case."),
        preset("mirror", "Inspection mirror", "hand_tool", "pest_scouting disease_inspection storage_inspection", 1, 1, "leaf mirror", "View leaf undersides and the back of crowded shelves."),
        preset("insect_net", "Insect netting", "safety", "cover_installation", 4, 5, "bug mesh exclusion net", "Exclude insects from covered beds. Check edges and store dry."),
        preset("row_cover", "Row cover and hoops", "safety", "cover_installation frost_protection", 4, 5, "fleece low tunnel", "Support a removable cover above short crops. Dry fabric before folding."),
        preset("shade_cloth", "Shade cloth", "safety", "cover_installation hardening_off", 3, 4, "shade net", "Provide temporary shade for seedlings and exposed beds. Check fastenings."),
        preset("harvest_snips", "Harvest snips", "harvesting", "harvesting pruning", 1, 3, "picking scissors", "Collect herbs, fruit and tender stems with short precise cuts."),
        preset("potato_fork", "Potato fork", "digging", "harvesting", 2, 4, "lifting fork root lifter", "Lift potatoes and other root crops from loose beds with broad tines."),
        preset("fruit_picker", "Fruit picker", "harvesting", "harvesting", 2, 3, "orchard picking pole", "Collect individual fruit from overhead branches in a small basket."),
        preset("picking_bag", "Picking bag", "harvesting", "harvesting harvest_transport", 1, 3, "orchard apron", "Keep both hands free while gathering fruit. Empty gently into bins."),
        preset("harvest_crate", "Harvest crate", "harvesting", "harvesting harvest_transport sorting packing csa_packing", 1, 3, "produce lug tote", "Collect and transport produce in ventilated, stackable containers."),
        preset("harvest_trolley", "Harvest trolley", "hauling", "harvest_transport harvesting", 2, 3, "hand truck dolly", "Move stacked harvest crates along firm paths."),
        preset("wash_station", "Produce washing station", "harvesting", "washing", 8, 10, "wash sink wash table", "Organize a dedicated rinse area with drainage. Allow time for cleanup."),
        preset("salad_spinner", "Salad spinner", "harvesting", "washing", 2, 5, "greens dryer", "Remove excess water from small batches of washed greens."),
        preset("grading_table", "Grading table", "harvesting", "sorting", 3, 5, "sorting table", "Separate produce by grade and condition with bins within reach."),
        preset("scale", "Weighing scale", "harvesting", "weighing packing csa_packing", 2, 2, "balance kitchen scales", "Weigh harvests and portions. Check zero with the empty container."),
        preset("packing_bench", "Packing bench", "harvesting", "packing csa_packing sorting", 5, 6, "pack table", "Stage containers and portions for packing produce or farm shares."),
        preset("drying_rack", "Drying rack", "storage", "curing storage_inspection", 3, 4, "curing shelves", "Spread harvested crops in a single layer for airflow and inspection."),
        preset("storage_bins", "Storage bins", "storage", "storage_inspection packing", 2, 4, "storage totes", "Keep batches separate and accessible for condition checks."),
        preset("leaf_rake", "Leaf rake", "maintenance", "cleanup mulching path_care", 1, 3, "fan rake", "Gather leaves and light debris from paths and open beds."),
        preset("broom", "Push broom", "maintenance", "cleanup path_care", 1, 2, "yard brush", "Sweep dry debris from hard paths and work areas."),
        preset("mower", "Lawn mower", "maintenance", "mowing path_care", 6, 8, "grass cutter", "Maintain broad grassy paths and open areas with adequate clearance."),
        preset("trimmer", "String trimmer", "maintenance", "mowing path_care", 4, 6, "strimmer weed eater", "Trim narrow grassy edges and areas a mower cannot reach."),
        preset("brushes", "Cleaning brushes", "maintenance", "tool_cleaning tool_maintenance irrigation_maintenance", 1, 2, "scrub brush", "Clear residues from tools and fittings. Keep separate brushes for distinct work areas."),
        preset("stone", "Sharpening stone", "maintenance", "tool_maintenance", 3, 3, "whetstone", "Maintain garden tool edges. Keep the stone clean and store it dry."),
    ];
    const PRESETS = new Map(EQUIPMENT_PRESETS.map(item => [item.id, item]));
    const ARTWORK = new Set(EQUIPMENT_PRESETS.map(item => item.illustrationId));
    const BUILTIN_TYPES = new Map(DEFAULT_TASK_TYPES.map(type => [type.id, type]));

    function estimateOrigin(record, original) {
        const keys = ['baseHoursPerUnit', 'defaultSetupTimeHours', 'defaultCleanupTimeHours',
            'setupTimeHours', 'cleanupTimeHours', 'efficiencyEffects'];
        // Accepted references may reorder object keys without changing the estimate.
        const equal = window.TrellisReferenceCore?.equal || ((a,b) => JSON.stringify(a) === JSON.stringify(b));
        if (!original || keys.some(key => !equal(record[key], original[key]))) return 'User-defined';
        return record.id === 'csa_packing' ? 'Research-based' : 'Estimated';
    }

    const CANONICAL_TASK_TYPE_IDS = new Set(DEFAULT_TASK_TYPES.map(function (tt) { return tt.id; }));

    // -------------------------------------------------------------------------
    // Default factories
    // -------------------------------------------------------------------------

    function cap(id, name, category, description) {
        return { id, name, category, description: description || "" };
    }

    function taskType(overrides) {
        return normalizeTaskType(Object.assign({
            id: "",
            name: "",
            category: "general",
            allowedQuantityBases: ["tasks"],
            defaultQuantityBasis: "tasks",
            baseHoursPerUnit: { tasks: 0.5 },
            requiredCapabilities: [],
            optionalCapabilities: [],
            recommendedCapabilities: [],
            defaultSetupTimeHours: 0,
            defaultCleanupTimeHours: 0,
            complexityModifiers: {
                simple: 0.75,
                normal: 1,
                difficult: 1.5,
                restoration: 2.5
            },
            notes: ""
        }, overrides || {}));
    }

    function equipment(overrides) {
        return normalizeEquipment(Object.assign({
            id: "",
            name: "New Equipment",
            category: "other",
            status: "owned",
            acquisitionMode: "owned",
            purchaseCost: 0,
            rentalCostPerDay: 0,
            replacementCost: 0,
            resaleValue: 0,
            expectedLifespanYears: 5,
            purchaseDate: "",
            replacementDate: "",
            maintenanceFrequency: { basis: "year", every: 1 },
            maintenanceTimeHours: 0,
            maintenanceCost: 0,
            storageNotes: "",
            setupTimeHours: 0,
            cleanupTimeHours: 0,
            capabilities: [],
            relevantCropIds: [],
            relevantTaskTypes: [],
            relevantBedConditions: [],
            efficiencyEffects: [],
            minimumUsefulScale: { value: 0, unit: "tasks" },
            maximumUsefulScale: { value: 0, unit: "tasks" },
            crewSizeMin: 1,
            crewSizeMax: 1,
            skillLevelRequired: "basic",
            availability: { mode: "always", from: "", to: "" },
            usesConsumables: [],
            notes: ""
        }, overrides || {}));
    }

    function effect(taskTypeId, effectType, multiplier, unit, minimumValue) {
        return {
            taskTypeId,
            effectType,
            multiplier: coerceNumber(multiplier, 1),
            minimumScale: { value: coerceNumber(minimumValue, 0), unit: unit || "tasks" },
            maximumScale: null,
            stackable: false,
            notes: ""
        };
    }

    // -------------------------------------------------------------------------
    // Cell attribute and JSON persistence helpers
    // -------------------------------------------------------------------------

    function ownerWorkspaceFor(cell) { // CHANGE
        const workspace = graph.__trellisOwnerWorkspace; if (!workspace || cell?.__detachedInventory || cell?.getAttribute?.('trellis_reference_pending') === '1') return null; // CHANGE
        try { workspace.assertCurrent(); return !workspace.managed || cell?.getAttribute?.('trellis_owner_user_id') === graph.__trellisUsers?.getCurrentUser?.()?.id ? workspace : null; } catch (_) { return null; } // CHANGE: stale or foreign owner views cannot supply newly read equipment data.
    } // CHANGE
    function getCellAttr(cell, attrName) {
        const workspace = ownerWorkspaceFor(cell); if (workspace && ['equipment_inventory_json', 'task_type_registry_json', 'equipment_capability_registry_json'].includes(attrName)) return workspace.readAttribute(cell, attrName); // CHANGE: all owner gardens use the same records and operational settings.
        const value = cell && cell.value;
        if (value && typeof value.getAttribute === "function") {
            return value.getAttribute(attrName);
        }
        return null;
    }

    function setCellAttrs(cell, attrs) {
        if (!cell || !attrs) return;

        model.beginUpdate();
        try {
            let value = cell.value;
            let node;

            if (value && typeof value.cloneNode === "function" && typeof value.getAttribute === "function") {
                node = value.cloneNode(true);
            } else {
                node = document.createElement("object");
                if (value != null && value !== "") {
                    node.setAttribute("label", String(value));
                }
            }

            Object.keys(attrs).forEach(function (key) {
                const val = attrs[key];
                if (val == null) node.removeAttribute(key);
                else node.setAttribute(key, String(val));
            });

            model.setValue(cell, node);
        } finally {
            model.endUpdate();
        }
    }

    function readJsonAttr(cell, attrName, fallback) {
        const workspace = ownerWorkspaceFor(cell); if (workspace && ['equipment_inventory_json', 'task_type_registry_json', 'equipment_capability_registry_json'].includes(attrName)) return JSON.parse(workspace.readAttribute(cell, attrName)); // CHANGE: owner operational settings precede the garden catalog adapter.
        if ([ATTRS.EQUIPMENT_INVENTORY_JSON, ATTRS.TASK_TYPE_REGISTRY_JSON, ATTRS.CAPABILITY_REGISTRY_JSON].includes(attrName)) { // CHANGE
            if (!window.TrellisReferenceCore) throw new Error('Reference data is still loading.'); window.TrellisReferenceCore.requireGarden(cell); if (!graph.__trellisReferences) throw new Error('Reference data is still loading. Reopen this garden catalog.'); // CHANGE
            return graph.__trellisReferences.catalog(cell, attrName); // CHANGE
        } // CHANGE
        const raw = getCellAttr(cell, attrName);
        if (!raw) return clone(fallback);

        try {
            const parsed = JSON.parse(raw);
            return parsed == null ? clone(fallback) : parsed;
        } catch (err) {
            console.warn("Trellis Equipment: failed to parse", attrName, err);
            return clone(fallback);
        }
    }

    function writeJsonAttr(cell, attrName, value) {
        if ([ATTRS.EQUIPMENT_INVENTORY_JSON, ATTRS.TASK_TYPE_REGISTRY_JSON, ATTRS.CAPABILITY_REGISTRY_JSON].includes(attrName)) { if (!window.TrellisReferenceCore) throw new Error('Reference data is still loading.'); window.TrellisReferenceCore.requireGarden(cell); if (!graph.__trellisReferences) throw new Error('Reference data is still loading.'); graph.__trellisReferences.saveCatalog(cell, attrName, value); return; } // CHANGE
        setCellAttrs(cell, {
            [attrName]: JSON.stringify(value)
        });
    }

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function coerceNumber(value, fallback) {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }

    function coerceWholeYears(value, fallback) {
        return Math.max(0, Math.round(coerceNumber(value, fallback)));
    }

    function isIsoDate(value) {
        const text = trim(value);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
        const parts = text.split("-").map(Number);
        const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
        return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2];
    }

    function daysInMonth(year, monthOneBased) {
        return new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
    }

    function formatIsoDate(year, monthOneBased, day) {
        return [
            String(year).padStart(4, "0"),
            String(monthOneBased).padStart(2, "0"),
            String(day).padStart(2, "0")
        ].join("-");
    }

    function calculateReplacementDate(purchaseDate, expectedLifespanYears) {
        if (!isIsoDate(purchaseDate)) return "";
        const years = coerceWholeYears(expectedLifespanYears, 0);
        if (years <= 0) return "";
        const parts = trim(purchaseDate).split("-").map(Number);
        const targetYear = parts[0] + years;
        const targetDay = Math.min(parts[2], daysInMonth(targetYear, parts[1]));
        return formatIsoDate(targetYear, parts[1], targetDay);
    }

    function syncCalculatedReplacementDate(eq) {
        if (!eq || eq.replacementDateOverride) return;
        eq.replacementDate = calculateReplacementDate(eq.purchaseDate, eq.expectedLifespanYears);
    }

    function splitCsv(value) {
        if (Array.isArray(value)) return value.map(String).map(trim).filter(Boolean);
        return String(value || "").split(",").map(trim).filter(Boolean);
    }

    function trim(value) {
        return String(value == null ? "" : value).trim();
    }

    function makeId(prefix, label) {
        const base = trim(label)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "") || "item";
        return `${prefix}_${base}_${Date.now().toString(36)}`;
    }

    function uniqueById(items) {
        const seen = new Set();
        const out = [];
        (items || []).forEach(function (item) {
            if (!item || !item.id || seen.has(item.id)) return;
            seen.add(item.id);
            out.push(item);
        });
        return out;
    }

    function byName(a, b) {
        return String(a.name || a.id).localeCompare(String(b.name || b.id));
    }

    // -------------------------------------------------------------------------
    // Model normalization
    // -------------------------------------------------------------------------

    function normalizeEquipment(record) {
        const out = Object.assign({}, record || {});
        out.id = trim(out.id) || makeId("eq", out.name || "equipment");
        out.name = trim(out.name) || "Unnamed Equipment";
        out.category = trim(out.category) || "other";
        out.status = EQUIPMENT_STATUSES.indexOf(out.status) >= 0 ? out.status : "owned";
        out.acquisitionMode = trim(out.acquisitionMode) || out.status;
        out.quantity = Number(out.quantity ?? 1);
        out.storageLocation = trim(out.storageLocation);
        out.lastMaintenanceDate = trim(out.lastMaintenanceDate);
        out.purchaseCost = coerceNumber(out.purchaseCost, 0);
        out.rentalCostPerDay = coerceNumber(out.rentalCostPerDay, 0);
        out.replacementCost = coerceNumber(out.replacementCost, out.purchaseCost || 0);
        out.resaleValue = coerceNumber(out.resaleValue, 0);
        out.expectedLifespanYears = coerceWholeYears(out.expectedLifespanYears, 0);
        out.maintenanceFrequency = Object.assign({ basis: "year", every: 1 }, out.maintenanceFrequency || {});
        out.maintenanceFrequency.basis = trim(out.maintenanceFrequency.basis) || "year";
        out.maintenanceFrequency.every = coerceNumber(out.maintenanceFrequency.every, 1);
        out.maintenanceTimeHours = coerceNumber(out.maintenanceTimeHours, 0);
        out.maintenanceCost = coerceNumber(out.maintenanceCost, 0);
        out.setupTimeHours = coerceNumber(out.setupTimeHours, 0);
        out.cleanupTimeHours = coerceNumber(out.cleanupTimeHours, 0);
        out.capabilities = splitCsv(out.capabilities);
        out.relevantCropIds = splitCsv(out.relevantCropIds);
        out.relevantTaskTypes = splitCsv(out.relevantTaskTypes);
        out.relevantBedConditions = splitCsv(out.relevantBedConditions);
        out.efficiencyEffects = Array.isArray(out.efficiencyEffects) ? out.efficiencyEffects.map(normalizeEffect) : [];
        out.minimumUsefulScale = Object.assign({ value: 0, unit: "tasks" }, out.minimumUsefulScale || {});
        out.maximumUsefulScale = Object.assign({ value: 0, unit: "tasks" }, out.maximumUsefulScale || {});
        out.minimumUsefulScale.value = coerceNumber(out.minimumUsefulScale.value, 0);
        out.maximumUsefulScale.value = coerceNumber(out.maximumUsefulScale.value, 0);
        out.crewSizeMin = Math.max(1, coerceWholeYears(out.crewSizeMin, 1)); // CHANGE
        out.crewSizeMax = Math.max(out.crewSizeMin, coerceWholeYears(out.crewSizeMax, out.crewSizeMin)); // CHANGE
        out.skillLevelRequired = SKILL_LEVELS.indexOf(out.skillLevelRequired) >= 0 ? out.skillLevelRequired : "basic";
        out.availability = Object.assign({ mode: "always", from: "", to: "" }, out.availability || {});
        out.usesConsumables = Array.isArray(out.usesConsumables) ? out.usesConsumables : [];
        out.purchaseDate = trim(out.purchaseDate);
        out.replacementDate = trim(out.replacementDate);
        const hadReplacementOverride = Object.prototype.hasOwnProperty.call(record || {}, "replacementDateOverride");
        const calculatedReplacementDate = calculateReplacementDate(out.purchaseDate, out.expectedLifespanYears);
        out.replacementDateOverride = hadReplacementOverride
            ? !!out.replacementDateOverride
            : !!out.replacementDate && (!calculatedReplacementDate || out.replacementDate !== calculatedReplacementDate);
        syncCalculatedReplacementDate(out);
        out.storageNotes = trim(out.storageNotes);
        out.notes = trim(out.notes);
        return out;
    }

    function normalizeEffect(record) {
        const out = Object.assign({}, record || {});
        out.taskTypeId = trim(out.taskTypeId);
        const incomingType = trim(out.effectType) || "hours_multiplier";
        out.effectType = incomingType === "frequency_multiplier" ? "hours_multiplier" : incomingType;
        if (EFFECT_TYPES.indexOf(out.effectType) < 0) out.effectType = "hours_multiplier";
        out.multiplier = coerceNumber(out.multiplier, 1);
        out.minimumScale = Object.assign({ value: 0, unit: "tasks" }, out.minimumScale || {});
        out.maximumScale = out.maximumScale ? Object.assign({ value: 0, unit: "tasks" }, out.maximumScale) : null;
        out.minimumScale.value = coerceNumber(out.minimumScale.value, 0);
        if (out.maximumScale) out.maximumScale.value = coerceNumber(out.maximumScale.value, 0);
        out.stackable = !!out.stackable;
        out.notes = trim(out.notes);
        if (incomingType === "frequency_multiplier" && out.notes.indexOf("Converted from frequency_multiplier.") < 0) {
            out.notes = trim("Converted from frequency_multiplier. " + out.notes);
        }
        return out;
    }

    function normalizeTaskType(record) {
        const out = Object.assign({}, record || {});
        out.id = trim(out.id) || makeId("task", out.name || "task_type");
        out.name = trim(out.name) || out.id;
        out.category = trim(out.category) || "general";
        out.allowedQuantityBases = splitCsv(out.allowedQuantityBases);
        if (out.allowedQuantityBases.length === 0) out.allowedQuantityBases = ["tasks"];
        out.defaultQuantityBasis = trim(out.defaultQuantityBasis) || out.allowedQuantityBases[0];
        if (out.allowedQuantityBases.indexOf(out.defaultQuantityBasis) < 0) {
            out.allowedQuantityBases.unshift(out.defaultQuantityBasis);
        }
        out.baseHoursPerUnit = normalizeNumberMap(out.baseHoursPerUnit, { [out.defaultQuantityBasis]: 0.5 });
        out.requiredCapabilities = splitCsv(out.requiredCapabilities);
        out.optionalCapabilities = splitCsv(out.optionalCapabilities);
        out.recommendedCapabilities = splitCsv(out.recommendedCapabilities);
        out.defaultSetupTimeHours = coerceNumber(out.defaultSetupTimeHours, 0);
        out.defaultCleanupTimeHours = coerceNumber(out.defaultCleanupTimeHours, 0);
        out.complexityModifiers = normalizeNumberMap(out.complexityModifiers, {
            simple: 0.75,
            normal: 1,
            difficult: 1.5,
            restoration: 2.5
        });
        out.notes = trim(out.notes);
        return out;
    }

    function normalizeCapability(record) {
        const out = Object.assign({}, record || {});
        out.id = trim(out.id) || makeId("cap", out.name || "capability");
        out.name = trim(out.name) || out.id;
        out.category = trim(out.category) || "general";
        out.description = trim(out.description);
        return out;
    }

    function normalizeNumberMap(value, fallback) {
        if (!value || typeof value !== "object" || Array.isArray(value)) return Object.assign({}, fallback);
        const out = {};
        Object.keys(value).forEach(function (key) {
            out[key] = coerceNumber(value[key], 0);
        });
        return out;
    }

    function mergeDefaults(existing, defaults, normalizer) {
        const byId = new Map();
        (defaults || []).forEach(function (item) { byId.set(item.id, normalizer(item)); });
        (existing || []).forEach(function (item) { byId.set(item.id, normalizer(item)); });
        return Array.from(byId.values()).sort(byName);
    }

    function buildRegistrySet(items) {
        return new Set((items || []).map(function (item) { return item && item.id; }).filter(Boolean));
    }

    function pushValidation(report, severity, message) {
        report.items.push({ severity, message });
        if (severity === "error") report.errors += 1;
        else report.warnings += 1;
    }

    function validateUniqueIds(records, label, report) {
        const seen = new Set();
        (records || []).forEach(function (record) {
            const id = trim(record && record.id);
            if (!id) pushValidation(report, "error", `${label} has a blank ID.`);
            else if (seen.has(id)) pushValidation(report, "error", `${label} '${id}' is duplicated.`);
            seen.add(id);
        }, null, "add");
    }

    function validateNumberMap(map, owner, report) {
        Object.keys(map || {}).forEach(function (key) {
            if (!key) pushValidation(report, "error", `${owner} has a blank rate key.`);
            if (!Number.isFinite(Number(map[key]))) pushValidation(report, "error", `${owner} has an invalid number for '${key}'.`);
        });
    }

    function validateEquipmentState(inventory, taskTypes, capabilities) {
        const report = { errors: 0, warnings: 0, items: [] };
        const taskIds = buildRegistrySet(taskTypes);
        validateUniqueIds(inventory, "Equipment", report);
        validateUniqueIds(taskTypes, "Task type", report);

        (inventory || []).forEach(function (eq) {
            if (eq.quantity != null && (!Number.isSafeInteger(eq.quantity) || eq.quantity < 1)) pushValidation(report, 'error', eq.name + ' needs a whole quantity of at least one.');
            if (eq.lastMaintenanceDate && !isIsoDate(eq.lastMaintenanceDate)) pushValidation(report, 'error', eq.name + ' has an invalid maintenance date.');
            if (eq.purchaseDate && !isIsoDate(eq.purchaseDate)) pushValidation(report, "error", `${eq.name} has an invalid purchase date.`);
            if (eq.replacementDate && !isIsoDate(eq.replacementDate)) pushValidation(report, "error", `${eq.name} has an invalid replacement date.`);
            const minimum = eq.crewSizeMin ?? 1, maximum = eq.crewSizeMax ?? minimum; // NEW
            if (!Number.isInteger(minimum) || minimum < 1 || !Number.isInteger(maximum) || maximum < minimum) pushValidation(report, 'error', `${eq.name} needs a whole-number operator range with maximum at least minimum.`); // NEW
            (eq.relevantTaskTypes || []).forEach(function (id) {
                if (!taskIds.has(id)) pushValidation(report, "error", `${eq.name} references missing task type '${id}'.`);
            });
            (eq.efficiencyEffects || []).forEach(function (eff, index) {
                if (!taskIds.has(eff.taskTypeId)) pushValidation(report, "error", `${eq.name} effect ${index + 1} references missing task type '${eff.taskTypeId}'.`);
                if (EFFECT_TYPES.indexOf(eff.effectType) < 0) pushValidation(report, "error", `${eq.name} effect ${index + 1} has unsupported type '${eff.effectType}'.`);
                if (!Number.isFinite(Number(eff.multiplier)) || Number(eff.multiplier) <= 0) pushValidation(report, "error", `${eq.name} effect ${index + 1} needs a positive multiplier.`);
                if (!eff.minimumScale || QUANTITY_BASES.indexOf(eff.minimumScale.unit) < 0) pushValidation(report, "error", `${eq.name} effect ${index + 1} has an invalid minimum scale unit.`);
                if (eff.maximumScale && eff.maximumScale.value > 0 && QUANTITY_BASES.indexOf(eff.maximumScale.unit) < 0) pushValidation(report, "error", `${eq.name} effect ${index + 1} has an invalid maximum scale unit.`);
            });
        });

        (taskTypes || []).forEach(function (tt) {
            if ((tt.allowedQuantityBases || []).indexOf(tt.defaultQuantityBasis) < 0) pushValidation(report, "error", `${tt.name} default quantity basis is not allowed.`);
            validateNumberMap(tt.baseHoursPerUnit, `${tt.name} base hours`, report);
            validateNumberMap(tt.complexityModifiers, `${tt.name} complexity`, report);
            const times = Object.values(tt.baseHoursPerUnit || {}).concat(tt.defaultSetupTimeHours ?? 0, tt.defaultCleanupTimeHours ?? 0); // CHANGE: absent rates stay unknown; authored durations must be finite and nonnegative.
            if (times.some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) pushValidation(report, 'error', `${tt.name} time estimates must be valid numbers of zero or more.`); // CHANGE
        });

        return report;
    }

    function validateState(state) {
        return validateEquipmentState(state.inventory, state.taskTypes, state.capabilities);
    }

    function canSaveState(state) {
        const report = validateState(state);
        state.validationReport = report;
        return report.errors === 0;
    }

    function replaceListId(list, oldId, newId) {
        return uniqueStrings((list || []).map(function (id) { return id === oldId ? newId : id; }));
    }

    function removeListId(list, removedId) {
        return (list || []).filter(function (id) { return id !== removedId; });
    }

    function uniqueStrings(list) {
        const seen = new Set();
        const out = [];
        (list || []).forEach(function (value) {
            const id = trim(value);
            if (!id || seen.has(id)) return;
            seen.add(id);
            out.push(id);
        });
        return out;
    }

    function describeCapabilityReferences(state, capabilityId) {
        const refs = [];
        (state.inventory || []).forEach(function (eq) {
            if ((eq.capabilities || []).indexOf(capabilityId) >= 0) refs.push(`${eq.name} equipment capability`);
        });
        (state.taskTypes || []).forEach(function (tt) {
            ["requiredCapabilities", "optionalCapabilities", "recommendedCapabilities"].forEach(function (fieldName) {
                if ((tt[fieldName] || []).indexOf(capabilityId) >= 0) refs.push(`${tt.name} ${labelize(fieldName)}`);
            });
        });
        return refs;
    }

    function describeTaskTypeReferences(state, taskTypeId) {
        const refs = [];
        (state.inventory || []).forEach(function (eq) {
            if ((eq.relevantTaskTypes || []).indexOf(taskTypeId) >= 0) refs.push(`${eq.name} relevant task type`);
            (eq.efficiencyEffects || []).forEach(function (eff) {
                if (eff.taskTypeId === taskTypeId) refs.push(`${eq.name} efficiency effect`);
            });
        });
        return refs;
    }

    function previewReferenceMessage(action, id, refs) {
        if (!refs.length) return `${action} '${id}'?`;
        return `${action} '${id}' and update ${refs.length} reference(s)?\n\n` + refs.slice(0, 12).join("\n") + (refs.length > 12 ? "\n..." : "");
    }

    function renameCapabilityId(state, oldId, newId) {
        newId = sanitizeId(newId);
        if (!newId || newId === oldId) return false;
        if ((state.capabilities || []).some(function (c) { return c.id === newId; })) { alert("A capability with that ID already exists."); return false; }
        const refs = describeCapabilityReferences(state, oldId);
        if (!confirm(previewReferenceMessage("Rename capability", oldId, refs))) return false;
        state.capabilities.forEach(function (c) { if (c.id === oldId) c.id = newId; });
        state.inventory.forEach(function (eq) { eq.capabilities = replaceListId(eq.capabilities, oldId, newId); });
        state.taskTypes.forEach(function (tt) {
            tt.requiredCapabilities = replaceListId(tt.requiredCapabilities, oldId, newId);
            tt.optionalCapabilities = replaceListId(tt.optionalCapabilities, oldId, newId);
            tt.recommendedCapabilities = replaceListId(tt.recommendedCapabilities, oldId, newId);
        });
        state.selectedCapabilityId = newId;
        return true;
    }

    function deleteCapabilityId(state, capabilityId) {
        const refs = describeCapabilityReferences(state, capabilityId);
        if (!confirm(previewReferenceMessage("Delete capability", capabilityId, refs))) return false;
        state.capabilities = state.capabilities.filter(function (c) { return c.id !== capabilityId; });
        state.inventory.forEach(function (eq) { eq.capabilities = removeListId(eq.capabilities, capabilityId); });
        state.taskTypes.forEach(function (tt) {
            tt.requiredCapabilities = removeListId(tt.requiredCapabilities, capabilityId);
            tt.optionalCapabilities = removeListId(tt.optionalCapabilities, capabilityId);
            tt.recommendedCapabilities = removeListId(tt.recommendedCapabilities, capabilityId);
        });
        state.selectedCapabilityId = state.capabilities[0] && state.capabilities[0].id || null;
        return true;
    }

    function renameTaskTypeId(state, oldId, newId) {
        newId = sanitizeId(newId);
        if (!newId || newId === oldId) return false;
        if ((state.taskTypes || []).some(function (tt) { return tt.id === newId; })) { alert("A task type with that ID already exists."); return false; }
        const refs = describeTaskTypeReferences(state, oldId);
        if (!confirm(previewReferenceMessage("Rename task type", oldId, refs))) return false;
        state.taskTypes.forEach(function (tt) { if (tt.id === oldId) tt.id = newId; });
        state.inventory.forEach(function (eq) {
            eq.relevantTaskTypes = replaceListId(eq.relevantTaskTypes, oldId, newId);
            (eq.efficiencyEffects || []).forEach(function (eff) { if (eff.taskTypeId === oldId) eff.taskTypeId = newId; });
        });
        state.selectedTaskTypeId = newId;
        return true;
    }

    function deleteTaskTypeId(state, taskTypeId) {
        const refs = describeTaskTypeReferences(state, taskTypeId);
        if (!confirm(previewReferenceMessage("Delete task type", taskTypeId, refs))) return false;
        state.taskTypes = state.taskTypes.filter(function (tt) { return tt.id !== taskTypeId; });
        state.inventory.forEach(function (eq) {
            eq.relevantTaskTypes = removeListId(eq.relevantTaskTypes, taskTypeId);
            eq.efficiencyEffects = (eq.efficiencyEffects || []).filter(function (eff) { return eff.taskTypeId !== taskTypeId; });
        });
        state.selectedTaskTypeId = state.taskTypes[0] && state.taskTypes[0].id || null;
        return true;
    }

    /** Materialize legacy links once per definition; explicit empty lists stay empty after conversion. No graph writes. */ // NEW
    function normalizePlanningEquipment(record, taskTypes) { // NEW
        const item = normalizeEquipment(record); // NEW
        if (item.taskTypeLinksVersion === 1) return item; // NEW
        const capabilities = new Set(item.capabilities); // NEW
        const inherited = (taskTypes || []).filter(type => [type.requiredCapabilities, type.optionalCapabilities, type.recommendedCapabilities].some(ids => splitCsv(ids).some(id => capabilities.has(id)))).map(type => type.id); // NEW
        item.relevantTaskTypes = uniqueStrings([...item.relevantTaskTypes, ...item.efficiencyEffects.map(effect => effect.taskTypeId), ...inherited]); // NEW
        item.taskTypeLinksVersion = 1; // NEW
        return item; // NEW
    } // NEW

    function readEquipmentInventory(moduleCell) {
        if (window.TrellisOwnerWorkspace && getCellAttr(moduleCell, 'trellis_references_json') && !ownerWorkspaceFor(moduleCell)) return []; // CHANGE: authorized task editing does not reveal another owner's full tool inventory.
        const raw = readJsonAttr(moduleCell, ATTRS.EQUIPMENT_INVENTORY_JSON, null);
        const items = Array.isArray(raw && raw.items) ? raw.items : Array.isArray(raw) ? raw : null;
        const taskTypes = readTaskTypeRegistry(moduleCell); // NEW: derive only from this accepted or pinned registry.
        return uniqueById((items || []).map(item => normalizePlanningEquipment(item, taskTypes))).sort(byName); // CHANGE: initialized native catalogs never acquire implicit starter equipment.
    }

    function writeEquipmentInventory(moduleCell, inventory) {
        const taskTypes = readTaskTypeRegistry(moduleCell); // NEW
        const payload = {
            version: PLUGIN_VERSION,
            updatedAt: Date.now(),
            items: uniqueById((inventory || []).map(item => normalizePlanningEquipment(item, taskTypes))).sort(byName) // CHANGE
        };
        writeJsonAttr(moduleCell, ATTRS.EQUIPMENT_INVENTORY_JSON, payload);
        fireTrellisEvent(EVENTS.EQUIPMENT_CHANGED, { moduleCell, inventory: payload.items });
        fireTrellisEvent(EVENTS.WORKLOAD_ASSUMPTIONS_CHANGED, { moduleCell });
    }

    function readTaskTypeRegistry(moduleCell) {
        const raw = readJsonAttr(moduleCell, ATTRS.TASK_TYPE_REGISTRY_JSON, null);
        const items = Array.isArray(raw && raw.items) ? raw.items : Array.isArray(raw) ? raw : [];
        return uniqueById(items.map(normalizeTaskType)).sort(byName); // CHANGE
    }

    function writeTaskTypeRegistry(moduleCell, taskTypes) {
        const payload = {
            version: PLUGIN_VERSION,
            updatedAt: Date.now(),
            items: uniqueById((taskTypes || []).map(normalizeTaskType)).sort(byName)
        };
        writeJsonAttr(moduleCell, ATTRS.TASK_TYPE_REGISTRY_JSON, payload);
        fireTrellisEvent(EVENTS.TASK_TYPES_CHANGED, { moduleCell, taskTypes: payload.items });
        fireTrellisEvent(EVENTS.WORKLOAD_ASSUMPTIONS_CHANGED, { moduleCell });
    }

    function readCapabilityRegistry(moduleCell) {
        const raw = readJsonAttr(moduleCell, ATTRS.CAPABILITY_REGISTRY_JSON, null);
        const items = Array.isArray(raw && raw.items) ? raw.items : Array.isArray(raw) ? raw : [];
        return uniqueById(items.map(normalizeCapability)).sort(byName); // CHANGE
    }

    function writeCapabilityRegistry(moduleCell, capabilities) {
        const payload = {
            version: PLUGIN_VERSION,
            updatedAt: Date.now(),
            items: uniqueById((capabilities || []).map(normalizeCapability)).sort(byName)
        };
        writeJsonAttr(moduleCell, ATTRS.CAPABILITY_REGISTRY_JSON, payload);
        fireTrellisEvent(EVENTS.CAPABILITIES_CHANGED, { moduleCell, capabilities: payload.items });
        fireTrellisEvent(EVENTS.WORKLOAD_ASSUMPTIONS_CHANGED, { moduleCell });
    }

    // -------------------------------------------------------------------------
    // Garden module discovery
    // -------------------------------------------------------------------------

    function isGardenModule(cell) {
        if (!cell) return false;
        return getCellAttr(cell, "garden_module") === "1" ||
            getCellAttr(cell, "trellis_garden_module") === "1" ||
            getCellAttr(cell, "module_type") === "garden";
    }

    function findAncestorGardenModule(cell) {
        let cur = cell;
        while (cur) {
            if (isGardenModule(cur)) return cur;
            cur = model.getParent(cur);
        }
        return null;
    }

    function getActiveGardenModule() {
        const selected = graph.getSelectionCells ? graph.getSelectionCells() : [];

        for (let i = 0; i < selected.length; i += 1) {
            const moduleCell = findAncestorGardenModule(selected[i]);
            if (moduleCell) return moduleCell;
        }

        const root = model.getRoot && model.getRoot();
        const found = findCellDepthFirst(root, isGardenModule);
        return found || null;
    }

    function findCellDepthFirst(root, predicate) {
        if (!root) return null;
        if (predicate(root)) return root;
        const count = model.getChildCount(root);
        for (let i = 0; i < count; i += 1) {
            const found = findCellDepthFirst(model.getChildAt(root, i), predicate);
            if (found) return found;
        }
        return null;
    }

    function getCellLabel(cell) {
        const value = cell && cell.value;
        if (value && typeof value.getAttribute === "function") {
            return value.getAttribute("label") || value.getAttribute("name") || cell.id || "Garden Module";
        }
        return value != null && value !== "" ? String(value) : cell && cell.id ? cell.id : "Garden Module";
    }

    // -------------------------------------------------------------------------
    // Equipment matching and workload support API
    // -------------------------------------------------------------------------

    function isEquipmentAvailable(item) {
        if (!item) return false;
        if (!AVAILABLE_STATUSES.has(item.status)) return false;
        if (item.availability && item.availability.mode === "unavailable") return false;
        return true;
    }

    /** Legacy integration helper retained for older consumers; active planning uses direct task-type links. */ // NEW
    function findAvailableEquipmentByCapability(capabilityId, inventory) {
        return (inventory || []).filter(function (item) {
            return isEquipmentAvailable(item) && item.capabilities.indexOf(capabilityId) >= 0;
        });
    }

    /** Legacy capability result shape remains available without affecting suggestions, warnings, or estimates. */ // NEW
    function checkCapabilities(taskType, inventory) {
        const required = taskType ? taskType.requiredCapabilities || [] : [];
        const optional = taskType ? taskType.optionalCapabilities || [] : [];
        const recommended = taskType ? taskType.recommendedCapabilities || [] : [];

        const requiredMatches = required.map(function (capabilityId) {
            return {
                capabilityId,
                equipment: findAvailableEquipmentByCapability(capabilityId, inventory)
            };
        });

        const optionalMatches = optional.map(function (capabilityId) {
            return {
                capabilityId,
                equipment: findAvailableEquipmentByCapability(capabilityId, inventory)
            };
        });

        const recommendedMatches = recommended.map(function (capabilityId) {
            return {
                capabilityId,
                equipment: findAvailableEquipmentByCapability(capabilityId, inventory)
            };
        });

        return {
            missingRequired: requiredMatches.filter(function (m) { return m.equipment.length === 0; }),
            optionalAvailable: optionalMatches.filter(function (m) { return m.equipment.length > 0; }),
            recommendedMissing: recommendedMatches.filter(function (m) { return m.equipment.length === 0; }),
            requiredMatches,
            optionalMatches,
            recommendedMatches
        };
    }

    /** Warnings describe saved choices and known task context, never inferred equipment requirements. */ // CHANGE
    function buildTaskEquipmentWarnings(taskCell, moduleCell) {
        const result = recommendForTask(taskCell, moduleCell); // CHANGE
        const warnings = result.context.problems.map(message => ({ type: 'planning_context', severity: 'warning', taskCell, taskTypeId: result.context.taskTypeId, message })); // CHANGE
        result.selected.forEach(item => { // CHANGE
            const conditions = [...item.unmet, ...item.unknown]; // CHANGE
            if (!item.relevant) conditions.push('Does not match this task type.'); // CHANGE
            if (conditions.length) warnings.push({ type: 'selected_equipment_condition', severity: item.unmet.length || !item.relevant ? 'warning' : 'info', taskCell, taskTypeId: result.context.taskTypeId, equipmentIds: [item.equipment.id], message: item.equipment.name + ': ' + conditions.join(' ') }); // CHANGE
        });
        return warnings;
    }

    function walkCells(cell, visitor) {
        if (!cell) return;
        visitor(cell);
        const count = model.getChildCount(cell);
        for (let i = 0; i < count; i += 1) walkCells(model.getChildAt(cell, i), visitor);
    }

    function buildAllWarnings(moduleCell) {
        const taskCells = listPlanningTasks(moduleCell); // CHANGE: warnings stay in the current garden.
        const warnings = [];
        taskCells.forEach(function (taskCell) {
            try { warnings.push.apply(warnings, buildTaskEquipmentWarnings(taskCell, moduleCell)); } // CHANGE
            catch (error) { warnings.push({ type: 'equipment_context_unavailable', severity: 'warning', taskCell, message: 'Task references unavailable: ' + error.message }); } // NEW
        });
        return warnings;
    }

    function chooseBestEquipmentEffect(taskType, quantity, inventory) {
        const taskTypeId = taskType && taskType.id;
        const available = (inventory || []).filter(item => isEquipmentAvailable(item) && (item.relevantTaskTypes || []).includes(taskTypeId)); // CHANGE: inactive rules never contribute savings.
        const effects = [];

        available.forEach(function (item) {
            (item.efficiencyEffects || []).forEach(function (eff) {
                if (eff.taskTypeId !== taskTypeId) return;
                if (!effectAppliesToQuantity(eff, quantity)) return;
                effects.push({ equipment: item, effect: eff });
            });
        });

        const hourEffects = effects.filter(function (entry) {
            return entry.effect.effectType === "hours_multiplier";
        });

        if (hourEffects.length === 0) {
            return {
                hoursMultiplier: 1,
                setupTime: 0,
                cleanupTime: 0,
                allocatedMaintenanceTime: 0,
                selectedEquipment: []
            };
        }

        const stackable = hourEffects.filter(function (entry) { return entry.effect.stackable; });
        const primary = hourEffects.filter(function (entry) { return !entry.effect.stackable; })
            .sort(function (a, b) { return a.effect.multiplier - b.effect.multiplier; })[0];

        let hoursMultiplier = primary ? primary.effect.multiplier : 1;
        const selected = primary ? [primary.equipment] : [];

        stackable.forEach(function (entry) {
            hoursMultiplier *= entry.effect.multiplier;
            selected.push(entry.equipment);
        });

        // Prevent unrealistic estimates from excessive stacking.
        hoursMultiplier = Math.max(0.35, Math.min(2.5, hoursMultiplier));

        return {
            hoursMultiplier,
            setupTime: sumUniqueEquipment(selected, "setupTimeHours"),
            cleanupTime: sumUniqueEquipment(selected, "cleanupTimeHours"),
            allocatedMaintenanceTime: 0,
            selectedEquipment: selected
        };
    }

    function effectAppliesToQuantity(effectRecord, quantity) {
        if (!effectRecord) return false;
        const unit = quantity && quantity.unit;
        const value = coerceNumber(quantity && quantity.value, 0);
        const min = effectRecord.minimumScale;
        const max = effectRecord.maximumScale;

        if (min && min.value > 0 && min.unit && min.unit !== unit) return false; // CHANGE: zero is an unrestricted bound.
        if (min && value < coerceNumber(min.value, 0)) return false;
        if (max && max.value > 0 && max.unit && max.unit !== unit) return false; // CHANGE
        if (max && coerceNumber(max.value, 0) > 0 && value > coerceNumber(max.value, 0)) return false;
        return true;
    }

    function sumUniqueEquipment(items, field) {
        const seen = new Set();
        let total = 0;
        (items || []).forEach(function (item) {
            if (!item || seen.has(item.id)) return;
            seen.add(item.id);
            total += coerceNumber(item[field], 0);
        });
        return total;
    }

    /** Public estimates use explicit selections; merely having a tool never applies its savings. */ // CHANGE
    function estimateTaskHours(taskInput, options = {}) { // CHANGE
        const moduleCell = options.moduleCell || (taskInput.cell && planningGarden(taskInput.cell)) || getActiveGardenModule(); // CHANGE
        if (!moduleCell) return { estimatedHours: null, warnings: [{ type: 'missing_module', message: 'No garden module found.' }] }; // CHANGE
        const original = taskInput.cell; // CHANGE
        const node = original?.value?.cloneNode?.(true) || document.createElement('object'); // CHANGE
        const inputs = { taskTypeId: TASK_ATTRS.TASK_TYPE_ID, quantityBasis: TASK_ATTRS.TASK_QUANTITY_BASIS, quantityValue: TASK_ATTRS.TASK_QUANTITY_VALUE, complexity: TASK_ATTRS.TASK_COMPLEXITY }; // CHANGE
        Object.entries(inputs).forEach(([key, attribute]) => { if (taskInput[key] != null) node.setAttribute(attribute, String(taskInput[key])); }); // CHANGE
        if (taskInput.taskTypeId != null) { const override = readPlanningOverride(original); delete override.taskTypeId; node.setAttribute(TASK_ATTRS.TASK_PLANNING_OVERRIDE, JSON.stringify(override)); } // CHANGE
        const task = original ? Object.create(original) : { parent: moduleCell, getParent: () => moduleCell }; // CHANGE
        task.value = node; // CHANGE
        const context = resolvePlanningContext(task, moduleCell, options); // CHANGE
        const ids = Object.prototype.hasOwnProperty.call(taskInput, 'equipmentIds') ? readEquipmentIds(taskInput.equipmentIds) : readEquipmentIds(context.equipmentIds); // CHANGE
        const estimate = estimatePlanningSelection(context, ids || []); // CHANGE
        return { ...estimate, warnings: original ? buildTaskEquipmentWarnings(original, moduleCell) : context.problems.map(message => ({ type: 'planning_context', message })) }; // CHANGE
    }

    // -------------------------------------------------------------------------
    // Public scheduler-control helper
    // -------------------------------------------------------------------------

    /** Read legacy comma-separated IDs as well as the current JSON array representation. */ // NEW
    function readEquipmentIds(value) { // CHANGE
        if (value == null) return null; // CHANGE
        if (Array.isArray(value)) return uniqueStrings(value); // CHANGE
        try { const parsed = JSON.parse(value); if (parsed === null) return null; if (Array.isArray(parsed)) return uniqueStrings(parsed); } catch (_) { /* Legacy list. */ } // CHANGE
        return splitCsv(value); // CHANGE
    } // CHANGE

    /** Occurrence overrides distinguish inheritance, suggestions (null), and explicitly no tools ([]). */ // NEW
    function readPlanningOverride(cell) { // CHANGE
        try { // CHANGE
            const value = JSON.parse(getCellAttr(cell, TASK_ATTRS.TASK_PLANNING_OVERRIDE) || '{}'); // CHANGE
            return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; // CHANGE
        } catch (_) { return {}; } // CHANGE
    } // CHANGE

    /** Resolve an existing graph cell without creating boards, changing selection, or reading another page. */ // NEW
    function planningCell(id) { // CHANGE
        if (model.getCell) return model.getCell(id); // CHANGE
        let result = null; // CHANGE
        walkCells(model.getRoot(), cell => { if (String(cell.id) === String(id)) result = cell; }); // CHANGE
        return result; // CHANGE
    } // CHANGE

    function gardenAncestor(cell) { // NEW
        const seen = new Set(); // CHANGE
        for (let current = cell; current && !seen.has(current); current = model.getParent(current)) { // CHANGE
            seen.add(current); // CHANGE
            if (getCellAttr(current, 'garden_module') === '1' || getCellAttr(current, 'trellis_garden_module') === '1' || getCellAttr(current, 'module_type') === 'garden') return current; // CHANGE
        } // CHANGE
        return null; // CHANGE
    } // CHANGE

    /** Multiple planting links are intentionally unresolved: combining their quantities would invent a job. */ // NEW
    function linkedPlanningSources(taskCell, moduleCell) { // CHANGE
        return splitCsv(getCellAttr(taskCell, 'linkedTo')).map(planningCell).filter(cell => cell && getCellAttr(cell, 'tiler_group') === '1' && (!moduleCell || gardenAncestor(cell) === moduleCell)); // CHANGE
    } // CHANGE

    function planningGarden(taskCell) { // NEW
        const direct = gardenAncestor(taskCell); // CHANGE
        if (direct) return direct; // CHANGE
        const sources = linkedPlanningSources(taskCell); // CHANGE
        const gardens = Array.from(new Set(sources.map(gardenAncestor).filter(Boolean))); // CHANGE
        return gardens.length === 1 ? gardens[0] : graph.__trellisTaskManager?.gardenForTask?.(taskCell) || null; // CHANGE
    } // CHANGE

    /** Only authored facts enter recommendation context; generic climate/bed defaults are not evidence. */ // NEW
    function resolvePlanningContext(taskCell, moduleCell, options = {}) { // CHANGE
        moduleCell = moduleCell || planningGarden(taskCell); // CHANGE
        if (!moduleCell) return { taskCell, moduleCell: null, problems: ['The task is not linked to one garden.'], taskType: null, quantity: null, inventory: [] }; // CHANGE
        const providedModule = moduleCell; // NEW
        moduleCell = gardenAncestor(moduleCell) || moduleCell; // NEW
        const scope = providedModule !== moduleCell ? providedModule : graph.__trellisReferences?.scopeForConsumer(moduleCell, taskCell) || moduleCell; // CHANGE
        const taskTypes = options.taskTypes || readTaskTypeRegistry(scope); // CHANGE
        const overrides = readPlanningOverride(taskCell); // CHANGE
        const taskTypeId = overrides.taskTypeId || getCellAttr(taskCell, TASK_ATTRS.TASK_TYPE_ID) || ''; // CHANGE
        const taskType = taskTypes.find(item => item.id === taskTypeId); // CHANGE
        const sources = linkedPlanningSources(taskCell, moduleCell); // CHANGE
        const source = sources.length === 1 ? sources[0] : null; // CHANGE
        const problems = []; // CHANGE
        if (!taskType) problems.push('Choose an available task type.'); // CHANGE
        if (sources.length > 1) problems.push('Multiple linked plantings; bed and job size need checking.'); // CHANGE
        let bed = null; // CHANGE
        if (source) { // CHANGE
            for (let parent = model.getParent(source); parent && parent !== moduleCell; parent = model.getParent(parent)) { // CHANGE
                if (window.TrellisGardenBeds?.isGardenBed?.(parent) || getCellAttr(parent, 'garden_bed') === '1') { bed = parent; break; } // CHANGE
            } // CHANGE
            if (!bed) { // CHANGE
                const tiler = window.USL?.plantingGroup || window.USL?.tiler; // CHANGE
                const footprint = tiler?.readPlantingFootprint?.(source); // CHANGE
                const center = footprint && { x: footprint.x + footprint.width / 2, y: footprint.y + footprint.height / 2 }; // CHANGE
                const beds = tiler?.listGardenBeds?.(moduleCell) || []; // CHANGE
                bed = center && beds.map(entry => entry.cell || entry).filter(cell => { // CHANGE
                    const geo = cell.getGeometry?.() || model.getGeometry?.(cell); // CHANGE
                    return geo && center.x >= geo.x && center.x <= geo.x + geo.width && center.y >= geo.y && center.y <= geo.y + geo.height; // CHANGE
                }).sort((a, b) => { const ga = a.getGeometry?.() || model.getGeometry(a), gb = b.getGeometry?.() || model.getGeometry(b); return ga.width * ga.height - gb.width * gb.height; })[0] || null; // CHANGE
            } // CHANGE
        } // CHANGE
        const directBeds = splitCsv(getCellAttr(taskCell, 'linkedTo')).map(planningCell).filter(cell => cell && gardenAncestor(cell) === moduleCell && (window.TrellisGardenBeds?.isGardenBed?.(cell) || getCellAttr(cell, 'garden_bed') === '1')); // NEW
        if (!bed && directBeds.length === 1) bed = directBeds[0]; // NEW
        else if (directBeds.length > 1 || bed && directBeds.some(cell => cell !== bed)) { bed = null; problems.push('Multiple bed links; bed quantity needs checking.'); } // CHANGE
        const rawConditions = bed && getCellAttr(bed, 'bed_conditions_json'); // CHANGE
        let bedConditions = null; // CHANGE
        try { if (rawConditions) bedConditions = JSON.parse(rawConditions); } catch (_) { /* Legacy metadata is optional and does not affect matching. */ } // CHANGE
        const quantities = { tasks: 1 }; // CHANGE
        if (bed) quantities.beds = 1; // CHANGE
        const actualCount = source && (getCellAttr(source, 'plant_count_actual') ?? getCellAttr(source, 'plant_count')); // CHANGE
        if (actualCount != null && actualCount !== '' && Number.isFinite(Number(actualCount)) && Number(actualCount) >= 0) quantities.plants = Number(actualCount); // CHANGE
        const footprint = source ? (window.USL?.plantingGroup || window.USL?.tiler)?.readPlantingFootprint?.(source) : bed && (bed.getGeometry?.() || model.getGeometry?.(bed)); // CHANGE
        const tiler = window.USL?.plantingGroup || window.USL?.tiler; // NEW
        if (footprint && footprint.width >= 0 && footprint.height >= 0 && tiler?.graphUnitsToCm) quantities.m2 = tiler.graphUnitsToCm(footprint.width) * tiler.graphUnitsToCm(footprint.height) / 10000; // CHANGE: reuse canonical geometry conversion.
        const explicitBasis = getCellAttr(taskCell, TASK_ATTRS.TASK_QUANTITY_BASIS); // CHANGE
        const explicitValue = getCellAttr(taskCell, TASK_ATTRS.TASK_QUANTITY_VALUE); // CHANGE
        const hasExplicitQuantity = explicitValue != null && explicitValue !== ''; // CHANGE
        const basis = explicitBasis || taskType?.defaultQuantityBasis; // CHANGE
        const value = hasExplicitQuantity ? Number(explicitValue) : quantities[basis]; // CHANGE
        const quantity = basis && value != null && Number.isFinite(value) && value >= 0 ? { unit: basis, value } : null; // CHANGE
        if (hasExplicitQuantity && explicitBasis && quantity) quantities[explicitBasis] = value; // CHANGE
        let assignees = []; // CHANGE
        try { assignees = JSON.parse(getCellAttr(taskCell, 'task_assignee_role_ids_json') || '[]'); } catch (_) { /* Unknown crew. */ } // CHANGE
        const validAssignees = graph.__trellisTaskManager?.validPlanningAssigneeIds ? graph.__trellisTaskManager.validPlanningAssigneeIds(taskCell) // CHANGE
            : Array.isArray(assignees) ? uniqueStrings(assignees).filter(id => { const cell = planningCell(id); return cell && (getCellAttr(cell, 'role_card') === '1' || /(?:^|;)role_card=1(?:;|$)/.test(cell.getStyle?.() || cell.style || '')); }) : []; // CHANGE
        return { taskCell, moduleCell, scope, source, sources, bed, bedConditions, cropId: getCellAttr(taskCell, 'plant_id') || source && getCellAttr(source, 'plant_id'), taskType, taskTypeId, // CHANGE
            quantities, quantity, crewSize: validAssignees.length || null, problems, // CHANGE
            inventory: (options.inventory || readEquipmentInventory(scope)).map(item => normalizePlanningEquipment(item, taskTypes)), // CHANGE
            capabilityNames: {}, // NEW
            equipmentIds: Object.prototype.hasOwnProperty.call(overrides, 'equipmentIds') ? overrides.equipmentIds : readEquipmentIds(getCellAttr(taskCell, TASK_ATTRS.TASK_EQUIPMENT_IDS)), // CHANGE
            draftPreview: !!options.draftPreview }; // CHANGE
    } // CHANGE

    /** Direct task links establish relevance; availability, crew and scale explain whether a tool can be used. */ // CHANGE
    function assessPlanningTool(eq, context) { // CHANGE
        const taskType = context.taskType; // CHANGE
        const reasons = [], unmet = [], unknown = []; // CHANGE
        if (!taskType) return { equipment: eq, relevant: false, reasons, unmet, unknown, preferenceMatches: 0 }; // CHANGE
        const effectMatch = (eq.efficiencyEffects || []).some(effect => effect.taskTypeId === taskType.id); // CHANGE
        const relevant = (eq.relevantTaskTypes || []).includes(taskType.id); // CHANGE
        if ((eq.relevantTaskTypes || []).includes(taskType.id)) reasons.push('Listed for ' + taskType.name + '.'); // CHANGE
        if (relevant && effectMatch) { // CHANGE
            reasons.push('Has a time rule for this task type.'); // CHANGE
            if (!context.quantity) unknown.push('Set job quantity to check the time rule.'); // CHANGE
            else if (!eq.efficiencyEffects.some(effect => effect.taskTypeId === taskType.id && effectAppliesToQuantity(effect, context.quantity))) reasons.push('Its time-saving rule does not apply at this job size or unit.'); // CHANGE
        } // CHANGE
        if (!isEquipmentAvailable(eq)) unmet.push('Currently ' + labelize(eq.status).toLowerCase() + '.'); // CHANGE
        if (eq.retired || eq.retiredAt) unmet.push('This tool definition is retired.'); // CHANGE
        const availability = eq.availability || {}; // CHANGE
        const taskDate = getCellAttr(context.taskCell, 'assigned_day') || getCellAttr(context.taskCell, 'start'); // CHANGE
        if (availability.from || availability.to) { // CHANGE
            if (!taskDate) unknown.push('Check availability on the task date.'); // CHANGE
            else if (availability.from && taskDate < availability.from || availability.to && taskDate > availability.to) unmet.push('Unavailable on the task date.'); // CHANGE
        } // CHANGE
        if (eq.crewSizeMin >= 1) { // CHANGE
            if (context.crewSize == null) unknown.push('Requires ' + eq.crewSizeMin + (eq.crewSizeMin === 1 ? ' person' : ' people') + '; crew not assigned.'); // CHANGE
            else if (context.crewSize < eq.crewSizeMin) unmet.push('Requires ' + eq.crewSizeMin + ' people; ' + context.crewSize + ' assigned.'); // CHANGE
        } // CHANGE
        if (eq.skillLevelRequired && eq.skillLevelRequired !== 'none') unknown.push('Check operator skill: ' + labelize(eq.skillLevelRequired) + '.'); // CHANGE
        for (const [key, comparison, label] of [['minimumUsefulScale', (a, b) => a < b, 'below'], ['maximumUsefulScale', (a, b) => a > b, 'above']]) { // CHANGE
            const bound = eq[key]; // CHANGE
            if (!(bound?.value > 0)) continue; // CHANGE
            const value = context.quantities[bound.unit]; // CHANGE
            if (value == null) unknown.push('Check job size: ' + labelize(bound.unit) + ' needed.'); // CHANGE
            else if (comparison(value, bound.value)) unmet.push('Job size is ' + label + ' this tool’s useful range.'); // CHANGE
        } // CHANGE
        return { equipment: eq, relevant, reasons, unmet: uniqueStrings(unmet), unknown: uniqueStrings(unknown), preferenceMatches: 0 }; // CHANGE: retained result field for compatibility.

    } // CHANGE

    /** Estimate selected tools only. Extra tools do not imply extra efficiency or crew-based division. */ // NEW
    function estimatePlanningSelection(context, ids) { // CHANGE
        const type = context.taskType, quantity = context.quantity; // CHANGE
        if (!type || !quantity || !Number.isFinite(Number(type.baseHoursPerUnit?.[quantity.unit]))) return { estimatedHours: null, problems: ['Set a supported job quantity to calculate hours.'] }; // CHANGE
        const selected = uniqueStrings(ids || []).map(id => context.inventory.find(eq => eq.id === id)); // CHANGE
        const assessments = selected.filter(Boolean).map(eq => assessPlanningTool(eq, context)); // CHANGE
        const problems = [...context.problems]; // CHANGE
        if (selected.some(eq => !eq)) problems.push('A selected tool is missing from this task’s reference version.'); // CHANGE
        const usable = assessments.filter(result => result.relevant && !result.unmet.length).map(result => result.equipment); // CHANGE
        assessments.forEach(result => problems.push(...(result.unmet.length ? ['Not used in estimate: ' + result.equipment.name + '. ' + result.unmet.join(' ')] : []), ...result.unknown, ...(!result.relevant ? ['Selected tool ' + result.equipment.name + ' does not match this task type and is excluded from the estimate.'] : []))); // CHANGE
        const effect = chooseBestEquipmentEffect(type, quantity, usable); // CHANGE
        const complexity = getCellAttr(context.taskCell, TASK_ATTRS.TASK_COMPLEXITY) || 'normal'; // CHANGE
        const rate = Number(type.baseHoursPerUnit[quantity.unit]) * coerceNumber(type.complexityModifiers?.[complexity], 1);
        const taskOverhead = coerceNumber(type.defaultSetupTimeHours, 0) + coerceNumber(type.defaultCleanupTimeHours, 0);
        const baselineHours = rate * quantity.value + taskOverhead;
        const workHours = rate * quantity.value * effect.hoursMultiplier;
        const setupTime = sumUniqueEquipment(usable, 'setupTimeHours'), cleanupTime = sumUniqueEquipment(usable, 'cleanupTimeHours');
        const fixedHours = taskOverhead + setupTime + cleanupTime;
        const estimatedHours = workHours + fixedHours;
        return { estimatedHours, workHours, fixedHours, equipmentEffect: { ...effect, setupTime, cleanupTime },
            baselineHours, savingsHours: baselineHours - estimatedHours, selectedEquipment: usable, problems: uniqueStrings(problems) };
    } // CHANGE

    /** Deterministic advisory ranking, shared by task overlays and the equipment dialog. */ // NEW
    function recommendForTask(taskCell, moduleCell, options = {}) { // CHANGE
        const context = resolvePlanningContext(taskCell, moduleCell, options); // CHANGE
        const candidates = context.inventory.map(eq => assessPlanningTool(eq, context)).filter(result => result.relevant); // CHANGE
        candidates.forEach(result => { result.estimate = estimatePlanningSelection(context, [result.equipment.id]); }); // CHANGE
        candidates.sort((a, b) => (a.unmet.length > 0) - (b.unmet.length > 0) || (a.unknown.length > 0) - (b.unknown.length > 0) // CHANGE
            || (a.estimate.estimatedHours ?? Infinity) - (b.estimate.estimatedHours ?? Infinity) // CHANGE
            || byName(a.equipment, b.equipment) || a.equipment.id.localeCompare(b.equipment.id)); // CHANGE
        const selectedIds = readEquipmentIds(context.equipmentIds); // CHANGE
        const selected = (selectedIds || []).map(id => candidates.find(result => result.equipment.id === id) || (context.inventory.find(eq => eq.id === id) // CHANGE
            ? assessPlanningTool(context.inventory.find(eq => eq.id === id), context) : { equipment: { id, name: id }, relevant: false, reasons: [], unmet: ['Missing or retired tool in this task’s reference version.'], unknown: [] })); // CHANGE
        return { context, candidates, available: candidates.filter(result => !result.unmet.length), opportunities: candidates.filter(result => result.unmet.length), selected, // CHANGE
            selection: selectedIds, estimate: estimatePlanningSelection(context, selectedIds || []) }; // CHANGE
    } // CHANGE

    /** Garden membership comes from task boards and planting links, rather than a whole-document scan. */ // NEW
    function listPlanningTasks(moduleCell) {
        if (moduleCell?.__detachedInventory) return []; // NEW: never inspect a different open canvas for Home snapshots. // CHANGE
        const manager = graph.__trellisTaskManager; // CHANGE
        if (manager?.listPlanningTasks) return manager.listPlanningTasks(moduleCell); // CHANGE
        const result = []; // CHANGE
        walkCells(model.getRoot(), cell => { // CHANGE
            if (!getCellAttr(cell, TASK_ATTRS.TASK_TYPE_ID) || planningGarden(cell) !== moduleCell) return; // CHANGE
            const state = getCellAttr(cell, 'workflow_state') || getCellAttr(cell, 'task_workflow_state') || getCellAttr(cell, 'status') || ''; // CHANGE
            if (!/DONE|ARCHIV|COMPLETE/i.test(state) && !getCellAttr(cell, 'completed')) result.push(cell); // CHANGE
        }); // CHANGE
        return result; // CHANGE
    } // CHANGE

    function renderTaskTypeControls(container, taskCell, moduleCell, onChange) {
        if (!container || !taskCell || !moduleCell) return;
        const taskTypes = readTaskTypeRegistry(moduleCell);
        const selectedTaskTypeId = getCellAttr(taskCell, TASK_ATTRS.TASK_TYPE_ID) || "";
        const quantityBasis = getCellAttr(taskCell, TASK_ATTRS.TASK_QUANTITY_BASIS) || "";
        const quantityValue = getCellAttr(taskCell, TASK_ATTRS.TASK_QUANTITY_VALUE) || "";
        const complexity = getCellAttr(taskCell, TASK_ATTRS.TASK_COMPLEXITY) || "normal";

        container.innerHTML = "";
        container.appendChild(fieldLabel("Task Type"));
        const taskSel = selectInput(groupedTaskTypeSelectOptions(taskTypes, "", selectedTaskTypeId), selectedTaskTypeId, function () {
            const taskType = taskTypes.find(function (tt) { return tt.id === taskSel.value; });
            const attrs = { [TASK_ATTRS.TASK_TYPE_ID]: taskSel.value };
            if (taskType && !getCellAttr(taskCell, TASK_ATTRS.TASK_QUANTITY_BASIS)) attrs[TASK_ATTRS.TASK_QUANTITY_BASIS] = taskType.defaultQuantityBasis;
            if (!getCellAttr(taskCell, TASK_ATTRS.TASK_COMPLEXITY)) attrs[TASK_ATTRS.TASK_COMPLEXITY] = "normal";
            setCellAttrs(taskCell, attrs);
            if (typeof onChange === "function") onChange();
        });
        container.appendChild(taskSel);

        container.appendChild(fieldLabel("Quantity Basis"));
        const basisInput = textInput(quantityBasis, function () {
            setCellAttrs(taskCell, { [TASK_ATTRS.TASK_QUANTITY_BASIS]: basisInput.value });
            if (typeof onChange === "function") onChange();
        });
        container.appendChild(basisInput);

        container.appendChild(fieldLabel("Quantity"));
        const qtyInput = numberInput(quantityValue, function () {
            setCellAttrs(taskCell, { [TASK_ATTRS.TASK_QUANTITY_VALUE]: qtyInput.value });
            if (typeof onChange === "function") onChange();
        });
        container.appendChild(qtyInput);

        container.appendChild(fieldLabel("Complexity"));
        const complexitySel = selectInput([["simple", "Simple"], ["normal", "Normal"], ["difficult", "Difficult"], ["restoration", "Restoration"]], complexity, function () {
            setCellAttrs(taskCell, { [TASK_ATTRS.TASK_COMPLEXITY]: complexitySel.value });
            if (typeof onChange === "function") onChange();
        });
        container.appendChild(complexitySel);
    }

    // -------------------------------------------------------------------------
    // UI
    // -------------------------------------------------------------------------

    let equipmentFieldId = 0;
    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
.trellis-eq-overlay { position: fixed; inset: 0; z-index: ${TRELLIS_DIALOG_Z}; background: rgba(0,0,0,0.28); display: flex; align-items: center; justify-content: center; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.trellis-eq-dialog { width: min(1480px, calc(100vw - 52px)); height: min(920px, calc(100vh - 52px)); background: var(--trellis-surface-base,#fff); color: var(--trellis-surface-ink,#172018); border-radius: 9px; box-shadow: 0 18px 50px rgba(0,0,0,.32); overflow: hidden; display: flex; flex-direction: column; }
.trellis-eq-header { min-height: 54px; background: var(--trellis-surface-chrome,var(--trellis-surface-canvas,#faf7f0)); color: var(--trellis-surface-ink,#3d352c); display: flex; align-items: center; justify-content: space-between; padding: 0 22px; } /* CHANGE: light dialog chrome shares its canvas; Midnight keeps its header tone. */
.trellis-eq-title { font-size: 18px; font-weight: 650; }
.trellis-eq-close { border: 0; background: transparent; color: var(--trellis-red,#b91c1c); font-size: 24px; cursor: pointer; line-height: 1; }
.trellis-eq-top { padding: 14px 20px; display: grid; grid-template-columns: minmax(160px, 1.5fr) minmax(120px, 1fr) minmax(180px, 1fr); gap: 14px; border-bottom: 1px solid var(--trellis-surface-border,#e6e9e6); background: var(--trellis-surface-base,#fafbfa); } /* CHANGE */
.trellis-eq-module-label { font-size: 12px; color: var(--trellis-surface-muted,#526052); margin-bottom: 6px; }
.trellis-eq-module-box { height: 36px; border: 1px solid var(--trellis-surface-border,#d8ded8); border-radius: 6px; display: flex; align-items: center; padding: 0 12px; background: var(--trellis-surface-base,#fff); font-size: 14px; }
.trellis-eq-tile { border: 1px solid var(--trellis-surface-border,#e0e4e0); border-radius: 7px; background: var(--trellis-surface-base,#fff); padding: 10px 12px; display: flex; gap: 10px; align-items: center; min-width: 0; }
.trellis-eq-tile-icon { font-size: 25px; width: 30px; text-align: center; }
.trellis-eq-tile-main { font-size: 20px; font-weight: 700; line-height: 1.1; }
.trellis-eq-tile-sub { font-size: 12px; color: var(--trellis-surface-ink,#405040); margin-top: 2px; }
.trellis-eq-tabs { padding-inline:20px; } /* CHANGE: shared tabs may grow to multiple rows. */
.trellis-eq-body { flex: 1; min-height: 0; overflow: hidden; display: flex; background: var(--trellis-surface-base,#fff); } /* CHANGE */
.trellis-eq-pane { flex: 1; min-height: 0; display: flex; overflow: hidden; } /* CHANGE */
.trellis-eq-overview { flex-shrink: 0; } /* NEW */
.trellis-eq-overview > summary { display: block; cursor: pointer; padding: 10px 18px; font-size: 13px; background: var(--trellis-surface-base,#fafbfa); border-bottom: 1px solid var(--trellis-surface-border,#e6e9e6); } /* CHANGE: always allow reopening the overview. */
.trellis-eq-list-panel { width: 40%; min-width: 300px; border-right: 1px solid var(--trellis-surface-border,#e3e7e3); padding: 18px; display: flex; flex-direction: column; overflow: hidden; } /* CHANGE */
.trellis-eq-editor-panel { flex: 1; min-width: 0; padding: 18px; overflow: auto; } /* CHANGE */
.trellis-eq-section-title { font-size: 18px; font-weight: 650; margin-bottom: 14px; }
.trellis-eq-toolbar { display: flex; gap: 8px; margin-bottom: 12px; align-items: center; flex-wrap: wrap; }
.trellis-eq-btn { border: 1px solid var(--trellis-surface-border,#d5dcd5); background: var(--trellis-surface-base,#fff); color: var(--trellis-surface-ink,#172018); border-radius: 6px; padding: 7px 12px; cursor: pointer; font-size: 13px; }
.trellis-eq-btn:hover { background: var(--trellis-surface-inset,#f5f7f5); }
.trellis-eq-btn.primary { background: var(--trellis-surface-base,#fff); color: var(--trellis-green,#166534); border-color: var(--trellis-green-border,#188038); }
.trellis-eq-btn.danger { background: #b91c1c; color: #fff; border-color: var(--trellis-red-border,#b91c1c); } /* CHANGE */
.trellis-eq-search { flex: 1; min-width: 160px; border: 1px solid var(--trellis-surface-border,#d5dcd5); border-radius: 6px; height: 34px; padding: 0 9px; }
.trellis-eq-table-wrap { overflow: auto; border: 1px solid var(--trellis-surface-border,#e0e5e0); border-radius: 7px; }
.trellis-eq-catalogue { flex:1; min-width:0; padding:14px; display:flex; flex-direction:column; overflow:auto; }
.trellis-eq-catalogue .trellis-eq-toolbar > input[type="search"] { flex:1; min-width:150px; }
.trellis-eq-catalogue-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr)); gap:10px; min-height:116px; overflow:auto; align-content:start; padding:3px; }
.trellis-eq-catalogue-grid.art { grid-template-columns:repeat(auto-fill,minmax(min(100%,175px),1fr)); }
.trellis-eq-catalogue .trellis-eq-preset { display:flex; gap:8px; align-items:flex-start; padding:12px; background:var(--trellis-surface-base,#fff); color:inherit; border:1px solid var(--trellis-surface-border,#dce1da); border-radius:8px; text-align:left; white-space:normal; font:inherit; cursor:pointer; }
.trellis-eq-preset:hover,.trellis-eq-preset:focus-within,.trellis-eq-preset[aria-pressed=true],.trellis-eq-preset:has(input:checked) { outline:2px solid var(--trellis-green,#46815f); outline-offset:-2px; }
.trellis-eq-catalogue .trellis-eq-preset input[type=checkbox] { width:auto; flex:none; }
.trellis-eq-preset-info { font-size:13px; line-height:1.4; overflow-wrap:anywhere; }
.trellis-eq-preset-info > div { margin-top:5px; }
.trellis-eq-tool-heading { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.trellis-eq-tool-heading .trellis-eq-choose-art { margin-left:auto; }
.trellis-eq-tool-name { display:flex; align-items:center; gap:5px; overflow-wrap:anywhere; }
.trellis-eq-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.trellis-eq-table th { text-align: left; padding: 10px 10px; background: var(--trellis-surface-base,#fbfcfb); border-bottom: 1px solid var(--trellis-surface-border,#e0e5e0); position: sticky; top: 0; z-index: 1; }
.trellis-eq-table td { padding: 9px 10px; border-bottom: 1px solid var(--trellis-surface-border,#edf0ed); vertical-align: top; }
.trellis-eq-table tr.selected { background: var(--trellis-surface-header,#eaf6ed); }
.trellis-eq-table tr:hover { background: var(--trellis-surface-inset,#f5faf6); cursor: pointer; }
.trellis-eq-badge { display: inline-block; border-radius: 4px; padding: 2px 7px; font-size: 12px; border: 1px solid var(--trellis-surface-border,#d6e7d6); background: var(--trellis-green-soft,#edf8ef); color: var(--trellis-green,#0b6732); margin: 0 4px 4px 0; }
.trellis-eq-badge.warn { background: var(--trellis-warning-soft,#fff4e5); color: var(--trellis-warning,#8a4a00); border-color: var(--trellis-warning-border,#f2d4a0); }
.trellis-eq-badge.err { background: var(--trellis-red-soft,#fdecec); color: var(--trellis-red,#961d1d); border-color: var(--trellis-red-border,#f2b6b6); }
.trellis-eq-badge.gray { background: var(--trellis-surface-inset,#f2f4f2); color: var(--trellis-surface-muted,#4c554c); border-color: var(--trellis-surface-border,#d8ded8); }
.trellis-eq-card { border: 1px solid var(--trellis-surface-border,#e0e5e0); border-radius: 8px; background: var(--trellis-surface-base,#fff); margin-bottom: 14px; }
.trellis-eq-card-head { padding: 12px 14px; font-weight: 650; border-bottom: 1px solid var(--trellis-surface-border,#e8ece8); background: var(--trellis-surface-base,#fbfcfb); display: flex; align-items: center; justify-content: space-between; }
.trellis-eq-card-body { padding: 14px; }
.trellis-eq-section { border-top: 1px solid var(--trellis-surface-border,#e4e9e4); margin-top: 14px; } /* NEW */
.trellis-eq-section > summary { cursor: pointer; padding: 12px 0; font-weight: 600; } /* NEW */
.trellis-eq-section-body { padding-bottom: 12px; } /* NEW */
.trellis-eq-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 12px 18px; } /* CHANGE */
.trellis-eq-crew-range { min-width: 0; margin: 0; border: 1px solid var(--trellis-surface-border,#d5dcd5); border-radius: 6px; padding: 10px; } /* NEW */
.trellis-eq-crew-range legend { font-size: 12px; color: var(--trellis-surface-muted,#445044); } /* NEW */
.trellis-eq-crew-inputs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 8px; } /* NEW */
.trellis-eq-form-grid.three { grid-template-columns: repeat(3, minmax(170px, 1fr)); }
.trellis-eq-field label { display: block; font-size: 12px; color: var(--trellis-surface-muted,#445044); margin-bottom: 5px; }
.trellis-eq-field input, .trellis-eq-field select, .trellis-eq-field textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--trellis-surface-border,#d5dcd5); border-radius: 6px; padding: 8px 9px; font: inherit; font-size: 13px; background: var(--trellis-surface-base,#fff); }
.trellis-eq-field textarea { min-height: 68px; resize: vertical; font-family: inherit; }
.trellis-eq-field textarea.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; min-height: 120px; }
.trellis-eq-footer { flex-shrink: 0; min-height: 54px; flex-wrap: wrap; gap: 8px; border-top: 1px solid var(--trellis-surface-border,#dde3dd); display: flex; align-items: center; justify-content: space-between; padding: 0 18px; background: var(--trellis-surface-base,#fafbfa); } /* CHANGE */
.trellis-eq-footer-left, .trellis-eq-footer-right { display: flex; gap: 10px; align-items: center; }
.trellis-eq-empty { padding: 28px; text-align: center; color: var(--trellis-surface-muted,#657065); border: 1px dashed var(--trellis-surface-border,#d6ddd6); border-radius: 8px; background: var(--trellis-surface-base,#fbfcfb); }
.trellis-eq-warning-list { padding: 18px; overflow: auto; width: 100%; }
.trellis-eq-warning { border: 1px solid var(--trellis-surface-border,#e0e5e0); border-radius: 7px; padding: 11px 13px; margin-bottom: 10px; background: var(--trellis-surface-base,#fff); }
.trellis-eq-warning.error { border-color: var(--trellis-red-border,#f0b4b4); background: var(--trellis-red-soft,#fff8f8); }
.trellis-eq-warning.warning { border-color: var(--trellis-warning-border,#f0d59d); background: var(--trellis-warning-soft,#fffaf0); }
.trellis-eq-small-muted { font-size: 12px; color: var(--trellis-surface-muted,#667066); }
.trellis-eq-validation { margin: 12px 18px 0; border: 1px solid var(--trellis-warning-border,#f0d59d); background: var(--trellis-warning-soft,#fffaf0); color: var(--trellis-warning,#5c3b00); border-radius: 7px; padding: 9px 12px; font-size: 12px; }
.trellis-eq-validation.error { border-color: var(--trellis-red-border,#f0b4b4); background: var(--trellis-red-soft,#fff8f8); color: var(--trellis-red,#b91c1c); } /* CHANGE */
.trellis-eq-validation-title { font-weight: 650; margin-bottom: 4px; }
.trellis-eq-validation ul { margin: 5px 0 0 18px; padding: 0; }
.trellis-eq-row-editor { border: 1px solid var(--trellis-surface-border,#e0e5e0); border-radius: 7px; overflow: hidden; margin-top: 10px; }
.trellis-eq-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); gap: 8px; align-items: end; padding: 10px; border-bottom: 1px solid var(--trellis-surface-border,#edf0ed); } /* CHANGE */
.trellis-eq-row:last-child { border-bottom: 0; }
.trellis-eq-row.compact { grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); } /* CHANGE */
.trellis-eq-row label { display: block; font-size: 11px; color: var(--trellis-surface-muted,#445044); margin-bottom: 4px; }
.trellis-eq-row input, .trellis-eq-row select, .trellis-eq-row textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--trellis-surface-border,#d5dcd5); border-radius: 6px; padding: 7px 8px; font: inherit; font-size: 12px; }
.trellis-eq-checklist { border: 1px solid var(--trellis-surface-border,#dce2dc); border-radius: 7px; padding: 9px; background: var(--trellis-surface-base,#fff); max-height: 240px; overflow: auto; }
.trellis-eq-checklist-search { width: 100%; box-sizing: border-box; border: 1px solid var(--trellis-surface-border,#d5dcd5); border-radius: 6px; height: 30px; padding: 0 8px; margin-bottom: 8px; }
.trellis-eq-check-group { border-top: 1px solid var(--trellis-surface-border,#edf0ed); padding-top: 7px; margin-top: 7px; }
.trellis-eq-check-group:first-of-type { border-top: 0; padding-top: 0; }
.trellis-eq-check-group-head { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 650; color: var(--trellis-surface-ink,#283428); padding: 4px 2px; }
.trellis-eq-check-group-head input { width: auto; }
.trellis-eq-check-group-empty { display: none; color: var(--trellis-surface-muted,#778177); font-size: 12px; padding: 5px 2px; }
.trellis-eq-check-option { display: flex; align-items: flex-start; gap: 7px; padding: 5px 2px; font-size: 12px; }
.trellis-eq-check-option input { width: auto; margin-top: 2px; }
.trellis-eq-table-group td { background: var(--trellis-surface-inset,#f6f8f6); color: var(--trellis-surface-ink,#314031); font-weight: 650; }
.trellis-eq-table-subgroup td { background: var(--trellis-surface-base,#fbfcfb); color: var(--trellis-surface-muted,#5f695f); font-size: 12px; font-weight: 650; }
.trellis-eq-id-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.trellis-eq-id-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--trellis-surface-inset,#f3f5f3); border: 1px solid var(--trellis-surface-border,#dbe1db); border-radius: 5px; padding: 6px 8px; }
.trellis-eq-planning-tabs { padding-inline:20px; } /* CHANGE: nested navigation shares the main tab appearance. */
.trellis-eq-task-pane .trellis-eq-list-panel { width: 28%; min-width: 230px; box-sizing: border-box; } /* CHANGE */
.trellis-eq-task-pane .trellis-eq-search { flex: none; width: 100%; min-height: 34px; box-sizing: border-box; margin-bottom: 12px; } /* CHANGE */
.trellis-eq-registry-list { min-height: 0; display: flex; flex-direction: column; } /* CHANGE */
.trellis-eq-task-choice { text-align: left; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; padding: 2px; } /* CHANGE */
.trellis-eq-task-choice[aria-current="true"] { font-weight: 650; } /* CHANGE */
.trellis-eq-actions { position: relative; font-size: 13px; } /* CHANGE */
.trellis-eq-actions > summary { cursor: pointer; padding: 8px; } /* CHANGE */
.trellis-eq-actions > button { display: block; margin: 6px 0; max-width: 100%; white-space: normal; } /* CHANGE */
.trellis-eq-work-time { margin-top: 24px; } /* CHANGE */
.trellis-eq-work-time > .trellis-eq-toolbar { justify-content: space-between; } /* CHANGE */
.trellis-eq-work-time .trellis-eq-section-title { margin: 0; } /* CHANGE */
.trellis-eq-rate-head, .trellis-eq-rate-row { display: grid; grid-template-columns: minmax(100px,1fr) minmax(110px,1.1fr) minmax(65px,.6fr) minmax(90px,1fr); gap: 12px; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--trellis-surface-border,#dde3dd); } /* CHANGE */
.trellis-eq-rate-head { color: var(--trellis-surface-muted,#526052); font-size: 12px; font-weight: 650; } /* CHANGE */
.trellis-eq-rate-row .trellis-eq-field > label { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); } /* CHANGE */
.trellis-eq-rate-row > *, .trellis-eq-field { min-width: 0; } /* CHANGE */
.trellis-eq-rate-row > button { white-space: normal; } /* CHANGE */
.trellis-eq-default-choice { display: flex; align-items: center; gap: 4px; font-size: 12px; } /* CHANGE */
.trellis-eq-retained-rate { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; } /* CHANGE */
.trellis-eq-work-time > .trellis-eq-add-unit { justify-content: flex-start; margin-top: 14px; } /* CHANGE */
.trellis-eq-warning-list { box-sizing: border-box; min-width: 0; } /* CHANGE */
.trellis-eq-footer-left { flex-wrap: wrap; } /* CHANGE */
@media (max-width: 1120px) { .trellis-eq-task-pane .trellis-eq-list-panel { width: auto; min-width: 0; height: 32%; padding: 12px 18px; } .trellis-eq-task-pane .trellis-eq-list-panel > .trellis-eq-section-title { margin-bottom: 6px; } .trellis-eq-task-pane .trellis-eq-toolbar { margin-bottom: 6px; } } /* CHANGE */
@media (max-width: 700px) { .trellis-eq-tabs,.trellis-eq-planning-tabs { padding-inline:12px; } .trellis-eq-task-pane .trellis-eq-list-panel { height: auto; padding: 12px; } .trellis-eq-rate-head { display: none; } .trellis-eq-rate-row { grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 10px; } .trellis-eq-rate-row .trellis-eq-field > label { position: static; width: auto; height: auto; clip-path: none; } .trellis-eq-unit-label { font-weight: 650; } .trellis-eq-rate-row > button { justify-self: start; } } /* CHANGE: preserve shared tab spacing at narrow widths. */
@media (max-width: 1120px) { .trellis-eq-overview > summary { display: list-item; } .trellis-eq-top { grid-template-columns: 1fr 1fr; max-height: 25vh; overflow: auto; } .trellis-eq-pane { flex-direction: column; } .trellis-eq-list-panel { width: auto; min-width: 0; height: 35%; flex-shrink: 0; border-right: 0; border-bottom: 1px solid var(--trellis-surface-border,#e3e7e3); } } /* CHANGE */
@media (max-width: 700px) { .trellis-eq-dialog { width: calc(100vw - 20px); height: calc(100vh - 20px); } .trellis-eq-title { font-size: 16px; } .trellis-eq-header { padding: 0 14px; } .trellis-eq-pane { display: block; overflow: auto; } .trellis-eq-list-panel { height: auto; padding: 12px; } .trellis-eq-section-title { font-size: 16px; margin-bottom: 8px; } .trellis-eq-table-wrap { max-height: 130px; } .trellis-eq-editor-panel { padding: 12px; overflow: visible; } .trellis-eq-footer { padding: 8px 12px; } .trellis-eq-footer-right { flex-wrap: wrap; gap: 6px; } } /* NEW */
.trellis-eq-work-time > p, .trellis-eq-card-body > p, .trellis-eq-section > p { font-size: 13px; line-height: 1.5; color: var(--trellis-surface-muted,#526052); } /* CHANGE: concise supporting text leaves room for the actual estimates. */
@media (min-width: 901px) and (max-width: 1120px) { .trellis-eq-task-pane { flex-direction: row; } .trellis-eq-task-pane .trellis-eq-list-panel { width: 28%; min-width: 230px; height: auto; border-right: 1px solid var(--trellis-surface-border,#dde3dd); } } /* CHANGE: keep the task list usable rather than compressing it into a short strip. */
@media (min-width: 701px) and (max-width: 900px) { .trellis-eq-task-pane .trellis-eq-list-panel { min-height: 230px; } } /* CHANGE */
@media (max-width: 700px) { .trellis-eq-task-pane .trellis-eq-table-wrap { max-height: 160px; } .trellis-eq-task-pane .trellis-eq-table-group td, .trellis-eq-task-pane .trellis-eq-table-subgroup td { padding: 5px 10px; } } /* CHANGE */
`; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        style.textContent += `
.trellis-eq-dialog { --eq-rule:1px solid var(--trellis-surface-border,#ded7cd); --eq-base:var(--trellis-surface-base,#fffdfa); --eq-tint:var(--trellis-surface-header,#f3eee6); --eq-muted:var(--trellis-surface-muted,#665d51); --eq-active:color-mix(in srgb,#4485ff 12%,var(--eq-base)); font-size:14px; line-height:1.4; }
.trellis-eq-dialog .eq-primary:not(:disabled) { background:#166b36!important; color:white!important; border-color:#166b36!important; font-weight:600; padding:8px 15px; }
.trellis-eq-dialog .eq-primary:hover:not(:disabled) { background:#11582c!important; }
.trellis-eq-dialog :focus-visible { outline:2px solid #4187ed; outline-offset:-2px; }
.trellis-eq-dialog .trellis-eq-overview > summary,.eq-inline,.eq-links > summary,.eq-stock .trellis-eq-section > summary { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; cursor:pointer; }
.eq-inline { cursor:auto; }
.trellis-eq-dialog .trellis-eq-overview > summary { padding:8px 20px; flex-wrap:nowrap; }
.trellis-eq-overview > summary div:last-child::after { content:' ⌄'; }
.trellis-eq-overview[open] > summary div:last-child::after { content:' ⌃'; }
.trellis-eq-overview .trellis-eq-top { grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr)); }
.trellis-eq-dialog.eq-approval { width:min(610px,calc(100vw - 32px)); height:auto; max-height:90vh; box-sizing:border-box; padding:22px; gap:12px; }
.eq-approval p { margin:0; }
.eq-approval ul, .eq-approval-details { overflow:auto; margin:0; padding:12px 12px 12px 32px; background:var(--eq-tint); border-radius:6px; }
.eq-approval li { padding:3px 0; }
.eq-approval-details pre { white-space:pre-wrap; overflow-wrap:anywhere; }
.eq-approval-actions { display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end; }
.eq-save-error { color:var(--trellis-danger,#b3261e); overflow-wrap:anywhere; }
.eq-reference { border-top:var(--eq-rule); padding:5px 18px; overflow:auto; max-height:35%; font-size:13px; }
.eq-reference summary { cursor:pointer; }
.eq-stock,.eq-library,.eq-stock *,.eq-library * { box-sizing:border-box; min-width:0; }
.trellis-eq-dialog .eq-stock { flex:1; display:flex; flex-direction:row; overflow:hidden; }
.eq-stock .trellis-eq-list-panel { width:37%; height:auto; gap:12px; padding:16px; border-right:var(--eq-rule); }
.eq-stock .trellis-eq-editor-panel { padding:14px; overflow:auto; }
.eq-stock .trellis-eq-section-title,.eq-stock .trellis-eq-toolbar,.eq-library .trellis-eq-toolbar { margin:0; }
.eq-stock .trellis-eq-table-wrap { flex:1; min-height:0; max-height:none; border:0; border-radius:0; }
.eq-stock .trellis-eq-table { table-layout:fixed; }
.eq-stock .trellis-eq-table td { padding:0; border-bottom:var(--eq-rule); }
.eq-stock .trellis-eq-table tr.selected,.eq-library .trellis-eq-preset:has([aria-current=true]) { background:var(--eq-active); box-shadow:inset 3px 0 #367ceb; }
.eq-item-title,.eq-result { display:flex; gap:12px; text-align:left; align-items:center; width:100%; cursor:pointer; padding:12px 9px; border:0!important; background:transparent!important; color:inherit!important; font:inherit; overflow-wrap:anywhere; white-space:normal; }
.eq-item-info,.eq-current-name { flex:1; overflow-wrap:anywhere; }
.eq-name { font-size:14px; font-weight:650; }
.eq-meta { font-weight:400; font-size:13px; color:var(--eq-muted); margin-left:auto; overflow-wrap:anywhere; }
.eq-stock .trellis-eq-badge,.eq-library .trellis-eq-badge { flex:none; margin:0; white-space:normal; }
.trellis-eq-dialog .eq-loan { background:var(--eq-active); color:inherit; }
.eq-stock .trellis-eq-tool-heading { background:var(--eq-tint); padding:6px 12px; font-size:17px; }
.eq-stock .trellis-eq-card-body { padding:14px; }
.eq-stock .eq-basics { grid-template-columns:minmax(115px,1.5fr) minmax(118px,1fr) 116px minmax(124px,1.15fr); gap:10px; }
.eq-stepper { display:flex; }
.eq-stepper input { text-align:center; appearance:textfield; min-width:42px; padding-inline:2px; border-radius:0; }
.eq-stepper input::-webkit-inner-spin-button { appearance:none; }
.eq-stepper button { flex:0 0 32px; font-size:16px; padding:2px; }
.eq-stepper button:first-child { border-radius:6px 0 0 6px; }
.eq-stepper button:last-child { border-radius:0 6px 6px 0; }
.eq-item-actions { position:relative; }
.eq-item-actions summary { display:block; border:var(--eq-rule); border-radius:6px; cursor:pointer; padding:3px 10px; background:var(--eq-base); }
.eq-item-actions > div { position:absolute; right:0; top:100%; display:grid; gap:8px; padding:8px; background:var(--eq-base); z-index:2; box-shadow:0 4px 14px #0003; border:var(--eq-rule); border-radius:6px; }
.eq-stock .trellis-eq-section { border:var(--eq-rule); margin-top:5px; border-radius:6px; }
.eq-stock .trellis-eq-section > summary,.eq-assumptions > summary { padding:10px 12px; cursor:pointer; border-radius:5px; }
.eq-stock .trellis-eq-section:not(.eq-links) > summary::after { content:'›'; font-size:18px; line-height:1; }
.eq-stock .trellis-eq-section[open]:not(.eq-links) > summary::after { transform:rotate(90deg); }
.eq-stock .trellis-eq-section-body { padding:12px; overflow-wrap:anywhere; }
.eq-stock .trellis-eq-section-body > p:first-child { margin-top:0; }
.eq-stock .trellis-eq-section.eq-links { border:0; border-top:var(--eq-rule); margin:15px 0 8px; border-radius:0; }
.eq-stock .eq-links > summary { padding:10px 0; background:transparent!important; }
.eq-links .eq-meta,.eq-link { color:var(--trellis-blue,#2563eb); text-decoration:underline; font-weight:500; }
.eq-links[open] .eq-meta,.eq-links[open] .eq-link { font-size:0; }
.eq-links[open] .eq-meta::after,.eq-links[open] .eq-link::after { content:'Done'; font-size:14px; }
.eq-links > summary > div:last-child,.eq-chips { width:100%; }
.eq-chips { display:flex; flex-wrap:wrap; gap:6px; font-weight:400; }
.eq-chips .trellis-eq-badge { padding:5px 8px; max-width:100%; overflow-wrap:anywhere; }
.eq-service,.eq-existing,.eq-notice:not(:empty) { padding:9px 12px; background:var(--trellis-green-soft,#edf8ef); color:var(--trellis-green,#126530); border-radius:6px; margin:8px 0; }
.eq-stock [data-section=maintenance] .trellis-eq-form-grid { margin-block:10px; grid-template-columns:repeat(auto-fit,minmax(min(175px,100%),1fr)); }
.eq-stock [data-section=maintenance] input[type=checkbox] { width:auto; }
.eq-library.trellis-eq-catalogue { display:grid; grid-template-columns:37% minmax(0,1fr); grid-template-rows:minmax(0,1fr) auto; padding:0; overflow:hidden; }
.eq-library .eq-results { display:flex; flex-direction:column; gap:10px; padding:15px; border-right:var(--eq-rule); overflow:auto; }
.eq-results .eq-notice:empty { display:none; }
.eq-results .eq-notice:not(:empty) { margin:0; }
.eq-library .eq-results .eq-result { font-size:14px; }
.eq-results .eq-inline .trellis-eq-small-muted { margin-right:auto; }
.eq-results .trellis-eq-toolbar { display:grid; grid-template-columns:1fr 1fr; }
.eq-results .trellis-eq-toolbar input[type=search] { grid-column:1/-1; }
.eq-results select,.eq-results input[type=search],.eq-stock .trellis-eq-toolbar select,.eq-stock .trellis-eq-search { background:var(--eq-base); font:inherit; color:inherit; border:1px solid var(--trellis-control-border,#a28a72); border-radius:6px; padding:7px 8px; }
.eq-results .trellis-eq-catalogue-grid:not(.art) { display:block; overflow:auto; padding:0; flex:1; }
.eq-results .trellis-eq-preset:not(button) { border:0; border-bottom:var(--eq-rule); border-radius:0; padding:0 7px; align-items:center; }
.eq-result { font-weight:600; padding:2px; flex:1; gap:8px; }
.eq-result .trellis-eq-badge { margin-left:auto; }
.eq-group { padding:6px 10px; letter-spacing:0.05em; background:var(--eq-tint); color:var(--eq-muted); text-transform:uppercase; font-size:12px; font-weight:650; }
.eq-preview { padding:14px 22px; display:flex; flex-direction:column; gap:12px; overflow:auto; }
.eq-preview > * { flex:none; }
.eq-intro { display:flex; gap:20px; align-items:center; }
.eq-intro > div { flex:1; }
.eq-intro .trellis-eq-section-title { font-size:23px; margin-bottom:4px; }
.eq-intro p { margin:8px 0; }
.eq-preview .eq-links { padding:12px 0; border-block:var(--eq-rule); }
.eq-preview .eq-links summary { font-size:16px; font-weight:650; }
.eq-preview .trellis-eq-checklist { margin-top:10px; }
.eq-choice { margin:0; border:none; padding:0; display:grid; gap:8px; grid-template-columns:1fr 1fr; }
.eq-choice legend { font-weight:650; font-size:16px; padding:0 0 10px; }
.eq-choice label { padding:10px; display:flex; align-items:center; gap:8px; border:var(--eq-rule); border-radius:6px; cursor:pointer; }
.eq-choice label:has(:checked) { background:var(--eq-active); border-color:#4385f5; }
.eq-choice input { margin:0; width:16px; height:16px; }
.eq-location { grid-template-columns:135px 1fr; }
.eq-assumptions summary { background:var(--eq-tint); }
.eq-preview-actions,.eq-library-actions.trellis-eq-toolbar { display:flex; gap:10px; align-items:center; justify-content:flex-end; flex-wrap:wrap; }
.eq-preview-actions { margin-left:auto; }
.eq-library-actions.trellis-eq-toolbar { grid-column:1/-1; padding:10px 16px; justify-content:flex-start; border-top:var(--eq-rule); }
.eq-preview-actions:empty { display:none; }
.eq-library.eq-art .eq-results { grid-column:1/-1; }
.eq-results-back,.eq-list-back { display:none!important; }
@media (max-width:1060px) {
 .eq-stock .eq-basics { grid-template-columns:1fr 1fr; }
}
@media (max-width:900px) {
 .trellis-eq-dialog .eq-stock .trellis-eq-list-panel,.eq-library.trellis-eq-catalogue { width:100%; grid-template-columns:100%; }
 .eq-library[data-detail=true] .eq-results,.eq-library:not([data-detail=true]) .eq-preview,
 .eq-library:not([data-detail=true]) .eq-preview-actions,.eq-library[data-detail=true] .eq-bulk,
 .eq-stock[data-detail=true] .trellis-eq-list-panel,.eq-stock:not([data-detail=true]) .trellis-eq-editor-panel { display:none; }
 .eq-results-back,.eq-list-back { display:block!important; align-self:start; margin-bottom:8px; }
 .eq-preview { padding:12px; gap:12px; }
 .eq-stock .trellis-eq-editor-panel { padding:10px; }
 .eq-stock .trellis-eq-toolbar select { flex:1; }
 .eq-stock .trellis-eq-list-panel { overflow:auto; }
}
@media (max-width:520px) {
 .eq-stock .eq-basics,.eq-choice,.eq-location { grid-template-columns:1fr; }
 .eq-intro { flex-direction:column; gap:8px; align-items:start; }
 .eq-intro > div { width:100%; }
 .eq-item-title { flex-wrap:wrap; gap:6px; }
 .eq-item-info { min-width:106px; }
 .eq-library .trellis-eq-preset:not(button) { padding-inline:3px; gap:3px; }
 .eq-result { flex-wrap:wrap; }
 .eq-stock .trellis-eq-section > summary { gap:5px; }
 .eq-library .eq-inline { gap:5px; }
 .eq-stock .trellis-eq-section-body { padding:8px; }
 .eq-library-actions.trellis-eq-toolbar { padding:8px; gap:5px; }
}
`;
        document.head.appendChild(style);
    }

    // Reuse accepted IDs across the owner's project. Prefer this garden for duplicate presets.
    function acceptedTools(base, stores) {
        const C = window.TrellisReferenceCore;
        return [base, ...stores.filter(store => store.current !== base.current)]
            .flatMap(store => C.catalog(store, ATTRS.EQUIPMENT_INVENTORY_JSON)?.items || []);
    }

    function equipmentCatalogs(current, accepted) {
        const C = window.TrellisReferenceCore, kind = ATTRS.EQUIPMENT_INVENTORY_JSON;
        const [inventory, taskTypes, capabilities] = current;
        const definition = item => C.catalogDefinition(kind, {items: [item]}).items[0];
        const items = inventory.map(record => {
            const item = normalizeEquipment(record);
            // The editor fills missing legacy defaults. Keep an unchanged sparse definition
            // intact while still detecting genuinely new fields such as an illustration.
            const prior = accepted.find(row => row.id === item.id &&
                C.equal(definition(normalizePlanningEquipment(row, taskTypes)), definition(item)));
            return prior ? {...prior, ...C.operationalOverlay(kind, {items:[item]}).items[0]} : item;
        });
        return {
            equipment_inventory_json: {version: PLUGIN_VERSION, items},
            task_type_registry_json: {version: PLUGIN_VERSION, items: taskTypes.map(normalizeTaskType)},
            equipment_capability_registry_json: {version: PLUGIN_VERSION, items: capabilities.map(normalizeCapability)}
        };
    }

    function equipmentCandidate(base, current, stores = [base]) {
        const C = window.TrellisReferenceCore;
        const catalogs = equipmentCatalogs(current, acceptedTools(base, stores));
        const {updates} = C.equipmentChanges(base, stores, catalogs);
        return C.putCatalogBatch(base, updates, {source:'manual'});
    }

    function openEquipmentDialog(moduleCell, options = {}) {
        if (!options.editTransitionResolved && graph.__trellisSharing?.transitionEditor) return graph.__trellisSharing.transitionEditor(() => openEquipmentDialog(moduleCell, { ...options, editTransitionResolved: true })); // CHANGE // CHANGE: detached snapshots reuse the existing editor.
        moduleCell = moduleCell || getActiveGardenModule();
        if (!moduleCell) {
            alert("Select a Trellis garden module first, or add garden_module=\"1\" to the module cell.");
            return;
        }

        if (!options.detached && !options.ownerWorkspace && window.TrellisOwnerWorkspace) return window.TrellisOwnerWorkspace.open(ui, moduleCell).then(workspace => openEquipmentDialog(moduleCell, { ...options, ownerWorkspace: true, workspace, snapshot: { ...workspace.snapshot, garden: workspace.gardenRef }, save: catalogs => workspace.save({ kind: 'equipment.save', equipment: catalogs.equipment_inventory_json, taskTypes: catalogs.task_type_registry_json, capabilities: catalogs.equipment_capability_registry_json }) })).catch(error => alert(error.message)); // CHANGE: retain the actual garden/task location while saving shared private owner records.

        /** Detached snapshots are authenticated by the main process; native edits follow current garden ownership. */ // CHANGE
        const canEditInventory = () => options.snapshot ? options.snapshot.canEdit !== false : !!graph.__trellisUsers?.isEnabled?.() && !!graph.__trellisUsers.getCurrentUser()?.id && getCellAttr(moduleCell, 'trellis_owner_user_id', '') === graph.__trellisUsers.getCurrentUser().id; // CHANGE
        const references = options.detached ? null : graph.__trellisReferences; // CHANGE
        if (!options.detached && getCellAttr(moduleCell, 'trellis_references_json', '') && references && !references.isDraftReady(moduleCell)) { return references.restoreDraft(moduleCell).then(() => openEquipmentDialog(moduleCell, options)); } // CHANGE: callers await a fully initialized editor. // NEW
        ensureStyles();

        const state = {
            moduleCell,
            inventory: options.snapshot?.equipment?.items || references?.catalog(moduleCell, ATTRS.EQUIPMENT_INVENTORY_JSON, { draft: true })?.items || readEquipmentInventory(moduleCell), // CHANGE // CHANGE: reopen the editor's unsent definitions without exposing them to calculations.
            taskTypes: options.snapshot ? JSON.parse(JSON.stringify(options.snapshot.taskTypes.items)) : references?.catalog(moduleCell, ATTRS.TASK_TYPE_REGISTRY_JSON, { draft: true })?.items || readTaskTypeRegistry(moduleCell), // CHANGE: editable catalogs cannot mutate the detached comparison snapshot.
            capabilities: options.snapshot ? JSON.parse(JSON.stringify(options.snapshot.capabilities.items)) : references?.catalog(moduleCell, ATTRS.CAPABILITY_REGISTRY_JSON, { draft: true })?.items || readCapabilityRegistry(moduleCell), // CHANGE
            activeTab: "inventory",
            lastPlanningTab: 'taskTypes', // CHANGE: preserve the report destination when returning from a tool.
            overviewOpen: {}, // CHANGE: remember independent overview choices for equipment and planning.
            statusFilter: '', detail: false, listScroll: 0,
            contextName: options.snapshot?.garden?.name || (options.detached ? 'My inventory' : getCellLabel(moduleCell)),
            planningTimeUnit: 'minutes', // CHANGE: presentation only; persisted durations remain in hours.
            canEdit: canEditInventory, browser: null,
            definitionStore: options.snapshot?.references,
            definitionStores: options.snapshot?.workspaceReferences || (options.snapshot?.references ? [options.snapshot.references] : []),
            registryFilter: '', // CHANGE: task-list search does not mutate catalogs.
            sectionOpen: {}, // NEW: preserve disclosure state across editor refreshes.
            planningTaskLimit: 20, // NEW: long plans remain usable without omitting access to later tasks.
            selectedEquipmentId: null,
            selectedTaskTypeId: null,
            filter: "",
            taskTypeFilter: "",
            validationReport: null
        };

        state.inventory = state.inventory.map(item => normalizePlanningEquipment(item, state.taskTypes)); // NEW: editor conversions remain detached until explicitly saved.
        state.savedSnapshot = JSON.stringify([state.inventory, state.taskTypes, state.capabilities]); // NEW
        if (state.inventory.length) state.selectedEquipmentId = state.inventory[0].id;
        if (state.taskTypes.length) state.selectedTaskTypeId = state.taskTypes[0].id;

        const overlay = document.createElement("div");
        overlay.className = "trellis-eq-overlay";
        const opener = document.activeElement, priorDialog = ui.dialog; let closed = false; // CHANGE
        overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', 'Equipment & Workload Planning'); overlay.tabIndex = -1; // CHANGE
        function nativeDialogOwnsFocus() { return ui.dialog && ui.dialog !== priorDialog; } // CHANGE: nested host dialogs retain their own focus mechanics.
        function focusableControls() { // CHANGE
            return [...(overlay.querySelector('.eq-approval') || overlay).querySelectorAll('button,input,select,textarea,a[href],[tabindex]')].filter(node => { // CHANGE
                const disclosure = node.closest('details:not([open])'); // CHANGE
                return !node.disabled && node.tabIndex >= 0 && !node.closest('[hidden]') && (!window.matchMedia?.('(max-width: 900px)').matches || node.getClientRects().length > 0) && (!disclosure || disclosure.querySelector('summary')?.contains(node)) && window.getComputedStyle(node).display !== 'none'; // CHANGE
            }); // CHANGE
        } // CHANGE
        function containFocus(event) { if (!closed && !nativeDialogOwnsFocus() && !overlay.contains(event.target) && !event.target.closest?.('[data-trellis-edit-decision]')) (focusableControls()[0] || overlay).focus(); } // CHANGE
        function modalKeydown(event) { // CHANGE
            if (nativeDialogOwnsFocus()) return; // CHANGE
            if (event.key === 'Escape') {
                event.preventDefault(); event.stopPropagation();
                if (cancelApproval) return cancelApproval();
                if (state.saving) return;
                if (state.browser && overlay.querySelector('.eq-library[data-detail="true"]') && window.innerWidth <= 900) overlay.querySelector('.eq-results-back')?.click();
                else if (state.browser || state.reviewing) overlay.querySelector('.trellis-eq-back')?.click();
                else if (state.detail && state.activeTab === 'inventory' && window.innerWidth <= 900) overlay.querySelector('.eq-list-back')?.click();
                else close();
                return;
            }
            if (event.key !== 'Tab') return; // CHANGE
            const controls = focusableControls(), first = controls[0], last = controls.at(-1); // CHANGE
            if (!first || event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); } // CHANGE
        } // CHANGE
        overlay.addEventListener('keydown', modalKeydown); document.addEventListener('focusin', containFocus); // CHANGE
        window.TrellisQuickstartCatalog?.bindSurface(overlay, 'equipment', { gardenId: moduleCell?.id }); // NEW
        overlay.__trellisQuickstartView = {
            isStepApplicable: id => id === 'choose' || canEditInventory(),
            validateGroup: id => id !== 'rules' || validateState(state).errors === 0
        };
        overlay.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        if (options.surfaceTheme === 'parchment') overlay.dataset.trellisSurfaceTheme = 'parchment'; // NEW: library openings carry their own fixed appearance.
        document.body.appendChild(overlay);

        function refreshPreview() { // NEW
            const target = overlay.querySelector('[data-section="plannedTasks"] .trellis-eq-section-body'); // CHANGE
            const selected = state.inventory.find(eq => eq.id === state.selectedEquipmentId); // CHANGE
            if (target && selected) { target.replaceChildren(); renderEquipmentPlannedTasks(target, selected, state, render); } // CHANGE
        } // CHANGE
        let equipmentHold = null; // CHANGE
        function close(closeOptions = {}) { // CHANGE
            if (closed) return; // CHANGE
            if (options.save && state.saving) return;
            if (!closeOptions.resolved && equipmentHold?.dirty?.()) return equipmentHold.transition(() => close({ resolved: true })); // CHANGE
            disposeModal(closeOptions);
        }
        function disposeModal(closeOptions = {}) { // CHANGE
            if (closed) return; // CHANGE
            cancelApproval?.();
            closed = true; equipmentModalDisposers.delete(disposeModal); document.removeEventListener('focusin', containFocus); overlay.removeEventListener('keydown', modalKeydown); // CHANGE
            equipmentHold?.dispose(true); // CHANGE
            model.removeListener?.(refreshPreview); // NEW
            window.removeEventListener('trellisReferencesChanged', refreshPreview); // NEW
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay); // CHANGE
            if (!closeOptions.ownerDisposed && opener?.isConnected) opener.focus(); // CHANGE
        } // CHANGE
        equipmentModalDisposers.add(disposeModal); // CHANGE
        state.close = close; // NEW
        state.openEquipmentSection = (id, section) => state.navigate(() => { // CHANGE: report actions reuse guarded tool editing.
            state.activeTab = 'inventory'; state.selectedEquipmentId = id; // CHANGE
            state.detail = state.revealSelection = true;
            state.filter = state.statusFilter = '';
            render();
            const target = overlay.querySelector('[data-section="' + section + '"]'); // CHANGE
            if (target) { target.open = true; target.scrollIntoView?.({ block: 'nearest' }); } // CHANGE
        }); // CHANGE
        state.touchCatalog = () => equipmentHold?.touch();
        const garden = options.snapshot?.garden;
        if (garden?.diagramId && garden?.gardenId && state.definitionStore && window.TrellisReferenceCore && canEditInventory()) {
            state.acceptedTools = acceptedTools(state.definitionStore, state.definitionStores);
            state.review = async () => {
                if (state.saving) return;
                try {
                    if (!canEditInventory() || !canSaveState(state)) { render(); return; }
                    const C = window.TrellisReferenceCore;
                    const base = state.definitionStore;
                    const candidate = equipmentCandidate(base, [state.inventory, state.taskTypes, state.capabilities], state.definitionStores);
                    if (candidate.current === base.current) return alert('No new definitions to review. Save inventory changes directly.');
                    if (references) {
                        if (references.read(moduleCell).current !== base.current) throw Error('Garden definitions changed. Reopen Equipment before proposing edits.');
                        await references.putDraft(moduleCell, base, candidate);
                        state.reviewing = true; render();
                    } else {
                        if (!window.trellisGardenLibrary?.sendReferenceProposal) throw Error('Open this garden to review equipment definitions.');
                        const target = { diagramId:garden.diagramId, pageId:garden.pageId, gardenId:garden.gardenId };
                        const proposal = C.proposal(base, candidate, options.snapshot.owner?.ownerIdentityId || 'owner', target, target, 'Equipment definitions');
                        if (!confirm('Send new and edited tool and task definitions to this garden for owner review? Inventory status and private notes stay private.')) return;
                        const result = await window.trellisGardenLibrary.sendReferenceProposal({...target, proposal});
                        if (!result.ok) throw Error(result.reason || 'Could not send the proposal.');
                        alert('Review the proposal in the garden’s Reference changes. After acceptance, save this inventory draft.');
                    }
                } catch (error) { alert(error.message); }
            };
        }
        state.navigate = (operation, { editsCatalog = false } = {}) => {
            const learning = graph.__trellisQuickstart?.captureTask?.('inspect:choose'); // NEW // CHANGE: the main tabs, item selection and editor sections share one draft decision.
            const change = () => { // CHANGE
                operation(); // CHANGE
                graph.__trellisQuickstart?.completeTask?.(learning); // NEW: navigation counts only after the native draft transition accepts it.
                if (editsCatalog) state.touchCatalog(); // CHANGE: keep the last committed baseline when navigation creates a draft.
                else equipmentHold?.checkpoint?.(); // CHANGE
                return true; // CHANGE
            }; // CHANGE
            return equipmentHold?.transition ? equipmentHold.transition(change) : change(); // CHANGE
        }; // CHANGE
        state.openTask = async task => { // CHANGE
            await state.navigate(() => { // CHANGE
                if (graph.__trellisTaskManager?.openTaskCard) graph.__trellisTaskManager.openTaskCard(task); // CHANGE
                else { graph.setSelectionCell?.(task); graph.scrollCellToVisible?.(task); } // CHANGE
                close({ resolved: true }); // CHANGE
            }); // CHANGE
        }; // CHANGE
        model.addListener?.('change', refreshPreview); // NEW
        window.addEventListener('trellisReferencesChanged', refreshPreview); // NEW

        // Keep the form mounted, including any unfinished numeric inputs and scroll positions.
        let cancelApproval, pendingGraphApproval, workspaceRevision = options.snapshot?.revision;
        const managed = !!(garden?.diagramId && garden?.gardenId && state.definitionStore && options.workspace?.managed !== false && window.trellisInventories?.read);
        function confirmDefinitions(changes) {
            const C = window.TrellisReferenceCore, previous = document.activeElement;
            const form = overlay.querySelector('.trellis-eq-dialog'), panel = div('trellis-eq-dialog eq-approval');
            const heading = textDiv('trellis-eq-title', 'Approve new equipment');
            const list = document.createElement('ul'), details = div('eq-approval-details');
            details.hidden = true;
            let edited = false;
            for (const [kind, payload] of Object.entries(changes.updates)) {
                const prior = C.catalog(state.definitionStore, kind)?.items || [];
                const current = kind === ATTRS.EQUIPMENT_INVENTORY_JSON ? changes.missing : payload.items;
                const rows = current.slice();
                if (kind !== ATTRS.EQUIPMENT_INVENTORY_JSON) rows.push(...prior.filter(item => !current.some(row => row.id === item.id)));
                const label = kind === ATTRS.EQUIPMENT_INVENTORY_JSON ? 'Tool' : kind === ATTRS.TASK_TYPE_REGISTRY_JSON ? 'Task' : 'Capability';
                for (const row of rows) {
                    const before = prior.find(item => item.id === row.id);
                    const after = current.find(item => item.id === row.id);
                    if (C.equal(before, after)) continue;
                    edited ||= !!before;
                    const name = row.name || row.id;
                    const item = document.createElement('li');
                    item.textContent = label + ' · ' + name + (before ? after ? ' (edited)' : ' (removed)' : '');
                    list.appendChild(item);
                    const diff = document.createElement('pre');
                    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
                    diff.textContent = [...keys].filter(key => !C.equal(before?.[key], after?.[key]) && !(C.OPERATIONAL[kind] || []).includes(key))
                        .map(key => key + ' · ' + [before?.[key], after?.[key]].map(value => value === undefined ? '—' : JSON.stringify(value)).join(' → ')).join('\n');
                    details.append(textDiv('trellis-eq-section-title', name), diff);
                }
            }
            if (edited || !changes.missing.length) heading.textContent = 'Approve equipment changes';
            const actions = div('eq-approval-actions');
            panel.append(heading, paragraph('Approve these definitions for ' + state.contextName + ' before saving your inventory.'), list, details,
                paragraph('Ownership, quantities, costs and personal notes stay private.'), actions);
            return new Promise(resolve => {
                const finish = accepted => {
                    cancelApproval = null;
                    panel.remove();
                    form.inert = false;
                    form.style.display = '';
                    if (previous?.isConnected) previous.focus();
                    resolve(accepted);
                };
                cancelApproval = () => finish(false);
                const back = buttonEl('Back to editing', 'trellis-eq-btn', cancelApproval);
                const expand = buttonEl('Review details', 'trellis-eq-btn', () => {
                    details.hidden = !details.hidden;
                    list.hidden = !details.hidden;
                    expand.textContent = details.hidden ? 'Review details' : 'Hide details';
                    expand.setAttribute('aria-label', expand.textContent);
                    expand.setAttribute('aria-expanded', String(!details.hidden));
                });
                actions.append(back, expand, buttonEl('Approve & save', 'trellis-eq-btn eq-primary', () => finish(true)));
                form.inert = true;
                form.style.display = 'none';
                overlay.appendChild(panel);
                back.focus();
            });
        }

        function guardEditor() {
            options.workspace?.assertCurrent();
            if (closed || equipmentHold?.active?.() === false || references && !references.owner(moduleCell))
                throw Error('The editor or owner changed. Reopen Equipment.');
        }
        async function verifyDefinitions(catalogs) {
            const C = window.TrellisReferenceCore;
            const bridge = window.trellisInventories;
            const refresh = async () => {
                const latest = await bridge.read({garden});
                guardEditor();
                if (!latest.canEdit || !latest.references || workspaceRevision !== latest.revision)
                    throw Error('Inventory or access changed. Keep your draft and check the latest inventory before retrying.');
                return {latest, changes: C.equipmentChanges(latest.references, latest.workspaceReferences || [latest.references], catalogs)};
            };
            const settle = async () => {
                await graph.__trellisSharing.settleObjectEdits();
                guardEditor();
            };
            guardEditor();
            if (pendingGraphApproval && references.read(moduleCell).current === pendingGraphApproval) await settle();
            let {latest, changes} = await refresh();
            if (Object.keys(changes.updates).length) {
                const manifest = state.definitionStore.current;
                if (latest.references.current !== manifest || references && references.read(moduleCell).current !== manifest)
                    throw Error('Garden definitions changed. Check Garden references before retrying this draft.');
                if (!await confirmDefinitions(changes)) return false;
                guardEditor();
                if (references) {
                    const decision = await references.approveEquipment(moduleCell, manifest, changes.updates, guardEditor);
                    pendingGraphApproval = decision.after;
                    await settle();
                } else {
                    await bridge.approveEquipment({garden, baseRevision: workspaceRevision, manifest,
                        catalogs: {...changes.updates, equipment_inventory_json: {version: PLUGIN_VERSION, items: changes.missing}}});
                }
                ({latest, changes} = await refresh());
                if (Object.keys(changes.updates).length)
                    throw Error('Still waiting for accepted definitions. Check the connection and retry Save.');
            }
            pendingGraphApproval = null;
            state.definitionStore = latest.references;
            state.definitionStores = latest.workspaceReferences || [latest.references];
            state.acceptedTools = acceptedTools(state.definitionStore, state.definitionStores);
            return true;
        }

        function saveAll(options) { return equipmentHold?.commit ? equipmentHold.commit(options) : applyEquipment(); } // CHANGE: all submit paths share duplicate protection.
        async function applyEquipment() {
            if (state.saving) return false;
            state.saving = true;
            state.saveError = null;
            state.updateSaveStatus();
            try { return await submitEquipment(); }
            catch (error) { state.saveError = error.message + ' Your draft is still open.'; return false; }
            finally { state.saving = false; state.updateSaveStatus(); }
        }
        async function submitEquipment() {
            const learning = graph.__trellisQuickstart?.captureTask?.('equipment-saved'); // NEW // CHANGE
            if (!canEditInventory()) throw Error('Only the current garden owner may edit inventory.');
            if (equipmentHold) await equipmentHold.acquire();
            if (options.save) { // NEW: keep drafts in the existing dialog when a detached save fails.
                if (!canSaveState(state)) { overlay.querySelector('.trellis-eq-validation')?.replaceWith(renderValidationPanel(state)); return false; } // NEW
                const submitted = JSON.stringify([state.inventory, state.taskTypes, state.capabilities]); // CHANGE: a late detached save cannot bless newer edits as saved.
                const catalogs = equipmentCatalogs([state.inventory, state.taskTypes, state.capabilities], state.acceptedTools || []);
                if (managed && !await verifyDefinitions(catalogs)) return false;
                const saved = await options.save(catalogs);
                if (saved && Object.hasOwn(saved, 'revision')) workspaceRevision = saved.revision;
                graph.__trellisQuickstart?.completeTask?.(learning);
                state.savedSnapshot = submitted;
                state.validationReport = null;
                overlay.querySelector('.trellis-eq-validation')?.replaceWith(renderValidationPanel(state));
                if (JSON.stringify([state.inventory, state.taskTypes, state.capabilities]) !== submitted) return {draftRetained: true};
                equipmentHold?.complete?.();
                return true;
            } // NEW
            // Preserve unmatched legacy preference IDs; missing catalogs must not erase saved data. // CHANGE
            if (!canSaveState(state)) {
                overlay.querySelector('.trellis-eq-validation')?.replaceWith(renderValidationPanel(state)); // CHANGE: keep focused controls and incomplete numeric text intact.
                alert("Fix equipment validation errors before saving.");
                return false;
            }
            try { // CHANGE: all garden catalog edits use the native draft writer.
                window.TrellisReferenceCore.requireGarden(state.moduleCell); // CHANGE
                if (!graph.__trellisReferences) throw new Error('Reference data is still loading.'); // CHANGE
                graph.__trellisReferences.saveCatalogBatch(state.moduleCell, { // CHANGE
                    [ATTRS.EQUIPMENT_INVENTORY_JSON]: { version: PLUGIN_VERSION, items: state.inventory.map(normalizeEquipment) }, // CHANGE
                    [ATTRS.TASK_TYPE_REGISTRY_JSON]: { version: PLUGIN_VERSION, items: state.taskTypes.map(normalizeTaskType) }, // CHANGE
                    [ATTRS.CAPABILITY_REGISTRY_JSON]: { version: PLUGIN_VERSION, items: state.capabilities.map(normalizeCapability) } // CHANGE
                }); // CHANGE
                fireTrellisEvent(EVENTS.WORKLOAD_ASSUMPTIONS_CHANGED, { moduleCell: state.moduleCell }); // CHANGE
            } catch (error) { alert(error.message); return false; } // CHANGE
            state.validationReport = null; overlay.querySelector('.trellis-eq-validation')?.replaceWith(renderValidationPanel(state)); // CHANGE: successful correction clears stale error feedback.
            graph.__trellisQuickstart?.completeTask?.(learning); // NEW
            state.savedSnapshot = JSON.stringify([state.inventory, state.taskTypes, state.capabilities]); equipmentHold?.complete?.(); // CHANGE
            return true;
        }

        async function saveAndClose() { // CHANGE
            if (await saveAll() === true) close(); // CHANGE: newer unsaved entries keep the detached editor open.
        }

        function render() {
            const previousList = overlay.querySelector('.eq-stock .trellis-eq-table-wrap');
            if (previousList?.clientHeight) state.listScroll = previousList.scrollTop;
            overlay.querySelectorAll('.trellis-eq-section[data-section]').forEach(section => { state.sectionOpen[section.dataset.section] = section.open; }); // NEW: capture immediately, before native asynchronous toggle events can close a refreshed section.
            const overview = overlay.querySelector('.trellis-eq-overview'); // CHANGE: capture before an asynchronous toggle event or navigation removes the element.
            if (overview) state.overviewOpen[overview.dataset.area] = overview.open; // CHANGE
            overlay.innerHTML = "";
            const dialog = div("trellis-eq-dialog");
            overlay.appendChild(dialog);

            const title = state.browser ? (state.browser.mode === 'art' ? 'Choose illustration' : 'Equipment library') : 'Equipment';
            overlay.setAttribute('aria-label', title);
            dialog.appendChild(renderHeader(state.browser || state.reviewing ? () => dialog.querySelector('.trellis-eq-back')?.click() : close, title));
            if (!state.browser && !state.reviewing) {
                dialog.appendChild(renderTopSummary(state));
                dialog.appendChild(renderMainTabs(state, render));
            }
            if (state.activeTab !== 'inventory') dialog.appendChild(renderPlanningTabs(state, render)); // CHANGE
            dialog.appendChild(renderValidationPanel(state));

            const body = div("trellis-eq-body");
            dialog.appendChild(body);

            if (state.reviewing) {
                const panel = div('trellis-eq-catalogue'), host = div('');
                panel.append(browseButton('Back to inventory', () => { state.reviewing = false; render(); }, 'Return to the inventory draft.'),
                    paragraph('Send the draft to this garden and review the proposal. After acceptance, return to inventory and save.'), host);
                body.appendChild(panel);
                references.renderChanges(host, {scopeCell: moduleCell}).catch(error => { host.textContent = error.message; });
                return;
            }
            if (state.activeTab === "inventory") body.appendChild(renderInventoryPane(state, render));
            else if (state.activeTab === "taskTypes") body.appendChild(renderTaskTypesPane(state, render));
            else if (state.activeTab === "efficiency") body.appendChild(renderEfficiencyPane(state, render));
            else if (state.activeTab === "maintenance") body.appendChild(renderMaintenancePane(state));
            else if (state.activeTab === "warnings") body.appendChild(renderWarningsPane(state));
            if (!state.browser) {
                if (!options.save) {
                    const review = div('eq-reference');
                    graph.__trellisReferences?.attachEditor?.(review, state.moduleCell);
                    if (review.childElementCount) dialog.appendChild(review);
                }
                dialog.appendChild(renderFooter(state, render, saveAll, saveAndClose, close));
            }
            overlay.dataset.quickstartTab = state.activeTab;
            window.TrellisQuickstartCatalog?.bindControls({
                'equipment-choose': Array.from(dialog.querySelectorAll('.trellis-eq-tabs button,.trellis-eq-browse,.eq-library button,.eq-item-title,.trellis-eq-catalogue input,.trellis-eq-list-panel input,.trellis-eq-table-wrap tr,.trellis-eq-task-choice')),
                'equipment-rules': Array.from(body.querySelectorAll('.trellis-eq-editor-panel input,.trellis-eq-editor-panel select,.trellis-eq-editor-panel textarea,[data-duration-key]')),
                'equipment-save': Array.from(dialog.querySelectorAll('.trellis-eq-footer .trellis-eq-footer-right button'))
            });
            if (!canEditInventory()) { // NEW
                body.querySelectorAll('input, select, textarea, button').forEach(control => { if (!control.dataset.viewControl) control.disabled = true; }); // CHANGE: allow read-only search and report navigation.
                dialog.querySelectorAll('.trellis-eq-footer button').forEach(control => { if (!control.dataset.viewControl) control.disabled = true; }); // CHANGE: imports and defaults cannot modify read-only snapshots.
            } // NEW
            state.updateSaveStatus();
            const list = dialog.querySelector('.eq-stock .trellis-eq-table-wrap');
            if (list) {
                list.scrollTop = state.listScroll;
                if (state.revealSelection) list.querySelector('tr.selected')?.scrollIntoView?.({block:'nearest'});
                state.revealSelection = false;
            }
        }

        const pageId = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        equipmentHold = graph.__trellisSharing?.registerEditor?.({ // CHANGE
             // CHANGE
            kind: 'inventory', title: 'Equipment', element: overlay, targets: [JSON.stringify([pageId, String(moduleCell.id)])], // CHANGE
            isDirty: () => JSON.stringify([state.inventory, state.taskTypes, state.capabilities]) !== state.savedSnapshot, // CHANGE
            capture: () => ({ pageId, objectId: String(moduleCell.id), inventory: state.inventory, taskTypes: state.taskTypes, capabilities: state.capabilities }), // CHANGE
            restore: draft => { // CHANGE: discard can remove the draft record currently being edited.
                if (!draft) return; // CHANGE
                for (const key of ['inventory', 'taskTypes', 'capabilities']) state[key] = JSON.parse(JSON.stringify(draft[key])); // CHANGE
                if (!state.inventory.some(item => item.id === state.selectedEquipmentId)) state.selectedEquipmentId = state.inventory[0]?.id ?? null; // CHANGE
                if (!state.taskTypes.some(item => item.id === state.selectedTaskTypeId)) state.selectedTaskTypeId = state.taskTypes[0]?.id ?? null; // CHANGE
                state.savedSnapshot = JSON.stringify([state.inventory, state.taskTypes, state.capabilities]); // CHANGE
                state.validationReport = null; render(); // CHANGE
            }, // CHANGE
            save: applyEquipment, freeze() { overlay.querySelectorAll('input,select,textarea,button').forEach(control => { control.disabled = true; }); }, discard: () => close({ resolved: true }), // CHANGE
        }); // CHANGE
        state.updateSaveStatus = () => {
            const status = overlay.querySelector('.eq-save-state');
            if (status) status.textContent = state.saveError || (!canEditInventory() ? 'Read only' : state.saving ? 'Saving…'
                : JSON.stringify([state.inventory, state.taskTypes, state.capabilities]) !== state.savedSnapshot ? 'Unsaved changes' : 'All changes saved');
            if (status) status.classList.toggle('eq-save-error', !!state.saveError);
        };
        const touchCatalog = event => {
            if (!event.target.dataset.viewControl && !event.target.closest('.trellis-eq-catalogue')) {
                equipmentHold?.touch();
                state.updateSaveStatus();
            }
        };
        overlay.addEventListener('input', touchCatalog); overlay.addEventListener('change', touchCatalog); // CHANGE
        render();
        (focusableControls()[0] || overlay).focus(); // CHANGE
    }

    function renderHeader(close, title) {
        const header = div("trellis-eq-header");
        header.appendChild(textDiv("trellis-eq-title", title)); // CHANGE
        const button = buttonEl("×", "trellis-eq-close", close, "Close", "close"); // CHANGE
        button.title = "Close";
        header.appendChild(button);
        return header;
    }

    function renderTopSummary(state) {
        const overview = document.createElement('details'); // NEW: the overview can collapse to leave editing room in compact windows.
        const area = state.activeTab === 'inventory' ? 'equipment' : 'planning'; // CHANGE
        overview.className = 'trellis-eq-overview'; overview.dataset.area = area; overview.open = state.overviewOpen[area] ?? false; // CHANGE
        overview.addEventListener('toggle', () => { state.overviewOpen[area] = overview.open; }); // CHANGE
        const label = document.createElement('summary'); // NEW
        const summary = calculateSummary(state);
        const counts = summary.itemCount + (summary.itemCount === 1 ? ' entry' : ' entries');
        label.append(textDiv('', state.contextName + ' · ' + counts + ' · ' + summary.ownedCount + ' owned · ' +
            state.inventory.reduce((n,eq) => n + (eq.status === 'wishlist' ? units(eq) : 0),0) + ' on wishlist'), textDiv('', 'Overview'));
        const top = div('trellis-eq-top');
        top.appendChild(summaryTile("🔧", formatHours(summary.annualMaintenanceHours), "Annual Maintenance", "Estimate")); // CHANGE
        top.appendChild(summaryTile("$", "$" + summary.annualMaintenanceCost.toFixed(0), "Annual Maintenance", "Estimate", "Estimated yearly recurring maintenance cost from maintenance settings.")); // CHANGE
        top.appendChild(summaryTile("$", "$" + summary.yearlyReplacementReserve.toFixed(0), "Yearly Replacement", "Reserve Estimate", "Estimated yearly reserve to replace owned equipment: replacement cost divided by expected lifespan.")); // CHANGE
        overview.append(label, top);
        return overview;
    }

    function units(eq) {
        return Number.isSafeInteger(eq.quantity) && eq.quantity > 0 ? eq.quantity : 1;
    }

    function nextMaintenance(eq) {
        const frequency = eq.maintenanceFrequency;
        if (!eq.lastMaintenanceDate || frequency?.basis !== 'year' || !(frequency.every > 0)) return '';
        const months = frequency.every * 12;
        if (!Number.isInteger(months) || !isIsoDate(eq.lastMaintenanceDate)) return '';
        const [year, month, day] = eq.lastMaintenanceDate.split('-').map(Number);
        const index = month - 1 + months;
        const y = year + Math.floor(index / 12), m = index % 12 + 1;
        return y <= 9999 ? formatIsoDate(y, m, Math.min(day, daysInMonth(y, m))) : '';
    }

    function maintenanceDue(eq) {
        const due = nextMaintenance(eq), now = new Date();
        return !!due && eq.status !== 'wishlist' && due < formatIsoDate(now.getFullYear(), now.getMonth()+1, now.getDate());
    }

    function calculateSummary(state) {
        return {
            itemCount: state.inventory.length,
            ownedCount: state.inventory.reduce((n, eq) => n + (eq.status === 'owned' ? units(eq) : 0), 0),
            annualMaintenanceHours: state.inventory.reduce(function (sum, eq) { return sum + annualMaintenanceHours(eq); }, 0),
            annualMaintenanceCost: state.inventory.reduce(function (sum, eq) { return sum + annualMaintenanceCost(eq); }, 0),
            yearlyReplacementReserve: state.inventory.reduce(function (sum, eq) { return sum + yearlyReplacementReserve(eq); }, 0)
        };
    }

    function annualMaintenanceHours(eq) {
        if (!eq || eq.status === "unavailable" || eq.status === "wishlist") return 0;
        if (!eq.maintenanceFrequency || eq.maintenanceFrequency.basis !== "year") return units(eq) * coerceNumber(eq.maintenanceTimeHours, 0);
        const every = coerceNumber(eq.maintenanceFrequency.every, 1);
        return units(eq) * coerceNumber(eq.maintenanceTimeHours, 0) / (every > 0 ? every : 1);
    }

    function annualMaintenanceCost(eq) {
        if (!eq || eq.status === "unavailable" || eq.status === "wishlist") return 0;
        if (!eq.maintenanceFrequency || eq.maintenanceFrequency.basis !== "year") return units(eq) * coerceNumber(eq.maintenanceCost, 0);
        const every = coerceNumber(eq.maintenanceFrequency.every, 1);
        return units(eq) * coerceNumber(eq.maintenanceCost, 0) / (every > 0 ? every : 1);
    }

    function yearlyReplacementReserve(eq) {
        if (!eq || (eq.status !== "owned" && eq.status !== "needs_repair")) return 0;
        const lifespan = coerceWholeYears(eq.expectedLifespanYears, 0);
        if (lifespan <= 0) return 0;
        return units(eq) * Math.max(0, coerceNumber(eq.replacementCost, 0)) / lifespan;
    }

    function summaryTile(icon, main, line1, line2, tooltip) {
        const tile = div("trellis-eq-tile");
        const help = tooltip || `${line1} ${line2}`;
        applyTooltip(tile, help);
        tile.appendChild(textDiv("trellis-eq-tile-icon", icon));
        const text = div("");
        text.appendChild(textDiv("trellis-eq-tile-main", main));
        text.appendChild(textDiv("trellis-eq-tile-sub", line1));
        text.appendChild(textDiv("trellis-eq-tile-sub", line2));
        tile.appendChild(text);
        tile.setAttribute("aria-label", `${main} ${line1} ${line2}. ${help}`);
        return tile;
    }

    function renderMainTabs(state, render) {
        const tabs = div("trellis-eq-tabs trellis-dialog-tabs"); // CHANGE
        tabs.appendChild(buttonEl('My tools', 'trellis-eq-tab' + (state.activeTab === 'inventory' ? ' active' : ''), () => { if (state.activeTab !== 'inventory') state.navigate(() => { state.activeTab = 'inventory'; render(); }); }, 'Configure tools and see their planned uses.', 'neutral')); // CHANGE
        tabs.appendChild(buttonEl('Planning settings', 'trellis-eq-tab' + (state.activeTab !== 'inventory' ? ' active' : ''), () => { if (state.activeTab === 'inventory') state.navigate(() => { state.activeTab = state.lastPlanningTab; render(); }); }, 'Edit task types and review planning reports.', 'neutral')); // CHANGE
        tabs.setAttribute('aria-label', 'Equipment dialog sections'); // CHANGE
        tabs.querySelectorAll('button').forEach(button => { button.classList.add('trellis-dialog-tab'); button.setAttribute('aria-current', button.classList.contains('active') ? 'page' : 'false'); }); // CHANGE
        return tabs;
    }

    /** Visible destinations distinguish the task editor from read-only reports. */ // CHANGE
    function renderPlanningTabs(state, render) { // CHANGE
        const tabs = div('trellis-eq-planning-tabs trellis-dialog-tabs'); tabs.setAttribute('aria-label', 'Planning settings'); // CHANGE
        [['taskTypes', 'Task types'], ['efficiency', 'Tool time rules'], ['maintenance', 'Maintenance & costs'], ['warnings', 'Warnings']].forEach(([key, label]) => { // CHANGE
            const button = buttonEl(label, 'trellis-eq-btn' + (state.activeTab === key ? ' active' : ''), () => { // CHANGE
                const overlay = tabs.closest('.trellis-eq-overlay'); // CHANGE
                if (state.activeTab !== key) state.navigate(() => { state.activeTab = key; state.lastPlanningTab = key; render(); overlay.querySelector('[data-planning-tab="' + key + '"]')?.focus(); }); // CHANGE
            }, key === 'taskTypes' ? 'Edit task details, work units and time estimates.' : 'View report: ' + label, 'neutral'); // CHANGE
            button.classList.add('trellis-dialog-tab'); button.dataset.planningTab = key; button.setAttribute('aria-current', state.activeTab === key ? 'page' : 'false'); tabs.appendChild(button); // CHANGE
        }); // CHANGE
        return tabs; // CHANGE
    } // CHANGE

    function renderValidationPanel(state) {
        const report = state.validationReport;
        const panel = div("trellis-eq-validation" + (report && report.errors ? " error" : ""));
        if (!report || (!report.errors && !report.warnings)) {
            panel.style.display = "none";
            return panel;
        }
        panel.appendChild(textDiv("trellis-eq-validation-title", `${report.errors} error(s), ${report.warnings} warning(s)`));
        const list = document.createElement("ul");
        report.items.slice(0, 8).forEach(function (item) {
            const li = document.createElement("li");
            li.style.color = item.severity === 'error' ? 'var(--trellis-red,#b91c1c)' : 'var(--trellis-warning,#92400e)'; // CHANGE: warnings stay amber in a report with errors.
            li.textContent = item.message;
            list.appendChild(li);
        });
        if (report.items.length > 8) {
            const li = document.createElement("li");
            li.textContent = `${report.items.length - 8} more issue(s).`;
            list.appendChild(li);
        }
        panel.appendChild(list);
        return panel;
    }

    function equipmentThumbnail(item, size) {
        const holder = document.createElement('span');
        holder.setAttribute('aria-hidden', 'true');
        holder.className = 'trellis-equipment-art';
        holder.style.cssText = 'display:inline-grid;place-items:center;vertical-align:middle;flex:none;width:' + size + 'px;height:' + size + 'px;';
        const key = item.illustrationId ?? PRESETS.get(item.presetId || item.id)?.illustrationId;
        const fallback = () => {
            const glyphs = { irrigation: '💧', sowing: '🌱', harvesting: '🧺', storage: '📦', hauling: '🛒',
                maintenance: '🧹', pruning: '✂', digging: '⛏', safety: '🧤', automation: '⚙', tillage: '⛏',
                soil_amendments: '🍂', hand_tool: '🔧' };
            holder.textContent = Object.hasOwn(glyphs, item.category) ? glyphs[item.category] : '🧰';
            holder.style.fontSize = Math.floor(size * 0.64) + 'px';
        };
        if (!ARTWORK.has(key)) fallback();
        else {
            const image = document.createElement('img');
            image.alt = ''; image.width = image.height = size; image.decoding = 'async';
            image.onerror = fallback;
            image.src = 'img/equipment/' + key + '.webp';
            holder.appendChild(image);
        }
        return holder;
    }

    function browseButton(label, click, tip) {
        const button = buttonEl(label, 'trellis-eq-btn', click, tip, 'neutral');
        button.dataset.viewControl = 'true';
        if (label === 'Back to inventory') button.classList.add('trellis-eq-back');
        return button;
    }

    function openCatalogue(state, render, mode) {
        state.browser = { mode, selected: new Set(), drafts: new Map(), query: '', category: '', work: '', active: mode === 'custom' ? 'custom' : '' };
        render();
        document.querySelector(mode === 'custom' ? '.eq-preview input' : '.trellis-eq-catalogue input[type="search"]')?.focus();
    }

    function libraryItem(state, definition) {
        // After approval use the accepted definition and its identity, even if it was edited during review.
        const accepted = state.acceptedTools || [];
        const reviewed = definition && accepted.find(row => (row.presetId || row.id) === definition.id && !state.inventory.some(item => item.id === row.id));
        if (reviewed) return normalizeEquipment({...reviewed, notes: definition.notes, purchaseCost: definition.purchaseCost});
        const item = definition ? clone(definition) : equipment({name: 'New Equipment', taskTypeLinksVersion: 1});
        item.id = makeId('eq', item.name);
        return item;
    }

    function showTool(state, id, render) {
        state.browser = null;
        state.detail = state.revealSelection = true;
        state.filter = state.statusFilter = state.taskTypeFilter = '';
        state.selectedEquipmentId = id;
        render();
        document.querySelector('.eq-basics input')?.focus();
    }

    function addEquipment(state, render, newItems, another = false) {
        if (!state.canEdit() || !newItems.length) return;
        const missing = new Set(newItems.flatMap(item => [...item.relevantTaskTypes, ...item.efficiencyEffects.map(rule => rule.taskTypeId)]));
        state.taskTypes.forEach(type => missing.delete(type.id));
        const needed = DEFAULT_TASK_TYPES.filter(type => missing.has(type.id));
        if (needed.length) {
            if (!confirm('Also add required task types? ' + needed.map(type => type.name).join(', '))) return;
            state.taskTypes = mergeDefaults(state.taskTypes, clone(needed), normalizeTaskType);
            const capabilities = new Set(needed.flatMap(type => [...type.requiredCapabilities, ...type.optionalCapabilities, ...type.recommendedCapabilities]));
            state.capabilities = mergeDefaults(state.capabilities, clone(DEFAULT_CAPABILITIES.filter(c => capabilities.has(c.id))), normalizeCapability);
        }
        state.inventory.push(...newItems);
        state.touchCatalog();
        if (!another) return showTool(state, newItems[0].id, render);
        state.selectedEquipmentId = newItems[0].id;
        state.filter = state.statusFilter = state.taskTypeFilter = '';
        state.detail = false;
        state.revealSelection = true;
        const browser = state.browser;
        browser.selected.delete(browser.active);
        browser.drafts.delete(browser.active);
        browser.notice = newItems[0].name + ' added to your draft.';
        browser.active = '';
        browser.mode = 'tools';
        render();
        document.querySelector('.trellis-eq-catalogue input[type=search]')?.focus();
    }

    function quantityField(item, change = () => {}) {
        const wrap = div('eq-stepper');
        const input = wholeNumberInput(Number.isFinite(item.quantity) ? item.quantity : '', () => { item.quantity = input.valueAsNumber; change(); });
        input.min = '1';
        input.setAttribute('aria-label', 'Quantity');
        function step(amount) {
            const button = buttonEl(amount < 0 ? '−' : '+', 'trellis-eq-btn', () => {
                input.value = Math.max(1, units(item) + amount);
                input.dispatchEvent(new window.Event('input', {bubbles:true}));
            }, amount < 0 ? 'Decrease quantity' : 'Increase quantity');
            button.setAttribute('aria-label', button.title);
            return button;
        }
        wrap.append(step(-1), input, step(1));
        return field('Quantity', wrap);
    }

    function taskChips(ids, name) {
        const chips = div('eq-chips');
        for (const id of ids) chips.appendChild(textDiv('trellis-eq-badge', '✓ ' + name(id)));
        if (!ids.length) chips.textContent = 'Choose task types';
        return chips;
    }

    function matchingRecords(state, preset) {
        return state.inventory.filter(row => (row.presetId || row.id) === preset.id);
    }

    function libraryPreview(state, render, types, preset, panel, back) {
        const browser = state.browser, key = browser.active;
        const preview = panel.querySelector('.eq-preview');
        const actions = panel.querySelector('.eq-preview-actions');
        actions.replaceChildren();
        preview.replaceChildren(back);
        preview.scrollTop = 0;
        if (!preset && key !== 'custom') {
            preview.appendChild(textDiv('trellis-eq-empty', 'Select a tool or create a custom tool.'));
            return;
        }
        if (!browser.drafts.has(key)) {
            const draft = libraryItem(state, preset);
            draft.status = draft.acquisitionMode = '';
            if (!preset) draft.name = '';
            browser.drafts.set(key, draft);
        }
        const item = browser.drafts.get(key);
        const summary = div('eq-intro'), info = div('');
        summary.append(equipmentThumbnail(item, 136), info);
        if (preset) {
            info.append(textDiv('trellis-eq-section-title', item.name), textDiv('trellis-eq-small-muted', labelize(item.category)),
                paragraph(item.notes), textDiv('trellis-eq-small-muted', equipmentSuitabilitySummary(item)));
        } else {
            info.append(field('Name', textInput(item.name, e => { item.name = e.target.value; validate(); })),
                field('Category', selectInput(EQUIPMENT_CATEGORIES.map(optPair), item.category, e => { item.category = e.target.value; })));
        }
        preview.appendChild(summary);
        for (const record of preset ? matchingRecords(state, preset) : []) {
            const existing = div('eq-inline eq-existing');
            existing.append(textDiv('', record.name + ' · ' + labelize(record.status) + ' × ' + units(record)),
                browseButton('View in inventory', () => showTool(state, record.id, render), 'Edit this entry to change status or quantity.'));
            preview.appendChild(existing);
        }
        const links = document.createElement('details'), label = document.createElement('summary');
        label.append(textDiv('eq-inline', 'Helps with'), textDiv('eq-link', state.canEdit() ? 'Edit tasks' : ''));
        const tags = div('');
        const refreshTags = () => tags.replaceChildren(taskChips(item.relevantTaskTypes, id => types.get(id)?.name || id));
        refreshTags();
        label.appendChild(tags);
        links.className = 'eq-links';
        links.appendChild(label);
        if (state.canEdit()) {
            let filter = '';
            const choices = div('');
            function refreshChoices(ids, checked) {
                const focus = document.activeElement?.value;
                if (ids) item.relevantTaskTypes = updateCheckedLists(item.relevantTaskTypes, ids, checked);
                refreshTags();
                choices.replaceChildren(renderGroupedChecklist(groupedTaskTypeOptions([...types.values()], item.relevantTaskTypes, item.category),
                    item.relevantTaskTypes, filter, value => { filter = value; }, (id, value) => refreshChoices([id], value), refreshChoices));
                if (ids) [...choices.querySelectorAll('input')].find(input => input.value === focus)?.focus();
            }
            links.ontoggle = () => { if (links.open && !choices.childElementCount) refreshChoices(); };
            links.appendChild(choices);
        }
        if (state.canEdit()) preview.appendChild(links);
        else preview.append(textDiv('eq-inline', 'Helps with'), tags);
        const add = buttonEl('Add tool', 'trellis-eq-btn eq-primary', () => submit(false), 'Add this tool to the inventory draft.', 'add');
        const another = buttonEl('Add another', 'trellis-eq-btn', () => submit(true), 'Add this tool and continue browsing.', 'add');
        function validate() {
            add.disabled = another.disabled = !state.canEdit() || !item.status || !trim(item.name) ||
                !Number.isSafeInteger(item.quantity) || item.quantity < 1;
        }
        function submit(more) {
            validate();
            if (!add.disabled) addEquipment(state, render, [normalizeEquipment(item)], more);
        }
        if (state.canEdit()) {
            const group = document.createElement('fieldset');
            group.className = 'eq-choice';
            const legend = document.createElement('legend');
            legend.textContent = 'How will you get it?';
            group.appendChild(legend);
            for (const [value, title] of [['owned','I have it'],['borrowed','I borrow it'],['rented','I rent it'],['wishlist','Add to wishlist']]) {
                const radio = document.createElement('input'), option = document.createElement('label');
                radio.type = 'radio'; radio.name = 'equipment-availability'; radio.value = value; radio.checked = item.status === value;
                radio.onchange = () => { item.status = item.acquisitionMode = value; validate(); };
                option.append(radio, title); group.appendChild(option);
            }
            const fields = div('trellis-eq-form-grid eq-location');
            fields.append(quantityField(item, validate), field('Storage location', textInput(item.storageLocation, e => { item.storageLocation = e.target.value; })));
            preview.append(group, fields);
        }
        const assumptions = document.createElement('details'), heading = document.createElement('summary');
        heading.textContent = 'Planning details · ' + estimateOrigin(item, preset);
        assumptions.className = 'eq-assumptions';
        assumptions.append(heading, paragraph('Setup ' + Math.round(item.setupTimeHours*60) + ' min · Cleanup ' + Math.round(item.cleanupTimeHours*60) + ' min'));
        const scale = bound => bound.value + ' ' + planningUnitLabel(bound.unit);
        for (const rule of item.efficiencyEffects) {
            const description = (types.get(rule.taskTypeId)?.name || rule.taskTypeId) + ' · ' +
                Math.round(Math.abs(1-rule.multiplier)*100) + (rule.multiplier > 1 ? '% more' : '% less') +
                ' work from ' + scale(rule.minimumScale) + (rule.maximumScale ? ' to ' + scale(rule.maximumScale) : '');
            const line = paragraph('');
            const update = () => { line.textContent = description + (item.relevantTaskTypes.includes(rule.taskTypeId) ? '' : ' · Inactive'); };
            links.addEventListener('change', update);
            update();
            assumptions.appendChild(line);
        }
        preview.appendChild(assumptions);
        if (state.canEdit()) {
            actions.append(another, add);
            validate();
        }
    }

    function renderEquipmentCatalogue(state, render) {
        const browser = state.browser, choosing = browser.mode === 'art';
        const selected = state.inventory.find(item => item.id === state.selectedEquipmentId);
        const panel = div('trellis-eq-catalogue eq-library' + (choosing ? ' eq-art' : ''));
        const results = div('eq-results'), preview = div('eq-preview');
        panel.dataset.detail = String(browser.mode === 'custom');
        const back = browseButton('← Back to results', () => {
            panel.dataset.detail = 'false';
            (grid.querySelector('[aria-current=true]') || search).focus();
        }, 'Return to library results.');
        back.classList.add('eq-results-back');
        const toolbar = div('trellis-eq-toolbar');
        const search = document.createElement('input');
        search.type = 'search'; search.value = browser.query; search.placeholder = 'Search tools or tasks';
        const work = selectInput([['', 'All work categories'], ...Array.from(WORK_CATEGORIES).filter(([id]) => id !== 'general')], browser.work, refresh);
        const type = selectInput([['', 'All tool types'], ...EQUIPMENT_CATEGORIES.filter(id => EQUIPMENT_PRESETS.some(eq => eq.category === id)).map(optPair)], browser.category, refresh);
        for (const [control, label] of [[search, search.placeholder], [work, 'Work category'], [type, 'Tool classification']]) {
            control.setAttribute('aria-label', label); control.dataset.viewControl = 'true'; toolbar.appendChild(control);
        }
        const close = () => {
            state.browser = null; render();
            document.querySelector(choosing ? '.trellis-eq-choose-art' : '.trellis-eq-browse')?.focus();
        };
        const count = textDiv('trellis-eq-small-muted', ''); count.setAttribute('role', 'status');
        const grid = div('trellis-eq-catalogue-grid' + (choosing ? ' art' : ''));
        const actions = div('trellis-eq-toolbar');
        const apply = buttonEl('Add to wishlist', 'trellis-eq-btn', () => {
            const chosen = EQUIPMENT_PRESETS.filter(item => browser.selected.has(item.id)).map(definition => ({
                ...libraryItem(state, definition), status: 'wishlist', acquisitionMode: 'wishlist'
            }));
            addEquipment(state, render, chosen);
        }, 'Add the selected presets to your inventory draft as wishlist items.', 'add');
        const changeArt = key => { selected.illustrationId = key; state.touchCatalog(); close(); };
        actions.appendChild(browseButton('Back to inventory', close, 'Close the browser without adding tools.'));
        if (choosing) actions.appendChild(buttonEl('Use category icon', 'trellis-eq-btn', () => changeArt(''), 'Use a generic icon for this tool category.', 'neutral'));
        else {
            apply.classList.add('eq-bulk');
            actions.append(apply,div('eq-preview-actions'));
        }

        function status() {
            apply.disabled = !state.canEdit() || !browser.selected.size;
            apply.textContent = 'Add to wishlist (' + browser.selected.size + ')';
            apply.setAttribute('aria-label', apply.textContent);
            const total = grid.querySelectorAll('.trellis-eq-preset').length;
            count.textContent = total ? total + ' of ' + EQUIPMENT_PRESETS.length + ' tools' : 'No matching tools. Try another search or clear filters.';
        }
        const types = new Map([...BUILTIN_TYPES, ...state.taskTypes.map(item => [item.id, item])]);
        function refresh() {
            browser.query = search.value; browser.work = work.value; browser.category = type.value;
            const terms = browser.query.toLowerCase().trim().split(/\s+/);
            grid.replaceChildren();
            let group = '', first;
            const ordered = EQUIPMENT_PRESETS.slice().sort((a,b) => labelize(a.category).localeCompare(labelize(b.category)) || byName(a,b));
            for (const eq of ordered) {
                if (browser.category && eq.category !== browser.category) continue;
                const jobs = eq.relevantTaskTypes.map(id => types.get(id));
                const groups = eq.relevantTaskTypes.map(id => BUILTIN_TYPES.get(id).category);
                if (browser.work && !groups.includes(browser.work)) continue;
                const names = jobs.map(t => t.name).join(', ');
                const match = [eq.name, eq.aliases, eq.notes, labelize(eq.category), names, ...groups.map(groupLabel)].join(' ').toLowerCase();
                if (!terms.every(term => match.includes(term))) continue;
                first ||= eq;
                if (!choosing && eq.category !== group) {
                    group = eq.category;
                    grid.appendChild(textDiv('eq-group', labelize(group)));
                }
                const tile = document.createElement(choosing ? 'button' : 'div');
                tile.className = 'trellis-eq-preset';
                if (choosing) {
                    tile.type = 'button'; tile.disabled = !state.canEdit();
                    applyEquipmentButtonStyle(tile, 'open', { active: selected.illustrationId === eq.illustrationId });
                    tile.setAttribute('aria-pressed', String(selected.illustrationId === eq.illustrationId));
                    tile.onclick = () => changeArt(eq.illustrationId);
                    tile.append(equipmentThumbnail(eq,48), textDiv('trellis-eq-preset-info',eq.name));
                } else {
                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox'; checkbox.value = eq.id; checkbox.checked = browser.selected.has(eq.id);
                    checkbox.disabled = !state.canEdit(); checkbox.dataset.viewControl = 'true';
                    checkbox.setAttribute('aria-label', 'Select ' + eq.name + ' for wishlist');
                    checkbox.onchange = () => {
                        if (checkbox.checked) browser.selected.add(eq.id);
                        else browser.selected.delete(eq.id);
                        status();
                    };
                    const detail = browseButton(eq.name, event => {
                        show(eq);
                        panel.dataset.detail = 'true';
                        if (window.innerWidth <= 900) back.focus();
                        else if (event?.detail === 0) preview.querySelector('.eq-choice input:checked,.eq-choice input,button:not(.eq-results-back),summary')?.focus();
                    }, eq.notes);
                    detail.classList.add('eq-result');
                    detail.dataset.preset = eq.id;
                    detail.prepend(equipmentThumbnail(eq,64));
                    const record = matchingRecords(state, eq)[0];
                    if (record) detail.appendChild(statusBadge(record));
                    tile.append(checkbox,detail);
                }
                grid.appendChild(tile);
            }
            status();
            if (!choosing) {
                const current = grid.querySelector('[data-preset="' + browser.active + '"]');
                show(current ? PRESETS.get(browser.active) : first);
            }
        }
        function show(eq) {
            browser.active = eq?.id || '';
            for (const row of grid.querySelectorAll('.eq-result')) row.setAttribute('aria-current', String(row.dataset.preset === browser.active));
            libraryPreview(state, render, types, eq, panel, back);
        }
        search.oninput = refresh;
        const top = div('eq-inline');
        top.appendChild(count);
        top.appendChild(browseButton('Clear filters', () => { search.value = work.value = type.value = ''; refresh(); search.focus(); }, 'Show every tool.'));
        if (!choosing && state.canEdit()) {
            const custom = buttonEl('Create custom tool','trellis-eq-btn', () => {
                browser.active = 'custom';
                panel.dataset.detail = 'true';
                grid.querySelector('[aria-current=true]')?.setAttribute('aria-current','false');
                libraryPreview(state, render, types, null, panel, back);
                preview.querySelector('input')?.focus();
            }, 'Describe your own tool.', 'add');
            custom.classList.add('eq-create');
            top.appendChild(custom);
        }
        const notice = textDiv('eq-notice',browser.notice || '');
        notice.setAttribute('role','status');
        results.append(toolbar, top, notice, grid);
        panel.appendChild(results);
        if (!choosing) panel.appendChild(preview);
        panel.appendChild(actions);
        actions.classList.add('eq-library-actions');
        refresh();
        if (browser.mode === 'custom') top.querySelector('.eq-create')?.click();
        return panel;
    }


    function renderInventoryPane(state, render) {
        if (state.browser) return renderEquipmentCatalogue(state, render);
        const pane = div('trellis-eq-pane eq-stock');
        pane.dataset.detail = String(state.detail);
        const listPanel = div("trellis-eq-list-panel");
        const editorPanel = div("trellis-eq-editor-panel");
        editorPanel.dataset.trellisSurface = 'canvas'; // NEW: shared surface hierarchy.
        pane.appendChild(listPanel);
        pane.appendChild(editorPanel);

        const heading = div('eq-inline');
        const browse = browseButton(state.canEdit() ? '+ Add tool' : 'Browse equipment', () => openCatalogue(state, render, 'tools'), 'Find equipment by work, name or tool type.');
        browse.classList.add('trellis-eq-browse');
        if (state.canEdit()) browse.classList.add('eq-primary');
        heading.append(textDiv('trellis-eq-section-title', 'Inventory'), browse);
        const toolbar = div('trellis-eq-toolbar');
        const search = document.createElement('input');
        search.type = 'search'; search.className = 'trellis-eq-search';
        search.placeholder = 'Search tools or locations…';
        search.setAttribute('aria-label', 'Search inventory by name, task, status, category or location');
        search.value = state.filter;
        const filter = selectInput([['','All statuses'],['available','Available'],['wishlist','Wishlist'],['attention','Needs attention'],
            ['loan','Borrowed & rented']], state.statusFilter, refresh);
        filter.setAttribute('aria-label', 'Filter inventory by availability');
        search.dataset.viewControl = filter.dataset.viewControl = 'true';
        toolbar.append(search, filter);
        const wrap = div('trellis-eq-table-wrap'), table = document.createElement('table');
        table.className = 'trellis-eq-table';
        table.setAttribute('aria-label','My tools');
        const rows = table.createTBody();
        const empty = div('trellis-eq-empty');
        wrap.append(table,empty);
        listPanel.append(heading,toolbar,wrap);
        if (state.canEdit()) listPanel.appendChild(buttonEl('Custom tool', 'trellis-eq-btn', () => openCatalogue(state, render, 'custom'), 'Create a custom tool.', 'add'));
        function refresh() {
            state.filter = search.value;
            state.statusFilter = filter.value;
            const words = trim(state.filter).toLowerCase().split(/\s+/);
            rows.replaceChildren();
            for (const eq of state.inventory.slice().sort(byName)) {
                const tasks = eq.relevantTaskTypes.map(id => taskTypeDisplayName(state,id));
                const haystack = [eq.name, eq.category, labelize(eq.category), labelize(eq.status), eq.status,
                    eq.storageLocation, ...tasks].join(' ').toLowerCase();
                if (!words.every(word => haystack.includes(word))) continue;
                if (filter.value === 'available' && (!isEquipmentAvailable(eq) || eq.retired || eq.retiredAt)) continue;
                if (filter.value === 'wishlist' && eq.status !== 'wishlist') continue;
                if (filter.value === 'loan' && !['borrowed','rented'].includes(eq.status)) continue;
                if (filter.value === 'attention' && !['unavailable','needs_repair'].includes(eq.status) && !maintenanceDue(eq)) continue;
                const row = rows.insertRow();
                const current = eq.id === state.selectedEquipmentId;
                if (current) row.className = 'selected';
                row.onclick = () => state.navigate(() => {
                    state.detail = true;
                    state.selectedEquipmentId = eq.id;
                    state.taskTypeFilter = '';
                    render();
                    document.querySelector(state.canEdit() ? '.eq-basics input' : '.trellis-eq-tool-heading')?.focus();
                });
                const button = document.createElement('button');
                button.type = 'button'; button.dataset.viewControl = 'true';
                button.className = 'eq-item-title';
                applyEquipmentButtonStyle(button, 'open', { active: current });
                button.setAttribute('aria-current', String(current));
                const info = div('eq-item-info');
                const category = labelize(eq.category);
                const prefix = tasks.slice(0,3).includes(category) ? '' : category + (tasks.length ? ' · ' : '');
                info.append(textDiv('eq-name',(eq.name || 'Unnamed tool') + ' × ' + units(eq)),
                    textDiv('trellis-eq-small-muted',prefix + tasks.slice(0,3).join(', ') +
                        (tasks.length > 3 ? ' +' + (tasks.length-3) : '')));
                if (eq.storageLocation) info.appendChild(textDiv('trellis-eq-small-muted',eq.storageLocation));
                if (maintenanceDue(eq)) info.appendChild(textDiv('trellis-eq-badge warn','Service overdue'));
                button.append(equipmentThumbnail(eq,52),info,statusBadge(eq));
                row.insertCell().appendChild(button);
            }
            empty.hidden = !!rows.children.length;
            empty.replaceChildren();
            if (!empty.hidden) {
                empty.append(state.inventory.length ? 'No tools match these filters. ' : 'Your inventory is empty. ');
                if (state.inventory.length) empty.appendChild(browseButton('Clear filters', () => { search.value = filter.value = ''; refresh(); search.focus(); }, 'Show all tools.'));
            }
        }
        search.oninput = refresh;
        refresh();
        const back = browseButton('← Back to equipment', () => {
            state.detail = false;
            pane.dataset.detail = 'false';
            wrap.scrollTop = state.listScroll;
            (rows.querySelector('tr.selected button') || search).focus();
        }, 'Return to your tools.');
        back.classList.add('eq-list-back');
        const selected = state.inventory.find(eq => eq.id === state.selectedEquipmentId);
        editorPanel.append(back, renderEquipmentEditor(state, selected, render));
        editorPanel.addEventListener('input', event => {
            if (event.target.dataset.viewControl) return;
            if (event.target.closest('.eq-basics,[data-section="notes"],[data-section="maintenance"]')) {
                refresh();
                editorPanel.querySelector('.eq-current-name').textContent = selected.name || 'Unnamed tool';
                const overview = pane.closest('.trellis-eq-dialog')?.querySelector('.trellis-eq-overview');
                if (overview) {
                    state.overviewOpen.equipment = overview.open;
                    overview.replaceWith(renderTopSummary(state));
                }
            }
        });
        return pane;
    }

    function statusBadge(eq) {
        const kind = eq.status === 'owned' ? '' : eq.status === 'wishlist' ? 'warn' :
            ['rented','borrowed'].includes(eq.status) ? 'eq-loan' : 'gray';
        return textDiv('trellis-eq-badge ' + kind, labelize(eq.status));
    }

    function toolActions(state, selected, render) {
        const menu = document.createElement('details'), label = document.createElement('summary');
        menu.className = 'eq-item-actions';
        label.textContent = '•••';
        label.setAttribute('aria-label', 'Tool actions');
        const actions = div('');
        menu.append(label, actions);
        actions.appendChild(buttonEl('Duplicate', 'trellis-eq-btn', () => {
            const copy = normalizeEquipment({...clone(selected), id: makeId('eq',selected.name), name: selected.name + ' Copy',
                illustrationId: selected.illustrationId ?? PRESETS.get(selected.presetId || selected.id)?.illustrationId});
            state.inventory.push(copy);
            state.touchCatalog();
            showTool(state,copy.id,render);
        }, 'Duplicate this equipment item.'));
        actions.appendChild(buttonEl('Delete', 'trellis-eq-btn danger', () => {
            const used = listPlanningTasks(state.moduleCell).filter(task => readEquipmentIds(getCellAttr(task,TASK_ATTRS.TASK_EQUIPMENT_IDS))?.includes(selected.id)).length;
            if (!confirm('Remove “' + selected.name + '” from your inventory?' + (used ? ' Selected on ' + used + ' unfinished task(s).' : ''))) return;
            state.inventory = state.inventory.filter(item => item.id !== selected.id);
            state.selectedEquipmentId = state.inventory[0]?.id || null;
            state.detail = false;
            state.touchCatalog();
            render();
        }, 'Remove this inventory entry.', 'danger'));
        return menu;
    }
    /** A single editor with meaningful disclosures replaces the nested tab hierarchy. */ // NEW
    function renderEquipmentEditor(state, selected, render) {
        if (!selected) return textDiv("trellis-eq-empty", "Choose a preset or add a custom tool to get started."); // CHANGE
        const card = div("trellis-eq-card");
        card.dataset.trellisSurface = 'section'; // NEW: shared surface hierarchy.
        const toolHeading = div('trellis-eq-card-head trellis-eq-tool-heading');
        toolHeading.tabIndex = -1;
        toolHeading.append(equipmentThumbnail(selected,44),textDiv('eq-current-name',selected.name));
        const choose = buttonEl('Choose illustration', 'trellis-eq-btn trellis-eq-choose-art', () => openCatalogue(state, render, 'art'), 'Use another catalogue image or the category icon.', 'neutral');
        if (state.canEdit()) toolHeading.append(choose, toolActions(state, selected, render));
        card.appendChild(toolHeading);
        const body = div("trellis-eq-card-body"); card.appendChild(body); // CHANGE
        body.dataset.trellisSurface = 'canvas'; // NEW: shared surface hierarchy.
        renderEquipmentGeneral(body, selected, render); // CHANGE
        function section(key, label, summary, populate, initiallyOpen = false) { // CHANGE
            const details = document.createElement('details'); details.className = 'trellis-eq-section'; details.dataset.section = key; // CHANGE
            details.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
            details.open = state.sectionOpen[key] ?? initiallyOpen; // CHANGE
            const heading = document.createElement('summary');
            heading.append(textDiv('eq-name',label),textDiv('eq-meta',summary));
            details.appendChild(heading);
            heading.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
            const content = div('trellis-eq-section-body'); details.appendChild(content); populate(content); // CHANGE
            body.appendChild(details);
            return details;
        } // CHANGE
        const links = section('taskTypes', 'Helps with', state.canEdit() ? 'Edit tasks' : 'View tasks',
            node => renderEquipmentLinks(node, selected, state, render), !selected.relevantTaskTypes.length);
        links.classList.add('eq-links');
        links.querySelector('summary').appendChild(taskChips(selected.relevantTaskTypes, id => taskTypeDisplayName(state,id)));
        const planned = section('plannedTasks', 'Planned tasks', '', () => {});
        renderEquipmentPlannedTasks(planned.querySelector('.trellis-eq-section-body'), selected, state, render);
        const notes = section('notes', 'Storage & notes', '', node => renderEquipmentNotes(node, selected));
        section('suitability', 'Fit for the job', equipmentSuitabilitySummary(selected), node => renderEquipmentSuitability(node, selected, state, render)); // CHANGE
        section('effects', 'Time estimates', selected.efficiencyEffects.length + ' task rules; ' + formatHours(selected.setupTimeHours + selected.cleanupTimeHours) + ' setup/cleanup', node => { // CHANGE
            const provenance = paragraph('');
            const updateOrigin = () => { provenance.textContent = estimateOrigin(selected, PRESETS.get(selected.presetId || selected.id)) + ' · Savings apply only after tools are selected for a task.'; };
            updateOrigin(); node.appendChild(provenance); node.addEventListener('input', updateOrigin);
            const grid = div('trellis-eq-form-grid'); // CHANGE
            grid.appendChild(field('Setup (minutes)', numberInput(selected.setupTimeHours * 60, event => { selected.setupTimeHours = coerceNumber(event.target.value, 0) / 60; }))); // CHANGE
            grid.appendChild(field('Cleanup (minutes)', numberInput(selected.cleanupTimeHours * 60, event => { selected.cleanupTimeHours = coerceNumber(event.target.value, 0) / 60; }))); // CHANGE
            node.appendChild(grid); renderEquipmentEffects(node, selected, state, render); // CHANGE
        }); // CHANGE
        const maintenance = section('maintenance', 'Maintenance & costs', '', node => renderEquipmentMaintenance(node, selected, render));
        function refreshInfo() {
            notes.querySelector('.eq-meta').textContent = selected.storageLocation || (selected.storageNotes || selected.notes ? 'Notes entered' : 'Optional');
            const due = nextMaintenance(selected);
            maintenance.querySelector('.eq-meta').textContent = due ? (maintenanceDue(selected) ? 'Overdue · ' : 'Next service · ') + due :
                (selected.purchaseCost || selected.maintenanceCost || selected.replacementCost ? 'Costs entered' : 'Optional');
            maintenance.querySelector('.eq-service').textContent = serviceSummary(selected);
            body.querySelector('[data-section="suitability"] .eq-meta').textContent = equipmentSuitabilitySummary(selected);
            body.querySelector('[data-section="effects"] .eq-meta').textContent = selected.efficiencyEffects.length +
                (selected.efficiencyEffects.length === 1 ? ' rule · ' : ' rules · ') +
                formatHours(selected.setupTimeHours + selected.cleanupTimeHours) + ' setup/cleanup';
        }
        refreshInfo();
        body.addEventListener('input', refreshInfo);
        body.addEventListener('change', event => {
            if (event.target.dataset.viewControl || !body.isConnected) return;
            refreshInfo();
            if (event.target.closest('[data-section="notes"],[data-section="maintenance"]')) return;
            const preview = planned.querySelector('.trellis-eq-section-body');
            preview.replaceChildren();
            renderEquipmentPlannedTasks(preview, selected, state, render);
        });
        return card;
    }

    function renderEquipmentGeneral(body, eq, render) { // CHANGE: only essential fields remain at the top.
        const grid = div('trellis-eq-form-grid eq-basics');
        grid.appendChild(field("Name", textInput(eq.name, event => { eq.name = event.target.value; }))); // CHANGE

        grid.appendChild(field("Status", selectInput(EQUIPMENT_STATUSES.map(optPair), eq.status, event => {
            eq.status = event.target.value;
            if (AVAILABLE_STATUSES.has(eq.status) || eq.status === 'wishlist') eq.acquisitionMode = eq.status;
            render();
        })));
        grid.appendChild(quantityField(eq));
        grid.appendChild(field("Primary Category", selectInput(EQUIPMENT_CATEGORIES.map(optPair), eq.category, event => { eq.category = event.target.value; render(); }))); // CHANGE
        body.appendChild(grid);
    }

    /** Direct task links are authoritative; keep keyboard focus when the checklist refreshes other sections. */ // CHANGE
    function renderEquipmentLinks(body, eq, state, render) { // CHANGE
        body.appendChild(paragraph('Choose the task types this tool helps with. Suggestions are advisory; different tools can help with different parts of the same task.')); // CHANGE
        function changeLinks(ids, checked) { // CHANGE
            const focused = document.activeElement?.value; // CHANGE
            eq.relevantTaskTypes = updateCheckedLists(eq.relevantTaskTypes, ids, checked); // CHANGE
            render(); // CHANGE
            const checklist = document.querySelector('[data-section="taskTypes"] .trellis-eq-checklist'); // CHANGE
            Array.from(checklist?.querySelectorAll('input') || []).find(input => input.value === focused)?.focus(); // CHANGE
        } // CHANGE
        body.appendChild(field('Helps with', renderGroupedChecklist(groupedTaskTypeOptions(state.taskTypes, eq.relevantTaskTypes, eq.category), eq.relevantTaskTypes, state.taskTypeFilter, value => { state.taskTypeFilter = value; }, (id, checked) => changeLinks([id], checked), changeLinks))); // CHANGE
    } // CHANGE

    /** Shared disclosure summary reflects the current operator range and omits absent skill requirements. */ // NEW
    function equipmentSuitabilitySummary(eq) { // NEW
        const range = eq.crewSizeMin === eq.crewSizeMax ? eq.crewSizeMin + (eq.crewSizeMin === 1 ? ' operator' : ' operators') : eq.crewSizeMin + '–' + eq.crewSizeMax + ' operators'; // NEW
        return range + (eq.skillLevelRequired === 'none' ? '' : '; ' + labelize(eq.skillLevelRequired) + ' skill'); // NEW
    } // NEW

    /** Operator range describes the tool; additional people assigned to the task are allowed. */ // NEW
    function renderEquipmentCrewRange(eq) { // CHANGE
        const group = document.createElement('fieldset'); group.className = 'trellis-eq-crew-range'; // CHANGE
        group.dataset.trellisSurface = 'entry'; // NEW: shared surface hierarchy.
        const legend = document.createElement('legend'); legend.textContent = 'People required to operate this tool'; group.appendChild(legend); // CHANGE
        const inputs = div('trellis-eq-crew-inputs'); group.appendChild(inputs); // CHANGE
        let maximum; // CHANGE
        const minimum = wholeNumberInput(eq.crewSizeMin, event => { // CHANGE
            eq.crewSizeMin = Math.max(1, coerceWholeYears(event.target.value, 1)); minimum.value = eq.crewSizeMin; // CHANGE
            eq.crewSizeMax = Math.max(eq.crewSizeMin, eq.crewSizeMax); maximum.value = eq.crewSizeMax; maximum.min = String(eq.crewSizeMin); // CHANGE
        }); // CHANGE
        maximum = wholeNumberInput(eq.crewSizeMax, event => { eq.crewSizeMax = Math.max(eq.crewSizeMin, coerceWholeYears(event.target.value, eq.crewSizeMin)); maximum.value = eq.crewSizeMax; }); // CHANGE
        minimum.min = '1'; maximum.min = String(eq.crewSizeMin); // CHANGE
        minimum.setAttribute('aria-label', 'Minimum people required to operate this tool'); maximum.setAttribute('aria-label', 'Maximum supported people operating this tool'); // CHANGE
        inputs.appendChild(field('Minimum', minimum)); inputs.appendChild(field('Maximum', maximum)); // CHANGE
        group.appendChild(textDiv('trellis-eq-small-muted', 'Maximum describes tool operators. Additional task assignees are allowed.')); // CHANGE
        return group; // CHANGE
    } // CHANGE

    function renderEquipmentSuitability(body, eq, state, render) { // CHANGE
        body.appendChild(paragraph('Zero size limits mean unrestricted. Operator skill needs checking.')); // CHANGE
        const grid = div('trellis-eq-form-grid'); // CHANGE
        grid.appendChild(renderEquipmentCrewRange(eq)); // CHANGE
        grid.appendChild(field('Skill Level Required', selectInput(SKILL_LEVELS.map(optPair), eq.skillLevelRequired, event => { eq.skillLevelRequired = event.target.value; }))); // CHANGE
        [['minimumUsefulScale', 'Minimum'], ['maximumUsefulScale', 'Maximum']].forEach(([key, label]) => { // CHANGE
            grid.appendChild(field(label + ' useful job size', numberInput(eq[key].value, event => { eq[key].value = Math.max(0, coerceNumber(event.target.value, 0)); }))); // CHANGE
            grid.appendChild(field(label + ' size unit', selectInput(QUANTITY_BASES.map(optPair), eq[key].unit, event => { eq[key].unit = event.target.value; }))); // CHANGE
        }); // CHANGE
        body.appendChild(grid); // CHANGE
    } // CHANGE

    /** A detached preview can use draft settings without writing task hours or bypassing reference acceptance. */ // NEW
    function renderEquipmentPlannedTasks(body, eq, state, render) { // CHANGE
        const summary = body.parentElement.querySelector('.eq-meta');
        if (state.moduleCell.__detachedInventory) {
            summary.textContent = 'Open a garden to preview';
            body.appendChild(paragraph('Open Equipment from the garden canvas to see its planned tasks.'));
            return;
        }
        const matches = [];
        let potential = 0, conditional = 0;
        const byId = new Map(state.inventory.map(item => [item.id,item]));
        for (const task of listPlanningTasks(state.moduleCell)) {
            try {
                // Resolve each task once. Only the selected set plus this tool can affect the comparison.
                const context = resolvePlanningContext(task, state.moduleCell, {inventory: [], taskTypes: state.taskTypes, draftPreview: true});
                const ids = readEquipmentIds(context.equipmentIds) || [];
                const selected = ids.includes(eq.id);
                const result = assessPlanningTool(eq, context);
                if (!selected && !result.relevant) continue;
                const combined = selected ? ids : [...ids, eq.id];
                context.inventory = combined.map(id => byId.get(id)).filter(Boolean);
                const baseline = estimatePlanningSelection(context, ids);
                const estimate = selected ? baseline : estimatePlanningSelection(context, combined);
                // A shared unknown (for example an unassigned crew) makes both scenarios conditional.
                // Missing tools, unmet requirements or other problems prevent a comparison.
                const comparable = !result.unmet.length && estimate.estimatedHours != null && baseline.estimatedHours != null &&
                    [...baseline.problems, ...estimate.problems].every(problem => result.unknown.includes(problem));
                const delta = comparable && !selected ? Math.round((baseline.estimatedHours - estimate.estimatedHours) * 60) : 0;
                if (result.unknown.length) conditional += Math.max(0, delta);
                else potential += Math.max(0, delta);
                const solo = combined.length === 1 ? estimate : estimatePlanningSelection(context, [eq.id]);
                matches.push({task, result, selected, estimate, solo, delta});
            } catch (error) { body.appendChild(textDiv('trellis-eq-small-muted', 'Task references unavailable: ' + error.message)); }
        }
        summary.textContent = matches.length + (matches.length === 1 ? ' match' : ' matches') +
            (potential ? ' · ' + potential + ' min potential savings' : '') +
            (conditional ? ' · ' + conditional + ' min if requirements are met' : '');
        if (!matches.length) {
            body.appendChild(textDiv('trellis-eq-empty', 'No matching unfinished tasks. Choose a task type on a task card to connect it to equipment.'));
            return;
        }
        body.appendChild(paragraph('Preview with current settings, including setup and cleanup. Savings compare adding this tool with the current selection. Saved tasks use their selected tools and accepted reference version.'));
        for (const {task, result, selected, estimate, solo, delta} of matches.slice(0,state.planningTaskLimit)) {
            const row = div('trellis-eq-warning');
            const top = div('eq-inline');
            const open = buttonEl(getCellAttr(task,'title') || getCellAttr(task,'label') || 'Open task', 'trellis-eq-btn',
                () => state.openTask(task), 'Open this task in the plan.', 'open');
            const impact = selected ? 'Already selected' : delta > 0 ? 'Save ' + delta + ' min' : delta < 0 ? Math.abs(delta) + ' extra min' :
                result.unmet.length ? 'Unavailable' : result.unknown.length || estimate.problems.length ? 'Check requirements' : 'No time change';
            const conditionalImpact = delta && result.unknown.length;
            top.append(open, textDiv(delta > 0 && !conditionalImpact ? 'trellis-eq-badge' : 'trellis-eq-small-muted',
                impact + (conditionalImpact ? ' if requirements are met' : '')));
            const reasons = uniqueStrings([...result.reasons, ...result.unmet, ...result.unknown, ...estimate.problems,
                ...(!result.relevant ? ['Selected for this task, but does not match its task type.'] : [])]);
            row.append(top,textDiv('trellis-eq-small-muted',reasons.join(' ')));
            if (result.relevant && !result.unmet.length && solo.estimatedHours != null) {
                const minutes = Math.round(solo.savingsHours * 60);
                const combined = solo !== estimate && estimate.estimatedHours != null ? ' · ' + formatHours(estimate.estimatedHours) + ' with all tools in this preview' : '';
                row.appendChild(textDiv('trellis-eq-small-muted','This tool alone · ' + formatHours(solo.estimatedHours) +
                    ' · ' + Math.abs(minutes) + (minutes >= 0 ? ' minutes saved' : ' additional minutes') + ' compared with no tools' + combined));
            }
            body.appendChild(row);
        }
        if (matches.length > state.planningTaskLimit) body.appendChild(browseButton('Show more tasks', () => {
            state.planningTaskLimit += 20;
            body.replaceChildren();
            renderEquipmentPlannedTasks(body, eq, state, render);
        }, 'Show the next matching tasks.'));
    }

    function renderEquipmentEffects(body, eq, state, render) {
        const linkedTypes = state.taskTypes.filter(type => eq.relevantTaskTypes.includes(type.id)); // NEW
        const explanation = div("trellis-eq-small-muted");
        explanation.textContent = "Negative percentages reduce task time: -40% means 40% less time. Positive percentages add time. Setup and cleanup are added separately."; // CHANGE
        body.appendChild(explanation);

        const addBtn = buttonEl("Add Effect", "trellis-eq-btn primary", function () {
            eq.efficiencyEffects.push(normalizeEffect({
                taskTypeId: linkedTypes[0]?.id || "", // CHANGE
                effectType: "hours_multiplier",
                multiplier: 1,
                minimumScale: { value: 0, unit: "tasks" },
                maximumScale: null,
                stackable: false,
                notes: ""
            }));
            render();
        }, "Add a task-efficiency effect to this equipment item.", "add"); // CHANGE: explicit action tooltip.
        addBtn.disabled = !linkedTypes.length; // NEW
        body.appendChild(addBtn);
        if (!linkedTypes.length) body.appendChild(textDiv('trellis-eq-small-muted', 'Choose a task type under Helps with before adding a time rule.')); // NEW

        const editor = div("trellis-eq-row-editor");
        if (!eq.efficiencyEffects.length) editor.appendChild(textDiv("trellis-eq-empty", "No efficiency effects defined."));
        eq.efficiencyEffects.forEach(function (eff, index) {
            const active = linkedTypes.some(type => type.id === eff.taskTypeId); // NEW
            if (!active) editor.appendChild(textDiv('trellis-eq-small-muted', 'Inactive: ' + taskTypeDisplayName(state, eff.taskTypeId) + '. Link this type under Helps with to use its saved time rule.')); // NEW
            const row = div("trellis-eq-row");
            const typeSelect = selectInput(groupedTaskTypeSelectOptions(linkedTypes, eq.category, eff.taskTypeId), eff.taskTypeId, function (e) { eff.taskTypeId = e.target.value; render(); }); // CHANGE
            if (!active) { const option = document.createElement('option'); option.value = eff.taskTypeId; option.textContent = taskTypeDisplayName(state, eff.taskTypeId) + ' (inactive)'; option.selected = true; option.disabled = true; typeSelect.appendChild(option); } // NEW
            row.appendChild(rowField("Task Type", typeSelect)); // CHANGE
            // Effect type is fixed; users edit the resulting percentage. // CHANGE
            row.appendChild(rowField("Time change (%)", numberInput((eff.multiplier - 1) * 100, function (e) { eff.multiplier = Math.max(0.001, 1 + coerceNumber(e.target.value, 0) / 100); }))); // CHANGE
            row.appendChild(rowField("Minimum", numberInput(eff.minimumScale.value, function (e) { eff.minimumScale.value = coerceNumber(e.target.value, 0); })));
            row.appendChild(rowField("Unit", selectInput(QUANTITY_BASES.map(optPair), eff.minimumScale.unit, function (e) { eff.minimumScale.unit = e.target.value; render(); })));
            row.appendChild(rowField("Combine with other savings", checkboxInput(eff.stackable, function (e) { eff.stackable = e.target.checked; }))); // CHANGE
            row.appendChild(buttonEl("Delete", "trellis-eq-btn danger", function () { eq.efficiencyEffects.splice(index, 1); render(); }, "Remove this task-efficiency effect from the equipment item.", "danger")); // CHANGE: explicit action tooltip.
            if (!active) row.querySelectorAll('input,select').forEach(input => { if (input !== typeSelect) input.disabled = true; }); // NEW
            editor.appendChild(row);

            const notesRow = div("trellis-eq-row compact");
            notesRow.appendChild(rowField("Notes", textInput(eff.notes, function (e) { eff.notes = e.target.value; })));
            notesRow.appendChild(rowField("Maximum Scale", numberInput(eff.maximumScale ? eff.maximumScale.value : 0, function (e) { setEffectMaximumScale(eff, e.target.value, eff.maximumScale && eff.maximumScale.unit || eff.minimumScale.unit); })));
            notesRow.appendChild(rowField("Max Unit", selectInput(QUANTITY_BASES.map(optPair), eff.maximumScale && eff.maximumScale.unit || eff.minimumScale.unit, function (e) { setEffectMaximumScale(eff, eff.maximumScale && eff.maximumScale.value || 0, e.target.value); render(); })));
            if (!active) notesRow.querySelectorAll('input,select').forEach(input => { input.disabled = true; }); // NEW
            editor.appendChild(notesRow);
        });
        body.appendChild(editor);
    }

    function serviceSummary(eq) {
        const next = nextMaintenance(eq);
        const date = next ? (maintenanceDue(eq) ? 'Service overdue · ' : 'Next service · ') + next : 'No service date';
        const yearly = eq.maintenanceFrequency.basis === 'year' && eq.maintenanceFrequency.every > 0;
        const factor = units(eq) / (yearly ? eq.maintenanceFrequency.every : 1);
        return date + (['wishlist','unavailable'].includes(eq.status) ? '' :
            ' · ' + (yearly ? 'Annual total' : 'Per interval') + ' for ' + units(eq) + (units(eq) === 1 ? ' tool' : ' tools') + ' · ' +
            formatHours(eq.maintenanceTimeHours * factor) + ' · $' + (eq.maintenanceCost * factor).toFixed(2));
    }

    function renderEquipmentMaintenance(body, eq, render) {
        const service = div('trellis-eq-form-grid');
        service.appendChild(field('Last maintenance date', dateInput(eq.lastMaintenanceDate, e => { eq.lastMaintenanceDate = e.target.value; })));
        service.appendChild(field("Maintenance Basis", selectInput(["year", "hours_used", "task_count", "season"].map(optPair), eq.maintenanceFrequency.basis, function (e) { eq.maintenanceFrequency.basis = e.target.value; })));
        service.appendChild(field("Maintenance Every", numberInput(eq.maintenanceFrequency.every, function (e) { eq.maintenanceFrequency.every = coerceNumber(e.target.value, 1); })));
        service.appendChild(field("Maintenance Time (hours)", numberInput(eq.maintenanceTimeHours, function (e) { eq.maintenanceTimeHours = coerceNumber(e.target.value, 0); })));
        service.appendChild(field("Maintenance Cost ($)", numberInput(eq.maintenanceCost, function (e) { eq.maintenanceCost = coerceNumber(e.target.value, 0); })));
        body.append(textDiv('eq-name','Service schedule · per tool'),service,textDiv('eq-service',''), textDiv('eq-name','Purchase & replacement · per tool'));
        const grid = div("trellis-eq-form-grid");
        let replacementDateControl = null;
        function refreshReplacementDateControl() {
            if (!replacementDateControl) return;
            replacementDateControl.value = isIsoDate(eq.replacementDate) ? eq.replacementDate : "";
            replacementDateControl.disabled = !eq.replacementDateOverride;
        }
        grid.appendChild(field("Purchase Cost ($)", numberInput(eq.purchaseCost, function (e) { eq.purchaseCost = coerceNumber(e.target.value, 0); })));
        grid.appendChild(field("Rental Cost / Day ($)", numberInput(eq.rentalCostPerDay, function (e) { eq.rentalCostPerDay = coerceNumber(e.target.value, 0); })));
        grid.appendChild(field("Replacement Cost ($)", numberInput(eq.replacementCost, function (e) { eq.replacementCost = coerceNumber(e.target.value, 0); })));
        grid.appendChild(field("Expected Lifespan (years)", wholeNumberInput(eq.expectedLifespanYears, function (e) { eq.expectedLifespanYears = coerceWholeYears(e.target.value, 0); syncCalculatedReplacementDate(eq); refreshReplacementDateControl(); })));
        grid.appendChild(field("Purchase Date", dateInput(eq.purchaseDate, function (e) { eq.purchaseDate = e.target.value; syncCalculatedReplacementDate(eq); refreshReplacementDateControl(); })));
        grid.appendChild(field("Override Replacement Date", checkboxInput(eq.replacementDateOverride, function (e) { eq.replacementDateOverride = e.target.checked; syncCalculatedReplacementDate(eq); refreshReplacementDateControl(); })));
        replacementDateControl = dateInput(eq.replacementDate, function (e) { eq.replacementDate = e.target.value; }, null, !eq.replacementDateOverride);
        grid.appendChild(field("Replacement Date", replacementDateControl));

        body.appendChild(grid);
    }

    function renderEquipmentNotes(body, eq, render) {
        const grid = div("trellis-eq-form-grid");
        grid.appendChild(field('Storage location', textInput(eq.storageLocation, e => { eq.storageLocation = e.target.value; })));
        grid.appendChild(field("Storage Notes", textareaInput(eq.storageNotes, function (e) { eq.storageNotes = e.target.value; }, false)));
        grid.appendChild(field("Notes", textareaInput(eq.notes, function (e) { eq.notes = e.target.value; }, false)));
        body.appendChild(grid);
    }

    /** Task browsing and editing share the existing catalog draft and save boundary. */ // CHANGE
    function renderTaskTypesPane(state, render) { // CHANGE
        const pane = div('trellis-eq-pane trellis-eq-task-pane'); // CHANGE
        const listPanel = div('trellis-eq-list-panel'); // CHANGE
        const editorPanel = div('trellis-eq-editor-panel'); editorPanel.dataset.trellisSurface = 'canvas'; // CHANGE
        pane.append(listPanel, editorPanel); // CHANGE
        listPanel.appendChild(textDiv('trellis-eq-section-title', 'Task types')); // CHANGE
        const toolbar = div('trellis-eq-toolbar'); // CHANGE
        toolbar.appendChild(buttonEl('Add task type', 'trellis-eq-btn primary', () => { // CHANGE
            state.navigate(() => { // CHANGE
                const tt = taskType({ id: makeId('task', 'custom'), name: 'Custom Task Type' }); // CHANGE
                state.taskTypes.push(tt); state.selectedTaskTypeId = tt.id; state.registryFilter = ''; render(); // CHANGE
            }, { editsCatalog: true }); // CHANGE
        }, 'Add a custom task type.', 'add')); // CHANGE
        const actions = document.createElement('details'); actions.className = 'trellis-eq-actions'; // CHANGE
        const summary = document.createElement('summary'); summary.textContent = 'Task actions'; actions.appendChild(summary); // CHANGE
        actions.appendChild(buttonEl('Add missing built-in task types', 'trellis-eq-btn', () => { // CHANGE
            state.taskTypes = mergeDefaults(state.taskTypes, DEFAULT_TASK_TYPES, normalizeTaskType); // CHANGE
            if (!state.selectedTaskTypeId) state.selectedTaskTypeId = state.taskTypes[0]?.id || null; // CHANGE
            state.touchCatalog(); render(); // CHANGE
        }, 'Add missing built-ins; keep every existing task type and its values.', 'neutral')); // CHANGE
        const remove = buttonEl('Delete task type', 'trellis-eq-btn danger', () => { // CHANGE
            if (state.selectedTaskTypeId && deleteTaskTypeId(state, state.selectedTaskTypeId)) { state.touchCatalog(); render(); } // CHANGE
        }, 'Review dependent references before deleting the selected task type.', 'danger'); // CHANGE
        remove.disabled = !state.selectedTaskTypeId; actions.appendChild(remove); toolbar.appendChild(actions); listPanel.appendChild(toolbar); // CHANGE
        const search = textInput(state.registryFilter, event => { // CHANGE
            state.registryFilter = event.target.value; list.replaceChildren(renderTaskTypeTable(state, render)); // CHANGE
        }); // CHANGE
        search.className = 'trellis-eq-search'; search.placeholder = 'Search task types or categories'; // CHANGE
        search.setAttribute('aria-label', search.placeholder); search.dataset.viewControl = 'true'; listPanel.appendChild(search); // CHANGE
        const list = div('trellis-eq-registry-list'); list.appendChild(renderTaskTypeTable(state, render)); listPanel.appendChild(list); // CHANGE
        editorPanel.appendChild(renderTaskTypeEditor(state, state.taskTypes.find(tt => tt.id === state.selectedTaskTypeId), render)); // CHANGE
        return pane; // CHANGE
    } // CHANGE

    function renderTaskTypeTable(state, render) { // CHANGE
        const wrap = div('trellis-eq-table-wrap'); // CHANGE
        const table = document.createElement('table'); table.className = 'trellis-eq-table'; // CHANGE
        table.innerHTML = '<thead><tr><th>Name</th><th>Default unit</th></tr></thead>'; // CHANGE
        const tbody = document.createElement('tbody'); // CHANGE
        const query = state.registryFilter.trim().toLowerCase(); // CHANGE
        const matches = state.taskTypes.filter(tt => (tt.name + ' ' + groupLabel(tt.category)).toLowerCase().includes(query)); // CHANGE
        groupedTaskTypesForRegistry(matches).forEach(group => { // CHANGE
            tbody.appendChild(tableGroupRow(group.name, 2)); // CHANGE
            appendTaskTypeRegistryRows(tbody, state, render, group.canonical, 'Built-in'); // CHANGE
            appendTaskTypeRegistryRows(tbody, state, render, group.other, 'Custom'); // CHANGE
        }); // CHANGE
        table.appendChild(tbody); wrap.appendChild(table); // CHANGE
        if (!matches.length) wrap.appendChild(textDiv('trellis-eq-empty', 'No matching task types. Clear the search or add a task type.')); // CHANGE
        return wrap; // CHANGE
    } // CHANGE

    function appendTaskTypeRegistryRows(tbody, state, render, items, label) { // CHANGE
        if (!items.length) return; // CHANGE
        tbody.appendChild(tableSubgroupRow(label, 2)); // CHANGE
        items.forEach(tt => { // CHANGE
            const tr = document.createElement('tr'); // CHANGE
            if (tt.id === state.selectedTaskTypeId) tr.className = 'selected'; // CHANGE
            const choose = buttonEl(tt.name, 'trellis-eq-task-choice', () => { // CHANGE
                const overlay = choose.closest('.trellis-eq-overlay'); // CHANGE
                const focusSelection = () => { // CHANGE
                    if (window.innerWidth <= 900) overlay.querySelector('.trellis-eq-task-pane .trellis-eq-card-head')?.focus(); // CHANGE
                    else overlay.querySelector('.trellis-eq-task-choice[aria-current="true"]')?.focus(); // CHANGE
                }; // CHANGE
                if (state.selectedTaskTypeId === tt.id) { focusSelection(); return; } // CHANGE
                state.navigate(() => { state.selectedTaskTypeId = tt.id; render(); focusSelection(); }); // CHANGE
            }, 'Edit ' + tt.name, 'neutral'); // CHANGE
            choose.dataset.viewControl = 'true'; choose.setAttribute('aria-current', tt.id === state.selectedTaskTypeId ? 'true' : 'false'); // CHANGE
            const name = td(''); name.appendChild(choose); tr.append(name, td(planningUnitLabel(tt.defaultQuantityBasis))); tbody.appendChild(tr); // CHANGE
        }); // CHANGE
    } // CHANGE

    /** Human labels stay at the presentation boundary; unknown imported keys round-trip unchanged. */ // CHANGE
    function planningUnitLabel(unit) { // CHANGE
        const labels = { plants: 'Plants', m2: 'Square metres (m²)', row_meters: 'Row metres', beds: 'Beds', harvest_kg: 'Harvest kilograms', tasks: 'Tasks', irrigation_zones: 'Irrigation zones' }; // CHANGE
        return Object.prototype.hasOwnProperty.call(labels, unit) ? labels[unit] : labelize(unit); // CHANGE
    } // CHANGE

    /** Hide floating-point display noise without rounding the underlying saved hours. */ // CHANGE
    function planningTimeDisplay(hours, unit) { // CHANGE
        if (hours == null || !Number.isFinite(Number(hours))) return ''; // CHANGE
        return String(Number((Number(hours) * (unit === 'minutes' ? 60 : 1)).toPrecision(15))); // CHANGE
    } // CHANGE

    /** Render hours without writing to the draft; only an authored input changes its stored value. */ // CHANGE
    function renderPlanningDuration(state, target, key, label, optional = false) { // CHANGE
        const input = numberInput(planningTimeDisplay(target[key], state.planningTimeUnit), event => { // CHANGE
            const control = event.target; // CHANGE
            if (control.validity.badInput) target[key] = 'invalid time'; // CHANGE
            else if (control.value === '' && optional) delete target[key]; // CHANGE
            else target[key] = control.value === '' ? 0 : Number(control.value) / (state.planningTimeUnit === 'minutes' ? 60 : 1); // CHANGE
            control.setCustomValidity(Number.isFinite(Number(target[key])) && Number(target[key]) >= 0 || optional && target[key] == null ? '' : 'Enter a time of zero or more.'); // CHANGE
            if (status) { // CHANGE
                status.style.color = control.validationMessage ? 'var(--trellis-red,#b91c1c)' : ''; // CHANGE
                status.textContent = control.validationMessage ? 'Enter a time of zero or more.' : target[key] == null ? 'Not estimated yet' : ''; // CHANGE
            } // CHANGE
        }); // CHANGE
        input.min = '0'; input.step = 'any'; input.setAttribute('aria-label', label); // CHANGE
        if (target[key] != null && (!Number.isFinite(Number(target[key])) || Number(target[key]) < 0)) input.setCustomValidity('Enter a time of zero or more.'); // CHANGE
        input.dataset.durationUnit = state.planningTimeUnit; input.dataset.durationKey = key; // CHANGE
        const wrap = field(label, input); const status = optional ? textDiv('trellis-eq-small-muted', target[key] == null ? 'Not estimated yet' : '') : null; // CHANGE
        if (status) { status.setAttribute('aria-live', 'polite'); wrap.appendChild(status); } // CHANGE
        return wrap; // CHANGE
    } // CHANGE

    /** Each unit has an independent rate and one explicit default; removal retains historical rates. */ // CHANGE
    function renderTaskWorkTime(state, tt, render) { // CHANGE
        const section = div('trellis-eq-work-time'); // CHANGE
        const head = div('trellis-eq-toolbar'); head.appendChild(textDiv('trellis-eq-section-title', 'Work time')); // CHANGE
        const units = selectInput([['minutes', 'Minutes'], ['hours', 'Hours']], state.planningTimeUnit, event => { // CHANGE
            const next = event.target.value, controls = section.parentElement.querySelectorAll('input[data-duration-unit]'); // CHANGE
            if ([...controls].some(input => !input.checkValidity())) { event.target.value = state.planningTimeUnit; [...controls].find(input => !input.checkValidity()).reportValidity(); return; } // CHANGE
            state.planningTimeUnit = next; // CHANGE
            controls.forEach(input => { // CHANGE
                const key = input.dataset.durationKey; // CHANGE
                const target = input.dataset.durationScalar ? tt : tt.baseHoursPerUnit; // CHANGE
                input.value = planningTimeDisplay(target[key], next); // CHANGE
                input.dataset.durationUnit = next; // CHANGE
            }); // CHANGE
            section.parentElement.querySelectorAll('[data-retained-rate]').forEach(node => { node.textContent = planningTimeDisplay(tt.baseHoursPerUnit[node.dataset.retainedRate], next); }); // CHANGE
            section.parentElement.querySelectorAll('[data-time-unit-label]').forEach(node => { node.textContent = next === 'minutes' ? 'minutes' : 'hours'; }); // CHANGE
        }); // CHANGE
        units.dataset.viewControl = 'true'; units.setAttribute('aria-label', 'Display time in'); head.appendChild(field('Display time in', units)); section.appendChild(head); // CHANGE
        section.appendChild(paragraph('Time for one unit of work, before tool adjustments. Rates for beds, area, plants, and other work units are independent.')); // CHANGE
        const headings = div('trellis-eq-rate-head'); ['Measure work in', 'Time per unit', 'Default', ''].forEach(label => headings.appendChild(textDiv('', label))); section.appendChild(headings); // CHANGE
        tt.allowedQuantityBases.forEach(unit => { // CHANGE
            const row = div('trellis-eq-rate-row'); row.dataset.workUnit = unit; // CHANGE
            row.appendChild(textDiv('trellis-eq-unit-label', planningUnitLabel(unit))); // CHANGE
            const duration = renderPlanningDuration(state, tt.baseHoursPerUnit, unit, 'Time per ' + planningUnitLabel(unit), true); // CHANGE
            duration.querySelector('label').textContent = 'Time per unit'; // CHANGE: compact rows already display the measurement unit beside this label.
            const suffix = textDiv('trellis-eq-small-muted', state.planningTimeUnit); suffix.dataset.timeUnitLabel = ''; duration.appendChild(suffix); row.appendChild(duration); // CHANGE
            const defaultChoice = document.createElement('label'); defaultChoice.className = 'trellis-eq-default-choice'; // CHANGE
            const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'trellis-task-default-unit'; radio.checked = unit === tt.defaultQuantityBasis; // CHANGE
            radio.setAttribute('aria-label', 'Use ' + planningUnitLabel(unit) + ' as default'); // CHANGE
            radio.onchange = () => { // CHANGE: native keyboard selection keeps focus after updating dependent controls.
                const overlay = section.closest('.trellis-eq-overlay'); tt.defaultQuantityBasis = unit; render(); // CHANGE
                [...overlay.querySelectorAll('[data-work-unit]')].find(node => node.dataset.workUnit === unit)?.querySelector('input[type="radio"]')?.focus(); // CHANGE
            }; defaultChoice.append(radio, textNode('Default')); row.appendChild(defaultChoice); // CHANGE
            const remove = buttonEl('Remove from choices', 'trellis-eq-btn', () => { tt.allowedQuantityBases = tt.allowedQuantityBases.filter(key => key !== unit); state.touchCatalog(); render(); }, 'Retain the saved rate for existing tasks. Choose another default before removing this unit.', 'neutral'); // CHANGE
            remove.disabled = unit === tt.defaultQuantityBasis || tt.allowedQuantityBases.length <= 1; row.appendChild(remove); section.appendChild(row); // CHANGE
        }); // CHANGE
        const available = uniqueStrings(QUANTITY_BASES.concat(Object.keys(tt.baseHoursPerUnit))).filter(unit => !tt.allowedQuantityBases.includes(unit)); // CHANGE
        if (available.length) { // CHANGE
            const add = selectInput([['', 'Choose a unit…']].concat(available.map(unit => [unit, planningUnitLabel(unit)])), '', () => {}); // CHANGE
            add.setAttribute('aria-label', 'Unit to add'); add.dataset.viewControl = 'true'; // CHANGE
            const controls = div('trellis-eq-toolbar trellis-eq-add-unit'); controls.append(add, buttonEl('Add unit', 'trellis-eq-btn', () => { // CHANGE
                if (!add.value) { add.focus(); return; } // CHANGE
                tt.allowedQuantityBases.push(add.value); state.touchCatalog(); render(); // CHANGE
            }, 'Add a work unit; a new estimate starts blank, or a retained rate is restored.', 'add')); section.appendChild(controls); // CHANGE
        } // CHANGE
        section.appendChild(textDiv('trellis-eq-small-muted', 'Blank means not estimated yet. Zero means no work time. To remove the default unit, select another default first.')); // CHANGE
        return section; // CHANGE
    } // CHANGE

    /** Disclosures retain their state without treating expansion as catalog navigation. */ // CHANGE
    function renderTaskTypeEditor(state, tt, render) { // CHANGE
        if (!tt) return textDiv('trellis-eq-empty', 'Choose a task type, or add one to set up work estimates.'); // CHANGE
        const card = div('trellis-eq-card'); card.dataset.trellisSurface = 'section'; // CHANGE
        const heading = textDiv('trellis-eq-card-head', 'Task type: ' + tt.name); heading.tabIndex = -1; card.appendChild(heading); // CHANGE: compact task selection brings the form into view.
        const body = div('trellis-eq-card-body'); body.dataset.trellisSurface = 'canvas'; card.appendChild(body); // CHANGE
        body.appendChild(textDiv('trellis-eq-section-title', 'Task details')); // CHANGE
        const details = div('trellis-eq-form-grid'); // CHANGE
        const name = textInput(tt.name, event => { tt.name = event.target.value; heading.textContent = 'Task type: ' + tt.name; }); name.setAttribute('aria-label', 'Name'); // CHANGE
        const choices = new Map([...WORK_CATEGORIES.keys(), ...state.taskTypes.map(type => type.category)].map(key => [groupLabel(key), key]));
        const categories = document.createElement('datalist'); categories.id = 'trellis-equipment-work-categories';
        for (const label of choices.keys()) {
            const option = document.createElement('option'); option.value = label; categories.appendChild(option);
        }
        const category = textInput(groupLabel(tt.category), event => {
            tt.category = choices.get(event.target.value) || sanitizeId(event.target.value);
        });
        category.setAttribute('aria-label', 'Category'); category.setAttribute('list', categories.id);
        body.appendChild(categories);
        const notes = textareaInput(tt.notes, event => { tt.notes = event.target.value; }, false); notes.setAttribute('aria-label', 'Notes'); // CHANGE
        details.append(field('Name', name), field('Category', category), field('Notes', notes)); body.appendChild(details); // CHANGE
        const provenance = textDiv('trellis-eq-small-muted', '');
        const updateOrigin = () => { const origin = estimateOrigin(tt, BUILTIN_TYPES.get(tt.id)); provenance.textContent = origin + (origin === 'Research-based' ? ' · ' + PACKING_SOURCE : ''); };
        updateOrigin(); body.addEventListener('input', updateOrigin);
        body.append(provenance, renderTaskWorkTime(state, tt, render));
        function disclosure(key, label) { // CHANGE
            const node = document.createElement('details'); node.className = 'trellis-eq-section'; node.dataset.section = key; // CHANGE
            node.open = state.sectionOpen[key] ?? false; // CHANGE
            const summary = document.createElement('summary'); summary.textContent = label; node.appendChild(summary); // CHANGE
            node.addEventListener('toggle', () => { state.sectionOpen[key] = node.open; }); body.appendChild(node); return node; // CHANGE
        } // CHANGE
        const overhead = disclosure('taskOverhead', 'Setup and cleanup'); // CHANGE
        overhead.appendChild(paragraph('Added once per task, in addition to work time and any selected tool’s own setup and cleanup.')); // CHANGE
        const overheadGrid = div('trellis-eq-form-grid'); // CHANGE
        [['defaultSetupTimeHours', 'Setup time'], ['defaultCleanupTimeHours', 'Cleanup time']].forEach(([key, label]) => { // CHANGE
            const control = renderPlanningDuration(state, tt, key, label); control.querySelector('input').dataset.durationScalar = 'true'; // CHANGE
            const suffix = textDiv('trellis-eq-small-muted', state.planningTimeUnit); suffix.dataset.timeUnitLabel = ''; control.appendChild(suffix); overheadGrid.appendChild(control); // CHANGE
        }); overhead.appendChild(overheadGrid); // CHANGE
        const advanced = disclosure('taskAdvanced', 'Advanced'); // CHANGE
        advanced.appendChild(field('Internal ID', renderIdControl(tt.id, () => { const next = prompt('New task type ID:', tt.id); if (next != null && renameTaskTypeId(state, tt.id, next)) { state.touchCatalog(); render(); } }))); // CHANGE
        advanced.appendChild(paragraph('Complexity multiplies work time only. A value of 1 keeps the base time unchanged.')); // CHANGE
        const complexity = div('trellis-eq-form-grid'); // CHANGE
        uniqueStrings(COMPLEXITY_KEYS.concat(Object.keys(tt.complexityModifiers))).forEach(key => { // CHANGE
            const input = numberInput(tt.complexityModifiers[key], event => { if (event.target.validity.badInput) tt.complexityModifiers[key] = 'invalid multiplier'; else if (event.target.value === '') delete tt.complexityModifiers[key]; else tt.complexityModifiers[key] = Number(event.target.value); }); // CHANGE
            input.step = 'any'; input.setAttribute('aria-label', labelize(key) + ' work-time multiplier'); complexity.appendChild(field(labelize(key) + ' adjustment (×)', input)); // CHANGE // CHANGE: plain-language UI.
        }); advanced.appendChild(complexity); // CHANGE
        const retained = Object.keys(tt.baseHoursPerUnit).filter(unit => !tt.allowedQuantityBases.includes(unit)); // CHANGE
        if (retained.length) { // CHANGE
            advanced.appendChild(textDiv('trellis-eq-section-title', 'Retained rates')); // CHANGE
            advanced.appendChild(paragraph('Removed from future choices, but retained for existing tasks. Add the unit again to edit its rate.')); // CHANGE
            retained.forEach(unit => { // CHANGE
                const line = div('trellis-eq-retained-rate'); line.appendChild(textNode(planningUnitLabel(unit) + ': ')); // CHANGE
                const value = textDiv('', planningTimeDisplay(tt.baseHoursPerUnit[unit], state.planningTimeUnit)); // CHANGE
                value.dataset.retainedRate = unit; line.appendChild(value); const suffix = textDiv('', state.planningTimeUnit); suffix.dataset.timeUnitLabel = ''; line.appendChild(suffix); advanced.appendChild(line); // CHANGE
            }); // CHANGE
        } // CHANGE
        return card; // CHANGE
    } // CHANGE

    function renderEfficiencyPane(state, render) {
        const pane = div("trellis-eq-warning-list");
        pane.appendChild(textDiv("trellis-eq-section-title", "Tool time rules")); // CHANGE
        const note = div("trellis-eq-card");
        note.appendChild(textDiv("trellis-eq-card-head", "Read-only report · Tool time adjustments")); // CHANGE
        const body = div("trellis-eq-card-body");
        body.dataset.trellisSurface = 'canvas'; // NEW: shared surface hierarchy.
        body.appendChild(paragraph('These rules adjust base work time after tools are selected for a task. Setup and cleanup are added separately. The best non-stackable rule combines with rules explicitly marked as stackable, within the existing calculation limits.')); // CHANGE
        body.appendChild(paragraph('This report shows current dialog settings. Use Edit tool time rules to change a rule in its tool’s editor. Inactive rules remain saved until their task type is linked under Helps with.')); // CHANGE
        note.appendChild(body);
        pane.appendChild(note);

        const tableWrap = div("trellis-eq-table-wrap");
        const table = document.createElement("table");
        table.className = "trellis-eq-table";
        table.innerHTML = '<thead><tr><th>Tool</th><th>Status</th><th>Task type</th><th>Work-time adjustment</th><th>Conditions</th><th>Action</th></tr></thead>'; // CHANGE
        const tbody = document.createElement("tbody");
        state.inventory.forEach(function (eq) {
            (eq.efficiencyEffects || []).forEach(function (eff) {
                const tr = document.createElement("tr");
                tr.appendChild(td(eq.name));
                tr.appendChild(td(eq.relevantTaskTypes.includes(eff.taskTypeId) ? "Active" : "Inactive — link under Helps with")); // CHANGE
                tr.appendChild(td(taskTypeDisplayName(state, eff.taskTypeId) || "—"));
                const percent = Math.round(Math.abs(1 - eff.multiplier) * 10000) / 100; // CHANGE
                tr.appendChild(td(eff.multiplier === 1 ? 'No change to work time (×1)' : `${percent}% ${eff.multiplier < 1 ? 'less' : 'more'} work time (×${eff.multiplier})`)); // CHANGE
                const conditions = []; // CHANGE
                if (eff.minimumScale?.value > 0) conditions.push(`At least ${eff.minimumScale.value} ${planningUnitLabel(eff.minimumScale.unit)}`); // CHANGE
                if (eff.maximumScale?.value > 0) conditions.push(`Up to ${eff.maximumScale.value} ${planningUnitLabel(eff.maximumScale.unit)}`); // CHANGE
                conditions.push(eff.stackable ? 'Stackable' : 'Best non-stackable rule'); tr.appendChild(td(conditions.join(' · '))); // CHANGE
                const action = td(''), edit = buttonEl('Edit tool time rules', 'trellis-eq-btn', () => state.openEquipmentSection(eq.id, 'effects'), 'Open time estimates for ' + eq.name, 'neutral'); // CHANGE
                edit.dataset.viewControl = 'true'; action.appendChild(edit); tr.appendChild(action); // CHANGE
                tbody.appendChild(tr);
            });
        });
        table.appendChild(tbody);
        tableWrap.appendChild(table);
        pane.appendChild(tableWrap);
        if (!tbody.children.length) pane.appendChild(textDiv('trellis-eq-empty', 'No tool time rules yet. Add a rule under a tool’s Time estimates section.')); // CHANGE
        return pane;
    }

    function renderMaintenancePane(state) {
        const pane = div("trellis-eq-warning-list");
        pane.appendChild(textDiv("trellis-eq-section-title", "Maintenance & costs")); // CHANGE
        pane.appendChild(paragraph('Read-only report of current dialog settings. Use Edit maintenance to change a tool’s costs and maintenance schedule. Annual figures use the existing planning assumptions; usage-based intervals are not a forecast of yearly usage.')); // CHANGE
        const tableWrap = div("trellis-eq-table-wrap");
        const table = document.createElement("table");
        table.className = "trellis-eq-table";
        table.innerHTML = '<thead><tr><th>Tool</th><th>Quantity</th><th>Status</th><th>Next service</th><th>Maintenance interval</th><th>Annual hours estimate</th><th>Annual cost estimate</th><th>Replacement</th><th>Action</th></tr></thead>'; // CHANGE
        const tbody = document.createElement("tbody");
        state.inventory.slice().sort(byName).forEach(function (eq) { // CHANGE: viewing a report must not reorder the draft.
            const tr = document.createElement("tr");
            tr.appendChild(td(eq.name));
            tr.append(td(String(units(eq))),td(labelize(eq.status)),td((maintenanceDue(eq) ? 'Overdue · ' : '') + (nextMaintenance(eq) || '—')));
            tr.appendChild(td(`Every ${eq.maintenanceFrequency.every} ${labelize(eq.maintenanceFrequency.basis)}`)); // CHANGE
            tr.appendChild(td(formatHours(annualMaintenanceHours(eq))));
            tr.appendChild(td("$" + annualMaintenanceCost(eq).toFixed(2)));
            tr.appendChild(td(eq.replacementDate || (eq.expectedLifespanYears ? `${eq.expectedLifespanYears} yrs` : "—")));
            const action = td(''), edit = buttonEl('Edit maintenance', 'trellis-eq-btn', () => state.openEquipmentSection(eq.id, 'maintenance'), 'Open maintenance and costs for ' + eq.name, 'neutral'); // CHANGE
            edit.dataset.viewControl = 'true'; action.appendChild(edit); tr.appendChild(action); // CHANGE
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        tableWrap.appendChild(table);
        pane.appendChild(tableWrap);
        if (!tbody.children.length) pane.appendChild(textDiv('trellis-eq-empty', 'No tools to summarize. Add equipment to configure maintenance and costs.')); // CHANGE
        return pane;
    }

    function renderWarningsPane(state) {
        const warnings = buildAllWarnings(state.moduleCell); // CHANGE
        const pane = div("trellis-eq-warning-list");
        pane.appendChild(textDiv("trellis-eq-section-title", "Warnings")); // CHANGE
        pane.appendChild(paragraph('Read-only checks based on saved task and equipment reference settings. Save and accept reference changes where required to update the plan’s assumptions. Open the affected task to review its selections.')); // CHANGE

        if (warnings.length === 0) {
            pane.appendChild(textDiv("trellis-eq-empty", "No equipment planning conditions to check.")); // CHANGE
            return pane;
        }

        warnings.forEach(function (warning) {
            const item = div("trellis-eq-warning " + (warning.severity || ""));
            if (warning.taskCell) item.appendChild(textDiv('trellis-eq-card-head', getCellAttr(warning.taskCell, 'title') || getCellLabel(warning.taskCell) || 'Task')); // CHANGE
            const message = textDiv("", warning.message); // CHANGE
            if (warning.severity === 'warning') message.style.color = 'var(--trellis-warning,#92400e)'; // CHANGE
            item.appendChild(message); // CHANGE
            if (warning.taskCell) { // CHANGE
                const open = buttonEl('Open task', 'trellis-eq-btn', () => state.openTask(warning.taskCell), 'Open the affected task and review its planning settings.', 'neutral'); // CHANGE
                open.dataset.viewControl = 'true'; item.appendChild(open); // CHANGE
            } // CHANGE
            pane.appendChild(item);
        });
        return pane;
    }

    function renderFooter(state, render, saveAll, saveAndClose, close) {
        const footer = div("trellis-eq-footer");
        const left = div("trellis-eq-footer-left");
        const right = div("trellis-eq-footer-right");

        if (state.review) left.appendChild(buttonEl('Review definitions', 'trellis-eq-btn', state.review, 'Propose changes to the shared garden before saving private inventory.', 'open'));
        const actions = document.createElement('details'); actions.className = 'trellis-eq-actions'; // CHANGE
        const summary = document.createElement('summary'); summary.textContent = 'More actions'; actions.appendChild(summary); left.appendChild(actions); // CHANGE
        actions.appendChild(buttonEl('Add missing built-in tools and task types', "trellis-eq-btn", function () { // CHANGE
            if (!confirm('Add missing built-in tools and task types? All existing records and edited values will be preserved.')) return; // CHANGE
            state.taskTypes = mergeDefaults(state.taskTypes, DEFAULT_TASK_TYPES, normalizeTaskType);
            const starters = DEFAULT_EQUIPMENT.map(item => ({...clone(item), status:'wishlist', acquisitionMode:'wishlist'}));
            state.inventory = mergeDefaults(state.inventory, starters, normalizeEquipment).map(item => normalizePlanningEquipment(item, state.taskTypes));
            state.touchCatalog();
            render();
        }, 'Add missing built-ins without replacing existing records.', 'neutral')); // CHANGE

        const exportButton = buttonEl("Export…", "trellis-eq-btn", function () { // CHANGE
            exportJson(state);
        }, "Export equipment and task types as JSON, preserving legacy data.", "neutral"); // CHANGE
        exportButton.dataset.viewControl = 'true'; actions.appendChild(exportButton); // CHANGE
        actions.appendChild(buttonEl("Import…", "trellis-eq-btn", function () { // CHANGE
            importJson(state, render);
        }, "Import equipment and task types from JSON, preserving legacy data.", "open")); // CHANGE: explicit action tooltip.
        right.appendChild(buttonEl("Cancel", "trellis-eq-btn", close, "Close without saving unsaved changes.", "close")); // CHANGE: equipment cancellation uses the red outline.
        right.lastChild.dataset.viewControl = 'true'; // CHANGE: read-only dialogs remain closable.
        right.appendChild(buttonEl("Save", "trellis-eq-btn", saveAll, "Save equipment changes to the selected garden module.", "add"));
        right.appendChild(buttonEl("Save & Close", "trellis-eq-btn eq-primary", saveAndClose, "Save changes and close the equipment dialog.", "add"));
        const feedback = textDiv('trellis-eq-small-muted eq-save-state','');
        feedback.setAttribute('role','status'); left.appendChild(feedback);

        footer.appendChild(left);
        footer.appendChild(right);
        return footer;
    }

    function exportJson(state) {
        const payload = {
            version: PLUGIN_VERSION,
            exportedAt: new Date().toISOString(),
            equipment: state.inventory.map(normalizeEquipment),
            taskTypes: state.taskTypes.map(normalizeTaskType),
            capabilities: state.capabilities.map(normalizeCapability)
        };
        const text = JSON.stringify(payload, null, 2);
        const blob = new Blob([text], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "trellis_garden_equipment.json";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
            URL.revokeObjectURL(url);
            if (a.parentNode) a.parentNode.removeChild(a);
        }, 0);
    }

    function importJson(state, render) {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "application/json";
        input.onchange = function () {
            const file = input.files && input.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = function () {
                try {
                    const parsed = JSON.parse(String(reader.result || "{}"));
                    const preview = buildImportPreview(state, parsed);
                    if (preview.report.errors) {
                        state.validationReport = preview.report;
                        render();
                        alert("Import blocked by validation errors.");
                        return;
                    }
                    if (!confirm(preview.message)) return;
                    state.inventory = preview.inventory;
                    state.taskTypes = preview.taskTypes;
                    state.capabilities = preview.capabilities;
                    state.selectedEquipmentId = state.inventory[0] && state.inventory[0].id || null;
                    state.selectedTaskTypeId = state.taskTypes[0] && state.taskTypes[0].id || null;
                    state.validationReport = preview.report.warnings ? preview.report : null;
                    render();
                } catch (err) {
                    alert("Could not import JSON: " + err.message);
                }
            };
            reader.readAsText(file);
        };
        input.click();
    }

    function mergeImportedById(existing, imported, normalizer) {
        const byId = new Map();
        (existing || []).forEach(function (item) { byId.set(item.id, normalizer(item)); });
        (imported || []).forEach(function (item) { const normalized = normalizer(item); byId.set(normalized.id, normalized); });
        return Array.from(byId.values()).sort(byName);
    }

    function buildImportPreview(state, parsed) {
        const importedEquipment = Array.isArray(parsed.equipment) ? parsed.equipment.map(normalizeEquipment) : [];
        const importedTaskTypes = Array.isArray(parsed.taskTypes) ? parsed.taskTypes.map(normalizeTaskType) : [];
        const importedCapabilities = Array.isArray(parsed.capabilities) ? parsed.capabilities.map(normalizeCapability) : [];
        let inventory = importedEquipment.length ? mergeImportedById(state.inventory, importedEquipment, normalizeEquipment) : state.inventory.map(normalizeEquipment); // CHANGE
        const taskTypes = importedTaskTypes.length ? mergeImportedById(state.taskTypes, importedTaskTypes, normalizeTaskType) : state.taskTypes.map(normalizeTaskType);
        const capabilities = importedCapabilities.length ? mergeImportedById(state.capabilities, importedCapabilities, normalizeCapability) : state.capabilities.map(normalizeCapability);
        inventory = inventory.map(item => normalizePlanningEquipment(item, taskTypes)); // CHANGE
        const report = validateEquipmentState(inventory, taskTypes, capabilities);
        const message = [
            "Import and merge these records?",
            "",
            `${importedEquipment.length} equipment item(s)`,
            `${importedTaskTypes.length} task type(s)`,
            `${importedCapabilities.length} legacy capability record(s) preserved`, // CHANGE
            "",
            "Imported records replace existing records with the same ID."
        ].join("\n");
        return { inventory, taskTypes, capabilities, report, message };
    }

    // -------------------------------------------------------------------------
    // Tiny DOM helpers
    // -------------------------------------------------------------------------

    function div(className) {
        const el = document.createElement("div");
        if (className) el.className = className;
        if (className === 'trellis-eq-card-head') el.dataset.trellisSurface = 'header'; // NEW: the heading builder serves all equipment cards.
        return el;
    }

    function textDiv(className, text) {
        const el = div(className);
        el.textContent = text;
        return el;
    }

    function applyTooltip(el, tooltip) {
        const text = trim(tooltip);
        if (!el || !text) return el;
        el.title = text;
        return el;
    }

    function textNode(text) {
        return document.createTextNode(text);
    }

    function paragraph(text) {
        const p = document.createElement("p");
        p.textContent = text;
        return p;
    }

    function buttonEl(text, className, onClick, tooltip, variant) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = className || "trellis-eq-btn";
        btn.textContent = text;
        btn.onclick = onClick;
        applyTooltip(btn, tooltip || trim(text));
        btn.setAttribute("aria-label", trim(text) === "×" ? "Close" : trim(text)); // CHANGE: accessible names stay concise while title carries the explanation.
        if (variant || (btn.className || "").indexOf("trellis-eq-close") < 0) { // CHANGE
            applyEquipmentButtonStyle(btn, variant || ((btn.className || "").indexOf("danger") >= 0 ? "danger" : ((btn.className || "").indexOf("primary") >= 0 ? "add" : "neutral")));
        }
        return btn;
    }

    function checkboxInput(checked, onChange) {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = !!checked;
        input.onchange = onChange;
        return input;
    }

    function rowField(label, input, tooltip) {
        const wrap = div("");
        const lbl = document.createElement("label");
        lbl.textContent = label;
        const help = tooltip || ROW_FIELD_TOOLTIPS[label];
        applyTooltip(wrap, help);
        applyTooltip(lbl, help);
        applyTooltip(input, help);
        wrap.appendChild(lbl);
        wrap.appendChild(input);
        return wrap;
    }

    function taskTypeDisplayName(state, id) {
        const item = (state.taskTypes || []).find(function (taskTypeRecord) { return taskTypeRecord.id === id; });
        return item ? item.name : id;
    }

    function normalizeOptionGroups(groups) {
        return (groups || []).map(function (group) {
            if (group && Array.isArray(group.options)) {
                return { id: group.id || group.name || "other", name: group.name || labelize(group.id || "other"), options: (group.options || []).map(normalizeOptionItem).filter(Boolean).sort(byName) };
            }
            return null;
        }).filter(function (group) { return group && group.options.length; });
    }

    function normalizeOptionItem(item) {
        if (!item) return null;
        const id = trim(item.id);
        if (!id) return null;
        return Object.assign({}, item, { id: id, name: trim(item.name) || id, category: trim(item.category) || "general" });
    }

    function groupedOptions(options, selectedIds, primaryCategory) {
        const selected = new Set(selectedIds || []);
        const byCategory = new Map();
        (options || []).map(normalizeOptionItem).filter(Boolean).forEach(function (item) {
            const category = trim(item.category) || "general";
            if (!byCategory.has(category)) byCategory.set(category, []);
            byCategory.get(category).push(item);
        });
        return orderCategoryKeys(Array.from(byCategory.keys()), primaryCategory, selectedCategories(byCategory, selected)).map(function (category) {
            return { id: category, name: groupLabel(category), options: byCategory.get(category).sort(byName) };
        });
    }

    function groupedTaskTypeOptions(taskTypes, selectedIds, primaryCategory) {
        const groups = groupedOptions(taskTypes, selectedIds, primaryCategory).sort((a,b) => categoryCompare(a.id,b.id));
        groups.forEach(function (group) { group.options = sortTaskTypeOptions(group.options); });
        return groups;
    }

    function groupedTaskTypeSelectOptions(taskTypes, primaryCategory, selectedId) {
        return groupedTaskTypeOptions(taskTypes, selectedId ? [selectedId] : [], primaryCategory);
    }

    function sortTaskTypeOptions(items) {
        return (items || []).slice().sort(function (a, b) {
            const aCanonical = CANONICAL_TASK_TYPE_IDS.has(a.id) ? 0 : 1;
            const bCanonical = CANONICAL_TASK_TYPE_IDS.has(b.id) ? 0 : 1;
            if (aCanonical !== bCanonical) return aCanonical - bCanonical;
            return byName(a, b);
        });
    }

    function selectedCategories(byCategory, selected) {
        const out = [];
        byCategory.forEach(function (items, category) {
            if (items.some(function (item) { return selected.has(item.id); })) out.push(category);
        });
        return out;
    }

    function orderCategoryKeys(keys, primaryCategory, selectedCategoryKeys) {
        const present = new Set(keys || []);
        const out = [];
        function add(category) { if (category && present.has(category) && out.indexOf(category) < 0) out.push(category); }
        add(trim(primaryCategory));
        add("general");
        (selectedCategoryKeys || []).sort(categoryCompare).forEach(add);
        keys.slice().sort(categoryCompare).forEach(add);
        return out;
    }

    function categoryCompare(a, b) {
        const order = Array.from(WORK_CATEGORIES.keys());
        const rank = key => WORK_CATEGORIES.has(key) ? order.indexOf(key) : order.length;
        return rank(a) - rank(b) || groupLabel(a).localeCompare(groupLabel(b));
    }

    function groupLabel(category) {
        const value = trim(category) || "general";
        return WORK_CATEGORIES.get(value) || (/[\s]/.test(value) ? value : labelize(value));
    }

    function groupedTaskTypesForRegistry(taskTypes) {
        const byCategory = new Map();
        (taskTypes || []).forEach(function (tt) {
            const category = trim(tt.category) || "general";
            if (!byCategory.has(category)) byCategory.set(category, { id: category, name: groupLabel(category), canonical: [], other: [] });
            byCategory.get(category)[CANONICAL_TASK_TYPE_IDS.has(tt.id) ? "canonical" : "other"].push(tt);
        });
        return Array.from(byCategory.values()).sort((a,b) => categoryCompare(a.id,b.id)).map(function (group) {
            group.canonical.sort(byName);
            group.other.sort(byName);
            return group;
        });
    }

    function renderChecklist(options, selectedIds, filterValue, onFilter, onToggle) {
        return renderGroupedChecklist(groupedOptions(options, selectedIds, ""), selectedIds, filterValue, onFilter, onToggle, function (ids, checked) {
            ids.forEach(function (id) { onToggle(id, checked); });
        });
    }

    function renderGroupedChecklist(groups, selectedIds, filterValue, onFilter, onToggle, onToggleGroup) {
        const wrap = div("trellis-eq-checklist");
        const search = document.createElement("input");
        search.className = "trellis-eq-checklist-search";
        search.placeholder = 'Search task types…'; search.dataset.viewControl = 'true';
        search.setAttribute('aria-label', 'Search task types');
        applyTooltip(search, "Search visible options by display name.");
        search.value = filterValue || "";
        search.oninput = function () { onFilter(search.value); filterChecklistOptions(wrap, search.value); };
        wrap.appendChild(search);
        const selected = new Set(selectedIds || []);
        normalizeOptionGroups(groups).forEach(function (group) {
            const groupEl = div("trellis-eq-check-group");
            groupEl.setAttribute("data-group-name", String(group.name || group.id || ""));
            const ids = group.options.map(function (item) { return item.id; });
            const checkedCount = ids.filter(function (id) { return selected.has(id); }).length;
            const head = document.createElement("label");
            head.className = "trellis-eq-check-group-head";
            const groupInput = checkboxInput(ids.length > 0 && checkedCount === ids.length, function (e) { onToggleGroup(ids, e.target.checked); });
            groupInput.value = '__group__:' + group.id; // NEW: stable identity for keyboard focus restoration.
            groupInput.indeterminate = checkedCount > 0 && checkedCount < ids.length;
            applyTooltip(groupInput, `Select or clear all ${group.name || group.id || "group"} options.`);
            groupInput.setAttribute("aria-label", `Select or clear all ${group.name || group.id || "group"} options.`);
            const groupText = document.createElement("span");
            groupText.textContent = group.name || group.id || "Other";
            head.appendChild(groupInput);
            head.appendChild(groupText);
            groupEl.appendChild(head);
            group.options.forEach(function (item) {
                const label = document.createElement("label");
                label.className = "trellis-eq-check-option";
                label.setAttribute("data-filter-text", String(item.name || "").toLowerCase());
                const input = checkboxInput(selected.has(item.id), function (e) { onToggle(item.id, e.target.checked); });
                input.value = item.id; // NEW: direct task-link focus survives checklist refreshes.
                const text = document.createElement("span");
                text.textContent = item.name || item.id;
                label.appendChild(input);
                label.appendChild(text);
                groupEl.appendChild(label);
            });
            groupEl.appendChild(textDiv("trellis-eq-check-group-empty", "No matches"));
            wrap.appendChild(groupEl);
        });
        filterChecklistOptions(wrap, filterValue);
        return wrap;
    }

    function renderIdControl(id, onRename) {
        const wrap = div("trellis-eq-id-row");
        wrap.appendChild(applyTooltip(textDiv("trellis-eq-id-code", id), "Stable internal ID used by saved links and cross-plugin references."));
        wrap.appendChild(buttonEl("Rename", "trellis-eq-btn", onRename, "Rename this internal ID and update dependent references.", "neutral"));
        return wrap;
    }

    function updateCheckedList(list, id, checked) {
        const set = new Set(list || []);
        if (checked) set.add(id);
        else set.delete(id);
        return Array.from(set).sort();
    }

    function updateCheckedLists(list, ids, checked) {
        const set = new Set(list || []);
        (ids || []).forEach(function (id) {
            if (checked) set.add(id);
            else set.delete(id);
        });
        return Array.from(set).sort();
    }

    function filterChecklistOptions(container, value) {
        const q = trim(value).toLowerCase();
        Array.from(container.querySelectorAll(".trellis-eq-check-option")).forEach(function (option) {
            const text = option.getAttribute("data-filter-text") || "";
            option.style.display = !q || text.indexOf(q) >= 0 ? "" : "none";
        });
        Array.from(container.querySelectorAll(".trellis-eq-check-group")).forEach(function (group) {
            const visible = Array.from(group.querySelectorAll(".trellis-eq-check-option")).some(function (option) { return option.style.display !== "none"; });
            group.style.display = visible ? "" : "none";
        });
    }


    function setEffectMaximumScale(effectRecord, value, unit) {
        const numeric = coerceNumber(value, 0);
        effectRecord.maximumScale = numeric > 0 ? { value: numeric, unit: unit || "tasks" } : null;
    }

    function td(text) {
        const cell = document.createElement("td");
        cell.textContent = text;
        return cell;
    }

    function tableGroupRow(label, colspan) {
        const tr = document.createElement("tr");
        tr.className = "trellis-eq-table-group";
        const cell = td(label);
        cell.colSpan = colspan;
        tr.appendChild(cell);
        return tr;
    }

    function tableSubgroupRow(label, colspan) {
        const tr = document.createElement("tr");
        tr.className = "trellis-eq-table-subgroup";
        const cell = td(label);
        cell.colSpan = colspan;
        tr.appendChild(cell);
        return tr;
    }

    function tdBadge(text, kind) {
        const cell = document.createElement("td");
        const badge = document.createElement("span");
        badge.className = "trellis-eq-badge " + (kind || "");
        badge.textContent = labelize(text);
        cell.appendChild(badge);
        return cell;
    }

    function field(label, input, tooltip) {
        const wrap = div("trellis-eq-field");
        const lbl = document.createElement("label");
        lbl.textContent = label;
        if (input.matches('input,select,textarea') && !input.hasAttribute('aria-label')) input.setAttribute('aria-label',label);
        const control = input.matches('input,select,textarea') ? input : input.querySelector('input,select,textarea');
        if (control) {
            if (!control.id) control.id = 'trellis-eq-control-' + (++equipmentFieldId);
            lbl.htmlFor = control.id;
        }
        const help = tooltip || FIELD_TOOLTIPS[label];
        applyTooltip(wrap, help);
        applyTooltip(lbl, help);
        applyTooltip(input, help);
        wrap.appendChild(lbl);
        wrap.appendChild(input);
        return wrap;
    }

    function fieldLabel(text) {
        const label = document.createElement("label");
        label.textContent = text;
        label.style.display = "block";
        label.style.margin = "8px 0 4px";
        label.style.fontSize = "12px";
        label.style.color = "var(--trellis-surface-muted,#445044)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        return label;
    }

    function textInput(value, onInput, onBlur) {
        const input = document.createElement("input");
        input.type = "text";
        input.value = value == null ? "" : String(value);
        input.oninput = onInput;
        if (onBlur) input.onblur = onBlur;
        return input;
    }

    function numberInput(value, onInput) {
        const input = document.createElement("input");
        input.type = "number";
        input.step = "0.01";
        input.value = value == null ? "" : String(value);
        input.oninput = onInput;
        return input;
    }

    function wholeNumberInput(value, onInput) {
        const input = numberInput(value, onInput);
        input.step = "1";
        input.min = "0";
        return input;
    }

    function dateInput(value, onInput, onBlur, disabled) {
        const input = document.createElement("input");
        input.type = "date";
        input.value = isIsoDate(value) ? value : "";
        input.oninput = onInput;
        if (onBlur) input.onblur = onBlur;
        input.disabled = !!disabled;
        return input;
    }

    function textareaInput(value, onInput, mono) {
        const input = document.createElement("textarea");
        if (mono) input.className = "mono";
        input.value = value == null ? "" : String(value);
        input.oninput = onInput;
        return input;
    }

    function selectInput(options, selectedValue, onChange) {
        const select = document.createElement("select");
        (options || []).forEach(function (pair) {
            if (pair && Array.isArray(pair.options)) {
                const group = document.createElement("optgroup");
                group.label = pair.name || pair.label || pair.id || "Other";
                pair.options.forEach(function (item) { appendSelectOption(group, item, selectedValue); });
                select.appendChild(group);
            } else {
                appendSelectOption(select, pair, selectedValue);
            }
        });
        select.onchange = onChange;
        return select;
    }

    function appendSelectOption(parent, pair, selectedValue) {
        const option = document.createElement("option");
        const value = Array.isArray(pair) ? pair[0] : pair && pair.id;
        const label = Array.isArray(pair) ? pair[1] : pair && pair.name;
        option.value = value;
        option.textContent = label || value;
        if (value === selectedValue) option.selected = true;
        parent.appendChild(option);
    }

    function optPair(value) {
        return [value, labelize(value)];
    }

    function labelize(value) {
        return String(value || "")
            .replace(/_/g, " ")
            .replace(/\b\w/g, function (m) { return m.toUpperCase(); });
    }

    function sanitizeId(value) {
        return trim(value).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    }

    function formatHours(value) {
        const n = coerceNumber(value, 0);
        if (Math.abs(n - Math.round(n)) < 0.05) return String(Math.round(n)) + " h";
        return n.toFixed(1) + " h";
    }

    // -------------------------------------------------------------------------
    // Host editor integration
    // -------------------------------------------------------------------------

    function addActionAndMenus() {
        ui.actions.addAction(ACTION_ID, function () {
            openEquipmentDialog(getActiveGardenModule());
        });

        const action = ui.actions.get(ACTION_ID);
        if (action) action.label = "Trellis Equipment…";

        // CHANGE: Inventories owns Equipment access; retain the action and existing canvas context menu without appending a menu-bar entry.

        patchContextMenu();
    }

    function patchContextMenu() {
        if (!graph.popupMenuHandler || graph.__trellisEquipmentContextPatched) return;
        graph.__trellisEquipmentContextPatched = true;

        const oldFactory = graph.popupMenuHandler.factoryMethod;
        graph.popupMenuHandler.factoryMethod = function (menu, cell, evt) {
            if (typeof oldFactory === "function") oldFactory.apply(this, arguments);
            if (window.TrellisContentPolicy?.isWorkspace?.(ui) === false) return; // NEW

            const moduleCell = cell ? findAncestorGardenModule(cell) : getActiveGardenModule();
            const isRootClick = !cell;
            if (!moduleCell && !isRootClick) return;

            menu.addSeparator();
            menu.addItem("Trellis Equipment…", null, function () {
                openEquipmentDialog(moduleCell || getActiveGardenModule());
            });
        };
    }

    function fireTrellisEvent(name, detail) {
        try {
            if (typeof mxEventObject !== "undefined" && graph.fireEvent) {
                graph.fireEvent(new mxEventObject(name, "detail", detail || {}));
            }
        } catch (err) {
            // Non-fatal: custom DOM event below is enough for many integrations.
        }

        try {
            document.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
        } catch (err) {
            // Ignore older browser edge cases.
        }
    }

    window.TrellisEquipmentEditor = { open: (snapshot, save, options = {}) => openEquipmentDialog({ id: snapshot.garden.gardenId, __detachedInventory: true, getAttribute: () => null }, { detached: true, snapshot, save, surfaceTheme: options.surfaceTheme }) }; // CHANGE: the optional opening theme also applies to detached library equipment.
    graph.__trellisEquipment = {
        version: PLUGIN_VERSION,
        attrs: ATTRS,
        taskAttrs: TASK_ATTRS,
        events: EVENTS,
        /** Creation defaults are explicit; reading an existing garden never adds definitions. */ // CHANGE
        starterDefinitions() { // CHANGE
            const types = clone(DEFAULT_TASK_TYPES).map(normalizeTaskType).sort(byName); // CHANGE
            return { // CHANGE
                equipment_inventory_json: { version: 1, items: clone(DEFAULT_EQUIPMENT).map(item => normalizePlanningEquipment(item, types)).sort(byName) }, // CHANGE
                task_type_registry_json: { version: 1, items: types }, // CHANGE
                equipment_capability_registry_json: { version: 1, items: clone(DEFAULT_CAPABILITIES).map(normalizeCapability).sort(byName) } // CHANGE
            }; // CHANGE
        }, // CHANGE
        openDialog: openEquipmentDialog,
        getActiveGardenModule: getActiveGardenModule,
        readEquipmentInventory: readEquipmentInventory,
        writeEquipmentInventory: writeEquipmentInventory,
        readTaskTypeRegistry: readTaskTypeRegistry,
        writeTaskTypeRegistry: writeTaskTypeRegistry,
        readCapabilityRegistry: readCapabilityRegistry,
        writeCapabilityRegistry: writeCapabilityRegistry,
        isEquipmentAvailable: isEquipmentAvailable,
        findAvailableEquipmentByCapability: findAvailableEquipmentByCapability,
        checkCapabilities: checkCapabilities,
        buildTaskEquipmentWarnings: buildTaskEquipmentWarnings,
        buildAllWarnings: buildAllWarnings,
        estimateTaskHours: estimateTaskHours,
        readEquipmentIds, readPlanningOverride, resolvePlanningContext, recommendForTask, estimatePlanningSelection, listPlanningTasks, planningGarden, // NEW

        listPresets: () => clone(EQUIPMENT_PRESETS),
        equipmentThumbnail, groupedTaskTypeOptions,
        renderTaskTypeControls: renderTaskTypeControls,
        __test: {
            equipmentCandidate, normalizeEquipment,
            normalizePlanningEquipment, // NEW
            normalizeTaskType: normalizeTaskType,
            normalizeCapability: normalizeCapability,
            normalizeEffect: normalizeEffect,
            validateEquipmentState: validateEquipmentState,
            buildImportPreview: buildImportPreview,
            renameCapabilityId: renameCapabilityId,
            renameTaskTypeId: renameTaskTypeId,
            deleteCapabilityId: deleteCapabilityId,
            deleteTaskTypeId: deleteTaskTypeId,
            calculateReplacementDate: calculateReplacementDate,
            isIsoDate: isIsoDate,
            yearlyReplacementReserve, annualMaintenanceCost, annualMaintenanceHours, nextMaintenance, equipmentCandidate
        },
        defaults: {
            equipment: DEFAULT_EQUIPMENT.map(item => normalizePlanningEquipment(item, DEFAULT_TASK_TYPES)), // CHANGE
            taskTypes: clone(DEFAULT_TASK_TYPES),
            capabilities: clone(DEFAULT_CAPABILITIES)
        }
    };

    addActionAndMenus();
    fireTrellisEvent("trellisEquipmentPluginReady", { graph, api: graph.__trellisEquipment });
});
