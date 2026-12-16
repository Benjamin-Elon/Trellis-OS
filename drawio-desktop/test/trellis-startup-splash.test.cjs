/** Exercise presentation timing independently from initialization, with real DOM ownership and controlled clocks. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { JSDOM } = require('jsdom'); // NEW
const webapp = path.join(__dirname, '../drawio/src/main/webapp'), source = fs.readFileSync(path.join(webapp, 'js/trellis-splash.js'), 'utf8'); // NEW

function fixture(t, params = {}, hidden = false) { // NEW
    const dom = new JSDOM('<body><div id="geInfo"><h2 id="geStatus">Starting Trellis… <img></h2></div><main><button>Editor</button></main><aside inert="owned"></aside></body>', { runScripts: 'outside-only', pretendToBeVisual: !hidden }); // NEW
    const window = dom.window, document = window.document, timers = new Map(), frames = new Map(); let now = 0, nextId = 0; // NEW
    Object.defineProperty(window.performance, 'now', { value: () => now }); window.urlParams = params; // NEW
    window.setTimeout = (callback, delay) => { timers.set(++nextId, { callback, at: now + delay }); return nextId; }; window.clearTimeout = id => timers.delete(id); // NEW
    window.requestAnimationFrame = callback => { frames.set(++nextId, callback); return nextId; }; window.cancelAnimationFrame = id => frames.delete(id); // NEW
    window.eval(source); const api = window.TrellisStartupSplash, info = document.getElementById('geInfo'); api.init(); // NEW
    t.after(() => { window.dispatchEvent(new window.Event('pagehide')); window.close(); }); // NEW
    const flush = async () => { await Promise.resolve(); await Promise.resolve(); }; // NEW
    async function advance(ms) { // NEW
        const end = now + ms; // NEW
        while (true) { const first = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!first) break; now = first[1].at; timers.delete(first[0]); first[1].callback(); await flush(); } // NEW
        now = end; await flush(); // NEW
    } // NEW
    return { window, document, api, info, timers, frames, flush, advance, elapseWithoutCallbacks(ms) { now += ms; }, paint() { for (const [id, callback] of [...frames]) { frames.delete(id); callback(now); } } }; // NEW
} // NEW

test('fast startup keeps the splash for three seconds while new application UI initializes', async t => { // NEW
    const f = fixture(t); f.paint(); f.api.ready(f.info); f.api.ready(f.info); // NEW
    const panel = f.document.createElement('section'); panel.innerHTML = '<button>Continue</button>'; f.document.body.append(panel); await f.flush(); // NEW
    assert.equal(panel.hasAttribute('inert'), true); assert.equal(f.document.querySelector('main').hasAttribute('inert'), true); // NEW
    await f.advance(2999); assert.equal(f.info.isConnected, true); // NEW
    await f.advance(1); assert.equal(f.info.isConnected, false); assert.equal(panel.hasAttribute('inert'), false); // NEW
    assert.equal(f.document.querySelector('aside').getAttribute('inert'), 'owned'); assert.equal(f.timers.size, 0); assert.equal(f.frames.size, 0); // NEW
    f.api.ready(f.info); // NEW: a repeated completion after reveal is harmless.
}); // NEW

test('slow startup reveals at readiness rather than adding three seconds', async t => { // NEW
    const f = fixture(t); f.paint(); await f.advance(5000); assert.equal(f.info.isConnected, true); // NEW
    f.api.ready(f.info); assert.equal(f.info.isConnected, false); assert.equal(f.timers.size, 0); // NEW
}); // NEW

test('a hidden document without animation frames uses elapsed time and cancels the losing frame', async t => { // NEW
    const f = fixture(t, {}, true); f.api.ready(f.info); await f.advance(50); assert.equal(f.frames.size, 0); // NEW
    await f.advance(2949); assert.equal(f.info.isConnected, true); await f.advance(1); assert.equal(f.info.isConnected, false); assert.equal(f.timers.size, 0); // NEW
}); // NEW

test('returning after throttled callbacks reveals without starting another three seconds', t => { // NEW
    for (const clockStarted of [false, true]) { // NEW
        const f = fixture(t, {}, !clockStarted); if (clockStarted) f.paint(); f.api.ready(f.info); f.elapseWithoutCallbacks(5000); // NEW
        Object.defineProperty(f.document, 'hidden', { value: false }); f.document.dispatchEvent(new f.window.Event('visibilitychange')); // NEW
        assert.equal(f.info.isConnected, false); assert.equal(f.timers.size, 0); assert.equal(f.frames.size, 0); // NEW
    } // NEW
}); // NEW

test('a late first visible frame still receives a full three-second presentation', async t => { // NEW
    const f = fixture(t); f.api.ready(f.info); f.elapseWithoutCallbacks(500); f.paint(); // NEW
    await f.advance(2999); assert.equal(f.info.isConnected, true); await f.advance(1); assert.equal(f.info.isConnected, false); // NEW
}); // NEW

test('a startup error remains visible past the deadline and a successful retry can reveal', async t => { // NEW
    const f = fixture(t); f.paint(); f.api.ready(f.info); f.document.getElementById('geStatus').innerHTML = 'Error loading page. <a>Retry</a>'; await f.flush(); // NEW
    await f.advance(5000); assert.equal(f.info.isConnected, true); assert.match(f.info.textContent, /Error loading page/); // NEW
    let retried = false; f.info.querySelector('a').onclick = () => { retried = true; }; f.info.querySelector('a').click(); assert.equal(retried, true); // NEW
    f.api.ready(f.info); assert.equal(f.info.isConnected, false); // NEW
}); // NEW

test('an error immediately before the original handoff does not prevent successful recovery', async t => { // NEW
    const f = fixture(t); f.paint(); f.document.getElementById('geStatus').textContent = 'Error loading page'; // NEW
    f.api.ready(f.info); await f.advance(3000); assert.equal(f.info.isConnected, false); // NEW
}); // NEW

test('navigation and external removal release owned input guards, observers and timers', async t => { // NEW
    for (const externalRemoval of [false, true]) { // NEW
        const f = fixture(t); f.api.ready(f.info); // NEW
        if (externalRemoval) { f.info.remove(); await f.flush(); } else f.window.dispatchEvent(new f.window.Event('pagehide')); // NEW
        assert.equal(f.info.classList.contains('trellis-startup-splash'), false); // NEW
        assert.equal(f.document.querySelector('main').hasAttribute('inert'), false); assert.equal(f.timers.size, 0); assert.equal(f.frames.size, 0); // NEW
        const button = f.document.createElement('button'); f.document.body.append(button); await f.flush(); assert.equal(button.hasAttribute('inert'), false); // NEW
        let shortcut = false; f.document.addEventListener('keydown', () => { shortcut = true; }); f.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { bubbles: true })); assert.equal(shortcut, true); // NEW
    } // NEW
}); // NEW

test('covered controls and application shortcuts cannot receive input before reveal', async t => { // NEW
    const f = fixture(t); f.paint(); let clicks = 0, shortcuts = 0; // NEW
    f.document.querySelector('button').onclick = () => clicks++; f.document.addEventListener('keydown', () => shortcuts++); // NEW
    f.document.querySelector('button').click(); f.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); // NEW
    const refresh = new f.window.KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true }); f.document.dispatchEvent(refresh); assert.equal(refresh.defaultPrevented, false); // NEW: retain the browser's native refresh action.
    assert.equal(clicks, 0); assert.equal(shortcuts, 0); f.api.ready(f.info); await f.advance(3000); // NEW
    f.document.querySelector('button').click(); f.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); // NEW
    assert.equal(clicks, 1); assert.equal(shortcuts, 1); // NEW
}); // NEW

test('reveal restores focus to the current dialog instead of a detached startup screen', async t => { // NEW
    const f = fixture(t); f.paint(); const dialog = f.document.createElement('section'); dialog.className = 'trellis-identity-gate-panel'; dialog.tabIndex = -1; f.document.body.append(dialog); // NEW
    dialog.focus(); await f.flush(); f.api.ready(f.info); await f.advance(3000); assert.equal(f.document.activeElement, dialog); // NEW
}); // NEW

test('embed and lightbox startup bypass the minimum and retain upstream removal', t => { // NEW
    for (const params of [{ embed: '1' }, { lightbox: '1' }]) { const f = fixture(t, params); f.api.ready(f.info); assert.equal(f.info.isConnected, false); assert.equal(f.timers.size, 0); assert.equal(f.document.querySelector('main').hasAttribute('inert'), false); } // NEW
}); // NEW

test('markup credits both projects and source plus shipped bundles share the handoff', () => { // NEW
    const html = fs.readFileSync(path.join(webapp, 'index.html'), 'utf8'); // NEW
    assert.match(html, /With thanks to the creators and contributors of draw\.io and Syncthing\./); // NEW
    assert.match(html,/draw\.io and Syncthing\.<\/p>[^\n]*\s*<p class="trellis-startup-credit">Satellite imagery from Copernicus Sentinel-2, processed by ESA WorldCover\.<\/p>/);
    const main = fs.readFileSync(path.join(webapp, 'js/main.js'), 'utf8'); assert.ok(main.indexOf('TrellisStartupSplash.init()') < main.indexOf("if (typeof AJS")); // NEW
    assert.equal(/<script\b[^>]*>\s*[^\s<]/.test(html), false, 'desktop CSP requires an external startup initializer'); // NEW
    for (const file of ['diagramly/EditorUi.js', 'app.min.js', 'integrate.min.js']) { // NEW
        const code = fs.readFileSync(path.join(webapp, 'js', file), 'utf8'); assert.equal((code.match(/window\.TrellisStartupSplash\.ready\(/g) || []).length, 1, file); // NEW
    } // NEW
}); // NEW
