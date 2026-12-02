/** Real signed hosting offers shared by authorization, persistence and native pilot tests. */ // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, signRecord } from '../../src/main/trellis-share-protocol.js'; // NEW
export function hostingKeys() { const pair = crypto.generateKeyPairSync('ed25519'); return { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }; } // NEW
export function hostingFixture(scope, { at = Date.UTC(2026, 11, 1), paidThrough = at + 86400000, revision = 1, operator = hostingKeys(), worker = hostingKeys(), deviceId = 'hosted-worker' } = {}) { // NEW
    const offer = signRecord({ version: 1, kind: 'hosting-offer', scope, serviceId: 'pilot', operatorPublicKey: operator.publicKey, deviceId, publicKey: worker.publicKey, addresses: [], issuedAt: at, revision, paidThrough: scope.kind === 'community' ? null : paidThrough }, operator.privateKey); // NEW
    const hosting = { enabled: true, offer, acceptance: signRecord({ version: 1, kind: 'hosting-acceptance', deviceId, offerHash: digest(canonical(offer)) }, worker.privateKey) }; // NEW
    return { hosting, operator, worker }; // NEW
} // NEW
