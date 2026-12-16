#!/usr/bin/env node
/** Own one isolated Docker campaign; incomplete or changed-source evidence can never qualify a release. */ // NEW
import fs from 'node:fs/promises'; // NEW
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import https from 'node:https'; // NEW
import dockerTls from './lib/hosted-local-tls.cjs';
import { fileURLToPath } from 'node:url'; // NEW
import { command, campaignPath, hash, writeJson, until, tapCounts, accepted, requiredStages, localDockerHost, localDockerEnvironment } from './lib/hosted-local.mjs'; // NEW
import { verifyPackage } from './hosted-local-integrity.mjs'; // NEW
const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), artifacts = path.join(source, '.test-artifacts', 'hosted-local'); // NEW
const suites = ['hosted-local-qualification.test.mjs', 'trellis-hosted-local-runtime.test.mjs', 'trellis-hosting-policy.test.mjs', 'trellis-hosted-pilot.test.mjs', 'trellis-hosting-controller.test.mjs', 'trellis-hosting-engine.test.mjs', 'trellis-field-worker.test.mjs', 'trellis-field-processing.test.mjs', 'trellis-exchange-broker.test.mjs', 'trellis-invitation-exchanges.test.mjs', 'trellis-hosted-pilot-runtime.test.mjs']; // NEW
const qaFiles = [...suites.map(name => 'test/' + name), 'test/trellis-hosted-local-https.test.mjs', 'test/helpers', 'android-companion/www', 'scripts/qualify-hosted-local.mjs', 'scripts/lib/hosted-local.mjs', 'scripts/hosted-local-windows.mjs', 'scripts/hosted-local-audit.mjs', 'deploy/compose.hosted-local.yml', 'deploy/hosted-local-nginx.conf', 'deploy/Dockerfile.hosted-qualification']; // NEW
qaFiles.push('deploy/hosted-renderer-seccomp.json', 'deploy/moby-profiles-LICENSE');
qaFiles.push('scripts/lib/hosted-local-tls.cjs', 'test/hosted-renderer-profile.test.mjs');
suites.push('hosted-renderer-profile.test.mjs');
qaFiles.push('test/trellis-exchange-vault.test.mjs');
suites.push('trellis-exchange-vault.test.mjs');
const seedDatabase = 'trellis_database/Trellis_database.sqlite';
const docker = process.env.TRELLIS_DOCKER || (process.platform === 'win32' && [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Docker/Docker/resources/bin/docker.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs/DockerDesktop/resources/bin/docker.exe')
].find(file => file && existsSync(file))) || 'docker';
async function dockerCommand(args, settings = {}) { return command(docker, ['--host', localDockerHost, ...args], { ...settings, env: localDockerEnvironment(settings.env || process.env) }); } // NEW
const [action = 'help', ...argv] = process.argv.slice(2); // NEW
const options = {}; for (let i = 0; i < argv.length; i += 2) { if (!['--run'].includes(argv[i]) || !argv[i + 1]) throw Error('Use --run RUN_ID.'); options[argv[i].slice(2)] = argv[i + 1]; } // NEW
let directory, state, report; // NEW
const save = async () => { await writeJson(path.join(directory, 'state.json'), state); await writeJson(path.join(directory, 'report.json'), report); }; // NEW
const log = name => path.join(directory, 'logs', name + '.log'); // NEW
async function stage(name, task) { // NEW
    report.accepted = false; const startedAt = new Date().toISOString(); report.stages[name] = { status: 'running', startedAt }; await save(); console.log('Checking ' + name + '…'); // NEW
    try { const evidence = await task(); report.stages[name] = { status: 'passed', startedAt, finishedAt: new Date().toISOString(), evidence }; await save(); return evidence; } // NEW
    catch (error) { report.stages[name] = { status: 'failed', startedAt, finishedAt: new Date().toISOString(), reason: error.message, ...(error.code ? { code: error.code } : {}) }; await save(); throw error; } // NEW
} // NEW
async function snapshot(folder, target = folder) { // NEW
    const rows = []; async function walk(relative) { const current = path.join(folder, relative); for (const item of await fs.readdir(current, { withFileTypes: true })) { const name = path.join(relative, item.name); if (item.isSymbolicLink()) throw Error('Qualification inputs cannot be symlinks.'); if (item.isDirectory()) await walk(name); else rows.push({ path: path.join(target, name).replaceAll('\\', '/'), sha256: hash(await fs.readFile(path.join(current, item.name))) }); } } await walk(''); return rows.sort((a, b) => a.path.localeCompare(b.path)); // NEW
} // NEW
async function prepare() { // NEW
    const id = 'run-' + crypto.randomBytes(12).toString('hex'); directory = campaignPath(artifacts, id); await fs.mkdir(directory, { recursive: true, mode: 0o700 }); await fs.mkdir(path.join(directory, 'logs')); await fs.mkdir(path.join(directory, 'control'), { mode: 0o700 }); // NEW
    state = { version: 1, id, project: 'trellis-' + id, createdAt: new Date().toISOString(), owner: crypto.randomUUID() }; report = { version: 1, id, accepted: false, stages: {}, cleanup: { status: 'pending' }, boundaries: ['local Linux containers', 'no systemd, public-network, physical Android, production-capacity or uptime acceptance'] }; await save(); // NEW
    await stage('package', async () => { // NEW
        await command(process.execPath, ['scripts/package-hosted-pilot.mjs', path.join(directory, 'package')], { cwd: source, log: log('package') }); const manifest = await verifyPackage(path.join(directory, 'package')); // NEW
        for (const item of qaFiles) await fs.cp(path.join(source, item), path.join(directory, 'qualification', item), { recursive: true, filter: name => !path.relative(source, name).split(path.sep).some(part => ['node_modules', '.test-artifacts', '.cache'].includes(part)) });
        await fs.copyFile(path.join(source, 'deploy/Dockerfile.hosted-qualification'), path.join(directory, 'qualification/Dockerfile')); // NEW
        state.qaManifest = await snapshot(path.join(directory, 'qualification'), 'qualification'); state.productionManifest = JSON.parse(await fs.readFile(path.join(directory, 'package/source-manifest.json'), 'utf8')).files; // NEW
        // The production Windows city lookup needs this file. Keep it out of the Linux images.
        report.windowsSeedSha256 = state.windowsSeedSha256 = hash(await fs.readFile(path.join(source, seedDatabase)));
        report.sourceHash = hash(JSON.stringify({ production: manifest.sourceHash, qualification: state.qaManifest, windowsSeedSha256: state.windowsSeedSha256 })); state.sourceHash = report.sourceHash; await save();
        await writeJson(path.join(directory, 'source-manifest.json'), { version: 1, production: state.productionManifest, qualification: state.qaManifest, windowsSeedSha256: state.windowsSeedSha256, sourceHash: report.sourceHash });
        return manifest; // NEW
    }); console.log('Run ID: ' + id); return id; // NEW
} // NEW
async function load() { // NEW
    if (!options.run) throw Error('Specify --run using the generated campaign ID.'); directory = campaignPath(artifacts, options.run); // NEW
    const resolved = await fs.realpath(directory); if ((process.platform === 'win32' ? resolved.toLowerCase() !== directory.toLowerCase() : resolved !== directory) || (await fs.lstat(directory)).isSymbolicLink()) throw Error('Campaign directory cannot redirect through a symlink.'); // NEW
    state = JSON.parse(await fs.readFile(path.join(directory, 'state.json'), 'utf8')); report = JSON.parse(await fs.readFile(path.join(directory, 'report.json'), 'utf8')); // NEW
    if (state.version !== 1 || state.id !== options.run || state.project !== 'trellis-' + options.run || report.id !== state.id || typeof state.owner !== 'string') throw Error('Invalid campaign ownership record.'); // NEW
} // NEW
async function currentSources() { // NEW
    if (!state.windowsSeedSha256 || hash(await fs.readFile(path.join(source, seedDatabase))) !== state.windowsSeedSha256)
        throw Error('Windows seed database missing from manifest or changed since preparation.');
    const packaged = await verifyPackage(path.join(directory, 'package')); if (packaged.sourceHash !== report.stages.package.evidence.sourceHash) throw Error('The prepared package manifest changed.'); // NEW
    if (JSON.stringify(await snapshot(path.join(directory, 'qualification'), 'qualification')) !== JSON.stringify(state.qaManifest)) throw Error('The prepared qualification inputs changed.'); // NEW
    for (const prefix of ['src/main', 'drawio/src/main/webapp']) { const original = state.productionManifest.filter(file => file.path.startsWith(prefix + '/')).map(file => file.path).sort(); const current = (await snapshot(path.join(source, prefix), prefix)).filter(file => !file.path.split('/').includes('WEB-INF')).map(file => file.path).sort(); if (JSON.stringify(current) !== JSON.stringify(original)) throw Error('Production source files were added or removed: ' + prefix); } // NEW
    for (const file of state.productionManifest) if (hash(await fs.readFile(path.join(source, file.path))) !== file.sha256) throw Error('Source changed since preparation: ' + file.path); // NEW
    for (const file of state.qaManifest) { const relative = file.path.slice('qualification/'.length), original = relative === 'Dockerfile' ? 'deploy/Dockerfile.hosted-qualification' : relative; if (hash(await fs.readFile(path.join(directory, file.path))) !== file.sha256 || hash(await fs.readFile(path.join(source, original))) !== file.sha256) throw Error('Qualification source changed: ' + original); } // NEW
    return state.sourceHash; // NEW
} // NEW
async function preflight() { // NEW
    return stage('preflight', async () => { // NEW
        if (process.platform !== 'win32') throw Error('This local campaign requires Windows Docker Desktop and real Windows clients.'); // NEW
        const version = JSON.parse((await dockerCommand(['version', '--format', '{{json .}}'], { log: log('preflight'), timeout: 30000 })).stdout), info = JSON.parse((await dockerCommand(['info', '--format', '{{json .}}'], { timeout: 30000 })).stdout); // NEW
        const compose = (await dockerCommand(['compose', 'version', '--short'], { timeout: 30000 })).stdout.trim(); // NEW
        if (info.OSType !== 'linux' || !['x86_64', 'amd64'].includes(info.Architecture)) throw Error('Select Docker Desktop Linux containers on x64.'); // NEW
        if (info.MemTotal < 4 * 1024 ** 3 || info.NCPU < 2) throw Error('Allocate at least two CPUs and 4 GiB RAM to Docker Desktop; renderer tests may require more.'); // NEW
        if (!/^v?[2-9]\./.test(compose)) throw Error('A supported Docker Compose plugin is required.'); // NEW
        return { node: process.version, hostPlatform: process.platform, endpoint: localDockerHost, client: version.Client?.Version, server: version.Server?.Version, compose, platform: info.OSType, arch: info.Architecture, cpus: info.NCPU, memoryBytes: info.MemTotal }; // NEW
    }); // NEW
} // NEW
function environment() { // NEW
    const posix = value => value.replaceAll('\\', '/'); // NEW
    return { ...process.env, COMPOSE_ANSI: 'never', TRELLIS_RUNTIME_IMAGE: state.project + ':runtime', TRELLIS_QUALIFICATION_IMAGE: state.project + ':qualification', TRELLIS_PACKAGE: posix(path.join(directory, 'package')), TRELLIS_QUALIFICATION: posix(path.join(directory, 'qualification')), TRELLIS_CONTROL: posix(path.join(directory, 'control')), TRELLIS_PROXY_CONFIG: posix(path.join(directory, 'qualification/deploy/hosted-local-nginx.conf')), TRELLIS_TLS: posix(path.join(directory, 'tls')), TRELLIS_CA_CERT: posix(path.join(directory, 'private/ca.crt')) }; // NEW
} // NEW
async function compose(args, settings = {}) { // NEW
    const filename = path.join(directory, 'qualification/deploy/compose.hosted-local.yml'), expected = state.qaManifest.find(file => file.path === 'qualification/deploy/compose.hosted-local.yml'); // NEW
    if (!expected || hash(await fs.readFile(filename)) !== expected.sha256) throw Error('Campaign Compose configuration changed; no Docker resources were modified.'); // NEW
    const seccomp = state.qaManifest.find(file => file.path === 'qualification/deploy/hosted-renderer-seccomp.json');
    if (seccomp && hash(await fs.readFile(path.join(directory, seccomp.path))) !== seccomp.sha256) throw Error('Campaign renderer profile changed.');
    return dockerCommand(['compose', '--project-name', state.project, '--file', filename, '--profile', 'qualification', ...args], { cwd: source, env: environment(), log: log(settings.name || 'compose'), ...settings }); // NEW
} // NEW
async function build() { // NEW
    await currentSources(); await preflight(); // NEW
    await stage('images', async () => { await compose(['build', '--builder', 'default', 'hosting']); await compose(['build', '--builder', 'default', 'runner']); await compose(['pull', 'proxy']); const images = JSON.parse((await dockerCommand(['image', 'inspect', environment().TRELLIS_RUNTIME_IMAGE, environment().TRELLIS_QUALIFICATION_IMAGE, 'nginx:stable-alpine@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3'])).stdout); return images.map(image => ({ id: image.Id, digests: image.RepoDigests, architecture: image.Architecture })); }); // NEW
} // NEW
async function certificates() { // NEW
    await stage('certificates', async () => { // NEW
        if (state.caThumbprint) throw Error('Remove the previous campaign trust before issuing another certificate.'); // NEW
        await fs.mkdir(path.join(directory, 'private'), { mode: 0o700 }); await fs.mkdir(path.join(directory, 'tls'), { mode: 0o700 }); // NEW
        const image = environment().TRELLIS_RUNTIME_IMAGE, mount = ['run', '--rm', '--user', '0:0', '--entrypoint', 'openssl', '--mount', 'type=bind,source=' + path.join(directory, 'private') + ',target=/ca', '--mount', 'type=bind,source=' + path.join(directory, 'tls') + ',target=/tls', image]; // NEW
        await dockerCommand([...mount, 'req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-keyout', '/ca/ca.key', '-out', '/ca/ca.crt', '-days', '7', '-subj', '/CN=Trellis Local Qualification ' + state.id, '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'], { log: log('certificates') }); // NEW
        await dockerCommand([...mount, 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', '/tls/server.key', '-out', '/ca/server.csr', '-subj', '/CN=localhost'], { log: log('certificates') }); // NEW
        await fs.writeFile(path.join(directory, 'private/leaf.cnf'), 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,DNS:broker,IP:127.0.0.1\n'); // NEW
        await dockerCommand([...mount, 'x509', '-req', '-in', '/ca/server.csr', '-CA', '/ca/ca.crt', '-CAkey', '/ca/ca.key', '-CAcreateserial', '-out', '/tls/server.crt', '-days', '7', '-extfile', '/ca/leaf.cnf'], { log: log('certificates') }); // NEW
        await dockerCommand(['run', '--rm', '--user', '0:0', '--entrypoint', 'chmod', '--mount', 'type=bind,source=' + path.join(directory, 'tls') + ',target=/tls', image, '444', '/tls/server.key', '/tls/server.crt'], { log: log('certificates') }); // NEW: the isolated proxy UID needs leaf-key read access; no other service mounts this directory.
        const ca = new crypto.X509Certificate(await fs.readFile(path.join(directory, 'private/ca.crt')));
        await fs.unlink(path.join(directory, 'private/ca.key'));
        // Linux and Windows fixtures receive NODE_EXTRA_CA_CERTS. Host probes pass ca explicitly.
        return { thumbprint: ca.fingerprint256, validTo: ca.validTo, trustStore: 'process' };
    }); // NEW
} // NEW
async function powershell(script, env = {}) { return command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$ErrorActionPreference = "Stop"; ' + script], { env: { ...process.env, ...env }, log: log('certificates'), timeout: 30000 }); } // NEW
async function up() { await build(); await certificates(); state.servicesCreated = true; await save(); await compose(['up', '-d', '--wait', 'broker', 'proxy']); const ca = await fs.readFile(path.join(directory, 'private/ca.crt')); await until('Local HTTPS broker ready', () => brokerRequest('https://localhost:8443', ca, 'GET', '/connect'), 30000); console.log('Local broker: https://localhost:8443'); } // NEW
async function peer(input) { const result = await compose(['exec', '-T', 'peer', 'node', 'test/helpers/hosted-local-peer.mjs', 'call'], { input: JSON.stringify(input), name: 'peer-control' }); return JSON.parse(result.stdout); } // NEW
async function audit() { const input = await fs.readFile(path.join(directory, 'qualification/scripts/hosted-local-audit.mjs'), 'utf8'); return JSON.parse((await compose(['exec', '-T', 'hosting', 'node', '--input-type=module'], { input, name: 'isolation' })).stdout); } // NEW
async function operator(args) { await compose(['run', '--rm', '--no-deps', 'operator', 'scripts/hosted-pilot.mjs', ...args, '--data', '/var/lib/trellis-hosted-pilot'], { name: 'operator' }); } // NEW
export async function brokerRequest(origin, ca, method, route, body, capability) { // NEW
    const agent = new https.Agent({ keepAlive: false });
    if (state?.dockerPipe && origin === 'https://localhost:8443') {
        agent.createConnection = () => dockerTls.connect({ docker, project: state.project, ca });
    }
    return new Promise((resolve, reject) => { const bytes = body === undefined ? undefined : JSON.stringify(body); const request = https.request(new URL(route, origin), { agent, method, ca, rejectUnauthorized: true, timeout: 15000, headers: { ...(bytes ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bytes) } : {}), ...(capability ? { Authorization: 'Bearer ' + capability } : {}) } }, response => { let text = ''; response.on('data', chunk => { text += chunk; }); response.on('end', () => { if (response.statusCode >= 400) reject(Error('Broker HTTP ' + response.statusCode)); else { try { resolve(JSON.parse(text)); } catch { resolve(text); } } }); }); request.on('error', reject); request.on('timeout', () => request.destroy(Error('Broker timed out.'))); request.end(bytes); }); // NEW
} // NEW
async function linuxTests() { // NEW
    await currentSources(); await stage('linux-suites', async () => { const result = await compose(['run', '--rm', '--no-deps', 'runner', '--test', '--test-concurrency=1', '--test-reporter=tap', ...suites.map(name => 'test/' + name)], { name: 'linux-suites' }); return tapCounts(result.stdout); }); // NEW
    await stage('https', async () => { const result = await compose(['run', '--rm', '--no-deps', 'runner', '--test', '--test-reporter=tap', 'test/trellis-hosted-local-https.test.mjs'], { name: 'https' }); return tapCounts(result.stdout); }); // NEW
    await compose(['up', '-d', 'peer']); await until('Qualification peer control socket', () => compose(['exec', '-T', 'peer', 'test', '-S', '/tmp/trellis-qualification-peer.sock']), 30000); // NEW
    const grants = {}; // NEW
    await stage('replication', async () => { // NEW
        for (const [id, port] of [['a', 23001], ['b', 23002], ['community', 23003]]) { // NEW
            const request = await peer({ operation: 'create', id }); await writeJson(path.join(directory, 'control/request-' + id + '.json'), request); // NEW
            await operator(['offer', '--input', '/control/request-' + id + '.json', '--output', '/control/offer-' + id + '.json', '--address', 'tcp://hosting:' + port, ...(id === 'community' ? [] : ['--paid-through', new Date(Date.now() + 7 * 86400000).toISOString()])]); // NEW
            const hosting = JSON.parse(await fs.readFile(path.join(directory, 'control/offer-' + id + '.json'), 'utf8')); grants[id] = { hosting, scope: request.scope }; // NEW
            await writeJson(path.join(directory, 'control/enrollment-' + id + '.json'), await peer({ operation: 'approve', id, hosting })); await operator(['enroll', '--input', '/control/enrollment-' + id + '.json']); // NEW
        } // NEW
        state.grants = grants; await save(); await compose(['up', '-d', '--wait', 'hosting']); // NEW
        for (const id of ['a', 'b', 'community']) await until('Verified ' + id + ' hosted readiness', async () => { const value = await peer({ operation: 'status', id }); const candidates = value.backups || value.candidates || []; return candidates.some(item => item.deviceId === grants[id].hosting.offer.payload.deviceId && item.ready); }); // NEW
        return { scopes: 3, verifiedReady: true }; // NEW
    }); // NEW
    await stage('takeover', async () => { // NEW
        for (const id of ['a', 'community']) { const result = await peer({ operation: 'stop', id }); if (!result.ok) throw Error('Peer shutdown is unconfirmed.'); } // NEW
        await new Promise(resolve => setTimeout(resolve, 90000)); // NEW
        for (const id of ['a', 'community']) { await peer({ operation: 'start', id }); await until('Linux takeover observed by returning ' + id, async () => { const value = await peer({ operation: 'status', id }); return (value.current?.deviceId || value.coordinatorDeviceId) === grants[id].hosting.offer.payload.deviceId; }); } // NEW
        return { project: true, community: true, clocks: 'real' }; // NEW
    }); // NEW
    await stage('remote-save', async () => until('Accepted save through hosted authority', async () => { const result = await peer({ operation: 'save', id: 'a' }); return result.accepted && result; })); // NEW
    await stage('handback', async () => { await peer({ operation: 'prefer-member', id: 'a' }); const member = (await peer({ operation: 'descriptor', id: 'a' })).members.find(item => item.userId === 'alice').deviceId; await until('Verified preferred-member handback', async () => (await peer({ operation: 'status', id: 'a' })).current.deviceId === member, 240000); return { coordinator: member, readinessWindowMs: 60000 }; }); // NEW
    await stage('isolation', async () => { // NEW
        const result = await audit(); // NEW
        for (const [service, forbidden] of [['hosting', '/var/lib/trellis-exchange-broker'], ['broker', '/var/lib/trellis-hosted-pilot']]) await compose(['exec', '-T', service, 'node', '-e', 'try{require("node:fs").readdirSync(process.argv[1]);throw Error("Cross-service data was readable")}catch(error){if(error.code!=="EACCES")throw error}', forbidden], { name: 'isolation' }); // NEW
        const competing = await compose(['run', '--rm', '--no-deps', 'operator', 'scripts/hosted-pilot.mjs', 'init', '--data', '/var/lib/trellis-hosted-pilot'], { name: 'isolation', allowFailure: true }); if (competing.code === 0 || !/Another hosted pilot owner/.test(competing.stderr)) throw Error('A concurrent container owner was not correctly rejected.'); return { ...result, serviceAccountsIsolated: true, concurrentOwnerRejected: true }; // NEW
    }); // NEW
    await stage('restart', async () => { // NEW
        const before = await audit(); await compose(['kill', '-s', 'SIGKILL', 'hosting']); await compose(['up', '-d', '--force-recreate', '--wait', 'hosting']); // NEW
        await until('Replica readiness after abrupt container replacement', async () => (await peer({ operation: 'status', id: 'b' })).backups.some(item => item.source === 'hosted' && item.ready)); const after = await audit(); // NEW
        if (JSON.stringify(before.scopes) !== JSON.stringify(after.scopes)) throw Error('Scope identities or ports changed across replacement.'); return { ownerRecovered: true, scopes: after.scopes }; // NEW
    }); // NEW
    await brokerRestart(); // NEW
} // NEW
async function brokerRestart() { // NEW
    await stage('broker-restart', async () => { const ca = await fs.readFile(path.join(directory, 'private/ca.crt')), origin = 'https://localhost:8443'; const mailbox = await brokerRequest(origin, ca, 'POST', '/v1/exchanges', { kind: 'pairing' }); // NEW
        await brokerRequest(origin, ca, 'POST', '/v1/exchanges/' + mailbox.id, { id: 'restart-proof', envelope: { data: 'synthetic-ciphertext' } }, mailbox.guest); // NEW
        await compose(['stop', 'proxy', 'broker']); await compose(['up', '-d', '--force-recreate', '--wait', 'broker', 'proxy']); // NEW
        const result = await until('HTTPS broker restart recovery', () => brokerRequest(origin, ca, 'GET', '/v1/exchanges/' + mailbox.id + '?after=0', undefined, mailbox.owner), 30000); if (result.messages[0]?.id !== 'restart-proof') throw Error('Broker lost its durable ciphertext.'); return { durable: true }; // NEW
    }); // NEW
} // NEW
async function windows() { // NEW
    await currentSources(); await stage('windows', async () => { const { qualifyWindows } = await import('./hosted-local-windows.mjs'); return qualifyWindows({ source, directory, ca: path.join(directory, 'private/ca.crt'), origin: 'https://localhost:8443', compose, operator, report }); }); // NEW
} // NEW
async function down(purge = false) { // NEW
    const errors = []; if (report.stages.windows?.code === 'WINDOWS_SHUTDOWN_UNCONFIRMED') errors.push('Windows client shutdown was not confirmed; retain its profiles for operator review.'); // NEW
    if (state.servicesCreated) {
        try { await compose(['logs', '--no-color'], { name: 'service-logs', timeout: 30000 }); }
        catch (error) { errors.push(error.message); }
        try { await compose(['down', '--timeout', '45', ...(purge ? ['--volumes'] : [])], { name: 'cleanup', timeout: 120000 }); }
        catch (error) { errors.push(error.message); }
    }
    if (state.caThumbprint) { try { await powershell('if ($env:TRELLIS_CA_THUMBPRINT -notmatch "^[A-F0-9]{40}$") { throw "Invalid campaign fingerprint" }; $target = "Cert:\\CurrentUser\\Root\\" + $env:TRELLIS_CA_THUMBPRINT; if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }; if (Test-Path -LiteralPath $target) { throw "Certificate removal was not confirmed" }', { TRELLIS_CA_THUMBPRINT: state.caThumbprint }); delete state.caThumbprint; } catch (error) { errors.push(error.message); } } // NEW
    // An unclean client shutdown preserves the profile, never the signing material.
    for (const name of ['private/ca.key', 'tls/server.key']) {
        try { await fs.rm(path.join(directory, name), { force: true }); }
        catch (error) { errors.push(error.message); }
    }
    if (purge && !errors.length) for (const entry of await fs.readdir(directory, { withFileTypes: true })) { if (!/^win-[a-f0-9]{12}$/.test(entry.name)) continue; const target = path.resolve(directory, entry.name); if (path.dirname(target) !== directory || entry.isSymbolicLink()) throw Error('Invalid Windows profile cleanup target.'); await fs.copyFile(path.join(target, 'native.log'), log(entry.name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
        const root = await fs.realpath(tmpdir());
        const runtime = path.join(root, 'trellis-' + state.id + '-' + entry.name);
        if (existsSync(runtime)) {
            if (path.dirname(runtime) !== root || (await fs.lstat(runtime)).isSymbolicLink() ||
                path.dirname(await fs.realpath(runtime)) !== root ||
                await fs.readFile(path.join(runtime, '.trellis-owner'), 'utf8') !== target)
                throw Error('Unexpected Windows runtime profile ownership.');
            await fs.rm(runtime, { recursive: true });
        }
        await fs.rm(target, { recursive: true, force: true });
    }
    report.cleanup = { status: errors.length ? 'failed' : 'passed', stoppedAt: new Date().toISOString(), volumes: purge ? 'removed' : 'retained', profiles: purge ? 'removed' : 'retained', errors }; await save(); // NEW
    if (errors.length) throw Error('Campaign cleanup incomplete: ' + errors.join('; ')); // NEW
} // NEW
async function verify() { // NEW
    try { const current = await currentSources(); delete report.sourceError; report.accepted = accepted(report, current); } catch (error) { report.accepted = false; report.sourceError = error.message; } // NEW
    await save(); console.log(JSON.stringify({ run: state.id, accepted: report.accepted, pending: requiredStages.filter(name => report.stages[name]?.status !== 'passed'), cleanup: report.cleanup.status, report: path.join(directory, 'report.json') }, null, 2)); return report.accepted; // NEW
} // NEW
async function main() { // NEW
    if (action === 'help') { console.log('node scripts/qualify-hosted-local.mjs prepare|qualify|config|preflight|up|test|windows|verify|down|cleanup [--run run-ID]\nprepare writes only isolated build inputs; qualify runs every gate and stops services afterward.'); return; } // NEW
    if (action === 'prepare' || action === 'qualify' && !options.run) await prepare(); else await load(); // NEW
    if (action === 'prepare') return; // NEW
    if (action === 'up' || action === 'qualify') {
        state.dockerPipe = process.env.TRELLIS_LOCAL_DOCKER_TLS === 'pipe';
        report.windowsTransport = state.dockerPipe ? 'Docker Desktop pipe with authenticated HTTPS' : 'localhost HTTPS port';
        if (state.dockerPipe) report.boundaries.push('Direct Windows HTTPS port unqualified');
    }
    delete process.env.TRELLIS_LOCAL_DOCKER_PROJECT;
    if (state.dockerPipe) {
        process.env.TRELLIS_LOCAL_DOCKER_PROJECT = state.project;
        process.env.TRELLIS_DOCKER = docker;
    }
    if (action === 'qualify') delete report.lastError;
    try { // NEW
        if (action === 'qualify') { try { await up(); await linuxTests(); await windows(); } finally { await down(); } if (!await verify()) process.exitCode = 1; } // NEW
        else if (action === 'config') { const result = await compose(['config', '--format', 'json'], { name: 'compose-config', timeout: 30000 }); const value = JSON.parse(result.stdout); console.log('Validated Compose configuration for ' + Object.keys(value.services).length + ' services.'); } else if (action === 'preflight') await preflight(); else if (action === 'up') await up(); else if (action === 'test') await linuxTests(); else if (action === 'windows') await windows(); else if (action === 'down') await down(); else if (action === 'cleanup') await down(true); else if (action === 'verify') { if (!await verify()) process.exitCode = 1; } else throw Error('Unknown qualification command.'); // NEW
    } catch (error) { report.accepted = false; report.lastError = error.message; await save(); throw error; } // NEW
} // NEW
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main().catch(error => { console.error(error.message); process.exitCode = 1; }); // NEW
