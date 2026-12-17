const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const vm = require('node:vm'); // NEW
const test = require('node:test'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const { loadSchedulerHooks, makePlant, makeCity } = require('./helpers/garden-scheduler-harness.cjs'); // NEW
const plugins = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW
const coreSource = fs.readFileSync(path.join(plugins, 'Garden_Scheduler_Shared_Core.js'), 'utf8'); // NEW
const sandbox = { window: {} }; vm.runInNewContext(coreSource, sandbox); // NEW
const core = sandbox.window.USL.scheduler.sharedCore; // NEW
const annual = { sow_date: '2026-01-01', germ_date: '2026-01-11', harvest_start: '2026-01-31', harvest_end: '2026-02-10', method_id: 'direct_sow.field' }; // NEW
const estimate = (date, attrs = annual, context = {}) => core.calculatePlantGrowthState(attrs, context, date); // NEW

test('annual stage boundaries reset percentages and harvest end is exclusive', () => { // NEW
    for (const [date, stage, percentage] of [['2025-12-31', 'planned', null], ['2026-01-01', 'seed', 0], ['2026-01-06', 'seed', 50], ['2026-01-11', 'growing', 0], ['2026-01-31', 'harvest', 0], ['2026-02-05', 'harvest', 50], ['2026-02-10', 'complete', null]]) { // NEW
        const state = estimate(date); assert.equal(state.stage, stage); assert.equal(state.percentage, percentage); // NEW
    } // NEW
    assert.equal(estimate('2026-02-05').areaRatio, 1); assert.equal(estimate('2026-02-20').areaRatio, 1); // NEW
}); // NEW

test('overall readiness includes the seed stage while completion counts down to harvest end', () => { // CHANGE
    for (const [date, overall, remaining] of [['2025-12-31', 0, 41], ['2026-01-01', 0, 40], ['2026-01-06', 17, 35], ['2026-01-11', 33, 30], ['2026-01-21', 67, 20], ['2026-01-31', 100, 10], ['2026-02-05', 100, 5], ['2026-02-10', 100, 0], ['2026-02-20', 100, 0]]) { // CHANGE
        const state = estimate(date); // CHANGE
        assert.equal(state.overallPercentage, overall, date); assert.equal(state.daysUntilCompletion, remaining, date); // CHANGE
    } // CHANGE
    const harvest = estimate('2026-02-05'); assert.equal(harvest.reason, ''); assert.equal(harvest.percentage, 50); // CHANGE
    const skippedHarvest = estimate('2026-01-31', { ...annual, harvest_end: annual.harvest_start }); // CHANGE
    assert.equal(skippedHarvest.stage, 'complete'); assert.equal(skippedHarvest.daysUntilCompletion, 0); // CHANGE
}); // CHANGE

test('completion uses calendar days across years, leap days and daylight-saving boundaries', () => { // CHANGE
    for (const [today, sow, germ, harvest, end, remaining] of [ // CHANGE
        ['2025-12-31', '2025-12-01', '2025-12-11', '2026-01-01', '2026-01-10', 10], // CHANGE
        ['2024-02-28', '2024-02-01', '2024-02-05', '2024-02-20', '2024-03-01', 2], // CHANGE
        ['2026-03-08', '2026-03-01', '2026-03-02', '2026-03-07', '2026-03-10', 2] // CHANGE
    ]) { // CHANGE
        assert.equal(estimate(today, { ...annual, sow_date: sow, germ_date: germ, harvest_start: harvest, harvest_end: end }).daysUntilCompletion, remaining, today); // CHANGE
    } // CHANGE
}); // CHANGE

test('GDD drives linear area, pauses in cold periods and normalizes to the saved harvest date', () => { // NEW
    const rates = {}; for (let day = 11; day < 31; day++) rates['2026-01-' + day] = day < 21 ? 0 : 10; // NEW
    assert.equal(estimate('2026-01-21', annual, { dailyRates: rates }).percentage, 0); // NEW
    const halfway = estimate('2026-01-26', annual, { dailyRates: rates }); // NEW
    assert.equal(halfway.percentage, 50); assert.equal(halfway.areaRatio, 0.505); assert.equal(halfway.basis, 'scheduled climate GDD'); // NEW
    assert.ok(Math.abs(Math.sqrt(halfway.areaRatio) - 0.71063352) < 1e-7); // NEW
    assert.equal(estimate('2026-01-31', annual, { dailyRates: rates }).areaRatio, 1); // NEW
}); // NEW

test('missing, incomplete and zero GDD use explicit date fallbacks; missing germination skips seed', () => { // NEW
    for (const dailyRates of [undefined, {}, { 1: 0 }, { '2026-01-11': 10 }]) { // NEW
        const state = estimate('2026-01-21', annual, { dailyRates }); assert.equal(state.percentage, 50); assert.match(state.reason, /using elapsed stage days/); // NEW
    } // NEW
    const state = estimate('2026-01-16', { ...annual, germ_date: '' }); // NEW
    assert.equal(state.stage, 'growing'); assert.equal(state.percentage, 50); assert.match(state.reason, /Germination date unavailable/); // NEW
}); // NEW

test('invalid calendars and date ordering retain target size; zero-length stages are skipped', () => { // NEW
    for (const patch of [{ sow_date: '2026-02-30' }, { germ_date: '2025-12-31' }, { harvest_end: '2026-01-20' }, { harvest_start: '' }]) { // NEW
        const state = estimate('2026-01-21', { ...annual, ...patch }); assert.equal(state.stage, 'unavailable'); assert.equal(state.areaRatio, 1); // NEW
        assert.equal(state.overallPercentage, null); assert.equal(state.daysUntilCompletion, null); // CHANGE
    } // NEW
    assert.equal(estimate('2026-01-01', { ...annual, germ_date: annual.sow_date }).stage, 'growing'); // NEW
    assert.equal(estimate('2026-01-31', { ...annual, harvest_end: annual.harvest_start }).stage, 'complete'); // NEW
    assert.equal(estimate('2026-02-30').daysUntilCompletion, null); // CHANGE
}); // NEW

test('cross-year GDD and rounded active percentages stay bounded', () => { // NEW
    const attrs = { ...annual, sow_date: '2025-12-01', germ_date: '2025-12-11', harvest_start: '2026-01-20' }; // NEW
    const state = estimate('2025-12-31', attrs, { dailyRates: { 12: 10, 1: 10 } }); assert.equal(state.percentage, 50); // NEW
    const earlyHeat = estimate('2026-01-30', annual, { dailyRates: { 1: 0, '2026-01-11': 100 } }); // NEW
    assert.equal(earlyHeat.percentage, 99); assert.equal(earlyHeat.areaRatio, 1); // NEW
}); // NEW

test('purchased transplant age advances growth and never shows a seed stage', () => { // NEW
    const attrs = { ...annual, method_id: 'transplant.purchased', sow_date: '2026-01-11', transplant_date: '2026-01-11', germ_date: '2026-01-15' }; // NEW
    const state = estimate('2026-01-11', attrs, { daysTransplant: 15, daysGerm: 5, dailyRates: { 1: 10 } }); // NEW
    assert.equal(state.stage, 'growing'); assert.equal(state.percentage, 33); assert.match(state.reason, /Nursery age/); // NEW
    assert.equal(state.overallPercentage, 0); assert.equal(state.daysUntilCompletion, 30); // CHANGE: nursery age affects stage growth, not the saved calendar endpoints.
    assert.equal(estimate('2026-01-11', attrs).percentage, 0); // NEW
    assert.equal(estimate('2026-01-10', attrs, { daysTransplant: 15 }).stage, 'planned'); // NEW
}); // NEW

test('perennial establishment applies the S-curve to area and retains established size', () => { // NEW
    const attrs = { perennial: '1', lifespan_start: '2026-01-01', days_maturity: '100' }; // NEW
    assert.equal(estimate('2025-12-31', attrs).stage, 'planned'); // NEW
    const quarter = estimate('2026-01-26', attrs); assert.equal(quarter.percentage, 25); assert.equal(quarter.areaRatio, 0.01 + 0.99 * 0.15625); // NEW
    assert.equal(estimate('2026-02-20', attrs).areaRatio, 0.505); // NEW
    assert.equal(estimate('2026-04-11', attrs).stage, 'established'); assert.equal(estimate('2027-01-01', attrs).areaRatio, 1); // NEW
    assert.equal(estimate('2026-01-26', { ...attrs, days_maturity: '' }, { daysMaturity: 100 }).percentage, 25); // NEW
    assert.equal(estimate('2026-01-26', { ...attrs, days_maturity: '' }).stage, 'unavailable'); // NEW
    assert.equal(estimate('2025-12-31', attrs).daysUntilCompletion, 101); // CHANGE
    assert.equal(quarter.daysUntilCompletion, 75); assert.equal(quarter.overallPercentage, 25); // CHANGE
    assert.equal(estimate('2026-04-11', attrs).daysUntilCompletion, 0); assert.equal(estimate('2027-01-01', attrs).daysUntilCompletion, 0); // CHANGE
    assert.equal(estimate('2026-01-26', { ...attrs, days_maturity: '' }, { daysMaturity: 100 }).daysUntilCompletion, 75); // CHANGE
    assert.equal(estimate('2026-01-26', { ...attrs, days_maturity: '' }).daysUntilCompletion, null); // CHANGE
    assert.equal(estimate('2026-01-02', { ...attrs, days_maturity: '1.5' }).daysUntilCompletion, 1); // CHANGE: partial maturity days round up rather than claiming completion early.
}); // NEW

/** Render actual production cells at a deterministic local date, with real SVG and Undo tracking. */ // NEW
function fixture(today = [2026, 0, 21, 12]) { // CHANGE: tests can advance the local calendar without changing planting schedules.
    const h = loadPlantTilerMxGraph(), NativeDate = h.window.Date; // NEW
    h.window.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : today)); } }; // CHANGE
    h.window.eval(coreSource); // NEW
    h.value = attrs => { const value = h.window.mxUtils.createXmlDocument().createElement('object'); Object.entries(attrs).forEach(([name, valueText]) => value.setAttribute(name, valueText)); return value; }; // NEW
    h.group = (id, parent = h.moduleCell, attrs = {}) => { // NEW
        const group = h.graph.insertVertex(parent, id, h.value({ ...annual, tiler_group: '1', label: 'Radish', plant_abbr: 'RAD', spacing_cm: '40', veg_diameter_cm: '40', ...attrs }), 200, 200, 200, 130, 'verticalAlign=top;'); // NEW
        h.tiler.retileGroup(h.graph, group); return group; // NEW
    }; // NEW
    h.serialize = () => h.window.mxUtils.getXml(new h.window.mxCodec().encode(h.graph.model)); // NEW
    h.growth = h.graph.__trellisPlantingGroup.growth; // NEW
    h.ellipses = cell => Array.from(h.graph.view.getState(cell).shape.node.querySelectorAll('ellipse')).filter(node => node.getAttribute('visibility') !== 'hidden'); // NEW: exclude mxGraph's transparent stroke hit region.
    return h; // NEW
} // NEW

