/** Durable field-package inbox/outbox; applying graph changes remains renderer-owned. // NEW */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom'; // NEW
import { writeImmutable } from './trellis-file-persistence.js'; // NEW
import { readJson } from './trellis-input-policy.js'; // NEW
import { inspectDiagram, digest, canonical } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-field-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
const p = globalThis.TrellisFieldProtocol;
export function createFieldService({ identities, library }) {
    async function context(diagramId) {
        await identities.requireSession();
        const session = identities.session(), entry = await library.getEntry(diagramId);
        return { session, entry, directory: path.join(identities.metadataRoot(session.identityId), 'field', p.identifier(diagramId, 'diagram'), p.identifier(entry.workerId, 'worker')) };
    }
    /** Native awaits retain the identity/device that initiated publication. */ // NEW
    function assertContext(ctx, record = null) { // NEW
        const active = identities.session(); // NEW
        if (!active || active.identityId !== ctx.session.identityId || active.deviceId !== ctx.session.deviceId || record?.payload?.identityId && record.payload.identityId !== ctx.session.identityId) throw Error('The active identity changed. Retry from its own field library.'); // NEW
    } // NEW
    async function writeRecord(directory, record) {
        await fs.mkdir(directory, { recursive: true });
        const filename = path.join(directory, record.payload.id + '.json');
        if (Buffer.byteLength(JSON.stringify(record)) > p.MAX_BYTES) throw Error('Field record exceeds its transfer limit.'); // NEW
        await writeImmutable(filename, record); // CHANGE: publish only flushed complete records.
    }
    /** Content-addressed transfer records avoid repeating full photos in task snapshots. */ // NEW
    async function observationData(ctx, data) { // NEW
        assertContext(ctx); // NEW
        const ref = digest(canonical(data)), filename = path.join(ctx.directory, 'observations', ref + '-' + digest(ctx.session.deviceId).slice(0, 16) + '.json'); // NEW
        try { // NEW
            const old = await readJson(filename, p.MAX_BYTES), state = await identities.state(ctx.session.identityId); // NEW
            const device = state.devices.find(device => device.id === old.payload?.author); // NEW
            if (device && old.payload.kind === 'field-observation-data' && old.payload.identityId === ctx.session.identityId && old.payload.diagramId === ctx.entry.diagramId && old.payload.workerId === ctx.entry.workerId && digest(canonical(old.payload.data)) === ref && await globalThis.TrellisIdentityProtocol.verify(old, device.publicKey)) return ref; // NEW
            throw Error('A cached observation transfer record is invalid.'); // NEW
        } catch (error) { if (error.code !== 'ENOENT') throw error; } // NEW
        if (identities.session()?.identityId !== ctx.session.identityId) throw Error('The active identity changed.'); // NEW
        const record = await identities.signAction('field-observation-data', { diagramId: ctx.entry.diagramId, workerId: ctx.entry.workerId, ref, data }); // NEW
        assertContext(ctx, record); // CHANGE // NEW
        if (Buffer.byteLength(JSON.stringify(record)) > p.MAX_BYTES) throw Error('Observation exceeds its transfer limit.'); // NEW
        await writeImmutable(filename, record); return ref; // NEW
    } // NEW
    async function publishObservations(ctx, observations) { // NEW
        if (!observations) return undefined; // NEW
        if (observations.version !== 1 || !Array.isArray(observations.objects)) throw Error('Unsupported field observations.'); // NEW
        const objects = []; // NEW
        for (const object of observations.objects) { // NEW
            const comments = globalThis.TrellisPermissionCore.parseComments(object.discussion), pages = []; // NEW
            const records = []; // NEW
            for (const comment of comments) { // NEW
                const photos = []; // NEW
                for (const photo of comment.photos || []) photos.push({ ref: await observationData(ctx, { kind: 'photo', photo }) }); // NEW
                records.push({ ...comment, photos }); // NEW
            } // NEW
            for (let offset = 0; offset < records.length; offset += 20) pages.push(await observationData(ctx, { kind: 'comments', objectId: object.id, comments: records.slice(offset, offset + 20) })); // NEW
            const { discussion, ...summary } = object; // NEW
            objects.push({ ...summary, pages, discussionHash: digest(discussion) }); // NEW
        } // NEW
        return { ...observations, objects }; // NEW
    } // NEW
    async function publishWork(input) {
        const validated = p.validateWork(input.work), ctx = await context(validated.diagramId), work = { ...validated, name: ctx.entry.name }; // CHANGE: use the catalog display name in worker packages.
        if (work.workerId !== ctx.entry.workerId) throw new Error('Export only this identity’s linked worker information.');
        if (work.observations) work.observations = await publishObservations(ctx, work.observations); // NEW
        assertContext(ctx); // NEW
        const record = await identities.signAction('field-work', { work });
        assertContext(ctx, record); // NEW
        await writeRecord(path.join(ctx.directory, 'work'), record);
        return { ok: true, packageId: work.packageId, work }; // CHANGE: manual export uses the same worker package as automatic transport.
    }
    async function pendingUpdates(input) {
        const ctx = await context(input.diagramId);
        const records = await library.verifiedRecords(ctx.session.identityId, path.join(ctx.directory, 'updates'));
        const approvedDevices = new Set((await identities.state(ctx.session.identityId)).devices.map(device => device.id)); // NEW
        const published = await fs.readdir(path.join(ctx.directory, 'work')).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // NEW: automatic refresh starts only after this worker's first field publication.
        return { ok: true, enabled: published.some(name => /^[A-Za-z0-9_-]+\.json$/.test(name)), packages: records.map(record => { // CHANGE
            if (record.payload.kind !== 'task-updates') throw new Error('Unsupported field update record.');
            const updates = p.validateUpdates(record.payload.updates);
            if (updates.diagramId !== ctx.entry.diagramId || updates.workerId !== ctx.entry.workerId) throw new Error('Field updates belong to another garden or worker.');
            return { ...updates, senderAuthorized: approvedDevices.has(record.payload.author) }; // CHANGE: removed devices cannot apply newly arriving field updates.
        }) };
    }
    /** Manual files enter the same validated inbox and are never acknowledged here. */
    async function importUpdates(input) {
        const updates = p.validateUpdates(input.updates), ctx = await context(updates.diagramId);
        if (updates.workerId !== ctx.entry.workerId) throw new Error('Updates belong to another worker.');
        assertContext(ctx); const record = await identities.signAction('task-updates', { updates }); assertContext(ctx, record); // NEW
        await writeRecord(path.join(ctx.directory, 'updates'), record); // CHANGE
        return { ok: true, queued: true };
    }
    /** New command receipts must describe effects in the actual saved diagram, not only a ledger entry. */ // NEW
    async function verifyObservationEffects(ctx, work, objects) { // NEW
        const incoming = work.acknowledgments.filter(ack => ack.field === 'alert' && ack.status === 'applied'); // NEW
        if (!incoming.length) return; // NEW
        const previous = await library.verifiedRecords(ctx.session.identityId, path.join(ctx.directory, 'work')); // NEW
        const known = new Set(previous.filter(record => record.payload.kind === 'field-work' && record.payload.work?.diagramId === work.diagramId && record.payload.work?.workerId === work.workerId).flatMap(record => record.payload.work.acknowledgments || []).map(ack => ack.id)); // NEW
        const packets = (await pendingUpdates({ diagramId: work.diagramId })).packages; // NEW
        const operations = new Map(packets.filter(packet => packet.senderAuthorized !== false).flatMap(packet => packet.operations).map(op => [op.id, op])); // NEW
        const fresh = incoming.filter(ack => !known.has(ack.id)).sort((a, b) => p.compareVersions(a.version, b.version)); // NEW
        const lastModeration = new Map(), removed = new Set(fresh.map(ack => ack.result?.removedTaskId).filter(Boolean)); // NEW
        for (const ack of fresh) { // NEW
            const op = operations.get(ack.id); if (!op || op.field !== 'alert' || op.taskId !== ack.taskId || canonical(op.version) !== canonical(ack.version)) throw Error('Applied observation has no authorized signed request.'); // NEW
            const command = op.value, source = objects.get(op.taskId), raw = source?.getAttribute('trellis_comments_json') || ''; // NEW
            const item = globalThis.TrellisPermissionCore.parseComments(raw).find(item => item.id === command.alertId); // NEW
            if (command.type === 'post') { // NEW
                if (!item || item.authorUserId !== work.workerId || item.observedAt !== command.observedAt || canonical(item.photos || []) !== canonical(command.photos)) throw Error('Observation content is not durably saved.'); // NEW
                const body = /^<p>([\s\S]*)<\/p>$/.exec(item.html)?.[1]; // NEW
                if (body === undefined || /<(?!br\s*\/?>)/.test(body)) throw Error('Observation text is not durably saved.'); // NEW
                const text = new DOMParser().parseFromString('<text>' + body.replace(/<br\s*\/?>/g, '\n').replace(/&nbsp;/g, '&#160;') + '</text>', 'text/xml').documentElement.textContent; // NEW
                if (text !== (command.text || 'Photo observation')) throw Error('Observation text is not durably saved.'); // NEW
            } else if (command.type === 'createTask') { // NEW
                const task = objects.get(ack.result?.linkedTaskId); // NEW
                if (!task && !removed.has(ack.result?.linkedTaskId) || task && task.getAttribute('trellis_alert_source_json') !== JSON.stringify({ objectId: op.taskId, alertId: command.alertId })) throw Error('Linked task is not durably saved.'); // NEW
            } else if (command.type === 'deleteTask') { // NEW
                if (objects.has(command.linkedTaskId)) throw Error('Linked task deletion is not durably saved.'); // NEW
            } else lastModeration.set(JSON.stringify([op.taskId, command.alertId]), { command, item }); // NEW
        } // NEW
        for (const { command, item } of lastModeration.values()) { // NEW
            if (command.type === 'delete' ? !!item : !item || (command.type === 'resolve' ? item.resolvedAt === null : command.type === 'reopen' ? item.resolvedAt !== null : item.isAlert)) throw Error('Alert moderation is not durably saved.'); // NEW
        } // NEW
    } // NEW
    /** Verify the saved hash before publishing acknowledgments or refreshed previews. */
    async function acknowledge(input) {
        const work = p.validateWork(input.work), ctx = await context(work.diagramId);
        const listed = (await library.list()).gardens.find(entry => entry.diagramId === work.diagramId);
        if (!listed?.available || path.resolve(listed.path) !== path.resolve(input.path)) throw new Error('Acknowledgment does not match the managed garden.');
        const bytes = await fs.readFile(listed.path);
        if (crypto.createHash('sha256').update(bytes).digest('hex') !== input.savedHash) throw new Error('Save the applied updates before acknowledging them.');
        const diagram = inspectDiagram(bytes.toString('utf8')); // NEW: a valid file hash alone does not prove operation results were persisted.
        const saved = diagram.cells.map(cell => cell.node.getAttribute('trellis_field_acknowledgments_json')).filter(Boolean).flatMap(value => JSON.parse(value)); // NEW
        if (work.acknowledgments.some(ack => !saved.some(record => canonical(record) === canonical(ack)))) throw new Error('Acknowledgments are not present in the saved diagram.'); // NEW
        const objects = new Map(diagram.cells.map(cell => [cell.node.getAttribute('trellis_field_object_id'), cell.node])); // NEW
        await verifyObservationEffects(ctx, work, objects); // NEW
        for (const object of work.observations?.objects || []) { // NEW
            const savedObject = objects.get(object.id); if (!savedObject || (savedObject.getAttribute('trellis_comments_json') || '') !== object.discussion) throw Error('Observation snapshot is not durably saved.'); // NEW
        } // NEW
        for (const task of work.tasks) { // NEW: an applied ledger entry is insufficient if a command's actual field change was rejected.
            const fields = new Set(work.acknowledgments.filter(ack => ack.taskId === task.id && ack.status === 'applied' && ack.field !== 'alert').map(ack => ack.field)); // NEW
            if (!fields.size) continue; // NEW
            const node = objects.get(task.id); // NEW
            if (!node) throw new Error('Acknowledged task is absent from the saved diagram.'); // NEW
            const versions = JSON.parse(node.getAttribute('trellis_field_versions_json') || '{}'); // NEW
            for (const field of fields) if (p.compareVersions(versions[field], task.versions[field]) !== 0) throw new Error('Acknowledged field version is not durably saved.'); // NEW
            if (fields.has('progress') && (node.getAttribute('workflow_state') !== task.progress.state || (node.getAttribute('completed') || null) !== task.progress.completedDay)) throw new Error('Acknowledged progress is not durably saved.'); // NEW
            if (fields.has('annotation') && p.normalizeAnnotation(node.getAttribute('card_note')) !== task.annotation) throw new Error('Acknowledged annotation is not durably saved.'); // NEW
        } // NEW
        return publishWork({ work });
    }
    return { publishWork, pendingUpdates, importUpdates, acknowledge };
}
