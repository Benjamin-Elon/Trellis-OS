/** Phone identity creation uses the existing portable authority, vault, city and profile rules. */ // NEW
const protocol = globalThis.TrellisIdentityProtocol;
/** A single approved Android device owns both the field exchange and community signing keys. */ // NEW
export async function phonePairRequest({ db, nativeCall }) {
    const transport = await nativeCall('createRequest'), exchange = await protocol.keyPair('ECDH'), signer = await protocol.keyPair();
    const { requestId, syncthingId } = transport, key = crypto.getRandomValues(new Uint8Array(32));
    try {
        const pendingKey = protocol.b64(key);
        const { publicKey, envelope } = await nativeCall('communityCrypto', { operation: 'stage', requestId, deviceId: syncthingId, pendingKey });
        if (!publicKey || !envelope) throw Error('Update Trellis Field to connect this phone.');
        const device = { id: crypto.randomUUID(), publicKey: signer.publicKey, syncthingId, sharingPublicKey: publicKey,
            name: 'Android field companion', kind: 'android', fieldExchangeKey: exchange.publicKey };
        const request = { schema: 1, kind: 'identity-request', requestId, device, exchangeKey: exchange.publicKey, automatic: true, expiresAt: Date.now() + 300000 };
        const protectedKeys = await nativeCall('protectPending', { text: JSON.stringify({ exchange: exchange.privateKey, signer: signer.privateKey, pendingKey, envelope }) });
        await db.put('request:' + requestId, { request, protectedKeys });
        return protocol.sign(request, signer.privateKey);
    } finally { key.fill(0); }
}
export async function createPhoneIdentity({ input, cities, db, nativeCall }) {
    const username = String(input.username || '').trim(), profile = globalThis.TrellisPersonalProfile.normalize({ displayName: input.displayName });
    if (!username || username.length > 80) throw Error('Enter a username of at most 80 characters.');
    if (!profile.displayName) throw Error('Enter a display name.');
    const license = globalThis.TrellisPersonalLicense.licenseRecord(input.license), city = cities.find(city => city.cityId === input.homeCityId);
    if (!city || !Number.isFinite(city.latitude) || Math.abs(city.latitude) > 90 || !Number.isFinite(city.longitude) || Math.abs(city.longitude) > 180) throw Error('Choose a home city with usable coordinates.');
    for (const id of await db.get('accounts') || []) if ((await db.get('account:' + id))?.username.toLowerCase() === username.toLowerCase()) throw Error('That username already exists on this phone.');
    const identityId = crypto.randomUUID(), deviceId = crypto.randomUUID(), eventId = crypto.randomUUID(), vaultKey = crypto.getRandomValues(new Uint8Array(32));
    try {
        const credential = await protocol.protectPassword(vaultKey, input.password, identityId + ':' + eventId), signer = await protocol.keyPair(), exchange = await protocol.keyPair('ECDH'), transport = await nativeCall('createRequest');
        const nativeKey = await nativeCall('communityCrypto', { operation: 'create', identityId, wrapKey: protocol.b64(vaultKey), deviceId: transport.syncthingId });
        const device = { id: deviceId, publicKey: signer.publicKey, syncthingId: transport.syncthingId, sharingPublicKey: nativeKey.publicKey, fieldExchangeKey: exchange.publicKey, name: 'Android community participant', kind: 'android' };
        const genesis = await protocol.sign({ schema: 1, id: eventId, identityId, kind: 'genesis', author: deviceId, parents: [], username, device, credential, profileSetupVersion: 1, time: Date.now() }, signer.privateKey);
        const authority = await protocol.sign(protocol.authorityPayload(genesis, await protocol.fingerprint(genesis)), signer.privateKey);
        const metadata = async (kind, values) => protocol.sign({ schema: 1, id: crypto.randomUUID(), identityId, author: deviceId, kind, identityHeads: [eventId], time: Date.now(), ...values }, signer.privateKey);
        const homeCity = await metadata('reference-city', { city }), acceptance = await metadata('license-acceptance', { license }), personalProfile = await metadata('personal-profile', { profile });
        const bootstrapRecords = [{ relative: 'events/' + eventId + '.json', value: genesis }, { relative: 'authority-events/' + eventId + '.json', value: authority }, ...[[homeCity, 'reference-city'], [acceptance, 'licenses'], [personalProfile, 'profiles']].map(([value, directory]) => ({ relative: directory + '/' + value.payload.id + '.json', value }))]; // CHANGE
        const account = { identityId, deviceId, username, genesisHash: await protocol.fingerprint(genesis), events: [genesis], authorityRecords: [authority], authorityBindings: [], homeCity, license: acceptance, profile: personalProfile, vault: await protocol.seal(signer.privateKey, vaultKey, identityId + ':' + deviceId), fieldVault: await protocol.seal(exchange.privateKey, vaultKey, identityId + ':field:' + deviceId), pendingTransport: transport.requestId, bootstrapRecords };
        // Startup finishes interrupted native configuration from this durable identity instead of creating a duplicate. // NEW
        await db.put('account:' + identityId, account); await db.update('accounts', previous => [...new Set([...(previous || []), identityId])]); await db.put('selected-account', identityId);
        return account;
    } finally { vaultKey.fill(0); }
} // NEW