test('indoor and cutting schedules track propagation, bed growth and harvest independently of climate', () => {
    for (const method_id of ['transplant.indoor', 'transplant.cutting', '']) {
        const attrs = { ...annual, method_id, transplant_date: '2026-01-21' };
        for (const [date, propagation, bed, overall] of [
            ['2025-12-31', null, 0, 0], ['2026-01-01', 0, 0, 0], ['2026-01-11', 50, 0, 33],
            ['2026-01-20', 95, 0, 63], ['2026-01-21', 100, 0, 67], ['2026-01-22', null, 10, 70],
            ['2026-01-26', null, 50, 83], ['2026-01-31', null, 100, 100], ['2026-02-10', null, 100, 100]
        ]) {
            const state = estimate(date, attrs, { dailyRates: { 1: 0, '2026-01-11': 80 } });
            assert.deepEqual([state.transplantPercentage, state.bedGrowthPercentage, state.overallPercentage],
                [propagation, bed, overall], method_id + ' ' + date);
        }
    }
    for (const method_id of ['transplant.purchased', 'transplant.outdoor', 'direct_sow.plug']) {
        const attrs = { ...annual, method_id, transplant_date: '2026-01-21' };
        assert.equal(estimate('2026-01-20', attrs).stage, 'planned');
        const state = estimate('2026-01-21', attrs);
        assert.equal(state.transplantPercentage, null);
        assert.equal(state.bedGrowthPercentage, 0);
    }
});

