/** Store one protected Gmail connection per identity and send only reviewed, authorized invitations. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { randomUUID } from 'node:crypto'; // NEW
import { readJson } from './trellis-input-policy.js'; // NEW
import { parseGardenInvitation, maxInvitationBytes } from './trellis-garden-join-service.js'; // NEW
import { encodeBlock } from './trellis-share-protocol.js'; // NEW
import { isMailAddress } from './trellis-gmail.js'; // NEW

const attachment = 'Garden invitation.trellis-invite'; // NEW
const subject = 'Trellis garden project invite'; // NEW

/** Compose from the accepted project invitation and the verified Gmail account. */ // NEW
function compose(block, from, releasesUrl) { // NEW
    const invite = parseGardenInvitation(block); // NEW
    if (!isMailAddress(invite.email)) throw new Error('The saved invitation needs a valid recipient email address.'); // NEW
    const attachedBlock = encodeBlock('INVITE', { ...invite, senderEmail: from }); // NEW
    const body = [ // NEW
        'You have been invited to collaborate on a Trellis garden project.', '', // NEW
        'Open the attached Trellis invitation file. If your mail app downloads it, open the downloaded file or choose Open invitation file in the Trellis Join guide.', '', // NEW
        'If you need Trellis, install the newest version and then reopen this attachment:', releasesUrl, '', // NEW
        'In Trellis, review the invitation, sign in to your Trellis identity, and request to join. Send the prepared device-approval reply and wait for the project admin to approve this computer.', '', // NEW
        'If you cannot open the attachment, choose Join a garden project in Trellis and paste the complete email below, including the invitation block.', '', attachedBlock // NEW
    ].join('\n'); // NEW
    if (Buffer.byteLength(body) > maxInvitationBytes) throw new Error('The invitation is too large to send with Gmail. Use Copy Invitation.'); // NEW
    return { from, to: invite.email, subject, body, attachment, block: attachedBlock }; // NEW
} // NEW

