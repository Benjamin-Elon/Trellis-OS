/** Private project materials. Published task lines contain only the requirement
 * identifier, name, unit and planned amount. Balances and orders stay here. */
import '../../drawio/src/main/webapp/js/trellis-spatial.js';
import '../../drawio/src/main/webapp/js/trellis-irrigation-core.js';
import { canonical, digest } from './trellis-share-protocol.js';
const check = (ok, message) => { if (!ok) throw Error(message); };
const measures = new Map(Object.entries({
    each: ['count', 1], plant: ['count',1], seed: ['count',1],
    m: ['length', 1], cm: ['length', 0.01], ft: ['length', 0.3048],
    'm²': ['area', 1], 'ft²': ['area', 0.09290304],
    L: ['volume',1], 'm³': ['volume',1000], 'yd³': ['volume',764.554857984],
    kg: ['weight',1], g: ['weight',0.001], t: ['weight',1000], lb: ['weight',0.45359237]
}));
export const round = value => Number(value.toFixed(9));
export function quantity(n, unit = 'L') {
    check(measures.has(unit) && Number.isFinite(n) && n >= 0 && n <= 1e12 && round(n) === n &&
        (measures.get(unit)[0] !== 'count' || Number.isSafeInteger(n)), 'Enter a valid quantity in the selected unit.');
    return n;
}
const text = (s, max = 140) => {
    check(typeof s === 'string' && s.trim() && s.length <= max && !/[\x00-\x1f]/.test(s), 'Enter a name or reference.');
    return s.trim();
};
export const materialKey = (name, unit) => 'material-' + digest(JSON.stringify([text(name).normalize('NFC').toLowerCase(), unit]));
export function supplyBook(workspace) {
    return structuredClone(workspace.supplies || { version: 1, materials: [], requirements: [], orders: [], usage: {}, transfers: [], history: [] });
}
export function convert(amount, from, to, kgPerLitre) {
    quantity(amount, from);
    const [a, x] = measures.get(from), [b, y] = measures.get(to) || [];
    if (a === b) return round(amount * x / y);
    check([a,b].sort().join() === 'volume,weight' && Number.isFinite(kgPerLitre) && quantity(kgPerLitre) > 0, 'Enter a product-specific weight per litre for this conversion.');
    return round(amount * x * (a === 'volume' ? kgPerLitre : 1 / kgPerLitre) / y);
}
export function orderSuggestion(need, unit, product) {
    const pack = convert(product.size, product.unit, unit, product.kgPerLitre);
    const increment = quantity(product.increment), min = quantity(product.minimum);
    check(pack > 0 && increment > 0 && ['packaged', 'bulk'].includes(product.mode), 'Enter the supplier’s contents and selling increment.');
    if (product.mode === 'packaged') { quantity(increment, 'each'); quantity(min, 'each'); }
    const count = need ? round(Math.ceil(round(Math.max(min, quantity(need, unit) / pack) / increment)) * increment) : 0;
    const total = quantity(round(count * pack), unit);
    check(total >= need, 'Choose an increment that covers the shortage.');
    return { count, total, surplus: round(total - need) };
}

export function designFeatures(cells) {
    const features = [];
    for (const cell of Object.values(cells)) {
        const a = cell.attributes, scale = globalThis.TrellisSpatial.metresPerUnit;
        if (a.workflow_state || a.task_type_id || a.kanban_card || a.board_key || a.lane_key || cell.layer || cell.root) continue;
        const name = a.bed_name || a.plant_name || a.garden_name || a.label || a.title || a.name || cell.id;
        const find = key => cell.geometry?.children?.find(child => child.attributes?.as === key);
        if (cell.edge) {
            // Only stored routes with both endpoints have an unambiguous length.
            if (cell.source || cell.target || /(^|;)curved=1(;|$)/.test(cell.style || '')) continue;
            const xy = node => node?.attributes && ({x:Number(node.attributes.x ?? 0), y:Number(node.attributes.y ?? 0)});
            const points = [find('sourcePoint'), ...(find('points')?.children || []), find('targetPoint')].map(xy);
            const length = globalThis.TrellisIrrigationCore.routeLength(points,scale);
            if (length) features.push({ key:cell.key, name:String(name).slice(0,120), count:0, area:0, length:round(length), perimeter:0 });
            continue;
        }
        const g = (cell.collapsed === '1' && find('alternateBounds')?.attributes) || cell.geometry?.attributes || {};
        const width = Number(g.width) * scale, height = Number(g.height) * scale;
        const count = Number(a.plant_count || 0);
        if (!(width > 0 && height > 0 || count > 0)) continue;
        const ellipse = /(^|;)(shape=)?ellipse(;|$)/.test(cell.style || '');
        const area = ellipse ? Math.PI * width * height / 4 : width * height;
        const perimeter = ellipse ? Math.PI / 2 * (3 * (width + height) - Math.sqrt((3 * width + height) * (width + 3 * height))) : 2 * (width + height);
        features.push({ key: cell.key, name: String(name).slice(0,120), count, area: round(area || 0),
            length: round(Math.max(width, height) || 0), perimeter: round(perimeter || 0) });
    }
    return features;
}
export function estimate(req, unit, features) {
    const rate = quantity(req.rate);
    if (req.method === 'manual') return quantity(rate, unit);
    const feature = features.find(f => f.key === req.feature);
    check(feature && rate > 0, 'Review the linked feature and measurement.');
    const { area, length, perimeter, count } = feature;
    const base = { depth: area, area, length, perimeter, count, posts: length }[req.method];
    check(base > 0, 'This feature has no usable measurement.');
    if (req.method === 'depth') return convert(round(area * rate * 10), 'L', unit);
    if (req.method === 'posts') {
        check(unit === 'each', 'Use individual units for posts.');
        return Math.ceil(round(length / rate)) + (req.endPost === false ? 0 : 1);
    }
    if (['length','perimeter'].includes(req.method)) return convert(round(base * rate), 'm', unit);
    return quantity(round(base * rate), unit);
}

