/** Test-only local ES module. No network or crypto substitutes. */ // NEW
import { openStore } from './field-store.js';
import { createPhoneIdentity } from './field-identity.js';
import { createCommunityClient } from './field-community.js';
import { changeRecovery, restorePhone, recoveryService } from './field-recovery.js'; // NEW
window.usbStage = 'storage';
(async () => {
    const db = await openStore(), protocol = window.TrellisIdentityProtocol;
    window.usbStage = 'bridge';
    const bridge = window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin('TrellisSync') : window.Capacitor.Plugins.TrellisSync;
    const nativeCall = async (method, input = {}) => {
        try { return await bridge[method](input); }
        catch (error) {
            const category = /Trust anchor|certificate|certpath|SSL|handshake|hostname|connection refused|failed to connect|socket|timed out|network is unreachable|invalid community operation|waiting for wi-fi|service is unavailable/i.exec(error.message)?.[0];
            window.usbStage += ' ' + method + (category ? ' ' + category : '');
            throw error;
        }
    };
    const passphrase = 'test recovery ' + window.usbChallenge; // NEW: disposable test credential derived only in the qualification variant.
    if (window.usbBackup) {
        window.usbStage = 'restore fresh installation';
        if ((await db.get('accounts'))?.length) throw Error('Fixture was not reinstalled');
        const password = crypto.randomUUID();
        const account = await restorePhone({ backup: JSON.parse(window.usbBackup), password, passphrase, db, nativeCall,
            submit: input => recoveryService(nativeCall, input) });
        const state = await protocol.reduceEvents(account.events, account.identityId), head = state.passwordHeads[0].payload;
        if (state.devices.length !== 1 || !state.revoked.includes(state.genesis.payload.author) ||
            state.devices[0].syncthingId === state.genesis.payload.device.syncthingId ||
            await protocol.fingerprint(state.genesis) !== account.genesisHash || account.pendingPins) throw Error('Incorrect device replacement');
        window.usbStage = 'unlock new signer';
        const vaultKey = await protocol.unlockPassword(head.credential, password, account.identityId + ':' + head.id);
        const credentials = { vaultKey, privateKey: await protocol.open(account.vault, vaultKey, account.identityId + ':' + account.deviceId),
            fieldPrivateKey: await protocol.open(account.fieldVault, vaultKey, account.identityId + ':field:' + account.deviceId) };
        const auth = await createCommunityClient({ db, nativeCall, session: () => ({ account, credentials }) }).ready();
        if (auth.endpoint.payload.publicKey !== state.devices[0].sharingPublicKey) throw Error('Unexpected recovery signer');
        vaultKey.fill(0);
        window.usbStage = 'verified'; return;
    }
    window.usbStage = 'randomUUID';
    const password = crypto.randomUUID();
    window.usbStage = 'identity';
    const account = await createPhoneIdentity({ db, nativeCall,
        input: { username: 'USB ' + crypto.randomUUID(), displayName: 'USB test', password, homeCityId: 'test-home',
            license: { version: '3', termsVersion: '3', declaration: 'ordinary', name: 'USB test', email: 'usb@example.test', signature: 'USB test', oathCompletedAt: new Date().toISOString() } },
        cities: [{ cityId: 'test-home', name: 'Test home', latitude: 0, longitude: 0 }]
    });
    window.usbStage = 'unlock';
    const genesis = account.events[0].payload;
    const vaultKey = await protocol.unlockPassword(genesis.credential, password, account.identityId + ':' + genesis.id);
    const credentials = { vaultKey, privateKey: await protocol.open(account.vault, vaultKey, account.identityId + ':' + account.deviceId),
        fieldPrivateKey: await protocol.open(account.fieldVault, vaultKey, account.identityId + ':field:' + account.deviceId) };
    const session = () => ({ account, credentials }); // NEW
    let client = createCommunityClient({ db, nativeCall, session });
    async function reopen(id, expected) { // NEW: create a fresh controller and independent IndexedDB connection after a real transport failure.
        client.reset();
        client = createCommunityClient({ db: await openStore(), nativeCall, session });
        const job = (await client.view()).requests[id];
        if (job?.id !== id || job.delivery !== expected || job.acknowledged) throw Error('Missing durable operation');
        if (expected === 'retryable' && job.body?.input.intent.payload.operationId !== id) throw Error('Lost signed intent');
        if (expected === 'accepted' && (job.body || !job.reply || job.result?.operationId !== id)) throw Error('Lost accepted receipt');
    }
    async function delivered(id) {
        for (let attempt = 0; attempt < 20; attempt++) {
            try { await client.poll(); }
            catch (error) {
                if (error.status !== 503 || window.usbStage !== 'resume upload') throw error;
                window.usbStage = 'resume acknowledgment';
                await reopen(id, 'accepted');
            }
            const job = (await client.view()).requests[id];
            if (job.status === 'failed') throw Error('Rejected');
            if (job.status === 'complete' && job.acknowledged) return job.result;
            await new Promise(resolve => setTimeout(resolve, 300));
        }
        throw Error('Delivery timed out');
    }
    window.usbStage = 'discovery';
    const hosted = !!window.usbAnchor, previews = (await client.discovery('community')).rows; // CHANGE
    if (hosted ? previews.length !== 0 : previews[0]?.title !== 'Community') throw Error('Unexpected public directory');
    const listing = hosted ? await client.privateCommunity({ id: 'community', genesisHash: window.usbAnchor }) : await client.detail('community');
    window.usbStage = 'admission';
    if ((await delivered(await client.join(listing))).state !== 'admitted') throw Error('Admission failed');
    window.usbStage = 'membership';
    await delivered(await client.request(listing, 'context'));
    const community = (await client.view()).communities.community;
    if (!community.context.member) throw Error('Missing membership');
    window.usbStage = 'send';
    const text = 'USB / 🌱 ' + window.usbChallenge;
    const operation = await client.send(community, null, text); // CHANGE: the TLS listener deliberately interrupts the third POST and DELETE.
    try { await client.poll(); throw Error('Missing upload interruption'); }
    catch (error) { if (error.status !== 503) throw error; }
    window.usbStage = 'resume upload';
    await reopen(operation, 'retryable');
    if ((await delivered(operation)).state !== 'accepted' || window.usbStage !== 'resume acknowledgment') throw Error('Send failed');
    window.usbStage = 'history';
    const { conversationId } = await window.TrellisMobileCommunity.conversation(community.context.group);
    const page = await delivered(await client.request(listing, 'conversation', { conversationId }));
    if (page.messages.length !== (hosted ? 1 : 2)) throw Error('Incorrect history length'); // CHANGE
    const received = [];
    for (const message of page.messages) {
        if (!hosted && !message.grant) throw Error('Missing history grant'); // CHANGE: a nonparticipant host cannot issue new keys.
        received.push((await client.decrypt(message.envelope, message.grant)).text);
    }
    if (!received.includes(text) || !hosted && !received.includes('Desktop / ' + window.usbChallenge)) throw Error('Incorrect history'); // CHANGE
    if (!hosted) { // NEW
        // Exercise the WebView JPEG normalizer without reading the person's gallery or opening a camera. // NEW
        window.usbStage = 'normalize photo';
        const canvas = document.createElement('canvas');
        canvas.width = 720; canvas.height = 360;
        const paint = canvas.getContext('2d'); paint.fillStyle = '#398344'; paint.fillRect(0, 0, 720, 360);
        paint.fillStyle = '#fff'; paint.font = '24px sans-serif'; paint.fillText(window.usbChallenge, 12, 120);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const image = await window.TrellisObservationPhotos.normalize(blob);
        const photos = await client.addPhotos(conversationId, [image]);
        window.usbStage = 'send photo';
        await delivered(await client.send(community, null, '', undefined, photos));
        window.usbStage = 'photo history';
        const history = await delivered(await client.request(listing, 'conversation', { conversationId }));
        if (history.messages.length !== 4) throw Error('Incorrect photo history');
        const reply = history.messages[3], body = await client.decrypt(reply.envelope, reply.grant);
        if (body.text !== 'Photo / ' + window.usbChallenge || body.photos?.length !== 1) throw Error('Unexpected photo reply');
        for (const key of ['thumbnail', 'dataUrl']) {
            window.usbStage = 'download ' + key;
            const reference = body.photos[0][key], thumbnail = key === 'thumbnail';
            if (reference.hash === photos[0][key].hash) throw Error('Expected a separately encrypted reply');
            await client.photo(reference, thumbnail, community, reply);
            const request = Object.values((await client.view()).requests).find(job => job.operation === 'photo-download' && job.body?.input.hash === reference.hash);
            if (request) await delivered(request.id);
            const result = await client.photo(reference, thumbnail, community, reply);
            if (result !== image[key]) throw Error('Image content changed');
        }
        window.usbStage = 'export encrypted identity'; // CHANGE
        window.usbExport = (await changeRecovery({ account, credentials, db, nativeCall, passphrase, active: () => true })).backup;
    }
    vaultKey.fill(0);
    window.usbStage = 'verified';
})().catch(error => {
    // Keep diagnostics free of credentials, decrypted bodies and request payloads. // NEW
    const location = error.stack?.match(/[\w-]+\.js:\d+:\d+/)?.[0] || '';
    window.usbStage += ' failed ' + (error.name || 'Error') + ' ' + location;
});
void 0;
