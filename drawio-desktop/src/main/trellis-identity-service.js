import { listBounded, readJson, parseJson, LIMITS } from './trellis-input-policy.js'; // NEW
/** Main-process identity owner: protected credentials, signed events and pairing. // NEW */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createApiKeyStore } from './trellis-api-key-store.js'; // NEW
import { cityRecord } from './trellis-project-summary.js'; // NEW: reuse catalog normalization for mandatory home cities.
import { licenseRecord } from './trellis-license.js'; // NEW: license acceptance belongs to the identity, not browser storage.
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW: one validator for private profiles and shared snapshots.
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW: the same Web Crypto module is bundled on Android.
const protocol = globalThis.TrellisIdentityProtocol;
const id = () => crypto.randomUUID();
const validId = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value)) throw new Error('Invalid identity identifier.'); return value; };
async function atomic(filename, value) {
    await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
    const temporary = filename + '.' + id() + '.tmp';
    try { await fs.writeFile(temporary, JSON.stringify(value), { mode: 0o600 }); await fs.rename(temporary, filename); }
    finally { await fs.rm(temporary, { force: true }); }
}
async function json(filename, budget) { return readJson(filename, LIMITS.metadata, budget); } // CHANGE: trust inputs are bounded before crypto work.

/** Services are injected so identity tests never launch a daemon or touch user files. // CHANGE
 * protectSession/unprotectSession wrap strings with device-local OS protection and may be asynchronous. // NEW
 * listCities resolves catalog geography for mandatory homeCityId validation. // NEW
 * OS protection is required for remembered login and API-key storage; public sessions never expose credentials. // CHANGE
 */ // NEW
