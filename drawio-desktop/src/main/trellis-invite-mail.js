/** CHANGE: native-only review snapshots. The renderer submits an operation ID, never a message or capability. */
import crypto from 'node:crypto';
import { address, binding, invitationMessage, post } from './trellis-mail-protocol.js';

export function createInviteMail({ identities, baseUrl, reviewMail, allowLoopback = false }) {
    const reviews = new Map();
    const origin = baseUrl && globalThis.TrellisExchangeProtocol.origin(baseUrl, allowLoopback);
    function assertOwner(session) {
        const current = identities.session();
        if (!session || current?.identityId !== session.identityId || current.generation !== session.generation)
            throw Error('Your identity changed. Reopen the invitation.');
    }
    async function call(session, action, input = {}, beforeSend = () => {}) {
        if (!origin) throw Error('Invitation email is unavailable. Use the link or QR code.');
        assertOwner(session);
        await identities.requireReadySession();
        const identityProof = await identities.publicAuthority();
        const transport = await identities.transport(session.identityId);
        assertOwner(session);
        const record = await transport.communities.sign({ kind: 'invitation-mail', version: 1, at: Date.now(), action, input, identityProof });
        assertOwner(session);
        beforeSend();
        const result = await post(origin + '/v1/mail/request', record);
        assertOwner(session);
        return result;
    }
    function clear(owner, input) {
        for (const [id, item] of reviews) if ((owner == null || owner === item.owner) && (!input?.operationId || input.operationId === id))
            reviews.delete(id);
    }
    async function prepare(owner, { id, to, version, session }) {
        assertOwner(session);
        const sender = await call(session, 'status');
        if (!sender.email || version !== sender.version || sender.paused) throw Error('Check your verified email and review again.');
        const invite = await reviewMail(id, owner, session);
        assertOwner(session);
        const { link, kind } = invite;
        const message = invitationMessage({ from: sender.from, replyTo: sender.email, to: invite.to || to, link, kind });
        const operationId = crypto.randomUUID();
        for (const [key, item] of reviews) if (item.until < Date.now()) reviews.delete(key);
        if (reviews.size >= 128) throw Error('Close unused invitation reviews before continuing.');
        reviews.set(operationId, { owner, session, id, until: Date.now() + 10 * 60000,
            review: { operationId, version, link, kind, message } });
        return { ...message, operationId };
    }
    async function send(owner, { operationId }) {
        const item = reviews.get(operationId);
        function valid() {
            if (!item || item.owner !== owner || item !== reviews.get(operationId) || item.until <= Date.now())
                throw Error('Review this invitation again.');
            assertOwner(item.session);
        }
        valid();
        if (item.pending) throw Error('This delivery is already being processed.');
        item.pending = true;
        try {
            const { session, review, id } = item;
            const proof = await identities.publicAuthority();
            valid();
            const invite = await reviewMail(id, owner, session, binding(proof, review));
            if (invite.link !== review.link || invite.kind !== review.kind || invite.to && invite.to !== review.message.to)
                throw Error('The invitation changed. Review again.');
            const result = await call(session, 'send', { review, token: invite.token }, valid);
            clear(owner, { operationId });
            return result;
        } finally { item.pending = false; }
    }
    return {
        async status() {
            const session = identities.session(), result = await call(session, 'status');
            const { profile } = await identities.getProfile(session);
            assertOwner(session);
            return { ...result, session: { identityId: session.identityId, generation: session.generation }, suggestion: profile?.email || '' };
        },
        begin: (_, { email, session }) => call(session, 'begin', { email: address(email) }),
        confirm: (_, { challengeId, code, session }) => call(session, 'confirm', { challengeId, code }),
        prepare, send, clear
    };
}
