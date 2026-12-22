import { randomUUID } from 'node:crypto';
import { inspectDiagram } from './trellis-share-protocol.js';
import { projectXml, metadata, projectsOf, requireThat } from './trellis-development-gardens.js';
import { dateAt } from './trellis-development-shares.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Events_Core.js';

const C = globalThis.TrellisEventsCore;
const rosterId = (id, occurrence) => 'roster-' + id + (occurrence ? '-' + occurrence : '');
export function seedEvents(state) {
    state.activities = [];
    state.conversations = [];
    state.recovery = {};
    const topics = [
        ['Saving seed at home', 'course', 'Learn to isolate, clean and store open-pollinated seeds.'],
        ['Spring bed preparation', 'working-bee', 'Bring gloves. We will turn compost and top up raised beds.'],
        ['Propagation under cover', 'workshop', 'Start tender crops and learn when to harden them off.'],
        ['Pollinator walk', 'tour', 'Follow the flowering borders and identify native bees.'],
        ['Harvest picnic', 'open-day', 'Taste the harvest and swap favourite recipes.'],
        ['Winter soil care', 'talk', 'Compare cover crops for small plots.'],
        ['Growing for a farm share', 'course', 'Plan weekly successions and assemble a harvest box.'],
        ['Community seed swap', 'other', 'Bring labelled seeds with the harvest date and variety.']
    ];
    for (const community of state.communities) {
        const projects = projectsOf(state, community.id);
        for (const [i, [title, category, description]] of topics.entries()) {
            const p = projects[i < 2 ? 0 : i], projectId = p.diagramId;
            const id = 'dev-event-' + community.id + '-' + i;
            const timeZone = 'America/New_York', offering = category === 'course';
            const location = { mode: 'in-person', city: p.center.name, venue: p.name };
            const schedule = [0, 1].map(j => {
                const date = dateAt(state.created, 2 + i * 4 + j * 7);
                return { id: 'date-' + j, date, endDate: date, start: '10:00', end: '12:00', venue: '', cancelled: false };
            });
            const common = { id, title, category, description, timeZone, location, state: 'scheduled', instructors: p.grower.name,
                capacity: 12, price: offering ? 45 : i === 2 ? 15 : 0, currency: 'USD', registration: 'required' };
            let record;
            if (offering) {
                const outline = C.course({ kind: 'course', id: id + '-course', title, description, archived: false,
                    sessions: ['Planning and materials', 'Practical session'].map((name, j) =>
                        ({ id: 'session-' + j, title: name, notes: '<p>' + description + '</p>', links: [], photos: [] })) });
                state.activities.push({ projectId, record: outline, revision: 1 });
                record = C.offering({ ...common, kind: 'offering', courseId: outline.id, courseRevision: 1, outline,
                    occurrences: schedule.map((row,j) => ({ ...row, sessionId: outline.sessions[j].id })) });
            } else record = C.event({ ...common, kind: 'event', occurrences: [schedule[0]], notes: '<p>' + description + '</p>', links: [], photos: [] });
            state.activities.push({ projectId, record, published: record, revision: 1 });
            const occurrenceId = offering ? null : schedule[0].id;
            const participants = projects.slice(10, 10 + (i === 2 ? 12 : 3 + i)).map(({ grower }) => ({ ...grower, contact: '' }));
            state.activities.push({ projectId, record: C.roster({ kind: 'roster', id: rosterId(id, occurrenceId), activityId: id, occurrenceId, participants }), revision: 1 });
        }
    }
}

