/** Synchronize only the initial splash handoff in shipped bundles, preserving unrelated compiled work. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import vm from 'node:vm'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drawio/src/main/webapp/js'); // NEW
for (const name of ['app.min.js', 'integrate.min.js']) { // NEW
    const filename = path.join(directory, name), source = await fs.readFile(filename, 'utf8'); // NEW
    if (source.includes('window.TrellisStartupSplash.ready(')) { console.log(name + ': startup splash handoff already synchronized'); continue; } // NEW
    const handoff = /(\w+)=document\.getElementById\("geInfo"\);null!=\1&&\1\.parentNode\.removeChild\(\1\);(?=if\(Graph\.fileSupport)/g; // NEW
    if ([...source.matchAll(handoff)].length !== 1) throw new Error(name + ': expected one normal startup splash handoff.'); // NEW
    const newline = source.includes('\r\n') ? '\r\n' : '\n'; // NEW
    const updated = source.replace(handoff, (_match, variable) => variable + '=document.getElementById("geInfo");' + newline + // NEW
        'null!=' + variable + '&&(window.TrellisStartupSplash?window.TrellisStartupSplash.ready(' + variable + ',this):' + variable + '.parentNode.removeChild(' + variable + ')); // CHANGE: retain the startup splash while initialization continues.' + newline); // NEW
    new vm.Script(updated, { filename }); await fs.writeFile(filename, updated); // NEW
    console.log(name + ': synchronized startup splash handoff'); // NEW
} // NEW
