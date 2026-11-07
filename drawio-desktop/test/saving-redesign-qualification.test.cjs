/** Release evidence must contain real raw measurements, stable content, portable drafts, and exact sources. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'); // NEW
const { captureSources } = require('./helpers/responsiveness-sources.cjs'); // NEW
const crypto = require('node:crypto'), { verifyRuntime } = require('../scripts/check-coordinator-qualification.cjs'); // NEW
const { verifyInteractionWorkload, verifyInteractionQualification } = require('../scripts/check-saving-redesign-qualification.cjs'); // NEW
async function fixture(t) { // NEW
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-interaction-gate-')); t.after(async () => { assert.equal(path.dirname(project), path.resolve(os.tmpdir())); assert.ok(path.basename(project).startsWith('trellis-interaction-gate-')); await fs.rm(project, { recursive: true, force: true }); }); // NEW
    for (const name of ['src/main', 'drawio/src/main/webapp/js', 'drawio/src/main/webapp/plugins/garden_planner_plugins', 'test/helpers', 'drawio/src/main/webapp/mxgraph', 'scripts']) await fs.mkdir(path.join(project, name), { recursive: true }); // CHANGE
    for (const name of ['src/main/runtime.js', 'drawio/src/main/webapp/mxgraph/mxClient.js', 'drawio/src/main/webapp/index.html', 'package.json', 'package-lock.json']) await fs.writeFile(path.join(project, name), 'source'); // NEW
    const sourceRoot = captureSources(project, path.join(project, 'frozen')), result = { fullApplication: true, scenario: 'bed-then-dill', gardenProtocol: 5, sourceRoot, stable: true, mutations: 0, selectionStable: true, selectionMutations: 0, undoRedoRestored: true, pointerTargetVerified: true, focusedDuringPointer: true, rejections: [], frameTimeouts: 0, feedbackSamples: Array(30).fill(20), lifecycle: { reopened: true, portableChars: 2000000 }, portableExport: { verified: true, modified: true }, portableSaveAs: { verified: true, sourceUnchanged: true, modified: true }, nativeAutosave: { scheduledDelayMs: 20000, elapsedMs: 21000, automatic: true, nativeCompleted: true, modified: false } }; // CHANGE
    const summary = { sourceRoot, candidateHash: verifyRuntime(project, sourceRoot), complete: true, accepted: true, requestedCampaigns: 3, sampleCount: 30, targetMs: 100, runs: [] }; // CHANGE
    for (const gardenProtocol of [5]) for (const campaignIndex of [1, 2, 3]) { const resultFile = path.join(project, gardenProtocol + '-' + campaignIndex + '.json'); await fs.writeFile(resultFile, JSON.stringify({ ...result, gardenProtocol })); summary.runs.push({ gardenProtocol, campaignIndex, exitCode: 0, resultFile, resultHash: crypto.createHash('sha256').update(await fs.readFile(resultFile)).digest('hex') }); } // CHANGE
    const filename = path.join(project, 'summary.json'); await fs.writeFile(filename, JSON.stringify(summary)); return { project, sourceRoot, result, summary, filename }; // NEW
} // NEW
test('protocol 5 qualifies three real-application campaigns against exact current sources', async t => { const f = await fixture(t); assert.equal(verifyInteractionQualification(f.project, f.filename).workloads, 3); }); // NEW
test('raw p95 controls the gate even when a supplied p95 claims success', async t => { const f = await fixture(t); f.result.feedbackP95 = 1; f.result.feedbackSamples[28] = 101; f.result.feedbackSamples[29] = 101; assert.throws(() => verifyInteractionWorkload(f.result, 5, f.sourceRoot), /100 ms/); }); // NEW
test('a single outlier is retained and p95 is recomputed without substituting a maximum', async t => { const f = await fixture(t); f.result.feedbackSamples[29] = 1000; assert.equal(verifyInteractionWorkload(f.result, 5, f.sourceRoot), 20); }); // NEW
for (const [name, mutate] of [ // NEW
    ['pointer edits', result => { result.mutations = 1; }], ['rejection attempts', result => { result.rejections = [{}]; }], ['timed-out frames', result => { result.frameTimeouts = 1; }], ['lost modified state', result => { result.portableExport.modified = false; }], ['a missing sample', result => { result.feedbackSamples.pop(); }], ['small catalogs', result => { result.lifecycle.portableChars = 100; }], // CHANGE
    ['blank-canvas pointer input', result => { result.pointerTargetVerified = false; }], // CHANGE
    ['missing catalog size', result => { delete result.lifecycle.portableChars; }], // NEW
    ['nonnumeric catalog size', result => { result.lifecycle.portableChars = '2000000'; }], // NEW
    ['null catalog size', result => { result.lifecycle.portableChars = null; }], // NEW
    ['infinite catalog size', result => { result.lifecycle.portableChars = Infinity; }], // NEW
    ['NaN catalog size', result => { result.lifecycle.portableChars = NaN; }], // NEW
    ['background-frame measurements', result => { result.focusedDuringPointer = false; }], // CHANGE
    ['missing native timer evidence', result => { delete result.nativeAutosave; }], // NEW
    ['a shortened native timer', result => { result.nativeAutosave.scheduledDelayMs = 5000; }], // NEW
    ['premature native completion', result => { result.nativeAutosave.elapsedMs = 19999; }], // NEW
    ['manual save substitution', result => { result.nativeAutosave.automatic = false; }], // NEW
    ['a native draft left modified', result => { result.nativeAutosave.modified = true; }] // NEW
]) test('interaction gate rejects ' + name, async t => { const f = await fixture(t); mutate(f.result); assert.throws(() => verifyInteractionWorkload(f.result, 5, f.sourceRoot), /remains closed/); }); // NEW
test('runtime source changes invalidate otherwise passing native evidence', async t => { const f = await fixture(t); await fs.writeFile(path.join(f.project, 'src/main/runtime.js'), 'changed'); assert.throws(() => verifyInteractionQualification(f.project, f.filename), /Runtime source changed/); }); // NEW
test('duplicate campaigns cannot replace a missing repetition', async t => { const f = await fixture(t); f.summary.runs[2] = f.summary.runs[0]; await fs.writeFile(f.filename, JSON.stringify(f.summary)); assert.throws(() => verifyInteractionQualification(f.project, f.filename), /duplicated/); }); // CHANGE
test('otherwise passing interaction samples cannot be altered after capture', async t => { // NEW
    const f = await fixture(t), filename = f.summary.runs[0].resultFile, raw = JSON.parse(await fs.readFile(filename, 'utf8')); raw.feedbackSamples[0] = 19; // NEW
    await fs.writeFile(filename, JSON.stringify(raw)); assert.throws(() => verifyInteractionQualification(f.project, f.filename), /Raw interaction evidence changed/); // NEW
}); // NEW