test('transplant calendar handles short, invalid, leap year and cross-year intervals', () => {
    const attrs = { ...annual, method_id: 'transplant.indoor' };
    for (const transplant_date of ['2025-12-31', '2026-02-01', '2026-01-32']) {
        assert.equal(estimate('2026-01-01', { ...attrs, transplant_date }).stage, 'unavailable');
    }
    assert.equal(estimate(annual.sow_date, { ...attrs, transplant_date: annual.sow_date }).transplantPercentage, null);
    const sameDay = estimate(annual.harvest_start, { ...attrs, transplant_date: annual.harvest_start });
    assert.deepEqual([sameDay.stage, sameDay.transplantPercentage, sameDay.bedGrowthPercentage], ['harvest', null, 100]);
    const winter = { ...attrs, sow_date: '2023-12-31', germ_date: '', transplant_date: '2024-01-02', harvest_start: '2024-03-01', harvest_end: '2024-03-05' };
    assert.equal(estimate('2024-01-01', winter).transplantFraction, 0.5);
    assert.equal(estimate('2024-02-29', winter).daysUntilHarvest, 1);
    assert.equal(estimate('2024-02-29', winter).bedGrowthFraction, 58 / 59);
});

test('growth pills and accessible tooltips follow stage transitions without changing the saved diagram', () => { // CHANGE
    const today = [2026, 0, 1, 12], h = fixture(today); // CHANGE
    try { // CHANGE
        h.group('progress'); h.undoManager.clear(); const before = h.serialize(); // CHANGE
        for (const [year, month, day, text, stage, remaining] of [ // CHANGE
            [2025, 11, 31, null, 'Planned', 41],
            [2026, 0, 6, '17%', 'Seed · 50%', 35], // CHANGE
            [2026, 0, 11, '33%', 'Growing · 0%', 30], // CHANGE
            [2026, 0, 21, '67%', 'Growing · 50%', 20], // CHANGE
            [2026, 0, 31, '100% · 0%', 'Harvest window: 0%', 10],
            [2026, 1, 5, '100% · 50%', 'Harvest window: 50%', 5],
            [2026, 1, 10, '100%', 'Complete', 0], // CHANGE
            [2026, 1, 20, '100%', 'Complete', 0] // CHANGE: the simplified tooltip persists after the completion date.
        ]) { // CHANGE
            today.splice(0, 3, year, month, day); h.growth.refresh(); // CHANGE
            const badge = h.window.document.querySelector('[data-trellis-growth-badge="progress"]'); // CHANGE
            if (stage === 'Planned') { assert.equal(badge, null); continue; }
            assert.equal(badge.textContent, text); assert.equal(badge.style.height, '22px');
            assert.equal(badge.style.width, stage.startsWith('Harvest window') ? '72px' : '40px'); assert.equal(badge.style.borderRadius, '999px');
            if (stage === 'Complete') assert.equal(badge.title, 'Completed'); // CHANGE
            else {
                const main = text.split(' · ')[0];
                const middle = stage.startsWith('Harvest') ? [stage] : ['Overall harvest readiness: ' + main,
                    'Current stage: ' + stage, 'Days until harvest: ' + (remaining - 10)];
                const lines = ['In-bed growth: ' + main, ...middle, 'Days until completion: ' + remaining, 'Target harvest diameter: 40 cm'];
                assert.deepEqual(badge.title.split('\n').slice(0, lines.length), lines);
            }
            assert.equal(badge.getAttribute('aria-label'), badge.title); // CHANGE
            assert.doesNotMatch(badge.title, /Basis:|Estimated for|elapsed harvest time|not recorded yield/); // CHANGE
            if (stage.startsWith('Growing')) assert.match(badge.title, /GDD unavailable or zero; using elapsed stage days/); // CHANGE: preserve existing fallback caveats.
        } // CHANGE
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('badge colors follow unrounded calendar phases independently of plant artwork and theme ink', t => {
    const today = [2026, 0, 1, 12], h = fixture(today); t.after(h.close);
    h.window.document.documentElement.style.setProperty('--trellis-surface-ink', '#ffffff');
    h.group('indoor', h.moduleCell, { method_id: 'transplant.indoor', transplant_date: '2026-01-13', harvest_start: '2026-01-25' });
    h.group('direct');
    h.group('no-germ', h.moduleCell, { germ_date: '' });
    h.group('perennial', h.moduleCell, { perennial: '1', lifespan_start: annual.sow_date, days_maturity: '12' });
    const badge = id => h.window.document.querySelector('[data-trellis-growth-badge="' + id + '"]');
    for (const [day, label, rgb] of [
        [1, '0% · 0%', '251, 146, 60'], [4, '25% · 0%', '252, 166, 63'],
        [7, '50% · 0%', '252, 185, 66'], [10, '75% · 0%', '253, 205, 68'],
        [13, '100% · 0%', '253, 224, 71'], [14, '8%', '243, 225, 79'],
        [16, '25%', '223, 228, 96'], [19, '50%', '194, 232, 122'],
        [22, '75%', '164, 235, 147'], [25, '100% · 0%', '134, 239, 172'],
        [29, '100% · 25%', '134, 239, 172']
    ]) {
        today[2] = day; h.growth.refresh();
        const node = badge('indoor');
        assert.equal(node.textContent, label);
        assert.equal(node.style.backgroundColor, 'rgb(' + rgb + ')', 'day ' + day);
        assert.equal(node.style.color, 'rgb(17, 24, 39)');
        assert.equal(node.title, node.getAttribute('aria-label'));
        if (day === 1) {
            assert.equal(badge('direct').style.backgroundColor, 'rgb(251, 146, 60)');
            assert.equal(badge('no-germ').style.backgroundColor, 'rgb(253, 224, 71)');
        }
        if (day === 7) {
            assert.match(node.title, /Days until transplant: 6\nOverall harvest readiness: 25%/);
            assert.equal(badge('perennial').style.backgroundColor, 'rgb(194, 232, 122)');
        }
        if (day === 16) assert.equal(badge('direct').style.backgroundColor, 'rgb(223, 228, 96)');
    }
});

test('successions hide future badges across zoom, edits, undo, redo and the local start date', t => {
    const today = [2026, 0, 21, 12], h = fixture(today); t.after(h.close);
    const group = h.group('next', h.moduleCell, { method_id: 'transplant.cutting', transplant_date: '2026-01-25' });
    h.group('current');
    h.group('future', h.moduleCell, { perennial: '1', lifespan_start: '2026-01-22', days_maturity: '100' });
    h.growth.refresh();
    const badge = id => h.window.document.querySelector('[data-trellis-growth-badge="' + id + '"]');
    assert.equal(badge('future'), null);
    assert.equal(badge('next').textContent, '83% · 0%');
    const next = group.value.cloneNode(true);
    next.setAttribute('sow_date', '2026-01-22'); next.setAttribute('germ_date', '');
    h.undoManager.clear(); h.graph.model.setValue(group, next); h.growth.refresh();
    assert.equal(badge('next').style.display, 'none');
    h.graph.view.setScale(0.25); h.growth.refresh();
    assert.equal(badge('next').style.display, 'none');
    assert.equal(badge('current').style.display, 'flex');
    h.undoManager.undo(); h.growth.refresh();
    assert.equal(badge('next').style.display, 'flex'); assert.equal(badge('next').textContent, '');
    h.undoManager.redo(); h.growth.refresh();
    assert.equal(badge('next').style.display, 'none');
    today[2]++; today[3] = 0; h.graph.view.setScale(1); h.growth.refresh();
    assert.equal(badge('next').textContent, '0% · 0%');
    assert.equal(badge('future').textContent, '0%');
});

test('reopening saved plantings and crossing midnight updates badges without editing the model', async t => {
    const original = fixture(); t.after(original.close);
    original.group('starts', original.moduleCell, { method_id: 'transplant.indoor', transplant_date: '2026-01-21' });
    const saved = original.serialize();
    const today = [2026, 0, 21, 23, 59];
    let rollover;
    const h = loadPlantTilerMxGraph({ beforePlugin({ window }) {
        const NativeDate = window.Date, timeout = window.setTimeout.bind(window);
        window.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : today)); } };
        window.setTimeout = (fn, delay, ...args) => {
            if (delay === 60050) { rollover = fn; return 0; }
            return timeout(fn, delay, ...args);
        };
        window.eval(coreSource);
    } });
    t.after(h.close);
    const w = h.window, doc = w.mxUtils.parseXml(saved);
    h.graph.__trellisLocalView.apply(() => new w.mxCodec(doc).decode(doc.documentElement, h.graph.model));
    h.graph.refresh(); h.undoManager.clear();
    const paint = () => new Promise(resolve => w.requestAnimationFrame(resolve));
    await paint();
    const badge = () => w.document.querySelector('[data-trellis-growth-badge="starts"]');
    assert.equal(badge().textContent, '100% · 0%');
    assert.equal(badge().style.backgroundColor, 'rgb(253, 224, 71)');
    today.splice(2, 3, 22, 0, 0);
    rollover(); await paint();
    assert.equal(badge().textContent, '10%');
    assert.equal(badge().style.backgroundColor, 'rgb(241, 226, 81)');
    assert.equal(h.undoManager.canUndo(), false);
});