export function createInviteMail({ identities, gmail, clientId, protect, unprotect, requireProtection, currentProject, readSavedInvite, releasesUrl }) { // NEW
    const previews = new Map(), operations = new Map(), reconnect = new Set(); // NEW
    const enabled = !!gmail; // NEW

    function connectionPath(session) { return path.join(identities.identityRoot(session.identityId), 'gmail.json'); } // NEW
    function checkSession(session) { // NEW
        const active = identities.session(); // NEW
        if (active?.identityId !== session.identityId || active.generation !== session.generation) throw new Error('Your Trellis identity changed. Review the invitation again.'); // NEW
    } // NEW
    async function capture(generation) { // NEW
        const session = identities.session(); // NEW
        if (!enabled || !session || session.generation !== generation) throw new Error('Sign in to your Trellis identity and reopen invitation delivery.'); // NEW
        await identities.requireSession(); checkSession(session); // NEW
        return session; // NEW
    } // NEW
    async function readConnection(session) { // NEW
        try { // NEW
            const envelope = await readJson(connectionPath(session), 32768); // NEW
            const saved = JSON.parse(await unprotect(envelope.encrypted)); // NEW
            if (saved.identityId !== session.identityId || !saved.id || !saved.refreshToken || !isMailAddress(saved.email)) throw new Error(); // NEW
            return saved; // NEW
        } catch (error) { // NEW
            if (error.code === 'ENOENT') return null; // NEW
            throw new Error('The saved Gmail connection could not be unlocked. Reconnect or disconnect Gmail.'); // NEW
        } // NEW
    } // NEW
    async function saveConnection(session, connection, signal) { // NEW
        const destination = connectionPath(session), temporary = destination + '.' + randomUUID() + '.tmp'; // NEW
        const encrypted = await protect(JSON.stringify(connection)); // NEW
        try { // NEW
            await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 }); // NEW
            await fs.writeFile(temporary, JSON.stringify({ encrypted }), { flag: 'wx', mode: 0o600, flush: true }); // NEW
            checkSession(session); signal.throwIfAborted(); // NEW
            await fs.rename(temporary, destination); // NEW
        } finally { await fs.rm(temporary, { force: true }).catch(() => {}); } // NEW
    } // NEW
    /** Serialize sends and connection changes for the same identity without blocking other identities. */ // NEW
    async function exclusive(session, owner, action) { // NEW
        const key = session.identityId; // NEW
        if (operations.has(key)) throw new Error('Gmail is already processing a request. Wait for it to finish.'); // NEW
        const controller = new AbortController(); // NEW
        operations.set(key, { owner, controller }); // NEW
        try { return await action(controller.signal); } finally { operations.delete(key); } // NEW
    } // NEW
    async function status() { // NEW
        if (!enabled) return { enabled, state: 'unavailable' }; // NEW
        const session = identities.session(); // NEW
        if (!session) return { enabled, state: 'locked' }; // NEW
        const generation = session.generation; // NEW
        try { requireProtection(); } catch (_) { return { enabled, generation, state: 'unavailable' }; } // NEW
        let connection; // NEW
        try { connection = await readConnection(session); } catch (_) { checkSession(session); return { enabled, generation, state: 'reconnect' }; } // NEW
        checkSession(session); // NEW
        if (!connection) return { enabled, generation, state: 'disconnected' }; // NEW
        return { enabled, generation, state: connection.clientId !== clientId || reconnect.has(connection.id) ? 'reconnect' : 'connected', email: connection.email }; // NEW
    } // NEW
    async function connect(owner, input) { // CHANGE
        const { generation } = input; // NEW
        const session = await capture(generation), project = currentProject(owner); // CHANGE
        requireProtection(); // NEW
        return exclusive(session, owner, async signal => { // NEW
            await verifyInvitation(owner, input, session, project, signal); // NEW: only an eligible saved invitation can open Gmail consent.
            const account = await gmail.connect(signal); // NEW
            await identities.requireSession(); // CHANGE
            await verifyInvitation(owner, input, session, project, signal); // NEW: consent may outlive an invitation or a project change.
            const previous = await readConnection(session).catch(() => null); // NEW
            const connection = { ...account, clientId, identityId: session.identityId, id: randomUUID() }; // NEW
            await saveConnection(session, connection, signal); // NEW
            reconnect.delete(previous?.id); // NEW
            checkSession(session); signal.throwIfAborted(); // NEW
            return { enabled, generation, state: 'connected', email: account.email }; // NEW
        }); // NEW
    } // NEW
    async function disconnect(owner, { generation }) { // NEW
        const session = await capture(generation); // NEW
        return exclusive(session, owner, async () => { // NEW
            const connection = await readConnection(session).catch(() => null); // NEW
            checkSession(session); // NEW
            await fs.rm(connectionPath(session), { force: true }); // NEW
            reconnect.delete(connection?.id); // NEW
            const revoked = connection ? await gmail.revoke(connection.refreshToken) : false; // NEW
            checkSession(session); // NEW
            return { enabled, generation, state: 'disconnected', revoked }; // NEW
        }); // NEW
    } // NEW
    function checkProject(owner, project) { // NEW
        if (!project || currentProject(owner) !== project) throw new Error('The active garden project changed. Review the invitation again.'); // NEW
    } // NEW
    /** Read the saved block under the same project and identity on both sides of asynchronous work. */ // NEW
    async function verifyInvitation(owner, { shareId, inviteId, code }, session, project, signal) { // NEW
        checkSession(session); checkProject(owner, project); signal.throwIfAborted(); // NEW
        if (typeof code !== 'string' || !code || code.length > 256) throw new Error('A saved invitation code is required.'); // NEW
        const block = await readSavedInvite(owner, { shareId, inviteId, code }, session); // NEW
        checkSession(session); checkProject(owner, project); signal.throwIfAborted(); // NEW
        return block; // NEW
    } // NEW
    async function prepare(owner, { generation, shareId, inviteId, code }) { // NEW
        const session = await capture(generation), project = currentProject(owner); // NEW
        requireProtection(); // CHANGE
        return exclusive(session, owner, async signal => { // NEW
            const invite = { shareId, inviteId, code }; // NEW
            const block = await verifyInvitation(owner, invite, session, project, signal); // CHANGE
            const connection = await readConnection(session).catch(() => null); // CHANGE: a locked or damaged connection can still be reauthorized.
            checkSession(session); checkProject(owner, project); signal.throwIfAborted(); // NEW
            if (!connection || connection.clientId !== clientId || reconnect.has(connection.id)) return null; // NEW: authorize the invitation even before Gmail is connected.
            const message = compose(block, connection.email, releasesUrl), id = randomUUID(); // NEW
            previews.set(owner, { id, project, invite, connectionId: connection.id, generation, message }); // NEW
            const { block: _attachmentContents, ...review } = message; // NEW
            return { id, ...review }; // NEW
        }); // NEW
    } // NEW
    async function send(owner, { generation, id }) { // NEW
        const session = await capture(generation); // NEW
        const preview = previews.get(owner); // NEW
        if (!preview || preview.generation !== generation || preview.id !== id) throw new Error('Review the invitation before sending it.'); // NEW
        return exclusive(session, owner, async signal => { // NEW
            checkProject(owner, preview.project); requireProtection(); // NEW
            const connection = await readConnection(session); // NEW
            if (!connection || connection.id !== preview.connectionId || reconnect.has(connection.id)) throw new Error('The Gmail connection changed. Review the invitation again.'); // NEW
            let token; // NEW
            try { token = await gmail.refresh(connection.refreshToken, signal); } catch (error) { // NEW
                if (error.code !== 'GMAIL_RECONNECT') throw error; // NEW
                reconnect.add(connection.id); return { state: 'reconnect' }; // NEW
            } // NEW
            await identities.requireSession(); checkSession(session); signal.throwIfAborted(); // NEW: revalidate the active identity after the provider round trip.
            const invite = parseGardenInvitation(await verifyInvitation(owner, preview.invite, session, preview.project, signal)); // CHANGE
            const reviewed = parseGardenInvitation(preview.message.block); // NEW
            if (invite.email !== reviewed.email || invite.code !== reviewed.code || invite.expiresAt !== reviewed.expiresAt || invite.membershipVersion !== reviewed.membershipVersion) throw new Error('The saved invitation changed. Review it again before sending.'); // NEW
            checkSession(session); checkProject(owner, preview.project); signal.throwIfAborted(); // NEW
            if (previews.get(owner) !== preview) throw new Error('Review the current invitation before sending it.'); // NEW
            const result = await gmail.send(token, preview.message); // NEW
            if (result.state === 'reconnect') reconnect.add(connection.id); // NEW
            if (previews.get(owner) === preview) previews.delete(owner); // NEW: an uncertain or accepted send requires a fresh review before sending again.
            return result; // NEW
        }); // NEW
    } // NEW
    /** Forget a closed delivery view and abort any operation that has not submitted mail. */ // NEW
    function clear(owner) { // NEW
        if (owner === undefined) previews.clear(); else previews.delete(owner); // NEW
        for (const operation of operations.values()) if (owner === undefined || operation.owner === owner) operation.controller.abort(new Error('Gmail operation canceled.')); // NEW
    } // NEW
    identities.onChange(() => clear()); // NEW
    return { status, connect, disconnect, prepare, send, clear }; // NEW
} // NEW
