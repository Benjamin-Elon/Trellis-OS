/** Real Windows clients, real IPC and real TLS. Synthetic identities never touch normal app profiles. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { tmpdir } from 'node:os';
import crypto from 'node:crypto'; // NEW
import assert from 'node:assert/strict'; // NEW
import { createRequire } from 'node:module'; // NEW
import { until as waitUntil, writeJson } from './lib/hosted-local.mjs';
function until(label, ...args) {
    console.log('Checking ' + label);
    return waitUntil(label, ...args);
}
const require = createRequire(import.meta.url); // NEW
export async function launchWindowsClient({ source, directory, ca, origin, profile }) { // NEW
    if (process.platform !== 'win32') throw Error('Windows acceptance must run on Windows.'); // NEW
    const run = path.basename(directory);
    if (!/^run-[a-f0-9]{24}$/.test(run) || path.dirname(directory) !== path.join(source, '.test-artifacts/hosted-local'))
        throw Error('Invalid Windows campaign directory.');
    profile ||= path.join(directory, 'win-' + crypto.randomBytes(6).toString('hex'));
    if (path.dirname(profile) !== directory || !/^win-[a-f0-9]{12}$/.test(path.basename(profile)))
        throw Error('Invalid Windows campaign profile.');
    await fs.mkdir(profile, { recursive: true });
    // Keep the real Documents path outside the protected application directory.
    // Reopening the same profile must preserve the library's absolute paths.
    const runtime = path.join(tmpdir(), 'trellis-' + run + '-' + path.basename(profile));
    const marker = path.join(runtime, '.trellis-owner');
    try {
        await fs.mkdir(runtime, { mode: 0o700 });
        await fs.writeFile(marker, profile, { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if (error.code !== 'EEXIST' || (await fs.lstat(runtime)).isSymbolicLink() ||
            await fs.readFile(marker, 'utf8') !== profile) throw error;
    }
    const output = await fs.open(path.join(profile, 'native.log'), 'a', 0o600), env = { ...process.env, TRELLIS_LOCAL_PROFILE: profile, TRELLIS_BROKER_URL: origin, ...(ca ? { NODE_EXTRA_CA_CERTS: ca } : {}) }; // NEW
    delete env.ELECTRON_RUN_AS_NODE; delete env.TRELLIS_BROKER_TEST_LOOPBACK; delete env.NODE_TLS_REJECT_UNAUTHORIZED; delete env.NODE_OPTIONS; // NEW
    const stopRelay = await require('./lib/hosted-local-tls.cjs').openFixtureRelay(env);
    let fixture;
    try { fixture = require(path.join(source, 'test/helpers/electron-shutdown.cjs')).launchElectronFixture([path.join(source, 'test/helpers/hosted-local-windows.cjs')], { cwd: source, env, windowsHide: true, stdio: ['ignore', output.fd, output.fd, 'ipc'], serialization: 'json', requestStop: child => child.send({ operation: 'quit' }) }); }
    catch (error) { await stopRelay?.(); await output.close(); throw error; }
    const { child } = fixture, pending = new Map(); let sequence = 0, fatal, exited = false; // NEW
    child.once('close', (code, signal) => { exited = true; fatal ||= Error('Windows fixture exited ' + code + (signal ? ' / ' + signal : '')); for (const task of pending.values()) { clearTimeout(task.timer); task.reject(fatal); } pending.clear(); }); // NEW
    child.once('error', error => { fatal = error; }); child.on('message', message => { if (message.fatal) { fatal = Error(message.fatal); return; } const task = pending.get(message.id); if (!task) return; clearTimeout(task.timer); pending.delete(message.id); message.error ? task.reject(Error(message.error)) : task.resolve(message.value); }); // NEW
    function call(operation, fields = {}) { if (fatal || exited) return Promise.reject(fatal); const id = ++sequence; return new Promise((resolve, reject) => { const timer = setTimeout(() => { pending.delete(id); reject(Error('Windows fixture command timed out.')); }, 180000); pending.set(id, { resolve, reject, timer }); child.send({ id, operation, ...fields }, error => { if (error) { clearTimeout(timer); pending.delete(id); reject(error); } }); }); } // NEW
    const client = { profile, evaluate: expression => call('evaluate', { expression }), environment: () => call('environment'), screenshot: async name => fs.writeFile(path.join(directory, name + '.png'), Buffer.from(await call('screenshot'), 'base64')), async close() { let result; try { result = await fixture.stop(); } finally { await Promise.all([output.close(), stopRelay?.()]); } if (result.code !== 0 || result.signal) throw Error('Windows fixture shutdown failed with code ' + result.code + ' and signal ' + result.signal); } }; // NEW
    try { await until('Production Windows app-ready signal', async () => { if (fatal) throw fatal; return call('ready'); }, 180000); await client.evaluate('new Promise(resolve => Draw.loadPlugin(ui => { window.hostedLocalUi = ui; resolve(true); }))'); return client; } // NEW
    catch (error) { await client.close().catch(() => {}); throw error; } // NEW
} // NEW
async function createIdentity(client, name) { // NEW
    // Let the production login controller finish its first read. After saving
    // the fixture identity, return through the wizard so it rereads the session.
    await until('Create identity action', () => client.evaluate(`(() => {
        const button = label => [...document.querySelectorAll('.trellis-identity-gate button')]
            .find(item => !item.disabled && item.textContent === label);
        if (!button('Back to log in')) button('Create identity')?.click();
        return !!button('Back to log in');
    })()`));
    const created = await client.evaluate(`(async()=>{const catalog=await trellisGardenLibrary.cities(), city=catalog.cities[0];if(!city)throw Error('No production home city is available.');const made=await trellisIdentity.create({homeCityId:city.cityId,username:${JSON.stringify(name)},password:'local-qualification-only-password',keepLoggedIn:true,license:{version:'3',termsVersion: '3', declaration: 'ordinary',oathCompletedAt:new Date().toISOString(),name:${JSON.stringify(name)},signature:${JSON.stringify(name)},email:'qualification@example.test'}});await trellisIdentity.saveProfile({...made.session,profile:{displayName:${JSON.stringify(name)}}});return {session:made.session,city};})()`); // NEW
    await client.evaluate(`[...document.querySelectorAll('.trellis-identity-gate button')]
        .find(item => item.textContent === 'Back to log in').click()`);
    await until('Licensed editor session', () => client.evaluate(
        'TrellisIdentityGate.isReady(hostedLocalUi) && !hostedLocalUi.openingFile'));
    return created;
} // NEW
export async function qualifyWindows({ source, directory, ca, origin, compose }) { // NEW
    const clients = new Set(), evidence = {}; let owner, paired, recipient, ownerData; // NEW
    const launch = async profile => { const client = await launchWindowsClient({ source, directory, ca, origin, profile }); clients.add(client); return client; }; // NEW
    const close = async client => { await client.close(); clients.delete(client); }; // NEW
    const operation = (client, api, method, payload) => client.evaluate(`${api}.${method}(${JSON.stringify(payload || {})})`); // NEW
    try { // NEW
        owner = await launch(); evidence.environment = await owner.environment(); const binaryDirectory = path.join(source, 'vendor/syncthing', 'win32-' + process.arch), nativeManifest = JSON.parse(await fs.readFile(path.join(binaryDirectory, 'manifest.json'), 'utf8')); assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(binaryDirectory, 'syncthing.exe'))).digest('hex'), nativeManifest.binarySha256); evidence.environment.syncthing = { version: nativeManifest.version, sha256: nativeManifest.binarySha256 }; ownerData = await createIdentity(owner, 'Local qualification owner'); paired = await launch(); // NEW
        const beginning = await operation(owner, 'trellisConnections', 'begin', { role: 'author' }), joining = await operation(paired, 'trellisConnections', 'connect', { link: beginning.link, role: 'requester' }); // NEW
        const review = await until('Device setup ready for approval', async () => { const state = await operation(owner, 'trellisConnections', 'poll', { id: beginning.id }); return state.phase === 'review' && state; }); // NEW
        const confirmation = await operation(paired, 'trellisConnections', 'poll', { id: joining.id }); assert.equal(confirmation.code, review.code); await operation(owner, 'trellisConnections', 'approve', { id: beginning.id, code: review.code }); // NEW
        await until('Device setup completed in production clients', async () => (await operation(paired, 'trellisConnections', 'poll', { id: joining.id })).phase === 'complete'); await until('Author received connected receipt', async () => (await operation(owner, 'trellisConnections', 'poll', { id: beginning.id })).phase === 'complete'); // NEW
        assert.equal((await operation(paired, 'trellisIdentity', 'getSession')).identityId, ownerData.session.identityId); await paired.screenshot('windows-connected'); await close(paired); evidence.setup = 'approved, matching codes, matching installed identity'; // NEW
        const { fullImage } = require(path.join(source, 'test/helpers/project-images.cjs')); const garden = await operation(owner, 'trellisGardenLibrary', 'create', { fullImage, name: 'Local Linux qualification' }); // NEW
        // First open resolves only after the user completes the starter wizard.
        await owner.evaluate(`(() => {
            window.hostedFirstOpen = 'pending';
            TrellisGardenHome.openPath(hostedLocalUi, ${JSON.stringify(garden.path)}, { starterPending: true })
                .then(ok => { window.hostedFirstOpen = ok ? 'saved' : 'cancelled'; },
                    () => { window.hostedFirstOpen = 'failed'; });
        })()`);
        await until('First garden settings', () => owner.evaluate(
            "!!hostedLocalUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-save]')"));
        await owner.evaluate(`(() => {
            const panel = hostedLocalUi.dialog.container;
            panel.querySelector('.trellis-location-modes button:first-child')?.click();
            const search = panel.querySelector('[data-trellis-quickstart=settings-city] .trellis-city-popup input');
            search.closest('.trellis-city-picker').open = true;
            search.value = 'Buenos';
            search.dispatchEvent(new Event('input'));
            search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();
            panel.querySelector('[data-setup-next]').click();
            panel.querySelector('[data-setup-next]').click();
            panel.querySelector('[data-trellis-quickstart=settings-save]').click();
        })()`);
        await until('Managed garden saved under its accepted identity', () => owner.evaluate(
            `hostedFirstOpen === 'saved' && !hostedLocalUi.getCurrentFile()?.__trellisStarterSetup &&
                Trellis.users.getCurrentUser()?.portableIdentityId === ${JSON.stringify(ownerData.session.identityId)}`));
        await owner.evaluate('hostedLocalUi.editor.graph.__trellisQuickstart?.close(); void 0;');
        evidence.firstSave = 'saved under approved identity';
        const city = ownerData.city, community = await operation(owner, 'trellisGardenCommunities', 'create', { diagramId: garden.entry.diagramId, name: 'Local qualification community', description: '', homeLocation: { kind: 'city', cityId: city.cityId, name: city.name, region: city.region, country: city.country }, hostingEnabled: false }); // NEW
        recipient = await launch(); const recipientData = await createIdentity(recipient, 'Local qualification invitee'); // NEW
        const invite = await operation(owner, 'trellisInvitations', 'createCommunity', { communityId: community.communityId }); await operation(recipient, 'trellisInvitations', 'preview', { link: invite.link }); const received = await operation(recipient, 'trellisInvitations', 'accept', { link: invite.link }); // NEW
        const membership = await until('Invitation reached authoritative community review', async () => { await operation(owner, 'trellisInvitations', 'poll', { id: invite.id }); const value = await operation(owner, 'trellisGardenCommunities', 'membership', { communityId: community.communityId }); return value.requests.find(item => item.identityId === recipientData.session.identityId); }); // NEW
        await operation(owner, 'trellisGardenCommunities', 'membership', { communityId: community.communityId, operation: 'decide', requestId: membership.id, approved: true }); // NEW
        await until('Independent member installed community invitation', async () => { await operation(owner, 'trellisInvitations', 'poll', { id: invite.id }); const result = await operation(recipient, 'trellisInvitations', 'poll', { id: received.id }); return result.phase === 'joined'; }); evidence.invitation = 'approved and joined'; await recipient.screenshot('windows-invitation-joined'); await close(recipient); // NEW
        const coordinate = payload => operation(owner, 'trellisShare', 'collaborationAction', { shareId: garden.entry.shareId, kind: 'coordination', ...payload }); // NEW
        const request = await coordinate({ operation: 'hosting-request' }); await writeJson(path.join(directory, 'control/windows-request.json'), request.enrollment); // NEW
        await compose(['run', '--rm', '--no-deps', 'operator-windows', 'scripts/hosted-pilot.mjs', 'offer', '--data', '/var/lib/trellis-hosted-pilot', '--input', '/control/windows-request.json', '--output', '/control/windows-offer.json', '--address', 'tcp://127.0.0.1:23004', '--paid-through', new Date(Date.now() + 86400000).toISOString()]); // NEW
        const hosting = JSON.parse(await fs.readFile(path.join(directory, 'control/windows-offer.json'), 'utf8')), status = await coordinate({ operation: 'status' });
        assert.match(hosting.offer.payload.deviceId, /^[A-Z2-7]{7}(?:-[A-Z2-7]{7}){7}$/);
        assert.deepEqual(hosting.offer.payload.addresses, ['tcp://127.0.0.1:23004']);
        // The isolated worker also listens on QUIC at the same loopback port.
        // Use the test discovery hint only for its signed Syncthing device ID.
        await fs.writeFile(path.join(directory, 'listeners', hosting.offer.payload.deviceId), '23004', { flag: 'wx' });
        assert.equal((await coordinate({ operation: 'hosting', hosting, revision: status.coordination.revision, operationId: 'windows-hosting-consent' })).ok, true); // NEW
        await writeJson(path.join(directory, 'control/windows-enrollment.json'), (await coordinate({ operation: 'hosting-enrollment' })).enrollment); // NEW
        await compose(['run', '--rm', '--no-deps', 'operator-windows', 'scripts/hosted-pilot.mjs', 'enroll', '--data', '/var/lib/trellis-hosted-pilot', '--input', '/control/windows-enrollment.json']); await compose(['up', '-d', '--wait', 'hosting-windows']); // NEW
        await until('Windows client verifies Linux backup readiness', async () => (await coordinate({ operation: 'status' })).coordination.backups.some(item => item.source === 'hosted' && item.ready)); await owner.screenshot('windows-hosting-ready'); evidence.enrollment = 'administrator-approved and ready'; // NEW
        const profile = owner.profile; await close(owner); await new Promise(resolve => setTimeout(resolve, 90000)); owner = await launch(profile); // NEW
        if (!await operation(owner, 'trellisIdentity', 'getSession')) await operation(owner, 'trellisIdentity', 'unlock', { identityId: ownerData.session.identityId, password: 'local-qualification-only-password' }); // NEW
        await owner.evaluate(`TrellisGardenHome.openPath(hostedLocalUi,${JSON.stringify(garden.path)},{starterPending:false})`);
        const linuxAuthority = async () => (await coordinate({ operation: 'status' })).coordination.current.deviceId === hosting.offer.payload.deviceId;
        const readProject = () => operation(owner, 'trellisShare', 'collaborationAction', { shareId: garden.entry.shareId, kind: 'get' });
        const writable = async () => await linuxAuthority() && await owner.evaluate(`(async () => {
            await Trellis.sharing.refresh();
            return Trellis.users.getCurrentUser()?.portableIdentityId === ${JSON.stringify(ownerData.session.identityId)}
                && Trellis.sharing.getStatus()?.editingAvailability?.available === true
                && Trellis.sharing.getInfo()?.editingAvailability?.available !== false;
        })()`);
        await until('Windows editor verifies Linux takeover and editing availability', writable);
        evidence.takeover = 'verified Linux authority after Windows client shutdown';
        await compose(['stop', 'proxy', 'broker']); // NEW
        try { // NEW
            await until('Editor remains writable while broker is offline', writable);
            const before = (await readProject()).acceptedPosition;
            assert.ok(before?.epoch && Number.isSafeInteger(before.sequence));
            await owner.evaluate('(async()=>{const graph=hostedLocalUi.editor.graph;graph.insertVertex(graph.getDefaultParent(),null,"Saved while broker offline",20,20,160,50);await new Promise((resolve,reject)=>hostedLocalUi.getCurrentFile().save(false,resolve,reject));})()'); // NEW
            await until('Existing synchronization saves while broker is offline', async () => {
                const result = await readProject();
                return result.acceptedPosition?.epoch === before.epoch && result.acceptedPosition.sequence > before.sequence
                    && result.xml.includes('Saved while broker offline') && await linuxAuthority();
            });
            evidence.brokerOutage = 'accepted editor save through Linux';
        } finally { await compose(['up', '-d', '--wait', 'broker', 'proxy']); } // NEW
        await owner.screenshot('windows-linux-takeover'); // NEW
    } finally { const results = await Promise.allSettled([...clients].map(client => client.close())); if (results.some(result => result.status === 'rejected')) throw Object.assign(Error('One or more Windows clients did not confirm shutdown.'), { code: 'WINDOWS_SHUTDOWN_UNCONFIRMED' }); } // NEW
    return { ...evidence, cleanupConfirmed: true, profiles: 'owned temporary profiles retained until campaign cleanup', runtime: 'current-source production main and renderer; installed URI registration not changed' };
} // NEW
