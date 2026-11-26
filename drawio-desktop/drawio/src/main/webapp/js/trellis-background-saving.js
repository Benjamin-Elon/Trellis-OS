/** Activity scheduling stays independent of the native content-save timer. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const QUIET_PERIOD_MS = 20000; // CHANGE: managed-garden scheduling and queued saves share one editing-pause policy.
    function create(options) { // NEW
        const every = options.setInterval || root.setInterval.bind(root), cancel = options.clearInterval || root.clearInterval.bind(root); // NEW
        const now = options.now || (() => root.performance?.now?.() || Date.now()), schedule = options.setTimeout || root.setTimeout?.bind(root), cancelTimeout = options.clearTimeout || root.clearTimeout?.bind(root), quietWaiters = new Map(); // NEW
        let lastEdit = now(); // NEW
        let disposed = false, publishing = null, publishAgain = false, saveState = 'saved', lastHeartbeat = now(), publicationStarted = null, stalledReported = false, failureReported = false; // CHANGE
        const diagnostic = event => { try { options.diagnostic?.(event); } catch (_) { /* Diagnostics cannot stop ownership renewal. */ } }; // CHANGE
        /** A detached local snapshot shares waitForQuiet's clock; reading it never schedules or publishes work. */ // NEW
        function getSaveStatus() { return { remainingMs: Math.max(0, QUIET_PERIOD_MS - (now() - lastEdit)), busy: !!options.busy?.(), state: saveState }; } // NEW
        function notifyStatus() { if (!disposed) { try { options.onStatusChange?.(getSaveStatus()); } catch (_) {} } } // NEW: presentation observers cannot interrupt saving or recovery.
        async function publish() { // NEW
            if (disposed) return; // NEW
            publishAgain = true; if (publishing) return publishing; // NEW
            publishing = Promise.resolve().then(async () => { // NEW
                try { while (publishAgain && !disposed) { // CHANGE
                    publishAgain = false; const pending = options.pending(); // NEW
                    notifyStatus(); // NEW: pending reconciliation may clear dirty state after undo.
                    publicationStarted = now(); stalledReported = false; // CHANGE
                    await options.publish({ kind: 'publish', pending, objects: options.viewing(), revision: options.revision(), saveState: pending.length ? saveState === 'saved' ? 'pending' : saveState : 'saved' }); // NEW
                    publicationStarted = null; failureReported = false; // CHANGE
                } } catch (error) { if (!failureReported) { failureReported = true; diagnostic({ phase: 'activity-publication-failed', code: 'ACTIVITY_FAILED' }); try { options.report?.('Status update failed: ' + error.message); } catch (_) { /* Reporting failure cannot reject the heartbeat drain. */ } } } finally { publicationStarted = null; publishing = null; } // CHANGE: report one failure episode while subsequent heartbeats continue retrying.
            }); // CHANGE
            return publishing; // NEW
        } // NEW
        const heartbeat = every(() => { const time = now(), gap = time - lastHeartbeat; lastHeartbeat = time; if (gap >= 10000) diagnostic({ phase: 'activity-heartbeat-delayed', durationMs: gap }); if (publicationStarted !== null && time - publicationStarted >= 10000 && !stalledReported) { stalledReported = true; diagnostic({ phase: 'activity-publication-stalled', durationMs: time - publicationStarted }); } notifyStatus(); void publish(); }, 5000); // CHANGE: distinguish delayed renderer timers from a stalled publication without changing lease timing.
        function flushQuiet() { for (const [timer, resolve] of quietWaiters) { cancelTimeout(timer); resolve(); } quietWaiters.clear(); } // NEW
        return { // NEW
            activity() { lastEdit = now(); notifyStatus(); }, // CHANGE: typing defers an existing graph save without creating dirty state or IPC work.
            changed() { lastEdit = now(); if (saveState !== 'conflict') saveState = 'pending'; notifyStatus(); void publish(); }, // CHANGE
            state(value) { saveState = value; notifyStatus(); void publish(); }, // CHANGE
            publish, getSaveStatus, // CHANGE
            async waitForQuiet(required = () => true) { while (!disposed && required()) { const delay = QUIET_PERIOD_MS - (now() - lastEdit); if (delay <= 0 && !options.busy?.()) return; await new Promise(resolve => { const timer = schedule(() => { quietWaiters.delete(timer); resolve(); }, delay > 0 ? delay : 250); quietWaiters.set(timer, resolve); }); } }, // CHANGE
            flushQuiet, // NEW
            dispose() { disposed = true; cancel(heartbeat); flushQuiet(); }, // CHANGE
        }; // NEW
    } // NEW
    root.TrellisBackgroundSaving = Object.freeze({ create, QUIET_PERIOD_MS }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis); // NEW
