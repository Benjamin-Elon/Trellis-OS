/** Project-to-project transfers. Each leg is an ordinary signed workspace command.
 * The receiving project first records an immutable, non-spendable intent. The
 * source's accepted debit is the decision. A retry can only deliver that debit. */
import { canonical, digest } from './trellis-share-protocol.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seed_Matching_Core.js';
import { purchasingFacts } from './trellis-procurement-projection.js';
import { supplyBook, materialNeeds, materialKey, quantity, round } from './trellis-supplies.js';

const check = (ok, message) => { if (!ok) throw new Error(message); };
const key = row => JSON.stringify([row.section, row.ref, row.varietyRef || '', row.variant || '', row.unit]);
const total = (map, id, n) => map.set(id, round((map.get(id) || 0) + n));
const ownTool = row => row.status === 'owned' && (!row.acquisitionMode || row.acquisitionMode === 'owned');
const toolFields = ['id', 'name', 'category', 'type', 'taskTypeIds', 'capabilityIds', 'taskTypeLinksVersion', 'efficiencyEffects'];
const toolDefinition = row => Object.fromEntries(toolFields.filter(k => row[k] !== undefined).map(k => [k, structuredClone(row[k])]));
const stockShape = row => ({ section: row.section, ref: row.ref, varietyRef: row.varietyRef || '', variant: row.variant || '', name: row.name || row.ref, unit: row.unit });

export function availableSupplies(workspace, xml, year, references) {
    const S = globalThis.TrellisSeedsCore, P = globalThis.TrellisProcurementCore;
    const facts = purchasingFacts(xml, workspace, year);
    const balance = S.planningStatus(workspace.seeds, workspace.plans, references);
    const seedSpare = new Map();
    if (balance.protectionKnown) {
        const rows = globalThis.TrellisSeedMatchingCore.annual({ workspace,year,references,requirements:facts.requirements,
            earlier:facts.earlierSeeds,future:facts.futureSeeds });
        for (const row of rows) seedSpare.set(row.id,row.spare);
    }
    const book = supplyBook(workspace), result = [], held = new Map(), all = new Map();
    const names = new Map(facts.materials.map(r => [r.varietyRef || r.ref, r.name]));
    for (const req of facts.requirements) total(held, key(req), req.quantity);
    for (const req of facts.otherRequirements || []) total(held, key(req), req.quantity);
    for (const row of materialNeeds(book, facts.features, null)) {
        if (row.issue) held.set(key(row),Infinity);
        else total(held,key(row),row.required);
    }
    function offer(row, count, limit = count) {
        const id = key(row), available = round(Math.min(limit, count - (held.get(id) || 0)));
        if (available > 0) result.push({ ...row, id, available });
    }
    if (balance.protectionKnown) for (const row of balance.availability) {
        const item = workspace.seeds.items.find(i => S.key(i) === S.key(row));
        if (!item || item.stockEntered === false) continue;
        const ref = row.cropRef, varietyRef = row.varietyRef || '';
        offer({ section: 'seeds', ref, varietyRef, name: names.get(varietyRef || ref) || ref, unit: 'seed' },
            item.seeds - row.reserved, Math.min(row.available,seedSpare.get(S.key(row)) || 0));
    }
    for (const record of Object.values(workspace.procurement.starters.reservations)) total(all, record.key, record.quantity);
    for (const item of workspace.procurement.starters.items) {
        const row = { section: 'starters', ref: item.cropRef, varietyRef: item.varietyRef, name: item.name, unit: 'plant', variant: item.variant || '' };
        offer(row, item.plants, item.plants - (all.get(P.stockKey(item)) || 0));
    }
    for (const item of workspace.procurement.irrigation.items)
        offer({ section: 'irrigation', ref: item.ref, unit: item.unit, name: item.name }, item.quantity);
    for (const item of book.materials) offer({ section: 'materials', ref: item.id, unit: item.unit, name: item.name }, item.quantity);
    for (const item of workspace.equipment.items.filter(ownTool)) {
        if (facts.assignedTools?.includes(item.id) || item.available === false || item.disabled) continue;
        offer({ section: 'equipment', ref: item.id, unit: 'each', name: item.name || item.id, definition: toolDefinition(item) }, item.quantity ?? 1);
    }
    return result;
}

