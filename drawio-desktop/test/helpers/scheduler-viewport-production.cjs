/** Production-only camera regression; never substitutes the graph or scheduler implementation. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE

/** Install synthetic beds and read-only diagnostics after the real private document becomes editable. */ // CHANGE
async function initialize() { // CHANGE
    await Trellis.sharing.whenDocumentReady(); await Trellis.sharing.settleObjectEdits(); // CHANGE
    graph.__trellisQuickstart?.setPreferences({ automatic: false, readAloud: false }); graph.__trellisQuickstart?.close(); // CHANGE
    while (smokeUi.dialog) smokeUi.hideDialog(); // CHANGE
    const garden = Object.values(graph.model.cells).find(cell => cell.getAttribute?.('garden_module') === '1') || graph.insertVertex(null, null, value({ garden_module: 1, trellis_reference_pending: 1, trellis_owner_user_id: Trellis.users.getCurrentUser().id, label: 'Viewport garden' }), 1000, 1000, 400, 800, 'swimlane;module=1;'); // CHANGE: initialize an unselected fixture garden without racing the first-settings wizard.
    await frames(); // CHANGE
    if (garden.getAttribute('trellis_reference_pending') === '1') { // CHANGE
        const definitions = await graph.__trellisReferences.initialize(garden); // CHANGE
        const city = (await trellisGardenLibrary.cities()).cities[0]; definitions.finalize(city.cityId); // CHANGE
        graph.model.beginUpdate(); try { definitions.apply(); } finally { graph.model.endUpdate(); } // CHANGE
    } // CHANGE
    if (!TrellisProjectLocation.read(smokeUi, garden)) { // CHANGE: direct fixture creation must complete the same project-city requirement as Garden Settings.
        const store = graph.__trellisReferences.read(garden), city = TrellisReferenceCore.project(store).tables.Cities[0]; // CHANGE
        graph.model.beginUpdate(); try { TrellisProjectLocation.write(smokeUi, TrellisProjectLocation.capture(city.city_id, store)); } finally { graph.model.endUpdate(); } // CHANGE
    } // CHANGE
    window.viewportBed = graph.insertVertex(garden, null, value({ garden_bed: 1, label: 'Viewport test' }), 0, 0, 300, 300, 'dashed=1;'); // CHANGE
    await Trellis.sharing.settleObjectEdits(); await frames(); // CHANGE
    window.viewportOwner = () => graph.__trellisSchedulingMode; // CHANGE
    window.viewportState = () => viewportOwner().getSession(); // CHANGE
    window.viewportButton = label => [...(viewportState()?.editor?.column || graph.container).querySelectorAll('button')].find(button => button.textContent === label || button.getAttribute('aria-label') === label); // CHANGE
    window.viewportAuthored = () => JSON.stringify({ xml: graph.__trellisLocalView.canonical(() => mxUtils.getXml(new mxCodec().encode(graph.model))), count: undo.history.length, index: undo.indexOfNextAdd }); // CHANGE: compare authored cells, excluding regenerated local LOD summaries.
    window.viewportCalls = []; // CHANGE
    const original = graph.view.scaleAndTranslate; // CHANGE
    graph.view.scaleAndTranslate = function (scale, x, y) { // CHANGE
        const result = original.apply(this, arguments); // CHANGE
        viewportCalls.push({ requested: { scale, x, y }, actual: { scale: this.scale, x: this.translate.x, y: this.translate.y } }); return result; // CHANGE
    }; // CHANGE
    window.viewportSnapshot = () => { // CHANGE
        const state = viewportState(), call = viewportCalls.at(-1), target = call.requested; // CHANGE
        const rect = element => { const r = element.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }; // CHANGE
        const actual = TrellisSchedulerCanvas.captureViewport(graph); // CHANGE
        return { target, actual, fitted: state.fitted, bed: rect(graph.view.getState(viewportBed).shape.node), occupancy: rect(state.occupancy), column: rect(state.editor.column), host: rect(state.host), normalized: viewportCalls.some(call => Math.abs(call.requested.x - call.actual.x) > 1 || Math.abs(call.requested.y - call.actual.y) > 1) }; // CHANGE
    }; // CHANGE
} // CHANGE

/** Retain actual requested scroll offsets before the camera applies them, without wrapping camera internals. */ // CHANGE
async function prepareView(scale) { // CHANGE
    graph.clearSelection(); await frames(); // CHANGE
    graph.view.setScale(scale); graph.container.scrollLeft = 100; graph.container.scrollTop = 120; // CHANGE
    graph.setSelectionCell(viewportBed); await USL.scheduler.showOccupancy(smokeUi, viewportBed, { year: 2026 }); await frames(); // CHANGE
} // CHANGE

