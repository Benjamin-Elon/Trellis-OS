/** NEW: fixed, single-recipient templates shared by native review and hosted delivery. */
import { canonical, digest } from './trellis-share-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-exchange-protocol.js';

export function address(value) {
    if (typeof value !== 'string' || value.length > 254 ||
        !/^[A-Za-z0-9_+%-]+(?:\.[A-Za-z0-9_+%-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(value) ||
        value.split('@')[0].length > 64) throw Error('Enter one valid email address.');
    return value;
}

export const anchor = proof => digest(canonical([proof.identityId, proof.genesisHash]));
export const binding = (proof, review) => digest(canonical(['invitation-mail-v1', anchor(proof), review]));

export function invitationMessage({ from, replyTo, to, link, kind }) {
    const project = kind === 'project-invitation';
    if (!project && !['community-invitation', 'community-public'].includes(kind)) throw Error('Invalid invitation type.');
    const subject = project ? 'Trellis garden project invitation' : 'Trellis community invitation';
    const text = [
        project ? 'You are invited to a garden project in Trellis.' : 'You are invited to a community in Trellis.',
        'Open this link on your computer and continue with your own Trellis identity.',
        link,
        'If you need Trellis, install it from the link and then reopen the invitation.',
        project ? 'The project owner must approve your access.' : 'Community approval may be required. Project access is separate.',
        'Keep this link private. If you weren’t expecting this invitation, you can ignore it.'
    ].join('\n\n');
    return { from: address(from), replyTo: address(replyTo), to: address(to), subject, text };
}

export async function post(url, data, capability) {
    let response;
    try {
        response = await fetch(url, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json', ...(capability ? { Authorization: 'Bearer ' + capability } : {}) },
            body: JSON.stringify(data)
        });
    } catch { throw Error('Delivery service unavailable. Try again shortly.'); }
    const result = await response.json().catch(() => null);
    if (!result || !response.ok) throw Object.assign(Error(result?.error || 'Delivery service unavailable.'), { status: response.status });
    return result;
}

export const permit = (origin, id, capability, input) =>
    post(origin + '/v1/exchanges/' + encodeURIComponent(id) + '/mail', input, capability);
