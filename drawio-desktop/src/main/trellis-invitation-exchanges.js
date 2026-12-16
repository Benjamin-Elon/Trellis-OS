/** Encrypted invitation delivery replaces copied approval replies; domain services remain the access authorities. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { communityLinkId, createDirectoryAccess } from './trellis-directory-access.js';
import { createServiceWork } from './trellis-service-work.js'; // NEW
import { writeAtomic } from './trellis-file-persistence.js'; // NEW
import { parseGardenInvitation } from './trellis-garden-join-service.js'; // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { permit } from './trellis-mail-protocol.js'; // NEW
import { verifyInvitationRequester } from './trellis-invitation-request.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-exchange-protocol.js'; // NEW
const p = globalThis.TrellisIdentityProtocol, exchange = globalThis.TrellisExchangeProtocol; // NEW

export function createInvitationExchanges({ root, identities, communities, joins, baseUrl, readProjectInvitation, approveProject, projectApprovalStatus, protect, unprotect, fetch, allowLoopback = false, now = Date.now }) { // NEW
    const client = baseUrl ? exchange.client(baseUrl, { ...(fetch ? { fetch } : {}), allowLoopback }) : null; let queue = Promise.resolve(); const work = createServiceWork('Invitation exchanges'); // NEW
    const run = action => { const result = work.track(() => queue.then(() => { work.assertActive(); return action(); })); queue = result.catch(() => {}); return result; }; // NEW
    const file = id => { if (!/^[A-Za-z0-9_-]{1,160}$/.test(id || '')) throw Error('Invalid invitation exchange.'); return path.join(root, id + '.json'); }; // NEW
    async function save(value) { work.assertActive(); const protectedState = await protect(JSON.stringify(value)); if (typeof protectedState !== 'string' || !protectedState) throw Error('Secure device storage is unavailable.'); await writeAtomic(file(value.id), JSON.stringify({ version: 1, protectedState }), { directoryMode: 0o700 }); } // NEW
    async function load(id) { const value = JSON.parse(await unprotect(JSON.parse(await fs.readFile(file(id), 'utf8')).protectedState)); if (value.id !== id || value.expiresAt <= now()) throw Error('Invitation expired. Ask for a new link.'); return value; } // NEW
    async function own() { if (!client) throw Error('The connection service is unavailable. Try again later.'); await identities.requireReadySession(); return identities.session(); } // NEW
    function check(session) { work.assertActive(); const current = identities.session(); if (!current || current.identityId !== session.identityId || current.generation !== session.generation) throw Error('Your identity changed. Reopen the invitation.'); } // NEW
    function view(value) { return { id: value.id, kind: value.kind, role: value.role, label: value.label, phase: value.phase, expiresAt: value.expiresAt, ...(value.invitation.diagramId ? { diagramId: value.invitation.diagramId } : {}), ...(value.link ? { link: value.link } : {}), ...(value.joinId ? { joinId: value.joinId } : {}), requests: value.role === 'owner' ? Object.values(value.requests || {}).map(item => ({ id: item.id, identityId: item.identityId, genesisHash: item.genesisHash, name: item.name, device: item.device, state: item.state })) : [] }; } // CHANGE
    const directory = createDirectoryAccess({ client, communities, identities, fetch, now, save, load, check, view });
    async function existing(session, key) { // NEW
        await fs.mkdir(root, { recursive: true, mode: 0o700 }); // NEW
        for (const name of await fs.readdir(root)) if (/^[A-Za-z0-9_-]+\.json$/.test(name)) { try { const value = await load(name.slice(0, -5)); if (value.identityId === session.identityId && value.role === 'owner' && value.cacheKey === key && value.phase !== 'revoked') return value; } catch (error) { if (!/expired/.test(error.message)) throw error; } } // NEW
        return null; // NEW
    } // NEW
    async function publish(value, peer, id, content) { // NEW
        value.outgoing ||= {}; // NEW
        if (!value.outgoing[id]) { const sealed = await exchange.seal(content, value.keys.privateKey, peer, value.id + ':' + id); value.outgoing[id] = { id, envelope: { exchangeKey: value.keys.publicKey, ...sealed } }; await save(value); } // NEW
        await client.publish(value.id, value.capability, value.outgoing[id]); // NEW
    } // NEW
    async function create(session, invitation, cacheKey) { // CHANGE
        if (cacheKey) { const previous = await existing(session, cacheKey); check(session); if (previous) { await client.publish(previous.id, previous.capability, previous.bootstrapMessage); return view(previous); } } // NEW
        const duration = Math.min(7 * 86400000, invitation.expiresAt - now()); if (duration < 1000) throw Error('Invitation expired. Create a new invitation.'); // NEW
        const remote = await client.create(invitation.kind, invitation.kind === 'community-public' ? undefined : duration), keys = await p.keyPair('ECDH'), bootstrap = crypto.randomBytes(32); // NEW
        const value = { ...remote, keys, capability: remote.owner, role: 'owner', identityId: session.identityId, invitation, label: invitation.label || invitation.entry?.genesis?.payload?.data?.name || 'Trellis project', phase: 'waiting', cursor: 0, requests: {}, bootstrapKey: p.b64(bootstrap), ...(cacheKey ? { cacheKey } : {}) }; // CHANGE
        const sharedInvitation = invitation.entry ? { ...invitation, label: value.label, entry: { id: invitation.entry.id, genesisHash: invitation.entry.genesisHash } } : invitation; // NEW: unadmitted link holders cannot read the community's original garden roster.
        const envelope = await p.seal(sharedInvitation, bootstrap, remote.id + ':invitation'); bootstrap.fill(0); // CHANGE
        value.bootstrapMessage = { id: 'invitation', envelope: { exchangeKey: keys.publicKey, ...envelope } }; value.link = exchange.link({ ...remote, bootstrapKey: value.bootstrapKey }, client.baseUrl, keys.publicKey, 'approve'); // NEW
        check(session); await save(value); await client.publish(value.id, value.capability, value.bootstrapMessage); check(session); return view(value); // NEW
    } // NEW
    async function openLink(link) { // NEW
        if (!client) throw Error('The connection service is unavailable.'); const parsed = exchange.parseLink(link, client.baseUrl); // NEW
        if (!['project-invitation', 'community-invitation', 'community-public'].includes(parsed.kind) || typeof parsed.bootstrapKey !== 'string') throw Error('This is not an invitation link.'); // NEW
        const incoming = await client.read(parsed.id, parsed.capability), message = incoming.messages.find(message => message.id === 'invitation'); if (!message || p.canonical(message.envelope.exchangeKey) !== p.canonical(parsed.exchangeKey)) throw Error('The invitation is still arriving. Retry shortly.'); // NEW
        const key = p.un64(parsed.bootstrapKey); let invitation; try { invitation = await p.open(message.envelope, key, parsed.id + ':invitation'); } finally { key.fill(0); } // NEW
        if (invitation.kind !== parsed.kind || invitation.expiresAt <= now()) throw Error('Invitation expired or has a different type.'); // NEW
        if (invitation.kind === 'project-invitation') { const info = parseGardenInvitation(invitation.block); return { parsed, invitation, label: info.label || 'Garden project', email: info.email }; } // NEW
        if (!/^[A-Za-z0-9_-]{1,160}$/.test(invitation.entry?.id || '') || !/^[a-f0-9]{64}$/.test(invitation.entry?.genesisHash || '') || typeof invitation.label !== 'string' || invitation.label.length > 120) throw Error('Invalid community invitation anchor.'); // CHANGE
        return { parsed, invitation, label: invitation.label }; // CHANGE
    } // NEW
    async function identityProof(session) { const proof = await identities.publicAuthority(); check(session); return proof; } // CHANGE
    /** Mailboxes contain both directions and, for public links, unrelated requesters. Invalid messages cannot block later valid requests. */ // NEW
    async function incomingContent(value, message) { // NEW
        try { // NEW
            const peer = message.envelope?.exchangeKey; // NEW
            if (!peer || p.canonical(peer) === p.canonical(value.keys.publicKey)) return null; // NEW
            if (value.role === 'recipient' && (p.canonical(peer) !== p.canonical(value.peer) || !message.id.startsWith('result-' + value.request.payload.id + '-'))) return null; // NEW
            const content = await exchange.open(message.envelope, value.keys.privateKey, peer, value.id + ':' + message.id); // NEW
            if (value.role === 'owner') { // NEW
                if (content.type !== 'request' || message.id !== 'request-' + content.request?.payload?.id) return null; // NEW
                return { content, peer, verified: verifyInvitationRequester(content.request, value.id) }; // NEW
            } // NEW
            if (content.type !== 'result' || content.requestId !== value.request.payload.id || !['pending', 'admitted', 'approved', 'denied', 'rejected', 'conflict'].includes(content.state)) return null; // NEW
            return { content, peer }; // NEW
        } catch (_) { return null; } // NEW: unauthenticated mailbox traffic has no domain effect.
    } // NEW
    async function pollValue(value, session) { // NEW
        if (value.identityId !== session.identityId) throw Error('This invitation belongs to another identity.'); // NEW
        if (value.phase === 'revoked') return view(value); // NEW
        if (value.kind === 'community-directory') return directory.poll(value, session);
        if (value.role === 'owner') await client.publish(value.id, value.capability, value.bootstrapMessage); // NEW
        else await publish(value, value.peer, 'request-' + value.request.payload.id, { type: 'request', request: value.request }); // NEW
        const incoming = await client.read(value.id, value.capability, value.cursor || 0); check(session); // NEW
        for (const message of incoming.messages) { // NEW
            if (message.id === 'invitation') { value.cursor = message.sequence; continue; } // NEW
            const decoded = await incomingContent(value, message); check(session); // CHANGE
            if (!decoded) { value.cursor = message.sequence; await save(value); continue; } // NEW
            const { peer, content, verified } = decoded; // NEW
            if (value.role === 'owner') { // NEW
                if (content.type !== 'request') throw Error('Unexpected invitation message.'); // NEW
                const id = content.request.payload.id, previous = value.requests[id]; // CHANGE
                if (previous && (canonical(previous.request) !== canonical(content.request) || p.canonical(previous.peer) !== p.canonical(peer))) { value.cursor = message.sequence; await save(value); continue; } // CHANGE
                if (!previous && Object.keys(value.requests).length >= 512) throw Error('This invitation has reached its request capacity. Create a new invitation.'); // NEW
                value.requests[id] ||= { id, ...verified, request: content.request, peer, state: 'waiting', receivedAt: now() }; // NEW
            } else { // NEW
                if (content.type !== 'result' || content.requestId !== value.request.payload.id) throw Error('Invitation result belongs to another request.'); // NEW
                if (content.state === 'admitted') { if (content.entry?.id !== value.invitation.entry.id || content.entry.genesisHash !== value.invitation.entry.genesisHash || digest(canonical(content.entry.genesis)) !== value.invitation.entry.genesisHash) throw Error('Community enrollment changed its original trust anchor.'); value.invitation.entry = content.entry; } // NEW
                value.phase = content.state; // NEW
            } // NEW
            value.cursor = message.sequence; await save(value); // NEW
        } // NEW
        value.cursor = incoming.cursor; // NEW
        if (value.role === 'owner') { // NEW
            if (value.kind === 'community-public') for (const [id, item] of Object.entries(value.requests)) if (['admitted', 'denied'].includes(item.state) && (item.finishedAt || item.receivedAt) < now() - 7 * 86400000) { delete value.requests[id]; for (const key of Object.keys(value.outgoing || {})) if (key.startsWith('result-' + id + '-')) delete value.outgoing[key]; } // NEW: durable directory receipts outlive disposable delivery state on long-lived public links.
            for (const item of Object.values(value.requests)) { // NEW
                if (value.kind !== 'project-invitation' && !['admitted', 'denied'].includes(item.state)) { // NEW
                    const result = await communities.deliverMembershipRequest({ communityId: value.invitation.entry.id, request: item.request.payload.membershipRequest, at: item.receivedAt }); check(session); item.state = result.state; // NEW
                } else if (value.kind === 'project-invitation' && item.approvalId) { const result = await projectApprovalStatus(value.invitation, item.approvalId, item.approverWindowId); check(session); if (result?.status === 'applied') item.state = 'approved'; else if (['rejected', 'conflict'].includes(result?.status)) item.state = result.status; } // CHANGE
                if (['admitted', 'denied', 'approved', 'rejected', 'conflict'].includes(item.state)) item.finishedAt ||= now(); // NEW
                if (item.state !== 'waiting') await publish(value, item.peer, 'result-' + item.id + '-' + item.state, { type: 'result', requestId: item.id, state: item.state, ...(item.state === 'admitted' ? { entry: value.invitation.entry } : {}) }); // CHANGE
            } // NEW
            await save(value); // NEW
        } else if (value.kind === 'project-invitation') { // NEW
            const joined = await joins.resume({ id: value.joinId, identityId: session.identityId, generation: session.generation }); check(session); // NEW
            if (['ready', 'complete'].includes(joined.state)) { value.phase = joined.state; await save(value); } // NEW
        } else if (value.phase === 'admitted') { const result = await communities.installMembership({ entry: value.invitation.entry }); check(session); if (result.state === 'joined') value.phase = 'joined'; await save(value); } // CHANGE: retain durable admission while delayed directory proofs arrive and retry installation under the original exchange.
        return view(value); // NEW
    } // NEW
    return { // NEW
        stop: options => { directory.stop(); return work.stop(options, () => client?.stop()); },
        reviewCommunity: input => run(async () => directory.preview(input.link, await own())),
        joinCommunity: input => run(async () => directory.accept(input, await own())), // NEW
        classify: input => { if (communityLinkId(input.link)) return { kind: 'community-directory' }; if (!client) throw Error('The connection service is unavailable.'); const parsed = exchange.parseLink(input.link, client.baseUrl); return { kind: parsed.kind, direction: parsed.direction }; }, // NEW
        preview: input => run(async () => { const value = await openLink(input.link); work.assertActive(); return { kind: value.invitation.kind, label: value.label, email: value.email || '', expiresAt: value.invitation.expiresAt }; }), // CHANGE
        createProject: (input, callerId) => run(async () => { const session = await own(), block = await readProjectInvitation(callerId, input, session); check(session); const info = parseGardenInvitation(block); return create(session, { version: 1, kind: 'project-invitation', block, shareId: info.shareId, diagramId: info.diagramId, label: info.label, expiresAt: Math.min(info.expiresAt, now() + 7 * 86400000) }, digest(canonical([info.shareId, info.inviteId, info.email, info.code || info.deviceSetup, info.membershipVersion, info.expiresAt, info.coordinatorPublicKey]))); }), // CHANGE
        createCommunity: input => run(async () => { const session = await own(), result = await communities.membership({ communityId: input.communityId, operation: input.public ? 'public' : 'invite' }); check(session); return create(session, result.invitation, input.public ? digest(canonical(['community-public', result.invitation.entry.id, result.invitation.entry.genesisHash])) : null); }), // CHANGE
        // NEW: the renderer cannot choose a sender, supply an arbitrary URL or read the owner capability.
        reviewMail: (id, callerId, expected, hash) => run(async () => {
            const session = await own(), value = await load(id);
            check(expected);
            if (value.identityId !== session.identityId || value.role !== 'owner' || value.phase === 'revoked')
                throw Error('Only the current invitation owner can send email.');
            const invite = value.invitation;
            let to = '';
            if (invite.kind === 'project-invitation') {
                const saved = parseGardenInvitation(invite.block);
                const block = await readProjectInvitation(callerId, { shareId: saved.shareId, inviteId: saved.inviteId, code: saved.code }, session);
                const active = parseGardenInvitation(block);
                for (const field of ['shareId', 'diagramId', 'inviteId', 'email', 'code', 'expiresAt', 'membershipVersion', 'coordinatorPublicKey'])
                    if (active[field] !== saved[field]) throw Error('The project invitation changed. Prepare a new link.');
                to = active.email;
            } else {
                const publicLink = invite.kind === 'community-public';
                const result = await communities.membership({ communityId: invite.entry.id, operation: publicLink ? 'public' : 'review-mail',
                    invitationId: invite.invitationId, genesisHash: invite.entry.genesisHash });
                if (!result.ok || publicLink && result.invitation.entry.genesisHash !== invite.entry.genesisHash)
                    throw Error('The community invitation changed.');
            }
            check(session);
            const permission = hash ? await permit(client.baseUrl, value.id, value.owner, { action: 'authorize', binding: hash }) : {};
            check(session);
            return { link: value.link, kind: invite.kind, to, token: permission.token };
        }),
        describe: input => run(async () => { const session = await own(), value = await load(input.id); if (value.identityId !== session.identityId) throw Error('This invitation belongs to another identity.'); return view(value); }), // NEW
        accept: input => run(async () => { // NEW
            const session = await own(), opened = await openLink(input.link); check(session); // NEW
            let previous; try { previous = await load(opened.parsed.id); } catch (error) { if (error.code !== 'ENOENT') throw error; } // NEW
            if (previous) { if (previous.identityId !== session.identityId || previous.role !== 'recipient') throw Error('This invitation is already associated with another identity on this computer.'); return pollValue(previous, session); } // NEW
            const value = { ...opened.parsed, invitation: opened.invitation, identityId: session.identityId, keys: await p.keyPair('ECDH'), peer: opened.parsed.exchangeKey, role: 'recipient', label: opened.label, phase: 'waiting', cursor: 0 }; // NEW
            const proof = await identityProof(session), daemon = await identities.transport(session.identityId), request = { version: 1, id: crypto.randomUUID(), kind: 'invitation-request', exchangeId: value.id, identityProof: proof }; // NEW
            if (value.kind === 'project-invitation') { const result = await joins.start({ identityId: session.identityId, generation: session.generation, text: value.invitation.block, displayName: session.username }); check(session); value.joinId = result.id; request.reply = result.reply; } // NEW
            else request.membershipRequest = await communities.createMembershipRequest({ invitation: value.invitation }); // NEW
            value.request = await daemon.communities.sign(request); check(session); await save(value); await publish(value, value.peer, 'request-' + value.request.payload.id, { type: 'request', request: value.request }); return view(value); // NEW
        }), // NEW
        poll: input => run(async () => { const session = await own(), value = await load(input.id); return pollValue(value, session); }), // NEW
        approve: (input, callerId) => run(async () => { // NEW
            const session = await own(), value = await load(input.id), item = value.requests?.[input.requestId]; // NEW
            if (value.role !== 'owner' || value.identityId !== session.identityId || value.kind !== 'project-invitation' || !item) throw Error('Review an invitation request before approving it.'); // NEW
            verifyInvitationRequester(item.request, value.id); if (value.boundIdentity && value.boundIdentity !== item.identityId) throw Error('This invitation was already approved for another identity.'); // NEW
            value.boundIdentity = item.identityId; await save(value); // NEW
            const result = await approveProject(callerId, value.invitation, item.request.payload.reply, item.approvalId || 'invite-' + item.id, item.request); check(session); // CHANGE
            item.approvalId = result.requestId || 'invite-' + item.id; item.approverWindowId = callerId; item.state = result.status === 'applied' ? 'approved' : 'pending'; await save(value); return pollValue(value, session); // CHANGE
        }), // NEW
        pollAll: () => run(async () => { // NEW
            const session = await own(), result = []; await fs.mkdir(root, { recursive: true, mode: 0o700 }); // NEW
            for (const name of await fs.readdir(root)) if (/^[A-Za-z0-9_-]+\.json$/.test(name)) { try { const value = await load(name.slice(0, -5)); if (value.identityId === session.identityId && !['complete', 'joined', 'revoked'].includes(value.phase)) result.push(await pollValue(value, session)); } catch (_) { check(session); } } // NEW: one unavailable exchange cannot stop other identity-bound work.
            return { exchanges: result }; // NEW
        }), // NEW
        list: () => run(async () => { const session = await own(), result = []; await fs.mkdir(root, { recursive: true, mode: 0o700 }); for (const name of await fs.readdir(root)) if (/^[A-Za-z0-9_-]+\.json$/.test(name)) { try { const value = await load(name.slice(0, -5)); if (value.identityId === session.identityId) result.push(view(value)); } catch (error) { if (!/expired/.test(error.message)) throw error; } } check(session); return { exchanges: result }; }), // NEW
        revoke: input => run(async () => { // CHANGE
            const session = await own(), value = await load(input.id); if (value.identityId !== session.identityId || value.role !== 'owner') throw Error('Only the invitation owner may revoke this link.'); // CHANGE
            if (value.invitation.invitationId) { await communities.membership({ communityId: value.invitation.entry.id, operation: 'revoke', invitationId: value.invitation.invitationId }); check(session); } // NEW: durable admission must reject a request already copied out of the revoked mailbox.
            await client.revoke(value.id, value.owner); check(session); value.phase = 'revoked'; await save(value); return view(value); // CHANGE
        }), // CHANGE
    }; // NEW
} // NEW
