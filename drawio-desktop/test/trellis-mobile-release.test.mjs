/** Regression checks for protected mobile storage and offline delivery. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import '../drawio/src/main/webapp/js/trellis-identity-protocol.js';
import '../drawio/src/main/webapp/js/trellis-mobile-community.js';
import { createCommunityClient } from '../android-companion/www/field-community.js';
import { compactLibrary } from '../android-companion/www/field-community-store.js';
import { mobileOffers } from '../src/main/trellis-mobile-gateway.js';

test('a failed receipt cannot starve other jobs, including after a v2 migration', async () => {
    const account = { identityId: 'test' }, credentials = { vaultKey: crypto.getRandomValues(new Uint8Array(32)) };
    const listing = { entry: { id: 'a' } }, requests = {
        first: { id: 'first', listing, status: 'complete', reply: 'r' },
        next: { id: 'next', listing, status: 'queued', record: {} }
    };
    const library = { version: 1, communities: {}, requests, drafts: { chat: 'keep' }, read: {}, muted: {} };
    const envelope = await globalThis.TrellisIdentityProtocol.seal(library, credentials.vaultKey, 'mobile-cache:test');
    const values = new Map([['community:test', { text: JSON.stringify({ version: 2, identityId: 'test', envelope }) }]]);
    const db = { get: key => values.get(key), commitCommunity(entries, removed) {
        removed.forEach(key => values.delete(key)); entries.forEach(([key, body]) => values.set(key, body));
    } };
    const operations = [];
    const nativeCall = async (method, input) => {
        if (method !== 'communityRequest') return input;
        operations.push(input.method);
        if (input.method === 'DELETE') return { status: 403, text: '{"error":"Unavailable"}' };
        return { status: 200, text: input.method === 'POST' ? '{"reply":"received"}' : '{"response":null}' };
    };
    const client = () => createCommunityClient({ db, nativeCall, session: () => ({ account, credentials }) });
    await assert.rejects(client().poll(), /Unavailable/);
    assert.deepEqual(operations, ['DELETE', 'POST', 'GET']);
    const saved = await client().view();
    assert.equal(saved.requests.next.reply, 'received');
    assert.equal(saved.drafts.chat, 'keep');
    assert.equal(JSON.stringify([...values]).includes('keep'), false);
    assert.equal(values.size, 4);
});

test('bound cached pages without removing unacknowledged receipts, drafts or live operations', () => {
    const data = { communities: { c: { conversations: { old: {} } } }, drafts: { a: 'text' }, requests: { sending: { status: 'queued' } } };
    for (let i = 0; i < 80; i++) data.requests[i] = { id: String(i), operation: 'conversation', at: i, status: 'complete', result: { messages: [] }, acknowledged: i !== 0 };
    compactLibrary(data);
    assert.equal(Object.values(data.requests).filter(row => row.result).length, 12);
    assert.ok(data.requests[0]); assert.ok(data.requests.sending);
    assert.equal(data.drafts.a, 'text'); assert.equal(data.communities.c.conversations, undefined);
});

test('authorized Exchange includes unlisted seed, wanted and CSA advertisements without private fields', () => {
    const exchangeListings = ['offer', 'want', 'program', 'catalogue'].map(type => ({ id: type, type, address: 'restricted', contact: 'private' }));
    const rows = mobileOffers({ community: { id: 'garden' }, exchangeListings });
    assert.deepEqual(rows.map(row => row.type), ['seed', 'wanted', 'csa']);
    assert.ok(rows.every(row => !('address' in row) && !('contact' in row)));
});

test('a newly received tombstone strips any older cached grant and envelope', () => { // NEW
    const old = { id: 'old', status: 'complete', operation: 'conversation', at: 1, result: { head: { envelope: {} }, messages: [{ id: 'm', grant: {}, envelope: {} }] } };
    const fresh = { ...old, id: 'fresh', at: 2, result: { messages: [{ id: 'm', deleted: true }] } };
    compactLibrary({ requests: { old, fresh }, communities: {} });
    assert.deepEqual(old.result.messages, [{ id: 'm', deleted: true }]);
    assert.deepEqual(old.result.head, {});
});