/** Verify each snapshot against the device set at its signed identity heads, including delayed pre-revocation writes. */ // NEW
export async function signedMetadata(state, records, installed = {}) {
    const events = new Map(state.records.map(event => [event.payload.id, event]));
    const fields = new Map([['profiles', 'profile'], ['personal-profile', 'profile'], ['licenses', 'license'], ['reference-city', 'homeCity']]);
    const kinds = { profile: 'personal-profile', license: 'license-acceptance', homeCity: 'reference-city' };
    const update = {};
    for (const { relative, value } of records) {
        const [folder, file, extra] = relative.split('/'), field = fields.get(folder);
        if (!field) continue;
        const data = value?.payload, old = (update[field] || installed[field])?.payload;
        if (extra || data?.schema !== 1 || data.identityId !== state.identityId || data.kind !== kinds[field] ||
            !/^[a-zA-Z0-9_-]{1,160}$/.test(data.id) || file !== data.id + '.json' || !Number.isSafeInteger(data.time) ||
            !Array.isArray(data.identityHeads) || !data.identityHeads.length) throw Error('Invalid identity metadata.');
        if (old && (old.time > data.time || old.time === data.time && old.id.localeCompare(data.id) >= 0)) continue;
        const pending = [...data.identityHeads], history = new Map();
        while (pending.length) {
            const id = pending.pop();
            if (history.has(id)) continue;
            const event = events.get(id);
            if (!event) throw Error('Waiting for the signed identity history.');
            history.set(id, event); pending.push(...event.payload.parents);
        }
        const trust = await protocol.reduceEvents([...history.values()], state.identityId);
        const author = trust.devices.find(device => device.id === data.author);
        if (!author || !await protocol.verify(value, author.publicKey)) throw Error('Invalid identity metadata signature.');
        if (field === 'profile') globalThis.TrellisPersonalProfile.normalize(data.profile);
        if (field === 'license') {
            if (globalThis.TrellisPersonalLicense.superseded(data.license)) continue;
            globalThis.TrellisPersonalLicense.licenseRecord(data.license);
        }
        if (field === 'homeCity' && (!data.city?.cityId || !data.city.name || !Number.isFinite(data.city.latitude) ||
            Math.abs(data.city.latitude) > 90 || !Number.isFinite(data.city.longitude) || Math.abs(data.city.longitude) > 180)) throw Error('Invalid signed home city.'); // CHANGE
        update[field] = value;
    }
    return update;
}