export function transferNeeds(bom, materials) {
    const needs = new Map();
    for (const row of [...bom.rows, ...materials]) {
        if (!(row.needed > 0)) continue;
        const id = key(row), prior = needs.get(id);
        needs.set(id, { ...stockShape(row), id, needed: round((prior?.needed || 0) + row.needed),
            review: Boolean(row.blocker || row.issue && row.section === 'materials' || prior?.review) });
    }
    return [...needs.values()];
}

export function transferBill(needs, lines) {
    const rows = new Map(needs.map(row => [row.id, { ...row, supplied: 0, outstanding: row.needed, extra: 0 }]));
    for (const item of lines) {
        const row = rows.get(item.id) || { ...stockShape(item), id: item.id, needed: 0 };
        rows.set(item.id, { ...row, supplied: item.quantity, outstanding: Math.max(0, round(row.needed - item.quantity)),
            extra: Math.max(0, round(item.quantity - row.needed)) });
    }
    return [...rows.values()];
}

export function selectSupplies(offers, selection) {
    check(Array.isArray(selection) && selection.length && selection.length <= 1000, 'Choose supplies to transfer.');
    const available = new Map(offers.map(row => [row.id, row]));
    return selection.map(line => {
        const item = available.get(line.id);
        check(item && line.quantity > 0 && line.quantity <= item.available, 'Available stock changed. Review the entire transfer.');
        available.delete(line.id);
        return { ...stockShape(item), id: item.id, ...(item.definition ? { definition: item.definition } : {}),
            quantity: quantity(line.quantity, item.unit) };
    });
}

function move(workspace, lines, sign, references) {
    const P = globalThis.TrellisProcurementCore;
    for (const item of lines) {
        const { ref, section, unit, name, variant, varietyRef } = item;
        const change = sign * quantity(item.quantity, unit);
        check(key(item) === item.id && item.quantity > 0, 'Invalid transfer line.');
        if (section === 'equipment') {
            const list = workspace.equipment.items, existing = list.find(row => row.id === ref);
            check(item.definition?.id === ref && unit === 'each', 'Review the tool definition.');
            if (existing) {
                check(ownTool(existing) && canonical(toolDefinition(existing)) === canonical(item.definition), 'Resolve the equipment definition before transferring.');
                const count = (existing.quantity ?? 1) + change;
                check(count >= 0, 'Tool quantity changed.');
                if (!count) list.splice(list.indexOf(existing), 1);
                else existing.quantity = count;
            } else {
                check(change > 0, 'The tool is no longer available.');
                list.push({ ...toolDefinition(item.definition), quantity: change, status: 'owned', acquisitionMode: 'owned' });
            }
        } else if (section === 'materials') {
            const list = workspace.supplies.materials;
            let material = list.find(row => row.id === ref);
            check(materialKey(name, unit) === ref, 'Review this material and unit.');
            if (!material) {
                check(change > 0, 'The material is no longer available.');
                list.push(material = { id: ref, name, unit, quantity: 0 });
            }
            material.quantity = round(material.quantity + change);
        } else {
            check(['seeds','starters','irrigation'].includes(section), 'Unknown stock category.');
            const id = P.resource(item), count = P.balances(workspace)[id] || 0;
            if (section === 'irrigation' && change > 0 && !workspace.procurement.irrigation.items.some(r => r.ref === ref)) {
                workspace.procurement.irrigation.items.push({ id: ref, ref, unit, quantity: 0, initialized: true, name });
            }
            P.applyStock(workspace, { action: 'stock.set', data: { section, ref, varietyRef, variant, name, unit,
                quantity: round(count + change) } }, references);
        }
    }
}

