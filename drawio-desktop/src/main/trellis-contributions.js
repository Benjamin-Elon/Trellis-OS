import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { listBounded, readJson, LIMITS } from './trellis-input-policy.js';
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js';
import { applyContribution, decide, newLedger, outstanding, statements, requireContribution as check } from './trellis-contribution-ledger.js';
import { contributionSources } from './trellis-contribution-sources.js';
import { checkoutMessages } from './trellis-contribution-checkout.js';

const protocol = globalThis.TrellisIdentityProtocol;
const directory = async dir => listBounded(dir).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
const uuid = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);
const expired = 'The contribution desktop is unavailable. Refresh to check the outcome before retrying.';

async function publish(file, record, guard) {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
        await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: 'wx', flush: true });
        guard();
        // A concurrent write at this sequence must fail, never replace the accepted operation.
        await fs.link(temporary, file);
    } finally {
        await fs.rm(temporary, { force: true });
    }
}

/** The genesis desktop writes first. A signed transfer is the outgoing writer's final entry. */
export function createContributions({ identities, exchange, library, checkout, now = Date.now,
    zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, wait = pause }) {
    const sources = contributionSources(exchange);
    let queue = Promise.resolve(), polling = false;
    function serial(fn) {
        const result = queue.then(fn);
        queue = result.catch(() => {});
        return result;
    }
    async function context(expected) {
        const session = await identities.requireReadySession();
        const { identityId, deviceId, generation } = session;
        const guard = () => {
            const live = identities.session();
            check(identityId === expected.identityId && generation === expected.generation &&
                live?.identityId === identityId && live.generation === generation, 'The active identity changed. Reopen Contributions.');
        };
        guard();
        const trust = await identities.requireSession();
        const dir = path.join(identities.metadataRoot(identityId), 'contributions-v1');
        const vault = (op, name, value) => identities.contributionVault(session, op, name, value);
        const peers = trust.devices.filter(d => d.kind === 'desktop');
        const key = id => trust.records.find(r => r.payload.device?.id === id)?.payload.device.publicKey;
        const ledger = newLedger(trust.genesis.payload.device.id);
        const ids = new Map(), heads = new Set();
        // A synced folder can temporarily lose its tail. Never re-use a sequence that this
        // device already issued, including the final entry transferring control away.
        const checkpoint = path.join(identities.identityRoot(identityId), 'contribution-head.json');
        const pin = await readJson(checkpoint).catch(e => { if (e.code !== 'ENOENT') throw e; });
        const entries = (await directory(dir)).filter(n => n.endsWith('.json')).sort();
        const budget = { used: 0, maximum: LIMITS.replay };
        async function read(file, author, type) {
            const signed = await readJson(path.join(dir, file), LIMITS.metadata, budget);
            const p = signed.payload;
            check(p?.identityId === identityId && p.kind === 'contribution-' + type && p.author === author &&
                await protocol.verify(signed, key(author)), 'Invalid contribution signature. Wait for identity sync.');
            return { data: await vault('open', file, p.sealed), head: await protocol.fingerprint(p) };
        }
        const next = () => String(ledger.sequence + 1).padStart(12, '0') + '.json';
        for (const file of entries) {
            check(file === next(), 'Contribution history is still synchronizing or has conflicting copies.');
            const { data, head } = await read(file, ledger.writer, 'entry');
            check(data.previous === ledger.head && !ids.has(data.event.id), 'Conflicting contribution history. Check the designated desktop.');
            applyContribution(ledger, data.event, head);
            ids.set(data.event.id, data.request);
            heads.add(head);
        }
        check(!pin || heads.has(pin.head), 'A previously saved contribution is missing. Wait for sync or restore the ledger before continuing.');
        let transport;
        if (peers.length > 1) {
            try { transport = await identities.transport(identityId); }
            catch { /* Synced history remains available. */ }
        }
        const online = id => {
            const device = peers.find(d => d.id === id);
            if (!device || device.id === deviceId) return !!device;
            const status = transport?.memberConnections();
            return !!(status?.available && !status.paused && status.connections[device.syncthingId]?.connected);
        };
        const devices = peers.map(d => ({ id: d.id, name: d.name, online: online(d.id) }));
        guard();
        async function write(file, type, value, before = guard) {
            const sealed = await vault('seal', file, value);
            const record = await identities.signAction('contribution-' + type, { sealed });
            guard();
            await publish(path.join(dir, file), record, before);
            return protocol.fingerprint(record.payload);
        }
        async function remember(head) {
            const tmp = checkpoint + '.' + randomUUID() + '.tmp';
            try {
                await fs.writeFile(tmp, JSON.stringify({ head }), { flag: 'wx', mode: 0o600, flush: true });
                await fs.rename(tmp, checkpoint);
            } finally { await fs.rm(tmp, { force: true }); }
        }
        return { identityId, deviceId, guard, ledger, heads, ids, devices, online, next, read, write, remember };
    }
    async function overview(input) {
        const c = await context(input), { ledger: l } = c;
        const preference = await library?.getCurrencyPreference();
        const result = { currency: preference?.currency ?? null, head: l.head, zone: l.zone, rates: l.rates, statements: statements(l, now()),
            devices: c.devices, writer: l.writer, local: c.deviceId === l.writer, online: c.online(l.writer),
            updated: l.at, currencies: {},
            payments: l.attempts.filter(a => a.status !== 'expired').map(({ id, currency, amount, statements, status, settledAt }) =>
                ({ id, currency, amount, statements, status, settledAt })) };
        if (!checkout) result.checkoutMessage = 'Test checkout is not configured on this desktop.';
        else if (result.statements.some(s => s.status === 'unpaid')) {
            try { result.currencies = await checkout.currencies(); }
            catch { result.checkoutMessage = 'Unable to check supported currencies. Refresh to try again.'; }
        }
        if (input.sales) {
            const list = input.target ? { items: [await sources.current(input.target, c.identityId)] } : await sources.list(c.identityId);
            result.incomplete = !!list.incomplete;
            result.sales = list.items.map(row => ({ ...row, remaining: outstanding(l, row) })).filter(row => row.remaining > 0);
        }
        c.guard();
        return result;
    }
    async function execute(c, cmd, remote) {
        const { ledger: l, identityId, ids } = c;
        check(c.deviceId === l.writer && c.online(l.writer), expired);
        const guard = () => {
            c.guard();
            if (remote) check(c.online(remote.author) && remote.until >= now(), expired);
        };
        guard();
        const request = await protocol.fingerprint(cmd);
        check(!ids.has(cmd.id) || ids.get(cmd.id) === request, 'This request identifier was used for a different operation.');
        async function append(command, options) {
            const event = decide(l, command, now(), options);
            if (event.kind === 'checkout') event.secret = randomUUID();
            const trust = await identities.requireSession();
            if (remote) check(trust.devices.some(d => d.id === remote.author && d.kind === 'desktop'), expired);
            if (event.kind === 'transfer') check(c.online(event.target) && trust.devices.some(d => d.id === event.target), expired);
            guard();
            const head = await c.write(c.next(), 'entry', { previous: l.head, event, request }, guard);
            await c.remember(head);
            applyContribution(l, event, head);
            ids.set(event.id, request);
        }
        if (cmd.kind !== 'resume' && cmd.kind !== 'check' && !ids.has(cmd.id)) {
            check(['rate','sale','adjust','transfer','checkout','defer'].includes(cmd.kind), 'Invalid contribution action.');
            const source = cmd.kind === 'sale' ? await sources.current(cmd.target, identityId) : undefined;
            const currency = cmd.kind === 'checkout' ? statements(l, now()).find(s => s.id === cmd.statement)?.currency : null;
            const rule = currency && checkout ? (await checkout.currencies())[currency] : undefined;
            await append(cmd, { zone: zone(), source, devices: c.devices, rule });
        }
        if (['checkout','resume','check'].includes(cmd.kind)) {
            const pending = l.attempts.find(a => a.id === (cmd.kind === 'checkout' ? cmd.id : cmd.attempt));
            check(pending && checkout, 'Configure TrellisOS test checkout on the contribution desktop.');
            if (pending.status === 'pending') {
                guard();
                const result = await checkout.request(pending);
                check(result.reference === pending.id && result.currency === pending.currency && result.amount === pending.amount, 'Unexpected checkout response.');
                if (result.status === 'pending') return { head: l.head, url: cmd.kind === 'check' ? null : result.url };
                await append({ kind: 'settle', id: randomUUID(), head: l.head, attempt: pending.id }, { checkout: result });
                if (Object.hasOwn(checkoutMessages, result.reason)) return { head: l.head, message: checkoutMessages[result.reason] };
            }
        }
        guard();
        return { head: l.head };
    }
    async function command(input) {
        const cmd = input.command;
        check(uuid(cmd?.id) && JSON.stringify(cmd).length <= 4096, 'Invalid contribution request.');
        const result = await serial(async () => {
            const c = await context(input);
            check(c.online(c.ledger.writer), expired);
            if (c.deviceId === c.ledger.writer) return { c, outcome: await execute(c, cmd) };
            check(cmd.kind !== 'transfer', 'Transfer control on the designated desktop.');
            const name = 'requests/' + c.deviceId + '.' + cmd.id + '.json';
            const until = now() + 60000;
            await c.write(name, 'request', { cmd, until, writer: c.ledger.writer });
            return { c, until };
        });
        const { c, until } = result;
        let outcome = result.outcome;
        if (until) {
            while (now() <= until) {
                c.guard();
                try {
                    const { data } = await c.read('responses/' + cmd.id + '.json', c.ledger.writer, 'response');
                    if (data.error) throw Error(data.error);
                    outcome = data;
                    if ((await context(input)).heads.has(data.head)) break;
                    outcome = null;
                } catch (error) { if (error.code !== 'ENOENT') throw error; }
                await wait(750);
            }
        }
        check(outcome, expired);
        c.guard();
        if (outcome.url) {
            const url = new URL(outcome.url);
            check(url.origin === 'https://checkout.stripe.com' && !url.username && !url.password && url.pathname.startsWith('/c/pay/cs_test_'), 'Invalid test checkout link.');
            await checkout.open(url.href);
        }
        c.guard();
        return { opened: !!outcome.url, ...(outcome.message && { message: outcome.message }) };
    }
    async function poll() {
        const session = identities.session();
        if (!session || polling) return;
        polling = true;
        try {
            const dir = path.join(identities.metadataRoot(session.identityId), 'contributions-v1');
            const requests = (await directory(path.join(dir, 'requests'))).filter(name => /^[\w-]+\.[\da-f-]{36}\.json$/.test(name));
            if (!requests.length) return;
            const replies = new Set(await directory(path.join(dir, 'responses')));
            for (const name of requests) {
                const [author, id] = name.split('.');
                if (author === session.deviceId || replies.has(id + '.json')) continue;
                await serial(async () => {
                    const c = await context(session);
                    if (c.ledger.writer !== c.deviceId || !c.online(author)) return;
                    const { data } = await c.read('requests/' + name, author, 'request');
                    if (data.writer !== session.deviceId || data.cmd.id !== id || data.until > now() + 60000) return;
                    let outcome;
                    try {
                        check(data.cmd.kind !== 'transfer', 'Only the designated desktop may transfer control.');
                        outcome = await execute(c, data.cmd, { author, until: data.until });
                    } catch (error) { outcome = { error: error.message }; }
                    await c.write('responses/' + id + '.json', 'response', outcome);
                });
            }
        } finally { polling = false; }
    }
    return { overview, command, poll };
}
