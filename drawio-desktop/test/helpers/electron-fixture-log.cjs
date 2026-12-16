/** Test-only logging. A disconnected console must never interrupt native cleanup. */
const fs = require('node:fs');
const path = require('node:path');
const guarded = new WeakSet();

function guardOutput(stream) {
    if (!stream || guarded.has(stream)) return;
    guarded.add(stream);
    let broken = false;
    stream.on('error', error => {
        if (error.code !== 'EPIPE') throw error;
        broken = true;
    });
    const write = stream.write;
    stream.write = function (...args) {
        if (!broken) {
            try { return write.apply(this, args); }
            catch (error) {
                if (error.code !== 'EPIPE') throw error;
                broken = true;
            }
        }
        const callback = args.at(-1);
        if (typeof callback === 'function') queueMicrotask(callback);
        return true;
    };
}

function guardConsole() {
    guardOutput(process.stdout);
    guardOutput(process.stderr);
}

function save(directory, name, value, flag = 'w') {
    if (!directory) return false;
    try {
        fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2), { flag, mode: 0o600 });
        return true;
    } catch { return false; }
}

// Leave an explicit incomplete result even if Windows terminates the whole job at once.
function hasFailure(directory) {
    if (!directory) return false;
    try {
        const evidence = JSON.parse(fs.readFileSync(path.join(directory, 'failure.json'), 'utf8'));
        return evidence.incomplete !== true;
    } catch (error) { return error.code !== 'ENOENT'; }
}

/** Recover an exception printed by older helpers without presenting a launcher stack as the original. */
function exitFailure(reason, stderr) {
    const lines = stderr.split(/\r?\n/);
    const start = lines.findIndex(line => /^(?:Error|\w+Error)(?: \[[^\]]+\])?:/.test(line));
    if (start < 0) return { message: reason };
    return { message: lines[start], stack: lines.slice(start).join('\n').slice(0, 16384) };
}

// The first exception wins, including when a secondary disconnect races the renderer.
function recordFailure(error, stage, details = {}, directory = process.env.TRELLIS_FIXTURE_LOG_DIR) {
    if (hasFailure(directory)) return false;
    return save(directory, 'failure.json', {
        stage, message: error?.message || String(error), stack: error?.stack,
        at: new Date().toISOString(), ...details
    });
}

module.exports = { guardConsole, guardOutput, recordFailure, hasFailure, exitFailure, save };
