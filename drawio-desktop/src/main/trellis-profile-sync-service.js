/** Identity-scoped publication jobs. Failures never roll back a saved personal profile. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { readBounded, readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { digest, canonical } from './trellis-share-protocol.js'; // NEW
import { withMemberProfile } from './trellis-profile-publication.js'; // NEW
const core = globalThis.TrellisPersonalProfile; // NEW
/** Recover a crashed writer's advisory lock without taking a live or unreadable lock. */ // NEW
async function standaloneLock(filename) { // NEW
    for (let attempt = 0; attempt < 2; attempt++) { // NEW
        try { const handle = await fs.open(filename, 'wx', 0o600); try { await handle.writeFile(JSON.stringify({ pid: process.pid })); return handle; } catch (error) { await handle.close(); await fs.rm(filename, { force: true }); throw error; } } // NEW
        catch (error) { // NEW
            if (error.code !== 'EEXIST') throw error; // NEW
            if (attempt) throw new Error('Another profile writer holds this project. Retry after it finishes.'); // NEW
            const original = await fs.readFile(filename, 'utf8'), stat = await fs.stat(filename); let pid; try { pid = JSON.parse(original).pid; } catch (_) { /* A partial crashed lock is recoverable only after a quiet minute. */ } // NEW
            let stale = !pid && Date.now() - stat.mtimeMs > 60000; // NEW
            if (Number.isSafeInteger(pid) && pid > 0) { try { process.kill(pid, 0); } catch (probe) { stale = probe.code === 'ESRCH'; } } // NEW
            if (!stale || await fs.readFile(filename, 'utf8') !== original) throw new Error('Another profile writer holds this project. Retry after it finishes.'); // NEW
            await fs.rm(filename); // NEW
        } // NEW
    } // NEW
} // NEW
/** Dependencies keep tests isolated from real identities, windows, transports and user files. */ // NEW
export function createProfileSyncService({ identities, library, validatePath = async () => {}, isOpen = () => false, onStatus = () => {} }) { // NEW
    let running, rerun = false, lastSession = '', lastRevision = '', status = { updated: 0, pending: [], running: false }; // NEW
    const sessionKey = session => session ? session.identityId + ':' + session.generation : ''; // NEW
    const statePath = session => path.join(identities.identityRoot(session.identityId), 'profile-publication.json'); // NEW
    function check(session) { if (sessionKey(identities.session()) !== sessionKey(session)) throw new Error('The active identity changed during profile publication.'); } // NEW
    function report(session, value) { check(session); status = { ...value, identityId: session.identityId, generation: session.generation }; try { onStatus({ ...status }); } catch (_) { /* A closed status observer cannot interrupt publication. */ } } // NEW
    async function persist(session, value) { // NEW
        check(session); const filename = statePath(session), temporary = filename + '.' + crypto.randomUUID() + '.tmp'; // NEW
        try { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(temporary, JSON.stringify(value), { mode: 0o600 }); check(session); await fs.rename(temporary, filename); } // NEW
        finally { await fs.rm(temporary, { force: true }); } // NEW
    } // NEW
    /** Standalone writers cooperate through a short lock and recheck the exact source before replacement. */ // NEW
    async function publishStandalone(target, profile, revision, session, assertCurrent) { // NEW
        await validatePath(target.path); assertCurrent(); if (isOpen(target.path)) throw new Error('This standalone project is open. Save and close it, then retry the profile update.'); // NEW
        const lockPath = target.path + '.profile-lock', temporary = target.path + '.' + crypto.randomUUID() + '.tmp'; let lock; // NEW
        try { // NEW
            lock = await standaloneLock(lockPath); const stat = await fs.stat(target.path), before = await readBounded(target.path, LIMITS.diagram); assertCurrent(); // CHANGE
            const changed = withMemberProfile(before, session.identityId, profile, revision); if (!changed.changed) return; // NEW
            const recovery = path.join(identities.identityRoot(session.identityId), 'profile-recovery', digest(path.resolve(target.path) + ':' + digest(before)) + '.drawio'); // NEW
            await fs.mkdir(path.dirname(recovery), { recursive: true }); await fs.writeFile(recovery, before, { flag: 'wx', mode: 0o600 }).catch(error => { if (error.code !== 'EEXIST') throw error; }); // NEW
            await fs.writeFile(temporary, changed.xml, { mode: stat.mode }); // NEW
            if (isOpen(target.path) || await readBounded(target.path, LIMITS.diagram) !== before) throw new Error('The project changed during profile publication. Retry after its edit finishes.'); // NEW
            assertCurrent(); await fs.rename(temporary, target.path); // NEW
        } finally { await fs.rm(temporary, { force: true }); if (lock) { await lock.close(); await fs.rm(lockPath, { force: true }); } } // NEW
    } // NEW
    /** One pass attempts each project once. A new session, new profile, or explicit retry starts another pass. */ // NEW
    async function run(force) { // NEW
        const session = identities.session(); if (!session) { lastSession = ''; lastRevision = ''; status = { updated: 0, pending: [], running: false }; return status; } // NEW
        const saved = await identities.getProfile(session); check(session); const revisionKey = canonical(saved.revision || null); // NEW
        if (!force && lastSession === sessionKey(session) && lastRevision === revisionKey) return status; // NEW
        lastSession = sessionKey(session); lastRevision = revisionKey; // NEW
        const profile = core.snapshot(saved.profile || {}), revision = core.revision(saved.revision), pending = []; let updated = 0; // NEW
        report(session, { updated, pending: [], running: true }); // NEW
        let targets; // NEW
        try { targets = await library.profileTargets(); check(session); } // NEW
        catch (error) { check(session); pending.push({ name: 'Project discovery', reason: error.message }); report(session, { updated, pending, running: false }); await persist(session, { revision, updated, pending }); return status; } // NEW
        // Persist intent before work so a crash can resume from the latest verified profile next session. // NEW
        await persist(session, { revision, updated, pending: targets.map(target => ({ path: target.path, name: target.name, reason: 'Awaiting profile publication.' })) }); // NEW
        for (const target of targets) { // NEW
            check(session); // NEW
            try { // NEW
                const latest = await identities.getProfile(session); check(session); // NEW
                if (canonical(latest.revision || null) !== revisionKey) { rerun = true; break; } // NEW
                const assertCurrent = () => check(session); // NEW
                if (target.managed) await library.publishMemberProfile(target, profile, revision, session, assertCurrent); // NEW
                else await publishStandalone(target, profile, revision, session, assertCurrent); // NEW
                check(session); updated++; // NEW
            } catch (error) { check(session); pending.push({ path: target.path, name: target.name, reason: error.message }); } // NEW
        } // NEW
        report(session, { updated, pending, running: false }); await persist(session, { revision, updated, pending }); return status; // NEW
    } // NEW
    function refresh({ force = false } = {}) { // NEW
        if (running) { if (force) rerun = true; return running; } // NEW
        const expected = identities.session(); // NEW
        running = (async () => { let requested = force; do { rerun = false; await run(requested); requested = true; } while (rerun); return status; })().catch(error => { // CHANGE
            check(expected); const previous = status.identityId === expected.identityId ? status : { updated: 0, pending: [] }; // NEW
            report(expected, { updated: previous.updated, pending: [...previous.pending.filter(item => item.name !== 'Profile publication'), { name: 'Profile publication', reason: error.message }], running: false }); return status; // NEW
        }).finally(() => { running = null; }); return running; // CHANGE
    } // NEW
    async function getStatus() { // NEW
        const session = identities.session(); if (!session) throw new Error('Log in to view profile publication.'); // NEW
        if (status.identityId === session.identityId) return { ...status, generation: session.generation }; // NEW
        const saved = await readJson(statePath(session), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return {}; throw error; }); check(session); // NEW
        return { identityId: session.identityId, generation: session.generation, updated: saved.updated || 0, pending: saved.pending || [], running: false }; // NEW
    } // NEW
    return { refresh, getStatus }; // NEW
} // NEW
