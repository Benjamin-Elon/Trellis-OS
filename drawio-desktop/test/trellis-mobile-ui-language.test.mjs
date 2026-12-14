import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import vm from 'node:vm'; // CHANGE
import { JSDOM } from 'jsdom'; // CHANGE
globalThis.TrellisMobileCommunity = { conversation: async () => ({ conversationId: 'group' }) }; // CHANGE
vm.runInThisContext(await fs.readFile(new URL('../drawio/src/main/webapp/js/trellis-ui-messages.js', import.meta.url), 'utf8')); // CHANGE
const { createCommunityUI } = await import('../android-companion/www/field-community-ui.js'); // CHANGE
/** Render the production phone controller with controllable delivery responses and real editable DOM. */ // CHANGE
function fixture(t) { // CHANGE
    const dom = new JSDOM('<main></main>'); t.after(() => dom.window.close()); const document = dom.window.document, main = document.querySelector('main'), actions = new WeakMap(), reports = []; // CHANGE
    const community = { listing: { entry: { type: 'community', communityId: 'garden', title: 'Garden', description: '' } }, status: 'joined', context: { member: true, group: {}, members: [{ id: 'alice', name: 'Alice' }] } }; // CHANGE
    const view = { communities: { garden: community }, requests: {}, drafts: {} }; let fail = false, navigation; // CHANGE
    const node = (tag, text) => { const element = document.createElement(tag); if (text != null) element.textContent = text; return element; }; // CHANGE
    const button = (label, action) => { const element = node('button', label); actions.set(element, action); return element; }; // CHANGE
    const field = label => { const wrap = node('label', label), input = node('input'); wrap.append(input); return { wrap, input }; }; // CHANGE
    const client = { view: async () => view, request: async () => { view.requests.conversation = { status: 'complete', result: { messages: [] } }; return 'conversation'; }, poll: async () => {}, // CHANGE
        async draft(key, text) { view.drafts[key] = text; }, async send() { if (fail) throw new TypeError('Cannot read properties of undefined (reading payload)'); } }; // CHANGE
    const ui = createCommunityUI({ main, node, button, field, client, account: () => ({ identityId: 'alice' }), report: value => reports.push(globalThis.TrellisUIMessages.errorMessage(value, 'Could not send this message.')), navigate: next => { navigation = ui.render(next); } }); // CHANGE
    async function click(label) { const element = [...main.querySelectorAll('button')].find(button => button.textContent === label); assert.ok(element, label); try { await actions.get(element)(); } catch (error) { reports.push(globalThis.TrellisUIMessages.errorMessage(error, 'Could not send this message.')); } if (navigation) { await navigation; navigation = undefined; } } // CHANGE
    return { dom, main, ui, community, view, reports, click, client, fail: value => { fail = value; } }; // CHANGE
} // CHANGE
test('phone membership and delivery labels distinguish pending, delivered, joined, rejected and unknown states', async t => { // CHANGE
    const f = fixture(t); // CHANGE
    for (const [state, label] of [['queued', 'Saved on this phone · waiting to send'], ['waiting', 'Delivered · confirmation pending'], ['pending', 'Waiting for administrator approval'], ['joined', 'Joined'], ['rejected', 'Request declined'], ['unrecognized-state', 'Status unavailable']]) { // CHANGE
        f.community.status = state; await f.ui.render('communities'); assert.ok(f.main.querySelector('.community-card').textContent.includes(label)); // CHANGE
    } // CHANGE
}); // CHANGE
test('phone message failures preserve the draft; a successful local submission reports confirmation pending', async t => { // CHANGE
    const f = fixture(t); await f.ui.render('messages'); await f.click('Open messages'); // CHANGE
    const input = f.main.querySelector('textarea'); input.value = 'Keep this draft'; input.dispatchEvent(new f.dom.window.Event('input')); // CHANGE
    f.fail(true); await f.click('Send'); assert.equal(input.value, 'Keep this draft'); assert.equal(f.reports.at(-1), 'Could not send this message.'); // CHANGE
    f.fail(false); await f.click('Send'); assert.equal(input.value, ''); assert.equal(f.reports.at(-1), 'Saved on this phone · confirmation pending.'); // CHANGE
}); // CHANGE

test('a real denial is distinct from an unknown membership response', async t => { // NEW
    const f = fixture(t);
    f.community.status = 'denied';
    await f.ui.render('communities');
    assert.match(f.main.textContent, /Request declined/);
});

test('phone creates a named private group for precisely the selected participants', async t => { // NEW
    const f = fixture(t);
    f.community.context.members.push({ id: 'bob', name: 'Bob' }, { id: 'cora', name: 'Cora' }, { id: 'dave', name: 'Dave' });
    let sent;
    f.client.send = async (_community, people, text, name) => { sent = { people, text, name }; };
    await f.ui.render('messages');
    const [name, bob, cora] = f.main.querySelectorAll('details input');
    name.value = 'Growers'; bob.checked = true; cora.checked = true;
    await f.click('Start group');
    f.main.querySelector('textarea').value = 'Hello team';
    await f.click('Send');
    assert.deepEqual(sent, { people: ['alice','bob','cora'], name: 'Growers', text: 'Hello team' });
});

test('Field restores the last authorized conversation and keeps scroll separate from the inbox', async t => { // NEW
    const f = fixture(t), viewport = f.dom.window;
    viewport.requestAnimationFrame = callback => callback();
    viewport.scrollTo = (_, top) => { viewport.scrollY = top; };
    f.client.rememberConversation = async thread => { f.view.lastConversation = thread; };
    await f.ui.render('messages');
    viewport.scrollY = 245;
    await f.click('Open messages');
    assert.equal(viewport.scrollY, 0);
    viewport.scrollY = 83;
    await f.ui.render('messages');
    assert.equal(viewport.scrollY, 83);
    await f.click('Back to messages');
    assert.equal(viewport.scrollY, 245);
    assert.equal(f.view.lastConversation, null);
    await f.click('Open messages');
    f.ui.reset(); await f.ui.render('messages');
    assert.ok(f.main.querySelector('textarea'));
    f.ui.reset(); delete f.community.context; await f.ui.render('messages');
    assert.equal(f.main.querySelector('textarea'), null);
});

test('submitting one revision cannot clear subsequent typing, even with identical text', async t => { // NEW
    const f = fixture(t);
    await f.ui.render('messages'); await f.click('Open messages');
    const box = f.main.querySelector('textarea');
    const type = text => { box.value = text; box.dispatchEvent(new f.dom.window.Event('input')); };
    let complete;
    f.client.send = () => new Promise(resolve => { complete = resolve; });
    type('first');
    const sending = f.click('Send');
    type('next'); type('first'); complete(); await sending;
    assert.equal(box.value, 'first');
    assert.equal(f.view.drafts['garden:group'], 'first');
});
