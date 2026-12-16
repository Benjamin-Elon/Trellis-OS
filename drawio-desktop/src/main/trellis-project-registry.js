/** Local project index and immutable registration generations. Signed project data is never copied here. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { readJson, readBounded, parseJson, LIMITS, fail } from './trellis-input-policy.js'; // NEW

export const REGISTRY_VERSION = 1; // NEW
/** @typedef {{shareId?: string, diagramId?: string, folderPath?: string, diagramPath?: string, filename?: string, label?: string, projectRetired?: string, localRemoved?: boolean, registrationRef: string, quarantined?: boolean}} ProjectIndexEntry The indexFields projection is the complete persisted descriptor contract. */ // NEW
/** @typedef {{version: number, entries: ProjectIndexEntry[]}} ProjectIndex Compact local descriptors and registration references. */ // NEW
/** @typedef {{version: number, registration: {shareId: string, diagramId: string, members?: object[], coordinatorAncestry?: object[], coordinatorHistory?: object[]}}} ProjectRegistration The registrationFields projection defines durable operational state; verified runtime policies are excluded. */ // NEW
const indexFields = Object.freeze([ // NEW
    'shareId', 'diagramId', 'contractRevision', 'protocolVersion', 'projectFormat', 'replacesShareId', // NEW
    'folderId', 'folderPath', 'diagramPath', 'filename', 'label', 'projectName', 'previousFilenames', // NEW
    'filenamePending', 'namingEnabled', 'namingSuffix', 'namingDisplayName', 'namingError', // NEW
    'localDeviceId', 'coordinatorDeviceId', 'joinInviteId', 'paused', 'pending', 'revoked', 'rejoined', 'localRemoved', // NEW
    'projectRetired', 'projectFenced', 'retirementComplete', 'retirementReason' // NEW
]); // NEW
const registrationFields = Object.freeze([...indexFields, // NEW
    'createdAt', 'coordinatorPublicKey', 'genesisCoordinatorPublicKey', 'coordinatorEpoch', // NEW
    'coordinatorAncestryRef', 'pendingAuthority', 'genesisCoordinatorDeviceId', 'coordinatorAncestry', 'coordinatorHistory', 'members', 'retiredMembers', 'bootstrapMembers', 'membershipVersion', // NEW
    'hostedOnly', 'hostedScope', 'hostingOffer', 'pendingRevocations',
    'joinInvite', 'joinMembershipVersion', 'backupOnly', 'backupEntry', 'backupApproval', 'backupConsent', 'backupDeclined', 'backupDetached', // NEW
    'communityGrantId', 'pendingGrantWorker', 'departureCommits', 'departureRequestId', 'pendingDeparture', 'retiredInviteIds' // NEW
]); // NEW
const referencePattern = /^[a-f0-9]{64}\.json$/; // NEW
const hash = text => crypto.createHash('sha256').update(text).digest('hex'); // NEW
const project = (value, fields) => Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]])); // NEW
/** Only the public invitation identifier belongs in a pending row; the invitation itself remains operational data. */ // NEW
const compact = value => project({ ...value, joinInviteId: value.joinInvite?.inviteId || value.joinInviteId }, indexFields); // NEW

/** Validate the exact serialized bytes before either allocating a generation or replacing the index. */ // NEW
function encode(value, maximum) { // NEW
    const text = JSON.stringify(value); // NEW
    parseJson(text, maximum); // NEW
    return text; // NEW
} // NEW

