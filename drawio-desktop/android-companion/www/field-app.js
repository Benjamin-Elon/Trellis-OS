import { createFieldDelivery } from './field-delivery.js'; // NEW
/** Offline field views and signed package transport; no complete diagram is loaded. // NEW */
import { openStore } from './field-store.js';
import { createAlertsUI } from './field-alerts.js'; // NEW
import { createWorkUI } from './field-work-ui.js'; // NEW
import { createPhoneConnections } from './field-connections.js'; // NEW
import { navigationState, ROOT_DESTINATIONS, WORK_DESTINATIONS } from './field-navigation.js'; // NEW
import { createCommunityClient } from './field-community.js'; // NEW
import { createCommunityUI } from './field-community-ui.js'; // NEW
import { createPhoneIdentity, renderIdentityCreation } from './field-identity.js'; // NEW
const p = globalThis.TrellisFieldProtocol, identity = globalThis.TrellisIdentityProtocol;
const native = globalThis.Capacitor?.registerPlugin ? globalThis.Capacitor.registerPlugin('TrellisSync') : globalThis.Capacitor?.Plugins?.TrellisSync;
const db = await openStore();
let account = null, unlocked = null, works = [], current = null, tab = 'work', selectedTaskId = null, busy = false, accounts = []; // CHANGE: work navigation is owned by the focused work UI.
let destination = 'communities', profileOpen = false; // NEW: profile utilities are outside the application's primary destinations.
let loginView = 'login'; // NEW
const main = document.getElementById('main'), status = document.getElementById('status');
const node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; };
const day = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function button(label, action) { const value = node('button', label); value.type = 'button'; value.addEventListener('click', () => Promise.resolve(action()).catch(error => { status.textContent = error.message; })); return value; } // CHANGE
function field(label, type = 'text') { const wrap = node('label'), input = node('input'); input.type = type; wrap.append(node('span', label), input); return { wrap, input }; }
const recordKey = (work, installed = account) => 'work:' + installed.identityId + ':' + work.diagramId + ':' + work.workerId; // CHANGE: asynchronous work retains its owning identity after a selection change.
const automaticDelivery = createFieldDelivery({ db, nativeCall, acceptWork }); // NEW
const communityClient = createCommunityClient({ db, nativeCall, session: () => ({ account, credentials: unlocked }), changed() { if (unlocked && destination !== 'work' && !profileOpen && !document.activeElement?.matches('input,textarea,select')) render(); } }); // NEW
const communityUI = createCommunityUI({ main, node, button, field, client: communityClient, account: () => account, report(error) { status.textContent = error.message; }, navigate(value) { destination = value; profileOpen = false; render(); } }); // NEW
const alerts = createAlertsUI({ main, db, node, button, context: () => ({ identityId: account?.identityId || '', record: current, works, day, editTask, reloadWorks: loadWorks, reportError(error) { status.textContent = error.message; }, selectWork(id) { current = works.find(item => item.work.diagramId === id); }, showAlerts() { tab = 'alerts'; } }), submit: queueEdits, render }); // NEW
const workUI = createWorkUI({ main, node, button, field, alerts, render, context: () => ({ identityId: account?.identityId || '', record: current, works, day, editTask, visible: destination === 'work' && !profileOpen && tab === 'work' && !!unlocked, reportError(error) { status.textContent = error.message; }, selectWork(id) { current = works.find(item => item.work.diagramId === id); }, showGarden(id) { selectedTaskId = id; destination = 'work'; tab = 'garden'; render(); } }) }); // CHANGE
async function nativeCall(method, payload = {}) { if (!native) throw new Error('Native synchronization is available in the Android app.'); return native[method](payload); }
let authenticationGeneration = 0, connectionProgress = null; // NEW
async function login(password) { // CHANGE
    const installed = account, generation = ++authenticationGeneration, reduced = await identity.reduceEvents(installed.events, installed.identityId), heads = reduced.passwordHeads.map(head => head.payload.id).sort(); // CHANGE
    if (!reduced.devices.some(device => device.id === installed.deviceId)) throw Error('This device was removed from the identity.'); // CHANGE
    let vaultKey; // CHANGE
    if (password === undefined && installed.remembered) { // NEW
        const remembered = JSON.parse((await nativeCall('unprotectPending', installed.remembered)).text); // NEW
        if (remembered.identityId !== installed.identityId || remembered.deviceId !== installed.deviceId || identity.canonical(remembered.passwordHeads) !== identity.canonical(heads)) throw Error('Log in again because your identity credentials changed.'); // NEW
        vaultKey = identity.un64(remembered.vaultKey); // NEW
    } else for (const head of reduced.passwordHeads) { try { vaultKey = await identity.unlockPassword(head.payload.credential, password, installed.identityId + ':' + head.payload.id); break; } catch (_) { } } // CHANGE
    if (!vaultKey || vaultKey.length !== 32) { vaultKey?.fill(0); throw Error('Incorrect password.'); } // CHANGE
    try { // NEW
        const privateKey = await identity.open(installed.vault, vaultKey, installed.identityId + ':' + installed.deviceId); // CHANGE
        if (account !== installed || generation !== authenticationGeneration) throw Error('The selected identity changed.'); // NEW
        installed.remembered = await nativeCall('protectPending', { text: JSON.stringify({ identityId: installed.identityId, deviceId: installed.deviceId, passwordHeads: heads, vaultKey: identity.b64(vaultKey) }) }); // NEW
        await db.put('account:' + installed.identityId, installed); // NEW
        if (account !== installed || generation !== authenticationGeneration) throw Error('The selected identity changed.'); // NEW
        unlocked = { privateKey, vaultKey: vaultKey.slice(), passwordHeads: heads, ...(installed.fieldVault ? { fieldPrivateKey: await identity.open(installed.fieldVault, vaultKey, installed.identityId + ':field:' + installed.deviceId) } : {}) }; status.textContent = reduced.passwordHeads.length > 1 ? 'Password conflict: resolve it on a paired desktop.' : ''; // CHANGE
    } finally { vaultKey.fill(0); } // NEW
    await loadWorks(); destination = navigationState(await db.get('navigation:' + installed.identityId) || (works.length ? 'work' : 'communities'), 'work', works.length > 0).destination; profileOpen = false; render(); // CHANGE: returning field workers retain Work; new participants begin in Communities.
} // CHANGE
async function loadWorks() {
    const installed = account, loaded = []; // CHANGE: do not expose another identity's partial library while awaiting IndexedDB.
    for (const key of await db.get('work-index:' + installed.identityId) || []) { const record = await db.get(key); if (record) loaded.push(record); } // CHANGE
    if (account !== installed) return; works = loaded; // NEW
    if (!current || !works.some(record => record.work.diagramId === current.work.diagramId)) current = works[0] || null;
    else current = works.find(record => record.work.diagramId === current.work.diagramId);
}
async function setupRequest() { // CHANGE
    const transport = await nativeCall('createRequest'), exchange = await identity.keyPair('ECDH'), signer = await identity.keyPair(), deviceId = crypto.randomUUID(); // CHANGE
    const request = { schema: 1, kind: 'identity-request', requestId: transport.requestId, device: { id: deviceId, publicKey: signer.publicKey, syncthingId: transport.syncthingId, name: 'Android field companion', kind: 'android', fieldExchangeKey: exchange.publicKey }, exchangeKey: exchange.publicKey, automatic: true, expiresAt: Date.now() + 300000 }; // CHANGE
    const protectedKeys = await nativeCall('protectPending', { text: JSON.stringify({ exchange: exchange.privateKey, signer: signer.privateKey }) }); // CHANGE
    await db.put('request:' + request.requestId, { request, protectedKeys }); return identity.sign(request, signer.privateKey); // CHANGE
} // CHANGE
async function installSetup(setup) { // CHANGE
    if (unlocked && (account.identityId !== setup?.payload?.identityId || account.deviceId !== setup?.payload?.targetDeviceId)) throw Error('Log out before connecting another identity.'); // NEW
    const data = setup.payload;
    if (data?.schema !== 1 || data.kind !== 'identity-setup' || data.expiresAt <= Date.now()) throw new Error('Setup package is invalid or expired.');
    const pending = await db.get('request:' + data.requestId);
    if (!pending || pending.request.device.id !== data.targetDeviceId) throw new Error('Setup belongs to another device request.');
    const secrets = JSON.parse((await nativeCall('unprotectPending', pending.protectedKeys)).text);
    const key = await identity.sharedKey(secrets.exchange, data.exchangeKey);
    const content = await identity.open(data.envelope, key, data.requestId + ':' + data.targetDeviceId); key.fill(0);
    const reduced = await identity.reduceEvents(content.records, data.identityId), author = reduced.devices.find(device => device.id === data.author), target = reduced.devices.find(device => device.id === data.targetDeviceId);
    if (!author || !target || identity.canonical(target.publicKey) !== identity.canonical(pending.request.device.publicKey) || !await identity.verify(setup, author.publicKey)) throw new Error('Setup approval is invalid.');
    const originals = new Map(content.records.map(record => [record.payload.id, record])); // NEW
    if (!Array.isArray(content.authorityRecords) || content.authorityRecords.length !== reduced.records.length) throw Error('Setup omitted its public device authority.'); // NEW
    const authority = await identity.reduceEvents(content.authorityRecords, data.identityId); // NEW
    if (authority.pending.length) throw Error('Public device authority is incomplete.'); // NEW
    for (const record of authority.records) { const original = originals.get(record.payload.id); if (!original || identity.canonical(record.payload) !== identity.canonical(identity.authorityPayload(original, await identity.fingerprint(original)))) throw Error('Public device authority differs from the encrypted enrollment.'); } // NEW
    const installed = await db.get('account:' + data.identityId); // CHANGE
    if (installed && (installed.deviceId !== data.targetDeviceId || installed.genesisHash !== await identity.fingerprint(reduced.genesis))) throw Error('This identity is already installed; setup will not overwrite it.'); // CHANGE
    const currentState = installed ? await identity.reduceEvents([...installed.events, ...content.records], data.identityId) : reduced; // NEW
    if (!currentState.devices.some(device => device.id === data.targetDeviceId)) throw Error('This device was removed.'); // NEW
    const bootstrap = content.sessionBootstrap, heads = currentState.passwordHeads.map(head => head.payload.id).sort(); // NEW
    if (pending.request.automatic !== true || bootstrap?.version !== 1 || identity.canonical(bootstrap.passwordHeads) !== identity.canonical(heads)) throw Error('This setup cannot sign in automatically.'); // NEW
    const vaultKey = identity.un64(bootstrap.vaultKey); if (vaultKey.length !== 32) { vaultKey.fill(0); throw Error('Invalid enrollment credential.'); } // NEW
    try { account = { identityId: data.identityId, deviceId: data.targetDeviceId, username: reduced.username, genesisHash: await identity.fingerprint(reduced.genesis), events: currentState.records, authorityRecords: content.authorityRecords || [], authorityBindings: content.authorityBindings || [], homeCity: content.homeCity, profile: content.profile, license: content.license, fieldVault: await identity.seal(secrets.exchange, vaultKey, data.identityId + ":field:" + data.targetDeviceId), vault: await identity.seal(secrets.signer, vaultKey, data.identityId + ':' + data.targetDeviceId), remembered: await nativeCall('protectPending', { text: JSON.stringify({ identityId: data.identityId, deviceId: data.targetDeviceId, passwordHeads: heads, vaultKey: identity.b64(vaultKey) }) }) }; } finally { vaultKey.fill(0); } // CHANGE
    await db.put('account:' + account.identityId, account);
    await db.update('accounts', values => [...new Set([...(values || []), account.identityId])]);
    accounts = await Promise.all((await db.get('accounts')).map(id => db.get('account:' + id))); // NEW
    await db.put('selected-account', account.identityId);
    await nativeCall('configureIdentity', { identityId: account.identityId, requestId: data.requestId, devices: reduced.devices });
    for (const event of content.records) await nativeCall('writeRecord', { identityId: account.identityId, relative: 'events/' + event.payload.id + '.json', text: JSON.stringify(event) });
    for (const event of content.authorityRecords || []) await nativeCall('writeRecord', { identityId: account.identityId, relative: 'authority-events/' + event.payload.id + '.json', text: JSON.stringify(event) }); // NEW
    await login(); await sync(); // CHANGE
}
async function acceptWork(incoming, installed = account, automatic = false) { // CHANGE
    const work = p.validateWork(incoming), key = recordKey(work, installed); // CHANGE
    await db.update(key, old => { // CHANGE: package refresh and local editing must serialize in one IndexedDB transaction.
        if (old && !automatic && (old.automatic || old.work.exportedAt > work.exportedAt)) return old; // CHANGE: verified accepted positions take precedence over different providers' wall clocks.
        const pending = old?.pending || { schema: 1, kind: 'task-updates', diagramId: work.diagramId, workerId: work.workerId, operations: [] }; // CHANGE
        const rejected = new Map(work.acknowledgments.filter(ack => ack.status !== 'applied').map(ack => [ack.id, ack])); // NEW
        const retained = new Map((old?.failed || []).map(operation => [operation.id, operation])); // NEW
        for (const operation of pending.operations) if (operation.field === 'alert' && rejected.has(operation.id)) { const ack = rejected.get(operation.id); retained.set(operation.id, { ...operation, outcome: ack.message || ack.status, objectLabel: old?.work.observations?.objects.find(object => object.id === operation.taskId)?.label || 'Location unavailable' }); } // NEW
        const acceptedIds = new Set(work.acknowledgments.filter(ack => ack.status === 'applied').map(ack => ack.id)); // NEW
        for (const operation of pending.operations.filter(op => op.field === 'alert' && op.value.type !== 'post' && acceptedIds.has(op.id))) for (const failed of retained.values()) if (failed.taskId === operation.taskId && failed.value.alertId === operation.value.alertId && failed.value.type === operation.value.type && p.compareVersions(operation.version, failed.version) > 0) retained.delete(failed.id); // NEW: a successful explicit retry clears its earlier warning.
        const refreshed = p.refreshWork(work, pending); // CHANGE
        return { ...old, automatic: automatic || old?.automatic || false, work, failed: [...retained.values()], pending: refreshed.pending, display: refreshed.work, queued: old?.queued || [], lastSaved: old?.lastSaved || null }; // CHANGE: keep desktop acknowledgments separate from the optimistic local overlay.
    }); // CHANGE
    await db.update('work-index:' + installed.identityId, keys => [...new Set([...(keys || []), key])]); // CHANGE
}
async function signUpdates(updates, installed = account, credentials = unlocked) { // CHANGE
    const reduced = await identity.reduceEvents(installed.events, installed.identityId); // CHANGE
    if (account !== installed || unlocked !== credentials || !credentials?.privateKey) throw new Error('Log in again before signing field updates.'); // NEW
    return identity.sign({ schema: 1, id: crypto.randomUUID(), identityId: installed.identityId, author: installed.deviceId, kind: 'task-updates', time: Date.now(), identityHeads: reduced.heads, updates }, credentials.privateKey); // CHANGE
}
/** Restore other installed transports from public approvals; their vaults and field libraries stay locked. */ // NEW
async function resumeBackgroundTransfers(selectedIdentityId) { // NEW
    const failures = []; // NEW
    for (const installed of accounts) { // NEW
        if (!installed || installed.identityId === selectedIdentityId) continue; // NEW
        try { // NEW
            const saved = await db.get('account:' + installed.identityId), reduced = await identity.reduceEvents(saved.events, saved.identityId); // NEW: a prior selected session may have received newer public approval events.
            if (await identity.fingerprint(reduced.genesis) !== saved.genesisHash) throw new Error('Identity trust anchor changed.'); // NEW
            if (!reduced.devices.some(device => device.id === saved.deviceId)) continue; // NEW: removed local devices cannot restore a transport.
            await nativeCall('configureIdentity', { identityId: saved.identityId, devices: reduced.devices }); // NEW: native files already contain the signed outbox; restoring needs no signing credential.
        } catch (_) { failures.push(installed.username); } // NEW: one damaged or unavailable identity cannot stop another identity's transfers.
    } // NEW
    return failures; // NEW
} // NEW
async function sync() {
    if (!account || busy) return;
    busy = true; // CHANGE
    const installed = account, credentials = unlocked, stillCurrent = () => account === installed && unlocked === credentials; // NEW: public transport can finish, but library display and signing belong to the initiating session.
    const previousPackageId = current?.work.packageId; // NEW: unchanged polls must not reset the garden's pan and zoom.
    try {
        if (installed.pendingTransport || installed.bootstrapRecords) { // NEW: complete interrupted phone-only setup before reading its transport.
            const initial = await identity.reduceEvents(installed.events, installed.identityId);
            await nativeCall('configureIdentity', { identityId: installed.identityId, ...(installed.pendingTransport ? { requestId: installed.pendingTransport } : {}), devices: initial.devices });
            for (const record of installed.bootstrapRecords || []) await nativeCall('writeRecord', { identityId: installed.identityId, relative: record.relative, text: JSON.stringify(record.value) });
            delete installed.pendingTransport; delete installed.bootstrapRecords; await db.put('account:' + installed.identityId, installed);
        } // NEW
        const incoming = await nativeCall('readRecords', { identityId: installed.identityId }); // CHANGE
        if (!Array.isArray(incoming.records)) throw new Error('Synchronization returned an invalid record list.'); // NEW
        const records = incoming.records.map(record => ({ ...record, value: JSON.parse(record.text) })); // CHANGE
        const events = records.filter(record => record.relative.startsWith('events/')).map(record => record.value);
        const reduced = await identity.reduceEvents([...installed.events, ...events], installed.identityId); // CHANGE
        if (await identity.fingerprint(reduced.genesis) !== installed.genesisHash) throw new Error('Identity trust anchor changed.'); // CHANGE
        const authorityRecords = [...(installed.authorityRecords || []), ...records.filter(record => record.relative.startsWith('authority-events/')).map(record => record.value)]; // NEW
        if (authorityRecords.length) { // NEW: community proofs follow current device approvals rather than the original pairing snapshot.
            const authority = await identity.reduceEvents(authorityRecords, installed.identityId), originals = new Map(reduced.records.map(record => [record.payload.id, record]));
            for (const record of authority.records) { const original = originals.get(record.payload.id); if (original && identity.canonical(record.payload) !== identity.canonical(identity.authorityPayload(original, await identity.fingerprint(original)))) throw Error('Public device authority differs from this identity.'); }
            if (!authority.pending.length && authority.records.every(record => originals.has(record.payload.id))) installed.authorityRecords = authority.records;
        } // NEW
        installed.events = reduced.records; await db.put('account:' + installed.identityId, installed); // CHANGE
        if (!reduced.devices.some(device => device.id === installed.deviceId)) { if (account === installed) { clearSession(); render(); } throw new Error('This device was removed.'); } // CHANGE
        await nativeCall('configureIdentity', { identityId: installed.identityId, devices: reduced.devices }); // CHANGE
        if (!stillCurrent()) return; // NEW
        await automaticDelivery.receive(installed, credentials, records, reduced, stillCurrent); if (!stillCurrent()) return; // NEW
        if (credentials && stillCurrent()) { // CHANGE
            await loadWorks();
            if (!stillCurrent()) return; // NEW
            for (const record of works) {
                const queued = record.queued || []; // NEW: writing an outbox record is not proof of remote delivery.
                const fresh = record.pending.operations.filter(op => !queued.includes(op.id)); // NEW
                if (!fresh.length) continue; // CHANGE: don't create another signed file every poll.
                for (const operation of fresh) { // NEW: each photo-bearing action is independently bounded and retryable.
                    const updates = { ...record.pending, operations: [operation] }; // NEW
                    if (new TextEncoder().encode(JSON.stringify(updates)).length > p.MAX_BYTES - 65536) throw Error('This field update exceeds its transfer limit.'); // NEW
                    const signed = await signUpdates(updates, installed, credentials); // NEW
                    if (!stillCurrent()) return; // NEW
                    await nativeCall('writeRecord', { identityId: installed.identityId, relative: 'field/' + record.work.diagramId + '/' + record.work.workerId + '/updates/' + signed.payload.id + '.json', text: JSON.stringify(signed) }); // NEW
                    await db.update(recordKey(record.work, installed), value => ({ ...value, queued: [...new Set([...(value.queued || []), operation.id])] })); // NEW
                    if (!stillCurrent()) return; // NEW
                } // NEW
            }
            await loadWorks();
            if (!stillCurrent()) return; // NEW
            if (!alerts.active() && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input,textarea,select') && (tab !== 'garden' || current?.work.packageId !== previousPackageId)) render(); // CHANGE: preserve focused drafts, confirmation dialogs, and unchanged maps.
            status.textContent = incoming.waitingForWifi ? 'Waiting for Wi-Fi. Edits stay saved locally.' : incoming.networkAvailable === false ? 'Offline. Edits stay saved on this device.' : 'Sync available. Awaiting desktop acknowledgment.'; // CHANGE: keep routine transport status compact without claiming acceptance.
        }
    } catch (error) { if (account === installed) status.textContent = 'Sync pending: ' + error.message + ' Your edits remain saved on this device.'; } // CHANGE: a late error belongs to its original identity.
    finally { // CHANGE
        const failures = await resumeBackgroundTransfers(account?.identityId); // NEW: restore every installation's background transfers after restart or Wi-Fi reconnection, including while logged out.
        if (failures.length) status.textContent += ' Background synchronization pending for ' + failures.join(', ') + '.'; // NEW
        busy = false; // CHANGE
    } // CHANGE
}
/** Persist all selected completion/resolution actions together before attempting transport. */ // NEW
async function queueEdits(edits, expected = current) { // NEW
    if (!unlocked || !current || (current.work.diagramId !== expected?.work.diagramId || current.work.workerId !== expected?.work.workerId)) throw Error('The selected garden or identity changed.'); // NEW
    const installed = account, credentials = unlocked, key = recordKey(expected.work, installed), counterKey = 'counter:' + installed.identityId + ':' + installed.deviceId; // NEW
    await db.recordOperations(counterKey, key, previous => edits.map((edit, index) => ({ ...edit, value: edit.field === 'alert' ? p.alertCommand(edit.value) : p.progress(edit.value), id: installed.deviceId + ':' + (previous + index + 1), version: { time: Date.now(), deviceId: installed.deviceId, counter: previous + index + 1 } })), (work, pending) => p.refreshWork(work, pending).work); // NEW
    if (account !== installed || unlocked !== credentials) return; // NEW
    await loadWorks(); if (account !== installed || unlocked !== credentials) return; // NEW
    if (!alerts.active()) render(); void sync(); // NEW
} // NEW
async function editTask(taskId, name, value, expected = current) { // CHANGE
    if (!unlocked || !current) throw new Error('Log in before editing field work.');
    if (current.work.diagramId !== expected?.work.diagramId || current.work.workerId !== expected?.work.workerId) throw Error('The selected garden changed. Return to the task and retry.'); // NEW
    const installed = account, credentials = unlocked, key = recordKey(current.work, installed), counterKey = 'counter:' + installed.identityId + ':' + installed.deviceId; // CHANGE
    await db.recordOperation(counterKey, key, counter => ({ id: installed.deviceId + ':' + counter, taskId, field: name, value, version: { time: Date.now(), deviceId: installed.deviceId, counter } }), (work, pending) => p.refreshWork(work, pending).work); // CHANGE: the transaction allocates the initiating identity's counter even if selection changes before it commits.
    if (account !== installed || unlocked !== credentials) return; await loadWorks(); // NEW
    if (account !== installed || unlocked !== credentials) return; render(); // CHANGE: a completed local save cannot replace another identity's screen.
    await sync(); // NEW: queue a signed update immediately while credentials are unlocked; the native engine can deliver it after logout.
}
function renderLogin() {
    main.replaceChildren();
    if (accounts.length > 1) { // NEW: mobile libraries stay isolated when a shared phone switches identity.
        const select = node('select'); for (const installed of accounts) { const option = node('option', installed.username); option.value = installed.identityId; select.append(option); } // NEW
        select.value = account?.identityId || ''; select.addEventListener('change', async () => { authenticationGeneration++; account = accounts.find(value => value.identityId === select.value); // CHANGE
 await db.put('selected-account', account.identityId); current = null; works = []; render(); }); main.append(select); // NEW
    } // NEW
    const title = node('h2', account ? 'Log in as ' + account.username : 'Connect your Trellis identity'); main.append(title);
    const password = field('Identity password', 'password'); if (account) main.append(password.wrap); // CHANGE
    if (account) main.append(button('Log in', async () => { const value = password.input.value; password.input.value = ''; await login(value); await sync(); }));
    main.append(button('Scan desktop connection code', () => phoneConnections.scan())); // CHANGE
    if (connectionProgress) main.append(node('p', 'Confirmation code: ' + connectionProgress.code), node('p', 'Check this code on your desktop, then approve the connection.')); // NEW
    main.append(button('Create an identity on this phone', async () => { loginView = 'create'; await renderIdentityCreation({ main, node, button, field, active: () => loginView === 'create' && !unlocked, cancel() { loginView = 'login'; render(); }, async create(input, cities) { account = await createPhoneIdentity({ input, cities, db, nativeCall }); accounts = await Promise.all((await db.get('accounts')).map(id => db.get('account:' + id))); loginView = 'login'; await login(input.password); await sync(); } }); })); // CHANGE
    main.append(node('p', 'Use your identity to join communities and exchange messages. Work appears when a garden shares field packages with you.')); // CHANGE
}
function renderWork() { workUI.render(); } // CHANGE: the work view owns list and detail navigation.
function renderGarden() {
    main.replaceChildren(); const gardens = current?.work.gardens || [];
    if (!gardens.length) { main.append(node('p', 'No garden preview is available in this package.')); return; }
    const selectedTask = (current.display || current.work).tasks.find(task => task.id === selectedTaskId); // NEW
    const selectedLocations = new Set(selectedTask?.locations || []); // NEW: resolve current links instead of retaining removed objects from an older package.
    if (selectedTask) main.append(node('p', 'Planting groups linked to: ' + selectedTask.title)); // NEW
    for (const garden of gardens) {
        main.append(node('h2', garden.name));
        const controls = node('div'), viewport = node('div'), layer = node('div'), image = node('img');
        controls.className = 'row'; viewport.className = 'map-viewport'; layer.className = 'map-layer'; image.src = garden.png; image.alt = garden.name; layer.append(image); viewport.append(layer);
        let scale = 1; // CHANGE: fit to the actual map viewport after it joins the document.
        const resize = () => { layer.style.width = garden.width * scale + 'px'; layer.style.height = garden.height * scale + 'px'; };
        const details = node('article');
        for (const region of garden.regions) {
            const hit = button('', () => { details.replaceChildren(node('h2', region.label || 'Garden location')); for (const [name, value] of Object.entries(region.details || {})) if (value) details.append(node('p', name + ': ' + value)); for (const task of (current.display || current.work).tasks.filter(task => task.locations.includes(region.id))) details.append(node('p', task.title + ' · ' + task.progress.state)); alerts.objectControls(region.id, details); });
            hit.className = 'map-region' + (region.kind === 'planting-group' && selectedLocations.has(region.id) ? ' selected' : ''); hit.setAttribute('aria-label', region.label || 'Inspect garden location'); // CHANGE: beds and individual plants remain selectable but are never substituted for a linked group.
            const alertCount = alerts.objectAlertCount(region.id); if (alertCount) { const notice = node('span', '!'); notice.className = 'map-alert-badge'; notice.setAttribute('aria-hidden', 'true'); hit.append(notice); hit.setAttribute('aria-label', (region.label || 'Garden location') + ' · ' + alertCount + ' open alerts'); } // NEW
            hit.style.left = region.x / garden.width * 100 + '%'; hit.style.top = region.y / garden.height * 100 + '%'; hit.style.width = region.width / garden.width * 100 + '%'; hit.style.height = region.height / garden.height * 100 + '%'; layer.append(hit);
            if (region.rotation) hit.style.transform = 'rotate(' + region.rotation + 'deg)'; // NEW: the highlight shares the planting frame's rotation and center.
        }
        controls.append(button('Zoom in', () => { scale = Math.min(8, scale * 1.3); resize(); }), button('Zoom out', () => { scale = Math.max(0.1, scale / 1.3); resize(); }));
        main.append(controls, viewport, details); scale = Math.min(1, (viewport.clientWidth || 360) / garden.width); resize(); // CHANGE: page padding must not crop the initial whole-garden view.
        if (layer.clientWidth > viewport.clientWidth) { scale = Math.min(scale, viewport.clientWidth / garden.width); resize(); } // NEW: a vertical scrollbar can narrow a tall garden's viewport after sizing.
    }
}
function renderSettings() {
    main.replaceChildren(node('h2', 'Account'), node('p', account.username), button('Back', () => { profileOpen = false; render(); }), node('h3', 'Devices & sync')); // CHANGE
    main.append(button('Sync now', sync)); // CHANGE: field work and edits transfer automatically.
    const wifi = field('Wi-Fi only', 'checkbox'); let wifiEdited = false; // CHANGE: a late settings read cannot undo a user's tap.
    db.get('wifiOnly').then(value => { if (!wifiEdited) wifi.input.checked = !!value; }); // CHANGE
    wifi.input.addEventListener('change', async () => { wifiEdited = true; const enabled = wifi.input.checked; await db.put('wifiOnly', enabled); await nativeCall('setWifiOnly', { enabled }); }); main.append(wifi.wrap); // CHANGE: use the captured value across asynchronous persistence.
    main.append(node('p', 'File delivery is separate from desktop acknowledgment. Edits remain saved if Android suspends synchronization.'));
    main.append(button('Log out', async () => { const installed = account; clearSession(); current = null; works = []; delete installed.remembered; await db.put('account:' + installed.identityId, installed); render(); })); // NEW
}
/** Drop sensitive in-memory keys at every authentication boundary, including forced removal. */ // NEW
function clearSession() { authenticationGeneration++; workUI.reset(); communityUI.reset(); communityClient.reset(); unlocked?.vaultKey?.fill(0); if (unlocked) { unlocked.privateKey = null; unlocked.fieldPrivateKey = null; } unlocked = null; alerts.reset(); profileOpen = false; } // NEW
function render() {
    main.classList.remove('work-screen'); // NEW: work-specific styling never leaks into Alerts or Sync.
    const navigation = navigationState(destination, tab, works.length > 0); destination = navigation.destination; tab = navigation.workTab; // NEW
    if (!unlocked || destination === 'work' || profileOpen) communityUI.deactivate(); // NEW
    document.body.classList.toggle('viewing-work', !!unlocked && destination === 'work' && !profileOpen && tab === 'work'); // CHANGE
    const header = document.getElementById('identity'); header.replaceChildren();
    if (unlocked) header.append(button(account.username + ' · Profile', () => { workUI.remember(); profileOpen = !profileOpen; render(); })); // CHANGE
    document.getElementById('app-navigation').hidden = !unlocked; document.getElementById('work-navigation').hidden = !unlocked || destination !== 'work' || profileOpen; // NEW
    for (const value of ROOT_DESTINATIONS) { const control = document.getElementById(value === 'work' ? 'work-root-tab' : value + '-tab'); control.hidden = !navigation.destinations.includes(value); control.classList.toggle('active', !profileOpen && destination === value); control.setAttribute('aria-current', !profileOpen && destination === value ? 'page' : 'false'); } // NEW
    for (const value of WORK_DESTINATIONS) { const control = document.getElementById(value + '-tab'); control.classList.toggle('active', tab === value); control.setAttribute('aria-current', tab === value ? 'page' : 'false'); } // CHANGE
    if (!unlocked) { alerts.reset(); if (loginView !== 'create') renderLogin(); return; } // CHANGE
    if (profileOpen) renderSettings(); else if (destination !== 'work') { Promise.resolve(communityUI.render(destination)).catch(error => { status.textContent = error.message; }); } else if (tab === 'alerts') { Promise.resolve(alerts.render()).catch(error => { status.textContent = error.message; }); } else if (tab === 'garden') renderGarden(); else renderWork(); // CHANGE
}
for (const value of WORK_DESTINATIONS) document.getElementById(value + '-tab').addEventListener('click', () => { workUI.remember(); destination = 'work'; tab = value; profileOpen = false; render(); }); // CHANGE
for (const value of ROOT_DESTINATIONS) document.getElementById(value === 'work' ? 'work-root-tab' : value + '-tab').addEventListener('click', () => { workUI.remember(); destination = value; profileOpen = false; if (account) void db.put('navigation:' + account.identityId, value); render(); }); // NEW
setInterval(() => { if (unlocked) void communityClient.poll().catch(error => { if (destination !== 'work') status.textContent = error.message; }); }, 5000); // NEW
const phoneConnections = createPhoneConnections({ db, nativeCall, createRequest: setupRequest, installSetup, async receipt(requestId) { const reduced = await identity.reduceEvents(account.events, account.identityId); return identity.sign({ schema: 1, id: crypto.randomUUID(), identityId: account.identityId, author: account.deviceId, kind: 'device-connected', time: Date.now(), identityHeads: reduced.heads, requestId }, unlocked.privateKey); }, onProgress(value) { const changed = connectionProgress?.phase !== value?.phase || connectionProgress?.code !== value?.code; connectionProgress = value; if (changed && !unlocked && !document.activeElement?.matches('input')) render(); } }); // NEW
setInterval(() => phoneConnections.poll().catch(error => { status.textContent = error.message; }), 3000); // NEW
const selected = await db.get('selected-account'); if (selected) account = await db.get('account:' + selected);
accounts = await Promise.all((await db.get('accounts') || []).map(id => db.get('account:' + id))); // NEW
if (account?.remembered) await login().catch(error => { status.textContent = error.message; }); // NEW
render(); setInterval(sync, 10000); if (account) sync(); void phoneConnections.poll().catch(error => { status.textContent = error.message; }); // CHANGE
