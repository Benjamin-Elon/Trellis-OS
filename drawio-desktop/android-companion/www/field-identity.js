/** Phone identity creation uses the existing portable authority, vault, city and profile rules. */ // NEW
const protocol = globalThis.TrellisIdentityProtocol;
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
        const bootstrapRecords = [{ relative: 'events/' + eventId + '.json', value: genesis }, { relative: 'authority-events/' + eventId + '.json', value: authority }, ...[[homeCity, 'reference-city'], [acceptance, 'licenses'], [personalProfile, 'personal-profile']].map(([value, directory]) => ({ relative: directory + '/' + value.payload.id + '.json', value }))];
        const account = { identityId, deviceId, username, genesisHash: await protocol.fingerprint(genesis), events: [genesis], authorityRecords: [authority], authorityBindings: [], homeCity, license: acceptance, profile: personalProfile, vault: await protocol.seal(signer.privateKey, vaultKey, identityId + ':' + deviceId), fieldVault: await protocol.seal(exchange.privateKey, vaultKey, identityId + ':field:' + deviceId), pendingTransport: transport.requestId, bootstrapRecords };
        // Startup finishes interrupted native configuration from this durable identity instead of creating a duplicate. // NEW
        await db.put('account:' + identityId, account); await db.update('accounts', previous => [...new Set([...(previous || []), identityId])]); await db.put('selected-account', identityId);
        return account;
    } finally { vaultKey.fill(0); }
} // NEW

/** Terms and the authored oath are bundled offline; another identity's acceptance is never inherited. */ // NEW
export async function renderIdentityCreation({ main, node, button, field, create, cancel, active = () => true }) { // CHANGE
    const [cities, terms] = await Promise.all([fetch('cities.json').then(response => { if (!response.ok) throw Error('The city catalog is unavailable in this build.'); return response.json(); }), fetch('TERMS.txt').then(response => response.text())]);
    if (!active()) return; main.replaceChildren(node('h2', 'Create your Trellis identity'), button('Back', cancel)); // CHANGE
    const username = field('Username'), name = field('Display name'), password = field('Password', 'password'), confirm = field('Confirm password', 'password'), email = field('Email', 'email'), signature = field('Signature'), search = field('Search home cities', 'search'), select = node('select');
    password.input.autocomplete = 'new-password'; confirm.input.autocomplete = 'new-password'; select.setAttribute('aria-label', 'Home city');
    let cityId = '', heard = false, creating = false;
    const updateCities = () => { select.replaceChildren(); const first = node('option', 'Choose a home city'); first.value = ''; select.append(first); const query = search.input.value.toLocaleLowerCase(); for (const city of cities.filter(city => [city.name, city.region, city.country].join(' ').toLocaleLowerCase().includes(query)).slice(0, 100)) { const option = node('option', [city.name, city.region, city.country].filter(Boolean).join(', ')); option.value = city.cityId; select.append(option); } select.value = cityId; };
    search.input.addEventListener('input', updateCities); select.addEventListener('change', () => { cityId = select.value; }); updateCities();
    const termsPanel = node('details'); termsPanel.append(node('summary', 'Personal terms'), node('pre', terms));
    const audio = node('audio'); audio.controls = true; audio.src = 'oath.mp3'; audio.addEventListener('ended', () => { heard = true; });
    const affirmation = field('I have read the personal terms and listened to the oath.', 'checkbox'), notice = node('p'); notice.setAttribute('role', 'status');
    main.append(username.wrap, name.wrap, password.wrap, confirm.wrap, search.wrap, select, termsPanel, node('h3', 'The Grand Oath of Paying Attention'), node('p', globalThis.TrellisNarrationCatalog.text('oath')), audio, button('Audio unavailable: I have read the oath', () => { heard = true; notice.textContent = 'Manual audio override recorded. Complete the signature and affirmation.'; }), email.wrap, signature.wrap, affirmation.wrap, notice, button('Create identity', async () => {
        if (creating) return;
        if (!heard || !affirmation.input.checked) throw Error('Read the terms, complete the oath, and affirm before continuing.');
        if (password.input.value !== confirm.input.value) throw Error('Passwords do not match.');
        creating = true;
        try { await create({ username: username.input.value, displayName: name.input.value, password: password.input.value, homeCityId: cityId, license: { version: '3', termsVersion: '2', name: name.input.value, email: email.input.value, signature: signature.input.value, oathCompletedAt: new Date().toISOString() } }, cities); password.input.value = confirm.input.value = ''; }
        finally { creating = false; }
    }));
} // NEW