/** Check projected bed placement against the fit equation independently of the camera's translation representation. */ // CHANGE
function verify(snapshot, name) { // CHANGE
    const { actual, fitted, host, bed, column, occupancy } = snapshot; // CHANGE
    assert.ok(fitted, name + ' completed camera fit'); // CHANGE
    const offset = view => ({ x: view.scale * view.x - view.left, y: view.scale * view.y - view.top }); // CHANGE
    const expected = offset(snapshot.expected), observed = offset(actual); // CHANGE
    assert.ok(Math.abs(observed.x - expected.x) <= 2 && Math.abs(observed.y - expected.y) <= 2, name + ' screen offsets: ' + JSON.stringify(snapshot)); // CHANGE
    assert.ok(bed.left >= host.left - 2 && bed.right <= host.right + 2 && bed.bottom <= host.bottom + 2, name + ' bed fits'); // CHANGE
    assert.ok(column.left >= host.left && column.right <= host.right + 2 && column.top >= host.top && column.bottom <= host.bottom + 2, name + ' editor fits'); // CHANGE
    assert.ok(occupancy.bottom <= bed.top - 15, name + ' occupancy clears the bed'); // CHANGE
} // CHANGE

/** Keep model failures readable without dumping the fixture's embedded images and reference catalog. */ // CHANGE
function assertAuthored(actual, expected, message) { // CHANGE
    if (actual === expected) return; // CHANGE
    const before = JSON.parse(expected), after = JSON.parse(actual); let index = 0; // CHANGE
    while (index < before.xml.length && before.xml[index] === after.xml[index]) index++; // CHANGE
    assert.fail(message + ': ' + JSON.stringify({ history: [before.count, after.count], cursor: [before.index, after.index], xmlIndex: index, before: before.xml.slice(Math.max(0, index - 100), index + 150), after: after.xml.slice(Math.max(0, index - 100), index + 150) })); // CHANGE
} // CHANGE

