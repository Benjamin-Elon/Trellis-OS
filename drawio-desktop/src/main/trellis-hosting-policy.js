/** Scope-bound pilot offers. Admission is signed human intent; hosting never creates a human account. */ // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW

export const HOSTING_GRACE_MS = 14 * 86400000; // NEW
export const HOSTING_RETENTION_MS = 30 * 86400000; // NEW
export const HOSTING_HANDBACK_MS = 60000; // NEW

/** Include the original trust anchor so an identifier cannot enroll a different project or directory. */ // NEW
export function hostingScope(canvas, community = false) { // NEW
    return community ? { kind: 'community', id: canvas.id || canvas.shareId, anchor: canvas.genesisHash } : { kind: 'project', id: canvas.shareId, diagramId: canvas.diagramId, anchor: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }; // NEW
} // NEW

/** Operator-signed offers are explicitly pinned by an administrator, never trusted merely for being self-signed. */ // NEW
export function verifyHosting(hosting, scope) { // NEW
    const p = hosting?.offer?.payload, a = hosting?.acceptance?.payload; // NEW
    if (!p || p.version !== 1 || p.kind !== 'hosting-offer' || canonical(p.scope) !== canonical(scope) || !['project', 'community'].includes(scope.kind) || typeof hosting.enabled !== 'boolean' || !Number.isSafeInteger(p.revision) || p.revision < 1 || !Number.isSafeInteger(p.issuedAt) || p.issuedAt < 0 || !verifyRecord(hosting.offer, p.operatorPublicKey)) throw new Error('Invalid scope-bound hosting offer.'); // NEW
    safeId(p.serviceId); safeId(p.deviceId); safeId(scope.id); // NEW
    if (typeof p.publicKey !== 'string' || p.publicKey.length > 16384 || typeof p.operatorPublicKey !== 'string' || p.operatorPublicKey.length > 16384 || scope.kind === 'project' && (!Number.isSafeInteger(p.paidThrough) || p.paidThrough < p.issuedAt) || scope.kind === 'community' && p.paidThrough !== null || !Array.isArray(p.addresses) || p.addresses.length > 8 || p.addresses.some(address => typeof address !== 'string' || address.length > 512 || !/^tcp:\/\/[^\s]+:\d+$/.test(address))) throw new Error('Invalid hosting entitlement or transport addresses.'); // NEW
    if (a?.version !== 1 || a.kind !== 'hosting-acceptance' || a.offerHash !== digest(canonical(hosting.offer)) || a.deviceId !== p.deviceId || !verifyRecord(hosting.acceptance, p.publicKey)) throw new Error('The scoped hosted computer has not accepted this offer.'); // NEW
    if (!hosting.enabled && (!Number.isSafeInteger(hosting.disabledAt) || hosting.disabledAt < 0)) throw new Error('Disabled hosting requires its durable retention start.'); // NEW
    return p; // NEW
} // NEW

/** The service uses its current clock to fence writes; signed replicas rank against their accepted snapshot. */ // NEW
export function hostingCoverage(hosting, at) { // NEW
    if (!hosting) return { state: 'not-enrolled', accepting: false, retained: false, paidThrough: null, endsAt: null, deleteAt: null }; // NEW
    const p = hosting.offer.payload, endsAt = hosting.enabled ? p.scope.kind === 'community' ? null : p.paidThrough + HOSTING_GRACE_MS : hosting.disabledAt; // NEW
    const deleteAt = endsAt === null ? null : endsAt + HOSTING_RETENTION_MS; // NEW
    const accepting = hosting.enabled && (endsAt === null || at < endsAt), retained = deleteAt === null || at < deleteAt; // NEW
    return { state: !retained ? 'expired' : !accepting ? 'retained' : p.paidThrough !== null && at >= p.paidThrough ? 'grace' : 'active', accepting, retained, paidThrough: p.paidThrough, endsAt, deleteAt }; // NEW
} // NEW

/** Selection may be disabled independently of replication; disabling hosting ends both. */ // NEW
export function hostedCandidate(hosting, scope, at) { // NEW
    if (!hosting) return null; const p = verifyHosting(hosting, scope); // NEW
    return hostingCoverage(hosting, at).accepting ? { deviceId: p.deviceId, publicKey: p.publicKey, rank: 1, source: 'hosted', roles: ['Hosted coordinator'], serviceId: p.serviceId, addresses: p.addresses } : null; // NEW
} // NEW

/** An accepted renewal cannot replace the administrator-pinned service, worker, scope or transport. */ // NEW
export function updateHosting(previous, incoming, scope, at, renewal = false) { // NEW
    const next = structuredClone(incoming); verifyHosting(next, scope); // NEW
    if (!next.enabled && next.disabledAt !== at) throw new Error('Hosting retention must start at the accepted disable decision.'); // NEW
    if (previous) { // NEW
        const before = previous.offer.payload, after = next.offer.payload; // NEW
        if (renewal && (!previous.enabled || !next.enabled || canonical([before.serviceId, before.operatorPublicKey, before.deviceId, before.publicKey, before.addresses]) !== canonical([after.serviceId, after.operatorPublicKey, after.deviceId, after.publicKey, after.addresses]))) throw new Error('A renewal cannot change hosting authority.'); // NEW
        if (canonical(previous.offer) !== canonical(next.offer) && before.operatorPublicKey === next.offer.payload.operatorPublicKey && (after.revision <= before.revision || after.issuedAt < before.issuedAt || scope.kind === 'project' && after.paidThrough < before.paidThrough)) throw new Error('Hosting coverage regressed or diverged.'); // NEW
    } else if (renewal) throw new Error('Administrator hosting approval is required before renewal.'); // NEW
    return next; // NEW
} // NEW
