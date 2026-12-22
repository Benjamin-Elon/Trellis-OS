/** Runs in the renderer of both the mxGraph and native fixtures. */
async function yearPlanRoundTrip(ui, garden, managed) {
    const graph = ui.editor.graph;
    const file = { getTitle: () => "Year plan fixture.drawio" };
    ui.getCurrentFile = () => file;
    ui.currentPage = { getId: () => "local", root: graph.model.getRoot() };
    ui.pages = [ui.currentPage];
    const references = {
        current: "v", manifests: { v: { heads: { tomato: "p" } } },
        bindings: { tomato: { table: "Plants", key: { plant_id: 1 } } },
        revisions: { p: { data: { plant_name: "Tomato", plant_id: 1 } } }
    };
    garden.value.setAttribute("trellis_references_json", JSON.stringify(references));
    const db = graph.__trellisReferences;
    graph.__trellisReferences = { ...db, sqlContext: cell => ({ ...db.sqlContext(cell), garden, store: references }) };
    const errors = [];
    ui.handleError = error => errors.push(error.message);
    window.alert = message => errors.push(message);
    if (managed) {
        const ownerId = "fixture-owner";
        garden.value.setAttribute("trellis_owner_user_id", ownerId);
        graph.__trellisUsers = {
            getCurrentUser: () => ({ id: ownerId, name: "Sam" }),
            getManagementSummary: () => ({ complete: true, ownedGardens: [{ key: JSON.stringify(["local", garden.id]) }] })
        };
        graph.__trellisSharing = { getInfo: () => ({ managed }), context: () => ({ diagramId: "test", documentGeneration: 1 }) };
        const account = { canEdit: true, revision: 1, plans: {}, drafts: {}, references };
        window.trellisInventories = {
            read: async () => JSON.parse(JSON.stringify(account)),
            savePlan: async command => {
                if (command.kind !== "plan.publish" || command.baseRevision !== account.revision) throw new Error("Unexpected plan write");
                account.plans[command.year] = JSON.parse(JSON.stringify(command.plan));
                account.revision++;
            }
        };
    }
    window.USL.scheduler = { resolveCityForModule: async () => ({ ok: true, city: { name: "Fixture" } }) };
    window.USL.tiler ||= { listGardenBeds: () => [] };
    window.addEventListener("usl:harvestWindowsNeeded", event => {
        const { moduleCellId, year, crops } = event.detail;
        setTimeout(() => window.dispatchEvent(new CustomEvent("usl:harvestWindowsSuggested", { detail: {
            moduleCellId, year, results: crops.map(crop => ({ ...crop, harvestStart: year + "-06-01", harvestEnd: year + "-06-07", shelfLifeDays: 7 }))
        } })), 5);
    });

    const get = selector => document.querySelector(selector);
    const button = (label, root = document) => [...root.querySelectorAll("button")].find(node => node.textContent.trim() === label);
    const picker = label => [...document.querySelectorAll(".yp-package-transfer-pane button")].find(node => node.textContent.trim() === label);
    const enter = (node, value, type = "input") => {
        node.value = value;
        node.dispatchEvent(new Event(type, { bubbles: true }));
    };
    async function ready(label, match) {
        const deadline = Date.now() + 4500;
        while (!match()) {
            if (errors.length || Date.now() > deadline) throw new Error(label + " failed. " + errors.join(" ") + " " + document.body.textContent.replace(/\s+/g, " ").slice(-650));
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        return match();
    }
    const click = async (label, find = () => button(label)) => {
        const control = await ready(label, () => { const node = find(); return node && !node.disabled && node; });
        control.click();
    };
    const allocate = () => get('[data-trellis-quickstart="allocation"]');
    window.TrellisPreferences.gardenView(ui).setYear(garden, 2026);
    graph.setSelectionCell(garden);
    await ready("Blank owner plan", () => allocate()?.disabled && /Create a year plan/.test(allocate().title));
    await click("Plan", () => get('[data-trellis-quickstart="plan"]'));
    await click("Add/Remove crops");
    const scope = get(".yp-plan-hero-sub");
    if (!scope || getComputedStyle(scope).display === "none" || !scope.textContent.includes(managed ? "Sam’s gardens" : "All gardens")) {
        throw new Error("The planner does not identify the active gardens");
    }
    await ready("Tomato picker", () => get(".yp-picker-search"));
    enter(get(".yp-picker-search"), "Tomato");
    await click("Tomato", () => picker("Add all visible"));
    await click("Apply changes");
    await click("Packages");
    await click("Add package");
    const packageField = name => get(".yp-package-row [data-year-plan-field=" + name + "]");
    enter(packageField("unit"), "kg");
    enter(packageField("baseType"), "kg", "change");
    enter(packageField("baseQty"), "1");
    enter(packageField("price"), "2");
    await click("Self Sufficiency", () => get('[data-year-plan-tab="self-sufficiency"]'));
    await click("Add demand", () => get('[data-trellis-quickstart="plan-demand-add-self"]'));
    await click("Household package", () => picker("Add"));
    await click("Apply changes");
    const quantity = await ready("Demand quantity", () => get('[data-year-plan-panel="self-sufficiency"] [data-year-plan-field="qty"]'));
    enter(quantity, "10");
    await click("Plan Check", () => get('[data-year-plan-tab="plan-check"]'));
    await ready("Plan Check target", () => /Target\s*10\.0 kg/.test(get(".yp-plan-check-summary")?.textContent));
    await click("Save & Close");
    await ready("Saved owner plan enables Allocate", () => !get(".yp-modal-card") && allocate() && !allocate().disabled);
    if (garden.getAttribute("plan_year_json")) throw new Error("Published plan was written to a garden attribute");
    const { plans } = await window.TrellisOwnerWorkspace.readPlanningContext(ui, garden);
    if (plans[2026].crops.length !== 1 || plans[2026].selfSufficiency.lines[0].qty !== 10) throw new Error("Owner plan did not round trip");
    await click("Allocate", allocate);
    await ready("Allocate reads saved demand", () => window.USL.allocate.isActive() && /10(?:\.0+)? kg unmet of 10(?:\.0+)? kg demand/.test(document.body.textContent));
    window.USL.allocate.close();
    if (errors.length) throw new Error(errors.join(" "));
    return true;
}

module.exports = { yearPlanRoundTrip };