/** Use the existing isolated full-application startup and owned shutdown. */ // CHANGE
module.exports = async function ({ run, win, until }) { // CHANGE
    await until(() => run('Trellis.sharing.getStatus()?.editingAvailability?.available === true'), 'viewport coordinator'); // CHANGE
    await run('(' + initialize + ')()'); // CHANGE
    async function settle() { // CHANGE
        try { await until(() => run('(()=>{const s=viewportState();if(s?.notice.getAttribute("role")==="alert")throw Error(s.notice.textContent);return !!s?.editor&&!s.loading&&!!s.fitted;})()'), 'viewport scheduler ready'); } // CHANGE
        catch (error) { console.error('VIEWPORT_READY_STATE:', await run('(()=>{const s=viewportState();return {editing:s?.editing,loading:s?.loading,editor:!!s?.editor,fitted:s?.fitted,notice:s?.notice.textContent,expected:viewportExpected,calls:viewportCalls.slice(-2),dialog:smokeUi.dialog?.container.textContent.slice(0,300),body:document.body.textContent.slice(-600)}})()')); throw error; } // CHANGE
        await run('frames()'); // CHANGE
    } // CHANGE
    async function snapshot(name) { // CHANGE
        const result = await run('({...viewportSnapshot(), expected:viewportExpected})'); // CHANGE
        console.log('CLUSTER_STAGE: viewport ' + name + ' ' + JSON.stringify(result)); verify(result, name); // CHANGE
    } // CHANGE
    async function refit(label, name) { // CHANGE
        await run(`viewportExpected=null;viewportState().fitted=null;viewportButton(${JSON.stringify(label)}).click();void 0;`); // CHANGE
        await settle(); await snapshot(name); // CHANGE
    } // CHANGE
    // Observe the exact fit request before shell normalization, retaining ordinary camera execution. // CHANGE
    await run(`(async()=>{await USL.scheduler.showOccupancy(smokeUi,viewportBed,{year:2026}); // CHANGE
        const fit=TrellisSchedulerCanvas.fitViewport; // CHANGE
        window.viewportExpected=null; // CHANGE
        // The fit helper is closed over by the controller; compute its request from the same published layout inputs below. // CHANGE
        window.viewportFitRequest=()=>{const s=viewportState(),c=graph.container;return fit(s.fitBounds,c.clientWidth,c.clientHeight,s.occupancyReserve,s.stacked,s.side,s.panelHeight,TrellisSchedulerCanvas.captureViewport(graph),s.editorTop);}; // CHANGE
    })()`); // CHANGE
    await run('(' + prepareView + ')(0.75)'); // CHANGE
    const before = await run('viewportAuthored()'); // CHANGE
    // scaleAndTranslate runs after fit has measured the workspace, but before any translation is applied. // CHANGE
    await run(`window.viewportOriginalScaleAndTranslate=graph.view.scaleAndTranslate;graph.view.scaleAndTranslate=function(){if(viewportState()?.editing&&!viewportExpected)viewportExpected=viewportFitRequest();return viewportOriginalScaleAndTranslate.apply(this,arguments);};viewportCalls.length=0;viewportButton('Schedule Planting').click();void 0;`); // CHANGE
    await settle(); // CHANGE
    await snapshot('cold-empty-bed'); // CHANGE
    assert.equal(await run('viewportSnapshot().normalized'), true, 'the production shell replaced a requested translation'); // CHANGE
    assertAuthored(await run('viewportAuthored()'), before, 'opening preserves authored XML and undo'); // CHANGE
    await refit('Reset scheduling view', 'repeat-fit'); // CHANGE
    await refit('Move scheduler to the other side', 'right-side'); // CHANGE
    await run('graph.container.dispatchEvent(new WheelEvent("wheel",{bubbles:true}));graph.view.setScale(1.1);window.viewportManual=TrellisSchedulerCanvas.captureViewport(graph);void 0;'); // CHANGE
    await run('new Promise(resolve=>setTimeout(resolve,650))'); // CHANGE
    assert.deepEqual(await run('TrellisSchedulerCanvas.captureViewport(graph)'), await run('viewportManual'), 'manual navigation is not overridden by stale frames'); // CHANGE
    await refit('Reset scheduling view', 'reset-after-manual-navigation'); // CHANGE
    const entry = await run('viewportState().entry'); // CHANGE
    await run('viewportButton("Cancel").click();void 0'); // CHANGE
    await until(() => run('!viewportState().editing'), 'viewport cancelled'); // CHANGE
    await run('new Promise(resolve=>setTimeout(resolve,650))'); // CHANGE
    assertAuthored(await run('viewportAuthored()'), before, 'Cancel preserves authored XML and undo'); // CHANGE
    const restored = await run('TrellisSchedulerCanvas.captureViewport(graph)'); // CHANGE
    for (const [axis, scroll] of [['x', 'left'], ['y', 'top']]) assert.ok(Math.abs(restored.scale * restored[axis] - restored[scroll] - (entry.scale * entry[axis] - entry[scroll])) <= 2, 'Cancel restores the entry screen origin'); // CHANGE
    assert.equal(restored.scale, entry.scale); // CHANGE
    await run('viewportExpected=null;viewportState().fitted=null;viewportButton("Schedule Planting").click();void 0;'); // CHANGE
    await settle(); await snapshot('second-empty-opening'); // CHANGE
    await run('window.viewportSaveFinished=false;viewportState().editor.bridge.save().then(()=>{viewportSaveFinished=true;console.log("CLUSTER_STAGE: viewport Save settled");},error=>{window.viewportSaveError=error.message;});void 0;'); // CHANGE: invoke the same guarded Save used by the footer and draft navigation.
    await until(() => run('(()=>{const s=viewportState(),alert=s.editor?.bridge.root.querySelector("[role=alert]");if(window.viewportSaveError)throw Error(viewportSaveError);if(alert?.textContent)throw Error(alert.textContent);if(viewportSaveFinished&&s.editing)throw Error(s.editor.bridge.root.textContent.slice(-1200));return !s.editing;})()'), 'first crop saved'); // CHANGE
    assert.equal(await run('viewportState().context.items.length'), 1, 'Save creates the first crop'); // CHANGE
    await run('Trellis.sharing.settleObjectEdits().then(()=>frames())'); // CHANGE
    const saved = await run('viewportAuthored()'); // CHANGE
    await run('viewportExpected=null;viewportState().fitted=null;graph.container.querySelector("[data-scheduling-action=edit]").click();void 0;'); // CHANGE
    await settle(); await snapshot('saved-crop-opening'); // CHANGE
    await run('viewportExpected=null;viewportState().fitted=null;void 0;'); await win.setSize(760, 1000); // CHANGE
    await settle(); await snapshot('stacked'); // CHANGE
    assert.equal(await run('viewportState().stacked'), true); // CHANGE
    await refit('Move scheduler to the other side', 'stacked-side'); // CHANGE
    await run('viewportButton("Cancel").click();void 0;'); // CHANGE
    await until(() => run('!viewportState().editing'), 'saved crop cancelled'); // CHANGE
    assertAuthored(await run('viewportAuthored()'), saved, 'editing and cancelling preserve saved XML and undo'); // CHANGE
    await run('Promise.resolve(smokeUi.fileLoaded(null,true))'); // CHANGE
    console.log('SCHEDULER_VIEWPORT_PRODUCTION_OK'); // CHANGE
}; // CHANGE
