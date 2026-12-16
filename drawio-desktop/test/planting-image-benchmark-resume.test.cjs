const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

/** Long comparisons must never pool samples from incompatible checkpoints. */ // NEW
test('planting comparison resumes six complete arms and rejects incompatible checkpoints', { timeout: 180000 + 100000 }, async () => { // NEW
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-cache-resume-')); // NEW
    const output = path.join(directory, 'comparison.json'), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    async function run(resume = false) { // NEW
        const result = await runElectronFixture([path.join(__dirname, 'helpers/planting-image-benchmark.cjs'), '--mode=compare', '--counts=2', '--kinds=detail', '--samples=1', '--dpr=1', '--output=' + output, ...(resume ? ['--resume=1'] : [])], { env, timeout: 90000 }); // NEW
        assert.equal(result.error, undefined, result.stderr || result.stdout); return result; // NEW
    } // NEW
    try { // NEW
        const initial = await run(); assert.match(initial.stdout, /PLANTING_IMAGE_RESULT:/, initial.stderr); // NEW
        const original = JSON.parse(fs.readFileSync(output, 'utf8')); // NEW
        assert.deepEqual(original.rows[0].runs.map(run => run.variant), ['native', 'svg', 'png', 'png', 'svg', 'native']); // NEW
        const resumed = await run(true); assert.match(resumed.stdout, /PLANTING_IMAGE_RESULT:/, resumed.stderr); assert.doesNotMatch(resumed.stdout, /PLANTING_IMAGE_STAGE:/); // NEW
        assert.equal(JSON.parse(fs.readFileSync(output, 'utf8')).resumptions.at(-1).retainedFixtures, 1); // NEW
        for (const key of ['sources', 'runOrder', 'samples', 'fixtures', 'rendering', 'devicePixelRatio']) { // NEW
            const invalid = structuredClone(original); invalid[key] = null; const serialized = JSON.stringify(invalid); fs.writeFileSync(output, serialized); // NEW
            const rejected = await run(true); assert.doesNotMatch(rejected.stdout, /PLANTING_IMAGE_RESULT:/); assert.match(rejected.stderr, new RegExp('Resume differs: ' + key)); // NEW
            assert.equal(fs.readFileSync(output, 'utf8'), serialized, 'Rejected checkpoint must remain untouched'); // NEW
        } // NEW
        const incomplete = structuredClone(original); incomplete.rows[0].runs[0].pan.samples = []; fs.writeFileSync(output, JSON.stringify(incomplete)); // NEW
        const repeated = await run(true); assert.match(repeated.stdout, /PLANTING_IMAGE_RESULT:/, repeated.stderr); // NEW
        const report = JSON.parse(fs.readFileSync(output, 'utf8')); assert.equal(report.resumptions.at(-1).retainedFixtures, 0); assert.equal(report.rows.length, 1); assert.equal(report.rows[0].runs[0].pan.samples.length, 1); // NEW
    } finally { fs.rmSync(directory, { recursive: true, force: true }); } // NEW
}); // NEW
