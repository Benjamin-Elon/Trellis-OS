/** Exclusive method accounting is shared with the injected renderer; no DOM reads are introduced. */ // NEW
function createExclusiveTimers(clock) { // NEW
    let active = false, stack = [], totals = {}, calls = {}; // NEW
    function timed(category, operation) { // NEW
        if (!active) return operation(); // NEW
        const parent = stack.at(-1), frame = { category, start: clock(), children: 0 }; stack.push(frame); // NEW
        try { return operation(); } finally { // NEW
            const elapsed = Math.max(0, clock() - frame.start); stack.pop(); if (parent) parent.children += elapsed; // NEW
            const stat = totals[category] ||= { count: 0, inclusiveMs: 0, exclusiveMs: 0, maxMs: 0 }; // NEW
            stat.count++; stat.inclusiveMs += elapsed; stat.exclusiveMs += Math.max(0, elapsed - frame.children); stat.maxMs = Math.max(stat.maxMs, elapsed); // NEW
        } // NEW
    } // NEW
    return { timed, count(name) { if (active) calls[name] = (calls[name] || 0) + 1; }, start() { if (stack.length) throw Error('Cannot reset active timing stack'); totals = {}; calls = {}; active = true; }, stop() { active = false; if (stack.length) throw Error('Unbalanced timing stack'); return { totals, calls }; } }; // NEW
} // NEW
/** CPU samples describe sampled self time; idle/runtime frames remain explicit rather than attributed to geometry. */ // NEW
function cpuSummary(profile, windows = null) { // CHANGE
    const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame])), totals = new Map(); // NEW
    let timestamp = profile.startTime; // CHANGE
    if (windows && !Number.isFinite(timestamp)) throw Error('CPU profile has no monotonic start time'); // CHANGE
    for (let index = 0; index < (profile.samples || []).length; index++) { // NEW
        const duration = profile.timeDeltas?.[index] || 0, end = timestamp + duration; // CHANGE
        const elapsed = (windows ? windows.reduce((sum, [lo, hi]) => sum + Math.max(0, Math.min(end, hi) - Math.max(timestamp, lo)), 0) : duration) / 1000; timestamp = end; // CHANGE
        const frame = nodes.get(profile.samples[index]); if (!frame || elapsed <= 0) continue; // CHANGE
        const key = JSON.stringify(frame); totals.set(key, (totals.get(key) || 0) + elapsed); // CHANGE
    } // NEW
    return [...totals].map(([frame, sampledMs]) => ({ ...JSON.parse(frame), sampledMs })).sort((a, b) => b.sampledMs - a.sampledMs); // NEW
} // NEW
function engineCategory(name) { // NEW
    if (/^(UpdateLayoutTree|RecalculateStyles)$/.test(name)) return 'style'; // NEW
    if (name === 'Layout') return 'layout'; // NEW
    if (/^(PrePaint|UpdateLayerTree|Layerize)$/.test(name)) return 'prepaint'; // NEW
    if (/^(Paint|PaintImage)$/.test(name)) return 'paint'; // NEW
    if (/RasterTask|Rasterize|PlaybackToMemory/.test(name)) return 'raster'; // NEW
    if (/CompositeLayers|DrawFrame|DrawAndSwap|SubmitCompositorFrame/.test(name)) return 'composition'; // NEW
    if (/^(MinorGC|MajorGC|V8\.GC|GC\.)/.test(name)) return 'gc'; // NEW
    if (/^(FunctionCall|EvaluateScript|EventDispatch|RunMicrotasks|V8.Execute)$/.test(name)) return 'script'; // NEW
    if (/RunTask|ThreadControllerImpl::RunTask/.test(name)) return 'other-task'; // NEW
    return null; // NEW
} // NEW
/** Normalize complete and begin/end events, then partition each thread into disjoint category intervals. */ // NEW
function traceSummary(events, captureId, rendererPid, segment = 'sample') { // CHANGE
    const start = events.find(event => event.name === 'PF:start:' + captureId)?.ts, end = events.find(event => event.name === 'PF:end:' + captureId)?.ts; // NEW
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw Error('Trace capture markers are missing or invalid'); // NEW
    const sampleStarts = events.filter(event => event.name?.startsWith('PF:' + segment + '-start:' + captureId + ':')); // CHANGE
    const windows = sampleStarts.map(event => { const stop = events.find(other => other.name === event.name.replace(segment + '-start', segment + '-end'))?.ts; if (!Number.isFinite(stop) || stop < event.ts) throw Error('Incomplete sample window'); return [event.ts, stop]; }); // CHANGE
    if (segment !== 'sample' && !windows.length) throw Error('Missing ' + segment + ' windows'); // NEW
    if (!windows.length) windows.push([start, end]); // NEW
    const threads = new Map(), pending = new Map(), threadNames = new Map(), names = {}; // NEW
    for (const event of events) { // NEW
        const key = event.pid + ':' + event.tid; if (event.ph === 'M' && event.name === 'thread_name') threadNames.set(key, event.args?.name); // NEW
        if (event.ph === 'B') { const stack = pending.get(key) || []; stack.push(event); pending.set(key, stack); continue; } // NEW
        let interval; // NEW
        if (event.ph === 'E') { const begun = pending.get(key)?.pop(); if (begun) interval = { ...begun, dur: event.ts - begun.ts }; } // NEW
        else if (event.ph === 'X') interval = event; // NEW
        if (!interval || !Number.isFinite(interval.dur) || interval.dur < 0) continue; // NEW
        const category = engineCategory(interval.name); if (!category || interval.ts >= end || interval.ts + interval.dur <= start) continue; // NEW
        const spans = threads.get(key) || [], before = spans.length; for (const [lo, hi] of windows) if (interval.ts < hi && interval.ts + interval.dur > lo) spans.push({ start: Math.max(lo, interval.ts), end: Math.min(hi, interval.ts + interval.dur), category, name: interval.name }); if (spans.length > before) { threads.set(key, spans); names[interval.name] = (names[interval.name] || 0) + 1; } // CHANGE
    } // NEW
    const result = []; // NEW
    for (const [key, spans] of threads) { // NEW
        const boundaries = spans.flatMap((span, id) => [{ at: span.start, id, begin: true }, { at: span.end, id, begin: false }]).sort((a, b) => a.at - b.at || Number(a.begin) - Number(b.begin)); // NEW
        const active = new Set(), totals = {}; let previous = start; // NEW
        for (const edge of boundaries) { // NEW
            let owner = null; for (const id of active) { const candidate = spans[id]; if (!owner || candidate.start > owner.start || candidate.start === owner.start && (candidate.end < owner.end || candidate.end === owner.end && ['script', 'other-task'].includes(owner.category) && !['script', 'other-task'].includes(candidate.category))) owner = candidate; } // CHANGE
            if (owner && edge.at > previous) totals[owner.category] = (totals[owner.category] || 0) + (edge.at - previous) / 1000; // NEW
            if (edge.begin) active.add(edge.id); else active.delete(edge.id); previous = edge.at; // NEW
        } // NEW
        const [pid, tid] = key.split(':').map(Number); result.push({ pid, tid, name: threadNames.get(key) || 'unknown', renderer: pid === rendererPid, exclusiveMs: totals }); // NEW
    } // NEW
    return { windowMs: windows.reduce((sum, [lo, hi]) => sum + (hi - lo) / 1000, 0), phaseWindowMs: (end - start) / 1000, windows, threads: result, eventCounts: names, presentationEvents: events.filter(event => /FramePresented|PresentationFeedback/.test(event.name) && event.ts >= start && event.ts <= end).length, note: 'Threads run concurrently. Method elapsed time and engine time are separate axes, not additive. CPU profiles include phase setup; engine totals exclude gaps between marked input samples.' }; // CHANGE
} // NEW
function distribution(values) { // NEW
    if (!values.length) return { count: 0, p50: null, p95: null, max: null, samples: [] }; // NEW
    const sorted = values.slice().sort((a, b) => a - b); return { count: values.length, p50: sorted[Math.ceil(sorted.length * .5) - 1], p95: sorted[Math.ceil(sorted.length * .95) - 1], max: sorted.at(-1), samples: values }; // NEW
} // NEW
/** Check retained phases before resume and before accepting a completed fixture. Interrupted samples never count. */ // NEW
function validateFixture(report, config, requireComplete = true) { // NEW
    const { SCHEMA, PHASES, PASSES, phaseKey, sampleCount, validateConfig } = require('./planting-foreground-protocol.cjs'); // CHANGE
    validateConfig(config); // CHANGE
    if (report.schema !== SCHEMA || JSON.stringify(report.config) !== JSON.stringify(config) || requireComplete && !report.complete) throw Error('Incomplete or incompatible foreground fixture'); // CHANGE
    const expected = new Set(config.variants.flatMap(variant => PASSES.flatMap(pass => PHASES.map(phase => phaseKey(variant, pass, phase))))); // CHANGE
    for (const key of Object.keys(report.phases || {})) if (!expected.has(key)) throw Error('Unknown retained foreground phase: ' + key); // NEW
    for (const variant of config.variants) for (const pass of PASSES) for (const phase of PHASES) { // CHANGE
        const key = phaseKey(variant, pass, phase), record = report.phases?.[key]; // CHANGE
        if (!record?.complete) { if (requireComplete) throw Error('Missing foreground phase: ' + key); continue; } // CHANGE
        const fixture = record.fixture; // CHANGE
        if (record.variant !== variant || record.pass !== pass || record.phase !== phase || record.diagnostic !== (pass === 'diagnostic') || record.samples?.length !== sampleCount(config, pass, phase)) throw Error('Incompatible retained samples: ' + key); // CHANGE
        if (fixture?.groups !== config.groups || fixture.circles !== config.circles || fixture.summaries !== 0 || fixture.renderedGroups !== config.groups || fixture.renderedCircles !== config.circles || fixture.coverage?.visibleCircles !== config.circles) throw Error('Retained rendering configuration or coverage changed'); // CHANGE
        if (fixture.cache?.enabled !== (variant !== 'native') || variant !== 'native' && fixture.cache.format !== variant || variant === 'native' && fixture.cache.entries !== 0) throw Error('Retained cache variant changed'); // CHANGE
        if (!record.diagnostic && record.samples.some(sample => sample.accounting !== null)) throw Error('Scored samples contain instrumentation'); // CHANGE
        for (const sample of record.samples) { // NEW
            if (!Number.isFinite(sample.latencyMs) || sample.latencyMs < 0 || !Array.isArray(sample.frames) || sample.frames.some(value => !Number.isFinite(value) || value <= 0)) throw Error('Invalid retained timing samples'); // NEW
            if (sample.coverage?.visibleCircles !== config.circles || sample.cache?.enabled !== (variant !== 'native') || variant !== 'native' && sample.cache.format !== variant) throw Error('Sample viewport coverage or cache variant changed'); // CHANGE
            if (record.diagnostic && (!sample.accounting || !record.engine || !record.exclusive)) throw Error('Missing retained diagnostic attribution'); // NEW
        } // NEW
    } // NEW
    return report; // NEW
} // NEW
module.exports = { createExclusiveTimers, cpuSummary, engineCategory, traceSummary, distribution, validateFixture }; // CHANGE
