/** Shared bounds and owned-profile cleanup for real daemon integration tests. */ // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE

/** Run real peers with discovery disabled. A scenario owns its address book.
 * TCP can be diagnosed separately without changing readiness or cleanup checks.
 */
export function loopbackPeer(addresses, protocol = process.env.TRELLIS_TEST_LOOPBACK_PROTOCOL || 'quic') {
    if (!['quic', 'tcp'].includes(protocol)) throw new Error('Expected a quic or tcp loopback protocol.');
    return {
        loopbackOnly: true,
        loopbackProtocol: protocol,
        onListening: ({ deviceId, port }) => addresses.set(deviceId, [protocol + '://127.0.0.1:' + port]),
        deviceAddresses: id => addresses.get(id) || ['dynamic']
    };
}

/** Label a single awaited workflow step, including startup calls before convergence polling begins. */ // CHANGE
export async function runtimeOperation(label, operation, timeoutMs = 60000) { // CHANGE
    const started = Date.now(); let timer, outcome = 'failed'; console.log('RUNTIME_OPERATION:', JSON.stringify({ label, phase: 'started', at: started })); // CHANGE
    try { const result = await Promise.race([operation(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' exceeded its operation bound')), timeoutMs); })]); outcome = 'passed'; return result; } // CHANGE
    finally { clearTimeout(timer); console.log('RUNTIME_OPERATION:', JSON.stringify({ label, outcome, at: Date.now(), elapsedMs: Date.now() - started })); } // CHANGE
} // CHANGE

/** Bound each observation as well as convergence; a hung observation must terminate the phase. */ // CHANGE
export async function waitForRuntime(label, check, timeoutMs = 60000, observationMs = 15000) { // CHANGE
    const started = Date.now(), deadline = started + timeoutMs; let lastError, outcome = 'failed'; // CHANGE: phase completion alone does not imply successful convergence.
    console.log('RUNTIME_PHASE:', JSON.stringify({ label, phase: 'started', at: started })); // CHANGE
    try { // CHANGE
        while (Date.now() < deadline) { // CHANGE
            let timer; // CHANGE
            try { // CHANGE
                const result = await Promise.race([check(), new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('Observation exceeded its operation bound'), { code: 'RUNTIME_OPERATION_TIMEOUT' })), Math.min(observationMs, deadline - Date.now())); })]); // CHANGE
                if (result) { outcome = 'passed'; return result; } // CHANGE: inspect the verified observation without racing a second read.
            } catch (error) { if (error.code === 'RUNTIME_OPERATION_TIMEOUT') { if (lastError) error.message += '; last completed observation: ' + lastError.message; throw error; } lastError = error; } // CHANGE
            finally { clearTimeout(timer); } // CHANGE
            await new Promise(resolve => setTimeout(resolve, Math.min(400, Math.max(0, deadline - Date.now())))); // CHANGE
        } // CHANGE
        throw new Error(lastError?.message || 'did not converge'); // CHANGE
    } catch (error) { throw new Error(label + ': ' + error.message, { cause: error }); } // CHANGE
    finally { console.log('RUNTIME_PHASE:', JSON.stringify({ label, phase: 'finished', outcome, at: Date.now(), elapsedMs: Date.now() - started, lastError: lastError?.code || lastError?.name })); } // CHANGE: failed observations must not look like passed phases.
} // CHANGE

/** Stop every owned service, then check final and earlier stops before deleting its profile. */ // CHANGE
/** priorStops contains { label, promise } records captured before awaiting an intermediate stop. */ // NEW
export async function cleanupRuntimeServices(services, root, { retainProfile = false, priorStops = [] } = {}) { // CHANGE
    const resolved = path.resolve(root); // CHANGE
    if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('trellis-')) throw new Error('Unexpected runtime cleanup root: ' + resolved); // CHANGE
    const [results, previous] = await Promise.all([Promise.allSettled(services.map(service => Promise.resolve().then(() => service.stop()))), Promise.allSettled(priorStops.map(stop => stop.promise))]); // CHANGE: a rejected earlier stop never prevents remaining services from stopping.
    const outcomes = [...results, ...previous], failures = outcomes.filter(result => result.status === 'rejected'); // CHANGE
    console.log('RUNTIME_CLEANUP:', JSON.stringify({ root: resolved, at: Date.now(), services: results.map(result => result.status === 'fulfilled' ? result.value : { error: result.reason?.message || String(result.reason) }), priorStops: previous.map((result, index) => ({ label: priorStops[index].label, ...(result.status === 'fulfilled' ? result.value : { error: result.reason?.message || String(result.reason) }) })) })); // CHANGE: retain the phase that failed even when a later stop succeeds.
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Owned daemon still unconfirmed; preserved runtime profile ' + resolved); // CHANGE
    if (outcomes.some(result => result.value?.ok !== true || result.value?.forced !== false)) throw new Error('Owned daemon shutdown was forced or unconfirmed; preserved runtime profile ' + resolved); // CHANGE
    if (retainProfile) { console.log('RUNTIME_PROFILE_RETAINED:', JSON.stringify({ root: resolved, reason: 'failed workflow diagnostic' })); return; } // CHANGE
    await fs.rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // CHANGE: retry Windows lock release only after all owned exits are confirmed.
} // CHANGE