/** Persist both signed projections together. Startup retries the existing immutable-record bootstrap on interruption. */ // NEW
export async function removeOtherPhone({ account, credentials, deviceId, db, active }) {
    const { identityId, deviceId: author } = account, state = await protocol.reduceEvents(account.events, identityId);
    if (state.pending.length || !state.devices.some(device => device.id === author) || !account.authorityRecords?.length)
        throw Error('Sync device history before removing a phone.');
    if (deviceId === author || !state.devices.some(device => device.id === deviceId && device.kind === 'android'))
        throw Error('Choose another approved phone. Remove computers from the desktop.');
    const id = crypto.randomUUID();
    const event = await protocol.sign({ schema: 1, kind: 'remove-device', id, identityId, author, parents: state.heads, deviceId, time: Date.now() }, credentials.privateKey);
    const authority = await protocol.sign(protocol.authorityPayload(event, await protocol.fingerprint(event)), credentials.privateKey);
    const events = [...account.events, event], authorityRecords = [...account.authorityRecords, authority];
    for (const history of [events, authorityRecords]) {
        const reduced = await protocol.reduceEvents(history, identityId);
        if (reduced.pending.length || reduced.devices.some(device => device.id === deviceId)) throw Error('Sync device history before removing a phone.');
    }
    const update = { events, authorityRecords, bootstrapRecords: [...(account.bootstrapRecords || []),
        { relative: 'events/' + id + '.json', value: event }, { relative: 'authority-events/' + id + '.json', value: authority }] };
    if (!active()) throw Error('The selected identity changed.');
    await db.put('account:' + identityId, { ...account, ...update });
    Object.assign(account, update);
}
/** Save only changed personal details as ordinary append-only desktop records. */ // NEW
export async function savePhoneProfile({ account, credentials, profile, city, nativeCall, active }) {
    const state = await protocol.reduceEvents(account.events, account.identityId);
    if (!state.devices.some(device => device.id === account.deviceId) || state.passwordHeads.length !== 1) throw Error('Resolve device or password changes before editing.');
    const clean = globalThis.TrellisPersonalProfile.normalize(profile);
    if (!clean.displayName) throw Error('Enter a display name.');
    const changes = [];
    if (protocol.canonical(clean) !== protocol.canonical(account.profile?.payload.profile || {})) changes.push(['profile', 'profiles', 'personal-profile', { profile: clean }]);
    if (city && city.cityId !== account.homeCity?.payload.city.cityId) changes.push(['homeCity', 'reference-city', 'reference-city', { city }]);
    for (const [field, folder, kind, data] of changes) {
        const id = crypto.randomUUID(), time = Math.max(Date.now(), (account[field]?.payload.time || 0) + 1);
        const value = await protocol.sign({ schema: 1, kind, id, identityId: account.identityId, author: account.deviceId,
            identityHeads: state.heads, time, ...data }, credentials.privateKey);
        if (!active()) throw Error('The selected identity changed.');
        await nativeCall('writeRecord', { identityId: account.identityId, relative: folder + '/' + id + '.json', text: JSON.stringify(value) });
    }
}

/** Search the same bundled catalog during setup and profile editing. Only a selected city may be submitted. */ // NEW
export function cityPicker({ cities, node, field }) {
    const search = field('Search home cities', 'search'), select = node('select');
    select.setAttribute('aria-label', 'Home city');
    function update() {
        const first = node('option', 'Choose a home city'); first.value = ''; select.replaceChildren(first);
        const query = search.input.value.trim().toLocaleLowerCase();
        for (const city of cities.filter(city => [city.name, city.region, city.country].join(' ').toLocaleLowerCase().includes(query)).slice(0, 100)) {
            const option = node('option', [city.name, city.region, city.country].filter(Boolean).join(', '));
            option.value = city.cityId; select.append(option);
        }
    }
    search.input.addEventListener('input', update); update();
    return { search, select, chosen: () => cities.find(item => item.cityId === select.value) };
}

async function loadTerms() {
    const response = await fetch('TERMS.txt');
    if (!response.ok) throw Error('The license is unavailable in this build.');
    const terms = await response.text();
    if (!terms.startsWith('# TrellisOS Source-Available License')) throw Error('The bundled license is invalid.');
    return terms;
}

export async function reviewLicense(options) {
    const terms = await loadTerms();
    const { account, active, onError } = options;
    if (!active()) return;
    globalThis.TrellisPersonalLicense.showReview(document, terms, account.license.payload.license, () => {
        if (active()) renewLicense(options).catch(onError);
    });
}

