/** Bound read-only renderer observations, including failure diagnostics; main-frame loading already postpones JavaScript execution. */ // NEW
const OBSERVATION_MS = 2000; // NEW: preserve the live fixture's existing observation budget.
async function observeRenderer(contents, source, fallback = false) { // NEW
    let timer; // NEW
    try { // NEW
        if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) return fallback; // NEW: avoid accumulating Electron did-stop-loading listeners while navigation is unfinished.
        return await Promise.race([contents.executeJavaScript(source), new Promise(resolve => { timer = setTimeout(() => resolve(fallback), OBSERVATION_MS); })]); // NEW
    } catch (_) { return fallback; } // NEW: navigation/destruction remains an unavailable observation, never a successful assertion.
    finally { clearTimeout(timer); } // NEW: settled observations leave no fixture-owned timer.
} // NEW
module.exports = { observeRenderer, OBSERVATION_MS }; // NEW