test('harvest zoom thresholds use screen width and preserve the badge, tooltip, diagram and undo history', async t => {
    const h = fixture([2026, 1, 5, 12]); t.after(h.close);
    const group = h.group('zoom');
    h.growth.refresh();
    const badge = () => h.window.document.querySelector('[data-trellis-growth-badge="zoom"]');
    const node = badge(), title = node.title, color = node.style.background, before = h.serialize();
    assert.match(title, /Harvest window: 50%/);
    h.undoManager.clear();
    for (const width of [400, 200, 199, 100, 99, 50, 16, 14, 16, 99, 100, 199, 200, 400]) {
        h.graph.view.setScale(width / 200);
        await new Promise(resolve => h.window.requestAnimationFrame(resolve));
        assert.equal(badge(), node);
        assert.equal(node.style.display, width < 16 ? 'none' : 'flex', 'rendered width ' + width);
        if (width < 16) continue; // At 14 px wide this planting is only 9.1 px tall.
        assert.equal(node.style.width, width < 100 ? '10px' : width < 200 ? '36px' : '72px');
        assert.equal(node.style.height, width < 100 ? '10px' : width < 200 ? '18px' : '22px');
        assert.equal(node.textContent, width < 100 ? '' : width < 200 ? '100%' : '100% · 50%');
        assert.equal(node.title, title); assert.equal(node.getAttribute('aria-label'), title);
        assert.equal(node.style.background, color);
    }
    assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0);
    assert.equal(h.graph.view.getState(group).width, 400);
});

