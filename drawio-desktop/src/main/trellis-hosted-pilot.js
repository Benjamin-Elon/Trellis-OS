/** Portable, single-owner pilot. Each admitted scope has its own daemon, keys and retention namespace. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { spawn } from 'node:child_process'; // NEW
import { createSyncthingService, writeAtomic } from './trellis-syncthing-service.js'; // NEW
import { canonical, digest, signRecord } from './trellis-share-protocol.js'; // NEW
import { verifyHosting, hostingCoverage } from './trellis-hosting-policy.js'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { hostedMobileGateway } from './trellis-hosted-mobile.js'; // NEW

/** flock locks the inherited open-file description; the main process retains that descriptor until shutdown. */ // NEW
async function linuxOwnership(root) { // NEW
    if (process.platform !== 'linux') return null; // NEW
    const descriptor = await fs.open(path.join(root, '.owner.flock'), 'a+', 0o600); // NEW
    try { // NEW
        await new Promise((resolve, reject) => { // NEW
            const child = spawn('flock', ['--nonblock', '--conflict-exit-code', '73', '3'], { stdio: ['ignore', 'ignore', 'pipe', descriptor.fd] }); let errorText = ''; // NEW
            const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('Linux ownership guard timed out.')); }, 10000); // NEW
            child.stderr.on('data', chunk => { errorText = (errorText + chunk).slice(-1000); }); child.once('error', error => { clearTimeout(timer); reject(error); }); // NEW
            child.once('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error(code === 73 ? 'Another hosted pilot owner is running.' : 'Linux flock ownership is unavailable: ' + errorText)); }); // NEW
        }); // NEW
    } catch (error) { await descriptor.close(); throw error; } // NEW
    return () => descriptor.close(); // NEW: closing the last descriptor releases the lock, including on abrupt process death.
} // NEW

/** A dead owner may be recovered; a live or unverifiable owner is never replaced. */ // NEW
export async function acquireHostingLock(root) { // NEW
    await fs.mkdir(root, { recursive: true, mode: 0o700 }); const lock = path.join(root, 'owner.lock'), token = crypto.randomUUID(); // NEW
    const releaseGuard = await linuxOwnership(root); // NEW
    async function claim() { // NEW
    try { const handle = await fs.open(lock, 'wx', 0o600); try { await handle.writeFile(JSON.stringify({ pid: process.pid, token, ...(releaseGuard ? { locking: 'linux-flock-v1' } : {}) })); await handle.sync(); } finally { await handle.close(); } } // CHANGE
    catch (error) { // NEW
        if (error.code !== 'EEXIST') throw error; const owner = await readJson(lock); // NEW
        if (!Number.isSafeInteger(owner.pid) || owner.pid < 1) throw new Error('Hosting lock requires operator review.'); // NEW
        let dead = !!releaseGuard && owner.locking === 'linux-flock-v1'; // NEW: owning flock proves every prior guarded owner has released, regardless of reused PIDs.
        try { if (!dead) process.kill(owner.pid, 0); } catch (probe) { // CHANGE
            if (probe.code !== 'ESRCH') throw probe; dead = true; // CHANGE
        } // NEW
        if (dead) { // NEW
            const recoveryFile = path.join(root, 'owner-recovery.lock'); if (releaseGuard && owner.locking === 'linux-flock-v1') await fs.rm(recoveryFile, { force: true }); const recovery = await fs.open(recoveryFile, 'wx', 0o600); // CHANGE: the kernel guard also excludes concurrent crash recovery.
            try { const current = await readJson(lock); if (current.token !== owner.token || current.pid !== owner.pid) throw new Error('Hosting owner changed during recovery. Retry startup.'); await fs.unlink(lock); return await claim(); } // CHANGE
            finally { await recovery.close(); await fs.unlink(recoveryFile); } // NEW
        } // NEW
        throw new Error('Another hosted pilot owner is running. Stop it before changing enrollment.'); // NEW
    } // NEW
    } // NEW
    try { await claim(); } catch (error) { await releaseGuard?.(); throw error; } // NEW
    return async () => { const owner = await readJson(lock).catch(() => null); if (owner?.token === token) await fs.unlink(lock); await releaseGuard?.(); }; // CHANGE
} // NEW

