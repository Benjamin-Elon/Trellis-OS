import { randomUUID } from 'node:crypto'; // NEW

/** Own temporary scheduling policy and attention notifications for one editor document. */ // NEW
export function createLoadingController({ window, Notification, onError = () => {}, onState = () => {} }) { // NEW
    const contents = window.webContents, baseline = contents.getBackgroundThrottling(), operations = new Map(); // NEW
    let session, documentId, bootstrap, closed = false; // NEW
    const live = () => !closed && !window.isDestroyed() && !contents.isDestroyed(); // NEW
    const state = () => ({ visible: live() && window.isVisible(), minimized: live() && window.isMinimized(), running: [...operations.values()].filter(value => !value.prompt).length, operations: [...operations.values()].map(value => ({ kind: value.kind, waiting: !!value.prompt, ageMs: Math.round(performance.now() - value.startedAt) })) }); // CHANGE: safe operation labels and age expose leaked scopes without document or prompt contents.
    function publish() { if (live() && session) { try { onState({ session, ...state() }); } catch (error) { onError(error); } } } // CHANGE: retired documents have no live frame to notify.
    function policy() { if (live()) { const throttled = state().running ? false : baseline; if (contents.getBackgroundThrottling() !== throttled) contents.setBackgroundThrottling(throttled); } publish(); } // CHANGE: overlapping operations do not repeatedly reset Chromium's visibility policy.
    function closeNotification(operation) { const notification = operation.notification; operation.notification = null; try { notification?.close(); } catch (error) { onError(error); } } // NEW
    /** A pending prompt is announced once, even across repeated minimize events or failed delivery. */ // NEW
    function attention(operation) { // NEW
        if (!live() || !window.isMinimized() || !operation.prompt || operation.notified) return; // NEW
        operation.notified = true; // NEW
        try { // NEW
            if (!Notification?.isSupported()) { onError(new Error('Loading attention notifications are unavailable.')); return; } // NEW
            const captured = session, prompt = operation.prompt; // NEW
            const notification = new Notification({ title: 'Trellis needs your attention', body: 'Open Trellis to continue.' }); operation.notification = notification; // NEW
            notification.on('failed', (_event, reason) => { onError(new Error(reason || 'Loading attention notification failed.')); }); // NEW
            notification.on('click', () => { // NEW
                if (!live() || session !== captured || operations.get(operation.id) !== operation || operation.prompt !== prompt) return; // NEW
                if (window.isMinimized()) window.restore(); window.show(); window.focus(); // NEW
            }); // NEW
            notification.show(); // NEW
        } catch (error) { onError(error); } // NEW
    } // NEW
    function visibility() { for (const operation of operations.values()) attention(operation); publish(); } // NEW
    function clear() { // NEW
        for (const operation of operations.values()) closeNotification(operation); operations.clear(); session = documentId = bootstrap = null; policy(); // NEW
    } // NEW
    /** Start before page scripts, so minimized startup receives the same policy as later loaders. */ // NEW
    function startDocument() { // NEW
        clear(); if (!live()) return; bootstrap = randomUUID(); operations.set(bootstrap, { id: bootstrap, kind: 'startup', startedAt: performance.now() }); policy(); // CHANGE
    } // NEW
    function request(input) { // NEW
        if (!live() || !input || typeof input !== 'object') throw new Error('Loading window is unavailable.'); // NEW
        if (input.method === 'connect') { // NEW
            if (typeof input.documentId !== 'string' || input.documentId.length > 128 || !input.documentId) throw new Error('Invalid loading document.'); // NEW
            if (documentId && documentId !== input.documentId) throw new Error('Loading document was replaced.'); // NEW
            documentId = input.documentId; session ||= randomUUID(); return { session, ...state() }; // NEW
        } // NEW
        if (!session || input.session !== session) throw new Error('Loading document was replaced.'); // NEW
        if (input.method === 'state') return state(); // NEW
        if (input.method === 'begin') { // NEW
            if (typeof input.kind !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(input.kind)) throw new Error('Invalid loading kind.'); // NEW
            const id = input.kind === 'startup' && bootstrap ? bootstrap : randomUUID(); bootstrap = input.kind === 'startup' ? null : bootstrap; // NEW
            operations.set(id, { id, kind: input.kind, startedAt: performance.now() }); policy(); return { id }; // CHANGE
        } // NEW
        if (!['pause', 'resume', 'finish'].includes(input.method)) throw new Error('Unsupported loading operation.'); // NEW
        const operation = operations.get(input.id); // NEW
        if (!operation) { if (input.method === 'finish') return; throw new Error('Loading operation has ended.'); } // NEW
        if (input.method === 'pause') { // NEW
            if (typeof input.prompt !== 'string' || !input.prompt || input.prompt.length > 128) throw new Error('Invalid loading prompt.'); // NEW
            if (operation.prompt !== input.prompt) { closeNotification(operation); operation.notified = false; operation.prompt = input.prompt; } // NEW
            attention(operation); // NEW
        } else if (input.method === 'resume') { closeNotification(operation); operation.prompt = null; operation.notified = false; } // NEW
        else { closeNotification(operation); operations.delete(input.id); } // NEW
        policy(); // NEW
    } // NEW
    // Renderer navigations can still be vetoed in will-navigate. Only a committed
    // main-frame navigation replaces the live document and its loading session.
    const navigation = () => startDocument();
    const failed = (_event, code, _description, _url, mainFrame) => { if (mainFrame && code !== -3) clear(); }; // NEW
    const crashed = () => clear(); // NEW
    const visibilityEvents = ['minimize', 'restore', 'hide', 'show']; // NEW
    for (const event of visibilityEvents) window.on(event, visibility); // NEW
    contents.on('did-navigate', navigation); contents.on('did-fail-load', failed); contents.on('render-process-gone', crashed); // NEW
    function dispose() { // NEW
        if (closed) return; clear(); closed = true; // NEW
        for (const event of visibilityEvents) window.removeListener(event, visibility); // NEW
        contents.removeListener('did-navigate', navigation); contents.removeListener('did-fail-load', failed); contents.removeListener('render-process-gone', crashed); // NEW
        window.removeListener('closed', dispose); contents.removeListener('destroyed', dispose); // NEW
    } // NEW
    window.once('closed', dispose); contents.once('destroyed', dispose); // NEW
    startDocument(); // NEW
    return { request, dispose, state, clear }; // NEW
} // NEW
