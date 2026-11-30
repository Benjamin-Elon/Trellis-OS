/** Verify the four-object review and overflow in Chromium using real object-view summaries. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW

async function reviewExample(directory, project) { // NEW
    const { createObjectViews } = await import(pathToFileURL(path.join(project, 'src/main/trellis-object-views.js'))); // NEW
    const { diffObjects } = await import(pathToFileURL(path.join(project, 'src/main/trellis-collaboration-protocol.js'))); // NEW
    const { captureReview } = await import(pathToFileURL(path.join(project, 'src/main/trellis-change-reviews.js'))); // CHANGE: this fixture projects the screenshot's metadata change; signed author authorization is exercised by the journal scenarios.
    const roster = JSON.stringify({ usersEnabled: true, users: [{ id: 'reviewer', name: 'Reviewer', admin: true }, { id: 'Barney', name: 'Barney', admin: true }] }).replaceAll('"', '&quot;'); // NEW
    const before = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + roster + '"><mxCell parent="0" style="fillColor=#ffffff;"/></object>' + // CHANGE: a distinct active administrator reviews the example author's work.
        '<object id="a" label="Old card"><mxCell parent="1" vertex="1" style="html=1;"/></object>' + // NEW
        '<mxCell id="b" parent="1" vertex="1" value="Old name"/><mxCell id="site" parent="1" vertex="1" value="Old site"/></root></mxGraphModel>'; // NEW
    const latest = before.replace('#ffffff', '#fff4df').replace('Old card', '&lt;div&gt;Barney&lt;/div&gt;&lt;div&gt;Project Admin&lt;/div&gt;').replace('Old name', 'Barney').replace('Old site', 'buttheads.ggg'); // NEW
    const views = createObjectViews({ profile: path.join(directory, 'caption-review'), canvas: { diagramId: 'caption-review' }, writeAtomic: async (filename, text) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, text); } }); // NEW
    const actor = { callerId: 1, userId: 'reviewer' }; // CHANGE
    await views.action(actor, { kind: 'open-view' }, { xml: before, records: [], accepted: [] }); // NEW
    const state = captureReview({ xml: before, sequence: 0 }, { xml: latest, sequence: 1, holds: [], presence: [], reservations: [] }, { id: 'caption-edit', userId: 'Barney', at: Date.now(), changeReviewProtocol: 1 }); // CHANGE
    return views.action(actor, { kind: 'review' }, { ...state, sequence: 1, records: [{ id: 'caption-edit', kind: 'edit', userId: 'Barney', ...diffObjects(before, latest) }], accepted: ['caption-edit'] }); // CHANGE
} // NEW

/** Measure rendered overflow rather than relying on jsdom's style-only assertions. */ // NEW
function layout() { // NEW
    const panel = document.querySelector('.trellis-incoming-review'), bounds = panel.getBoundingClientRect(); // NEW
    return { width: document.documentElement.clientWidth, left: bounds.left, right: bounds.right, overflow: panel.scrollWidth > panel.clientWidth, rows: [...panel.querySelectorAll('[data-incoming-review-object]')].map(button => { // NEW
        const name = button.firstElementChild, status = button.lastElementChild, box = button.getBoundingClientRect(), statusBox = status.getBoundingClientRect(); // NEW
        return { caption: name.textContent, title: button.title, aria: button.getAttribute('aria-label'), ellipsis: getComputedStyle(name).textOverflow, truncated: name.scrollWidth > name.clientWidth, inside: box.left >= bounds.left && box.right <= bounds.right && statusBox.right <= box.right && statusBox.width > 0, status: status.textContent }; // NEW
    }) }; // NEW
} // NEW

