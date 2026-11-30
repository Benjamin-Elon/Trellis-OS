/** Service-owned generations fence late continuations and bound draining without abandoning durable intent. */ // CHANGE
import { AsyncLocalStorage } from 'node:async_hooks'; // CHANGE

const canceled = () => Object.assign(new Error('Service work was canceled during shutdown.'), { code: 'ABORT_ERR' }); // CHANGE

/** A deadline bounds observation; it never represents cancellation or successful resource retirement. */ // CHANGE
export async function waitUntil(task, deadline, label = 'Service') { // CHANGE
    let timer; // CHANGE
    try { // CHANGE
        return await Promise.race([task, new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(label + ' did not drain before shutdown deadline.'), { code: 'SERVICE_STOP_TIMEOUT' })), Math.max(0, deadline - Date.now())); })]); // CHANGE
    } finally { clearTimeout(timer); } // CHANGE
} // CHANGE

/** Track whole operations, including reads that can publish endpoints, keys or mirror files. */ // CHANGE
export function createServiceWork(label) { // CHANGE
    const scope = new AsyncLocalStorage(), tasks = new Set(); let generation = 0, stopped = false, stopping; // CHANGE
    function assertActive() { if (stopped || scope.getStore() !== generation) throw canceled(); } // CHANGE
    function track(action) { // CHANGE
        if (stopped) return Promise.reject(canceled()); // CHANGE
        const task = scope.run(generation, async () => { assertActive(); return action(); }); // CHANGE
        tasks.add(task); const finished = () => tasks.delete(task); task.then(finished, finished); return task; // CHANGE
    } // CHANGE
    function stop({ deadline = Date.now() + 10000 } = {}, close = () => {}) { // CHANGE
        if (stopping) return stopping; // CHANGE
        stopped = true; generation++; // CHANGE: invalidation happens before another owner starts draining.
        stopping = waitUntil(Promise.allSettled([...tasks, Promise.resolve().then(close)]).then(results => { // CHANGE
            const failure = results.find(result => result.status === 'rejected' && result.reason?.code !== 'ABORT_ERR'); if (failure) throw failure.reason; // CHANGE
        }), deadline, label); // CHANGE
        return stopping; // CHANGE
    } // CHANGE
    return { track, assertActive, stop, get stopped() { return stopped; } }; // CHANGE
} // CHANGE
