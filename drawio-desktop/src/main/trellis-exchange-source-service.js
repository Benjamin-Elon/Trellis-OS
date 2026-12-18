import { sameGarden } from './trellis-garden-reference.js';
/** Main-only inventory source operations use accepted garden receipts, including durable encrypted terminal rejection. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, safeId } from './trellis-share-protocol.js'; // NEW
import { createExchangeArchive } from './trellis-exchange-archive.js'; // NEW
import { amendmentCommandIdentity } from './trellis-trade-amendment.js'; // CHANGE
import { createExchangeVault } from './trellis-exchange-vault.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw Object.assign(new Error(message), { code: 'EXCHANGE_SOURCE_INVALID' }); }; // NEW

/** Agreement and source scope come from verified registration, never an inbound packet's identity or garden selection. */ // NEW
export function createExchangeSourceService({ agreement, garden, canvas, store, transport, writeImmutable, isOnline = () => false }) { // NEW
    const scope = structuredClone(agreement), selected = structuredClone(garden), vault = createExchangeVault({ canvas, transport, writeImmutable }); // CHANGE
    const archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }); // NEW
    safeId(scope.id); requireThat(scope.gardens.some(source => source.anchor.shareId === canvas.shareId && sameGarden(source.garden, selected)), 'Register the exact agreement source garden.'); // NEW
    let queue = Promise.resolve(); // NEW
    function available() { // NEW
        if (isOnline() !== true || canvas.paused || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('The source-garden authority is unavailable.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
    } // NEW
    const lookupScope = input => ({ agreementId: scope.id, garden: selected, termsDigest: input.termsDigest, operationId: input.operationId }); // NEW
    async function authority() { available(); const value = await store.exchangeAuthority([selected], ['manage_seed_exchange']); available(); return value; } // CHANGE
    async function ensureKeys() { // NEW
        available(); const snapshot = await store.snapshot(); if (snapshot.exchangeVault) return; // NEW
        const own = await transport.endpoint(), requestHash = digest(canonical({ kind: 'source-vault', shareId: canvas.shareId, endpoint: own })); // NEW
        await store.commitExchange('exchange-source-vault-' + digest(canvas.shareId), requestHash, previous => vault.prepare(previous, [own], requestHash), available); // NEW
    } // NEW
    async function rejected(input, snapshot) { // NEW
        const id = 'source-outcome-' + digest(canonical([scope.id, input.operationId])), address = snapshot.exchangeArchiveRoot && (await archive.lookup(snapshot.exchangeArchiveRoot, id)).value; // NEW
        if (!address) return null; const head = await archive.readHead(address); requireThat(head.type === 'source-outcome' && head.id === id && sameGarden(head.garden, selected), 'The source outcome changed its accepted scope.'); // NEW
        const value = await vault.openAcceptedHead(head, address, await vault.load(snapshot)); // NEW
        requireThat(value?.version === 1 && value.kind === 'exchange-source-outcome' && value.agreementId === scope.id && value.operationId === input.operationId && value.requestHash === head.requestHash && value.state === 'rejected', 'Invalid accepted source outcome.'); // NEW
        if (value.termsDigest !== input.termsDigest) return null; // NEW
        if (input.command) requireThat(value.requestHash === digest(canonical(amendmentCommandIdentity(input.command))), 'Source operation ID was reused with different contents.'); // NEW
        const receipt = await store.acceptedReceipt(value.publicationId), submitted = receipt?.payload?.proposal?.payload?.exchangeRecord; // NEW
        const { archiveChange, ...acceptedHead } = submitted || {}; requireThat(submitted && digest(canonical(acceptedHead)) === address, 'Waiting for the accepted source rejection receipt.'); // NEW
        return { state: 'rejected', reason: value.reason, code: 'EXCHANGE_SOURCE_REJECTED', certificate: { receipt, gardenEvidence: (await authority()).evidence } }; // NEW
    } // NEW
    async function lookup(input, recover = true) { // NEW
        const negative = await rejected(input, await store.snapshot()); if (negative) return negative; // NEW
        const outcome = await store.inventoryOutcome(lookupScope(input)); // NEW
        if (outcome.state === 'pending' && outcome.maintenance && recover) { // NEW
            if (input.command) requireThat(canonical(amendmentCommandIdentity(input.command)) === canonical(amendmentCommandIdentity(outcome.maintenance)), 'Source operation ID was reused with different contents.'); // NEW
            const original = { ...input, command: outcome.maintenance }; // NEW
            try { await store.inventoryMaintenance(outcome.maintenance, input.operationId, available); } // NEW
            catch (error) { if (error.code !== 'EXCHANGE_SOURCE_REJECTED') throw error; return recordRejection(original, error); } // NEW
            return lookup(original, false); // NEW
        } // NEW
        if (outcome.state !== 'accepted') return { state: outcome.state }; // NEW
        const proposal = outcome.receipt.payload.proposal.payload; // NEW
        if (input.command) requireThat(['inventory-maintenance', 'workspace-maintenance'].includes(proposal.kind) && canonical(amendmentCommandIdentity(proposal.maintenance)) === canonical(amendmentCommandIdentity(input.command)), 'Source operation ID was reused with different contents.'); // NEW
        return { state: 'accepted', certificate: { receipt: outcome.receipt, ...(outcome.workspaceIntent ? { workspaceIntent: outcome.workspaceIntent } : {}), gardenEvidence: (await authority()).evidence } }; // NEW
    } // NEW
    /** Stage immutable encrypted rejection data, then let the existing source owner accept its archive root and exact ID. */ // NEW
    async function recordRejection(input, error) { // NEW
        await ensureKeys(); const requestHash = digest(canonical(amendmentCommandIdentity(input.command))), id = 'source-outcome-' + digest(canonical([scope.id, input.operationId])); // NEW
        const snapshot = await store.snapshot(), publicationId = 'source-rejection-' + digest(canonical([scope.id, input.operationId, snapshot.epoch, snapshot.sequence, snapshot.headHash])); // NEW
        const value = { version: 1, kind: 'exchange-source-outcome', agreementId: scope.id, termsDigest: input.termsDigest, operationId: input.operationId, publicationId, requestHash, state: 'rejected', reason: error.message, ...(error.sourcePosition ? { sourcePosition: error.sourcePosition } : {}) }; // NEW
        try { await store.commitExchange(publicationId, requestHash, async previous => { // NEW
            const completed = await store.acceptedReceipt(input.operationId); // NEW
            requireThat(!completed, 'The source command completed while rejection was being prepared.'); // NEW
            const ring = await vault.load(previous), head = { id, type: 'source-outcome', garden: selected, revision: 1, previousDigest: digest(canonical(null)), requestHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, ...await vault.sealHead(value, id, ring) }; // NEW
            const address = await archive.storeHead(head), change = await archive.prepare(previous.exchangeArchiveRoot || null, id, address); // NEW
            return { ...head, archiveChange: { ...change, archived: true } }; // NEW
        }, available); } catch (failure) { // NEW
            // A concurrent exact copy may have completed before rejection was accepted; its selected receipt wins. // NEW
            const current = await lookup(input, false); if (current.state !== 'unknown' && current.state !== 'pending') return current; throw failure; // NEW
        } // NEW
        return lookup(input); // NEW
    } // NEW
    async function inspect(input) { // NEW
        safeId(input.approvalId); const approval = await store.inventoryOutcome({ ...lookupScope(input), operationId: input.approvalId }); // NEW
        const source = await store.inventoryEvidence(selected, scope.id, input.termsDigest); // NEW: the returned accepted position must cover the selected earlier approval.
        const proposal = approval.receipt?.payload?.proposal?.payload; // NEW
        const command = approval.command || proposal?.inventory, approvalReceipt = ['inventory-command', 'workspace-command'].includes(proposal?.kind) && ['approve', 'authorize'].includes(command?.kind) ? approval.receipt : null; // CHANGE // NEW
        let pickupAddress;
        if (approvalReceipt && command.pickupRevision && command.agreementId === scope.id && command.termsDigest === input.termsDigest) {
            const outcome = await store.workspaceOutcome(proposal.workspace.scope,input.approvalId);
            requireThat(outcome?.pickupAddress && digest(canonical(outcome.intent)) === proposal.workspace.intentHash, 'The approved pickup details are unavailable.');
            pickupAddress = outcome.pickupAddress;
        }
        available(); return { ...(pickupAddress ? { pickupAddress } : {}), position: source.record.payload.position, inventoryRecord: source.record, gardenEvidence: source.gardenEvidence, approvalReceipt, ...(approval.workspaceIntent ? { workspaceIntent: approval.workspaceIntent } : {}) }; // NEW
    } // NEW
    async function operate(input) { // NEW
        available(); requireThat(['inspect', 'lookup', 'command'].includes(input.kind) && /^[a-f0-9]{64}$/.test(input.termsDigest), 'Choose an immutable agreement source operation.'); // NEW
        await authority(); // NEW: eligibility and selected coordinator ancestry precede every read and command.
        if (input.kind === 'inspect') return inspect(input); safeId(input.operationId); // NEW
        if (input.kind === 'lookup') return lookup(input); // NEW
        const command = input.command; // NEW
        requireThat(command && ['prepare', 'release', 'handover', 'amendment', 'settle'].includes(command.kind) && command.agreementId === scope.id && command.termsDigest === input.termsDigest && sameGarden(command.garden, selected), 'Only scoped internal preparation and compensation may reach a source.'); // NEW
        if (command.originAnchor !== undefined) requireThat(['release', 'settle'].includes(command.kind) && canonical(command.originAnchor) === canonical(scope.originAnchor), 'The release must use the channel’s pinned origin.'); // CHANGE
        const prior = await lookup(input); if (prior.state !== 'unknown') return prior; // NEW
        try { await store.inventoryMaintenance(command, input.operationId, available); } // NEW
        catch (error) { if (error.code !== 'EXCHANGE_SOURCE_REJECTED') throw error; return recordRejection(input, error); } // NEW
        return lookup(input); // NEW
    } // NEW
    return { authority, operate: input => { const captured = structuredClone(input), result = queue.then(() => operate(captured)); queue = result.catch(() => {}); return result; } }; // NEW
} // NEW
