import { canonical, digest } from './trellis-share-protocol.js'; // CHANGE
const position = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }); // CHANGE

/** One wanted account serializes capacity across otherwise independent private agreements. */ // CHANGE
export async function prepareWantedCapacity({ state, requestHash, trade, want, garden, vault, archive }) { // CHANGE
    if (!want) return null; // CHANGE
    const id = 'wanted-capacity-' + digest(canonical([garden.diagramId, want.owner, want.id])); // CHANGE
    const prior = state.exchangeRecords?.[id], ring = await vault.load(state); // CHANGE
    const value = prior ? await vault.openAcceptedHead(prior, digest(canonical(prior)), ring) : { version: 1, owner: want.owner, wantId: want.id, limit: want.seeds, fulfilled: 0, active: {} }; // CHANGE
    if (value.version !== 1 || value.wantId !== want.id || value.owner !== want.owner) throw new Error('The accepted wanted capacity changed its owner or listing.'); // CHANGE
    const limit = value.limit ?? want.seeds; // CHANGE: already-accepted development heads obtain their limit from the first pinned terms they process.
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(want.seeds) || want.seeds < 1) throw new Error('Invalid accepted wanted capacity.'); // CHANGE
    if (limit !== want.seeds) throw Object.assign(new Error('The wanted quantity changed. Use a new listing for a different quantity.'), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE
    value.limit = limit; // CHANGE
    const claim = value.active[trade.id], revision = trade.amendmentWork; // CHANGE
    const matching = trade.lines.map((line, index) => ({ line, index })).filter(({ line, index }) => line.to.diagramId === want.garden.diagramId && line.to.gardenId === want.garden.gardenId && (line.to.pageId || '') === (want.garden.pageId || '') && (trade.wantedLines ? trade.wantedLines.includes(index) : line.cropRef === want.cropRef && (!want.varietyRef || line.varietyRef === want.varietyRef))); // CHANGE
    const quantity = matching.reduce((sum, { line }) => sum + line.seeds, 0); // CHANGE
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(value.fulfilled) || value.fulfilled < 0) throw new Error('The wanted quantity cannot be represented exactly.'); // CHANGE
    const amendmentQuantity = revision?.stage === 'hold' && trade.amendment ? trade.amendment.terms.lines.reduce((total, line, index) => { // CHANGE
        const original = matching.find(row => row.index === index); return original ? total + line.seeds : total; // CHANGE
    }, 0) : 0; // CHANGE
    const allocated = Math.max(quantity, amendmentQuantity); // CHANGE
    const terminal = ['completed', 'cancelled', 'closed-partial'].includes(trade.status); // CHANGE
    if (terminal && !claim) return null; // CHANGE: terminal claims become a scalar exactly once.
    const remaining = Object.entries(value.active).filter(([agreementId]) => agreementId !== trade.id).reduce((total, [, row]) => total + row.quantity, 0); // CHANGE
    if (!terminal && (!quantity || !Number.isSafeInteger(allocated) || allocated > (claim?.quantity || 0) && value.fulfilled + remaining + allocated > limit)) throw Object.assign(new Error('The request exceeds the remaining wanted quantity.'), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE
    const status = ['accepted', 'paused', 'handing-over'].includes(trade.status) ? 'accepted' : 'pending'; // CHANGE
    if (!terminal && claim?.quantity === allocated && claim?.status === status) return null; // CHANGE
    if (terminal) { // CHANGE
        value.fulfilled += matching.filter(({ index }) => trade.handovers.includes(index)).reduce((total, { line }) => total + line.seeds, 0); // CHANGE
        delete value.active[trade.id]; // CHANGE
    } else value.active[trade.id] = { quantity: allocated, status }; // CHANGE
    const head = { id, type: 'wanted-capacity', garden: prior?.garden || garden, revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition: position(state), ...await vault.sealHead(value, id, ring) }; // CHANGE
    if (state.exchangeArchiveRoot) head.archiveChange = { ...await archive.prepare(state.exchangeArchiveRoot, id, null), archived: false }; // CHANGE
    return head; // CHANGE
} // CHANGE
