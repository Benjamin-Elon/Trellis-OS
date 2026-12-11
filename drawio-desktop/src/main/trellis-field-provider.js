/** Renew a preferred provider while its isolated renderer is busy, then drain the final renewal before returning. */ // NEW
export async function withFieldProviderLease(run, renew, intervalMs = 5000) { // NEW
    let pending; // NEW
    const timer = setInterval(() => { if (!pending) pending = Promise.resolve().then(renew).catch(() => {}).finally(() => { pending = null; }); }, intervalMs); // NEW: transient heartbeat failure does not acknowledge or discard the original field operation.
    try { return await run(); } finally { clearInterval(timer); await pending; } // NEW: no late renewal can race failure withdrawal or identity shutdown.
} // NEW
