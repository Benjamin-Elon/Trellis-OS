/** Service/UI fixtures use explicit identity storage; real signatures and pairing are tested separately. */ // NEW
import { journalReadRanges } from '../../src/main/trellis-journal-read-state.js'; // NEW
import { journalScopeKey } from '../../src/main/trellis-journal.js'; // NEW
export function journalReadMemory() { // NEW
    const states = new Map(); // NEW
    return { async update(captured, scope, { baseline, ordinals = [], ranges = [] } = {}) { // NEW
        const key = captured.identityId + ':' + journalScopeKey(scope); let state = states.get(key); // NEW
        if (!state && baseline !== undefined) state = { baseline, ranges: [] }; // NEW
        if (!state) return null; // NEW
        state = { baseline: state.baseline, ranges: journalReadRanges([...state.ranges, ...ranges, ...ordinals.map(ordinal => [ordinal, ordinal])]) }; states.set(key, state); return state; // NEW
    } }; // NEW
} // NEW