export function materialNeeds(book, features = [], year) {
    const lines = [];
    for (const m of book.materials) {
        let required = 0, issue = '';
        const requirements = [];
        for (const req of book.requirements.filter(r => r.ref === m.id && (!year || r.year === year))) {
            if (Object.values(book.usage).some(row => row.active && row.lines.some(line => line.id === req.id))) continue;
            try {
                const amount = estimate(req, m.unit, features);
                required = round(required + amount);
                requirements.push({ ...req, amount });
            } catch (error) { issue = error.message; requirements.push({ ...req, issue }); }
        }
        const onOrder = round(book.orders.filter(o => o.ref === m.id && o.state === 'ordered').reduce((n, o) => n + o.total - o.received, 0));
        lines.push({ section:'materials', ref:m.id, name:m.name, unit:m.unit, required, quantity:m.quantity,
            available: issue ? 0 : Math.max(0, round(m.quantity - required)), onOrder,
            needed: Math.max(0, round(required - Math.max(0, m.quantity) - onOrder)), issue, requirements });
    }
    return lines;
}

export function editSupplies(previous, { action, data }, actor, at, features) {
    const workspace = structuredClone(previous);
    check(workspace.scope.projectOwnership === 1, 'Manage materials in a unified project.');
    const book = workspace.supplies = supplyBook(workspace);
    const entry = { action, actor, at };
    let item = book.materials.find(m => m.id === data.ref);
    if (action === 'material.add') {
        const name = text(data.name), unit = data.unit, id = materialKey(name,unit);
        check(!['plant','seed'].includes(unit) && !book.materials.some(m => m.id === id), 'Choose a distinct material and unit.');
        book.materials.push(item = { name, unit, id, quantity: quantity(data.quantity,unit) });
    } else {
        check(item, 'Choose an existing material.');
        const { unit, id: ref } = item;
        const amount = n => quantity(n,unit);
        if (action === 'material.count') {
            entry.before = item.quantity;
            entry.reason = text(data.reason || 'Physical count');
            item.quantity = amount(data.quantity);
        } else if (action === 'material.delivery') {
            const delta = amount(data.quantity);
            check(delta > 0, 'Enter the newly received quantity.');
            entry.before = item.quantity;
            entry.reason = text(data.reason || 'Missed delivery');
            entry.delta = delta;
            item.quantity = round(item.quantity + delta);
        } else if (action === 'material.requirement' || action === 'material.remove') {
            const id = text(data.id), index = book.requirements.findIndex(r => r.id === id);
            check(index < 0 || book.requirements[index].ref === ref, 'The selected material changed.');
            check(!Object.values(book.usage).some(row => row.active && row.lines.some(line => line.id === id)), 'Reopen the task before changing this requirement.');
            if (action === 'material.remove') {
                check(index >= 0, 'Requirement already removed.');
                book.requirements.splice(index,1);
            } else {
                check(/^[A-Za-z0-9_.:-]{1,140}$/.test(id), 'Choose a valid requirement identifier.');
                const req = { id, ref, year: data.year, method: data.method, rate: data.rate, feature: data.feature || '', endPost: data.endPost !== false };
                check(Number.isInteger(req.year) && req.year >= 1900 && req.year <= 9999, 'Choose a valid planning year.');
                check(['manual','depth','area','length','perimeter','posts','count'].includes(req.method) && estimate(req,unit,features) > 0, 'Enter a positive material requirement.');
                book.requirements.splice(index < 0 ? book.requirements.length : index,index < 0 ? 0 : 1,req);
            }
        } else if (action === 'material.order') {
            const id = text(data.id), supplier = text(data.supplier), p = data.product;
            check(!book.orders.some(o => o.id === id), 'This order already exists.');
            const need = materialNeeds(book,features,data.year).find(m => m.ref === ref);
            const product = { mode:p.mode, size:p.size, unit:p.unit, minimum:p.minimum, increment:p.increment, ...(p.kgPerLitre ? { kgPerLitre:p.kgPerLitre } : {}) };
            const suggested = orderSuggestion(need.needed,unit,product);
            check(!need.issue && suggested.total > 0 && suggested.total === data.total, 'The suggested order changed. Review it before placing.');
            book.orders.push({ id, ref, name:item.name, supplier, product, unit, ...suggested, received:0, state:'ordered', actor, at });
        } else if (['material.receipt','material.cancel','material.close','material.correct'].includes(action)) {
            const order = book.orders.find(o => o.id === data.id && o.ref === ref);
            const correcting = action === 'material.correct';
            check(order && (order.state === 'ordered' || correcting && order.state === 'received'), 'Choose an open material order.');
            if (action === 'material.cancel' || action === 'material.close') {
                order.state = action === 'material.cancel' ? 'cancelled' : 'closed';
            } else {
                const received = amount(data.received), delta = round(received - order.received);
                check(correcting ? delta < 0 : delta > 0, 'Enter the new cumulative receipt.');
                check(received <= order.total || (order.product.mode === 'bulk' && data.overdelivery === true), 'Confirm the measured bulk overdelivery.');
                if (data.counted !== true || correcting) item.quantity = round(item.quantity + delta);
                order.received = received;
                order.state = received >= order.total ? 'received' : 'ordered';
                Object.assign(entry, { delta, orderId:order.id, counted:data.counted === true });
            }
        } else throw Error('Unknown material operation.');
    }
    book.history.push({ ...entry, ref:item.id, balance:item.quantity });
    return workspace;
}

