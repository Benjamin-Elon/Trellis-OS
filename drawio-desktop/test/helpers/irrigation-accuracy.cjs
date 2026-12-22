const assert = require('node:assert/strict');

// Runs in the native graph and reference-service fixture, after the UI checks.
async function checkGarden() {
    api.closeIrrigationMode();
    graph.clearSelection();
    graph.removeCells((garden.children || []).slice());
    garden.value.setAttribute('trellis_owner_user_id','alice');
    const h = api.__test, ref = graph.__trellisReferences;
    const selected = ['poly_mainline_3_4','poly_distribution_1_2','end_cap_1_2_barb','barb_tee_1_2',
        'drip_tape_8mil_12in','barb_coupler_1_2','reducer_3_4_to_1_2_barb'];
    const items = api.starterCatalog().items.filter(p => selected.includes(p.id));
    const tape = items.find(p => p.id === 'drip_tape_8mil_12in');
    Object.assign(tape.specs,{ emitterSpacingIn:12, emitterFlowGph:6, minOperatingPressurePsi:12, maxOperatingPressurePsi:25 });
    tape.unitCost = 0.13;
    const accept = async () => {
        api.writeCatalog(garden,{items});
        const base = ref.read(garden), candidate = ref.getDraft(garden).candidate;
        const request = ref.submit(garden,garden,base,candidate);
        ref.commit(await ref.preview(garden,request.id,request.changes.filter(i=>!i.dependency).map(i=>i.entityId)));
    };
    await accept();
    const source = h.createSourceAssembly(garden,'Well',{connectorType:'barb', nominalSize:'3/4',pipeConnection:true,
        usableFlowGpm:1.5,staticPressurePsi:22},{x:50,y:20}).source;
    const bed = graph.insertVertex(garden,'audit-bed',xml({garden_bed:'1',label:'East'}),50,460,304.8,100);
    const assembly = h.createBedAssembly(garden,bed).assembly;
    const recipe = { inletPartId:'reducer_3_4_to_1_2_barb',rowPartId:tape.id,rowTakeoffPartId:'barb_tee_1_2',
        rowEndCapPartId:'end_cap_1_2_barb',headerEndCapPartId:'end_cap_1_2_barb',emitterSpacingIn:12 };
    const bom = h.computeBedTemplateBom(api.readCatalog(garden),assembly.geometry,'drip_tape_bed',1,'width',recipe);
    h.commitBedTemplate(garden,'east',assembly,{ ...recipe,templateId:'drip_tape_bed', templateModel:'bom', recipeVersion:1,
        rowOrientation:'width',resolvedBomParts:bom.recipe.resolvedBomParts, supplyPipePartId:bom.recipe.supplyPipePartId,
        requiredParts:bom.requiredParts, anchorPartId:bom.anchorPartId, demand:bom.demand,spacing:{rows:1,emitterInches:12} });
    const connect = h.createAssemblyConnection(garden,{cellId:source.id,role:'output',index:0},{cellId:assembly.id,role:'input',index:0});
    if (!connect.edge) throw new Error('Irrigation connection failed ' + connect.reason);
    const edge = connect.edge;
    const route = () => JSON.parse(edge.getAttribute(api.attrs.ROUTE_JSON) || "null");
    const report = () => JSON.parse(garden.getAttribute(api.attrs.DASHBOARD_JSON));
    const summary = () => {
        const z = api.readZones(garden)[0];
        const view = api.buildAnalysisView(garden,{zoneId:z.id}).analysis;
        const row = api.buildBomRows(garden).rows.find(r => r.partId === 'poly_mainline_3_4');
        const saved = report();
        return { demand:view.demandGpm, margin:view.endpointLabels[0].marginPsi,
            zone:saved.zones[0], report:saved.worstHydraulicMarginPsi, configured:saved.configuredBedCount,
            connected:saved.percentIrrigated, satisfactory:saved.completeness,
            horizontal:route()?.horizontalM, required:row.requiredQuantity*0.3048, allowance:row.allowanceFt*0.3048 };
    };
    // Opening an older drawing may measure the route for display. It must
    // take an explicit edit before the measurement is written to the model.
    edge.value.removeAttribute(api.attrs.ROUTE_JSON);
    const old = serialized();
    const oldRequired = summary().required;
    const oldUnchanged = old === serialized();
    api.refreshPipeMeasurements(garden);
    const refreshed = summary().required;
    const refreshEdit = edits.at(-1);
    refreshEdit.undo();
    const refreshUndone = !edge.getAttribute(api.attrs.ROUTE_JSON);
    refreshEdit.redo();
    const geometry = edge.geometry.clone();
    geometry.points = [new mxPoint(550,310)];
    graph.model.setGeometry(edge,geometry);
    const rerouted = summary(), reroutedXml = serialized(), rerouteEdit = edits.at(-1);
    rerouteEdit.undo();
    graph.setCellStyles('curved','1',[edge]);
    graph.view.scaleAndTranslate(2.5,11,37);
    api.refreshPipeMeasurements(garden);
    const styled = summary().required;
    graph.setCellStyles('curved',null,[edge]);
    graph.view.scaleAndTranslate(1,0,0);
    const initial = summary();
    const start = serialized();
    const zoom = [0.5,1,2.5].map(scale => {
        graph.view.scaleAndTranslate(scale,17,23);
        return summary().required;
    });
    const clean = start === serialized();
    graph.view.scaleAndTranslate(1,0,0);
    graph.moveCells([bed],0,609.6);
    const moved = summary(), movedXml = serialized();
    const move = edits.at(-1);
    move.undo();
    const undone = summary();
    move.redo();
    const redone = summary();
    api.openIrrigationMode(garden,{preserveViewport:true});
    graph.setSelectionCell(assembly);
    await frames();
    const elevation = graph.container.querySelector('[data-trellis-quickstart="bed-elevation"]');
    if (!elevation) throw new Error('Missing bed elevation input');
    elevation.value = elevation.parentElement.textContent.includes('(ft)') ? '10' : '3.048';
    elevation.dispatchEvent(new Event('input',{bubbles:true}));
    elevation.dispatchEvent(new Event('blur'));
    await frames();
    api.closeIrrigationMode();
    const elevated = summary(), elevatedXml = serialized();
    tape.specs.emitterFlowGph = 12;
    tape.unitCost = 0.50;
    await accept();
    graph.moveCells([bed],40,0);
    const afterRevision = summary();
    const tapeCost = () => api.buildBomRows(garden).rows.find(row => row.partId === tape.id).totalCost;
    const originalCost = tapeCost();
    function resize(width) {
        const g = bed.geometry.clone();
        g.width = width;
        graph.resizeCell(bed,g);
        return summary();
    }
    const resized = resize(457.2), resizedCost = tapeCost();
    const overloaded = resize(609.6);
    // Property panels can write directly through the model, bypassing
    // mxGraph's interactive CELLS_RESIZED and CELLS_MOVED events.
    const g = bed.geometry.clone();
    g.y += 304.8;
    g.width = 304.8;
    graph.model.setGeometry(bed,g);
    const directEdit = summary();
    edits.at(-1).undo();
    const directUndo = summary();
    const snapshot = serialized(), doc = mxUtils.parseXml(snapshot);
    const reopened = new mxGraphModel();
    new mxCodec(doc).decode(doc.documentElement,reopened);
    graph.model.setRoot(reopened.root);
    window.garden = graph.model.getCell('garden');
    const beforeRead = serialized();
    const restored = api.readDashboardSummary(window.garden);
    const untouched = beforeRead === serialized();
    graph.removeCells([graph.model.getCell(edge.id)]);
    const disconnected = api.readDashboardSummary(window.garden);
    return { old, oldRequired, oldUnchanged, refreshed, refreshUndone, rerouted, reroutedXml, styled,
        initial, start, moved, movedXml, undone, redone, zoom, clean, elevated, elevatedXml,
        afterRevision, originalCost, resized, resizedCost, overloaded, directEdit, directUndo, restored, untouched, disconnected };
}