test('adjacent plantings choose independent detail levels and keep their badges inside narrow frames', t => {
    const h = fixture([2026, 1, 5, 12]); t.after(h.close);
    let x = 0;
    const rows = [[9, 30, null], [10, 10, 10], [90, 45, 10], [120, 45, 36], [200, 45, 72], [200, 20, 36], [200, 17, 10]];
    const groups = rows.map(([width, height], index) => {
        const group = h.graph.insertVertex(h.moduleCell, 'dense-' + index, h.value({ ...annual, tiler_group: '1' }), x, 0, width, height);
        x += width;
        return group;
    });
    h.growth.refresh();
    for (const [index, group] of groups.entries()) {
        const state = h.graph.view.getState(group), expected = rows[index][2];
        const badge = h.window.document.querySelector('[data-trellis-growth-badge="' + group.id + '"]');
        if (!expected) { assert.equal(badge.style.display, 'none'); continue; }
        assert.equal(badge.style.display, 'flex'); assert.equal(parseFloat(badge.style.width), expected);
        const left = parseFloat(badge.style.left), top = parseFloat(badge.style.top);
        assert.ok(left >= state.x && left + expected <= state.x + state.width);
        assert.ok(top >= state.y && top + parseFloat(badge.style.height) <= state.y + state.height);
    }
});

test('badge yields to the upright title and detail toggle, including on folded plantings', t => {
    const h = fixture([2026, 1, 5, 12]); t.after(h.close);
    const group = h.group('crowded');
    h.tiler.setPlantingGroupDetail(group, false);
    const state = h.graph.view.getState(group);
    // jsdom lacks SVG text measurements. Supply the view's cached title rectangle.
    state.text.boundingBox = { x: state.x + 60, y: state.y + 2, width: 80, height: 14 };
    h.growth.refresh();
    const badge = h.window.document.querySelector('[data-trellis-growth-badge="crowded"]');
    assert.equal(badge.textContent, '100%');
    state.text.boundingBox.width = 110;
    h.growth.refresh();
    assert.equal(badge.style.width, '10px'); assert.equal(badge.textContent, '');
    state.text.boundingBox.width = 140;
    h.growth.refresh();
    assert.ok(parseFloat(badge.style.top) >= state.y + 18);
    h.graph.view.setScale(0.15); h.graph.setSelectionCell(group);
    h.graph.__trellisPlantingGroup.overlay.syncSelection(); h.growth.refresh();
    assert.equal(badge.style.display, 'none');
    h.graph.clearSelection(); h.growth.refresh();
    assert.equal(badge.style.display, 'flex'); assert.equal(badge.style.width, '10px');
    assert.equal(group.getAttribute('lod_collapsed'), '1');
});

