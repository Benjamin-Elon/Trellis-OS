/** NEW: Events use their own project namespace over the proven signed journal archive. */
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Allocation_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Events_Core.js'; // NEW
import { applyJournalRecord, createJournalArchive, projectJournalScope, projectJournalManagers, validateJournalState, journalContent } from './trellis-journal.js'; // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW

export const eventsCore = globalThis.TrellisEventsCore; // NEW
export const eventsScope = canvas => ({ ...projectJournalScope(canvas), domain: 'events' }); // NEW
export const eventsEntryId = id => { eventsCore.id(id); eventsCore.assert(id.length <= 153, 'The activity identity is too long.'); return 'record-' + id; }; // CHANGE
export const rosterId = (activityId, occurrenceId) => 'roster-' + digest(canonical([eventsCore.id(activityId), occurrenceId ? eventsCore.id(occurrenceId) : null])); // CHANGE: tuple hashing prevents ambiguous activity/occurrence concatenations.

/** Namespacing keeps ordinary journals and their compatibility contract unchanged. */ // NEW
export function eventsJournalState(state) {
    return { journalProtocol: state.eventsProtocol ?? 1, journalRoot: state.eventsRoot || null, journalPublishedRoot: state.eventsPublishedRoot || null, journalCount: state.eventsCount || 0, journalPublishedCount: state.eventsPublishedCount || 0 };
}
export function validateEventsState(state) { // NEW
    if (['eventsProtocol', 'eventsRoot', 'eventsPublishedRoot', 'eventsCount', 'eventsPublishedCount'].some(key => state[key] !== undefined)) { eventsCore.assert(state.eventsProtocol === 1, 'Unsupported or invalid events state.'); validateJournalState({ journalProtocol: state.eventsProtocol, journalRoot: state.eventsRoot, journalPublishedRoot: state.eventsPublishedRoot, journalCount: state.eventsCount, journalPublishedCount: state.eventsPublishedCount }); } // CHANGE: partial checkpoint fields must not be treated as an empty namespace.
}
export function eventsPublicState(state) { // NEW
    const value = eventsJournalState(state);
    return { journalProtocol: 1, journalPublishedRoot: value.journalPublishedRoot, journalPublishedCount: value.journalPublishedCount };
}

/** Image indexes let the shared media pipeline replace encrypted images with public renditions. */ // NEW
export function encodeEventContent(input) {
    const value = eventsCore.normalize(input), photos = [];
    const pack = part => ({ ...part, photos: part.photos.map(photo => { photos.push(photo); return photos.length - 1; }) });
    let record = value;
    if (value.kind === 'course') record = { ...value, sessions: value.sessions.map(pack) };
    if (value.kind === 'offering') record = { ...value, outline: { ...value.outline, sessions: value.outline.sessions.map(pack) } };
    if (value.kind === 'event') record = pack(value);
    return journalContent({ title: value.kind === 'roster' || value.kind === 'availability' ? 'Participant list' : value.title, body: JSON.stringify(record), photos }, eventsJournalOptions);
}

/** Decoding validates the complete schema before records enter commands or published indexes. */ // NEW
export function decodeEventContent(content) {
    const checked = journalContent(content, eventsJournalOptions);
    let record;
    try { record = JSON.parse(checked.body); } catch (_) { throw Object.assign(new Error('This course or event record is damaged.'), { code: 'EVENTS_INVALID_RECORD' }); }
    const unpack = part => {
        eventsCore.assert(Array.isArray(part.photos), 'Invalid session image references.');
        return { ...part, photos: part.photos.map(index => { eventsCore.assert(Number.isSafeInteger(index) && checked.photos[index], 'An outline image is missing.'); return checked.photos[index]; }) };
    };
    if (record.kind === 'course') record = { ...record, sessions: record.sessions.map(unpack) };
    if (record.kind === 'offering') record = { ...record, outline: { ...record.outline, sessions: record.outline.sessions.map(unpack) } };
    if (record.kind === 'event') record = unpack(record);
    return eventsCore.normalize(record);
}

/** Only validated public activity data reaches the discovery index; roster bodies never do. */ // NEW
function publicSummary(entry) {
    const record = decodeEventContent(entry.published);
    eventsCore.assert(entry.id === eventsEntryId(record.id), 'The published activity has a different identity.'); // NEW
    eventsCore.assert(['event', 'offering', 'availability'].includes(record.kind), 'Courses and participant details cannot be published directly.');
    return { ...entry, published: { title: entry.published.title, body: JSON.stringify({ summary: eventsCore.summary(record) }), photos: [] } };
}
export const eventsJournalOptions = Object.freeze({ maxPhotos: 64, maxBody: 65536, publicSummary }); // NEW
export const createEventsArchive = input => createJournalArchive({ ...input, options: eventsJournalOptions }); // NEW

/** Signed decisions update only the events roots; they cannot overwrite the project's journal. */ // NEW
export function applyEventsRecord(previous, prepared, canvas) {
    const next = applyJournalRecord(eventsJournalState(previous), prepared, eventsScope(canvas), projectJournalManagers(previous, canvas), eventsJournalOptions);
    return { ...previous, eventsProtocol: next.journalProtocol, eventsRoot: next.journalRoot, eventsPublishedRoot: next.journalPublishedRoot, eventsCount: next.journalCount, eventsPublishedCount: next.journalPublishedCount };
}
