/** NEW: Project-owned course/event orchestration over shared signing, media and durable delivery. */
import crypto from 'node:crypto'; // NEW
import { canonical, digest, safeId, inspectDiagram } from './trellis-share-protocol.js'; // NEW
import { createServiceWork } from './trellis-service-work.js'; // NEW
import { createJournalService, createJournalSources } from './trellis-journal-service.js'; // NEW
import { memberGroupKey, memberConversationId } from './trellis-member-messages.js'; // NEW
import { eventsCore as C, eventsEntryId, rosterId, encodeEventContent, decodeEventContent, eventsJournalOptions, createEventsArchive } from './trellis-events.js'; // NEW

const pending = new Set(['JOURNAL_PENDING', 'JOURNAL_KEYS_PENDING', 'MEMBER_GROUP_UNAVAILABLE', 'ENOENT']); // NEW
const owner = projectId => ({ kind: 'project', id: safeId(projectId) }); // NEW
const group = scope => ({ kind: scope.kind, id: scope.id, anchor: scope.anchor }); // NEW
const error = (message, code = 'EVENTS_VALIDATION') => Object.assign(new Error(message), { code }); // NEW

/** All caller identity, manager authority and project paths are derived in the native process. */ // NEW
export function createEventsService({ identities, library, communities, memberHub, directory, protect, unprotect, onError, now = Date.now, sources = createJournalSources({ identities, library, communities, domain: 'events', journalOptions: eventsJournalOptions }), journal }) {
    const work = createServiceWork('Events and courses'), cache = new Map(); let queue = Promise.resolve();
    const backing = journal || createJournalService({ identities, library, communities, sources, directory, protect, unprotect, onError, now, trackRead: false });
    function current(captured) { work.assertActive(); const active = identities.session(); if (active?.identityId !== captured.identityId || active.generation !== captured.generation) throw error('Your account changed. Reopen Events & courses.', 'EVENTS_IDENTITY_CHANGED'); }
    async function session(input = {}) {
        await identities.requireSession(); const active = identities.session();
        if (!active || input.expectedIdentityId && input.expectedIdentityId !== active.identityId || input.expectedGeneration !== undefined && input.expectedGeneration !== active.generation) throw error('Your account changed. Reopen Events & courses.', 'EVENTS_IDENTITY_CHANGED');
        return { identityId: active.identityId, generation: active.generation, expectedIdentityId: active.identityId, expectedGeneration: active.generation };
    }
    async function manager(ctx, identityId) {
        const person = ctx.managers.find(row => row.id === identityId); if (!person) return false;
        const endpoint = await ctx.daemon.communities.endpoint();
        return person.devices.some(device => device.deviceId === endpoint.payload.deviceId && device.publicKey === endpoint.payload.publicKey);
    }
    async function context(captured, projectId, manage = false) {
        const ctx = await sources.resolve(captured.identityId, owner(projectId)); current(captured);
        if (!ctx.members.some(person => person.id === captured.identityId) || manage && !await manager(ctx, captured.identityId)) throw error('Current project owner or administrator access is required.', 'EVENTS_ACCESS_REMOVED');
        return ctx;
    }
    const credentials = captured => ({ expectedIdentityId: captured.identityId, expectedGeneration: captured.generation });
    async function entry(captured, projectId, id, draft = true) {
        const result = await backing.entry({ ...credentials(captured), owner: owner(projectId), entryId: eventsEntryId(id), draft }); current(captured);
        if (!result.entry) return null;
        const record = decodeEventContent(result.entry.content);
        C.assert(record.id === id, 'The activity record has a different identity.');
        return { ...result.entry, record };
    }
    async function requireEntry(captured, projectId, id, draft = true) {
        const value = await entry(captured, projectId, id, draft);
        if (!value) throw error('This course or event is unavailable.', 'EVENTS_NOT_FOUND');
        return value;
    }
    /** Paged discovery reads only the summary heads. Full outlines and photos are opened separately. */ // NEW
    async function publicRows(captured, ctx) {
        const key = captured.identityId + ':' + ctx.scope.id + ':' + (ctx.state.journalPublishedRoot || 'empty'), hit = cache.get(key);
        if (hit) return hit;
        const archive = createEventsArchive({ directory: ctx.directory, writeImmutable: async () => { throw error('A discovery read cannot write content.'); } });
        const rows = []; let before, complete = true;
        for (let pageNumber = 0; pageNumber < 128; pageNumber++) {
            const page = await archive.page(ctx.state, { before }); current(captured);
            for (const item of page.entries) {
                const value = JSON.parse(item.published.body), record = value.summary;
                C.assert(record && ['event', 'offering', 'availability'].includes(record.kind), 'Invalid published activity summary.');
                rows.push({ ...record, revision: item.revision, publishedAt: item.publishedAt, updatedAt: item.updatedAt });
            }
            before = page.before; if (before === null) break;
            if (pageNumber === 127) complete = false;
        }
        const result = { rows, complete }; if (cache.size >= 100) cache.delete(cache.keys().next().value); cache.set(key, result); return result;
    }
    async function projectRows(captured, projectId) {
        const ctx = await context(captured, projectId, true), published = await publicRows(captured, ctx), rows = new Map();
        for (const record of published.rows) if (record.kind !== 'availability') rows.set(record.id, { ...record, published: true, hasDraft: false });
        let before, complete = published.complete;
        for (let pageNumber = 0; pageNumber < 128; pageNumber++) {
            const page = await backing.list({ ...credentials(captured), owner: owner(projectId), drafts: true, before }); current(captured);
            for (const item of page.entries) {
                if (item.unavailable) { complete = false; continue; }
                const value = decodeEventContent(item.content); if (['roster', 'availability'].includes(value.kind)) continue;
                const record = value.kind === 'course' ? { id: value.id, kind: value.kind, title: value.title, description: value.description, sessionCount: value.sessions.length, archived: value.archived } : C.summary(value);
                rows.set(record.id, { ...record, revision: item.revision, updatedAt: item.updatedAt, published: rows.get(record.id)?.published || false, hasDraft: true });
            }
            before = page.before; if (before === null) break;
            if (pageNumber === 127) complete = false;
        }
        return { rows: [...rows.values()].sort((a, b) => a.title.localeCompare(b.title)), complete };
    }
    async function status(input = {}) {
        const captured = await session(input), projects = [], resourceProjects = []; let complete = true; // CHANGE
        for (const candidate of await library.catalog(captured.identityId)) {
            try { const ctx = await context(captured, candidate.diagramId); if (!ctx.publishedOnly) resourceProjects.push({ id: candidate.diagramId, name: ctx.name }); if (await manager(ctx, captured.identityId)) { await backing.read({ ...credentials(captured), owner: owner(candidate.diagramId) }); projects.push({ id: candidate.diagramId, name: ctx.name }); } } // CHANGE: advertise approved manager endpoints so other devices can supply encrypted draft history.
            catch (failure) { current(captured); if (!['EVENTS_ACCESS_REMOVED', 'JOURNAL_ACCESS_REMOVED', 'MEMBER_GROUP_UNAVAILABLE'].includes(failure.code)) complete = false; }
        }
        const joined = await sources.communityContexts(captured.identityId); current(captured);
        return { ...credentials(captured), identityId: captured.identityId, projects, resourceProjects, communities: joined.filter(ctx => !ctx.state.archived && ctx.members.some(person => person.id === captured.identityId)).map(ctx => ({ id: ctx.scope.id, name: ctx.name || ctx.state.community?.name || ctx.scope.id })), complete: complete && joined.complete !== false }; // CHANGE
    }
    async function list(input) {
        const captured = await session(input);
        if (input.scope === 'manage') { const records = await projectRows(captured, input.projectId), queued = await backing.pending({ ...credentials(captured), owner: owner(input.projectId) }); return { ...records, complete: records.complete && queued.complete, pending: queued.rows.map(row => ({ ...row, recordId: row.entryId.slice('record-'.length) })), ...credentials(captured) }; } // CHANGE: an incomplete queue scan remains visible as incomplete management information.
        safeId(input.communityId);
        const community = (await sources.communityContexts(captured.identityId)).find(ctx => ctx.scope.id === input.communityId && !ctx.state.archived && ctx.members.some(person => person.id === captured.identityId));
        if (!community) throw error('Join this community before browsing its activities.', 'EVENTS_ACCESS_REMOVED');
        const rows = []; let complete = true;
        for (const project of community.state.gardens) {
            try {
                const ctx = await context(captured, project.anchor.diagramId); // CHANGE
                if (!ctx.publishedOnly && (ctx.state.community?.binding?.communityId !== input.communityId || ctx.state.community.binding.generation !== project.bindingGeneration)) continue; // NEW
                if (ctx.communityScope && ctx.communityScope.id !== input.communityId) continue; // NEW
                const published = await publicRows(captured, ctx); complete &&= published.complete; // CHANGE
                const counts = new Map(published.rows.filter(row => row.kind === 'availability').map(row => [row.activityId + ':' + (row.occurrenceId || ''), row])); // CHANGE
                for (const item of published.rows) {
                    const matching = C.matches(item, input.filters, now()); if (!matching) continue;
                    const occurrenceId = item.kind === 'offering' ? '' : matching.matchingOccurrence.id;
                    const update = counts.get(item.id + ':' + occurrenceId), count = update && update.updatedAt >= item.updatedAt ? update.count : item.registrationCounts?.find(row => (row.occurrenceId || '') === occurrenceId)?.count ?? 0; // CHANGE
                    rows.push({ ...matching, projectId: ctx.scope.id, projectName: ctx.name, registeredCount: count, remaining: item.registration === 'required' ? Math.max(0, item.capacity - count) : null });
                }
            } catch (failure) { current(captured); if (!pending.has(failure.code) && !['JOURNAL_ACCESS_REMOVED', 'EVENTS_ACCESS_REMOVED'].includes(failure.code)) throw failure; complete = false; }
        }
        current(captured);
        rows.sort((a, b) => (a.matchingOccurrence.date + a.matchingOccurrence.start).localeCompare(b.matchingOccurrence.date + b.matchingOccurrence.start) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
        return { rows, complete, ...credentials(captured) };
    }
    async function read(input) {
        const captured = await session(input); await context(captured, input.projectId, !!input.manage);
        const value = await requireEntry(captured, input.projectId, input.id, !!input.manage);
        if (!input.manage && !['event', 'offering'].includes(value.record.kind)) throw error('This record is private to project managers.', 'EVENTS_ACCESS_REMOVED');
        const published = input.manage ? await entry(captured, input.projectId, input.id, false) : value;
        let availableCourseRevision = null;
        if (input.manage && value.record.kind === 'offering') { const source = await entry(captured, input.projectId, value.record.courseId); availableCourseRevision = source?.revision || null; }
        return { record: value.record, revision: value.revision, hasDraft: value.hasDraft, hasPublished: !!value.publishedAt, published: !!published, publishedRecord: published?.record || null, availableCourseRevision, ...credentials(captured) };
    }
    async function roster(input) {
        const captured = await session(input); await context(captured, input.projectId, true);
        const activity = await requireEntry(captured, input.projectId, input.id); C.assert(activity.record.registration === 'required', 'Drop-in events do not use a participant list.');
        const occurrenceId = activity.record.kind === 'offering' ? null : input.occurrenceId;
        C.assert(!occurrenceId || activity.record.occurrences.some(row => row.id === occurrenceId), 'Choose an occurrence.');
        C.assert(activity.record.kind === 'offering' || occurrenceId, 'Choose an event occurrence.');
        const id = rosterId(input.id, occurrenceId), value = await entry(captured, input.projectId, id);
        return { record: value?.record || { kind: 'roster', id, activityId: input.id, occurrenceId: occurrenceId || null, participants: [] }, revision: value?.revision || 0, capacity: activity.record.capacity, ...credentials(captured) };
    }
    /** Public counts are projections of private lists, not booking or payment confirmations. */ // NEW
    async function registrationCounts(captured, projectId, activity) {
        if (activity.registration !== 'required') return [];
        const keys = activity.kind === 'offering' ? [null] : activity.occurrences.map(row => row.id), counts = [];
        for (const occurrenceId of keys) { const value = await entry(captured, projectId, rosterId(activity.id, occurrenceId)); counts.push({ occurrenceId, count: value?.record.participants.length || 0 }); }
        return counts;
    }
    function savedInput(captured, input, requestKey, record) {
        return { ...credentials(captured), owner: owner(input.projectId), entryId: eventsEntryId(record.id), operationId: input.operationId, expectedRevision: input.expectedRevision, requestKey, content: encodeEventContent(record) };
    }
    async function save(captured, input, requestKey, record, publish = false) {
        if (['event', 'offering'].includes(record.kind)) { // NEW: registration changes cannot strand or hide an existing private roster.
            const previous = await entry(captured, input.projectId, record.id);
            if (publish) { const publicVersion = await entry(captured, input.projectId, record.id, false); C.validateChange(publicVersion?.record, record, { published: !!publicVersion, now: now() }); } // NEW: a saved draft cannot rewrite a date that became past before publication.
            const occurrenceIds = record.kind === 'offering' ? [null] : [...new Set([...(previous?.record.occurrences || []).map(row => row.id), ...record.occurrences.map(row => row.id)])];
            for (const occurrenceId of occurrenceIds) { const list = await entry(captured, input.projectId, rosterId(record.id, occurrenceId)), count = list?.record.participants.length || 0; if (!count) continue; C.assert(record.registration === 'required', 'Remove registered participants before changing to drop-in.'); C.assert(count <= record.capacity, 'Capacity cannot be lower than the registered participant count.'); C.assert(record.kind === 'offering' || record.occurrences.some(row => row.id === occurrenceId), 'Cancel an occurrence with registered participants instead of removing it.'); }
        }
        const data = savedInput(captured, input, requestKey, record);
        if (publish) data.publicContent = encodeEventContent({ ...record, registrationCounts: await registrationCounts(captured, input.projectId, record) });
        current(captured); const result = await backing.saveDraft(data);
        return { ...result, recordId: record.id, projectId: input.projectId };
    }
    /** Commands are serialized locally; expected revisions remain authoritative across devices. */ // NEW
    async function command(input) {
        const captured = await session(input), requestKey = digest(canonical(Object.fromEntries(Object.entries(input).filter(([key, value]) => value !== undefined && !['operationId', 'expectedIdentityId', 'expectedGeneration'].includes(key)))));
        const action = async () => {
            await context(captured, input.projectId, true); safeId(input.operationId);
            const known = await operationStatus({ ...credentials(captured), projectId: input.projectId, operationId: input.operationId, requestKey }); // CHANGE
            if (known.state !== 'unknown') return { ...known, recordId: known.entryId?.slice('record-'.length), projectId: input.projectId };
            const selectedId = input.id || input.record?.id, before = selectedId ? await entry(captured, input.projectId, selectedId) : null;
            let record;
            if (input.kind === 'course.save') record = C.course(input.record);
            else if (input.kind === 'course.duplicate' || input.kind === 'event.duplicate') {
                C.assert(before && before.record.kind === (input.kind === 'course.duplicate' ? 'course' : 'event'), 'Choose a course or event you manage.');
                C.assert(before.revision === input.expectedRevision, 'The source changed. Review its latest saved revision before duplicating.'); // NEW
                record = C.clone(before.record); record.id = C.id(input.newId); record.title = input.title || record.title + ' (copy)';
                if (record.kind === 'course') { record.archived = false; record.sessions.forEach(row => { row.id = crypto.randomUUID(); }); }
                else { record.state = 'scheduled'; delete record.registrationCounts; record.occurrences.forEach(row => { row.id = crypto.randomUUID(); row.cancelled = false; }); }
                return save(captured, { ...input, expectedRevision: 0 }, requestKey, C.normalize(record));
            } else if (input.kind === 'offering.save') {
                const source = before || await requireEntry(captured, input.projectId, input.record.courseId);
                if (before) C.assert(before.record.kind === 'offering', 'Choose a course offering.');
                else { C.assert(source.record.kind === 'course' && !source.record.archived, 'Choose an active reusable course.'); C.assert(input.record.courseRevision === source.revision, 'The course changed. Review its latest outline before scheduling.'); } // CHANGE
                record = C.offering({ ...input.record, outline: before ? before.record.outline : source.record, courseId: before ? before.record.courseId : source.record.id, courseRevision: before ? before.record.courseRevision : source.revision });
            } else if (input.kind === 'offering.applyRevision') {
                C.assert(before?.record.kind === 'offering', 'Choose a course offering.');
                const source = await requireEntry(captured, input.projectId, before.record.courseId);
                C.assert(source.record.kind === 'course', 'The reusable course is unavailable.');
                C.assert(input.courseRevision === source.revision, 'The course changed. Review the latest revision before applying it.'); // NEW
                record = C.offering({ ...before.record, outline: source.record, courseRevision: source.revision, occurrences: input.occurrences || before.record.occurrences });
            } else if (input.kind === 'event.save') record = C.event(input.record);
            else if (input.kind === 'occurrence.update') {
                C.assert(before && ['event', 'offering'].includes(before.record.kind), 'Choose a scheduled activity.');
                record = C.clone(before.record); const selected = record.occurrences.find(row => row.id === input.occurrenceId); C.assert(selected, 'Choose an occurrence.');
                C.assert(input.scope === 'one' || input.scope === 'future', 'Choose one occurrence or remaining occurrences.');
                const patch = input.patch || {}; C.assert(Object.keys(patch).every(key => ['date', 'endDate', 'start', 'end', 'venue', 'cancelled'].includes(key)) && (input.scope !== 'future' || patch.date === undefined && patch.endDate === undefined), 'Change future times or venues; reschedule dates individually.');
                record.occurrences = record.occurrences.map(row => row.id === selected.id || input.scope === 'future' && row.date >= selected.date && globalThis.TrellisAllocationCore.calendarWindow(row.date, row.endDate, record.timeZone, row.start, row.end).closesAt > now() ? { ...row, ...patch } : row);
                record = C.normalize(record);
            } else if (input.kind === 'roster.save') {
                const activity = await requireEntry(captured, input.projectId, input.record.activityId);
                C.assert(activity.record.registration === 'required', 'Drop-in events do not use participant lists.');
                record = C.roster(input.record);
                C.assert(record.id === rosterId(activity.record.id, record.occurrenceId) && (activity.record.kind === 'offering' ? record.occurrenceId === null : activity.record.occurrences.some(row => row.id === record.occurrenceId)), 'Choose the correct offering or occurrence list.');
                C.assert(record.participants.length <= activity.record.capacity, 'Increase the activity capacity before adding more participants.');
                const published = await entry(captured, input.projectId, activity.record.id, false), data = savedInput(captured, input, requestKey, record);
                if (published) data.publicContent = encodeEventContent({ kind: 'availability', id: record.id, activityId: activity.record.id, occurrenceId: record.occurrenceId, count: record.participants.length });
                return { ...await backing.saveDraft(data), recordId: record.id, projectId: input.projectId };
            } else if (input.kind === 'publish' || input.kind === 'cancel' || input.kind === 'archive') {
                C.assert(before, 'Save a draft first.'); record = C.clone(before.record);
                if (record.kind === 'course') { C.assert(input.kind === 'archive', 'Schedule an offering before publishing a course.'); record.archived = true; return save(captured, input, requestKey, C.course(record)); }
                C.assert(['event', 'offering'].includes(record.kind), 'Choose an event or course offering.');
                const ctx = await context(captured, input.projectId, true);
                if (input.kind === 'publish') C.assert(ctx.state.community?.binding?.communityId, 'Add this project to a community before publishing an activity.');
                const previous = await entry(captured, input.projectId, record.id, false);
                if (input.kind !== 'publish') record.state = input.kind === 'cancel' ? 'cancelled' : 'archived';
                const result = await save(captured, input, requestKey, C.normalize(record), input.kind === 'publish' || !!previous);
                return { ...result, announcementSuggested: (input.kind === 'publish' || !!previous) && C.majorChange(previous?.record, record) };
            } else if (input.kind === 'withdraw' || input.kind === 'remove') {
                C.assert(before, 'Choose a saved record.');
                if (input.kind === 'remove') {
                    C.assert(!before.publishedAt, 'Archive or cancel an activity that has been published.');
                    if (before.record.kind === 'course') { const all = await projectRows(captured, input.projectId); C.assert(all.complete && !all.rows.some(row => row.courseId === before.record.id), 'Archive a course that is used by an offering.'); }
                }
                const data = { ...credentials(captured), owner: owner(input.projectId), entryId: eventsEntryId(before.record.id), expectedRevision: input.expectedRevision, operationId: input.operationId, requestKey };
                return { ...await backing[input.kind === 'withdraw' ? 'unpublish' : 'remove'](data), recordId: before.record.id, projectId: input.projectId };
            } else throw error('Unsupported events command.');
            C.assert(record, 'Choose a course or event.'); C.validateChange(before?.record, record, { published: !!before?.publishedAt, now: now() });
            return save(captured, input, requestKey, record);
        };
        const next = work.track(() => queue.then(() => { current(captured); return action(); })); queue = next.catch(() => {}); return next;
    }
    async function upload(input) { const captured = await session(input); await context(captured, input.projectId, true); return backing.upload({ ...credentials(captured), owner: owner(input.projectId), asset: input.asset, thumbnail: input.thumbnail }); }
    async function media(input) { const captured = await session(input); return backing.media({ ...credentials(captured), owner: owner(input.projectId), entryId: eventsEntryId(input.id), draft: !!input.manage, index: 0, photoAsset: input.asset, thumbnail: !!input.thumbnail }); }
    async function recovery(input) {
        const captured = await session(input); await context(captured, input.projectId, true);
        const result = await backing.recovery({ ...credentials(captured), owner: owner(input.projectId), entryId: eventsEntryId(input.id), expectedRevision: input.expectedRevision, clear: !!input.clear, ...(input.draft ? { content: { title: 'Unfinished course or event', body: JSON.stringify(input.draft), photos: [] } } : {}) });
        return { recovery: result.recovery ? { draft: JSON.parse(result.recovery.content.body), expectedRevision: result.recovery.expectedRevision } : null };
    }
    /** An accepted operation remains recoverable even when this device has no local receipt. */ // NEW
    async function operationStatus(input) {
        const captured = await session(input), local = await backing.operationStatus(input); if (local.state !== 'unknown' || !input.projectId) return local;
        const ctx = await context(captured, input.projectId, true), archive = createEventsArchive({ directory: ctx.directory, writeImmutable: async () => { throw error('Outcome lookup cannot write.'); } }), address = await archive.operation(ctx.state.journalRoot, safeId(input.operationId));
        if (!address) return local;
        const intent = await archive.load('heads', address), p = intent.payload;
        C.assert(p?.operationId === input.operationId && p.actorIdentityId === captured.identityId && p.scope?.domain === 'events', 'This operation belongs to another author or namespace.');
        if (input.requestKey) C.assert(p.requestKey === input.requestKey, 'Operation ID was reused with different content.');
        current(captured); return { state: 'accepted', operationId: p.operationId, entryId: p.entryId, revision: p.expectedRevision + 1 };
    }
    /** Internal navigation checks current access and never downloads or shares a project implicitly. */ // NEW
    async function resolveLink(input) {
        const captured = await session(input), ref = C.reference(input.reference), ctx = await context(captured, ref.projectId);
        if (ref.kind === 'event') { await requireEntry(captured, ref.projectId, ref.eventId, false); return ref; }
        C.assert(!ctx.publishedOnly && ctx.state.xml, 'Join and download this project from the project library before opening this resource.');
        if (ref.kind === 'object' || ref.pageId) {
            const document = inspectDiagram(ctx.state.xml), page = ref.pageId && document.document.pages.find(row => row.container?.getAttribute('id') === ref.pageId);
            C.assert(!ref.pageId || page, 'The linked page is no longer available.');
            if (ref.kind === 'object') { const matches = document.cells.filter(cell => cell.id === ref.objectId && (!page || cell.node.ownerDocument === page.doc)); C.assert(matches.length === 1, matches.length ? 'Select the destination page for this object link.' : 'The linked object is no longer available.'); if (!ref.pageId) ref.pageId = document.document.pages.find(row => row.doc === matches[0].node.ownerDocument)?.container?.getAttribute('id') || undefined; } // CHANGE
        }
        const listing = await library.list(), project = listing.gardens.find(row => row.diagramId === ref.projectId && row.available && row.path); // NEW
        C.assert(project, 'Download this project from the project library before opening this resource.'); // NEW
        current(captured); return { ...ref, path: project.path }; // CHANGE: the path comes only from the authorised native library.
    }
    /** Resource pickers inspect one explicitly selected, already readable project at a time. */ // NEW
    async function resources(input) {
        const captured = await session(input), ctx = await context(captured, input.projectId); C.assert(!ctx.publishedOnly && ctx.state.xml, 'Join and download this project before selecting its objects.');
        const document = inspectDiagram(ctx.state.xml), pages = document.document.pages.map(page => ({ id: page.container?.getAttribute('id') || '', name: page.container?.getAttribute('name') || 'Page' }));
        const needle = String(input.search || '').toLowerCase(), objects = [];
        for (const cell of document.cells) {
            const page = document.document.pages.find(page => page.doc === cell.node.ownerDocument), pageId = page?.container?.getAttribute('id') || '';
            if (input.pageId && pageId !== input.pageId) continue;
            const label = (cell.node.getAttribute('label') || cell.node.getAttribute('name') || cell.node.getAttribute('value') || '').replace(/<[^>]*>/g, '').slice(0, 200).trim();
            if (!label || needle && !(label + ' ' + cell.id).toLowerCase().includes(needle)) continue;
            objects.push({ id: cell.id, pageId, name: label }); if (objects.length >= 100) break;
        }
        current(captured); return { pages, objects };
    }
    async function announcementTargets(input) {
        const captured = await session(input), ctx = await context(captured, input.projectId, true), value = await requireEntry(captured, input.projectId, input.id, false);
        C.assert(['event', 'offering'].includes(value.record.kind), 'Publish the activity before announcing it.');
        const targets = [{ id: 'project', label: ctx.name + ' · Shared project chat', group: group(ctx.scope) }];
        const communityId = ctx.state.community?.binding?.communityId;
        const community = (await sources.communityContexts(captured.identityId)).find(row => row.scope.id === communityId && !row.state.archived && row.members.some(person => person.id === captured.identityId));
        if (community) targets.unshift({ id: 'community', label: (community.name || community.state.community?.name || 'Community') + ' · Shared community chat', group: group(community.scope) });
        return { targets, record: value.record, ...credentials(captured) };
    }
    async function announce(input) {
        C.assert(memberHub, 'Community messaging is unavailable.');
        const captured = await session(input), available = await announcementTargets(input), selected = available.targets.find(row => row.id === input.destination);
        C.assert(selected, 'Choose an available shared conversation.'); current(captured);
        return memberHub.send({ ...credentials(captured), groupKey: memberGroupKey(selected.group), conversationId: memberConversationId(selected.group), participants: null, operationId: safeId(input.operationId), text: input.text, references: [{ label: 'View event', reference: { kind: 'event', projectId: input.projectId, eventId: input.id } }] }); // CHANGE: title edits cannot change a previously submitted message's retry digest.
    }
    async function contact(input) {
        C.assert(memberHub, 'Community messaging is unavailable.');
        const captured = await session(input), ctx = await context(captured, input.projectId), published = await requireEntry(captured, input.projectId, input.id, false);
        const managers = ctx.sourceProjectMembers ? ctx.sourceProjectMembers.filter(row => row.admin).map(row => row.identityId) : ctx.managers.map(row => row.id);
        const recipient = managers.find(id => id === published.editor && ctx.members.some(row => row.id === id)) || managers.find(id => id !== captured.identityId && ctx.members.some(row => row.id === id));
        C.assert(recipient && recipient !== captured.identityId, 'Choose another organiser through the Members directory.');
        const communityId = ctx.communityScope?.id || ctx.state.community?.binding?.communityId, community = (await sources.communityContexts(captured.identityId)).find(row => row.scope.id === communityId && row.members.some(person => person.id === captured.identityId));
        const destination = community ? group(community.scope) : group(ctx.scope), groupKey = memberGroupKey(destination);
        const conversation = await memberHub.startConversation({ ...credentials(captured), groupKey, participants: [recipient] }); current(captured);
        return { groupKey, conversationId: conversation.id, participants: conversation.participants, label: 'Course/event enquiry', ...credentials(captured) };
    }
    function stop(options) { const draining = queue; return work.stop(options, async () => { await draining; await backing.stop(options); cache.clear(); }); }
    const tracked = fn => input => work.track(() => fn(input));
    return { status: tracked(status), list: tracked(list), read: tracked(read), roster: tracked(roster), command, upload: tracked(upload), media: tracked(media), recovery: tracked(recovery), resolveLink: tracked(resolveLink), resources: tracked(resources), announcementTargets: tracked(announcementTargets), announce: tracked(announce), contact: tracked(contact), operationStatus: tracked(operationStatus), refresh: identityId => work.stopped ? undefined : work.track(() => backing.refresh(identityId)), stop }; // CHANGE
}
