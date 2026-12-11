/** Update only native document resets in shipped bundles, preserving unrelated compiled work. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import vm from 'node:vm'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drawio/src/main/webapp/js'); // NEW
for (const name of ['app.min.js', 'integrate.min.js']) { // NEW
    const filename = path.join(directory, name), source = await fs.readFile(filename, 'utf8'); // NEW
    const start = source.indexOf('EditorUi.prototype.fileLoaded=function('), end = source.indexOf('EditorUi.prototype.getHashValueForPages', start); // NEW
    if (start < 0 || end <= start) throw new Error(name + ': native file lifecycle anchor is missing.'); // NEW
    const body = source.slice(start, end), call = 'this.editor.graph.model.clear();'; // NEW
    if (body.split(call).length !== 3) throw new Error(name + ': expected exactly two native reset calls.'); // NEW
    if (body.includes('__trellisDocumentResetDepth')) { // NEW
        if (body.split('this.__trellisDocumentResetDepth = resetDepth;').length !== 3) throw new Error(name + ': incomplete reset guards.'); // NEW
        console.log(name + ': native reset guards already synchronized'); continue; // NEW
    } // NEW
    const guarded = [ // NEW
        '', // NEW
        'var resetDepth = this.__trellisDocumentResetDepth; // NEW: document disposal is not an authored roster deletion.', // NEW
        'this.__trellisDocumentResetDepth = (resetDepth || 0) + 1; // NEW', // NEW
        'try { this.editor.graph.model.clear(); } // CHANGE: exempt only synchronous native reset notifications.', // NEW
        'finally { this.__trellisDocumentResetDepth = resetDepth; } // NEW: preserve nesting and restore after errors.', // NEW
        '' // NEW
    ].join(source.includes('\r\n') ? '\r\n' : '\n'); // NEW
    const updated = source.slice(0, start) + body.replaceAll(call, guarded) + source.slice(end); // NEW
    new vm.Script(updated, { filename }); await fs.writeFile(filename, updated); // NEW
    console.log(name + ': synchronized both native reset guards'); // NEW
} // NEW