module.exports = async function verifyIncomingCaptions(window, { directory, project, webapp, output }) { // NEW
    const evaluate = code => window.webContents.executeJavaScript(code, true), review = await reviewExample(directory, project); // NEW
    await evaluate(await fs.readFile(path.join(webapp, 'js/trellis-content-policy.js'), 'utf8')); // NEW
    await evaluate('window.captionPluginLoader=Draw.loadPlugin;Draw.loadPlugin=()=>{};void 0;'); // NEW: load shared controls without returning a function through Electron's clone boundary.
    try { await evaluate(await fs.readFile(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); } // NEW
    finally { await evaluate('Draw.loadPlugin=captionPluginLoader;delete window.captionPluginLoader;'); } // NEW
    await evaluate(` // NEW
        document.querySelectorAll('.trellis-incoming-review').forEach(panel=>panel.remove());
        window.captionReview=${JSON.stringify(review)};
        window.captionContainer=document.createElement('div');captionContainer.style.cssText='position:fixed;inset:0;background:#fff;z-index:30;';document.body.append(captionContainer);
        window.captionGraph=new Graph(captionContainer);window.captionUndo=new mxUndoManager();
        captionGraph.model.addListener(mxEvent.UNDO,(_sender,event)=>captionUndo.undoableEditHappened(event.getProperty('edit')));
        captionGraph.insertVertex(null,'a','Barney / Project Admin',40,120,200,100);
        captionGraph.insertVertex(null,'b','Barney',280,120,160,100);captionUndo.clear();
        window.captionCurrent={modified:false,isModified(){return this.modified;}};
        captionGraph.model.addListener(mxEvent.CHANGE,()=>captionCurrent.modified=true);
        window.captionUi={editor:new mxEventSource(),getCurrentFile:()=>captionCurrent,getFileData:()=>mxUtils.getXml(new mxCodec().encode(captionGraph.model))};captionUi.editor.graph=captionGraph;
        window.captionBaseline={xml:captionUi.getFileData(),modified:captionCurrent.isModified(),undo:captionUndo.history.length};
        window.captionIncoming=TrellisIncomingChanges.create(captionUi,{coordinate:async()=>captionReview,status:message=>statuses.push(message)});
        captionIncoming.setGroups(captionReview.groups);
        captionIncoming.reviewTargets(captionReview.groups.flatMap(group=>group.keys));
    `); // NEW
    const frames = () => evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    await frames(); // NEW
    let measured = await evaluate('(' + layout.toString() + ')()'); // NEW
    assert.deepEqual(measured.rows.map(row => row.caption), ['Layer (1)', 'Barney Project Admin', 'Barney', 'buttheads.ggg']); // NEW
    assert.ok(measured.left >= 8 && measured.right <= measured.width - 8); // NEW: account for the document scrollbar at normal width too.
    assert.equal(measured.overflow, false); assert.ok(measured.rows.every(row => row.inside && row.title === row.aria && row.ellipsis === 'ellipsis' && row.status === ' · modified')); // NEW
    await fs.writeFile(path.join(output, 'readable-captions.png'), (await window.webContents.capturePage()).toPNG()); // NEW
    window.webContents.debugger.attach('1.3'); await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW: hidden Chromium windows need focus emulation for native keyboard traversal.
    await evaluate("document.querySelector('[data-incoming-review-object]').focus();"); // NEW
    await window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); await window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // NEW
    await frames(); // NEW
    assert.equal(await evaluate("document.activeElement.tagName"), 'SUMMARY'); // NEW
    await evaluate("[...document.querySelectorAll('[data-incoming-review-object]')][1].focus();"); // NEW
    await window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); await window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); await window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await frames(); // NEW
    assert.equal(await evaluate('captionGraph.getSelectionCell()?.id'), 'a'); // NEW
    await evaluate("captionReview.groups[0].objects.at(-1).presentation.label='A very long readable website name '.repeat(20);captionIncoming.setGroups(captionReview.groups);"); // NEW
    window.setSize(380, 780); // NEW
    await evaluate("captionIncoming.reset();captionIncoming.setGroups(captionReview.groups);captionIncoming.reviewTargets(captionReview.groups.flatMap(group=>group.keys));"); await frames(); // NEW
    measured = await evaluate('(' + layout.toString() + ')()'); // NEW
    assert.equal(measured.overflow, false); assert.ok(measured.left >= 0 && measured.right <= measured.width); // NEW
    assert.ok(measured.rows.every(row => row.inside)); assert.equal(measured.rows.at(-1).truncated, true); // NEW
    assert.equal(measured.rows.at(-1).title, measured.rows.at(-1).caption + ' · modified'); // NEW
    await fs.writeFile(path.join(output, 'readable-captions-narrow.png'), (await window.webContents.capturePage()).toPNG()); // NEW
    assert.deepEqual(await evaluate('({xml:captionUi.getFileData(),modified:captionCurrent.isModified(),undo:captionUndo.history.length})'), await evaluate('captionBaseline')); // NEW
    await evaluate('captionIncoming.reset();captionGraph.destroy();captionContainer.remove();delete window.captionIncoming;delete window.captionReview;delete window.captionBaseline;delete window.captionUi;delete window.captionGraph;delete window.captionContainer;delete window.captionUndo;delete window.captionCurrent;'); // NEW
    window.webContents.debugger.detach(); // NEW
}; // NEW
