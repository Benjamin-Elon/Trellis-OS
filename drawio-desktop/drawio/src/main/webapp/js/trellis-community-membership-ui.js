/** Community admission controls use accepted membership operations, independently of project access. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; }; // NEW
    function field(legend, choices, selected) { const label = node('label', legend), control = node('select'); for (const [value, text] of choices) { const option = node('option', text); option.value = value; control.append(option); } control.value = selected; label.append(control); return { label, control }; } // NEW
    function create(communityId) { // NEW
        const host = node('fieldset'), status = node('p'), body = node('div'); host.append(node('legend', 'Community membership'), body, status); status.setAttribute('role', 'status'); // NEW
        let generation = 0, busy = false, expired = false; host.classList.add('trellis-surfaces'); host.dataset.trellisSurface = 'section'; // CHANGE
        root.TrellisConnections.watchIdentity(host, () => { expired = true; ++generation; body.replaceChildren(); status.textContent = 'Your identity changed. Reopen community membership.'; }); // NEW
        async function act(operation, input = {}) { // NEW
            if (busy || expired) return; busy = true; const current = generation; // CHANGE
            try { const result = ['invite', 'public'].includes(operation) ? await root.trellisInvitations.createCommunity({ communityId, public: operation === 'public' }) : await root.trellisGardenCommunities.membership({ communityId, operation, ...input }); if (!host.isConnected || current !== generation) return; if (result.link) { root.TrellisInvitations.showLink(result, host); } else await load(); } catch (error) { if (host.isConnected) status.textContent = error.message; } finally { busy = false; } // NEW
        } // NEW
        function button(text, operation, input, tooltip) { const control = node('button', text); control.type = 'button'; if (tooltip) control.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(control, ['remove', 'leave', 'decide'].includes(operation) && !input?.approved ? 'danger' : ['policy', 'decide', 'reinstate'].includes(operation) ? 'add' : 'open'); control.addEventListener('click', () => void act(operation, typeof input === 'function' ? input() : input)); return control; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        async function load() { // NEW
            if (expired) return; const token = ++generation; // CHANGE
            try { const value = await root.trellisGardenCommunities.membership({ communityId, operation: 'status' }); if (!host.isConnected || token !== generation) return; body.replaceChildren(); // NEW
                if (value.administrator) { // NEW
                    const admission = field('Joining ', [['approval', 'Invitation and approval'], ['request', 'Anyone may request approval'], ['invitation', 'Invitation admits immediately'], ['open', 'Anyone with the public link may join']], value.policy.admission), inviters = field('Who can invite ', [['administrators', 'Administrators only'], ['members', 'All current members']], value.policy.inviters); // CHANGE
                    body.append(admission.label, inviters.label, node('p', 'Community membership does not grant project access. Automatic admission allows a forwarded invitation to admit its first recipient.'), button('Save admission policy', 'policy', () => ({ policy: { admission: admission.control.value, inviters: inviters.control.value } }), "Save who can invite members and how new community members are admitted.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
                if (value.canInvite) body.append(button('Invite a member', 'invite', undefined, "Create a membership invitation for this community.")); if (value.administrator && value.policy.admission === 'open') body.append(button('Share public joining link', 'public', undefined, "Create a public joining link for this community.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                if (value.administrator) { // NEW: public discovery requires an explicit accepted opt-in.
                    const preview = node('fieldset'); preview.append(node('legend', 'Public discovery'), node('strong', value.publicTitle), node('p', value.publicDescription || ''), node('p', 'The public directory shows this name, description, city and joining policy. Member lists and project access stay private.'));
                    preview.append(button(value.publicPreview?.listed ? 'Remove public community listing' : 'List community publicly', 'publication', { listed: !value.publicPreview?.listed, entry: {} }, value.publicPreview?.listed ? 'Withdraw this community’s public directory listing.' : 'Publish this community in the public directory.')); body.append(preview); // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
                for (const offer of value.publicOffers || []) { // NEW: each publisher reviews their own public offer text separately.
                    const preview = node('fieldset'), title = node('input'), description = node('textarea'); preview.append(node('legend', 'Public Exchange preview'));
                    title.value = offer.publication?.title || offer.title; title.maxLength = 120; title.setAttribute('aria-label', 'Public offer title');
                    description.value = offer.publication?.description || ''; description.maxLength = 1000; description.setAttribute('aria-label', 'Public offer description');
                    preview.append(title, description, node('p', 'Share only the details you want people outside this community to see. This preview grants no membership or agreement.'), button(offer.publication?.listed ? 'Withdraw public offer' : 'Publish offer preview', 'publication', () => ({ offerId: offer.id, listed: !offer.publication?.listed, entry: { title: title.value, description: description.value } }), offer.publication?.listed ? 'Withdraw this offer’s public preview.' : 'Publish this offer preview using the details above.')); body.append(preview); // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
                for (const request of value.requests) { const row = node('p', request.name + ' · Identity ' + request.identityId + ' · Root ' + request.genesisHash + ' requests membership. '); row.append(button('Approve', 'decide', { requestId: request.id, approved: true }, 'Approve community membership for ' + request.name + '. Membership does not grant project access.'), button('Deny', 'decide', { requestId: request.id, approved: false }, 'Deny the community membership request from ' + request.name + '.')); body.append(row); } // NEW // CHANGE: P2 tooltip scope and prerequisites.
                for (const member of value.members) { const row = node('p', member.name + ' · Identity ' + member.identityId + (member.administrator ? ' · Administrator' : '')); if (value.administrator) row.append(button('Remove from community', 'remove', { identityId: member.identityId }, 'Remove ' + member.name + ' from this community.')); body.append(row); } // NEW // CHANGE: P2 tooltip scope and prerequisites.
                if (value.administrator) for (const identityId of value.removed) { const row = node('p', identityId + ' · Removed'); row.append(button('Reinstate', 'reinstate', { identityId }, 'Reinstate ' + identityId + ' in this community.')); body.append(row); } // NEW // CHANGE: P2 tooltip scope and prerequisites.
                body.append(button('Leave community', 'leave', undefined, "Leave this community.")); status.textContent = ''; root.TrellisUI?.decorate?.(host); // NEW // CHANGE: P2 tooltip scope and prerequisites.
            } catch (error) { if (host.isConnected && token === generation) status.textContent = error.message; } // NEW
        } // NEW
        queueMicrotask(() => void load()); return host; // NEW
    } // NEW
    root.TrellisCommunityMembership = Object.freeze({ create }); // NEW
})(window); // NEW
