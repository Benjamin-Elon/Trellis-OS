const assert = require('node:assert/strict');
const { once } = require('node:events');

/** Get a fresh offscreen frame even when Chromium has no onscreen display surface. */
module.exports = async function captureOffscreen(win) {
    const contents = win.webContents;
    assert.ok(contents.isOffscreen());
    const painted = once(contents, 'paint', { signal: AbortSignal.timeout(10000) });
    contents.invalidate();
    const [, , image] = await painted;
    assert.ok(!image.isEmpty(), 'The offscreen compositor returned an empty frame');
    return image;
};
