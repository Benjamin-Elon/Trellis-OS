/** Private verifier progress is device-authenticated and never published with project evidence. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { proofError } from './trellis-proof-store.js'; // NEW

/** The existing owner serializes these writes; progress cannot appoint a role without its pinned cache key. */ // NEW
export function createProofVerificationCache({ directory, keys, writeAtomic, assertActive = () => {}, sign = payload => signRecord(payload, keys.privateKey) }) { // CHANGE
    const filename = key => path.join(directory, digest(canonical(key)) + '.json'); // NEW
    return Object.freeze({ // NEW
        async load(key) { // NEW
            assertActive(); // NEW
            let record; try { record = await readJson(filename(key), LIMITS.metadata); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } // NEW
            assertActive(); // NEW
            const p = record?.payload; // NEW
            if (p?.version !== 1 || p.kind !== 'proof-verification-progress' || canonical(p.key) !== canonical(key) || !verifyRecord(record, keys.publicKey)) throw proofError('INVALID_PROOF', 'Private proof verification progress failed authentication.'); // NEW
            return p.value; // NEW
        }, // NEW
        async save(key, value) { // NEW
            assertActive(); // NEW
            const record = await sign({ version: 1, kind: 'proof-verification-progress', key, value }); // CHANGE: transports may retain their signing key behind the existing native signing interface. // NEW
            if (Buffer.byteLength(canonical(record)) > LIMITS.metadata) throw proofError('INPUT_LIMIT', 'Proof verification progress exceeds its byte limit.'); // NEW
            await writeAtomic(filename(key), JSON.stringify(record), { beforeCommit: assertActive }); assertActive(); // CHANGE: canceled owners cannot recreate verifier state after retirement.
        } // NEW
    }); // NEW
} // NEW
