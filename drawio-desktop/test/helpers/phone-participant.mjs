/** Common phone protocol fixture for isolated and live native coordinator tests. */ // NEW
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { canonical, signRecord } from '../../src/main/trellis-share-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-mobile-community.js';
import '../../drawio/src/main/webapp/js/trellis-exchange-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js';
import '../../drawio/src/main/webapp/js/trellis-personal-license.js';
import { createPhoneIdentity } from '../../android-companion/www/field-identity.js';
import { createCommunityClient } from '../../android-companion/www/field-community.js';

export async function phoneParticipant(baseUrl, notifications, beforeRequest, transportId = 'phone-device') { // CHANGE
    const I = globalThis.TrellisIdentityProtocol;
    const storage = new Map(), db = { get: async key => structuredClone(storage.get(key)), put: async (key, value) => storage.set(key, structuredClone(value)), update: async (key, transform) => storage.set(key, transform(structuredClone(storage.get(key)))) }, phoneKeys = crypto.generateKeyPairSync('ed25519'), phonePublic = phoneKeys.publicKey.export({ type: 'spki', format: 'pem' }), osKey = crypto.randomBytes(32);
    // The dedicated release suite runs the compiled Go signer on every production phone payload. // NEW
    const signer = process.env.TRELLIS_TEST_SIGNER;
    const invoke = input => JSON.parse(execFileSync(signer, [], { input: JSON.stringify(input), windowsHide: true, encoding: 'utf8' }));
    const pair = signer && invoke({ operation: 'generate' });
    async function nativeCall(method, input) {
        if (method === 'communityRequest') beforeRequest?.(input); // NEW: inject an interruption before a selected HTTP transfer.
        if (method === 'connectionService') return { origin: baseUrl }; // NEW
        if (method === 'exchangeRequest') {
            const response = await fetch(baseUrl + '/v1/exchanges/' + input.exchangeId, { headers: { Authorization: 'Bearer ' + input.capability } });
            return { status: response.status, text: await response.text() };
        }
        if (method === 'communityCrypto' && pair) {
            if (input.operation !== 'sign') return { publicKey: pair.publicKey };
            assert.equal(input.canonical, canonical(input.payload));
            return invoke({ operation: 'sign', text: input.canonical, privateKey: pair.privateKey });
        }
        if (method === 'createRequest') return { requestId: 'pending', syncthingId: transportId }; // CHANGE
        if (method === 'communityCrypto') return input.operation === 'sign' ? { signature: signRecord(input.payload, phoneKeys.privateKey).signature } : { publicKey: phonePublic };
        if (method === 'protectPending') return I.seal({ text: input.text }, osKey, 'test-device-storage');
        if (method === 'unprotectPending') return I.open(input, osKey, 'test-device-storage');
        if (method === 'communityRequest') { const response = await fetch(baseUrl + input.path, { method: input.method, headers: { ...(input.text ? { 'Content-Type': 'application/json' } : {}), ...(input.capability ? { Authorization: 'Bearer ' + input.capability } : {}) }, body: input.text }); return { status: response.status, text: await response.text() }; }
        throw Error('Unexpected native operation: ' + method);
    }
    const account = await createPhoneIdentity({ input: { username: 'Phone grower', displayName: 'Maya', password: 'phone-test-password', homeCityId: 'test-home', license: { version: '3', termsVersion: '3', declaration: 'ordinary', name: 'Maya', email: 'maya@example.test', signature: 'Maya', oathCompletedAt: new Date().toISOString() } }, cities: [{ cityId: 'test-home', name: 'Test home', latitude: 0, longitude: 0 }], db, nativeCall });
    const vaultKey = await I.unlockPassword(account.events[0].payload.credential, 'phone-test-password', account.identityId + ':' + account.events[0].payload.id), credentials = { vaultKey, privateKey: await I.open(account.vault, vaultKey, account.identityId + ':' + account.deviceId), fieldPrivateKey: await I.open(account.fieldVault, vaultKey, account.identityId + ':field:' + account.deviceId) }, session = { account, credentials };
    const client = createCommunityClient({ db, nativeCall, notifications, session: () => session }); // CHANGE
    return { client, account, db, storage, session, nativeCall, vaultKey };
}
