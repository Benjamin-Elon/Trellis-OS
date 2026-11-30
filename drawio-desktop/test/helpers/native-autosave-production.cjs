/** Observe a real model edit through the native timer; never call Save or its readiness hook. */ // NEW
module.exports = async function verifyNativeAutosave(run) { // NEW
    return run(`(async () => { // NEW
        const file = smokeUi.getCurrentFile(), graph = smokeUi.editor.graph; // NEW
        if (!file.isAutosave() || file.autosaveDelay !== 20000 || file.maxAutosaveDelay !== Infinity) throw Error('Native managed autosave is not configured for twenty seconds.'); // NEW
        const target = Object.values(graph.model.cells).find(cell => cell.getAttribute?.('garden_bed') === '1'); // NEW
        if (!target) throw Error('Native autosave requires the generated bed.'); // NEW
        file.clearAutosave(); // NEW: discard only an old test-owned timer before measuring a fresh edit.
        const originalAutosave = file.autosave, originalCompleted = file.autosaveCompleted, originalTiming = window.TrellisSyncTiming; // NEW
        const started = performance.now(); let scheduledDelayMs, automatic = false, timer; // NEW
        try { // NEW
            const completion = new Promise((resolve, reject) => { // NEW
                timer = setTimeout(() => reject(Error('The native editor timer did not complete autosave.')), 60000); // NEW
                file.autosave = function(delay) { scheduledDelayMs = delay; return originalAutosave.apply(this, arguments); }; // NEW
                file.autosaveCompleted = function() { originalCompleted?.apply(this, arguments); resolve(performance.now() - started); }; // NEW
                window.TrellisSyncTiming = value => { if (value.phase === 'save queue' && value.automatic === true) automatic = true; originalTiming?.(value); }; // NEW
            }); // NEW
            const value = target.value.cloneNode(true); value.setAttribute('label', 'Native autosave timer'); graph.model.setValue(target, value); // NEW
            const elapsedMs = await completion; await Trellis.sharing.whenHistoryPublished(); // NEW
            if (scheduledDelayMs !== 20000 || elapsedMs < 20000 || !automatic || file.isModified()) throw Error('Native timer evidence did not preserve scheduling, automatic execution and completion: ' + JSON.stringify({ scheduledDelayMs, elapsedMs, automatic, modified: file.isModified() })); // CHANGE: retain the exact failed timer boundary before distinguishing scheduling, stale completion and save-state races.
            return { scheduledDelayMs, elapsedMs, automatic, nativeCompleted: true, modified: file.isModified() }; // NEW
        } finally { clearTimeout(timer); file.autosave = originalAutosave; file.autosaveCompleted = originalCompleted; window.TrellisSyncTiming = originalTiming; } // NEW
    })()`); // NEW
}; // NEW