module.exports = async function verifyIrrigationAccuracy(run) {
    const result = await run('(' + checkGarden.toString() + ')()');
    const close = (x,y) => assert.ok(Number.isFinite(x) && Math.abs(x-y)<1e-6, JSON.stringify({x,y}));
    const { initial, moved, elevated, overloaded } = result;
    assert.equal(result.oldUnchanged,true);
    assert.equal(result.refreshUndone,true);
    close(result.oldRequired,initial.required);
    close(result.refreshed,initial.required);
    close(result.styled,initial.required);
    assert.ok(result.rerouted.required > initial.required+2);
    assert.equal(result.clean,true);
    assert.equal(initial.configured,1);
    assert.equal(initial.connected,100);
    close(initial.demand,1);
    close(initial.required,initial.horizontal);
    for (const value of result.zoom) close(value,initial.required);
    assert.ok(moved.horizontal > initial.horizontal + 5);
    close(result.undone.required,initial.required);
    close(result.redone.required,moved.required);
    close(elevated.required,moved.horizontal+3.048);
    close(elevated.allowance,elevated.required - Math.hypot(moved.horizontal,3.048));
    assert.ok(elevated.margin < moved.margin-4.33);
    close(result.afterRevision.demand,1);
    close(result.originalCost,1.30);
    close(result.resized.demand,1.5);
    close(result.resizedCost,1.95);
    assert.equal(result.resized.zone.overCapacity,false);
    assert.equal(overloaded.zone.overCapacity,true);
    assert.equal(overloaded.satisfactory,0);
    close(result.directEdit.demand,1);
    assert.ok(Math.abs(result.directEdit.horizontal-overloaded.horizontal)>0.1);
    close(result.directUndo.demand,overloaded.demand);
    close(result.directUndo.horizontal,overloaded.horizontal);
    close(result.restored.zones[0].demandGpm,2);
    assert.equal(result.untouched,true);
    assert.equal(result.disconnected.percentIrrigated,0);
    assert.equal(result.disconnected.configuredBedCount,1);
    for (const state of [initial,moved,elevated,result.afterRevision,result.resized,overloaded]) {
        close(state.margin,state.zone.worstMarginPsi);
        close(state.margin,state.report);
        close(state.demand,state.zone.demandGpm);
    }

    const { purchasingFacts } = await import('../../src/main/trellis-procurement-projection.js');
    await import('../../src/main/trellis-owner-workspace.js');
    const workspace = globalThis.TrellisOwnerWorkspaceCore.empty({projectId:'audit',ownerIdentityId:'alice'});
    const projected = xml => purchasingFacts('<mxfile><diagram id="page">' + xml + '</diagram></mxfile>',workspace,2027)
        .requirements.find(r => r.partId === 'poly_mainline_3_4');
    for (const [diagram, state] of [[result.start,initial],[result.reroutedXml,result.rerouted],[result.movedXml,moved],[result.elevatedXml,elevated]]) {
        const pipe = projected(diagram);
        assert.ok(pipe);
        assert.equal(pipe.issue,'');
        close(pipe.quantity,state.required);
        close(pipe.allowanceM || 0,state.allowance);
    }
    assert.match(projected(result.old).issue,/route length/);
    const stale = result.movedXml.replace(/irrigation_route_json="[^"]+"/,result.start.match(/irrigation_route_json="[^"]+"/)[0]);
    assert.match(projected(stale).issue,/route length/);
    console.log('Irrigation accuracy and saved Purchasing projection passed');
};