export const transferHash = ticket => digest(canonical(ticket));
export function applyTransfer(previous, command, actor, xml, references, timestamp) {
    const workspace = structuredClone(previous), project = workspace.scope.projectId;
    check(workspace.scope.projectOwnership === 1, 'Transfers require unified projects.');
    const book = workspace.supplies = supplyBook(workspace);
    const { ticket, action } = command;
    check(ticket?.from && ticket.to && ticket.from !== ticket.to && /^transfer-[a-f0-9]{64}$/.test(ticket.id), 'Choose two different projects.');
    const incoming = !['send','decline'].includes(action), prior = book.transfers.find(row => row.id === ticket.id);
    check(project === (incoming ? ticket.to : ticket.from), 'The selected project changed.');
    const hash = transferHash(ticket);
    if (prior && (prior.hash !== hash || prior.state !== 'pending')) throw Error('Transfer already decided. Refresh the original transfer.');
    if (action === 'decline') {
        check(!prior, 'This transfer already has a decision.');
        book.transfers.push({ id:ticket.id, hash, state:'declined', actor, at:timestamp });
    } else if (action === 'cancel') {
        check(prior?.state === 'pending', 'Transfer is no longer pending.');
        prior.state = 'cancelled';
        prior.at = timestamp;
    } else if (action === 'prepare' || action === 'send') {
        check(ticket.actor === actor && !prior, 'Transfer author changed.');
        if (incoming) {
            const dryRun = structuredClone(workspace);
            move(dryRun, ticket.lines, 1, references);
            globalThis.TrellisOwnerWorkspaceCore.normalize(dryRun);
            book.transfers.push({ id: ticket.id, hash, state: 'pending', ticket, at: timestamp });
        } else {
            const allowed = selectSupplies(availableSupplies(workspace, xml, ticket.year, references), ticket.lines);
            check(canonical(allowed) === canonical(ticket.lines), 'The source selection changed. Review it again.');
            move(workspace, allowed, -1, references);
            book.transfers.push({ id: ticket.id, hash, state: 'sent', to: ticket.to, actor, lines: allowed, at: timestamp });
        }
    } else {
        check(action === 'receive' && prior?.state === 'pending', 'No matching transfer is awaiting delivery.');
        move(workspace, prior.ticket.lines, 1, references);
        prior.state = 'received';
        prior.at = timestamp;
    }
    return workspace;
}

/** Transport is injected so failure tests can drop a reply at every durable boundary. */
export async function settleTransfer(ticket, { read, write }, resume = false) {
    const hash = transferHash(ticket);
    const lookup = async project => {
        const snapshot = await read(project), record = snapshot.transfers.find(t => t.id === ticket.id);
        check(!record || record.hash === hash, 'Transfer identity was reused with different contents.');
        return { ...snapshot, record };
    };
    let target = await lookup(ticket.to);
    if (target.record?.state === 'received') return target.record;
    check(target.record?.state !== 'cancelled', 'Stock changed before confirmation. Review the selection again.');
    if (!target.record) {
        check(!resume && target.revision === ticket.targetRevision, 'Receiving inventory changed. Review the transfer.');
        const source = await lookup(ticket.from);
        check(source.revision === ticket.sourceRevision && !source.record, 'Source inventory changed. Review the transfer.');
        await write(ticket.to, 'prepare', ticket, target.revision);
        target = await lookup(ticket.to);
    }
    check(target.record?.state === 'pending', 'Checking transfer. Wait for both projects to sync.');
    let source = await lookup(ticket.from);
    if (!source.record) {
        // A stale local read must never cancel a debit that may have committed
        // elsewhere. Obtain an exclusive decision from the source first.
        const action = source.revision === ticket.sourceRevision ? 'send' : 'decline';
        await write(ticket.from, action, ticket, source.revision);
        source = await lookup(ticket.from);
    }
    if (source.record?.state === 'declined') {
        await write(ticket.to,'cancel',ticket,target.revision);
        throw Error('Source inventory changed. Review the selection again.');
    }
    check(source.record?.state === 'sent', 'Checking transfer. Wait for the source project to sync.');
    target = await lookup(ticket.to);
    if (target.record?.state !== 'received') await write(ticket.to, 'receive', ticket, target.revision);
    const result = (await lookup(ticket.to)).record;
    check(result?.state === 'received', 'Checking transfer. Wait for the receiving project to sync.');
    return result;
}
