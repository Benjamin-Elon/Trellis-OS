/** Serial peer matrix over actual Syncthing; resumed raw evidence must match the same candidate. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process'); // NEW
const { captureSources } = require('../test/helpers/responsiveness-sources.cjs'); // NEW
const { verifyRuntime } = require('./check-coordinator-qualification.cjs'); // NEW
const { verifyPeerWorkload, verifyPeerQualification } = require('./check-collaboration-qualification.cjs'); // NEW
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW
/** Reject incompatible historical evidence before creating a new campaign. */ // CHANGE
function verifyResumePolicy(previous, development) { // CHANGE
    if (development || previous.pilot !== false || previous.sampleCount !== 5 || previous.statistic !== 'slowest-three-mean' || previous.requestedCampaigns !== 1 || JSON.stringify(previous.protocols) !== '[6]' || JSON.stringify(previous.editCounts) !== '[0,10000]' || !Array.isArray(previous.runs)) throw Error('Resume requires compatible five-sample non-pilot peer evidence.'); // CHANGE
} // CHANGE
function main(args = process.argv.slice(2)) { // NEW
    const project = path.resolve(__dirname, '..'), development = args.includes('--development'), resume = args.find(arg => arg.startsWith('--resume=')); // NEW
    if (args.some(arg => arg !== '--development' && !arg.startsWith('--resume='))) throw Error('Use --development or --resume=summary.json.'); // NEW
    const previous = resume ? JSON.parse(fs.readFileSync(path.resolve(resume.slice(9)), 'utf8')) : null; // NEW
    if (previous) verifyResumePolicy(previous, development); // CHANGE
    const directory = path.join(project, '.test-artifacts/collaboration-release/peer-' + Date.now()); fs.mkdirSync(path.dirname(directory), { recursive: true }); fs.mkdirSync(directory, { recursive: false }); // CHANGE: the first qualification creates its artifact parent while retaining an exclusive campaign directory.
    const sourceRoot = previous ? path.resolve(previous.sourceRoot) : captureSources(project, path.join(directory, 'sources')), candidateHash = verifyRuntime(project, sourceRoot); // NEW
    if (previous && previous.candidateHash !== candidateHash) throw Error('Peer resume candidate changed.'); // NEW
    const summary = { complete: false, accepted: false, pilot: development, sampleCount: development ? 1 : 5, statistic: 'slowest-three-mean', protocols: [6], editCounts: [0, 10000], requestedCampaigns: 1, candidateHash, sourceRoot, runs: [] }, summaryFile = path.join(directory, 'summary.json'); // NEW
    const persist = () => fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2)); persist(); console.log('Peer campaign:', summaryFile); // NEW
    for (let campaignIndex = 1; campaignIndex <= summary.requestedCampaigns; campaignIndex++) for (const edits of summary.editCounts) { // NEW
        verifyRuntime(project, sourceRoot); const run = { gardenProtocol: 6, campaignIndex, edits }, prior = previous?.runs?.find(item => item.gardenProtocol === 6 && item.campaignIndex === campaignIndex && item.edits === edits && item.qualified && item.exitCode === 0); // NEW
        if (prior) { if (hash(prior.resultFile) !== prior.resultHash) throw Error('Resumed raw peer evidence changed.'); verifyPeerWorkload(JSON.parse(fs.readFileSync(prior.resultFile)), run, sourceRoot); summary.runs.push(prior); persist(); continue; } // NEW
        const stem = 'protocol-6-run-' + campaignIndex + '-edits-' + edits, resultFile = path.join(directory, stem + '.json'), logFile = path.join(directory, stem + '.log'), log = fs.openSync(logFile, 'wx'); let child, failure; // NEW
        try { child = spawnSync(process.execPath, [path.join(project, 'test/helpers/peer-save-performance.mjs'), project, sourceRoot, resultFile, String(edits), development ? 'development' : 'qualification'], { cwd: project, windowsHide: true, stdio: ['ignore', log, log], timeout: 30 * 60 * 1000 }); if (child.error) throw child.error; if (child.status !== 0) throw Error('Native peer workload failed.'); verifyRuntime(project, sourceRoot); if (!development) verifyPeerWorkload(JSON.parse(fs.readFileSync(resultFile)), run, sourceRoot); } catch (error) { failure = error.message; } finally { fs.closeSync(log); } // NEW
        summary.runs.push({ ...run, resultFile, logFile, exitCode: child?.status ?? null, resultHash: fs.existsSync(resultFile) ? hash(resultFile) : null, qualified: !development && !failure, error: failure }); persist(); // NEW
        if (failure) { summary.error = failure; persist(); process.exitCode = 1; return; } // NEW
    } // NEW
    summary.complete = true; summary.accepted = !development; persist(); if (!development) { try { verifyPeerQualification(project, summaryFile); } catch (error) { summary.accepted = false; summary.error = error.message; persist(); process.exitCode = 1; } } // NEW
} // NEW
if (require.main === module) { try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; } } // NEW
module.exports = { main, verifyResumePolicy }; // NEW
