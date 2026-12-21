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

// Windows Electron 45 can discard a hidden native window's display surface across restart.
// Install before loading the production entry. An explicit fixture mode still takes priority.
function prepareHiddenCapture() {
    const mode = process.env.TRELLIS_PHASE5_HIDDEN;
    if (mode === '1' || (mode == null && process.platform === 'win32' && parseInt(process.versions.electron, 10) >= 45)) {
        require('./phase5-hidden-windows.cjs');
    }
}

async function captureHiddenFrame(contents) {
    let frame;
    if (contents.isOffscreen()) {
        // Offscreen renderers publish their own frames and may have no display surface at all.
        const painted = require('node:events').once(contents, 'paint', { signal: AbortSignal.timeout(OBSERVATION_MS) });
        contents.invalidate();
        [, , frame] = await painted;
    } else {
        frame = await contents.capturePage(undefined, { stayHidden: true, stayAwake: true });
    }
    if (frame.isEmpty()) throw new Error('Hidden renderer returned an empty frame');
    return frame;
}
module.exports = { observeRenderer, prepareHiddenCapture, captureHiddenFrame, OBSERVATION_MS };
