/** Retired sowings retain exact effects in the accepted archive and bounded protection totals for published years. */ // CHANGE
import { digest } from './trellis-share-protocol.js'; // CHANGE
const S = globalThis.TrellisSeedsCore;
const W = globalThis.TrellisOwnerWorkspaceCore; // CHANGE

/** The caller owns the project's serialized acceptance queue and publishes the returned root with its workspace. */ // CHANGE
export function createOwnerAccountingHistory({ archive, seal, open }) { // CHANGE
    async function entry(root, id) { // CHANGE
        const address = root && (await archive.lookup(root, id)).value; if (!address) return null; // CHANGE
        const head = await archive.readHead(address), value = await open(head, address); // CHANGE
        if (head.id !== id || value?.id !== id) throw new Error('The owner accounting archive changed its accepted identity.'); // CHANGE
        return value; // CHANGE
    } // CHANGE
    async function store(root, value) { // CHANGE
        const address = await archive.storeHead({ id: value.id, ...await seal(value, value.id) }); // CHANGE
        return (await archive.prepare(root || null, value.id, address)).afterRoot; // CHANGE
    } // CHANGE
    /** Only tasks absent from the accepted graph retire; restored tasks recover their own original revision. */ // CHANGE
    async function reconcile(previous, proposed, tasks) { // CHANGE
        const before = structuredClone(previous), next = structuredClone(proposed), active = new Set(tasks.map(task => task.id)), totals = new Map(); let root = previous.historyRoot || null, changed = false; // CHANGE
        const yearKey = year => 'sowing-year-' + digest(String(year)), taskKey = id => 'sowing-effect-' + digest(id); // CHANGE
        async function yearTotal(year) { // CHANGE
            if (!totals.has(year)) { // CHANGE
                const id = yearKey(year), saved = await entry(root, id); // CHANGE
                if (saved && (saved.kind !== 'retired-sowing-year' || saved.year !== year)) throw new Error('The retained sowing totals changed their year.'); // CHANGE
                totals.set(year, saved || { id, kind: 'retired-sowing-year', year, totals: {} }); // CHANGE
            } // CHANGE
            return totals.get(year); // CHANGE
        } // CHANGE
        async function account(row, direction) { // CHANGE
            if (!row.active) return; // CHANGE
            const record = await yearTotal(row.year), key = S.key(row), amount = row.plannedSeeds ?? row.seeds, total = (record.totals[key] || 0) + direction * amount; // CHANGE
            if (!Number.isSafeInteger(total) || total < 0) throw new Error('Retained sowing protection disagrees with its exact task effect.'); // CHANGE
            if (total) record.totals[key] = total; else delete record.totals[key]; // CHANGE
            if (row.mix) {
                record.mixed ||= {};
                const used = (record.mixed[key] || 0) + direction * row.mix.seeds;
                if (!Number.isSafeInteger(used) || used < 0) throw new Error('Retired seed mix disagrees with the sowing record.');
                if (used) record.mixed[key] = used; else delete record.mixed[key];
            }
        } // CHANGE
        W.alignUsage(before.seeds.usage, tasks);
        for (const task of tasks) if (!before.seeds.usage[task.id]) { // CHANGE
            const identity = W.sowingIdentity(task.id);
            const saved = await entry(root, taskKey(identity)) ||
                (identity !== task.id && await entry(root, taskKey(task.id))); // CHANGE
            if (!saved) continue; // CHANGE
            if (saved.kind !== 'retired-sowing-effect' || W.sowingIdentity(saved.taskId) !== identity || saved.effect?.id !== saved.taskId) throw new Error('The retained sowing effect changed its task.'); // CHANGE
            await account(saved.effect, -1);
            before.seeds.usage[task.id] = saved.taskId === task.id ? saved.effect :
                { ...saved.effect, id: task.id, gardenKey: task.gardenKey };
            changed = true;
        } // CHANGE
        for (const [id, effect] of Object.entries(before.seeds.usage)) if (!active.has(id)) { // CHANGE
            await account(effect, 1); root = await store(root, { id: taskKey(W.sowingIdentity(id)), kind: 'retired-sowing-effect', taskId: id, effect }); // CHANGE
            delete before.seeds.usage[id]; changed = true; // CHANGE
        } // CHANGE
        if (changed) for (const value of totals.values()) root = await store(root, value); // CHANGE
        const archivedUsage = {}, archivedMix = {}; // CHANGE
        for (const plan of Object.values(next.plans)) { // CHANGE
            const value = await yearTotal(Number(plan.year)); // CHANGE
            if (Object.keys(value.totals).length) archivedUsage[value.year] = value.totals; // CHANGE
            if (Object.keys(value.mixed || {}).length) archivedMix[value.year] = value.mixed;
        } // CHANGE
        for (const value of [before, next]) { // CHANGE
            value.seeds.usage = structuredClone(before.seeds.usage); // CHANGE
            if (Object.keys(archivedUsage).length) value.seeds.archivedUsage = structuredClone(archivedUsage); else delete value.seeds.archivedUsage; // CHANGE
            if (Object.keys(archivedMix).length) value.seeds.archivedMix = structuredClone(archivedMix); else delete value.seeds.archivedMix;
            if (root) value.historyRoot = root; // CHANGE
        } // CHANGE
        return { previous: before, proposed: next }; // CHANGE
    } // CHANGE
    return { reconcile }; // CHANGE
} // CHANGE
