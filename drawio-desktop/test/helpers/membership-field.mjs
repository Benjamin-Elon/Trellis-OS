/** Exercise the shipped worker against this smoke's saved project. No privileged renderer IPC. */ // NEW
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createFieldWorker } from '../../src/main/trellis-field-worker.js';
import { digest, inspectDiagram } from '../../src/main/trellis-share-protocol.js';

export async function checkFieldProvider(window,field) {
    const worker=createFieldWorker({executable:process.execPath});
    const run=code=>window.webContents.executeJavaScript(code);
    const {identityId,deviceId}=await run('trellisIdentity.getSession()');
    const filename=await run('smokeGarden.path');
    const xml=await fs.readFile(filename,'utf8');
    const { diagramId, workerId, update }=field;
    const packet={...update,senderAuthorized:true};
    const project=(id,content)=>worker.run({version:1,id,identityId,deviceId,diagramId,workerId,
        xml:content,acceptedHash:digest(content),packages:[packet]});
    const operation=update.operations[0];
    const receipts=result=>inspectDiagram(result.xml).cells.flatMap(c=>JSON.parse(
        c.node.getAttribute('trellis_field_acknowledgments_json')||'[]')).filter(ack=>ack.id===operation.id);
    try {
        const result=await project('home-edit',xml);
        const task=result.work.tasks.find(item=>item.id===operation.taskId);
        assert.deepEqual(receipts(result).map(ack=>ack.status),['applied']); // CHANGE: report rejected or superseded operations before checking UI state.
        assert.equal(task?.progress.state,'DONE');
        assert.equal(task.progress.completedDay,'2026-09-30');
        assert.equal(task.annotation,'Automatic saved desktop edit');
        const saved=inspectDiagram(result.xml).cells.find(c=>c.node.getAttribute('trellis_field_object_id')===task.id);
        assert.equal(saved.node.getAttribute('start'),'2026-10-01');
        const replay=await project('home-replay',result.xml);
        assert.deepEqual(receipts(replay).map(ack=>ack.status),['applied']);
        await run("Trellis.taskCommands.commitCardPatch(smokeUi.editor.graph.model.getCell(smokeTaskId),{card_note:'Unpublished draft'},{reflow:false});void 0");
        assert.equal(await run('smokeUi.getCurrentFile().isModified()'),true);
        assert.equal(await fs.readFile(filename,'utf8'),xml);
        await run('Promise.resolve(smokeUi.editor.undoManager.undo()).then(()=>true)');
        return {workerAcknowledgement:true,replayChecked:true,draftPreserved:true,plannedDayPreserved:true};
    } finally {await worker.stop();}
}
