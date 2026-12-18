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
// A hidden Chromium window may temporarily lose its display surface during a resize or restart.
async function captureHiddenFrame(contents) {
    if (contents.isOffscreen?.()) {
        // Offscreen renderers publish their own frames and may have no display surface at all.
        const painted = require('node:events').once(contents, 'paint', { signal: AbortSignal.timeout(OBSERVATION_MS) });
        contents.invalidate();
        const [, , image] = await painted;
        if (image.isEmpty()) throw new Error('Offscreen renderer returned an empty frame');
        return image;
    }
    const deadline = Date.now() + OBSERVATION_MS;
    for (;;) {
        try {
            const frame = await contents.capturePage(undefined, { stayHidden: true, stayAwake: true });
            if (!frame.isEmpty()) return frame;
            if (Date.now() >= deadline) throw new Error('Hidden renderer returned an empty frame');
        } catch (error) {
            if (Date.now() >= deadline || contents.isDestroyed() ||
                !/Current display surface not available for capture|UnknownVizError/.test(error.message)) throw error;
        }
        contents.invalidate();
        await new Promise(resolve => setTimeout(resolve, 50));
    }
}
module.exports = { observeRenderer, captureHiddenFrame, OBSERVATION_MS };
