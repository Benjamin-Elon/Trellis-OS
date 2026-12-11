/** Serial, native-only foreground campaign. No installed profiles or documents are read or rewritten. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'); // NEW
const { runProductionFixture } = require('../test/helpers/electron-shutdown.cjs'); // NEW
const { sourceInventory, verifySources } = require('../test/helpers/responsiveness-sources.cjs'); // CHANGE
const { distribution, validateFixture } = require('../test/helpers/planting-foreground-metrics.cjs'); // CHANGE
const project = path.resolve(__dirname, '..'), cases = [[25, 'detail'], [100, 'detail'], [250, 'detail'], [250, 'mixed'], [250, 'summary']]; // NEW
const digest = content => crypto.createHash('sha256').update(content).digest('hex'); // NEW
function sourceInputs() { // NEW
    const inputs = new Map([...sourceInventory(project)].filter(([name]) => /^(main\/|browser-js\/|plugins\/|webapp-resources\/|mxClient.js$|index.html$|package.json$|.*lock(?:\.json|\.yaml)?$)/.test(name))); // CHANGE
    for (const name of ['module-clusters-production-electron.cjs', 'planting-foreground-profile.cjs', 'planting-foreground-renderer.js', 'planting-foreground-metrics.cjs', 'project-images.cjs', 'responsiveness-sources.cjs', 'electron-shutdown.cjs']) inputs.set('helpers/' + name, path.join(project, 'test/helpers', name)); // NEW
    inputs.set('profile-planting-foreground.cjs', __filename); inputs.set('trellis_seed.config.json', path.join(project, 'trellis_seed.config.json')); return inputs; // CHANGE: native project and transport configuration participates in source provenance.
} // NEW
function fingerprint(inputs) { return Object.fromEntries([...inputs].sort(([left], [right]) => left.localeCompare(right)).map(([name, filename]) => [name, digest(fs.readFileSync(filename))])); } // NEW
function summarize(directory, campaign) { // NEW
    const rows = campaign.fixtures.map(fixture => { // NEW
        const report = JSON.parse(fs.readFileSync(path.join(directory, fixture.count + '-' + fixture.kind + '.json'), 'utf8')); // NEW
        const phases = Object.fromEntries(['idle', 'hover', 'pan', 'zoom', 'selection', 'group-drag', 'bed-drag', 'label-edit'].map(phase => { // NEW
            const before = report.phases['control-before-' + phase], after = report.phases['control-after-' + phase], diagnostic = report.phases['diagnostic-' + phase]; // NEW
            const controls = [...before.samples, ...after.samples]; // NEW
            return [phase, { control: distribution(controls.map(sample => sample.latencyMs)), controlFrames: distribution(controls.flatMap(sample => sample.frames)), preview: distribution(controls.map(sample => sample.previewMs).filter(Number.isFinite)), commit: distribution(controls.map(sample => sample.commitMs).filter(Number.isFinite)), before: before.latency, after: after.latency, diagnostic: diagnostic.latency, diagnosticOverheadRatio: diagnostic.latency.p50 / ((before.latency.p50 + after.latency.p50) / 2), exclusive: diagnostic.exclusive, engine: diagnostic.engine, engineSegments: diagnostic.engineSegments, rendererCpu: diagnostic.rendererCpu, mainCpu: diagnostic.mainCpu, fixture: diagnostic.fixture }]; // CHANGE
        })); return { count: fixture.count, kind: fixture.kind, environment: report.environment, phases }; // NEW
    }); // NEW
    fs.writeFileSync(path.join(directory, 'summary.json'), JSON.stringify({ schema: 1, nativeOnly: true, complete: campaign.complete, pilot: campaign.pilot, sourceHash: campaign.sourceHash, rows }, null, 2)); return rows; // NEW
} // NEW
async function executeFixture(directory, config) { // NEW
    const configFile = path.join(directory, config.count + '-' + config.kind + '.config.json'); fs.writeFileSync(configFile, JSON.stringify(config, null, 2)); // NEW
    const result = await runProductionFixture(path.join(project, 'test/helpers/module-clusters-production-electron.cjs'), { DRAWIO_ENV: 'production', TRELLIS_PHASE5_HIDDEN: '0', TRELLIS_FIXTURE_LIVE_OUTPUT: '1', TRELLIS_FIXTURE_OWNER_FILE: path.join(directory, 'active-fixture.json'), TRELLIS_PLANTING_PROFILE_CONFIG: configFile }, 5400000, ['--planting-foreground-profile']); // CHANGE
    fs.writeFileSync(path.join(directory, config.count + '-' + config.kind + '.stdout.log'), result.stdout); fs.writeFileSync(path.join(directory, config.count + '-' + config.kind + '.stderr.log'), result.stderr); // NEW
    if (result.code || result.signal || result.forced || result.timedOut || !result.stdout.includes('PLANTING_FOREGROUND_RESULT:')) throw Error('Foreground fixture failed; inspect logs for ' + config.count + '-' + config.kind + '\n' + result.stdout.slice(-5000) + '\n' + result.stderr.slice(-3000)); // NEW
    const report = JSON.parse(fs.readFileSync(path.join(directory, config.count + '-' + config.kind + '.json'), 'utf8')); validateFixture(report, config); return report; // NEW
} // NEW
async function main() { // NEW
    const option = name => process.argv.find(argument => argument.startsWith('--' + name + '='))?.slice(name.length + 3), pilotOnly = process.argv.includes('--pilot'), resume = option('resume'); // NEW
    const directory = path.resolve(resume || option('output') || path.join(project, '.test-artifacts/planting-foreground', 'run-' + Date.now())); // NEW
    const parent = path.resolve(project, '.test-artifacts/planting-foreground'); if (!directory.startsWith(parent + path.sep)) throw Error('Foreground artifacts must be below ' + parent); // NEW
    fs.mkdirSync(directory, { recursive: true }); const inputs = sourceInputs(), sources = fingerprint(inputs), sourceHash = digest(JSON.stringify(sources)), campaignFile = path.join(directory, 'campaign.json'); // NEW
    const campaign = fs.existsSync(campaignFile) ? JSON.parse(fs.readFileSync(campaignFile, 'utf8')) : { schema: 1, sourceHash, sources, pilot: pilotOnly, complete: false, fixtures: [], sourceSnapshot: 'sources' }; // NEW
    if (campaign.sourceHash !== sourceHash || campaign.pilot !== pilotOnly) throw Error('Resume differs in source or campaign configuration'); // NEW
    const persist = () => fs.writeFileSync(campaignFile, JSON.stringify(campaign, null, 2)); persist(); // NEW
    try { // NEW
        const pilotDirectory = pilotOnly ? directory : path.join(directory, 'pilot'), pilotConfig = { schema: 1, output: pilotDirectory, sourceHash, count: 25, kind: 'detail', samples: 2, warmups: 0, idleMs: 250, pilot: true }; let pilot; // NEW
        if (!campaign.pilotPassed) { // CHANGE: an interrupted pilot resumes its own phases before any full fixture is admitted.
            fs.mkdirSync(pilotDirectory, { recursive: true }); // CHANGE
            console.log('PLANTING_FOREGROUND: pilot', pilotDirectory); // NEW
            pilot = await executeFixture(pilotDirectory, pilotConfig); // CHANGE
        } else pilot = JSON.parse(fs.readFileSync(path.join(pilotDirectory, '25-detail.json'), 'utf8')); // CHANGE: a retained pilot must qualify again before its completion flag can admit a campaign.
        validateFixture(pilot, pilotConfig); const diagnostic = Object.values(pilot.phases).filter(record => record.diagnostic); // NEW
        if (!diagnostic.some(record => Object.keys(record.exclusive).some(name => name.startsWith('labels.'))) || !diagnostic.some(record => record.exclusive['geometry-validation']) || !diagnostic.some(record => Object.keys(record.engine.eventCounts).some(name => /Paint|RasterTask/.test(name)))) throw Error('Pilot did not qualify label, geometry and browser painting attribution'); // CHANGE
        if (campaign.environment && JSON.stringify(campaign.environment) !== JSON.stringify(pilot.environment)) throw Error('Retained pilot environment changed'); // NEW
        if (digest(JSON.stringify(fingerprint(inputs))) !== sourceHash) throw Error('Sources changed during pilot'); campaign.pilotPassed = true; campaign.environment = pilot.environment; persist(); // CHANGE
        if (pilotOnly) { if (!campaign.fixtures.length) campaign.fixtures.push({ count: 25, kind: 'detail' }); campaign.complete = true; delete campaign.error; persist(); summarize(directory, campaign); console.log('PLANTING_FOREGROUND_CAMPAIGN:', directory); return; } // NEW
        if (digest(JSON.stringify(fingerprint(inputs))) !== sourceHash) throw Error('Sources changed during pilot'); // NEW
        if (!fs.existsSync(path.join(directory, 'sources'))) { for (const [name, filename] of inputs) { const target = path.join(directory, 'sources', name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(filename, target); } fs.writeFileSync(path.join(directory, 'sources/manifest.json'), JSON.stringify(sources, null, 2)); } // NEW
        if (JSON.stringify(JSON.parse(fs.readFileSync(path.join(directory, 'sources/manifest.json'), 'utf8'))) !== JSON.stringify(sources)) throw Error('Retained source manifest differs from the campaign'); verifySources(path.join(directory, 'sources')); // CHANGE: retained provenance must also remain intact when resuming a campaign.
        for (const [count, kind] of cases) { // NEW
            if (digest(JSON.stringify(fingerprint(inputs))) !== sourceHash) throw Error('Sources changed; do not combine revisions'); // NEW
            const config = { schema: 1, output: directory, sourceHash, count, kind, samples: 30, warmups: 4, idleMs: 10000, pilot: false }; // NEW
            const existing = campaign.fixtures.find(fixture => fixture.count === count && fixture.kind === kind); // NEW
            const report = existing ? JSON.parse(fs.readFileSync(path.join(directory, count + '-' + kind + '.json'), 'utf8')) : await executeFixture(directory, config); validateFixture(report, config); // NEW
            if (JSON.stringify(report.environment) !== JSON.stringify(campaign.environment)) throw Error('Foreground environment differs from the qualified pilot'); // NEW
            if (!existing) campaign.fixtures.push({ count, kind }); persist(); // NEW
        } // NEW
        if (digest(JSON.stringify(fingerprint(inputs))) !== sourceHash) throw Error('Sources changed before acceptance'); campaign.complete = true; delete campaign.error; persist(); summarize(directory, campaign); console.log('PLANTING_FOREGROUND_CAMPAIGN:', directory); // CHANGE
    } catch (error) { campaign.error = error.stack; persist(); throw error; } // NEW
} // NEW
module.exports = { fingerprint, validateFixture, summarize }; // NEW
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; }); // NEW
