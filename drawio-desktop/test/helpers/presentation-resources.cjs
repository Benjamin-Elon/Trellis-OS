/** Preload in diagnostic workers only. The delay histogram is sampled independently of CPU profiling. */ // NEW
if (process.env.TRELLIS_TEST_PROFILE === '1' && process.env.NODE_TEST_CONTEXT) {
    const { monitorEventLoopDelay } = require('node:perf_hooks');
    const delay = monitorEventLoopDelay({ resolution: 20 });
    delay.enable();
    process.once('exit', () => {
        delay.disable();
        const { maxRSS, userCPUTime, systemCPUTime } = process.resourceUsage();
        const metrics = {
            peakKiB: maxRSS,
            cpuMs: (userCPUTime + systemCPUTime) / 1000,
            maxDelayMs: delay.count ? delay.max / 1e6 : null,
            p99DelayMs: delay.count ? delay.percentile(99) / 1e6 : null
        };
        require('node:fs').writeSync(1, 'PRESENTATION_RESOURCES:' + JSON.stringify(metrics) + '\n');
    });
}
