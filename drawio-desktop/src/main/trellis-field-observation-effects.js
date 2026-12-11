/** Durable observation receipts describe actual saved effects, using the same rules for interactive and automatic processing. */ // NEW
import { DOMParser } from '@xmldom/xmldom'; // NEW
import { canonical } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-field-protocol.js'; // NEW
export function verifyFieldObservationEffects(work, objects, known, packets) { // NEW
    const incoming = work.acknowledgments.filter(ack => ack.field === 'alert' && ack.status === 'applied'); // NEW
    const operations = new Map(packets.filter(packet => packet.senderAuthorized !== false).flatMap(packet => packet.operations).map(op => [op.id, op])); // NEW
    const fresh = incoming.filter(ack => !known.has(ack.id)).sort((a, b) => globalThis.TrellisFieldProtocol.compareVersions(a.version, b.version)); // NEW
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
    for (const { command, item } of lastModeration.values()) if (command.type === 'delete' ? !!item : !item || (command.type === 'resolve' ? item.resolvedAt === null : command.type === 'reopen' ? item.resolvedAt !== null : item.isAlert)) throw Error('Alert moderation is not durably saved.'); // NEW
} // NEW