export function createProjectRegistry({ profile, writeAtomic, onRead = () => {} }) { // NEW
    const indexPath = path.join(profile, 'canvases.json'), recordsPath = path.join(profile, 'project-registrations'); // NEW
    const states = new WeakMap(), runtimePolicies = new WeakMap(); // NEW
    let queue = Promise.resolve(), committed = new Set(), committedText; // NEW

    /** Preserve the existing canvas interface while keeping verified policies in process-local storage. */ // NEW
    function runtime(canvas) { // NEW
        const descriptor = Object.getOwnPropertyDescriptor(canvas, 'backupConsents'); // NEW
        if (!descriptor?.get) { // NEW
            if (descriptor?.value !== undefined) runtimePolicies.set(canvas, descriptor.value); // NEW
            Object.defineProperty(canvas, 'backupConsents', { configurable: true, enumerable: false, get: () => runtimePolicies.get(canvas), set: value => runtimePolicies.set(canvas, value) }); // NEW
        } // NEW
        return canvas; // NEW
    } // NEW

    async function load() { // NEW
        onRead('index'); // NEW
        const saved = await readJson(indexPath).catch(error => { if (error.code === 'ENOENT') return { version: REGISTRY_VERSION, entries: [] }; throw error; }); // NEW
        if (Array.isArray(saved)) { // NEW: bounded legacy reads remain supported; oversized profiles require an explicit reset, not automatic repair.
            if (saved.length > LIMITS.records) fail('REPLAY_LIMIT', 'Sharing registry exceeds its record limit.'); // NEW
            return saved.map(value => { // NEW
                const canvas = value && typeof value === 'object' && !Array.isArray(value) ? value : { invalidRegistration: value }; // NEW
                states.set(canvas, { loaded: true, legacy: true, original: structuredClone(value) }); // NEW
                return runtime(canvas); // NEW
            }); // NEW
        } // NEW
        if (saved?.version !== REGISTRY_VERSION || !Array.isArray(saved.entries)) throw new Error('Invalid sharing registry.'); // NEW
        if (saved.entries.length > LIMITS.records) fail('REPLAY_LIMIT', 'Sharing registry exceeds its record limit.'); // NEW
        const seen = new Set(); // NEW
        const canvases = saved.entries.map(entry => { // NEW
            if (!entry || typeof entry !== 'object' || !referencePattern.test(entry.registrationRef)) throw new Error('Invalid sharing registration reference.'); // NEW
            seen.add(entry.registrationRef); // NEW
            const canvas = project(entry, indexFields); // NEW
            states.set(canvas, { loaded: false, reference: entry.registrationRef, descriptor: structuredClone(canvas), quarantined: entry.quarantined === true }); // NEW
            Object.defineProperty(canvas, 'members', { value: [], writable: true, configurable: true }); // NEW: inert until an operational read hydrates accepted registration metadata.
            return runtime(canvas); // NEW
        }); // NEW
        committed = seen; committedText = JSON.stringify(saved); // NEW
        return canvases; // NEW
    } // NEW

    /** Hydration is separate from listing. A failed record never invalidates the shared index. */ // NEW
    async function hydrate(canvas, budget = null) { // NEW
        const state = states.get(canvas); // NEW
        if (!state || state.loaded) return runtime(canvas); // NEW
        if (state.error) throw state.error; // NEW
        state.task ||= (async () => { // NEW
            try { // NEW
                onRead('registration'); // NEW
                const text = await readBounded(path.join(recordsPath, state.reference), LIMITS.record, 'utf8', budget); // NEW
                if (hash(text) + '.json' !== state.reference) throw new Error('Sharing registration integrity check failed.'); // NEW
                const saved = parseJson(text, LIMITS.record); // NEW
                if (saved?.version !== REGISTRY_VERSION || !saved.registration || typeof saved.registration !== 'object') throw new Error('Invalid sharing registration.'); // NEW
                if (!state.quarantined && JSON.stringify(compact(saved.registration)) !== JSON.stringify(state.descriptor)) throw new Error('Sharing registration does not match its index.'); // NEW
                if (Object.hasOwn(saved.registration, 'members')) Object.defineProperty(canvas, 'members', { value: saved.registration.members, enumerable: true, writable: true, configurable: true }); // NEW: hydrated records preserve ordinary spread/clone semantics.
                Object.assign(canvas, saved.registration, state.descriptor); // NEW
                state.loaded = true; // NEW
                return runtime(canvas); // NEW
            } catch (error) { state.error = error; throw error; } // NEW
        })(); // NEW
        return state.task; // NEW
    } // NEW

    /** Availability checks inspect only the referenced file's metadata, never its proof or registration payload. */ // NEW
    async function unavailable(canvas) { // NEW
        const state = states.get(canvas); // NEW
        if (!state || state.loaded) return ''; // NEW
        if (state.error) return 'Project registration could not be loaded: ' + state.error.message; // NEW
        try { // NEW
            const stat = await fs.lstat(path.join(recordsPath, state.reference)); // NEW
            if (!stat.isFile() || stat.size > LIMITS.record) return 'Project registration is unavailable or exceeds its input limit.'; // NEW
            return ''; // NEW
        } catch (error) { return 'Project registration could not be loaded: ' + error.code; } // NEW
    } // NEW

    /** Collect only owned, unreferenced immutable generations after a committed write; listing never mutates disk. */ // NEW
    async function collect(references) { // NEW
        const directory = await fs.opendir(recordsPath); // NEW
        let observed = 0; // NEW
        for await (const entry of directory) { // NEW
            if (++observed > LIMITS.records * 2) break; // NEW: cleanup is bounded and can continue on a later mutation.
            if (entry.isFile() && referencePattern.test(entry.name) && !references.has(entry.name)) await fs.rm(path.join(recordsPath, entry.name), { force: true }).catch(() => {}); // NEW
        } // NEW
    } // NEW

    /** Snapshot synchronously so queued persistence cannot serialize a later, unrelated mutation. */ // NEW
    function save(canvases, quarantined = new Set()) { // NEW
        let prepared; // NEW
        try { // NEW
            if (canvases.length > LIMITS.records) fail('REPLAY_LIMIT', 'Sharing registry exceeds its record limit.'); // NEW
            prepared = canvases.map(canvas => { // NEW
                const state = states.get(canvas), quarantine = quarantined.has(canvas) || state?.quarantined; // NEW
                if (state && !state.loaded) return { canvas, entry: structuredClone({ ...state.descriptor, registrationRef: state.reference, ...(quarantine ? { quarantined: true } : {}) }) }; // NEW
                const terminal = canvas.projectRetired === 'purged' && canvas.retirementComplete === 'purged'; // NEW
                const registration = quarantine && state && Object.hasOwn(state, 'original') ? state.original : terminal ? compact(canvas) : project(canvas, registrationFields); // NEW
                const text = encode({ version: REGISTRY_VERSION, registration }, LIMITS.record), reference = hash(text) + '.json'; // NEW
                const entry = structuredClone({ ...compact(canvas), registrationRef: reference, ...(quarantine ? { quarantined: true } : {}) }); // NEW
                return { canvas, entry, text }; // NEW
            }); // NEW
            if (prepared.reduce((bytes, item) => bytes + Buffer.byteLength(item.text || ''), 0) > LIMITS.replay) fail('REPLAY_LIMIT', 'Sharing registrations exceed their combined byte limit.'); // NEW
            encode({ version: REGISTRY_VERSION, entries: prepared.map(item => item.entry) }, LIMITS.metadata); // NEW
        } catch (error) { return Promise.reject(error); } // NEW
        const task = queue.then(async () => { // NEW
            const next = new Set(prepared.map(item => item.entry.registrationRef)), indexText = JSON.stringify({ version: REGISTRY_VERSION, entries: prepared.map(item => item.entry) }); // NEW
            for (const item of prepared) if (item.text && !committed.has(item.entry.registrationRef)) await writeAtomic(path.join(recordsPath, item.entry.registrationRef), item.text); // NEW: content-addressed generations are immutable and unchanged projects need no writes.
            const changed = indexText !== committedText; // NEW
            if (changed) await writeAtomic(indexPath, indexText); // NEW
            committedText = indexText; // NEW
            const previous = committed; committed = next; // NEW
            for (const item of prepared) { // NEW
                const old = states.get(item.canvas) || {}; // NEW
                states.set(item.canvas, { ...old, reference: item.entry.registrationRef, descriptor: project(item.entry, indexFields), loaded: !!item.text || old.loaded, quarantined: item.entry.quarantined === true, legacy: false }); // NEW
            } // NEW
            await Promise.allSettled([...previous].filter(reference => !next.has(reference)).map(reference => fs.rm(path.join(recordsPath, reference), { force: true }))); // NEW: only superseded committed generations are eligible for removal.
            if (changed) await collect(next).catch(() => {}); // NEW: interrupted pre-index writes cannot accumulate indefinitely after successful mutations.
        }); // NEW
        queue = task.catch(() => {}); // NEW
        return task; // NEW
    } // NEW

    return { load, hydrate, unavailable, save, runtime, loaded: canvas => states.get(canvas)?.loaded !== false, quarantined: canvas => states.get(canvas)?.quarantined === true }; // NEW
} // NEW