test('unavailable and perennial tooltips retain caveats and use their completion endpoints', () => { // CHANGE
    const h = fixture(); // CHANGE
    try { // CHANGE
        h.group('missing', h.moduleCell, { harvest_end: '' }); // CHANGE
        h.group('established', h.moduleCell, { perennial: '1', lifespan_start: '2025-01-01', days_maturity: '100' }); // CHANGE: established perennials remain distinct from completed annual plantings.
        h.group('perennial', h.moduleCell, { perennial: '1', lifespan_start: '2026-01-01', days_maturity: '100' }); h.growth.refresh(); // CHANGE
        const missing = h.window.document.querySelector('[data-trellis-growth-badge="missing"]'); // CHANGE
        assert.equal(missing.textContent, '—'); assert.equal(missing.style.width, '40px');
        assert.deepEqual(missing.title.split('\n').slice(0, 3), ['Overall harvest readiness: unavailable', 'Current stage: Progress unavailable', 'Days until completion: unavailable']); // CHANGE
        assert.match(missing.title, /Growth and harvest dates are missing or out of order/); // CHANGE
        const perennial = h.window.document.querySelector('[data-trellis-growth-badge="perennial"]'); // CHANGE
        assert.equal(perennial.textContent, '20%'); // CHANGE
        assert.deepEqual(perennial.title.split('\n').slice(0, 3), ['Overall harvest readiness: 20%', 'Current stage: Establishing · 20%', 'Days until completion: 80']); // CHANGE
        assert.match(perennial.title, /Approximate establishment/); assert.equal(perennial.getAttribute('aria-label'), perennial.title); // CHANGE
        const established = h.window.document.querySelector('[data-trellis-growth-badge="established"]'); // CHANGE
        assert.equal(established.textContent, '100%'); assert.match(established.title, /Current stage: Established\nDays until completion: 0/); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('garden checkbox controls blue growth previews while preserving solid harvest circles, fills and model state', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('first'), sibling = h.group('sibling'), otherGarden = h.graph.insertVertex(null, 'other-garden', h.value({ garden_module: '1' }), 600, 0, 1000, 1000), other = h.group('second', otherGarden); // CHANGE
        const tile = h.graph.getChildVertices(group).find(cell => cell.getAttribute('plant_tiler') === '1'), siblingTile = h.graph.getChildVertices(sibling)[0], otherTile = h.graph.getChildVertices(other)[0]; // CHANGE
        h.graph.clearSelection(); h.growth.refresh(); h.undoManager.clear(); const before = h.serialize(); // NEW
        const state = h.graph.view.getState(tile), ellipse = h.ellipses(tile)[0]; // NEW
        assert.ok(Math.abs(Number(ellipse.getAttribute('rx')) * 2 - state.width) < 0.002); // CHANGE: the default circle always reserves harvest space.
        assert.equal(Number(ellipse.getAttribute('cx')), state.x + state.width / 2); // NEW
        assert.equal(h.window.document.querySelector('[data-trellis-growth-badge="first"]').textContent, '67%'); // CHANGE: badges show full-schedule readiness rather than growing-stage progress.
        assert.equal(h.ellipses(tile).length, 1); // CHANGE: unchecked and unselected has only the harvest circle.
        h.graph.setSelectionCell(group); h.growth.refresh(); assert.equal(h.ellipses(tile).length, 1); // CHANGE
        h.graph.setSelectionCell(tile); h.growth.refresh(); assert.equal(h.ellipses(tile).length, 1); assert.equal(h.ellipses(otherTile).length, 1); // CHANGE
        assert.equal(h.window.document.querySelector('[data-trellis-growth-details="first"]'), null); // CHANGE: selected panels omit growth details while canvas estimates remain visible.
        h.graph.setSelectionCells([tile, other]); h.growth.refresh(); assert.equal(h.ellipses(tile).length, 1); assert.equal(h.ellipses(otherTile).length, 1); // CHANGE
        h.growth.setShowCurrentGrowth(h.moduleCell, true); h.growth.refresh(); // CHANGE: checked applies to every group in this garden even with a mixed selection.
        assert.equal(h.ellipses(tile).length, 2); assert.equal(h.ellipses(otherTile).length, 1); // NEW
        assert.equal(h.ellipses(siblingTile).length, 2); // CHANGE
        const blue = h.ellipses(tile).find(node => node.getAttribute('stroke') === '#2563eb'), black = h.ellipses(tile).find(node => node.getAttribute('stroke') === '#111827'); // CHANGE
        assert.ok(blue.getAttribute('stroke-dasharray')); assert.equal(black.getAttribute('stroke-dasharray'), null); // CHANGE
        assert.ok(Math.abs(Number(blue.getAttribute('rx')) * 2 / state.width - Math.sqrt(0.505)) < 0.002); // CHANGE: the blue circle carries the estimated growth ratio.
        assert.equal(blue.getAttribute('cx'), black.getAttribute('cx')); assert.equal(blue.getAttribute('cy'), black.getAttribute('cy')); // CHANGE
        assert.ok(h.ellipses(tile).indexOf(blue) > h.ellipses(tile).indexOf(black)); // CHANGE: blue must remain visible when both diameters match.
        const blackDiameter = Number(black.getAttribute('rx')) * 2, dashPattern = blue.getAttribute('stroke-dasharray'); // CHANGE
        h.growth.setShowCurrentGrowth(h.moduleCell, false); h.growth.refresh(); // CHANGE
        assert.equal(h.ellipses(tile).length, 1); assert.equal(h.ellipses(siblingTile).length, 1); // CHANGE
        assert.equal(Number(h.ellipses(tile)[0].getAttribute('rx')) * 2, blackDiameter); // CHANGE: unchecking preserves the full harvest footprint.
        h.growth.setShowCurrentGrowth(h.moduleCell, true); h.graph.clearSelection(); h.growth.refresh(); // CHANGE
        assert.equal(h.growth.getShowCurrentGrowth(otherGarden), false); // NEW
        h.graph.view.setScale(0.5); h.graph.view.setTranslate(10, 20); h.growth.refresh(); // NEW
        assert.equal(h.ellipses(tile).find(node => node.getAttribute('stroke') === '#2563eb').getAttribute('stroke-dasharray'), dashPattern); // CHANGE: screen-size dashes remain stable through zoom.
        assert.equal(h.ellipses(tile).find(node => node.getAttribute('stroke') === '#111827').getAttribute('stroke-dasharray'), null); // CHANGE
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // NEW
        h.graph.removeCells([group]); h.growth.refresh(); assert.equal(h.window.document.querySelector('[data-trellis-growth-badge="first"]'), null); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('blue previews retain mature boundaries and omit unavailable estimates without changing harvest artwork', () => { // CHANGE
    const today = [2026, 0, 6, 12], h = fixture(today); // CHANGE
    try { // CHANGE
        const group = h.group('lifecycle'), missing = h.group('unavailable', h.moduleCell, { harvest_end: '' }); // CHANGE
        const tile = h.graph.getChildVertices(group)[0], missingTile = h.graph.getChildVertices(missing)[0]; // CHANGE
        h.graph.setCellStyles('fillColor', '#86efac', [tile]); h.growth.refresh(); // CHANGE
        const state = h.graph.view.getState(tile), labelSize = state.text.size, labelMarkup = state.text.node.innerHTML, diameter = state.width; // CHANGE
        h.undoManager.clear(); const before = h.serialize(); h.growth.setShowCurrentGrowth(h.moduleCell, true); // CHANGE
        for (const [month, day, stage] of [[0, 6, 'seed'], [0, 21, 'growing'], [0, 31, 'harvest'], [1, 10, 'complete']]) { // CHANGE
            today.splice(1, 2, month, day); h.growth.refresh(); // CHANGE
            const [solid, blue] = h.ellipses(tile); // CHANGE
            assert.equal(h.growth.estimate(group).stage, stage); assert.equal(blue.getAttribute('stroke'), '#2563eb'); // CHANGE
            assert.ok(Math.abs(Number(solid.getAttribute('rx')) * 2 - diameter) < 0.001); // CHANGE
            assert.equal(solid.getAttribute('fill'), '#86efac'); assert.equal(blue.getAttribute('fill'), 'none'); // CHANGE
            assert.equal(state.text.size, labelSize); assert.equal(state.text.node.innerHTML, labelMarkup); // CHANGE
            if (stage === 'harvest' || stage === 'complete') assert.equal(blue.getAttribute('rx'), solid.getAttribute('rx')); // CHANGE
            else assert.ok(Number(blue.getAttribute('rx')) < Number(solid.getAttribute('rx'))); // CHANGE
            assert.equal(h.ellipses(missingTile).length, 1); // CHANGE: full-size fallback estimates must never create a blue preview.
        } // CHANGE
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
        const next = group.value.cloneNode(true); next.setAttribute('harvest_end', ''); h.graph.model.setValue(group, next); h.growth.refresh(); // CHANGE
        assert.equal(h.ellipses(tile).length, 1); // CHANGE: losing growth data invalidates a formerly visible mature overlay.
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('unchanged growth refresh retains glyphs while current-growth preference changes repaint', () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        h.group('stable-growth'); h.growth.refresh(); const renderer = h.graph.cellRenderer, redraw = renderer.redraw; let redraws = 0; // NEW
        renderer.redraw = function () { redraws++; return redraw.apply(this, arguments); }; // NEW
        h.growth.refresh(); h.growth.refresh(); assert.equal(redraws, 0); // NEW
        h.growth.setShowCurrentGrowth(h.moduleCell, true); h.growth.refresh(); assert.ok(redraws > 0); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('small markers stay visible, collapsed groups do not expand, hidden badges disappear and disposal cleans up', () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('young', h.moduleCell, { germ_date: '2026-01-25' }); h.graph.view.setScale(0.25); h.growth.setShowCurrentGrowth(h.moduleCell, true); h.growth.refresh(); // CHANGE
        const tile = h.graph.getChildVertices(group).find(cell => cell.getAttribute('plant_tiler') === '1'); // NEW
        assert.equal(Number(h.ellipses(tile).find(node => node.getAttribute('stroke') === '#2563eb').getAttribute('rx')) * 2, 4); // CHANGE
        assert.ok(Math.abs(Number(h.ellipses(tile)[0].getAttribute('rx')) * 2 - h.graph.view.getState(tile).width) < 0.001); // CHANGE
        assert.notEqual(h.graph.view.getState(tile).text.node.style.visibility, 'hidden'); // CHANGE: seed labels remain visible at the minimum readable size.
        h.tiler.setPlantingGroupDetail(group, false); const count = h.graph.getChildVertices(group).length; h.growth.refresh(); // NEW
        assert.equal(h.graph.getChildVertices(group).length, count); assert.ok(h.window.document.querySelector('[data-trellis-growth-badge="young"]')); // NEW
        h.graph.model.setVisible(group, false); h.growth.refresh(); assert.equal(h.window.document.querySelector('[data-trellis-growth-badge="young"]').style.display, 'none'); // NEW
        h.growth.dispose(); assert.equal(h.window.document.querySelectorAll('[data-trellis-growth-badge]').length, 0); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('export canvas retains target diameter and native labels while the live DOM shows growth', () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('export'); h.graph.setSelectionCell(group); h.growth.setShowCurrentGrowth(h.moduleCell, true); h.growth.refresh(); // CHANGE: exercise export exclusion while dashed outlines are visible.
        const tile = h.graph.getChildVertices(group).find(cell => cell.getAttribute('plant_tiler') === '1'), state = h.graph.view.getState(tile); // NEW
        const svg = h.window.document.createElementNS('http://www.w3.org/2000/svg', 'svg'), canvas = new h.window.mxSvgCanvas2D(svg); // NEW
        state.shape.paint(canvas); const ellipse = svg.querySelector('ellipse[stroke="#111827"]'); // NEW
        assert.ok(h.ellipses(tile).find(node => node.getAttribute('stroke') === '#2563eb').getAttribute('stroke-dasharray')); // CHANGE
        assert.equal(svg.querySelector('ellipse[stroke="#2563eb"]'), null); // NEW
        assert.equal(ellipse.getAttribute('stroke-dasharray'), null); // CHANGE
        assert.ok(Math.abs(Number(ellipse.getAttribute('rx')) * 2 - state.width) < 0.001); // NEW
        assert.equal(state.text.scale, state.view.scale); assert.doesNotMatch(state.text.node.style.transform, /^scale\(/); // CHANGE: native redraw owns glyph size instead of a deferred CSS transform.
        assert.equal(state.text.value, 'RAD'); // NEW
    } finally { h.close(); } // NEW
}); // NEW

for (const html of [0, 1]) test(`bed previews defer asynchronous growth rendering and resume ${html ? 'HTML' : 'SVG'} labels after cancellation`, async () => { // CHANGE
    const h = fixture(); // CHANGE
    try { // CHANGE
        const bed = h.bed(400, 300), group = h.group('preview', h.moduleCell, { bed_auto_fit: '0' }); // CHANGE
        const otherGarden = h.graph.insertVertex(null, 'other-garden', h.value({ garden_module: '1' }), 900, 0, 1000, 1000); // CHANGE
        const other = h.group('outside', otherGarden), tile = h.graph.getChildVertices(group)[0], otherTile = h.graph.getChildVertices(other)[0]; // CHANGE
        h.graph.setCellStyles('html', String(html), [tile]); h.graph.refresh(); // CHANGE
        const state = h.graph.view.getState(tile), nodes = [state.shape.node, state.text.node], visibility = nodes.map(node => node.style.visibility); // CHANGE
        h.growth.setShowCurrentGrowth(h.moduleCell, true); h.growth.setShowCurrentGrowth(otherGarden, true); h.growth.refresh(); // CHANGE: asynchronous estimates resize only the enabled blue overlays.
        const radius = cell => Number(h.ellipses(cell).find(node => node.getAttribute('stroke') === '#2563eb').getAttribute('rx')); // CHANGE
        const originalRadius = radius(tile), otherRadius = radius(otherTile), requests = new Map(); // CHANGE
        h.window.USL.scheduler.resolvePlantGrowthContext = cell => new Promise(resolve => requests.set(cell, resolve)); // CHANGE
        h.undoManager.clear(); const before = h.serialize(); // CHANGE
        h.growth.scheduleRefresh(); // CHANGE: exercise a refresh queued before any originals are suppressed.
        const preview = h.graph.__trellisBedTransforms.createPreview([bed], [group]); preview.update(() => ({ delta: 37 })); // CHANGE
        h.growth.refresh(); await Promise.resolve(); await Promise.resolve(); // CHANGE: begin climate requests while visual updates are suspended.
        const dailyRates = {}; for (let day = 11; day <= 30; day++) dailyRates['2026-01-' + day] = day < 21 ? 10 : 0; // CHANGE
        requests.get(group)({ dailyRates }); requests.get(other)({ dailyRates }); // CHANGE: all stage heat arrives before today, advancing both estimates to full size.
        await new Promise(resolve => h.window.requestAnimationFrame(() => h.window.requestAnimationFrame(resolve))); // CHANGE
        h.growth.refresh(); h.growth.refresh(); // CHANGE: repeated late refreshes must preserve suppression and avoid caching hidden labels.
        assert.equal(h.growth.estimate(group).areaRatio, 1); assert.equal(radius(tile), originalRadius); assert.ok(radius(otherTile) > otherRadius); // CHANGE
        nodes.forEach(node => assert.equal(node.style.visibility, 'hidden')); // CHANGE
        assert.equal(h.window.document.querySelectorAll('[data-trellis-bed-preview-cell="' + tile.id + '"]').length, 0); // CHANGE
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
        preview.clear(); preview.clear(); assert.deepEqual(nodes.map(node => node.style.visibility), visibility); // CHANGE: cancellation restores exact originals synchronously.
        assert.equal(radius(tile), originalRadius); // CHANGE: catch-up waits until the next frame rather than repainting during cleanup.
        await new Promise(resolve => h.window.requestAnimationFrame(resolve)); // CHANGE
        assert.ok(radius(tile) > originalRadius); assert.equal(state.text.node.style.visibility, visibility[1]); // CHANGE: resumed rendering did not retain preview-only hidden styles.
        assert.equal(h.graph.__trellisBedTransforms.isPreviewing(tile), false); // CHANGE
        state.text.node.style.visibility = 'hidden'; preview.clear(); assert.equal(state.text.node.style.visibility, 'hidden'); // CHANGE: late repeated cleanup cannot overwrite newer rendering state.
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('obsolete asynchronous climate results cannot overwrite changed groups', async () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        const requests = []; h.window.USL.scheduler.resolvePlantGrowthContext = () => new Promise(resolve => requests.push(resolve)); // NEW
        const group = h.group('async'); h.growth.refresh(); await Promise.resolve(); await Promise.resolve(); // NEW
        const next = group.value.cloneNode(true); next.setAttribute('harvest_start', '2026-02-10'); h.graph.model.setValue(group, next); h.growth.refresh(); await Promise.resolve(); await Promise.resolve(); // NEW
        requests[0]({ dailyRates: { 1: 10, 2: 10 } }); await new Promise(resolve => setTimeout(resolve, 0)); // NEW
        assert.equal(h.growth.estimate(group).percentage, 33); // NEW
        requests.at(-1)({ dailyRates: { 1: 10, 2: 10 } }); await new Promise(resolve => setTimeout(resolve, 0)); // NEW
        assert.equal(h.growth.estimate(group).percentage, 33); assert.equal(h.growth.estimate(group).basis, 'scheduled climate GDD'); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('perennial schedule persistence retains maturity days without adding harvest anchors', () => { // NEW
    const hooks = loadSchedulerHooks(), plant = makePlant(hooks, { annual: 0, perennial: 1, days_maturity: 365 }); // NEW
    const patch = hooks.buildScheduleAttributePatch({ plant, city: makeCity(hooks), seasonStartYear: 2026 }, { kind: 'perennial', schedule: [new Date('2026-01-01T00:00:00Z')], timelines: [{}], lifespanStartISO: '2026-01-01', lifespanEndISO: '2036-01-01' }); // NEW
    assert.equal(patch.days_maturity, '365'); assert.equal(patch.harvest_start, ''); assert.equal(patch.harvest_end, ''); // NEW
}); // NEW

test('growth context uses effective variety defaults and shared climate without database writes or repeated climate queries', async () => { // NEW
    const plantRow = { plant_id: 1, plant_name: 'Test', annual: 1, days_maturity: 100, days_transplant: 20, days_germ: 5, tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40 }; // NEW
    const cityRow = { city_id: 2, city_name: 'Test City' }; for (let month = 1; month <= 12; month++) { cityRow['avg_monthly_high_c' + month] = 22; cityRow['avg_monthly_low_c' + month] = 18; } // NEW
    const queries = [], opens = []; // NEW
    const dbBridge = { resolvePath: async () => ({ dbPath: 'growth' }), open: async (_path, options) => { opens.push(options); return { dbId: 'growth' }; }, close: async () => {}, exec: async () => { throw new Error('Visual reads must not write'); }, query: async (_id, sql) => { // NEW
        queries.push(sql); const rows = /FROM Plants\b/.test(sql) ? [plantRow] : /FROM PlantVarieties\b/.test(sql) ? [{ variety_id: 3, plant_id: 1, overrides_json: JSON.stringify({ days_maturity: 120, days_transplant: 30 }) }] : /FROM Cities\b/.test(sql) ? [cityRow] : []; return { rows }; // NEW
    } }; // NEW
    const model = { getParent: cell => cell.parent || null, getGeometry: () => null }, hooks = loadSchedulerHooks({ dbBridge, graph: { getModel: () => model } }); // NEW
    const value = attrs => { const node = hooks.__testWindow.document.createElement('object'); Object.entries(attrs).forEach(([key, item]) => node.setAttribute(key, item)); return node; }; // NEW
    const module = { value: value({ garden_module: '1', city_id: '2' }), getAttribute(name) { return this.value.getAttribute(name); } }; // NEW
    const cell = { parent: module, value: value({ ...annual, plant_id: '1', variety_id: '3', city_id: '2', tbase_c: '5' }), getAttribute(name) { return this.value.getAttribute(name); } }; // NEW
    const resolver = hooks.__testWindow.USL.scheduler.resolvePlantGrowthContext; // NEW
    const first = await resolver(cell, '2026-01-21'), queryCount = queries.length; const second = await resolver(cell, '2026-01-21'); // NEW
    assert.equal(first.daysTransplant, 30); assert.equal(first.daysMaturity, 120); assert.ok(first.dailyRates['2026-01-21'] > 0); // NEW
    assert.equal(queries.length, queryCount); assert.equal(first.dailyRates['2026-01-21'], second.dailyRates['2026-01-21']); // NEW
    assert.ok(opens.every(options => options.readOnly === true)); // NEW
    const legacy = { ...cell, value: value({ perennial: '1', plant_id: '1', variety_id: '3', lifespan_start: '2026-01-01' }) }; // NEW
    assert.equal((await resolver(legacy, '2026-01-21')).daysMaturity, 120); // NEW
}); // NEW
