/** Read the committed permission core in memory to distinguish existing fixture failures. */ // NEW
import { execFileSync } from 'node:child_process'; // NEW
const suffix = '/drawio/src/main/webapp/js/trellis-permission-core.js'; // NEW
const source = execFileSync('git', ['show', 'HEAD:drawio-desktop/drawio/src/main/webapp/js/trellis-permission-core.js'], { encoding: 'utf8' }); // NEW
export async function load(url, context, nextLoad) { // NEW
    if (url.replaceAll('\\', '/').endsWith(suffix)) return { format: 'module', source, shortCircuit: true }; // NEW
    return nextLoad(url, context); // NEW
} // NEW
