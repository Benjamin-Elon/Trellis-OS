const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createYearPlannerHarness, PLUGIN_PATH } = require("./helpers/year-planner-harness.cjs");
const { loadPlantTilerMxGraph } = require("./helpers/plant-tiler-mxgraph-harness.cjs");
const { yearPlanRoundTrip } = require("./helpers/year-plan-round-trip.cjs");

test("a later draft save cannot retry a failed Reset or Discard", async t => {
    const f = loadPlantTilerMxGraph();
    t.after(() => f.close());
    const { window, graph, ui, moduleCell } = f;
    const writes = [];
    graph.__trellisUsers = { getCurrentUser: () => ({ id: "owner" }) };
    graph.__trellisSharing = { getInfo: () => ({ managed: true }), context: () => ({ diagramId: "fixture", documentGeneration: 1 }) };
    moduleCell.value.setAttribute("trellis_owner_user_id", "owner");
    window.trellisInventories = {
        read: async () => ({ revision: 4, canEdit: true }),
        savePlan: async command => {
            writes.push(command.kind);
            assert.equal(command.baseRevision, 4);
            if (command.kind !== "plan.draft") throw new Error("Removal rejected");
        }
    };
    window.eval(fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), "Trellis_Owner_Workspace.js"), "utf8"));
    const workspace = await window.TrellisOwnerWorkspace.open(ui, moduleCell);
    for (const kind of ["plan.remove", "plan.discard"]) {
        await assert.rejects(workspace.save({ kind, year: 2026 }), /Removal rejected/);
        await workspace.save({ kind: "plan.draft", year: 2026, plan: { crops: [] } });
    }
    assert.deepEqual(writes, ["plan.remove", "plan.draft", "plan.discard", "plan.draft"]);
});

for (const managed of [false, true]) {
    test("blank " + (managed ? "managed" : "local") + " plan reaches Allocate through the owner workspace", async t => {
        const f = loadPlantTilerMxGraph();
        const h = createYearPlannerHarness();
        t.after(() => { f.close(); h.window.close(); });
        const { window, graph, ui, moduleCell } = f;
        window.__USL_YEAR_PLANNER_TEST_HOOK__ = true;
        graph.__trellisReferences = h.graph.__trellisReferences;
        window.HTMLCanvasElement.prototype.getContext = () => h.document.createElement("canvas").getContext("2d");
        for (const plugin of [
            "Trellis_Allocation_Core", "Trellis_Seeds_Core", "Trellis_Procurement_Core",
            "Trellis_Owner_Workspace_Core", "Trellis_Owner_Workspace", "Trellis_Planner_Core",
            "Year_Planner", "Allocate_Planner", "Garden_Dashboard"
        ]) window.eval(fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), plugin + ".js"), "utf8"));
        const run = window.eval("(" + yearPlanRoundTrip.toString() + ")");
        assert.equal(await run(ui, moduleCell, managed), true);
    });
}
