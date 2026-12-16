import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { FileMatcher } from 'app-builder-lib/out/fileMatcher.js';
import { phoneParticipant } from './helpers/phone-participant.mjs';
import { hasCurrentLicense, renewLicense, reviewLicense, renderIdentityCreation } from '../android-companion/www/field-identity.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = 'drawio/src/main/webapp/';
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const documents = ['LICENSES.md', 'PERMISSIONS.md', 'SERVICES.md'];

test('release license, policy, service terms and recorded oath reach both offline clients', () => {
    const window = {};
    for (const file of ['js/trellis-terms.js', 'js/trellis-narration-catalog.js', 'audio/narration/manifest.js']) {
        vm.runInNewContext(read(web + file), { window });
    }
    const text = documents.map(file => read(file).trim()).join('\n\n') + '\n';
    assert.equal(window.TrellisTerms, text);
    assert.equal(read('android-companion/www/TERMS.txt'), text);
    const oath = window.TrellisNarrationRecordings.clips.find(c => c.text === window.TrellisNarrationCatalog.text('oath'));
    assert.ok(oath);
    assert.deepEqual(fs.readFileSync(path.join(root, web, 'audio/narration', oath.file)), fs.readFileSync(path.join(root, 'android-companion/www/oath.mp3')));
    for (const config of fs.readdirSync(root).filter(name => /^electron-builder.*\.json$/.test(name))) {
        const filter = new FileMatcher(root, root, value => value, JSON.parse(read(config)).files).createFilter();
        for (const file of [...documents, web + 'js/trellis-personal-license.js', web + 'js/trellis-terms.js', web + 'styles/trellis-license.css']) {
            assert.ok(filter(path.join(root, file), { isDirectory: () => false }), config + ' must include ' + file);
        }
    }
});

function androidUI(t) {
    const dom = new JSDOM('<body></body>');
    t.after(() => dom.window.close());
    const { document, HTMLDialogElement } = dom.window;
    HTMLDialogElement.prototype.showModal = function() { this.open = true; };
    HTMLDialogElement.prototype.close = function(value) {
        this.returnValue = value;
        this.dispatchEvent(new dom.window.Event('close'));
    };
    t.mock.method(globalThis, 'fetch', async url => {
        if (url === 'cities.json') return Response.json([{ cityId: 'home', name: 'Home city' }]);
        assert.equal(url, 'TERMS.txt');
        return new Response(read('android-companion/www/TERMS.txt'));
    });
    globalThis.document = document;
    globalThis.TrellisNarrationCatalog = { text: () => 'Test oath' };
    t.after(() => { delete globalThis.document; delete globalThis.TrellisNarrationCatalog; });
    const node = (tag, text = '') => {
        const el = document.createElement(tag);
        el.textContent = text;
        return el;
    };
    function field(label, type = 'text') {
        const wrap = node('label', label), input = node('input');
        input.type = type;
        wrap.append(input);
        return { wrap, input };
    }
    const actions = new Map();
    function button(label, action) { actions.set(label, action); return node('button', label); }
    return { dom, document, node, field, button, actions };
}

test('Android creation supports reading immediately, with an explicit declaration and a single affirmation', async t => {
    const { document, node, field, button, actions } = androidUI(t);
    let created;
    const main = node('main');
    document.body.append(main);
    await renderIdentityCreation({ main, node, button, field, create(input) { created = input; } });
    assert.doesNotMatch(main.textContent, /TrellisOS v3|Version 3 ·|audio override/);
    assert.equal(main.querySelectorAll('.trellis-terms details').length, 3);
    assert.equal(main.querySelectorAll('[type=checkbox]').length, 1);
    const accept = actions.get('Accept and continue');
    await assert.rejects(accept(), /Choose your situation/);
    main.querySelector('[value=ordinary]').click();
    await assert.rejects(accept(), /Read or listen/);
    actions.get('I have read the oath')();
    main.querySelector('[type=checkbox]').click();
    for (const input of main.querySelectorAll('[type=text]')) input.value = 'Ellis';
    main.querySelector('[type=email]').value = 'ellis@example.test';
    main.querySelector('select').value = 'home';
    await accept();
    assert.equal(created.license.declaration, 'ordinary');
    assert.equal(created.license.email, 'ellis@example.test');
    assert.equal(created.homeCityId, 'home');
});

test('Android renewal waits for permission, signs offline and queues the same record for paired devices', async t => {
    const { account, session, db } = await phoneParticipant('https://example.invalid');
    const state = await globalThis.TrellisIdentityProtocol.reduceEvents(account.events, account.identityId);
    const { dom, document, node, field, button, actions } = androidUI(t);
    delete account.license;
    const renewal = renewLicense({ account, state, db, privateKey: session.credentials.privateKey, active: () => true, node, field, button });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(document.querySelectorAll('.trellis-terms details').length, 3);
    document.querySelector('audio').dispatchEvent(new dom.window.Event('ended'));
    for (const input of document.querySelectorAll('input:not([type=radio])')) {
        if (input.type === 'checkbox') input.checked = true;
        else input.value = input.type === 'email' ? 'maya@example.test' : 'Maya';
    }
    document.querySelector('[value=public-pending]').click();
    await actions.get('Accept and continue')();
    assert.match(document.querySelector('dialog > [role=alert]').textContent, /Obtain written permission/);
    assert.equal(account.license, undefined);
    document.querySelector('[value=public-authorized]').click();
    await actions.get('Accept and continue')();
    assert.equal(await renewal, true);
    const stored = await db.get('account:' + account.identityId);
    assert.equal(stored.license.payload.license.declaration, 'public-authorized');
    assert.deepEqual(stored.license, stored.bootstrapRecords.at(-1).value);
    assert.equal(await hasCurrentLicense(state, stored), true);
    await reviewLicense({ account, state, db, privateKey: session.credentials.privateKey, active: () => true, node, field, button });
    const panel = document.querySelector('.trellis-terms-review');
    assert.match(panel.textContent, /I have written permission/);
    panel.querySelectorAll('button')[1].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(document.querySelector('input[type=email]').value, 'maya@example.test');
    assert.equal(document.querySelector('input:checked'), null);
    actions.get('I have read the oath')();
    document.querySelector('[value=ordinary]').click();
    document.querySelector('[type=checkbox]').click();
    await actions.get('Accept and continue')();
    assert.equal(account.license.payload.license.declaration, 'ordinary');
    assert.equal(await hasCurrentLicense(state, account), true);
    assert.equal(account.bootstrapRecords.length, stored.bootstrapRecords.length + 1);
});
