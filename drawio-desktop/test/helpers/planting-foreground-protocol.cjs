/** One source of truth for the internal full-application comparison and its checkpoints. */ // NEW
const SCHEMA = 2; // NEW
const VARIANTS = Object.freeze(['native', 'svg', 'png']); // NEW
const PHASES = Object.freeze(['idle', 'hover', 'pan', 'zoom', 'selection', 'group-drag', 'bed-drag', 'label-edit']); // NEW
const PASSES = Object.freeze(['scored', 'diagnostic']); // NEW
function comparisonConfig(output, sourceHash, variant = null, camera = null) { // NEW
    if (variant !== null && !VARIANTS.includes(variant)) throw Error('Unknown foreground variant'); // NEW
    const qualification = variant === null; // NEW
    return { schema: SCHEMA, output, sourceHash, qualification, variants: qualification ? [...VARIANTS] : [variant], groups: 250, plantsPerGroup: 4, circles: 1000, gutter: 80, rounds: 1, samples: qualification ? 2 : 30, diagnosticSamples: qualification ? 2 : 4, warmups: qualification ? 0 : 4, idleMs: qualification ? 250 : 10000, diagnosticIdleMs: qualification ? 250 : 2000, camera }; // NEW
} // NEW
function phaseKey(variant, pass, phase) { return [variant, pass, phase].join('/'); } // NEW
function sampleCount(config, pass, phase) { return phase === 'idle' ? 1 : pass === 'diagnostic' ? config.diagnosticSamples : config.samples; } // NEW
function validateConfig(config) { // NEW
    const expected = comparisonConfig(config.output, config.sourceHash, config.qualification ? null : config.variants?.[0], config.camera); // NEW
    if (JSON.stringify(config) !== JSON.stringify(expected)) throw Error('Incompatible foreground protocol configuration'); // NEW
} // NEW
module.exports = { SCHEMA, VARIANTS, PHASES, PASSES, comparisonConfig, phaseKey, sampleCount, validateConfig }; // NEW
