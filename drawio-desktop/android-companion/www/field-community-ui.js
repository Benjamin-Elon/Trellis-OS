/** Community, message and Exchange screens share the application's navigation and identity boundary. */ // NEW
const wire = globalThis.TrellisMobileCommunity;
export function createCommunityUI({ main, node, button, field, client, account, report, navigate }) { // CHANGE
    let generation = 0, destination = 'communities', search = '', results = null, selected = null, conversation = null, loading = false;
    const run = action => Promise.resolve(action()).catch(report);
    function reset() { ++generation; selected = null; conversation = null; results = null; loading = false; }
    function statusLabel(value) { return ({ queued: 'Saved on this phone · waiting to send', waiting: 'Delivered · waiting for coordinator', pending: 'Waiting for administrator approval', admitted: 'Joined', joined: 'Joined', removed: 'Membership no longer available' })[value] || value; }
    async function refreshCommunity(community) {
        if (community.membershipRequest && !['admitted', 'joined'].includes(community.status)) await client.request(community.listing, 'join', { request: community.membershipRequest }); // NEW: approval can arrive after the original pending receipt.
        await client.request(community.listing, 'context'); await client.request(community.listing, 'inbox');
        await client.poll(); await render(destination);
    }
    async function discover(type, append = false) {
        loading = true; await render(destination); const token = generation; // CHANGE
        try { const value = await client.discovery(type, search, append ? results?.next || '' : ''); if (token !== generation) return; results = append && results ? { ...value, rows: [...results.rows, ...value.rows] } : value; }
        finally { if (token === generation) { loading = false; await render(destination); } }
    }
    function searchBox(type) {
        const row = node('form'), query = field(type === 'community' ? 'Find a community or city' : 'Find seeds, wanted items or CSA', 'search'); query.input.value = search; query.input.maxLength = 160;
        row.className = 'community-search'; row.append(query.wrap, button('Search', () => discover(type)));
        row.addEventListener('submit', event => { event.preventDefault(); search = query.input.value.trim(); void run(() => discover(type)); });
        query.input.addEventListener('input', () => { search = query.input.value; }); return row;
    }
    function listingCard(row, local) {
        const card = node('article'); card.className = 'community-card'; card.append(node('h3', row.title));
        if (row.city) card.append(node('small', row.city + (Number.isFinite(row.distanceKm) ? ' · ' + Math.round(row.distanceKm) + ' km away' : '')));
        card.append(node('p', row.description || row.summary || ''));
        if (row.type === 'community') {
            const existing = local.communities[row.communityId];
            if (existing) card.append(node('small', statusLabel(existing.status)));
            card.append(button(existing ? 'Open community' : 'View community', async () => { selected = existing || { listing: await client.detail(row.id), status: null }; conversation = null; await render('communities'); }));
        } else card.append(node('small', ({ seed: 'Seeds available', wanted: 'Wanted', csa: 'CSA' })[row.type] || row.type));
        return card;
    }
    async function communities(local) {
        main.append(node('h2', 'Communities'));
        if (selected) {
            const current = local.communities[selected.listing.entry.communityId] || selected, row = current.listing.entry;
            main.append(button('Back to communities', () => { selected = null; return render('communities'); }), node('h3', row.title), node('p', row.description), node('small', row.city || ''));
            if (current.status) main.append(node('p', statusLabel(current.status)));
            if (!current.status) {
                const invitationRequired = ['approval', 'invitation'].includes(row.admission);
                main.append(node('p', invitationRequired ? 'This community requires an invitation from a member.' : row.admission === 'open' ? 'Joining gives community access. Project access requires a separate invitation.' : 'An administrator will review your request.'));
                if (!invitationRequired) main.append(button(row.admission === 'open' ? 'Join community' : 'Request to join', async () => { await client.join(current.listing); await render('communities'); }));
            } else main.append(button('Refresh membership and messages', () => refreshCommunity(current)));
            if (current.context?.member) {
                main.append(node('h3', 'Members'));
                for (const person of current.context.members) main.append(node('p', person.name));
                main.append(button('Community messages', async () => { const id = (await wire.conversation(current.context.group)).conversationId; conversation = { communityId: row.communityId, id, participants: null, name: row.title }; return openConversation(current, conversation); }));
            }
            return;
        }
        main.append(node('h3', 'Your communities'));
        const joined = Object.values(local.communities);
        if (!joined.length) main.append(node('p', 'Find a community to meet growers, share messages and explore local Exchange offers.'));
        for (const item of joined) main.append(listingCard(item.listing.entry, local));
        main.append(node('h3', 'Discover'), searchBox('community'));
        if (loading) main.append(node('p', 'Searching…'));
        if (results?.rows.length === 0) main.append(node('p', 'No publicly listed communities match this search. Try a nearby city or a different name.'));
        if (results) for (const row of results.rows.filter(row => row.type === 'community')) main.append(listingCard(row, local));
        if (results?.next) main.append(button('More communities', () => discover('community', true)));
    }
    async function openConversation(community, value) {
        const requestId = await client.request(community.listing, 'conversation', { conversationId: value.id, participants: value.participants }); // CHANGE
        conversation = { ...value, requestId }; await client.poll(); navigate('messages'); // CHANGE
    }
    async function messages(local, token) {
        main.append(node('h2', 'Messages'));
        if (conversation) {
            const community = local.communities[conversation.communityId], request = local.requests[conversation.requestId], page = request?.result;
            main.append(button('Back to messages', () => { conversation = null; return render('messages'); }), node('h3', conversation.name || community.listing.entry.title));
            if (request?.error) main.append(node('p', request.error));
            if (!page) { main.append(node('p', 'Waiting for the community coordinator. Your saved messages remain on this phone.'), button('Retry', async () => { await client.poll(); return render('messages'); })); return; }
            for (const item of page.messages) {
                const card = node('article'); card.className = 'message-card';
                const author = community.context?.members.find(person => person.id === item.author);
                card.append(node('strong', author?.name || item.author), node('small', ' · ' + new Date(item.acceptedAt).toLocaleString()));
                if (item.deleted) card.append(node('p', 'Message deleted'));
                else {
                    try { const body = await client.decrypt(item.envelope, item.grant); if (token !== generation) return; card.append(node('p', body?.text || 'Message history is still arriving.')); }
                    catch (_) { card.append(node('p', 'Message cannot be opened on this device yet.')); }
                }
                main.append(card);
            }
            main.append(button('Refresh conversation', () => openConversation(community, conversation)));
            const draftKey = community.listing.entry.communityId + ':' + conversation.id, compose = field('Message');
            const text = node('textarea'); text.rows = 4; text.maxLength = 16000; text.value = local.drafts[draftKey] || ''; compose.input.replaceWith(text);
            text.addEventListener('input', () => void run(() => client.draft(draftKey, text.value)));
            main.append(compose.wrap, button('Send', async () => { await client.send(community, conversation.participants, text.value); await client.draft(draftKey, ''); text.value = ''; report({ message: 'Message saved · waiting for coordinator acceptance.' }); }));
            return;
        }
        let count = 0;
        for (const community of Object.values(local.communities).filter(item => item.context?.member)) {
            const shared = await wire.conversation(community.context.group);
            if (token !== generation) return;
            const rows = community.inbox?.rows || [{ id: shared.conversationId, participants: null }];
            for (const row of rows) {
                const names = row.participants?.filter(id => id !== account().identityId).map(id => community.context.members.find(person => person.id === id)?.name || id).join(', ');
                const card = node('article'); card.append(node('h3', names || community.listing.entry.title), node('small', row.participants ? 'Private conversation' : 'Community conversation'), button('Open messages', () => openConversation(community, { communityId: community.listing.entry.communityId, id: row.id, participants: row.participants, name: names || community.listing.entry.title }))); main.append(card); count++;
            }
            const people = community.context.members.filter(person => person.id !== account().identityId), select = node('select'); select.setAttribute('aria-label', 'Message a community member');
            select.append(node('option', 'Choose a member')); for (const person of people) { const option = node('option', person.name); option.value = person.id; select.append(option); }
            main.append(select, button('New private message', async () => { if (!people.some(person => person.id === select.value)) throw Error('Choose a community member.'); const participants = [account().identityId, select.value], id = (await wire.conversation(community.context.group, participants)).conversationId; return openConversation(community, { communityId: community.listing.entry.communityId, id, participants, name: people.find(person => person.id === select.value).name }); })); // CHANGE
        }
        if (!count) main.append(node('p', 'Join a community, then refresh its membership to open community and private messages.'));
    }
    async function exchange(local) {
        main.append(node('h2', 'Exchange'), node('p', 'Explore seeds, wanted items and CSA offers. Publishing and formal requests are managed in Trellis desktop.'), searchBox('offers'));
        if (loading) main.append(node('p', 'Searching…'));
        if (results?.rows.length === 0) main.append(node('p', 'No public offers match this search.'));
        if (results) for (const row of results.rows.filter(row => row.type !== 'community')) main.append(listingCard(row, local));
        if (results?.next) main.append(button('More offers', () => discover('offers', true)));
    }
    async function render(next) {
        if (destination !== next) { results = null; search = ''; }
        destination = next; const token = ++generation, local = await client.view(); if (token !== generation) return;
        main.replaceChildren(); if (next === 'communities') await communities(local); else if (next === 'messages') await messages(local, token); else await exchange(local);
        if (token !== generation) return; const pending = Object.values(local.requests).filter(job => !['complete', 'failed'].includes(job.status)).length; // CHANGE
        if (pending) main.append(node('p', pending + ' request' + (pending === 1 ? '' : 's') + ' saved · synchronization may pause when Android suspends the app.'));
    }
    return { render, reset, deactivate() { ++generation; } }; // CHANGE: invalidate asynchronous rendering without discarding the selected conversation.
} // NEW