/** Apply a change in recorded usage, including corrections and reopenings. An
 * absent task retains its old history and never silently refunds supplies. */
export function reconcileMaterials(workspace, cells, actor, at) {
    const book = workspace.supplies;
    if (!book) return;
    const active = new Set();
    for (const cell of Object.values(cells)) {
        const a = cell.attributes, prior = book.usage[cell.key];
        if (a.kanban_card !== '1') continue;
        if (!a.trellis_material_plan_json && !prior) {
            check(!a.trellis_material_usage_json, 'Link the task to a material before recording usage.');
            continue;
        }
        const done = !!a.completed || a.workflow_state === 'DONE';
        const plan = JSON.parse(a.trellis_material_plan_json || '[]');
        const actual = JSON.parse(a.trellis_material_usage_json || '[]');
        check(Array.isArray(plan) && plan.length <= 50 && Array.isArray(actual) && actual.length <= 50, 'Invalid task material list.');
        if (prior?.active && done && !plan.length) throw Error('Reopen this task before removing its materials.');
        const lines = plan.map(line => {
            const req = book.requirements.find(r => r.id === line.id);
            const item = book.materials.find(m => m.id === req?.ref);
            check(item && item.unit === line.unit && typeof line.name === 'string' && line.name.length > 0 && line.name.length <= 140, 'Review the linked material in Stock.');
            quantity(line.amount,item.unit);
            const recorded = actual.find(r => r.id === line.id);
            check(!recorded || recorded.unit === item.unit, 'The material unit changed.');
            return { id:line.id, ref:item.id, unit:item.unit, amount:quantity(recorded ? recorded.amount : line.amount,item.unit) };
        });
        check(new Set(lines.map(r=>r.id)).size === lines.length && (!done || !actual.length ||
            (actual.length === lines.length && lines.every(l => actual.some(r=>r.id===l.id)))), 'Review the materials used on this task.');
        for (const line of lines) {
            check(!active.has(line.id), 'A material requirement is already linked to another task.');
            active.add(line.id);
        }
        if (!done && !prior?.active || done && prior?.active && canonical(prior.lines) === canonical(lines)) continue;
        if (prior?.active) for (const old of prior.lines) {
            const item = book.materials.find(m => m.id === old.ref);
            item.quantity = round(item.quantity + old.amount);
        }
        if (done) for (const line of lines) {
            const item = book.materials.find(m => m.id === line.ref);
            item.quantity = round(item.quantity - line.amount);
        }
        book.usage[cell.key] = { active:done, lines, actor, at };
        book.history.push({ action:done ? 'usage' : 'reopen', task:cell.key, actor, at, lines });
    }
}
