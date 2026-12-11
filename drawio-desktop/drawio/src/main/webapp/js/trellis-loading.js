/** Explicit loading owns scheduling; presentation frames never own forward progress. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const bridge = root.trellisLoading, handles = new Set(), observers = new Set(), inputs = new WeakMap(); // NEW
    let nativeState; // NEW
    const report = error => root.console?.warn?.('Trellis loading:', error?.message || error); // NEW
    const backgrounded = () => nativeState ? !nativeState.visible || nativeState.minimized : !!root.document?.hidden; // NEW
    bridge?.onState(value => { nativeState = value; for (const observer of observers) observer(); }); // NEW
    /** Commands serialize behind activation, including disposal before the begin reply arrives. */ // NEW
    function begin(kind, { owner, signal } = {}) { // NEW
        if (kind !== 'required-input') clearInput(owner); // NEW: retrying supersedes the owner's previous attention request.
        let ended = false, waiting = false, promptKey, token, observer, wasConnected = !!owner?.isConnected; // NEW
        const ready = bridge ? bridge.request('begin', { kind }).then(value => { token = value.id; }) : Promise.resolve(); // NEW
        let commands = ready; ready.catch(report); // NEW
        function send(method, payload = {}) { commands = commands.catch(() => {}).then(() => token && bridge?.request(method, { id: token, ...payload })); commands.catch(report); return commands; } // NEW
        const handle = { // NEW
            ready, // NEW
            get ended() { return ended; }, // NEW
            pauseForInput(prompt = 'input') { if (ended || waiting && promptKey === prompt) return commands; waiting = true; promptKey = prompt; return send('pause', { prompt }); }, // NEW
            resume() { if (ended || !waiting) return commands; waiting = false; return send('resume'); }, // NEW
            finish() { // NEW
                if (ended) return commands; ended = true; handles.delete(handle); observer?.disconnect(); signal?.removeEventListener('abort', handle.finish); return send('finish'); // NEW
            } // NEW
        }; // NEW
        handles.add(handle); // NEW
        if (owner && root.MutationObserver) { observer = new root.MutationObserver(() => { wasConnected ||= owner.isConnected; if (wasConnected && !owner.isConnected) void handle.finish(); }); observer.observe(root.document, { childList: true, subtree: true }); } // NEW
        if (signal?.aborted) void handle.finish(); else signal?.addEventListener('abort', handle.finish, { once: true }); // NEW
        return handle; // NEW
    } // NEW
    /** Preserve the original result/error while always returning the native scheduling lease. */ // NEW
    async function run(kind, action, options) { const handle = begin(kind, options); try { await handle.ready; if (handle.ended) throw options?.signal?.reason || new Error('Loading was canceled.'); return await action(handle); } finally { await handle.finish().catch(report); } } // CHANGE
    /** Feature error/prompt owners retain attention until retry, dismissal, or DOM removal. */ // NEW
    function requireInput(owner, prompt = 'input') { // NEW
        if (!owner || inputs.get(owner)?.prompt === prompt && !inputs.get(owner).handle.ended) return; clearInput(owner); // CHANGE
        const handle = begin('required-input', { owner }); inputs.set(owner, { prompt, handle }); void handle.pauseForInput(prompt); // NEW
    } // NEW
    function clearInput(owner) { const current = owner && inputs.get(owner); if (current) { inputs.delete(owner); void current.handle.finish(); } } // NEW
    /** Bound visible feedback painting; hidden windows need only yield to another task. */ // NEW
    function yieldForProgress({ signal } = {}) { // NEW
        return new Promise((resolve, reject) => { // NEW
            const frames = new Set(); let timer, settled = false; // NEW
            function finish(error) { // NEW
                if (settled) return; settled = true; root.clearTimeout(timer); for (const id of frames) root.cancelAnimationFrame?.(id); frames.clear(); observers.delete(changed); signal?.removeEventListener('abort', aborted); // NEW
                if (error) reject(error); else resolve(); // NEW
            } // NEW
            const aborted = () => finish(signal.reason || new Error('Loading was canceled.')); // NEW
            const task = () => { if (root.scheduler?.yield) root.scheduler.yield().then(() => finish(), finish); else { root.clearTimeout(timer); timer = root.setTimeout(() => finish(), 0); } }; // NEW
            const changed = () => { if (backgrounded()) task(); }; // NEW
            if (signal?.aborted) { aborted(); return; } signal?.addEventListener('abort', aborted, { once: true }); observers.add(changed); // NEW
            timer = root.setTimeout(() => finish(), 50); // NEW
            if (backgrounded() || !root.requestAnimationFrame) { task(); return; } // NEW
            function frame(callback) { const id = root.requestAnimationFrame(() => { frames.delete(id); if (!settled) callback(); }); frames.add(id); } // NEW
            frame(() => frame(() => finish())); // NEW
        }); // NEW
    } // NEW
    const api = root.TrellisLoading = { begin, run, yieldForProgress, backgrounded, requireInput, clearInput }; // NEW
    api.startup = bridge ? begin('startup') : null; // NEW
    root.addEventListener?.('unload', () => { for (const handle of [...handles]) void handle.finish(); }); // NEW
})(window); // NEW
