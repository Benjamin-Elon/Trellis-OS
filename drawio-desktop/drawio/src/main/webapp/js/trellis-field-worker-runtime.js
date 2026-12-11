/** A single disposable production renderer prepares a proposal without project files, credentials, or general IPC. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    let xml = '', output = null, job, packets = [], currentPage = ''; const objectIds = new Map(); // CHANGE
    const api = { async pendingUpdates() { return { enabled: true, packages: packets }; }, async acknowledge(value) { output = { xml, work: value.work, savedHash: value.savedHash }; return { work: value.work }; } }; // CHANGE
    /** Plugin loading is asynchronous; wait for the actual permission and task command owners before opening accepted content. */ // NEW
    async function ready(ui) { // NEW
        const deadline = Date.now() + 30000; // NEW
        while (!ui.editor.graph.__trellisUsers || !root.Trellis?.taskCommands || !ui.editor.graph.__trellisTaskManager || !root.TrellisDetailsCore) { // CHANGE
            if (Date.now() >= deadline) throw Error('Field processing plugins did not initialize.'); // NEW
            await new Promise(resolve => setTimeout(resolve, 25)); // NEW
        } // NEW
    } // NEW
    async function start(ui) { // NEW
        if (!root.trellisFieldWorker) return; // NEW
        try { // NEW
            job = await root.trellisFieldWorker.job(); await ready(ui); // NEW
            for (const [hash, snapshot] of Object.entries(job.references?.snapshots || {})) await root.TrellisReferenceCore.registerSnapshotAsync(snapshot, hash); // NEW: production task and preview logic resolves the same accepted immutable definitions.
            const file = new LocalFile(ui, job.xml, 'Field processing.drawio', true); // NEW
            file.fileObject = { path: 'field-worker:' + job.id }; // NEW
            file.save = (_revision, success, failure) => { try { xml = ui.getFileData(true); file.setData(xml); file.setModified(false); success?.(); } catch (error) { failure?.(error); } }; // NEW
            const policy = { ...job.policy, cells: new Map(job.policy.cells.map(cell => [cell.key, cell])) }; currentPage = job.pageIds[0] || ''; // CHANGE
            ui.editor.graph.__trellisSharedPolicy = policy; ui.fileLoaded(file); ui.editor.graph.__trellisSharedPolicy = policy; root.TrellisContentPolicy?.setAssetBase('trellis-asset://' + job.acceptedHash + '/'); ui.editor.graph.refresh(); xml = job.xml; file.setModified(false); // CHANGE
            if (root.TrellisLoading) await root.TrellisLoading.yieldForProgress(); else await new Promise(resolve => setTimeout(resolve, 0)); // CHANGE: headless field preparation cannot depend on a display frame.
            if (ui.editor.graph.__trellisUsers.getDiagramKey(false) !== job.diagramId || !ui.editor.graph.__trellisUsers.isLoggedIn()) throw Error('Field worker actor does not match the accepted project.'); // NEW
            root.TrellisFieldRuntime.install(ui); const results = [], pages = ui.pages?.length ? ui.pages : [null], firstPage = job.pageIds[0] || '', ambiguous = new Set(job.ambiguousObjects); // CHANGE
            for (const [pageIndex, page] of pages.entries()) { // CHANGE
                currentPage = job.pageIds[pageIndex] || ''; // NEW
                if (page && ui.currentPage !== page) ui.selectPage(page); // NEW
                const pageId = currentPage; ui.editor.graph.__trellisSharedPolicy = policy; // CHANGE
                packets = job.packages.flatMap(packet => { // NEW
                    const operations = packet.operations.filter(operation => (job.objectPages[operation.taskId] ?? firstPage) === pageId); // NEW
                    return operations.map(operation => ({ ...packet, operations: [operation], senderAuthorized: packet.senderAuthorized !== false && !ambiguous.has(operation.taskId) })); // NEW
                }); // NEW
                output = null; file.setModified(false); root.Trellis.field.resetProjection(); await root.Trellis.field.processIncoming(); // NEW
                if (!output) throw Error('A field page did not produce a complete projection.'); results.push(output.work); // NEW
            } // NEW
            if (!output) throw Error('Field worker did not produce a complete result.'); // NEW
            const join = name => results.flatMap(work => work[name] || []), observations = results.filter(work => work.observations).map(work => work.observations); // NEW
            output.work = root.TrellisFieldProtocol.validateWork({ ...results[0], tasks: join('tasks'), breaks: join('breaks'), gardens: join('gardens'), acknowledgments: [...new Map(join('acknowledgments').map(receipt => [receipt.id, receipt])).values()], ...(observations.length ? { observations: { version: 1, objects: observations.flatMap(value => value.objects), boards: observations.flatMap(value => value.boards), tasks: observations.flatMap(value => value.tasks), redirects: Object.assign({}, ...observations.map(value => value.redirects || {})) } } : {}) }); // CHANGE: canonical object redirects are part of the existing observation payload too.
            if (new TextEncoder().encode(JSON.stringify(output.work)).length > root.TrellisFieldProtocol.MAX_BYTES) throw Error('Field projection exceeds its delivery limit.'); // NEW
            await root.trellisFieldWorker.finish({ id: job.id, ...output }); // NEW
        } catch (error) { await root.trellisFieldWorker.finish({ error: error.message, stack: error.stack }); } // CHANGE: diagnostics stay with the native owner; user status retains only the message.
    } // NEW
    root.TrellisFieldWorkerRuntime = Object.freeze({ api, objectIds, currentPageId: () => currentPage, savedXml: () => xml, start }); // CHANGE
})(window); // NEW
