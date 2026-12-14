const { test } = require('node:test'), assert = require('node:assert/strict'); // NEW
const { createExclusiveTimers, traceSummary, cpuSummary, distribution, validateFixture } = require('./helpers/planting-foreground-metrics.cjs'); // CHANGE
const { comparisonConfig, PHASES, PASSES, phaseKey } = require('./helpers/planting-foreground-protocol.cjs'); // CHANGE
test('nested and recursive timings preserve returns, exceptions and exclusive accounting', () => { // NEW
    let now = 0; const timers = createExclusiveTimers(() => now); timers.start(); // NEW
    const answer = timers.timed('geometry', () => { now += 2; timers.timed('labels', () => { now += 3; timers.timed('labels', () => { now += 4; }); }); now += 1; return 42; }); // NEW
    assert.equal(answer, 42); assert.throws(() => timers.timed('drawing', () => { now += 2; throw Error('expected'); }), /expected/); // NEW
    const result = timers.stop(); assert.equal(result.totals.geometry.exclusiveMs, 3); assert.equal(result.totals.labels.exclusiveMs, 7); assert.equal(result.totals.drawing.exclusiveMs, 2); // NEW
    assert.equal(Object.values(result.totals).reduce((sum, value) => sum + value.exclusiveMs, 0), now); // NEW
    timers.start(); assert.deepEqual(timers.stop().totals, {}); timers.timed('disabled', () => now++); assert.deepEqual(timers.stop().totals, {}); // NEW
}); // NEW
test('resume accepts intact completed phases and rejects changed configuration, partial samples and cached artwork', () => { // NEW
    const config = comparisonConfig('/output', 'frozen', 'native'), fixture = { groups: 250, circles: 1000, summaries: 0, renderedGroups: 250, renderedCircles: 1000, coverage: { visibleCircles: 1000 }, cache: { enabled: false, entries: 0 } }; // CHANGE
    const record = { complete: true, variant: 'native', pass: 'scored', phase: 'hover', diagnostic: false, fixture, samples: Array.from({ length: 30 }, () => ({ latencyMs: 40, frames: [16.7, 16.7], accounting: null, coverage: fixture.coverage, cache: fixture.cache })) }; // CHANGE
    const key = 'native/scored/hover', report = { schema: 2, config, complete: false, phases: { [key]: record }, invalidCaptures: [{ samples: [{ latencyMs: 1 }] }] }; // CHANGE
    assert.equal(validateFixture(report, config, false), report); assert.throws(() => validateFixture(report, config), /Incomplete/); // NEW
    assert.throws(() => validateFixture(report, { ...config, sourceHash: 'changed' }, false), /incompatible/); // NEW
    for (const mutate of [copy => copy.phases[key].samples.pop(), copy => { copy.phases[key].fixture.cache.enabled = true; }, copy => { copy.phases[key].fixture.renderedCircles--; }, copy => { copy.phases[key].samples[0].frames = [-1]; }, copy => { copy.phases[key].diagnostic = true; }, copy => { copy.phases[key].samples[0].accounting = {}; }, copy => { copy.phases[key].samples[0].coverage.visibleCircles--; }]) { // CHANGE
        const copy = structuredClone(report); mutate(copy); assert.throws(() => validateFixture(copy, config, false)); // NEW
    } // NEW
    const diagnostic = structuredClone(report); diagnostic.phases = { 'native/diagnostic/hover': { ...structuredClone(record), pass: 'diagnostic', diagnostic: true, samples: record.samples.slice(0, 4) } }; assert.throws(() => validateFixture(diagnostic, config, false), /diagnostic attribution/); // CHANGE
    assert.throws(() => validateFixture({ ...report, schema: 1 }, config, false), /incompatible/); // CHANGE
}); // NEW
test('one round contains thirty clean samples and four unscored samples for every format', () => { // CHANGE
    for (const variant of ['native', 'svg', 'png']) { // CHANGE
        const config = comparisonConfig('/output', 'frozen', variant), cache = { enabled: variant !== 'native', format: variant, entries: variant === 'native' ? 0 : 250 }; // CHANGE
        const fixture = { groups: 250, circles: 1000, summaries: 0, renderedGroups: 250, renderedCircles: 1000, coverage: { visibleCircles: 1000 }, cache }; // CHANGE
        const report = { schema: 2, config, complete: true, phases: {} }; // CHANGE
        for (const pass of PASSES) for (const phase of PHASES) { // CHANGE
            const diagnostic = pass === 'diagnostic', sample = { latencyMs: 40, frames: [16.7], accounting: diagnostic ? {} : null, coverage: fixture.coverage, cache }; // CHANGE
            report.phases[phaseKey(variant, pass, phase)] = { variant, pass, phase, complete: true, diagnostic, fixture, samples: Array.from({ length: phase === 'idle' ? 1 : diagnostic ? 4 : 30 }, () => structuredClone(sample)), engine: {}, exclusive: {} }; // CHANGE
        } // CHANGE
        assert.equal(validateFixture(report, config), report); const copy = structuredClone(report); copy.phases[phaseKey(variant, 'diagnostic', 'zoom')].samples.push(copy.phases[phaseKey(variant, 'diagnostic', 'zoom')].samples[0]); assert.throws(() => validateFixture(copy, config), /samples/); // CHANGE
    } // CHANGE
}); // CHANGE
test('qualification requires attributed full-renderer samples and complete caches for all three formats', () => { // CHANGE
    const { validateQualification } = require('../scripts/profile-planting-foreground.cjs'), config = comparisonConfig('/qualification', 'frozen'); // CHANGE
    const report = { schema: 2, config, complete: true, phases: {}, preparations: {} }; // CHANGE
    for (const variant of config.variants) { // CHANGE
        const cache = { enabled: variant !== 'native', format: variant, entries: variant === 'native' ? 0 : 250, cached: variant === 'native' ? 0 : 250 }, fixture = { groups: 250, circles: 1000, summaries: 0, renderedGroups: 250, renderedCircles: 1000, coverage: { visibleCircles: 1000 }, cache }; // CHANGE
        report.preparations[variant] = { fixture }; // CHANGE
        for (const pass of PASSES) for (const phase of PHASES) { // CHANGE
            const diagnostic = pass === 'diagnostic', sample = { latencyMs: 40, frames: [16.7], accounting: diagnostic ? {} : null, coverage: fixture.coverage, cache }; // CHANGE
            report.phases[phaseKey(variant, pass, phase)] = { variant, pass, phase, complete: true, diagnostic, fixture, samples: Array.from({ length: phase === 'idle' ? 1 : 2 }, () => structuredClone(sample)), engine: { eventCounts: { Paint: 1 } }, exclusive: { 'geometry-validation': { count: 1 }, 'labels.plant': { count: 1 } }, rendererCpu: [{}], mainCpu: [{}] }; // CHANGE
        } // CHANGE
    } // CHANGE
    assert.doesNotThrow(() => validateQualification(report, config)); // CHANGE
    const incompleteCache = structuredClone(report); incompleteCache.preparations.png.fixture.cache.cached--; assert.throws(() => validateQualification(incompleteCache, config), /warm-cache coverage/); // CHANGE
    const absentLabels = structuredClone(report); for (const row of Object.values(absentLabels.phases).filter(row => row.variant === 'svg')) delete row.exclusive['labels.plant']; assert.throws(() => validateQualification(absentLabels, config), /attribution/); // CHANGE
    const absentCpu = structuredClone(report); for (const row of Object.values(absentCpu.phases).filter(row => row.variant === 'native')) row.rendererCpu = []; assert.throws(() => validateQualification(absentCpu, config), /CPU profiles/); // CHANGE
}); // CHANGE
test('trace intervals are clipped to sample windows and partitioned separately by thread', () => { // NEW
    const events = [{ name: 'PF:start:a', ts: 0 }, { name: 'PF:end:a', ts: 20000 }, { name: 'PF:sample-start:a:0', ts: 1000 }, { name: 'PF:sample-end:a:0', ts: 10000 }, { name: 'RunTask', ph: 'X', pid: 1, tid: 2, ts: 0, dur: 20000 }, { name: 'FunctionCall', ph: 'B', pid: 1, tid: 2, ts: 2000 }, { ph: 'E', pid: 1, tid: 2, ts: 8000 }, { name: 'Layout', ph: 'X', pid: 1, tid: 2, ts: 4000, dur: 2000 }, { name: 'RasterTask', ph: 'X', pid: 1, tid: 3, ts: 2000, dur: 5000 }]; // NEW
    const result = traceSummary(events, 'a', 1); assert.equal(result.windowMs, 9); // NEW
    assert.deepEqual(result.threads.find(thread => thread.tid === 2).exclusiveMs, { 'other-task': 3, script: 4, layout: 2 }); // NEW
    assert.equal(result.threads.find(thread => thread.tid === 3).exclusiveMs.raster, 5); assert.throws(() => traceSummary([], 'bad', 1), /markers/); // NEW
    assert.throws(() => traceSummary(events.filter(event => event.name !== 'PF:sample-end:a:0'), 'a', 1), /Incomplete/); // NEW
}); // NEW
test('CPU self time keeps idle explicit and raw sample distributions intact', () => { // NEW
    const result = cpuSummary({ nodes: [{ id: 1, callFrame: { functionName: '(idle)' } }, { id: 2, callFrame: { functionName: 'label', url: 'test.js', lineNumber: 4 } }], samples: [1, 2, 2], timeDeltas: [1000, 2000, 1000] }); // NEW
    assert.equal(result[0].sampledMs, 3); assert.equal(result[1].functionName, '(idle)'); // NEW
    assert.deepEqual(distribution([3, 1, 2]), { count: 3, p50: 2, p95: 3, max: 3, samples: [3, 1, 2] }); // NEW
    const scoped = cpuSummary({ startTime: 0, nodes: [{ id: 1, callFrame: { functionName: 'coverage' } }, { id: 2, callFrame: { functionName: 'native' } }], samples: [1, 2, 1], timeDeltas: [1000, 2000, 1000] }, [[1500, 2500]]); assert.equal(scoped.length, 1); assert.equal(scoped[0].functionName, 'native'); assert.equal(scoped[0].sampledMs, 1); // CHANGE
}); // NEW
test('renderer observers restore native methods and preserve a later replacement', () => { // NEW
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // NEW
    const validate = function (number) { return number + 1; }, redrawLabel = function () { throw Error('native exception'); }, redraw = function () { return this.value; }; // NEW
    function Text() {} Text.prototype.redraw = redraw; // NEW
    const graph = { model: {}, view: { validate }, cellRenderer: { redrawLabel } }, window = {}; // NEW
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'helpers/planting-foreground-renderer.js'), 'utf8'), { window, smokeUi: { editor: { graph } }, Trellis: { users: { getCurrentUser: () => ({ id: 'fixture-owner' }) } }, mxText: Text, createExclusiveTimers, performance, requestAnimationFrame() {}, cancelAnimationFrame() {} }); // NEW
    const observer = window.foregroundPlanting; assert.equal(observer.install(), 3); assert.equal(graph.view.validate(4), 5); assert.throws(() => graph.cellRenderer.redrawLabel(), /native exception/); // NEW
    const text = new Text(); text.state = { view: graph.view }; text.value = 8; assert.equal(text.redraw(), 8); // NEW
    const laterReplacement = () => 99; graph.view.validate = laterReplacement; observer.uninstall(); // NEW
    assert.equal(graph.view.validate, laterReplacement); assert.equal(graph.cellRenderer.redrawLabel, redrawLabel); assert.equal(Text.prototype.redraw, redraw); // NEW
    observer.install(); observer.uninstall(); assert.equal(graph.view.validate, laterReplacement); // NEW
}); // NEW
test('preview and commit traces partition a drag without double-counting the full sample', () => { // NEW
    const events = [{ name: 'PF:start:drag', ts: 0 }, { name: 'PF:end:drag', ts: 10000 }, { name: 'PF:sample-start:drag:0', ts: 1000 }, { name: 'PF:sample-end:drag:0', ts: 9000 }, { name: 'PF:preview-start:drag:0', ts: 1000 }, { name: 'PF:preview-end:drag:0', ts: 6000 }, { name: 'PF:commit-start:drag:0', ts: 6000 }, { name: 'PF:commit-end:drag:0', ts: 9000 }, { name: 'Paint', ph: 'X', pid: 1, tid: 1, ts: 0, dur: 10000 }]; // NEW
    const total = traceSummary(events, 'drag', 1), preview = traceSummary(events, 'drag', 1, 'preview'), commit = traceSummary(events, 'drag', 1, 'commit'); // NEW
    assert.equal(total.windowMs, 8); assert.equal(preview.windowMs, 5); assert.equal(commit.windowMs, 3); assert.equal(preview.threads[0].exclusiveMs.paint + commit.threads[0].exclusiveMs.paint, total.threads[0].exclusiveMs.paint); // NEW
    assert.throws(() => traceSummary(events.filter(event => !event.name.startsWith('PF:commit')), 'drag', 1, 'commit'), /Missing/); // NEW
}); // NEW
test('cancelled native preparation cannot resume into a replacement capture', async () => { // NEW
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); let release; // NEW
    const window = {}, graph = { model: {} }; // NEW
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'helpers/planting-foreground-renderer.js'), 'utf8'), { window, smokeUi: { editor: { graph } }, Trellis: { users: { getCurrentUser: () => ({ id: 'fixture-owner' }) }, sharing: { whenEditingReady: () => new Promise(resolve => { release = resolve; }) } }, performance, requestAnimationFrame() {}, cancelAnimationFrame() {} }); // NEW
    const preparation = window.foregroundPlanting.prepare('selection', 0); window.foregroundPlanting.uninstall(); release(); await assert.rejects(preparation, /PROFILE_CANCELLED/); // NEW
}); // NEW
test('cancelled fixture construction cannot submit a native edit after a pending acquisition resolves', async () => { // CHANGE
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); let release, edits = 0; // CHANGE
    const garden = {}, window = {}, graph = { model: { getCell: () => garden }, getDefaultParent: () => ({}), stopEditing() {}, clearSelection() {}, __trellisPlantingGroup: { imageCache: { setEnabled() {} } }, __trellisEditContext: { apply() { edits++; } } }; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'helpers/planting-foreground-renderer.js'), 'utf8'), { window, smokeUi: { editor: { graph } }, Trellis: { users: { getCurrentUser: () => ({ id: 'fixture-owner' }), canCreatePlanting: () => true }, sharing: { whenEditingReady: () => new Promise(resolve => { release = resolve; }) } }, console, performance, requestAnimationFrame() {}, cancelAnimationFrame() {} }); // CHANGE
    const construction = window.foregroundPlanting.fixture(); window.foregroundPlanting.uninstall(); release(); await assert.rejects(construction, /PROFILE_CANCELLED/); assert.equal(edits, 0); // CHANGE
}); // CHANGE