/** The same offline agreement is used at account creation and renewal. */
async function acceptanceFields({ node, field, button, previous }) {
    const terms = await loadTerms(), policy = globalThis.TrellisPersonalLicense;
    const name = field('Name'), email = field('Email', 'email'), signature = field('Signature');
    for (const [key, control] of Object.entries({ name, email, signature })) {
        control.input.value = previous?.[key] || '';
        control.input.maxLength = 1000;
        control.input.required = true;
    }
    const declaration = policy.declarationForm(document);
    let completed = false;
    const audio = node('audio'), playback = node('p');
    playback.setAttribute('role', 'status');
    audio.src = 'oath.mp3';
    function finish(message) {
        completed = true;
        playback.textContent = message;
    }
    audio.addEventListener('ended', () => finish('Oath heard.'));
    const listen = button('Listen to the oath', async () => {
        try {
            await audio.play();
            playback.textContent = 'Reading the oath aloud…';
        } catch {
            if (!completed) playback.textContent = 'Audio unavailable. Read the oath above or try listening again.';
        }
    });
    function stop() { if (!audio.paused) audio.pause(); }
    const readOath = button('I have read the oath', () => {
        stop();
        finish('Oath read.');
    });
    const affirmation = field(policy.affirmation, 'checkbox');
    affirmation.wrap.className = 'trellis-license-affirmation';
    affirmation.wrap.prepend(affirmation.input);
    const notice = node('p');
    notice.setAttribute('role', 'alert');
    const controls = [policy.overview(document, terms), declaration.wrap, node('h3', 'The Grand Oath of Paying Attention'),
        node('p', globalThis.TrellisNarrationCatalog.text('oath')), audio, listen, readOath, playback,
        node('p', 'Your name, email, signature and declaration are saved with your identity and synced across your connected devices.'),
        name.wrap, email.wrap, signature.wrap, affirmation.wrap, notice];
    function read() {
        if (declaration.error()) throw Error(declaration.error());
        if (!completed || !affirmation.input.checked) throw Error('Read or listen to the oath and confirm your declaration before continuing.');
        stop();
        return policy.licenseRecord({ version: '3', termsVersion: policy.termsVersion, declaration: declaration.selected(),
            name: name.input.value, email: email.input.value, signature: signature.input.value, oathCompletedAt: new Date().toISOString() });
    }
    return { controls, read, notice, stop };
}

/** Check signed metadata before unlocking. A previous version can never satisfy this gate. */
export async function hasCurrentLicense(state, account) {
    const value = account.license;
    if (!value) return false;
    const relative = 'licenses/' + value.payload.id + '.json';
    return !!(await signedMetadata(state, [{ relative, value }], {})).license;
}

/** Keep credentials out of the active session until a new signed declaration is stored. */
export async function renewLicense({ account, state, privateKey, db, active, ...ui }) {
    const form = await acceptanceFields({ ...ui, previous: account.license?.payload.license });
    if (!active()) return false;
    const dialog = ui.node('dialog');
    dialog.className = 'trellis-terms-renewal';
    let saving = false;
    return new Promise(resolve => {
        const submit = ui.button('Accept and continue', async () => {
            if (saving || !active()) return;
            saving = true;
            try {
                const license = form.read(), id = crypto.randomUUID();
                const value = await protocol.sign({ schema: 1, kind: 'license-acceptance', id, identityId: account.identityId,
                    author: account.deviceId, identityHeads: state.heads, time: Math.max(Date.now(), (account.license?.payload.time || 0) + 1), license }, privateKey);
                if (!active()) return dialog.close();
                const record = { relative: 'licenses/' + id + '.json', value };
                const next = { ...account, license: value, bootstrapRecords: [...(account.bootstrapRecords || []), record] };
                await db.put('account:' + account.identityId, next);
                Object.assign(account, next);
                dialog.close('accepted');
            } catch (error) { form.notice.textContent = error.message; }
            finally { saving = false; }
        });
        dialog.append(ui.node('h2', 'License & Permissions'), ...form.controls, submit,
            ui.button('Cancel', () => { if (!saving) dialog.close(); }));
        dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
        dialog.addEventListener('close', () => { form.stop(); dialog.remove(); resolve(dialog.returnValue === 'accepted' && active()); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });
}

export async function renderIdentityCreation({ main, node, button, field, create, cancel, active = () => true }) {
    const [cities, form] = await Promise.all([fetch('cities.json').then(response => {
        if (!response.ok) throw Error('The city catalog is unavailable in this build.');
        return response.json();
    }), acceptanceFields({ node, button, field })]);
    if (!active()) return;
    main.replaceChildren(node('h2', 'Create your Trellis identity'), button('Back', () => { form.stop(); cancel(); }));
    const username = field('Username'), password = field('Password', 'password'), confirm = field('Confirm password', 'password');
    const { search, select } = cityPicker({ cities, node, field });
    password.input.autocomplete = 'new-password';
    confirm.input.autocomplete = 'new-password';
    let creating = false;
    main.append(username.wrap, password.wrap, confirm.wrap, search.wrap, select, ...form.controls, button('Accept and continue', async () => {
        if (creating) return;
        if (password.input.value !== confirm.input.value) throw Error('Passwords do not match.');
        const license = form.read();
        creating = true;
        try {
            await create({ username: username.input.value, displayName: license.name, password: password.input.value, homeCityId: select.value, license }, cities);
            password.input.value = confirm.input.value = '';
        } finally { creating = false; }
    }));
}