export function createIdentityService(options) {
    const root = path.resolve(options.root);
    const apiKeyStore = createApiKeyStore({ // CHANGE: callbacks run only inside authenticated, serialized key operations.
        root, // NEW
        async protect(value, context) { // NEW
            const envelope = await protocol.seal(value, active.vaultKey, context); // NEW: reuse the password-unlocked identity vault.
            return options.protectSession(JSON.stringify(envelope)); // NEW: OS protection remains the outer encryption layer.
        }, // NEW
        async unprotect(value, context) { // NEW
            const envelope = JSON.parse(await options.unprotectSession(value)); // NEW
            return protocol.open(envelope, active.vaultKey, context); // NEW: editable file labels cannot change authenticated ownership.
        } // NEW
    }); // CHANGE
    let apiKeyOwner = null, apiKeySessionToken = null; // NEW: bind dialogs to a particular authenticated session, including re-login.
    const events = new EventEmitter();
    const transports = new Map();
    let index = [], active = null, initialized, loginGeneration = 0; // CHANGE: distinguish repeated logins by the same identity without retaining credentials in caches.
    let queue = Promise.resolve();
    const now = options.now || Date.now;
    const rememberedPath = path.join(root, 'remembered-session.json'); // NEW: device-local; never included in identity metadata synchronization.
    const persistenceWarning = 'You’re logged in, but Trellis couldn’t keep you logged in. Enter your password next time.'; // NEW
    const identityRoot = identityId => path.join(root, validId(identityId));
    const metadataRoot = identityId => path.join(identityRoot(identityId), 'metadata');
    const run = fn => { const task = queue.then(fn); queue = task.catch(() => {}); return task; };
    function notify(details) { events.emit('change', session(), details); } // CHANGE: public status can explain forced loss without exposing credentials.
    async function initialize() {
        if (!initialized) initialized = (async () => {
            await fs.mkdir(root, { recursive: true, mode: 0o700 });
            index = await json(path.join(root, 'identities.json')).catch(err => { if (err.code === 'ENOENT') return []; throw err; });
            if (!Array.isArray(index)) throw new Error('Invalid identity registry.');
            await restoreRememberedSession(); // NEW: finish restoration before any bridge query sees the session.
        })();
        return initialized;
    }
    async function persistIndex() { await atomic(path.join(root, 'identities.json'), index); }
    async function transport(identityId) {
        if (!transports.has(identityId)) transports.set(identityId, await options.transportFactory(identityId, identityRoot(identityId)));
        return transports.get(identityId);
    }
    async function state(identityId) {
        const entry = index.find(item => item.id === identityId);
        if (!entry) throw new Error('Identity is not installed on this device.');
        const directory = path.join(metadataRoot(identityId), 'events');
        const names = await listBounded(directory);
        const sorted = names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name)), records = [], budget = { used: 0, maximum: LIMITS.replay }; // CHANGE
        for (let offset = 0; offset < sorted.length; offset += 32) { const batch = await Promise.allSettled(sorted.slice(offset, offset + 32).map(name => json(path.join(directory, name), budget))); const failed = batch.find(entry => entry.status === 'rejected'); if (failed) throw failed.reason; records.push(...batch.map(entry => entry.value)); } // NEW: await every handle before leaving a failed batch.
        const result = await protocol.reduceEvents(records, identityId);
        if (await protocol.fingerprint(result.genesis) !== entry.genesisHash) throw new Error('Identity trust anchor changed.');
        return result;
    }
    async function writeEvent(identityId, record) {
        const filename = path.join(metadataRoot(identityId), 'events', validId(record.payload.id) + '.json');
        await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
        try { await fs.writeFile(filename, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); }
        catch (err) { if (err.code !== 'EEXIST' || protocol.canonical(await json(filename)) !== protocol.canonical(record)) throw err; }
    }
    function session() { return active ? { identityId: active.identityId, username: active.username, deviceId: active.deviceId, passwordConflict: !!active.passwordConflict, generation: loginGeneration } : null; } // CHANGE
    /** Validate inside the operation queue; internal callers must not enqueue recursively. */ // NEW
    async function requireSessionState(allowConflict = false) { // CHANGE
        await initialize(); // NEW
        if (!active) throw new Error('Log in to your Trellis identity first.');
        const current = await state(active.identityId);
        const reason = await validateActiveSession(current); // CHANGE: received password changes invalidate active and remembered access.
        if (reason) throw new Error(reason); // NEW
        active.passwordConflict = current.passwordHeads.length > 1;
        if (active.passwordConflict && !allowConflict) throw new Error('Resolve the password conflict before changing identity settings.');
        return current;
    }
    async function requireSession(allowConflict = false) { // NEW
        return run(() => requireSessionState(allowConflict)); // NEW
    } // NEW
    /** License signatures use historical membership at their signed identity heads. */ // NEW
    async function verifyLicense(record, current) { // NEW
        const data = record?.payload, byId = new Map(current.records.map(item => [item.payload.id, item])), lineage = new Map(); // NEW
        if (data?.schema !== 1 || data.kind !== 'license-acceptance' || data.identityId !== current.identityId || !Array.isArray(data.identityHeads) || !data.identityHeads.length || !Number.isFinite(data.time)) throw new Error('Identity license metadata is invalid.'); // NEW
        function collect(eventId) { const event = byId.get(eventId); if (!event) throw new Error('Identity license history is incomplete. Try again after synchronization.'); if (lineage.has(eventId)) return; lineage.set(eventId, event); for (const parent of event.payload.parents) collect(parent); } // NEW
        data.identityHeads.forEach(collect); const trust = await protocol.reduceEvents([...lineage.values()], current.identityId), device = trust.devices.find(item => item.id === data.author); // NEW
        if (!device || !await protocol.verify(record, device.publicKey)) throw new Error('Identity license signature is invalid.'); // NEW
        return licenseRecord(data.license); // NEW
    } // NEW
    /** Missing acceptance is a migration state; unreadable or forged metadata fails closed. */ // NEW
    async function readLicense(current) { // NEW
        const directory = path.join(metadataRoot(current.identityId), 'licenses'), names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }), records = [], budget = { used: 0, maximum: LIMITS.replay }; // NEW
        for (const name of names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))) { const record = await json(path.join(directory, name), budget); await verifyLicense(record, current); records.push(record); } // NEW
        return records.sort((a, b) => a.payload.time - b.payload.time || a.payload.id.localeCompare(b.payload.id)).at(-1) || null; // NEW
    } // NEW
    /** Verify profile signatures against membership at their signed heads, as for licensing. */ // NEW
    async function verifyProfile(record, current) { // NEW
        const data = record?.payload, byId = new Map(current.records.map(item => [item.payload.id, item])), lineage = new Map(); // NEW
        if (data?.schema !== 1 || data.kind !== 'personal-profile' || data.identityId !== current.identityId || !Array.isArray(data.identityHeads) || !data.identityHeads.length || !Number.isFinite(data.time)) throw new Error('Identity profile metadata is invalid.'); // NEW
        validId(data.id); // NEW
        function collect(eventId) { const event = byId.get(eventId); if (!event) throw new Error('Profile history is incomplete. Try again after synchronization.'); if (lineage.has(eventId)) return; lineage.set(eventId, event); for (const parent of event.payload.parents) collect(parent); } // NEW
        data.identityHeads.forEach(collect); // NEW
        const trust = await protocol.reduceEvents([...lineage.values()], current.identityId), device = trust.devices.find(item => item.id === data.author); // NEW
        if (!device || !await protocol.verify(record, device.publicKey)) throw new Error('Identity profile signature is invalid.'); // NEW
        return globalThis.TrellisPersonalProfile.normalize(data.profile); // NEW
    } // NEW
    /** Append-only signed snapshots use the existing deterministic time/id metadata ordering. */ // NEW
    async function readProfile(current) { // NEW
        const directory = path.join(metadataRoot(current.identityId), 'profiles'), names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }), records = [], budget = { used: 0, maximum: LIMITS.replay }; // NEW
        for (const name of names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))) { const record = await json(path.join(directory, name), budget); await verifyProfile(record, current); records.push(record); } // NEW
        return records.sort((a, b) => a.payload.time - b.payload.time || a.payload.id.localeCompare(b.payload.id)).at(-1) || null; // NEW
    } // NEW
    function checkProfileSession(input) { // NEW
        if (input?.identityId !== active?.identityId || input?.generation !== loginGeneration) throw new Error('The active identity changed. Reopen your profile.'); // NEW
    } // NEW
    async function getProfile(input) { // NEW
        return run(async () => { const current = await requireSessionState(true); checkProfileSession(input); const record = await readProfile(current); return { profile: record ? globalThis.TrellisPersonalProfile.normalize(record.payload.profile) : null, revision: record ? { time: record.payload.time, recordId: record.payload.id } : null }; }); // CHANGE
    } // NEW
    async function saveProfile(input) { // NEW
        return run(async () => { // NEW
            const current = await requireSessionState(); checkProfileSession(input); // NEW
            const profile = globalThis.TrellisPersonalProfile.normalize(input.profile), previous = await readProfile(current); // NEW
            if (current.genesis.payload.profileSetupVersion === 1 && !profile.displayName) throw new Error('Enter a display name before continuing.'); // NEW: new identities cannot complete or clear their required name through IPC.
            const record = await protocol.sign({ schema: 1, id: id(), identityId: active.identityId, author: active.deviceId, kind: 'personal-profile', identityHeads: current.heads, time: Math.max(now(), (previous?.payload.time || 0) + 1), profile }, active.privateKey); // NEW
            await atomic(path.join(metadataRoot(active.identityId), 'profiles', record.payload.id + '.json'), record); // NEW
            notify({ profileChanged: true }); return { ok: true, profile, revision: { time: record.payload.time, recordId: record.payload.id } }; // CHANGE
        }); // NEW
    } // NEW
    /** Only new desktop identities require a saved name; the signed marker survives restart and pairing. */ // CHANGE
    async function profileRequired(current) { // NEW
        if (current.genesis.payload.profileSetupVersion !== 1) return false; // NEW: preserve existing identities without migrating their signed history.
        const record = await readProfile(current); return !record || !globalThis.TrellisPersonalProfile.normalize(record.payload.profile).displayName; // NEW
    } // NEW
    /** Authentication may precede licensing and profile setup; project access may not. */ // CHANGE
    async function getStartupState() { // NEW
        return run(async () => { // NEW
            await initialize(); if (!active) return { session: null, licenseStatus: 'required', license: null }; // NEW
            const current = await requireSessionState(true), record = await readLicense(current); // NEW
            return { session: session(), licenseStatus: record ? 'accepted' : 'required', license: record ? record.payload.license : null, profileRequired: await profileRequired(current) }; // CHANGE
        }); // NEW
    } // NEW
    /** Serialize readiness with logout and revocation, including standalone project entry points. */ // NEW
    async function requireReadySession() { // NEW
        return run(async () => { const current = await requireSessionState(true); if (!await readLicense(current)) throw new Error('Complete your identity license before opening a project.'); if (await profileRequired(current)) throw new Error('Complete your personal profile before opening a project.'); return session(); }); // CHANGE
    } // NEW
    async function acceptLicense(input) { // NEW
        return run(async () => { // NEW
            const current = await requireSessionState(true); // NEW
            if (input.identityId !== active.identityId || input.generation !== loginGeneration) throw new Error('The active identity changed. Reopen licensing.'); // NEW
            const license = licenseRecord(input.license), previous = await readLicense(current); // NEW
            const record = await protocol.sign({ schema: 1, id: id(), identityId: active.identityId, author: active.deviceId, kind: 'license-acceptance', identityHeads: current.heads, time: Math.max(now(), (previous?.payload.time || 0) + 1), license }, active.privateKey); // NEW
            await atomic(path.join(metadataRoot(active.identityId), 'licenses', record.payload.id + '.json'), record); // NEW
            notify(); return { ok: true, license }; // NEW
        }); // NEW
    } // NEW
    /** Erase in-memory credentials without changing the remembered-login preference. */ // NEW
    function clearActiveSession() { // CHANGE
        if (active) { active.vaultKey.fill(0); active.privateKey = null; active = null; } // CHANGE
    } // NEW
    /** Explicit logout succeeds only after the restorable credential has been removed. */ // NEW
    async function lock() { // CHANGE
        return run(async () => { // NEW
            await initialize(); // NEW
            await fs.rm(rememberedPath, { force: true }); // NEW: deletion errors must reach the logout caller.
            clearActiveSession(); notify({ reason: 'logout' }); return { ok: true }; // CHANGE
        }); // NEW
    } // NEW
    function passwordHeads(current) { // NEW: order-independent credential version, excluding ordinary membership events.
        return current.passwordHeads.map(head => head.payload.id).sort(); // NEW
    } // NEW
    /** A revoked device or changed password must lose access even if cleanup fails. */ // NEW
    async function validateActiveSession(current) { // NEW
        const removed = !current.devices.some(device => device.id === active.deviceId); // NEW
        const changed = protocol.canonical(passwordHeads(current)) !== protocol.canonical(active.passwordHeads); // NEW
        if (!removed && !changed) return; // NEW
        clearActiveSession(); notify({ reason: removed ? 'device-revoked' : 'password-changed' }); // CHANGE: the renderer must close the active document and explain the discard.
        await fs.rm(rememberedPath, { force: true }); // NEW
        return removed ? 'This device was removed from the identity.' : 'The identity password changed. Log in again.'; // NEW
    } // NEW
    /** Never save a raw password or signing key; OS protection wraps the independent vault key. */ // NEW
    async function rememberSession(enabled) { // NEW
        try { // NEW: cleanup failure must not leave a newly authenticated session active without a successful result.
            await fs.rm(rememberedPath, { force: true }); // NEW: no previous restorable credential may survive an opt-out or failed replacement.
            active.keepLoggedIn = false; // NEW
            if (!enabled) return undefined; // NEW
            try { // NEW
                const secrets = await options.protectSession(JSON.stringify({ schema: 1, identityId: active.identityId, deviceId: active.deviceId, passwordHeads: active.passwordHeads, vaultKey: Buffer.from(active.vaultKey).toString('base64') })); // NEW
                await atomic(rememberedPath, { schema: 1, secrets }); // NEW
                active.keepLoggedIn = true; // NEW
                return undefined; // NEW
            } catch (_) { // NEW: authentication can succeed as a temporary session when secure persistence fails.
                await fs.rm(rememberedPath, { force: true }); // NEW: surface cleanup failure rather than claim that the session is temporary.
                return persistenceWarning; // NEW
            } // NEW
        } catch (err) { clearActiveSession(); notify(); throw err; } // NEW
    } // NEW
    /** Restore once, fail closed, and keep the Home password-login path available. */ // NEW
    async function restoreRememberedSession() { // NEW
        let vaultKey; // NEW
        try { // NEW
            const envelope = await json(rememberedPath); // NEW
            if (envelope.schema !== 1 || typeof envelope.secrets !== 'string') throw new Error('Invalid remembered session.'); // NEW
            const saved = parseJson(await options.unprotectSession(envelope.secrets)); // NEW
            if (saved.schema !== 1 || !Array.isArray(saved.passwordHeads) || typeof saved.vaultKey !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(saved.vaultKey)) throw new Error('Invalid remembered credentials.'); // NEW
            const current = await state(validId(saved.identityId)); // NEW: verifies the installed trust anchor and signed event history.
            const entry = index.find(item => item.id === saved.identityId); // NEW
            const device = await json(path.join(identityRoot(saved.identityId), 'device.json')); // NEW
            if (device.deviceId !== validId(saved.deviceId) || entry.deviceId !== saved.deviceId || !current.devices.some(item => item.id === saved.deviceId) || protocol.canonical(passwordHeads(current)) !== protocol.canonical(saved.passwordHeads)) throw new Error('Remembered access is no longer valid.'); // NEW
            vaultKey = Buffer.from(saved.vaultKey, 'base64'); // NEW
            const privateKey = await protocol.open(device.vault, vaultKey, saved.identityId + ':' + saved.deviceId); // NEW
            const proof = await protocol.sign({ identityId: saved.identityId, deviceId: saved.deviceId }, privateKey); // NEW
            if (!await protocol.verify(proof, current.devices.find(item => item.id === saved.deviceId).publicKey)) throw new Error('The device signing key does not match its membership.'); // NEW
            active = { identityId: saved.identityId, username: current.username, deviceId: saved.deviceId, vaultKey, privateKey, passwordConflict: current.passwordHeads.length > 1, passwordHeads: saved.passwordHeads, keepLoggedIn: true }; loginGeneration++; // CHANGE: a fresh login owns fresh browsing snapshots.
            vaultKey = null; notify(); // NEW: ownership of the key transfers to the active session.
        } catch (_) { // NEW: also discard a record whose device vault or identity files are missing.
            try { await fs.rm(rememberedPath, { force: true }); } catch (_) { /* NEW: invalid credentials never activate; explicit logout still reports deletion errors. */ } // NEW
        } finally { vaultKey?.fill(0); } // NEW
    }
    async function list() {
        await initialize();
        return { identities: await Promise.all(index.map(async entry => {
            try { const current = await state(entry.id); return { id: entry.id, username: current.username, passwordConflict: current.passwordHeads.length > 1, revoked: !current.devices.some(device => device.id === entry.deviceId) }; }
            catch (err) { return { id: entry.id, username: entry.username, error: err.message }; }
        })), session: session() };
    }
    /** keepLoggedIn defaults to false; persistenceWarning reports successful authentication without persistence. */ // NEW
    async function create(input) {
        return run(async () => {
            await initialize();
            if (active) throw new Error('Log out before creating another identity.');
            const username = String(input.username || '').trim();
            if (!username || username.length > 80) throw new Error('Enter a username of at most 80 characters.');
            if (index.some(entry => entry.username.toLowerCase() === username.toLowerCase())) throw new Error('That username already exists on this computer.');
            const license = licenseRecord(input.license); // NEW: validate before allocating keys, files, or transport.
            if (typeof input.homeCityId !== 'string' || !input.homeCityId.trim()) throw new Error('Choose a home city with usable coordinates.'); // NEW
            const cities = (await options.listCities()).map(cityRecord).filter(Boolean); // NEW: validate before allocating an identity or starting transport.
            const matches = cities.filter(city => city.cityId === String(input.homeCityId || '')); // NEW
            if (matches.length !== 1) throw new Error('Choose a home city with usable coordinates.'); // NEW
            const identityId = id(), deviceId = id(), eventId = id();
            const signer = await protocol.keyPair(), vaultKey = crypto.randomBytes(32);
            const credential = await protocol.protectPassword(vaultKey, input.password, identityId + ':' + eventId);
            const daemon = await transport(identityId);
            const info = await daemon.getTransportIdentity();
            const device = { id: deviceId, publicKey: signer.publicKey, syncthingId: info.deviceId, sharingPublicKey: info.publicKey, name: input.deviceName || 'Desktop', kind: 'desktop' }; // NEW
            const genesis = await protocol.sign({ schema: 1, id: eventId, identityId, kind: 'genesis', author: deviceId, parents: [], username, device, credential, profileSetupVersion: 1, time: now() }, signer.privateKey); // CHANGE: an immutable, signed setup requirement applies only to identities created by this version.
            await writeEvent(identityId, genesis);
            await atomic(path.join(identityRoot(identityId), 'device.json'), { deviceId, vault: await protocol.seal(signer.privateKey, vaultKey, identityId + ':' + deviceId) });
            const home = await protocol.sign({ schema: 1, id: id(), identityId, author: deviceId, kind: 'reference-city', city: matches[0], time: now(), identityHeads: [eventId] }, signer.privateKey); // NEW: city persistence precedes completed account publication.
            await atomic(path.join(metadataRoot(identityId), 'reference-city', home.payload.id + '.json'), home); // NEW
            const acceptance = await protocol.sign({ schema: 1, id: id(), identityId, author: deviceId, kind: 'license-acceptance', identityHeads: [eventId], time: now(), license }, signer.privateKey); // NEW
            await atomic(path.join(metadataRoot(identityId), 'licenses', acceptance.payload.id + '.json'), acceptance); // NEW: required metadata precedes registry/session publication.
            const entry = { id: identityId, username, deviceId, genesisHash: await protocol.fingerprint(genesis) };
            index.push(entry); await persistIndex();
            active = { identityId, username, deviceId, vaultKey, privateKey: signer.privateKey, passwordConflict: false, passwordHeads: [eventId], keepLoggedIn: false }; loginGeneration++; // CHANGE: a fresh login owns fresh browsing snapshots.
            let setupWarning; try { await daemon.configureIdentityMetadata({ identityId, directory: metadataRoot(identityId), devices: [device] }); } catch (error) { setupWarning = 'Your identity was created, but synchronization could not start: ' + error.message; } // CHANGE: a committed identity must not be retried as a second creation.
            const warning = await rememberSession(input.keepLoggedIn === true); // NEW
            notify(); return { ok: true, session: session(), ...([warning, setupWarning].some(Boolean) ? { persistenceWarning: [warning, setupWarning].filter(Boolean).join(' ') } : {}) }; // CHANGE
        });
    }
    async function unlockRecord(current, password) {
        for (const head of current.passwordHeads) {
            try { return await protocol.unlockPassword(head.payload.credential, password, current.identityId + ':' + head.payload.id); }
            catch (_) { /* A different concurrent password can still authenticate its branch. */ }
        }
        throw new Error('Incorrect password.');
    }
    /** Authenticate the password before replacing the saved preference; failed authentication leaves it unchanged. */ // NEW
    async function unlock(input) {
        return run(async () => {
            await initialize();
            if (active && active.identityId !== input.identityId) throw new Error('Log out before switching identities.');
            const current = await state(validId(input.identityId));
            const device = await json(path.join(identityRoot(input.identityId), 'device.json'));
            if (!current.devices.some(entry => entry.id === device.deviceId)) throw new Error('This device was removed from the identity.');
            const vaultKey = await unlockRecord(current, input.password);
            let privateKey;
            try { privateKey = await protocol.open(device.vault, vaultKey, input.identityId + ':' + device.deviceId); }
            catch (err) { vaultKey.fill(0); throw err; }
            clearActiveSession(); active = { identityId: input.identityId, username: current.username, deviceId: device.deviceId, vaultKey, privateKey, passwordConflict: current.passwordHeads.length > 1, passwordHeads: passwordHeads(current), keepLoggedIn: false }; loginGeneration++; // CHANGE: a fresh login owns fresh browsing snapshots.
            const warning = await rememberSession(input.keepLoggedIn === true); // NEW
            notify(); return { ok: true, session: session(), ...(warning ? { persistenceWarning: warning } : {}) }; // CHANGE
        });
    }
    async function changePassword(input) {
        return run(async () => {
            const current = await requireSessionState(true); // CHANGE: already serialized by run.
            if (current.passwordHeads.length > 1 && !input.resolveConflict) throw new Error('Confirm that the new password resolves the conflicting changes.');
            const verified = await unlockRecord(current, input.currentPassword);
            try { if (!crypto.timingSafeEqual(verified, active.vaultKey)) throw new Error('Credential vault does not match this device.'); }
            finally { verified.fill(0); }
            const eventId = id();
            const credential = await protocol.protectPassword(active.vaultKey, input.password, active.identityId + ':' + eventId);
            await writeEvent(active.identityId, await protocol.sign({ schema: 1, id: eventId, identityId: active.identityId, kind: 'password', author: active.deviceId, parents: current.heads, credential, time: now() }, active.privateKey));
            active.passwordConflict = false; active.passwordHeads = [eventId]; // CHANGE: locally changed password keeps this authenticated device active.
            const warning = await rememberSession(active.keepLoggedIn); // NEW: preserve the prior preference with the new credential version.
            notify(); return { ok: true, session: session(), ...(warning ? { persistenceWarning: warning } : {}) }; // CHANGE
        });
    }
    /** Verify signed geography using the same historical device trust as other identity metadata. */ // NEW
    async function verifyHomeCity(record, current) { // NEW
        const data = record?.payload, device = current.records.find(item => item.payload.device?.id === data?.author)?.payload.device; // NEW
        if (data?.kind !== 'reference-city' || data.identityId !== current.identityId || !device || !cityRecord(data.city)?.cityId || !await protocol.verify(record, device.publicKey)) throw new Error('Identity home city is missing or invalid.'); // NEW
    } // NEW
    /** Include the latest signed city in pairing; ordinary subsequent changes use metadata synchronization. */ // NEW
    async function readHomeCity(current) { // NEW
        const directory = path.join(metadataRoot(current.identityId), 'reference-city'), names = await listBounded(directory), records = [], budget = { used: 0, maximum: LIMITS.replay }; // NEW
        for (const name of names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))) { const record = await json(path.join(directory, name), budget); await verifyHomeCity(record, current); records.push(record); } // NEW
        const latest = records.sort((a, b) => a.payload.time - b.payload.time || (a.payload.id < b.payload.id ? -1 : a.payload.id > b.payload.id ? 1 : 0)).at(-1); // NEW
        if (!latest) throw new Error('Identity home city is missing.'); return latest; // NEW
    } // NEW
    /** Pending request keys are protected by the OS; no existing password is exported. */
    async function createPairRequest(input = {}) {
        return run(async () => {
            await initialize();
            const requestId = id(), provisionalId = 'pending-' + requestId;
            const exchange = await protocol.keyPair('ECDH'), signer = await protocol.keyPair(), deviceId = id();
            const daemon = await transport(provisionalId), info = await daemon.getTransportIdentity();
            const payload = { schema: 1, kind: 'identity-request', requestId, device: { id: deviceId, publicKey: signer.publicKey, syncthingId: info.deviceId, sharingPublicKey: info.publicKey, name: String(input.deviceName || 'New desktop').slice(0, 80), kind: input.kind === 'android' ? 'android' : 'desktop' }, exchangeKey: exchange.publicKey, expiresAt: now() + 14 * 86400000 }; // NEW
            await atomic(path.join(root, 'requests', requestId + '.json'), { request: payload, secrets: options.protectPending(JSON.stringify({ exchange: exchange.privateKey, signer: signer.privateKey })) });
            return { ok: true, request: await protocol.sign(payload, signer.privateKey) };
        });
    }
    async function approvePairRequest(input) {
        return run(async () => {
            const current = await requireSessionState(); // CHANGE: already serialized by run.
            const request = input.request, p = request?.payload;
            if (!p || p.schema !== 1 || p.kind !== 'identity-request' || p.expiresAt <= now() || !await protocol.verify(request, p.device.publicKey)) throw new Error('Device request is invalid or expired.');
            validId(p.requestId); validId(p.device.id);
            const receiptPath = path.join(identityRoot(active.identityId), 'setups', p.requestId + '.json'); // NEW: exporting a lost setup package is resumable.
            const receipt = await json(receiptPath).catch(err => { if (err.code === 'ENOENT') return null; throw err; }); // NEW
            if (receipt) { // NEW
                if (receipt.requestHash !== await protocol.fingerprint(request)) throw new Error('Pairing request identifier was reused.'); // NEW
                await writeEvent(active.identityId, receipt.addition); // NEW: resume a crash between receipt and membership publication.
                await (await transport(active.identityId)).configureIdentityMetadata({ identityId: active.identityId, directory: metadataRoot(active.identityId), devices: (await state(active.identityId)).devices }); // NEW
                return { ok: true, setup: receipt.setup, alreadyApproved: true }; // NEW
            } // NEW
            if (current.devices.some(device => device.id === p.device.id) || current.revoked.includes(p.device.id)) throw new Error('Device already enrolled or revoked.');
            const addition = await protocol.sign({ schema: 1, id: id(), identityId: active.identityId, kind: 'add-device', author: active.deviceId, parents: current.heads, device: p.device, requestId: p.requestId, time: now() }, active.privateKey);
            const records = [...current.records, addition];
            const ephemeral = await protocol.keyPair('ECDH'), shared = await protocol.sharedKey(ephemeral.privateKey, p.exchangeKey);
            let envelope;
            try { envelope = await protocol.seal({ records, homeCity: await readHomeCity(current), license: await readLicense(current), profile: await readProfile(current) }, shared, p.requestId + ':' + p.device.id); } // CHANGE: pairing carries the signed personal profile before synchronization connects.
            finally { shared.fill(0); }
            const setup = await protocol.sign({ schema: 1, kind: 'identity-setup', requestId: p.requestId, targetDeviceId: p.device.id, identityId: active.identityId, author: active.deviceId, exchangeKey: ephemeral.publicKey, envelope, expiresAt: p.expiresAt }, active.privateKey);
            await atomic(receiptPath, { requestHash: await protocol.fingerprint(request), setup, addition }); // CHANGE: keep a public signed event for crash recovery.
            await writeEvent(active.identityId, addition);
            const next = await state(active.identityId);
            await (await transport(active.identityId)).configureIdentityMetadata({ identityId: active.identityId, directory: metadataRoot(active.identityId), devices: next.devices });
            notify(); return { ok: true, setup };
        });
    }
    async function importSetup(input) {
        return run(async () => {
            await initialize();
            if (active) throw new Error('Log out before connecting another identity.');
            const setup = input.setup, p = setup?.payload;
            if (!p || p.schema !== 1 || p.kind !== 'identity-setup') throw new Error('Unsupported setup package.');
            validId(p.requestId); validId(p.identityId);
            const existing = index.find(entry => entry.requestId === p.requestId);
            if (existing) return { ok: true, alreadyImported: true, identityId: existing.id };
            if (index.some(entry => entry.id === p.identityId)) throw new Error('This identity is already installed; setup will not overwrite it.');
            if (p.expiresAt <= now()) throw new Error('Setup package has expired.');
            const pending = await json(path.join(root, 'requests', p.requestId + '.json'));
            if (pending.request.device.id !== p.targetDeviceId) throw new Error('Setup targets another device.');
            const secrets = parseJson(options.unprotectPending(pending.secrets));
            const shared = await protocol.sharedKey(secrets.exchange, p.exchangeKey);
            let content;
            try { content = await protocol.open(p.envelope, shared, p.requestId + ':' + p.targetDeviceId); }
            finally { shared.fill(0); }
            const current = await protocol.reduceEvents(content.records, p.identityId);
            const author = current.devices.find(device => device.id === p.author);
            const target = current.devices.find(device => device.id === p.targetDeviceId);
            if (!author || !target || protocol.canonical(target.publicKey) !== protocol.canonical(pending.request.device.publicKey) || !await protocol.verify(setup, author.publicKey)) throw new Error('Setup approval is invalid.');
            await verifyHomeCity(content.homeCity, current); // NEW: the encrypted package still carries independently signed profile metadata.
            if (content.license) await verifyLicense(content.license, current); // NEW: old packages remain importable and require licensing after authentication.
            if (content.profile) await verifyProfile(content.profile, current); // NEW: older setup packages have no optional profile.
            const vaultKey = await unlockRecord(current, input.password);
            try {
                for (const record of content.records) await writeEvent(p.identityId, record);
                await atomic(path.join(metadataRoot(p.identityId), 'reference-city', validId(content.homeCity.payload.id) + '.json'), content.homeCity); // NEW
                if (content.license) await atomic(path.join(metadataRoot(p.identityId), 'licenses', validId(content.license.payload.id) + '.json'), content.license); // NEW
                if (content.profile) await atomic(path.join(metadataRoot(p.identityId), 'profiles', validId(content.profile.payload.id) + '.json'), content.profile); // NEW
                await atomic(path.join(identityRoot(p.identityId), 'device.json'), { deviceId: p.targetDeviceId, vault: await protocol.seal(secrets.signer, vaultKey, p.identityId + ':' + p.targetDeviceId) });
                await options.adoptTransport('pending-' + p.requestId, p.identityId, identityRoot(p.identityId));
                transports.delete('pending-' + p.requestId);
                const entry = { id: p.identityId, username: current.username, deviceId: p.targetDeviceId, requestId: p.requestId, genesisHash: await protocol.fingerprint(current.genesis) };
                index.push(entry); await persistIndex();
                await (await transport(p.identityId)).configureIdentityMetadata({ identityId: p.identityId, directory: metadataRoot(p.identityId), devices: current.devices });
                await fs.rm(path.join(root, 'requests', p.requestId + '.json'), { force: true });
                notify(); return { ok: true, identityId: p.identityId };
            } finally { vaultKey.fill(0); }
        });
    }
    async function removeDevice(input) {
        return run(async () => {
            const current = await requireSessionState(); // CHANGE: already serialized by run.
            if (!current.devices.some(device => device.id === input.deviceId) || current.devices.length < 2) throw new Error('Keep at least one approved device.');
            const identityId = active.identityId; // NEW: self-removal clears active credentials before any fallible transport work.
            await writeEvent(identityId, await protocol.sign({ schema: 1, id: id(), identityId, kind: 'remove-device', author: active.deviceId, parents: current.heads, deviceId: input.deviceId, time: now() }, active.privateKey)); // CHANGE
            if (input.deviceId === active.deviceId) { clearActiveSession(); notify({ reason: 'device-revoked' }); await fs.rm(rememberedPath, { force: true }); } // CHANGE: self-revocation forgets this device's remembered credential.
            await (await transport(identityId)).configureIdentityMetadata({ identityId, directory: metadataRoot(identityId), devices: (await state(identityId)).devices }); // CHANGE
            notify(); return { ok: true };
        });
    }
    /** Background refresh is serialized with login/logout and may invalidate access. */ // CHANGE
    async function refresh() {
        return run(async () => { // NEW
            await initialize(); // CHANGE
            for (const entry of index) { // CHANGE
                const current = await state(entry.id); // CHANGE
                if (active?.identityId === entry.id) { // NEW: revoke access before any transport configuration that can fail.
                    await validateActiveSession(current); // NEW
                    if (active) active.passwordConflict = current.passwordHeads.length > 1; // NEW
                } // NEW
                if (current.devices.some(device => device.id === entry.deviceId)) await (await transport(entry.id)).configureIdentityMetadata({ identityId: entry.id, directory: metadataRoot(entry.id), devices: current.devices }); // CHANGE
                else await transports.get(entry.id)?.stop(); // NEW: revocation stops an existing daemon without creating a replacement. // CHANGE
            } // CHANGE
            return session(); // CHANGE
        }); // NEW
    }
    /** Sign business records without exporting private credentials to the renderer. */ // NEW
    async function signAction(kind, value) { // NEW
        return run(async () => { // NEW: a logout cannot clear the signing key midway through an action.
            const current = await requireSessionState(); // CHANGE
            return protocol.sign({ ...value, schema: 1, id: id(), identityId: active.identityId, author: active.deviceId, kind, time: now(), identityHeads: current.heads }, active.privateKey); // NEW: callers cannot override signature context.
        }); // NEW
    }
    /** Main-process-only archive encryption shares the existing vault across paired devices. */ // NEW
    async function communityArchive(method, value, context) { // NEW
        return run(async () => { // NEW
            await requireSessionState(); // NEW
            if (typeof context !== 'string' || !context.startsWith('trellis-community-request:')) throw new Error('Invalid community archive context.'); // NEW
            if (method === 'seal') return protocol.seal(value, active.vaultKey, context); // NEW
            if (method === 'open') return protocol.open(value, active.vaultKey, context); // NEW
            throw new Error('Unsupported community archive operation.'); // NEW
        }); // NEW
    } // NEW
    /** Personal task acknowledgements travel only in this identity's metadata folder. */ // NEW
    async function taskReadState(input = {}) { // NEW
        return run(async () => { // NEW
            const current = await requireSessionState(); // NEW
            if (input.identityId !== active.identityId || input.generation !== loginGeneration) throw new Error('The active identity changed. Reopen the task board.'); // NEW
            const pendingFile=path.join(identityRoot(active.identityId),'task-read-pending.json'), pending=await json(pendingFile).catch(error => { if (error.code==='ENOENT') return {}; throw error; }); // NEW
            if (input.subject !== undefined) { validateTaskReadSubject(input.subject); if (!Number.isSafeInteger(input.through) || input.through<0) throw new Error('Invalid task acknowledgement cutoff.'); pending[input.subject]=Math.max(pending[input.subject] || 0,input.through); await atomic(pendingFile,pending); } // NEW
            const directory = path.join(metadataRoot(active.identityId), 'task-read-state'), names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }), cutoffs = {}; // NEW
            const budget = { used: 0, maximum: LIMITS.replay }; // NEW
            for (const name of names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))) { // NEW
                const record = await json(path.join(directory, name), budget), data = record?.payload, device = current.devices.find(item => item.id === data?.author); // NEW
                if (!device) continue; // NEW: a revoked device cannot introduce new read state.
                if (data?.schema !== 1 || data.kind !== 'task-read-state' || data.identityId !== active.identityId || !data.cutoffs || typeof data.cutoffs !== 'object' || !await protocol.verify(record, device.publicKey)) throw new Error('Invalid task acknowledgement metadata.'); // NEW
                for (const [subject, through] of Object.entries(data.cutoffs)) { validateTaskReadSubject(subject); if (!Number.isSafeInteger(through) || through < 0) throw new Error('Invalid task acknowledgement cutoff.'); cutoffs[subject] = Math.max(cutoffs[subject] || 0, through); } // NEW
            } // NEW
            if (Object.keys(pending).length) { // CHANGE
                for (const [subject,through] of Object.entries(pending)) { validateTaskReadSubject(subject); if (!Number.isSafeInteger(through) || through<0) throw new Error('Invalid pending task acknowledgement.'); cutoffs[subject]=Math.max(cutoffs[subject] || 0,through); } // NEW
                if (Object.keys(cutoffs).length > 20000) throw new Error('Personal task acknowledgement storage is full.'); // NEW
                const record = await protocol.sign({ schema: 1, kind: 'task-read-state', identityId: active.identityId, author: active.deviceId, cutoffs }, active.privateKey); // NEW
                await atomic(path.join(directory, active.deviceId + '.json'), record); await atomic(pendingFile,{}); notify({ taskReadStateChanged: true }); // NEW
            } // NEW
            return { identityId: active.identityId, generation: loginGeneration, cutoffs }; // NEW
        }); // NEW
    } // NEW
    function validateTaskReadSubject(subject) { // NEW
        let parts; try { parts = JSON.parse(subject); } catch (_) { throw new Error('Invalid task acknowledgement subject.'); } // NEW
        if (!Array.isArray(parts) || parts.length !== 4 || parts.slice(0, 3).some(value => typeof value !== 'string' || !value || value.length > 160) || !/^(?:[12]\d{3}|unscheduled)$/.test(String(parts[3]))) throw new Error('Invalid task acknowledgement subject.'); // NEW
    } // NEW
    /** Native preferences are device-local and never placed in synchronized metadata. */ // NEW
    async function devicePreferences(input = {}) { // NEW
        return run(async () => { // NEW
            await requireSessionState(); if (input.identityId !== active.identityId || input.generation !== loginGeneration) throw new Error('The active identity changed. Reopen preferences.'); // NEW
            const filename = path.join(identityRoot(active.identityId), 'device-preferences.json'); // CHANGE
            const stored=await json(filename).catch(error => {if (error.code==='ENOENT' || error.code==='INVALID_JSON' || error instanceof SyntaxError) return {}; throw error;}); // NEW: corrupt preferences never prevent identity readiness and are not rewritten by a read.
            const saved=stored && typeof stored==='object' && !Array.isArray(stored) ? stored : {}; // NEW // NEW
            const patch = input.patch || {}; if (input.reset === true) { delete saved.spellcheck; delete saved.localGardenProjectsFolder; await atomic(filename,saved); notify({devicePreferencesChanged:true}); } // CHANGE
            for (const [key, value] of Object.entries(patch)) { // NEW
                if (key === 'spellcheck' ? typeof value !== 'boolean' : key === 'localGardenProjectsFolder' ? typeof value !== 'string' || !path.isAbsolute(value) || value.length > 4096 : true) throw new Error('Invalid native preference.'); // NEW
                saved[key] = value; // NEW
            } // NEW
            if (Object.keys(patch).length) { await atomic(filename, saved); notify({ devicePreferencesChanged: true }); } // NEW
            const values={}; if (typeof saved.spellcheck==='boolean') values.spellcheck=saved.spellcheck; if (typeof saved.localGardenProjectsFolder==='string' && path.isAbsolute(saved.localGardenProjectsFolder) && saved.localGardenProjectsFolder.length<=4096) values.localGardenProjectsFolder=saved.localGardenProjectsFolder; return values; // CHANGE: read validation uses defaults for malformed fields.
        }); // NEW
    } // NEW
    /** Credential operations share the identity queue so logout/profile changes cannot cross a write. */ // NEW
    async function apiKeys(method, input = {}) { // NEW
        return run(async () => {
            await requireSessionState();
            if (apiKeyOwner !== active) { apiKeyOwner = active; apiKeySessionToken = id(); }
            if (!['status', 'save', 'remove'].includes(method)) throw new Error('Unsupported API key operation.');
            if (method !== 'status' && input.sessionToken !== apiKeySessionToken) throw new Error('Your profile session changed. Reopen API keys.');
            const identityId = active.identityId; // NEW: ownership never comes from renderer input.
            if (method === 'save') await apiKeyStore.save(identityId, input.provider, input.value);
            if (method === 'remove') await apiKeyStore.remove(identityId, input.provider);
            return { identityId, username: active.username, sessionToken: apiKeySessionToken, providers: await apiKeyStore.status(identityId) };
        });
    }
    /** Main-process-only city labeling credential; a queued session check precedes decryption. */ // NEW
    async function cityDataKey(expected) { // NEW
        return run(async () => { // NEW
            await requireSessionState(); // NEW
            if (expected?.identityId !== active.identityId || expected.generation !== loginGeneration) throw new Error('The active profile changed.'); // NEW
            return apiKeyStore.read(active.identityId, 'openai'); // NEW
        }); // NEW
    } // NEW
    /** Main-only crop credentials; provider names and login generation are checked before decryption. */ // NEW
    async function cropDataKey(expected, provider) { // NEW
        if (!['openai', 'fdc'].includes(provider)) throw new Error('Unsupported crop provider.'); // NEW
        return run(async () => { // NEW
            await requireSessionState(); // NEW
            if (expected?.identityId !== active.identityId || expected.generation !== loginGeneration) throw new Error('The active profile changed.'); // NEW
            return apiKeyStore.read(active.identityId, provider); // NEW
        }); // NEW
    } // NEW
    return { taskReadState, devicePreferences, getProfile, saveProfile, getStartupState, requireReadySession, acceptLicense, communityArchive, initialize, list, create, unlock, lock, session, requireSession, state, changePassword, createPairRequest, approvePairRequest, importSetup, removeDevice, refresh, transport, metadataRoot, identityRoot, signAction, apiKeys, cityDataKey, cropDataKey, onChange: listener => events.on('change', listener) }; // CHANGE
}
