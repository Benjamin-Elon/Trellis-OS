/** Cache only immutable input and compiled code for this test worker. Each caller supplies its own realm. */ // NEW
const fs = require('node:fs');
const vm = require('node:vm');
const sources = new Map(), scripts = new Map();

function source(file) {
    if (!sources.has(file)) sources.set(file, fs.readFileSync(file, 'utf8'));
    return sources.get(file);
}

function runScript(file, context) {
    if (!scripts.has(file)) scripts.set(file, new vm.Script(source(file), { filename: file }));
    return scripts.get(file).runInContext(context);
}

// Standalone fixtures skip index.html. Supply the same shared editor scripts, in production order.
function pluginRuntime() {
    const path = require('node:path');
    return ['spatial', 'irrigation-core', 'plugin-ui', 'task-overlay'].map(name =>
        source(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-' + name + '.js'))).join('\n');
}

module.exports = { source, runScript, pluginRuntime };
