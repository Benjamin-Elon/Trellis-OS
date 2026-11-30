/** Owned disposable worker: the parent confirms physical close before inspecting or deleting its files. */ // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import path from 'node:path'; // CHANGE
import { writeAtomic, writeImmutable } from '../../src/main/trellis-file-persistence.js'; // CHANGE
const [root, kind, edge] = process.argv.slice(2), filename = path.join(root, 'record.json'); // CHANGE
const pause = async () => { process.send({ edge }); await new Promise(() => {}); }; // CHANGE
if (edge === 'partial') { // CHANGE
    const write = fs.writeFile; fs.writeFile = async (temporary, data, options) => { await write(temporary, String(data).slice(0, 4), options); await pause(); }; // CHANGE
} else if (edge === 'published') { // CHANGE
    const method = kind === 'atomic' ? 'rename' : 'link', publish = fs[method]; // CHANGE
    fs[method] = async (...args) => { await publish(...args); await pause(); }; // CHANGE
} // CHANGE
const beforeCommit = edge === 'flushed' ? pause : () => {}; // CHANGE
if (kind === 'atomic') await writeAtomic(filename, 'complete new revision', { beforeCommit }); // CHANGE
else await writeImmutable(filename, 'complete new revision', { canonicalText: true, beforeCommit }); // CHANGE
