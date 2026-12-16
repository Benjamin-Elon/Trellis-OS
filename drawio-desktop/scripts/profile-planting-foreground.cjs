/** Full production renderer: qualify once, freeze sources, then score one isolated process per format. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'); // CHANGE
const { runProductionFixture } = require('../test/helpers/electron-shutdown.cjs'); // CHANGE
const { sourceInventory, verifySources } = require('../test/helpers/responsiveness-sources.cjs'); // CHANGE
const { distribution, validateFixture } = require('../test/helpers/planting-foreground-metrics.cjs'); // CHANGE
const { SCHEMA, VARIANTS, PHASES, comparisonConfig, phaseKey } = require('../test/helpers/planting-foreground-protocol.cjs'); // CHANGE
const project = path.resolve(__dirname, '..'), digest = content => crypto.createHash('sha256').update(content).digest('hex'); // CHANGE
function sourceInputs() { // CHANGE
    const inputs = new Map([...sourceInventory(project)].filter(([name]) => /^(main\/|browser-js\/|plugins\/|webapp-resources\/|mxClient.js$|index.html$|package.json$|.*lock(?:\.json|\.yaml)?$)/.test(name))); // CHANGE
    for (const name of ['module-clusters-production-electron.cjs', 'planting-foreground-profile.cjs', 'planting-foreground-renderer.js', 'planting-foreground-metrics.cjs', 'planting-foreground-protocol.cjs', 'project-images.cjs', 'responsiveness-sources.cjs', 'electron-shutdown.cjs', 'electron-fixture-main.cjs', 'electron-fixture-log.cjs']) inputs.set('helpers/' + name, path.join(project, 'test/helpers', name)); // CHANGE
    inputs.set('profile-planting-foreground.cjs', __filename); inputs.set('trellis_seed.config.json', path.join(project, 'trellis_seed.config.json')); return inputs; // CHANGE
} // CHANGE
function fingerprint(inputs) { return Object.fromEntries([...inputs].sort(([a], [b]) => a.localeCompare(b)).map(([name, filename]) => [name, digest(fs.readFileSync(filename))])); } // CHANGE
/** Accept only a real full-app qualification with attribution and complete warm-cache coverage for every format. */ // CHANGE
function validateQualification(report, config) { // CHANGE
    validateFixture(report, config); // CHANGE
    for (const variant of VARIANTS) { // CHANGE
        const preparation = report.preparations?.[variant], rows = Object.values(report.phases).filter(row => row.variant === variant && row.diagnostic); // CHANGE
        if (!preparation || variant !== 'native' && preparation.fixture.cache.cached !== config.groups) throw Error('Qualification lacks complete warm-cache coverage: ' + variant); // CHANGE
        if (!rows.some(row => row.exclusive['geometry-validation']?.count > 0) || !rows.some(row => Object.entries(row.exclusive).some(([name, value]) => name.startsWith('labels.') && value.count > 0)) || !rows.some(row => Object.keys(row.engine.eventCounts).some(name => /Paint|RasterTask/.test(name)))) throw Error('Qualification lacks geometry, live-label or painting attribution: ' + variant); // CHANGE
        if (!rows.some(row => row.rendererCpu?.length && row.mainCpu?.length)) throw Error('Qualification lacks CPU profiles: ' + variant); // CHANGE
    } // CHANGE
} // CHANGE
function summarize(directory, campaign) { // CHANGE
    const rows = VARIANTS.filter(variant => campaign.completed.includes(variant)).map(variant => { // CHANGE
        const report = JSON.parse(fs.readFileSync(path.join(directory, variant + '.json'), 'utf8')); // CHANGE
        const phases = Object.fromEntries(PHASES.map(phase => { // CHANGE
            const scored = report.phases[phaseKey(variant, 'scored', phase)], diagnostic = report.phases[phaseKey(variant, 'diagnostic', phase)]; // CHANGE
            return [phase, { latency: scored.latency, frames: scored.frameIntervals, preview: distribution(scored.samples.map(sample => sample.previewMs).filter(Number.isFinite)), commit: distribution(scored.samples.map(sample => sample.commitMs).filter(Number.isFinite)), fixture: scored.fixture, coverage: scored.samples.map(sample => ({ cache: sample.cache, coverage: sample.coverage, drawingNodes: sample.drawingNodes, states: sample.states, scale: sample.scale })), diagnostic: { latency: diagnostic.latency, exclusive: diagnostic.exclusive, engine: diagnostic.engine, engineSegments: diagnostic.engineSegments, rendererCpu: diagnostic.rendererCpu, mainCpu: diagnostic.mainCpu } }]; // CHANGE
        })); // CHANGE
        return { variant, preparation: report.preparations[variant], environment: report.environment, camera: report.camera, phases }; // CHANGE
    }); // CHANGE
    const summary = { schema: SCHEMA, complete: campaign.complete, sourceHash: campaign.sourceHash, order: VARIANTS, rounds: 1, groups: 250, circles: 1000, interpretation: 'One scored round per format. Diagnostic samples are unscored. This does not establish a crossover or between-run confidence.', rows }; // CHANGE
    fs.writeFileSync(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2)); return summary; // CHANGE
} // CHANGE
async function executeFixture(directory, config) { // CHANGE
    fs.mkdirSync(directory, { recursive: true }); const name = config.qualification ? 'qualification' : config.variants[0], configFile = path.join(directory, name + '.config.json'); // CHANGE
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2)); // CHANGE
    const result = await runProductionFixture(path.join(project, 'test/helpers/module-clusters-production-electron.cjs'), { DRAWIO_ENV: 'production', TRELLIS_PHASE5_HIDDEN: '0', TRELLIS_FIXTURE_LIVE_OUTPUT: '1', TRELLIS_FIXTURE_OWNER_FILE: path.join(directory, 'active-fixture.json'), TRELLIS_PLANTING_PROFILE_CONFIG: configFile }, 5400000, ['--planting-foreground-profile']); // CHANGE
    fs.writeFileSync(path.join(directory, name + '.stdout.log'), result.stdout); fs.writeFileSync(path.join(directory, name + '.stderr.log'), result.stderr); // CHANGE
    if (result.code || result.signal || result.forced || result.timedOut || !result.stdout.includes('PLANTING_FOREGROUND_RESULT:')) throw Error('Foreground ' + name + ' failed; inspect ' + directory + '\n' + result.stdout.slice(-4000) + '\n' + result.stderr.slice(-2500)); // CHANGE
    const report = JSON.parse(fs.readFileSync(path.join(directory, name + '.json'), 'utf8')); validateFixture(report, config); return report; // CHANGE
} // CHANGE
async function main() { // CHANGE
    const option = name => process.argv.find(argument => argument.startsWith('--' + name + '='))?.slice(name.length + 3), qualificationOnly = process.argv.includes('--pilot'), resume = option('resume'); // CHANGE
    const directory = path.resolve(resume || option('output') || path.join(project, '.test-artifacts/planting-foreground', 'comparison-' + Date.now())); // CHANGE
    const parent = path.resolve(project, '.test-artifacts/planting-foreground'); if (!directory.startsWith(parent + path.sep)) throw Error('Foreground artifacts must be below ' + parent); // CHANGE
    fs.mkdirSync(directory, { recursive: true }); const inputs = sourceInputs(), sources = fingerprint(inputs), sourceHash = digest(JSON.stringify(sources)), campaignFile = path.join(directory, 'campaign.json'); // CHANGE
    const campaign = fs.existsSync(campaignFile) ? JSON.parse(fs.readFileSync(campaignFile, 'utf8')) : { schema: SCHEMA, sourceHash, sources, qualificationOnly, order: [...VARIANTS], rounds: 1, completed: [], complete: false }; // CHANGE
    if (campaign.schema !== SCHEMA || campaign.sourceHash !== sourceHash || campaign.qualificationOnly !== qualificationOnly || JSON.stringify(campaign.order) !== JSON.stringify(VARIANTS) || campaign.rounds !== 1) throw Error('Resume differs in source or comparison protocol'); // CHANGE
    const persist = () => fs.writeFileSync(campaignFile, JSON.stringify(campaign, null, 2)); // CHANGE
    const verifyWorking = () => { if (digest(JSON.stringify(fingerprint(inputs))) !== sourceHash) throw Error('Sources changed; do not combine revisions'); }; persist(); // CHANGE
    try { // CHANGE
        const qualificationDirectory = path.join(directory, 'qualification'), qualificationConfig = comparisonConfig(qualificationDirectory, sourceHash); // CHANGE
        const qualification = campaign.qualified ? JSON.parse(fs.readFileSync(path.join(qualificationDirectory, 'qualification.json'), 'utf8')) : await executeFixture(qualificationDirectory, qualificationConfig); // CHANGE
        validateQualification(qualification, qualificationConfig); verifyWorking(); // CHANGE
        if (campaign.environment && JSON.stringify(campaign.environment) !== JSON.stringify(qualification.environment)) throw Error('Retained qualification environment changed'); // CHANGE
        campaign.qualified = true; campaign.environment = qualification.environment; campaign.camera = qualification.camera; persist(); // CHANGE
        if (qualificationOnly) { campaign.complete = true; delete campaign.error; persist(); console.log('PLANTING_FOREGROUND_QUALIFIED:', directory); return; } // CHANGE
        const snapshot = path.join(directory, 'sources'); // CHANGE
        if (!fs.existsSync(snapshot)) { // CHANGE
            for (const [name, filename] of inputs) { const target = path.join(snapshot, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(filename, target); } // CHANGE
            fs.writeFileSync(path.join(snapshot, 'manifest.json'), JSON.stringify(sources, null, 2)); // CHANGE
        } // CHANGE
        if (JSON.stringify(JSON.parse(fs.readFileSync(path.join(snapshot, 'manifest.json'), 'utf8'))) !== JSON.stringify(sources)) throw Error('Retained source manifest differs from campaign'); verifySources(snapshot); verifyWorking(); // CHANGE
        for (const variant of VARIANTS) { // CHANGE
            const config = comparisonConfig(directory, sourceHash, variant, campaign.camera); verifyWorking(); // CHANGE
            const report = campaign.completed.includes(variant) ? JSON.parse(fs.readFileSync(path.join(directory, variant + '.json'), 'utf8')) : await executeFixture(directory, config); // CHANGE
            validateFixture(report, config); if (JSON.stringify(report.environment) !== JSON.stringify(campaign.environment)) throw Error('Foreground environment changed between formats'); verifyWorking(); // CHANGE
            if (!campaign.completed.includes(variant)) campaign.completed.push(variant); persist(); summarize(directory, campaign); // CHANGE
        } // CHANGE
        verifyWorking(); campaign.complete = true; delete campaign.error; persist(); summarize(directory, campaign); console.log('PLANTING_FOREGROUND_CAMPAIGN:', directory); // CHANGE
    } catch (error) { campaign.error = error.stack; persist(); throw error; } // CHANGE
} // CHANGE
module.exports = { fingerprint, validateFixture, validateQualification, summarize }; // CHANGE
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; }); // CHANGE
