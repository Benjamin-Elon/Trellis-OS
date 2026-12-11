/** Resolve only declared community facts, under caller-supplied pinned authority and owner access. */ // NEW
import { canonical, digest, SYNC_PROTOCOL, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { verifyCommunityIdentity } from './trellis-community-membership.js'; // NEW
import { verifyGardenEvidence, prepareGardenEvidence, cloneGardenEvidence } from './trellis-community-protocol.js'; // CHANGE
import { verifyCommunityProofRole } from './trellis-community-proof-authority.js'; // NEW
import { verifyCommunitySelection } from './trellis-community-proof-index.js'; // NEW
import { verifyCommunityProofAuthorization } from './trellis-community-proof-authorization.js'; // NEW
import { currentProofRepository, cacheCommunityProof } from './trellis-proof-repository.js'; // NEW
import { proofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // NEW
import { hostedCandidate, hostingScope } from './trellis-hosting-policy.js'; // NEW

const nativeViews = new WeakMap(); // NEW
export function verifiedCommunityView(view, entry) { if (nativeViews.get(view) !== canonical([entry.id, entry.genesisHash])) throw proofError('PROOF_SCOPE', 'Community facts have no native verification handle for this anchor.'); return view; } // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW
/** Returned facts authenticate data; domain owners still enforce their operation's permissions and source signatures. */ // NEW
export async function readCommunityProof(ref, entry, { repository = currentProofRepository(), verifyRole = verifyCommunityProofRole, budget = proofBudget(), requiredEpochs = [], maximumSteps = 32, roleOnly = false, authorization } = {}) { // CHANGE
    const scope = { kind: 'community', id: entry.id }; validateProofRef(ref, scope); // NEW
    const founder = entry.genesis?.payload?.data; if (founder?.evidence?.payload?.coordination?.version === 2) await prepareGardenEvidence(founder.evidence, founder.anchor, { repository, budget, maximumSteps }); // NEW
    if (ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Expected a community evidence selection.'); // NEW
    const manifest = await repository.readRecord(ref, budget), value = manifest.value, head = value?.head, h = head?.payload; // NEW
    if (value?.version !== 1 || value.kind !== 'community-evidence-selection' || value.genesisHash !== entry.genesisHash || h?.schema !== SYNC_PROTOCOL.community || h.kind !== 'community-head' || h.communityId !== entry.id || !Array.isArray(value.requests) || value.requests.length > 100 || !same(h.proofRef, value.snapshotRef)) throw proofError('INVALID_PROOF', 'Invalid community proof manifest or head binding.'); // NEW
    if (Object.keys(value).some(key => !['version', 'kind', 'genesisHash', 'head', 'snapshotRef', 'requests', 'ancestryRef'].includes(key))) throw proofError('INVALID_PROOF', 'Unexpected community proof manifest fields.'); // NEW
    const position = { epoch: h.epoch, sequence: h.sequence, hash: h.hash }; // NEW
    if (!Number.isSafeInteger(position.sequence) || position.sequence < 0 || !/^[a-f0-9]{64}$/.test(position.hash)) throw proofError('INVALID_PROOF', 'Invalid community proof position.'); // NEW
    const role = await verifyRole(entry, position, { manifest: value, repository, budget, readProof: readCommunityProof, requiredEpochs, maximumSteps }); // CHANGE
    if (!same(role.scope, scope) || role.deviceId !== h.deviceId || role.epoch !== h.epoch || !verifyRecord(head, role.publicKey)) throw proofError('INVALID_PROOF', 'Community head signer lacks pinned authority.'); // NEW
    validateProofRef(value.snapshotRef, scope); const snapshot = await repository.readRecord(value.snapshotRef, budget), p = snapshot.value?.payload; // NEW
    if (snapshot.dependencies.length) throw proofError('INVALID_PROOF', 'A selected snapshot cannot import unrequested evidence dependencies.'); // NEW
    if (p?.schema !== SYNC_PROTOCOL.community || p.kind !== 'community-state-proof' || p.communityId !== entry.id || p.deviceId !== role.deviceId || p.epoch !== position.epoch || p.sequence !== position.sequence || p.hash !== position.hash || p.checkpointId !== h.checkpointId || p.genesisHash !== entry.genesisHash || !verifyRecord(snapshot.value, role.publicKey)) throw proofError('INVALID_PROOF', 'Community snapshot differs from its signed head.'); // NEW
    if (p.state?.version !== 1 || !same(p.state.scope, scope) || p.state.metadata?.community?.id !== entry.id) throw proofError('INVALID_PROOF', 'Invalid compact community state.'); // NEW
    if (!same(p.ancestryRef || null, value.ancestryRef || null)) throw proofError('PROOF_CONTRADICTION', 'Succession evidence differs from the signed snapshot.'); // NEW
    if (roleOnly) return Object.freeze({ ref, head, snapshot: snapshot.value, position, role }); // NEW: establishing authority never prepares unrelated selected garden sources or a reducer handle.
    if (authorization && repository.verification) { const audit = await repository.verification.load({ kind: 'community-proof-audit', scope: repository.scope, authorizationHash: digest(canonical(authorization)) }); if (audit?.status === 'invalid') throw proofError('PROOF_CONTRADICTION', 'Independent audit rejected this recorded authorization; affected use remains blocked.'); } // NEW: preserve accepted history and diagnostic evidence while fencing contradictory reuse.
    if (authorization) verifyCommunityProofAuthorization(authorization, ref, entry, authorization.intent, { position, role }); // NEW: only a role-authenticated recorded summary can defer non-role source verification.
    const facts = [], declared = new Set(manifest.dependencies.map(dependency => canonical(dependency))), required = new Set([canonical(value.snapshotRef)]); // CHANGE
    if (declared.size !== manifest.dependencies.length) throw proofError('INVALID_PROOF', 'Duplicate retained community proof dependencies.'); // NEW
    if (!declared.has(canonical(value.snapshotRef))) throw proofError('INVALID_PROOF', 'Snapshot is not declared as a retained dependency.'); // NEW
    if (value.ancestryRef) { validateProofRef(value.ancestryRef, scope); required.add(canonical(value.ancestryRef)); if (!declared.has(canonical(value.ancestryRef))) throw proofError('INVALID_PROOF', 'Succession evidence is not retained for independent audit.'); } // CHANGE
    for (const request of value.requests) { // NEW
        if (!request || typeof request.field !== 'string' || typeof request.key !== 'string' || !Array.isArray(request.nodes) || request.nodes.length > 65 || Object.keys(request).some(key => !['field', 'key', 'ref', 'nodes'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid community fact request.'); // NEW
        const nodes = []; // NEW
        for (const node of request.nodes) { // NEW
            validateProofRef(node, scope); if (node.kind !== 'index' || !declared.has(canonical(node))) throw proofError('INVALID_PROOF', 'Index path is not a declared retained dependency.'); // NEW
            required.add(canonical(node)); // NEW
            nodes.push(JSON.parse((await repository.readBytes(node, budget)).toString('utf8'))); // NEW
        } // NEW
        let record = null; // NEW
        if (request.ref !== null) { validateProofRef(request.ref, scope); required.add(canonical(request.ref)); if (!declared.has(canonical(request.ref))) throw proofError('INVALID_PROOF', 'Fact is not a declared retained dependency.'); record = await repository.readRecord(request.ref, budget); } // CHANGE
        facts.push({ field: request.field, key: request.key, ref: request.ref, record, nodes }); // NEW
    } // NEW
    const requiredOrigins = [], sources = new Map(), roleSources = new Set(); // NEW
    if (founder?.evidence?.payload?.coordination?.version === 2) sources.set(canonical(founder.evidence.payload.coordination.ref), { ref: founder.evidence.payload.coordination.ref, record: founder.evidence, anchor: founder.anchor }); // NEW
    for (const fact of facts) if (fact.field === 'coordinatorCandidates' && fact.record) { // NEW
        const candidate = fact.record.value.value, source = facts.find(selected => selected.field === 'evidence' && selected.key === candidate.witness?.evidenceKey)?.record?.value?.value; // NEW
        if (source?.payload?.coordination?.version === 2) sources.set(canonical(source.payload.coordination.ref), { ref: source.payload.coordination.ref, record: source, anchor: candidate.witness.anchor }); // NEW
    } // NEW
    for (const key of sources.keys()) roleSources.add(key); // NEW: founder and succession candidate witnesses always remain independently verified.
    for (const fact of facts) if (fact.field === 'gardens' && fact.record) { // NEW
        const garden = fact.record.value.value, source = facts.find(selected => selected.field === 'evidence' && selected.key === garden.anchor.shareId)?.record?.value?.value; // NEW
        if (source?.payload?.coordination?.version === 2) sources.set(canonical(source.payload.coordination.ref), { ref: source.payload.coordination.ref, record: source, anchor: garden.anchor }); // NEW
    } // NEW
    for (const fact of facts) if (fact.field === 'evidence' && fact.record) { // NEW
        const record = fact.record.value.value, descriptor = record?.payload?.descriptor; if (record?.payload?.coordination?.version !== 2) continue; // NEW
        const admitted = facts.find(selected => ['gardens', 'detachments'].includes(selected.field) && selected.record?.value?.value?.anchor?.shareId === descriptor.shareId)?.record?.value?.value; // CHANGE // NEW
        const anchor = admitted?.anchor || (founder?.anchor?.shareId === descriptor.shareId ? founder.anchor : descriptor); // NEW
        sources.set(canonical(record.payload.coordination.ref), { ref: record.payload.coordination.ref, record, anchor }); // NEW: retained detached evidence remains an explicit source, even when its current admission is provably absent.
    } // NEW
    for (const source of sources.values()) { required.add(canonical(source.ref)); if (!declared.has(canonical(source.ref))) throw proofError('INVALID_PROOF', 'Selected source authority was not retained for audit.'); if (authorization?.mode !== 'live-trusted' || roleSources.has(canonical(source.ref))) await prepareGardenEvidence(source.record, source.anchor, { repository, budget, maximumSteps }); requiredOrigins.push(source.ref); const approval = source.record.payload.backupApproval?.payload?.projectAuthority?.ref; if (approval) { validateProofRef(approval, source.ref.scope); required.add(canonical(approval)); if (!declared.has(canonical(approval))) throw proofError('INVALID_PROOF', 'Original automatic approval authority was not retained.'); requiredOrigins.push(approval); } } // NEW
    if (required.size !== declared.size || [...declared].some(ref => !required.has(ref))) throw proofError('INVALID_PROOF', 'Community selection retained unrelated dependencies.'); // CHANGE
    const selected = verifyCommunitySelection(p.state, { version: 1, snapshotHash: digest(canonical(p.state)), facts }); // NEW
    const verified = Object.freeze({ ref, head, snapshot: snapshot.value, position, role, facts: selected, requiredOrigins, // CHANGE
        require(field, key) { const fact = selected.get(field, key); if (fact.status !== 'present') throw proofError('PROOF_ABSENT', 'The required community fact is provably absent.'); return field === 'evidence' ? cloneGardenEvidence(facts.find(source => source.field === field && source.key === key).record.value.value) : fact.value; }, // CHANGE
        has(field, key) { return selected.get(field, key).status === 'present'; }, // NEW
        garden(shareId, diagramId) { // NEW
            const alias = selected.get('gardenShares', shareId); if (alias.status === 'absent') return null; // NEW
            if (diagramId && alias.value !== diagramId) throw proofError('PROOF_SCOPE', 'Garden fact belongs to a different diagram.'); // NEW
            const garden = selected.get('gardens', alias.value); // NEW
            if (garden.status !== 'present' || garden.value.anchor.shareId !== shareId || garden.value.anchor.diagramId !== alias.value) throw proofError('PROOF_CONTRADICTION', 'Garden admission contradicts its authenticated sharing identity.'); // NEW
            return garden.value; // NEW
        }, // NEW
        candidate(deviceId) { // NEW
            const found = selected.get('coordinatorCandidates', deviceId); if (found.status === 'absent') return null; // NEW
            const candidate = found.value; // NEW
            if (candidate.source === 'hosted') { // NEW
                const expected = hostedCandidate(p.state.metadata.coordination?.hosting, hostingScope(entry, true), p.state.metadata.coordination?.at || 0); // NEW
                if (!p.state.metadata.coordination?.policy.hosted || !expected || candidate.deviceId !== expected.deviceId || candidate.publicKey !== expected.publicKey || candidate.rank !== 1) throw proofError('PROOF_CONTRADICTION', 'Hosted coordinator differs from accepted directory authorization.'); // NEW
                return candidate; // NEW
            } // NEW
            if (candidate.deviceId !== deviceId || candidate.rank !== 4 || selected.get('members', candidate.userId).status !== 'present' || selected.get('administrators', candidate.userId).status !== 'present') throw proofError('PROOF_CONTRADICTION', 'Coordinator eligibility contradicts accepted membership.'); // NEW
            if (candidate.witness?.membershipIdentityId) { // NEW
                const source = selected.get('explicitMembers', candidate.witness.membershipIdentityId), binding = source.status === 'present' && verifyCommunityIdentity(source.value); // NEW
                if (!binding || binding.identityId !== candidate.userId || !binding.devices.some(device => device.deviceId === deviceId && device.publicKey === candidate.publicKey)) throw proofError('PROOF_CONTRADICTION', 'Coordinator identity does not match its explicit membership.'); // NEW
                return candidate; // NEW
            } // NEW
            const source = selected.get('evidence', candidate.witness?.evidenceKey); // NEW
            if (source.status !== 'present') throw proofError('PROOF_CONTRADICTION', 'Coordinator eligibility has no retained source proof.'); // NEW
            const original = facts.find(fact => fact.field === 'evidence' && fact.key === candidate.witness.evidenceKey)?.record?.value?.value, garden = verifyGardenEvidence(original, candidate.witness.anchor), admitted = selected.get('gardens', candidate.witness.anchor.diagramId); // CHANGE
            if (admitted.status !== 'present' || !same(admitted.value.anchor, candidate.witness.anchor) || garden.binding?.communityId !== entry.id || garden.binding.generation !== admitted.value.bindingGeneration) throw proofError('PROOF_CONTRADICTION', 'Coordinator source is outside its current admitted binding.'); // NEW // CHANGE
            if (!garden.members.some(member => member.identityId === candidate.userId && member.devices.some(device => device.deviceId === deviceId && device.publicKey === candidate.publicKey))) throw proofError('PROOF_CONTRADICTION', 'Coordinator identity does not match its source signature.'); // NEW
            return { deviceId, userId: candidate.userId, publicKey: candidate.publicKey, rank: candidate.rank, ...(candidate.successionOrder === undefined ? {} : { source: candidate.source, successionOrder: candidate.successionOrder }) }; // CHANGE
        } // NEW
    }); // NEW
    nativeViews.set(verified, canonical([entry.id, entry.genesisHash])); cacheCommunityProof(repository, ref, entry, verified); return verified; // NEW
} // NEW