/** Operator access is a local signed-file control interface; no public admin port or billing account is created. */ // NEW
export function createHostedPilot({ root, binaryRoot, fieldWorker, brokerUrl = '', allowLoopback = false, now = Date.now, runtimeFactory = createSyncthingService, maxScopes = 16, maxScopeBytes = 1024 ** 3, onDiagnostic = () => {} }) { // CHANGE
    if (!Number.isSafeInteger(maxScopes) || maxScopes < 1 || maxScopes > 512 || !Number.isSafeInteger(maxScopeBytes) || maxScopeBytes < 1) throw new Error('Invalid hosted scope or storage limit.'); // NEW
    root = path.resolve(root); const workers = new Map(); let operator, entries = [], release, initialized = false; // NEW
    const manifest = path.join(root, 'scopes.json'); // NEW
    const scopeDirectory = scope => path.join(root, 'scopes', digest(canonical(scope))); // NEW
    const gateways = new Map(); // NEW: the gateway follows the scoped worker and never drives elections.
    async function stopMobile(key) {
        const gateway = gateways.get(key);
        if (gateway) { await gateway.stop(); gateways.delete(key); }
    }
    function pollMobile(key, entry, runtime) {
        const onError = error => onDiagnostic({ scope: entry.scope, code: error.code || 'MOBILE_DELIVERY', reason: 'Mobile delivery will retry.' });
        if (!gateways.has(key)) gateways.set(key, hostedMobileGateway({ runtime, enrollment: entry.enrollment,
            operator, root: scopeDirectory(entry.scope), baseUrl: brokerUrl, allowLoopback, now, onError })); // CHANGE: loopback is enabled only by the native runtime test.
        void gateways.get(key).poll().catch(onError); // A broker outage must not block the election heartbeat.
    }
    const persist = () => { const text = JSON.stringify({ version: 1, entries }); if (Buffer.byteLength(text) > LIMITS.metadata) throw new Error('Hosting control metadata exceeds its storage limit.'); return writeAtomic(manifest, text); }; // CHANGE // NEW
    async function initialize() { // NEW
        if (initialized) return; release = await acquireHostingLock(root); // NEW
        try { // NEW
            const filename = path.join(root, 'operator.json'); operator = await readJson(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            if (!operator) { const pair = crypto.generateKeyPairSync('ed25519'); operator = { serviceId: crypto.randomUUID(), publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }; await writeAtomic(filename, JSON.stringify(operator)); } // NEW
            const saved = await readJson(manifest).catch(error => { if (error.code === 'ENOENT') return { version: 1, entries: [] }; throw error; }); // NEW
            if (saved.version !== 1 || !Array.isArray(saved.entries) || saved.entries.length > LIMITS.records || saved.entries.filter(entry => !entry.deleted).length > maxScopes) throw new Error('Invalid or oversized hosting allowlist.'); // NEW
            entries = saved.entries; if (new Set(entries.map(entry => digest(canonical(entry.scope)))).size !== entries.length) throw new Error('Duplicate hosted scope registrations.'); for (const entry of entries) { const offer = verifyHosting(entry.hosting, entry.scope); if (offer.operatorPublicKey !== operator.publicKey || offer.serviceId !== operator.serviceId) throw new Error('Allowlist contains foreign hosting authority.'); } // NEW
            initialized = true; // NEW
        } catch (error) { await release(); release = null; throw error; } // NEW
    } // NEW
    async function worker(entry) { // NEW
        const key = digest(canonical(entry.scope)); if (workers.has(key)) return workers.get(key); // NEW
        const directory = scopeDirectory(entry.scope); // NEW
        const runtime = runtimeFactory({ userDataPath: directory, documentsPath: path.join(directory, 'documents'), binaryRoot, fieldWorker, listenPort: entry.listenPort, hostedScope: entry.scope, setStartup: async () => {}, now, onCoordinationDiagnostic: onDiagnostic, deviceAddresses: id => entry.hosting?.offer.payload.deviceId === id ? entry.hosting.offer.payload.addresses : entry.request?.addresses?.[id] || ['dynamic'] }); // CHANGE
        workers.set(key, runtime); return runtime; // NEW
    } // NEW
    /** Prepare a scope-specific offer; the administrator must still accept it in Trellis. */ // NEW
    async function offer(request, { paidThrough = null, addresses = [] } = {}) { // NEW
        await initialize(); const scope = request?.scope; // NEW
        if (request?.version !== 1 || !scope || !['project', 'community'].includes(scope.kind) || typeof scope.anchor !== 'string' || !scope.anchor || scope.kind === 'project' && !scope.diagramId) throw new Error('Export a valid hosting request from Trellis first.'); // NEW
        let entry = entries.find(item => canonical(item.scope) === canonical(scope)); // NEW
        if ((!entry || entry.deleted) && entries.filter(item => !item.deleted).length >= maxScopes) throw new Error('Pilot scope limit reached.'); // CHANGE
        if (!entry) entry = { scope, request, activated: false }; // NEW // NEW
        if (addresses.length) { const port = Number(new URL(addresses[0]).port); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('A hosting address needs a valid TCP port.'); entry.listenPort = port; } // NEW
        const runtime = await worker(entry), identity = await runtime.getTransportIdentity(); // NEW
        const signed = signRecord({ version: 1, kind: 'hosting-offer', scope, serviceId: operator.serviceId, operatorPublicKey: operator.publicKey, deviceId: identity.deviceId, publicKey: identity.publicKey, addresses, issuedAt: now(), revision: (entry.hosting?.offer.payload.revision || 0) + 1, paidThrough: scope.kind === 'community' ? null : paidThrough }, operator.privateKey); // NEW
        const hosting = { enabled: true, offer: signed, acceptance: await runtime.acceptHostingOffer(signed) }; verifyHosting(hosting, scope); // NEW
        entry.hosting = hosting; entry.request = request; if (!entries.includes(entry)) entries.push(entry); await persist(); return hosting; // NEW
    } // NEW
    /** Enrollment carries current project/directory trust bootstrap; workers recheck accepted consent after replication. */ // NEW
    async function activate(enrollment) { // NEW
        await initialize(); const entry = entries.find(item => canonical(item.scope) === canonical(enrollment.scope)); // NEW
        if (!entry || !enrollment.hosting || canonical(entry.hosting) !== canonical(enrollment.hosting) && canonical(entry.hosting.offer) !== canonical(enrollment.hosting.offer)) throw new Error('Enrollment does not match the operator allowlist.'); // NEW
        verifyHosting(enrollment.hosting, entry.scope); // NEW
        if (entry.scope.kind === 'project' && (enrollment.descriptor?.shareId !== entry.scope.id || (enrollment.descriptor.genesisCoordinatorPublicKey || enrollment.descriptor.coordinatorPublicKey) !== entry.scope.anchor) || entry.scope.kind === 'community' && (enrollment.entry?.id !== entry.scope.id || enrollment.entry.genesisHash !== entry.scope.anchor)) throw new Error('Enrollment changed its original trust anchor.'); // NEW
        entry.enrollment = enrollment; entry.activated = true; delete entry.observedHosting; delete entry.deleted; await persist(); return { ok: true }; // NEW
    } // NEW
    async function startEntry(entry) { // NEW
        const runtime = await worker(entry); await runtime.start(); // NEW
        if (entry.scope.kind === 'project') await runtime.registerHostedProject(entry.enrollment); // NEW
        else { // NEW
            const source = entry.enrollment.entry, founder = source.genesis.payload.data.evidence.payload; // NEW
            const devices = [...new Set([entry.hosting.offer.payload.deviceId, ...(source.directoryDevices || []), ...founder.members.flatMap(member => member.devices.map(device => device.deviceId)), founder.descriptor.coordinatorDeviceId])].filter(Boolean); // NEW
            await runtime.configureMetadataChannel({ kind: 'community', id: source.id, directory: path.join(scopeDirectory(entry.scope), 'community-data', source.id), devices }); // NEW
            await runtime.communities.current({ entry: source, operation: 'registration' }); // NEW
        } return runtime; // NEW
    } // NEW
    /** Quota inspection is outside save/heartbeat lanes and bounds both retained files and accepted scopes. */ // NEW
    async function checkQuota(entry) { // NEW
        let bytes = 0, count = 0; const pending = [scopeDirectory(entry.scope)]; // NEW
        while (pending.length) { for (const item of await fs.readdir(pending.pop(), { withFileTypes: true })) { const filename = path.join(item.parentPath, item.name); if (item.isSymbolicLink()) throw new Error('Hosted storage contains an unsupported symbolic link.'); if (item.isDirectory()) pending.push(filename); else bytes += (await fs.stat(filename)).size; if (++count > 100000 || bytes > maxScopeBytes) throw new Error('Hosted scope storage limit exceeded.'); } } // NEW
    } // NEW
    /** Expiry stops serving even without a successor; only the private scoped replica is eventually removed. */ // NEW
    async function advance() {
        await initialize(); const status = []; // NEW
        for (const entry of entries.filter(item => item.activated && !item.deleted)) { // NEW
            const key = digest(canonical(entry.scope)); let runtime = workers.get(key), hosting = entry.observedHosting || entry.hosting; // NEW
            try { // NEW
                let coverage = hostingCoverage(hosting, now()); // NEW
                if (!coverage.accepting) { // NEW
                    await stopMobile(key); // NEW
                    if (runtime) { try { if (entry.scope.kind === 'project') await runtime.handoffCoordinators({ deadline: Date.now() + 1000 }); else await runtime.communities.current({ entry: entry.enrollment.entry, operation: 'handoff' }); } catch (error) { onDiagnostic({ scope: entry.scope, reason: error.message }); } const stopped = await runtime.stop(); if (stopped?.ok !== true) throw new Error('Hosted shutdown is unconfirmed; retain the replica.'); workers.delete(key); } // CHANGE
                    if (!coverage.retained) { // NEW
                        const target = path.resolve(scopeDirectory(entry.scope)), parent = path.resolve(root, 'scopes'); if (path.dirname(target) !== parent || !/^[a-f0-9]{64}$/.test(path.basename(target))) throw new Error('Invalid hosted deletion target.'); // NEW
                        await fs.rm(target, { recursive: true, force: true }); entry.deleted = true; entry.activated = false; delete entry.enrollment; delete entry.request; delete entry.observedHosting; delete entry.quotaCheckedAt; await persist(); // NEW
                    } status.push({ scope: entry.scope, ...coverage }); continue; // NEW
                } // NEW
                if (!entry.quotaCheckedAt || now() - entry.quotaCheckedAt >= 60000) { await fs.mkdir(scopeDirectory(entry.scope), { recursive: true }); await checkQuota(entry); entry.quotaCheckedAt = now(); } // NEW
                runtime = await startEntry(entry); await runtime.poll(); // CHANGE
                if (coverage.state === 'grace' && coverage.endsAt - now() <= 30000) { try { if (entry.scope.kind === 'project') await runtime.handoffCoordinators({ deadline: Date.now() + 1000 }); else await runtime.communities.current({ entry: entry.enrollment.entry, operation: 'handoff' }); } catch (error) { onDiagnostic({ scope: entry.scope, reason: error.message }); } } // NEW // NEW
                const current = entry.scope.kind === 'project' ? await runtime.hostedProjectStatus() : await runtime.communities.current({ entry: entry.enrollment.entry, operation: 'snapshot' }).then(snapshot => ({ hosting: snapshot.state.coordination?.hosting, state: snapshot.pending ? 'catching-up' : 'verified' })); // NEW
                if (current.hosting) {
                    const accepted = verifyHosting(current.hosting, entry.scope);
                    if (accepted.operatorPublicKey !== operator.publicKey || accepted.deviceId !== entry.hosting.offer.payload.deviceId) throw new Error('Accepted hosting authority changed.');
                    if (!entry.observedHosting || canonical(entry.observedHosting) !== canonical(current.hosting)) {
                        const previous = entry.observedHosting;
                        entry.observedHosting = current.hosting;
                        try { await persist(); } catch (error) { entry.observedHosting = previous; throw error; }
                    }
                }
                coverage = hostingCoverage(entry.observedHosting || entry.hosting, now()); status.push({ scope: entry.scope, ...coverage, synchronization: current.state }); // NEW
                if (brokerUrl && entry.scope.kind === 'community' && current.hosting && coverage.accepting && current.state === 'verified') pollMobile(key, entry, runtime); // NEW
                else await stopMobile(key);
            } catch (error) { // NEW
                await stopMobile(key); // NEW
                const pending = ['ENOENT', 'PROOF_PENDING', 'PEER_DEPENDENCY_PENDING'].includes(error.code); // NEW
                if (!pending && runtime) { const stopped = await runtime.stop(); if (stopped?.ok !== true) throw new Error('Hosted shutdown is unconfirmed; retain the replica.'); workers.delete(key); } // NEW
                status.push({ scope: entry.scope, state: pending ? 'catching-up' : 'unavailable', reason: error.message }); onDiagnostic({ scope: entry.scope, code: error.code, reason: error.message }); // NEW
            } // NEW
        } return status; // NEW
    } // NEW
    // A slow poll must not race the next heartbeat or recreate a worker after shutdown.
    let advancing, closing;
    function tick() {
        if (closing) return Promise.reject(new Error('Hosted pilot is shutting down.'));
        return advancing ??= advance().finally(() => { advancing = undefined; });
    }
    function close() {
        return closing ??= shutdown().finally(() => { closing = undefined; });
    }
    async function shutdown() {
        if (advancing) await Promise.allSettled([advancing]);
        const stopped = await Promise.allSettled([...workers].map(async ([key, runtime]) => { // NEW
            await stopMobile(key); // NEW
            const entry = entries.find(item => digest(canonical(item.scope)) === key); // NEW
            if (entry?.activated) { try { if (entry.scope.kind === 'project') await runtime.handoffCoordinators({ deadline: Date.now() + 1000 }); else await runtime.communities.current({ entry: entry.enrollment.entry, operation: 'handoff' }); } catch (error) { onDiagnostic({ scope: entry.scope, reason: error.message }); } } // NEW
            const result = await runtime.stop(); if (result?.ok !== true) throw new Error('Hosted worker shutdown is unconfirmed; retain its profile for operator review.'); // NEW
        })); // NEW
        const failures = stopped.filter(result => result.status === 'rejected'); if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Hosted pilot shutdown could not be confirmed.'); // NEW
        workers.clear(); await release?.(); release = null; initialized = false; // NEW
    } // NEW
    return { initialize, offer, activate, tick, close }; // NEW
} // NEW
