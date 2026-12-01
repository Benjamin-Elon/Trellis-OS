/** Use Chromium's real controls and Electron's print bridge, intercepting the request before any system printer is opened. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function verifyPrint({run, win, webapp, output}) { // NEW
    const source = fs.readFileSync(path.join(webapp, 'js/diagramly/ElectronApp.js'), 'utf8'), start = source.indexOf('PrintDialog.electronPrint = function'), end = source.indexOf('var oldWindowOpen', start); assert.ok(start > 0 && end > start); // NEW
    await run(source.slice(start, end) + '\n;void 0;'); // NEW: exercise the shipped Electron request serializer without loading unrelated native startup hooks.
    await run(` // NEW
        ui.fileNode=mxUtils.createXmlDocument().createElement('mxfile'); // CHANGE: imported pages require the same multi-page file shell as the real editor.
        window.printCheck={electron:EditorUi.isElectronApp,preview:PrintDialog.previewEnabled,show:ui.showDialog,hide:ui.hideDialog,print:ui.print,users:graph.__trellisUsers,requests:[], // CHANGE
            authored(){const xml=ui.getXmlFileData(true,false,true).cloneNode(true);for(const model of xml.getElementsByTagName('mxGraphModel')){model.removeAttribute('dx');model.removeAttribute('dy');}return mxUtils.getXml(xml);} // CHANGE: compare authored page XML instead of regenerated file metadata and viewport dimensions.
        }; // CHANGE
        EditorUi.isElectronApp=true;PrintDialog.previewEnabled=false;graph.__trellisUsers={getCurrentUser:()=>({portableIdentityId:'print-fixture'})}; // NEW
        printCheck.before={xml:printCheck.authored(),format:JSON.stringify(graph.pageFormat),modified:openFile.isModified(),undo:ui.editor.undoManager.history.length}; // CHANGE
        window.mxElectronRequest=function(_channel,payload){this.send=()=>printCheck.requests.push(payload);}; // NEW
        ui.showDialog=(container,width,height)=>{printCheck.container=container;printCheck.height=height;container.style.cssText+=';background:white;color:black;position:absolute;top:80px;left:260px;width:'+width+'px;padding:20px;z-index:10000';document.body.append(container);};ui.hideDialog=()=>printCheck.container.remove(); // NEW
        ui.print=(_preview,args)=>PrintDialog.electronPrint(ui,args);ui.showPrintDialog(); // NEW
        const paper=printCheck.container.querySelector('[data-trellis-print-paper]'),size=paper.querySelector('[aria-label="Paper size"]');size.value='legal';size.dispatchEvent(new Event('change',{bubbles:true}));paper.querySelector('[value=landscape]').click(); // NEW
        [...printCheck.container.querySelectorAll('span')].find(span=>span.textContent===mxResources.get('allPages')).click();void 0; // NEW
    `); // NEW
    assert.equal(await run('printCheck.container.querySelector("[value=landscape]").checked'), true); // NEW
    assert.equal(await run('printCheck.container.style.overflowY'), 'auto'); assert.equal(await run('printCheck.height<=innerHeight-140'), true); // NEW
    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE: capture only after Chromium has painted the dialog.
    fs.writeFileSync(path.join(output, 'print-dialog.png'), (await win.webContents.capturePage({}, {stayHidden: true, stayAwake: true})).toPNG()); // NEW
    await run(`[...printCheck.container.querySelectorAll('button')].find(button=>button.textContent===mxResources.get('print')).click();void 0;`); // NEW
    const result = await run(`({requests:printCheck.requests.map(request=>({width:request.pageWidth,height:request.pageHeight,all:request.allPages,print:request.print,format:request.format,xmlPages:mxUtils.parseXml(request.xml).getElementsByTagName('diagram').length})),unchanged:{xml:printCheck.authored()===printCheck.before.xml,format:JSON.stringify(graph.pageFormat)===printCheck.before.format,modified:openFile.isModified()===printCheck.before.modified,undo:ui.editor.undoManager.history.length===printCheck.before.undo}})`); // CHANGE
    assert.deepEqual(result.requests, [{width: 1400, height: 850, all: '1', print: true, format: 'pdf', xmlPages: 3}]); assert.deepEqual(result.unchanged, {xml: true, format: true, modified: true, undo: true}); // NEW
    await run(`EditorUi.isElectronApp=printCheck.electron;PrintDialog.previewEnabled=printCheck.preview;ui.showDialog=printCheck.show;ui.hideDialog=printCheck.hide;ui.print=printCheck.print;graph.__trellisUsers=printCheck.users;delete window.printCheck;void 0;`); // NEW
}; // NEW
