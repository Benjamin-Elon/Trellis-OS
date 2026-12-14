/** A hosted worker can serve exactly its enrolled directory while elected and covered. */ // NEW
import crypto from 'node:crypto';
import path from 'node:path';
import { createMobileGateway } from './trellis-mobile-gateway.js';
import { verifyHosting, hostingCoverage } from './trellis-hosting-policy.js';
import { canonical, digest } from './trellis-share-protocol.js';

export function hostedMobileGateway({ runtime, enrollment, operator, root, baseUrl, now, onError, allowLoopback = false }) {
    const { entry, scope } = enrollment;
    const identityId = digest(canonical(scope));
    const worker = verifyHosting(enrollment.hosting, scope);
    const key = new Uint8Array(crypto.hkdfSync('sha256', operator.privateKey, identityId, 'trellis-hosted-mobile-v1', 32));
    const protocol = globalThis.TrellisIdentityProtocol;
    const current = (operation, input = {}) => runtime.communities.current({ entry, operation, ...input });

    async function refresh() {
        const context = await current('memberContext');
        const hosting = context.state.coordination?.hosting;
        const accepted = hosting && verifyHosting(hosting, scope);
        if (!accepted || accepted.operatorPublicKey !== operator.publicKey || accepted.deviceId !== worker.deviceId ||
            accepted.publicKey !== worker.publicKey || !hostingCoverage(hosting, now()).accepting ||
            context.coordinator.deviceId !== worker.deviceId || context.coordinator.publicKey !== worker.publicKey || !context.owner)
            return null;
        return { ...context, name: context.state.community.name, entry, daemon: runtime, refresh,
            inquire: inquiry => current('offerInquiry', { inquiry }), // NEW
            commit: (intent, inquiryId) => current('memberCommit', { intent, inquiryId }), admit: request => current('memberAdmission', { request }) }; // CHANGE
    }
    return createMobileGateway({
        baseUrl, allowLoopback, directory: path.join(root, 'mobile-gateway'), onError,
        identities: { session: () => ({ identityId }) },
        communities: { async memberContexts() { const context = await refresh(); return context ? [context] : []; } },
        protect: text => protocol.seal({ text }, key, identityId),
        unprotect: async value => (await protocol.open(value, key, identityId)).text
    });
}