export function eventAction(ctx, method, input) {
    const { state } = ctx, { kind } = input, projectId = input.reference?.projectId || input.projectId;
    const find = id => state.activities.find(a => a.projectId === projectId && a.record.id === id);
    const item = find(input.id || input.record?.id);
    if (method === 'list') {
        const rows = [];
        for (const activity of state.activities) {
            const { record, published, revision } = activity, p = ctx.project(activity.projectId);
            if (record.kind === 'roster') continue;
            if (input.scope === 'manage') {
                if (p.diagramId === projectId) rows.push({ ...record, sessionCount: record.sessions?.length, revision, published: !!published, hasDraft: activity.hasDraft });
            } else if (p.communityId === input.communityId && published) {
                const match = C.matches(C.summary(published), input.filters);
                if (!match) continue;
                const occurrenceId = record.kind === 'offering' ? null : match.matchingOccurrence.id;
                const registeredCount = state.activities.find(a => a.record.id === rosterId(record.id, occurrenceId))?.record.participants.length || 0;
                rows.push({ ...match, registeredCount, remaining: record.capacity - registeredCount, projectId: p.diagramId, projectName: p.name });
            }
        }
        if (input.scope !== 'manage') rows.sort((a,b) => a.matchingOccurrence.date.localeCompare(b.matchingOccurrence.date));
        return { rows, complete: true, pending: [] };
    }
    if (method === 'read') {
        C.assert(item, 'Reopen this activity.');
        return { record: input.manage ? item.record : item.published, revision: item.revision, published: !!item.published, hasPublished: !!item.published,
            hasDraft: !!item.hasDraft, publishedRecord: item.published, availableCourseRevision: find(item.record.courseId)?.revision };
    }
    if (method === 'roster') {
        const occurrenceId = item.record.kind === 'offering' ? null : input.occurrenceId, id = rosterId(input.id, occurrenceId), row = find(id);
        return { record: row?.record || { kind: 'roster', id, occurrenceId, participants: [], activityId: item.record.id }, revision: row?.revision || 0, capacity: item.record.capacity };
    }
    if (method === 'recovery') {
        const key = JSON.stringify([projectId, input.id]);
        if (input.clear) delete state.recovery[key];
        else if (input.draft) state.recovery[key] = input;
        return { recovery: state.recovery[key] };
    }
    if (method === 'operationStatus') return { state: 'unknown' };
    if (method === 'resources' || method === 'resolveLink') {
        const p = ctx.project(projectId), ref = input.reference && C.reference(input.reference);
        if (ref?.kind === 'event') {
            C.assert(find(ref.eventId)?.published, 'This event is no longer published.');
            return ref;
        }
        const doc = inspectDiagram(projectXml(state, p));
        const pages = doc.document.pages.map(page => ({ id: page.container?.getAttribute('id') || '', name: page.container?.getAttribute('name') || 'Page' }));
        const objects = [];
        for (const cell of doc.cells) {
            const pageId = pages[doc.document.pages.findIndex(page => page.doc === cell.node.ownerDocument)]?.id;
            if (input.pageId && input.pageId !== pageId) continue;
            const name = (cell.node.getAttribute('label') || cell.node.getAttribute('value') || '').replace(/<[^>]*>/g, '').trim();
            if (name && name.toLowerCase().includes((input.search || '').toLowerCase())) objects.push({ id: cell.id, name, pageId });
        }
        if (!ref) return { pages, objects };
        C.assert(!ref.pageId || pages.some(p => p.id === ref.pageId), 'This page is unavailable.');
        C.assert(!ref.objectId || objects.some(o => o.id === ref.objectId && (!ref.pageId || ref.pageId === o.pageId)), 'This object is unavailable.');
        return { ...ref, path: metadata(state, p).path };
    }
    if (method === 'announcementTargets' || method === 'announce') {
        const p = ctx.project(projectId), community = state.communities.find(c => c.id === p.communityId);
        C.assert(item?.published && p.grower.id === state.identityId, 'Choose one of your published activities.');
        if (method === 'announcementTargets') return { record: item.published, targets: [{ id: community.id, label: community.name }] };
        C.assert(input.destination === community.id && input.text?.trim(), 'Enter an announcement for this community.');
        const conversationId = 'dev-enquiry-chat-' + community.id;
        if (!state.conversations.some(c => c.conversationId === conversationId)) {
            state.conversations.push({ conversationId, groupKey: community.id, groupName: community.name, label: community.name,
                participants: null, canSend: true, messages: [], latestOrdinal: 0 });
        }
        return conversationAction(ctx, 'send', { conversationId, text: input.text, operationId: input.operationId,
            references: [{ label: 'View event', reference: { kind: 'event', projectId, eventId: input.id } }] });
    }
    if (method === 'contact') {
        const p = ctx.project(projectId), conversationId = 'dev-enquiry-' + item.record.id;
        let conversation = state.conversations.find(c => c.conversationId === conversationId);
        if (!conversation) {
            const contact = p.grower.id === state.identityId ? projectsOf(state, p.communityId)[1].grower.id : p.grower.id;
            conversation = { conversationId, groupKey: p.communityId, groupName: p.name, label: item.record.title,
                participants: [state.identityId, contact], canSend: true, messages: [], latestOrdinal: 0 };
            state.conversations.push(conversation);
        }
        return conversation;
    }
    C.assert(method === 'command', 'This activity action is unavailable.');
    C.assert((input.expectedRevision || 0) === (item?.revision || 0), 'This activity changed. Review it again.');
    let record = structuredClone(input.record || item?.record);
    let publish = false, duplicate = false;
    switch (kind) {
    case 'event.save': case 'course.save': break;
    case 'roster.save':
        C.assert(record.participants.length <= find(record.activityId).record.capacity, 'Increase capacity before adding participants.');
        break;
    case 'offering.save': case 'offering.applyRevision': {
        const course = find(record.courseId);
        C.assert(course, 'Choose a saved course.');
        if (kind === 'offering.applyRevision') record.occurrences = input.occurrences;
        record.outline = course.record;
        record.courseRevision = course.revision;
        break;
    }
    case 'course.duplicate': case 'event.duplicate':
        duplicate = true;
        record.id = input.newId;
        record.title = input.title || record.title + ' (copy)';
        if (record.kind === 'course') record.archived = false;
        else record.state = 'scheduled';
        break;
    case 'occurrence.update': {
        const date = record.occurrences.find(o => o.id === input.occurrenceId)?.date;
        for (const o of record.occurrences) if (o.id === input.occurrenceId || input.scope === 'future' && o.date >= date) Object.assign(o, input.patch);
        break;
    }
    case 'publish': publish = true; break;
    case 'cancel': case 'archive':
        record.state = kind === 'cancel' ? 'cancelled' : 'archived';
        publish = !!item.published;
        break;
    case 'withdraw': delete item.published; break;
    case 'remove':
        state.activities = state.activities.filter(row => row !== item && row.record.activityId !== record.id);
        return { state: 'accepted', recordId: record.id };
    default: C.assert(false, 'Choose an event or course action.');
    }
    record = C.normalize(record);
    const updated = !duplicate && item || { projectId, revision: 0 };
    if (!updated.revision) state.activities.push(updated);
    if (publish) updated.published = record;
    Object.assign(updated, { record, hasDraft: !publish, revision: updated.revision + 1 });
    return { state: 'accepted', recordId: record.id, projectId, revision: updated.revision };
}

export function conversationAction(ctx, method, input) {
    const c = ctx.state.conversations.find(c => c.conversationId === input.conversationId);
    requireThat(c, 'Open the conversation from the event.');
    switch (method) {
    case 'conversation': return { ...c, version: c.messages.length, next: null };
    case 'setMuted': c.muted = !!input.muted; break;
    case 'markRead': c.readThrough = c.messages.length; break;
    case 'renameConversation': c.label = input.name; break;
    case 'messageDraft':
        if (input.change) {
            requireThat((input.change.expected ?? null) === (c.draft?.revision ?? null), 'Reopen the conversation to review your latest draft.');
            c.draft = { photos: c.draft?.photos || [], ...input.change, revision: randomUUID() };
        }
        return c.draft || null;
    case 'send':
        requireThat(input.text?.trim(), 'Enter a message.');
        c.messages.push({ id: input.operationId, author: ctx.state.identityId, authorName: 'You', ordinal: ++c.latestOrdinal, text: input.text, references: input.references, acceptedAt: Date.now() });
        delete c.draft;
        break;
    default: throw Error('This conversation action is unavailable.');
    }
    return { state: 'accepted' };
}
