/** NEW: Shared, deterministic course/event validation; authority and persistence remain native. */
(function (root) {
    'use strict';
    const categories = Object.freeze(['course', 'workshop', 'talk', 'tour', 'open-day', 'working-bee', 'other']); // NEW
    const clone = value => JSON.parse(JSON.stringify(value)); // NEW
    const allocation = () => root.TrellisAllocationCore; // NEW
    function assert(condition, message) { if (!condition) throw Object.assign(new Error(message), { code: 'EVENTS_VALIDATION' }); } // NEW
    function text(value, maximum, label, required = false) { // NEW
        assert(typeof value === 'string' && value.length <= maximum && (!required || value.trim()), 'Enter a valid ' + label + '.');
        return value.trim();
    }
    function id(value) { assert(typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value), 'Invalid activity identity.'); return value; } // NEW
    function keys(value, allowed, label) { // NEW
        assert(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key)), 'Invalid ' + label + '.');
    }
    /** References carry identities, never filesystem paths, code, or implicit access grants. */ // NEW
    function reference(value) {
        keys(value, ['kind', 'projectId', 'pageId', 'objectId', 'eventId'], 'Trellis link');
        assert(['project', 'object', 'event'].includes(value.kind), 'Choose a Trellis link destination.');
        const result = { kind: value.kind, projectId: id(value.projectId) };
        if (value.pageId) result.pageId = text(value.pageId, 1024, 'page identity', true);
        if (value.kind === 'object') result.objectId = text(value.objectId, 1024, 'object identity', true);
        if (value.kind === 'event') result.eventId = id(value.eventId);
        return result;
    }
    function links(value = []) { // NEW
        assert(Array.isArray(value) && value.length <= 32, 'Choose at most 32 links per outline.');
        return value.map(link => {
            keys(link, ['label', 'kind', 'url', 'reference'], 'resource link');
            const label = text(link.label, 160, 'link label', true);
            if (link.kind === 'trellis') return { label, kind: 'trellis', reference: reference(link.reference) };
            assert(link.kind === 'web', 'Choose a website or Trellis resource link.');
            const url = text(link.url, 2048, 'website or email address', true);
            assert(/^(?:https?:\/\/[^\s/]+|mailto:[^\s@]+@[^\s@]+)[^\s]*$/i.test(url), 'Use an HTTP(S) website or email link.');
            if (!/^mailto:/i.test(url)) { const parsed = new URL(url); assert(!parsed.username && !parsed.password, 'Website links cannot include credentials.'); }
            return { label, kind: 'web', url };
        });
    }
    function photos(value = []) { // NEW
        assert(Array.isArray(value) && value.length <= 10, 'Choose at most ten images per outline.');
        return value.map(photo => {
            keys(photo, ['asset', 'thumbnail', 'caption', 'alt'], 'outline image');
            assert([photo.asset, photo.thumbnail].every(address => typeof address === 'string' && /^[a-f0-9]{64}$/.test(address)), 'Import an image before saving.');
            return { asset: photo.asset, thumbnail: photo.thumbnail, caption: text(photo.caption || '', 500, 'image caption'), alt: text(photo.alt || '', 500, 'image description') };
        });
    }
    function session(value) { // NEW
        keys(value, ['id', 'title', 'notes', 'photos', 'links'], 'course session');
        return { id: id(value.id), title: text(value.title, 120, 'session title', true), notes: text(value.notes || '', 12000, 'brief notes'), photos: photos(value.photos), links: links(value.links) };
    }
    function course(value) { // NEW
        keys(value, ['kind', 'id', 'title', 'description', 'sessions', 'archived'], 'course');
        assert(value.kind === 'course' && Array.isArray(value.sessions) && value.sessions.length > 0 && value.sessions.length <= 64, 'Add between one and 64 course sessions.');
        const sessions = value.sessions.map(session);
        assert(new Set(sessions.map(row => row.id)).size === sessions.length, 'Course session identities must be unique.');
        return { kind: 'course', id: id(value.id), title: text(value.title, 120, 'course title', true), description: text(value.description || '', 4000, 'course description'), sessions, archived: !!value.archived };
    }
    function location(value) { // NEW
        keys(value, ['mode', 'city', 'venue'], 'location');
        assert(['in-person', 'online'].includes(value.mode), 'Choose in-person or online.');
        return { mode: value.mode, city: text(value.city || '', 160, 'city'), venue: text(value.venue || '', 500, 'venue or joining information', true) };
    }
    function terms(value) { // NEW
        assert(['required', 'drop-in'].includes(value.registration), 'Choose drop-in attendance or registration required.');
        assert(Number.isFinite(value.price) && value.price >= 0 && value.price <= 1000000, 'Enter a nonnegative advertised price.');
        assert(typeof value.currency === 'string' && /^[A-Z]{3}$/.test(value.currency), 'Choose a three-letter currency.');
        assert(value.registration === 'drop-in' || Number.isSafeInteger(value.capacity) && value.capacity > 0 && value.capacity <= 100000, 'Enter a positive registration capacity.');
        assert(typeof value.timeZone === 'string' && value.timeZone.length <= 100, 'Choose a timezone.');
        try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }); } catch (_) { assert(false, 'Choose a valid timezone.'); }
        assert(['scheduled', 'cancelled', 'archived'].includes(value.state || 'scheduled'), 'Invalid activity state.');
        return { registration: value.registration, capacity: value.registration === 'required' ? value.capacity : null, price: value.price, currency: value.currency, timeZone: value.timeZone, location: location(value.location), instructors: text(value.instructors || '', 500, 'instructors or hosts'), state: value.state || 'scheduled' }; // CHANGE
    }
    /** Local calendar boundaries use the same timezone rules as the existing planner. */ // NEW
    function occurrence(value, timeZone) {
        keys(value, ['id', 'sessionId', 'date', 'endDate', 'start', 'end', 'venue', 'cancelled'], 'scheduled occurrence');
        const result = { id: id(value.id), date: text(value.date, 10, 'start date', true), endDate: text(value.endDate || value.date, 10, 'end date', true), start: text(value.start, 5, 'start time', true), end: text(value.end, 5, 'end time', true), venue: text(value.venue || '', 500, 'occurrence venue'), cancelled: !!value.cancelled };
        if (value.sessionId) result.sessionId = id(value.sessionId);
        allocation().calendarWindow(result.date, result.endDate, timeZone, result.start, result.end);
        return result;
    }
    function recurrence(value) { // NEW
        if (!value) return null;
        keys(value, ['start', 'end', 'frequency', 'weekday', 'ordinal'], 'repeating schedule');
        const result = { start: text(value.start, 10, 'first date', true), end: text(value.end, 10, 'last date', true), frequency: value.frequency, weekday: Number(value.weekday) };
        if (value.frequency === 'monthly') result.ordinal = value.ordinal === 'last' ? 'last' : Number(value.ordinal);
        const dates = allocation().calendarDates(result.start, result.end, result);
        assert(dates.length > 0 && dates.length <= 512, 'Choose a finite schedule containing one to 512 dates.');
        return result;
    }
    function offering(value) { // NEW
        keys(value, ['kind', 'id', 'title', 'description', 'category', 'courseId', 'courseRevision', 'outline', 'occurrences', 'registration', 'capacity', 'price', 'currency', 'timeZone', 'location', 'instructors', 'state', 'registrationCounts'], 'course offering'); // CHANGE
        assert(value.kind === 'offering' && Number.isSafeInteger(value.courseRevision) && value.courseRevision > 0, 'Choose a saved course revision.');
        const outline = course(value.outline), common = terms({ ...value, registration: 'required' });
        assert(outline.id === value.courseId && Array.isArray(value.occurrences) && value.occurrences.length === outline.sessions.length, 'Schedule every course session.');
        const occurrences = value.occurrences.map(row => occurrence(row, common.timeZone));
        assert(new Set(occurrences.map(row => row.id)).size === occurrences.length && new Set(occurrences.map(row => row.sessionId)).size === occurrences.length && outline.sessions.every(row => occurrences.some(item => item.sessionId === row.id)), 'Each course session needs one distinct scheduled occurrence.');
        assert(['course', 'workshop'].includes(value.category), 'Choose course or workshop.');
        return { kind: 'offering', id: id(value.id), title: text(value.title, 120, 'offering title', true), description: text(value.description || '', 4000, 'offering description'), category: value.category, courseId: id(value.courseId), courseRevision: value.courseRevision, outline, occurrences, ...common, ...counts(value.registrationCounts) }; // CHANGE
    }
    function event(value) { // NEW
        keys(value, ['kind', 'id', 'title', 'description', 'category', 'notes', 'photos', 'links', 'recurrence', 'occurrences', 'registration', 'capacity', 'price', 'currency', 'timeZone', 'location', 'instructors', 'state', 'registrationCounts'], 'event'); // CHANGE
        const common = terms(value), rule = recurrence(value.recurrence);
        assert(value.kind === 'event' && categories.filter(row => row !== 'course').includes(value.category), 'Choose an event activity type.');
        assert(Array.isArray(value.occurrences) && value.occurrences.length > 0 && value.occurrences.length <= 512 && (rule || value.occurrences.length === 1), 'Choose one date or a finite repeating schedule.');
        const occurrences = value.occurrences.map(row => occurrence(row, common.timeZone));
        assert(new Set(occurrences.map(row => row.id)).size === occurrences.length, 'Occurrence identities must be unique.');
        return { kind: 'event', id: id(value.id), title: text(value.title, 120, 'event title', true), description: text(value.description || '', 4000, 'event description'), category: value.category, notes: text(value.notes || '', 12000, 'event notes'), photos: photos(value.photos), links: links(value.links), recurrence: rule, occurrences, ...common, ...counts(value.registrationCounts) }; // CHANGE
    }
    function counts(value) { // NEW: only aggregate registration counts may accompany public activity records.
        if (value === undefined) return {};
        assert(Array.isArray(value) && value.length <= 512, 'Invalid registration counts.');
        return { registrationCounts: value.map(row => { keys(row, ['occurrenceId', 'count'], 'registration count'); assert(Number.isSafeInteger(row.count) && row.count >= 0, 'Invalid registration count.'); return { occurrenceId: row.occurrenceId ? id(row.occurrenceId) : null, count: row.count }; }) };
    }
    function roster(value) { // NEW
        keys(value, ['kind', 'id', 'activityId', 'occurrenceId', 'participants'], 'participant list');
        assert(value.kind === 'roster' && Array.isArray(value.participants) && value.participants.length <= 500, 'Choose at most 500 participants per list.');
        const participants = value.participants.map(row => { keys(row, ['id', 'name', 'contact'], 'participant'); return { id: id(row.id), name: text(row.name, 160, 'participant name', true), contact: text(row.contact || '', 320, 'participant contact') }; });
        assert(new Set(participants.map(row => row.id)).size === participants.length, 'Participant identities must be unique.');
        return { kind: 'roster', id: id(value.id), activityId: id(value.activityId), occurrenceId: value.occurrenceId ? id(value.occurrenceId) : null, participants };
    }
    function availability(value) { // NEW
        keys(value, ['kind', 'id', 'activityId', 'occurrenceId', 'count'], 'public registration count');
        assert(value.kind === 'availability' && Number.isSafeInteger(value.count) && value.count >= 0, 'Invalid public registration count.');
        return { kind: 'availability', id: id(value.id), activityId: id(value.activityId), occurrenceId: value.occurrenceId ? id(value.occurrenceId) : null, count: value.count };
    }
    function normalize(value) { // NEW
        assert(value && typeof value === 'object', 'Choose a course or event record.');
        const normalizers = { course, offering, event, roster, availability };
        assert(Object.hasOwn(normalizers, value.kind), 'Unsupported activity record.');
        return normalizers[value.kind](value);
    }
    /** A published repeat rule and its identities survive withdrawal as well as rescheduling. */ // NEW
    function validateChange(before, after, { published = false, now = Date.now() } = {}) {
        if (!before) return;
        assert(before.id === after.id && before.kind === after.kind, 'An activity cannot change identity or record type.');
        if (before.kind === 'offering') assert(before.courseId === after.courseId, 'Schedule a new offering for a different course.');
        if (!['event', 'offering'].includes(before.kind) || !published) return; // CHANGE
        if (before.kind === 'event') { // NEW
            assert(JSON.stringify(before.recurrence) === JSON.stringify(after.recurrence), 'Create a new series for a different published repeat pattern.');
            assert(before.occurrences.length === after.occurrences.length && before.occurrences.every(row => after.occurrences.some(other => other.id === row.id)), 'Published occurrences cannot be replaced; reschedule or cancel them.');
        } // NEW
        for (const row of before.occurrences) {
            const window = allocation().calendarWindow(row.date, row.endDate, before.timeZone, row.start, row.end);
            if (window.closesAt <= now) { assert(before.timeZone === after.timeZone, 'Past occurrences retain their timezone.'); assert(JSON.stringify(row) === JSON.stringify(after.occurrences.find(other => other.id === row.id)), 'Past occurrences retain their dates and cancellation state.'); } // CHANGE
        }
    }
    function generateOccurrences(rule, start, end, makeId) { // NEW
        const normalized = recurrence(rule);
        return allocation().calendarDates(normalized.start, normalized.end, normalized).map(date => ({ id: makeId(), date, endDate: date, start, end, venue: '', cancelled: false }));
    }
    /** Browse indexes exclude lesson bodies, images and all participant information. */ // NEW
    function summary(value) {
        if (value.kind === 'availability') return availability(value);
        assert(['offering', 'event'].includes(value.kind), 'Only scheduled offerings and events can be published.');
        return { kind: value.kind, id: value.id, title: value.title, description: value.description.slice(0, 240), category: value.category, registration: value.registration, capacity: value.capacity, price: value.price, currency: value.currency, location: clone(value.location), timeZone: value.timeZone, state: value.state, occurrences: clone(value.occurrences), ...counts(value.registrationCounts), ...(value.kind === 'offering' ? { courseId: value.courseId, courseRevision: value.courseRevision } : { repeating: !!value.recurrence }) }; // CHANGE
    }
    function matches(value, filters = {}, now = Date.now()) { // NEW
        if (!['offering', 'event'].includes(value.kind) || value.state !== 'scheduled') return null;
        const needle = String(filters.search || '').trim().toLowerCase(), city = String(filters.location || '').trim().toLowerCase();
        if (needle && !(value.title + ' ' + value.description).toLowerCase().includes(needle) || filters.category && value.category !== filters.category || city && !(value.location.city + ' ' + value.location.venue).toLowerCase().includes(city) || filters.mode && value.location.mode !== filters.mode || filters.cost === 'free' && value.price !== 0 || filters.cost === 'paid' && value.price === 0) return null;
        const matching = value.occurrences.filter(row => {
            if (row.cancelled || filters.from && row.endDate < filters.from || filters.to && row.date > filters.to) return false;
            return filters.includePast || allocation().calendarWindow(row.date, row.endDate, value.timeZone, row.start, row.end).closesAt > now;
        }).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
        return matching.length ? { ...value, matchingOccurrence: matching[0], matchingCount: matching.length } : null;
    }
    function majorChange(before, after) { // NEW
        if (!before) return true;
        return ['state', 'timeZone', 'location', 'price', 'currency', 'occurrences', 'courseRevision'].some(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
    }
    root.TrellisEventsCore = Object.freeze({ categories, assert, id, reference, links, normalize, course, event, offering, roster, availability, summary, matches, recurrence, generateOccurrences, validateChange, majorChange, clone }); // NEW
})(typeof globalThis !== 'undefined' ? globalThis : window);
