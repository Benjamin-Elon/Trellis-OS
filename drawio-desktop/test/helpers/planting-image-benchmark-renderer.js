/** Shared real-renderer fixtures and measurements; does not substitute planting layout or selection. */ // NEW
(function () { // NEW
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve)); // NEW
    const settle = async () => { await frame(); await frame(); }; // NEW
    const percentile = (values, p = .95) => values.slice().sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)]; // NEW
    const xml = attrs => { const node = mxUtils.createXmlDocument().createElement('object'); Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value))); return node; }; // NEW
    window.plantingBenchmark = { // NEW
        async fixture(count, kind, crops) { // NEW
            graph.__trellisPlantingGroup.imageCache?.setEnabled(false); // NEW
            graph.clearSelection(); graph.model.setRoot(new mxGraphModel().getRoot()); // NEW
            const columns = Math.ceil(Math.sqrt(count)); // NEW
            const garden = graph.insertVertex(null, 'garden', xml({ garden_module: 1, label: 'Benchmark garden' }), 10, 10, columns * 170 + 30, Math.ceil(count / columns) * 135 + 40, 'fillColor=#edf4e7;verticalAlign=top;'); // NEW
            const groups = []; // NEW
            graph.model.beginUpdate(); // NEW
            try { // NEW
                for (let i = 0; i < count; i++) { // NEW
                    const summary = kind === 'summary' || kind === 'mixed' && i % 2 === 0; // NEW
                    const size = crops ? [80, 100] : count <= 25 ? [155, 125] : count <= 100 ? [100, 85] : [65, 65]; // NEW
                    const group = graph.insertVertex(garden, 'crop-' + i, xml({ tiler_group: 1, plant_name: crops ? crops[i % crops.length] : 'Radish', plant_abbr: 'RAD', spacing_cm: 30, bed_auto_fit: 0, plant_circle_detail_mode: summary ? 'collapsed' : 'expanded' }), 10 + i % columns * 170, 30 + Math.floor(i / columns) * 135, ...size, 'fillColor=none;strokeColor=#444;verticalAlign=top;rotation=0;'); // NEW
                    USL.tiler.retileGroup(graph, group); groups.push(group); // NEW
                } // NEW
            } finally { graph.model.endUpdate(); } // NEW
            graph.view.scaleAndTranslate(Math.min(1, 1100 / (columns * 170)), 0, 0); // NEW
            window.benchmarkGroups = groups; undoManager.clear(); await settle(); // NEW
            return { count, kind, circles: groups.flatMap(group => graph.getChildVertices(group)).filter(cell => cell.getAttribute('plant_tiler') === '1').length, summaries: groups.filter(group => group.getAttribute('lod_collapsed') === '1').length }; // NEW
        }, // NEW
        async measure(variant, samples = 30) { // CHANGE
            if (typeof variant === 'boolean') variant = variant ? 'svg' : 'native'; // CHANGE: retain the old internal convenience call.
            if (!['native', 'svg', 'png'].includes(variant)) throw Error('Unknown benchmark variant'); // NEW
            const enabled = variant !== 'native'; // NEW
            const cache = graph.__trellisPlantingGroup.imageCache; // NEW
            if (enabled && !cache) throw Error('Image cache is not installed'); // NEW
            cache?.setEnabled(false); graph.clearSelection(); graph.view.scaleAndTranslate(.7, 0, 0); // NEW
            if (enabled) cache.setFormat(variant); // NEW
            const workBefore = cache?.snapshot(); // NEW
            const coldStart = performance.now(); cache?.setEnabled(enabled); await cache?.whenIdle(); await settle(); // NEW
            const coldMs = performance.now() - coldStart, initialNodes = graph.view.drawPane.querySelectorAll('*').length; // NEW
            const selection = [], panZoom = [], validation = [], dragging = [], editing = [], pan = [], zoom = []; // NEW
            const baseScale = graph.view.scale; // NEW
            for (const [times, action] of [[pan, i => graph.view.setTranslate(i % 5 * 2, i % 3 * 2)], [zoom, i => graph.view.setScale(baseScale + i % 3 * .05)]]) { // NEW: continuous navigation does not wait for background cache rebuilding between frames.
                await cache?.whenIdle(); await settle(); // NEW
                for (let i = 0; i < samples; i++) { const started = performance.now(); action(i); await frame(); times.push(performance.now() - started); } // NEW
            } // NEW
            for (let i = 0; i < samples; i++) { // NEW
                const group = benchmarkGroups[i * 17 % benchmarkGroups.length]; // NEW
                let started = performance.now(); graph.setSelectionCell(group); await settle(); selection.push(performance.now() - started); // NEW
                graph.clearSelection(); await cache?.whenIdle(); await settle(); // NEW
                started = performance.now(); graph.view.scaleAndTranslate(baseScale + i % 3 * .05, i % 5, i % 4); validation.push(performance.now() - started); // NEW
                await frame(); panZoom.push(performance.now() - started); // NEW
                started = performance.now(); graph.moveCells([group], i % 2 ? -1 : 1, 0); await settle(); dragging.push(performance.now() - started); // NEW
                started = performance.now(); const value = group.value.cloneNode(true); value.setAttribute('notes', 'Benchmark ' + i); graph.model.setValue(group, value); await settle(); editing.push(performance.now() - started); // NEW
            } // NEW
            graph.clearSelection(); await cache?.whenIdle(); await settle(); window.gc?.(); // NEW
            const stats = values => ({ p50: percentile(values, .5), p95: percentile(values), max: Math.max(...values), samples: values }); // NEW
            const workAfter = cache?.snapshot(), cacheWork = workAfter && Object.fromEntries(['captures', 'failures', 'captureMs', 'activationMs', 'discarded', 'evictions', 'pinnedDeferrals', 'rasterMs', 'downsampledCaptures'].map(key => [key, workAfter[key] - workBefore[key]])); // CHANGE
            return { variant, enabled, devicePixelRatio: window.devicePixelRatio, coldMs, initialNodes, finalNodes: graph.view.drawPane.querySelectorAll('*').length, states: graph.view.states.getValues().length, heapBytes: performance.memory?.usedJSHeapSize || null, selection: stats(selection), pan: stats(pan), zoom: stats(zoom), panZoom: stats(panZoom), validation: stats(validation), dragging: stats(dragging), editing: stats(editing), cacheWork, cache: workAfter || null }; // CHANGE
        }, // NEW
        frame, settle, xml // NEW
    }; // NEW
})(); // NEW
