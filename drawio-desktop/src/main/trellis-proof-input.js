/** Prepare bounded submitted evidence before pure reducers or decrypted domain consumers inspect it. */ // NEW
import { currentProofRepository } from './trellis-proof-repository.js'; // NEW
import { prepareGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW
import { readProjectAuthority } from './trellis-project-proof-authority.js'; // NEW
import { canonical } from './trellis-share-protocol.js'; // NEW
import { proofBudget, checkProofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // CHANGE

/** Retained signed action records declare their original authorization closure without copying source bytes. */ // NEW
export function proofInputReferences(input) { // NEW
    const pending = [input], seen = new Set(), refs = new Map(); // NEW
    while (pending.length) { // NEW
        const value = pending.pop(); if (!value || typeof value !== 'object' || seen.has(value)) continue; seen.add(value); if (seen.size > 65536) throw proofError('INPUT_LIMIT', 'Accepted proof metadata exceeds its bounded reference step.'); // NEW
        if (value.version === 1 && ['record', 'history', 'index'].includes(value.kind) && value.scope && value.hash && value.bytes) { validateProofRef(value, value.scope); refs.set(canonical(value), value); continue; } // NEW
        if (value instanceof Map) pending.push(...value.values()); else if (value instanceof Set) pending.push(...value); else for (const [key, nested] of Object.entries(value)) if (key !== 'coordinatorEndpointRef' && key !== 'projectImages') pending.push(nested); // CHANGE: optional display and contact assets are separate from the action's authorization closure.
    } return [...refs.values()]; // NEW
} // NEW

/** Preparation authenticates bytes and scoped roles only. Every domain still checks its independently pinned anchor and permissions. */ // NEW
export async function prepareProofInput(input, { repository = currentProofRepository(), canvas, previous, entries = [], budget = proofBudget() } = {}) { // NEW
    const pending = [input], seen = new Set(), objects = [], communities = new Map(entries.map(entry => [entry.id, entry])), anchors = new Map(), epochs = new Map(), authorizations = new Map(); // NEW
    const accepted = previous?.community?.bootstrap?.payload?.data?.entry; if (accepted) communities.set(accepted.id, accepted); if (canvas) anchors.set(canvas.shareId, canvas); // NEW
    for (const policy of previous?.backupConsents || []) if (policy.entry) communities.set(policy.entry.id, policy.entry); // NEW
    while (pending.length) { // NEW
        checkProofBudget(budget); const value = pending.pop(); if (!value || typeof value !== 'object' || seen.has(value)) continue; seen.add(value); // NEW
        if (seen.size > 65536) throw proofError('INPUT_LIMIT', 'Submitted proof metadata exceeds its bounded preparation step.'); // NEW
        objects.push(value); if (value.mode === 'live-trusted' && value.evidenceRoot) authorizations.set(canonical(value.evidenceRoot), value); // CHANGE: authenticate recorded summaries at their community reference boundary.
        if (value.shareId && value.diagramId && value.genesisCoordinatorPublicKey && value.shareId !== canvas?.shareId && !anchors.get(value.shareId)?.genesisCoordinatorPublicKey) anchors.set(value.shareId, value); // NEW: explicit source anchors take precedence over a current-key display descriptor.
        if (value.id && value.genesisHash && value.genesis?.payload?.communityId === value.id && !communities.has(value.id)) communities.set(value.id, value); // NEW
        if (value.payload?.kind === 'garden-evidence') { const descriptor = value.payload.descriptor; if (descriptor && !anchors.has(descriptor.shareId)) anchors.set(descriptor.shareId, descriptor); } // NEW
        if (value.payload?.kind === 'receipt' && value.payload.epoch) { const key = value.payload.shareId, selected = epochs.get(key) || new Set(); selected.add(value.payload.epoch); if (selected.size > 100) throw proofError('INPUT_LIMIT', 'Too many historical source positions in one operation.'); epochs.set(key, selected); } // NEW
        if (value instanceof Map) pending.push(...value.values()); else if (value instanceof Set) pending.push(...value); else pending.push(...Object.values(value)); // NEW
    } // NEW
    const completed = new Set(); // NEW
    for (const value of objects) if (value.payload?.kind === 'garden-evidence') { // NEW
        const anchor = anchors.get(value.payload.descriptor.shareId); await prepareGardenEvidence(value, anchor, { repository, budget, requiredEpochs: [...(epochs.get(anchor.shareId) || [])] }); completed.add(canonical(value.payload.coordination)); // NEW
    } // NEW
    for (const value of objects) if (value.version === 2 && value.ref?.scope?.kind === 'project' && !completed.has(canonical(value))) { // NEW
        const anchor = anchors.get(value.ref.scope.id); if (!anchor) throw proofError('PROOF_PENDING', 'The submitted source requires its pinned project anchor.'); // NEW
        await readProjectAuthority(value, anchor, { repository, budget, requiredEpochs: [...(epochs.get(anchor.shareId) || [])] }); completed.add(canonical(value)); // NEW
    } // NEW
    for (const value of objects) if (value.kind === 'record' && value.scope?.kind === 'community') { // NEW
        const key = canonical(value); if (completed.has(key)) continue; const entry = communities.get(value.scope.id); // NEW
        if (!entry) throw proofError('PROOF_PENDING', 'The submitted source requires its pinned community anchor.'); await readCommunityProof(value, entry, { repository, budget, authorization: authorizations.get(key) }); completed.add(key); // NEW
    } // NEW
} // NEW
