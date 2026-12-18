/** Ordered desktop plugins. Only these IDs are enabled in a new profile. */
const defaults = [
    ["trellisUpdatesLinks", "Trellis_Updates_Links.js"],
    ["trellisDatabaseTools", "Trellis_Database_Tools.js"],
    ["trellisUiCleanup", "Trellis_UI_Cleanup.js"],
    ["gardenReferences", "Garden_References.js"],
    ["trellisUsers", "Trellis_Users.js"],
    ["trellisSyncthing", "Trellis_Syncthing.js"],
    ["trellisContextMenu", "Trellis_Context_Menu.js"],
    ["trellisObjectDetails", "Trellis_Object_Details.js"],
    ["gardenSuccession", "Bed_Succession_Navigator.js"],
    ["plantingGroup", "Planting_Group.js"],
    ["gardenTasks", "Garden_Task_Manager.js"],
    ["gardenGuide", "Garden_Guide.js"],
    ["gardenQuickstart", "Garden_Quickstart.js"],
    ["gardenRoadmapCore", "Garden_Roadmap_Core.js"],
    ["gardenRoadmaps", "Garden_Roadmap_Manager.js"],
    ["gardenModules", "Modules_Standalone.js"],
    ["gardenParenting", "Planting_Group_Parenting_Controls.js"],
    ["gardenScheduler", "Garden_Scheduler_Dialog.js"],
    ["gardenClickThrough", "Deep_Click_Through.js"],
    ["gardenLinking", "Vertex_Linking_Standalone.js"],
    ["tidyContextMenu", "Tidy_Context_Menu.js"],
    ["createdChangeMap", "Created_Change_Map.js"],
    ["trellisInventories", "Trellis_Inventories.js"],
    ["gardenDashboard", "Garden_Dashboard.js"],
    ["gardenPlanner", "Year_Planner.js"],
    ["gardenAllocate", "Allocate_Planner.js"],
    ["gardenScale", "Garden_Scale.js"],
    ["gardenBeds", "Garden_Beds.js"],
    ["gardenStructures", "Garden_Structures.js"],
    ["gardenEquipment", "Garden_Equipment.js"],
    ["gardenIrrigationPlanner", "Garden_Irrigation_Planner.js"]
];

// Private dependencies are ordered by their prerequisites. Optional third field is the registry ID.
const inventory = [
    ["Trellis_Allocation_Core.js", "TrellisAllocationCore", "trellisAllocationCore"],
    ["Trellis_Seeds_Core.js", "TrellisSeedsCore", "trellisSeedsCore"],
    ["Trellis_Fulfillment_Core.js", "TrellisFulfillmentCore"],
    ["Trellis_Fulfillment.js", "TrellisFulfillment"],
    ["Trellis_Procurement_Core.js", "TrellisProcurementCore"],
    ["Trellis_Procurement.js", "TrellisProcurement"],
    ["Trellis_Seed_Matching_Core.js", "TrellisSeedMatchingCore"],
    ["Trellis_Seed_Matching.js", "TrellisSeedMatching"],
    ["Trellis_CSA_Matching_Core.js", "TrellisCsaMatchingCore"],
    ["Trellis_CSA_Matching.js", "TrellisCsaMatching"],
    ["Trellis_Owner_Workspace_Core.js", "TrellisOwnerWorkspaceCore"],
    ["Trellis_Owner_Workspace.js", "TrellisOwnerWorkspace"],
    ["Trellis_Exchange_Core.js", "TrellisExchangeCore", "trellisExchangeCore"],
    ["Trellis_Planner_Core.js", "TrellisPlannerCore", "trellisPlannerCore"]
];
const roadmap = { core: 'gardenRoadmapCore', manager: 'gardenRoadmaps', required: 'TrellisRoadmapCore' };
// Scheduler dependencies register under USL.scheduler and run in separate reference views.
const scheduler = [
    ['Garden_Scheduler_Shared_Core.js', 'sharedCore', ['ScheduleInputs', 'resolveHarvestWindowDays', 'parseISODateUTCValue', 'classifySelectedSowDate']],
    ['Garden_Scheduler_Annual_Core.js', 'annualCore', ['Planner', 'computeAnnualScheduleResult']],
    ['Garden_Scheduler_Perennial_Core.js', 'perennialCore', ['computePerennialScheduleResult']]
];
const consumers = ['trellisInventories', 'gardenPlanner'];
const aliases = { plantTiler: 'plantingGroup', bedsucc: 'gardenSuccession' };
const base = 'plugins/garden_planner_plugins/';
const registry = Object.fromEntries(defaults.map(([id, file]) => [id, base + file]));
for (const [file, , id] of inventory) if (id) registry[id] = base + file;
for (const [alias, id] of Object.entries(aliases)) registry[alias] = registry[id];
const desktop = { trellisApiKeys: base + 'Trellis_API_Keys.js' };
// Existing desktop profiles receive each default once, in historical migration order.
const migrations = [
    ['trellisSyncthing', '.trellisSyncthingDefault.v1'],
    ['trellisObjectDetails', '.trellisObjectDetailsDefault.v1'],
    ['gardenStructures', '.trellisGardenStructuresDefault.v1'],
    ['trellisApiKeys', '.trellisApiKeysDefault.v1'],
    ['gardenQuickstart', '.trellisQuickstartDefault.v1', true],
    ['trellisInventories', '.trellisInventoriesDefault.v1']
];
module.exports = { desktop, migrations, defaults, inventory, consumers, aliases, base, registry, roadmap, scheduler };
