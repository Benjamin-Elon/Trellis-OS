/** Community, message and Exchange screens share the application's navigation and identity boundary. */ // NEW
const wire = globalThis.TrellisMobileCommunity;
import { incomingPosition } from './field-community.js'; // NEW
/** Merge on the signed source identity before filtering. Keep private fields out of the public projection. */ // NEW
export function browseOffers(communities, previews, filters, home, cities = new Map()) {
    const offers = new Map(), key = row => JSON.stringify([row.communityId, row.offerId]);
    for (const row of previews) if (row.type !== 'community' && row.listed !== false) offers.set(key(row), row);
    for (const item of Object.values(communities)) {
        if (!item.context?.member || item.status !== 'joined') continue;
        for (const row of item.offers || []) {
            const city = cities.get(row.cityId), publicRow = offers.get(key(row));
            let distanceKm = publicRow?.distanceKm ?? null;
            if ([city?.latitude, city?.longitude, home?.latitude, home?.longitude].every(Number.isFinite)) {
                const rad = Math.PI / 180;
                const a = Math.sin((city.latitude - home.latitude) * rad / 2) ** 2 + Math.cos(home.latitude * rad) *
                    Math.cos(city.latitude * rad) * Math.sin((city.longitude - home.longitude) * rad / 2) ** 2;
                distanceKm = 12742 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
            }
            offers.set(key(row), { ...row, distanceKm, member: true, checked: item.offersAt });
        }
    }
    const contains = (text, query) => !query || text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    return [...offers.values()].filter(row => (!filters.type || filters.type === row.type) &&
        (!filters.communityId || filters.communityId === row.communityId) && contains([row.city, row.area].join(' '), filters.city) &&
        contains([row.title, row.description, row.city, row.area, row.type].join(' '), filters.query))
        .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}
export function createCommunityUI({ main, node, button, field, client, account, report, navigate }) { // CHANGE
    let filters = {}, cities, resultKey; // NEW
    let generation = 0, destination = 'communities', search = '', results = null, selected = null, conversation = null, loading = false;
    const run = action => Promise.resolve(action()).catch(report);
    let restored = false, displayed = null, opening = 0; // NEW
    const scroll = new Map(), viewport = main.ownerDocument.defaultView;
    function rememberScroll() {
        if (displayed) scroll.set(displayed, viewport.scrollY);
        displayed = null;
    }
    function closeConversation() {
        ++opening; conversation = null; restored = true;
        void run(() => client.rememberConversation?.(null));
    }
    function reset() { ++generation; ++opening; displayed = null; scroll.clear(); restored = false; selected = null; conversation = null; results = null; loading = false; search = ''; filters = {}; resultKey = null; } // CHANGE
    function statusLabel(value) { return ({ left: 'You left this community', checking: 'Checking membership with the community', queued: 'Saved on this phone · waiting to send', waiting: 'Delivered · confirmation pending', pending: 'Waiting for administrator approval', admitted: 'Joined', joined: 'Joined', removed: 'Membership no longer available', denied: 'Request declined', rejected: 'Request declined', expired: 'Request expired' })[value] || 'Status unavailable'; } // CHANGE
    async function refreshCommunity(community) {
        if (community.status === 'checking') {
            if (community.deviceChecked) await client.request(community.listing, 'context');
            else await client.refreshDevice(community.listing); // NEW
        }
        else if (community.membershipRequest && ['pending', 'queued', 'waiting'].includes(community.status)) {
            await client.request(community.listing, 'join', { request: community.membershipRequest });
        } else {
            for (const operation of ['context','inbox','exchange']) await client.request(community.listing, operation);
        } // CHANGE
        await client.poll(); await render(destination);
    }
    async function discover(type, append = false) {
        loading = true; await render(destination); const token = generation; // CHANGE
        const key = JSON.stringify([type, search, filters]); // CHANGE
        append = append && resultKey === key;
        try {
            const value = await client.discovery(filters.type || type, search, append ? results?.next || '' : '', filters);
            if (token !== generation || key !== JSON.stringify([type, search, filters])) return;
            results = append && results ? { ...value, rows: [...results.rows, ...value.rows] } : value;
            resultKey = key;
        }
        finally { if (token === generation) { loading = false; await render(destination); } }
    }
    function searchBox(type) {
        const row = node('form'), query = field(type === 'community' ? 'Find a community or city' : 'Find seeds, wanted items or CSA', 'search'); query.input.value = search; query.input.maxLength = 160;
        row.className = 'community-search'; row.append(query.wrap, button('Search', () => discover(type)));
        row.addEventListener('submit', event => { event.preventDefault(); search = query.input.value.trim(); void run(() => discover(type)); });
        query.input.addEventListener('input', () => { search = query.input.value; });
        const city = field('City or area', 'search'); city.input.value = filters.city || ''; city.input.maxLength = 160;
        city.input.addEventListener('input', () => { filters.city = city.input.value; });
        const group = node('div'); group.append(city.wrap, row); return group; // CHANGE
    }
    function listingCard(row, local) {
        const card = node('article'); card.className = 'community-card'; card.append(node('h3', row.title));
        if (row.city) card.append(node('small', row.city + (Number.isFinite(row.distanceKm) ? ' · ' + Math.round(row.distanceKm) + ' km away' : '')));
        card.append(node('p', row.description || row.summary || ''));
        if (row.type === 'community') {
            const existing = local.communities[row.communityId];
            if (existing) card.append(node('small', statusLabel(existing.status)));
            card.append(button(existing ? 'Open community' : 'View community', async () => { selected = existing || { listing: await client.detail(row.id), status: null }; conversation = null; await render('communities'); }));
        } else { // CHANGE: details include only the authorized fields returned by the gateway.
            card.append(node('small', ({ seed: 'Seeds available', wanted: 'Wanted', csa: 'CSA' })[row.type] || row.type));
            const details = node('details'), community = local.communities[row.communityId];
            details.append(node('summary', 'Offer details'), node('p', community?.listing.entry.title || 'Public community preview'));
            if (row.summary) details.append(node('p', row.summary));
            if (row.area && row.area !== row.city) details.append(node('p', row.area));
            if (row.seeds != null) details.append(node('p', row.seeds + ' seeds'));
            if (row.terms) details.append(node('p', 'Terms · ' + row.terms));
            const checked = row.checked || row.at;
            if (checked) details.append(node('small', 'Last updated ' + new Date(checked).toLocaleString()));
            card.append(details);
            if (!row.member && row.publisherIdentityId && row.publisherIdentityId !== account().identityId) { // NEW
                const jobs = Object.values(local.requests).filter(job => job.listing?.entry.id === row.id).sort((a, b) => b.at - a.at);
                const target = jobs.find(job => job.operation === 'inquiry-target');
                const pending = jobs.find(job => job.operation === 'inquiry');
                if (pending && !pending.error && pending.at >= (target?.at || 0)) {
                    card.append(node('p', pending.result ? 'Inquiry sent. Check Messages for a reply.' : 'Inquiry queued.'));
                } else if (target?.result && target.result.revision === (row.offerRevision ?? row.revision)) {
                    const intro = field('Introduce yourself'); intro.input.maxLength = 1000;
                    if (pending?.error) card.append(node('p', pending.error));
                    card.append(intro.wrap, button('Send inquiry', async () => {
                        await client.inquire(target.listing, 'introduce', target.result, intro.input.value);
                        navigate('messages');
                    }));
                } else {
                    if (target?.error) card.append(node('p', target.error));
                    card.append(button('Contact publisher', async () => {
                        const token = generation, listing = await client.detail(row.id);
                        if (token !== generation) return;
                        if (listing.entry.publisherIdentityId !== row.publisherIdentityId || listing.entry.offerId !== row.offerId) throw Error('Refresh this offer.');
                        await client.request(listing, 'inquiry-target', { publisher: row.publisherIdentityId, offerId: row.offerId });
                        report({ message: 'Checking the publisher’s encryption key…' });
                    }));
                }
            }
        }
        return card;
    }
    async function communities(local) {
        main.append(node('h2', 'Communities'));
        if (selected) {
            const saved = local.communities[selected.listing.entry.communityId]; // CHANGE: allow a fresh invitation after reinstatement.
            const current = selected.invitation && (!saved || ['left','removed','denied','rejected','expired'].includes(saved.status)) ? selected : saved || selected, row = current.listing.entry; // CHANGE
            main.append(button('Back to communities', () => { selected = null; return render('communities'); }), node('h3', row.title), node('p', row.description), node('small', row.city || ''));
            if (current.status) main.append(node('p', statusLabel(current.status)));
            if (current.invitation && !current.status) { // NEW
                main.append(node('p', 'The community will check this invitation and its current joining rules. Joining gives no garden access.'));
                const accept = button('Accept invitation', async () => {
                    if (accept.disabled) return;
                    accept.disabled = true;
                    try {
                        await client.join(current.listing, current.invitation);
                        if (selected === current) { selected = { listing: current.listing }; await render('communities'); }
                    } finally { accept.disabled = false; }
                });
                main.append(accept);
            } else if (!current.status) {
                const invitationRequired = ['approval', 'invitation'].includes(row.admission);
                main.append(node('p', invitationRequired ? 'This community requires an invitation from a member.' : row.admission === 'open' ? 'Joining gives community access. Project access requires a separate invitation.' : 'An administrator will review your request.'));
                if (!invitationRequired) main.append(button(row.admission === 'open' ? 'Join community' : 'Request to join', async () => { await client.join(current.listing); await render('communities'); }));
            } else if (['denied','rejected','left','removed','expired'].includes(current.status)) { // CHANGE
                if (['removed','left'].includes(current.status)) main.append(button('Check for reinstatement', async () => {
                    await client.request(current.listing, 'context'); await render('communities');
                }));
                main.append(button('Review current joining rules', async () => {
                    const listing = await client.detail(row.id);
                    if (listing.anchor !== current.listing.anchor) throw Error('Community identity changed.');
                    if (!['open','request'].includes(listing.entry.admission)) throw Error('A new invitation is required.');
                    await client.join(listing); await render('communities');
                }));
            } else main.append(button('Refresh membership and messages', () => refreshCommunity(current))); // CHANGE
            if (current.lastError) main.append(node('p', current.lastError));
            if (current.context?.member) {
                main.append(node('h3', 'Exchange'));
                for (const offer of current.offers || []) main.append(listingCard(offer, local));
                main.append(node('h3', 'Members'));
                for (const person of current.context.members) main.append(node('p', person.name));
                if (current.leaving) main.append(node('p', 'Waiting for the community to confirm your departure.')); // NEW
                else main.append(button('Leave community', async () => {
                    if (!window.confirm('Leave ' + row.title + '? You will lose access to its conversations. Garden access is separate.')) return;
                    await client.leave(current); await render('communities');
                }));
                main.append(button('Community messages', async () => { const id = (await wire.conversation(current.context.group)).conversationId; conversation = { communityId: row.communityId, id, participants: null, name: row.title }; return openConversation(current, conversation); }));
            }
            return;
        }
        main.append(node('h3', 'Your communities'));
        const joined = Object.values(local.communities);
        if (!joined.length) main.append(node('p', 'Find a community to meet growers, share messages and explore local Exchange offers.'));
        const active = item => ['joined','admitted'].includes(item.status);
        for (const item of joined.filter(active)) main.append(listingCard(item.listing.entry, local));
        if (joined.some(item => !active(item))) main.append(node('h3', 'Membership requests'));
        for (const item of joined.filter(item => !active(item))) main.append(listingCard(item.listing.entry, local)); // CHANGE
        if (client.invitation) { // NEW: links stay in memory until reviewed.
            const invite = field('Community invitation link'), token = generation;
            invite.input.maxLength = 8192;
            invite.input.autocomplete = 'off';
            const review = async text => {
                const preview = await client.invitation(text);
                if (preview && token === generation) { selected = preview; await render('communities'); }
            };
            main.append(node('h3', 'Invitations'), button('Scan invitation', () => review()), invite.wrap,
                button('Review invitation', () => review(invite.input.value)));
        }
        main.append(node('h3', 'Discover'), searchBox('community'));
        if (loading) main.append(node('p', 'Searching…'));
        if (results?.rows.length === 0) main.append(node('p', 'No publicly listed communities match this search. Try a nearby city or a different name.'));
        if (results) for (const row of results.rows.filter(row => row.type === 'community')) main.append(listingCard(row, local));
        if (results?.next) main.append(button('More communities', () => discover('community', true)));
    }
    async function openConversation(community, value) {
        const operation = ++opening; // NEW: late opens cannot undo Back or a new conversation selection.
        const who = account().identityId, requestId = await client.request(community.listing, 'conversation', { conversationId: value.id, participants: value.participants, ...(value.before ? { before: value.before } : {}) }); // CHANGE
        if (account()?.identityId !== who || opening !== operation) return;
        restored = true; conversation = { ...value, requestId }; // CHANGE
        await client.rememberConversation?.(conversation);
        if (account()?.identityId === who && opening === operation) navigate('messages');
        if (account()?.identityId === who && opening === operation) await client.poll();
    }
    /** Only edit under an accepted lease. Renewal uses the same window and original content version. */ // NEW
    async function editMessage(community, thread, item, body) {
        const owner = account(), edit = { item, windowId: crypto.randomUUID() };
        const dialog = node('dialog'), notice = node('p', 'Requesting permission to edit…'), text = node('textarea');
        const draftKey = 'edit:' + thread.communityId + ':' + item.id;
        const active = () => dialog.open && account() === owner && thread === conversation;
        let timer, saving = false;
        const action = (kind, input = edit) => client.messageAction(community, thread.participants, kind, input);
        async function accepted(id) {
            for (let attempt = 0; attempt < 25 && active(); attempt++) {
                await client.poll().catch(() => {});
                const job = (await client.view()).requests[id];
                if (job?.status === 'failed') throw Error(job.error);
                if (job?.status === 'complete') return active();
                await new Promise(resolve => setTimeout(resolve, 600));
            }
            if (active()) throw Error('Waiting for the community. Reopen this editor after synchronization.');
            return false;
        }
        const save = button('Save changes', async () => {
            if (!active() || save.disabled || !text.value.trim()) return;
            saving = true; save.disabled = true; text.disabled = true; clearTimeout(timer);
            try {
                if (!await accepted(await action('edit', { ...edit, text: text.value }))) return;
                await client.draft(draftKey, '');
                if (!active()) return;
                dialog.close(); await openConversation(community, thread);
            } catch (error) { notice.textContent = error.message + ' Your edit is saved on this phone.'; }
        });
        async function renew() {
            if (!active() || saving) return;
            save.disabled = true;
            try {
                if (!await accepted(await action('renew-edit'))) return;
                save.disabled = false; timer = setTimeout(renew, 10000);
            } catch (error) { notice.textContent = error.message; }
        }
        save.disabled = true; text.disabled = true; text.rows = 5; text.maxLength = 16000; text.setAttribute('aria-label', 'Edit message');
        text.addEventListener('input', () => { if (active()) void run(() => client.draft(draftKey, text.value)); });
        notice.setAttribute('role', 'status');
        dialog.append(node('h3', 'Edit message'), text, notice, save, button('Close', () => dialog.close()));
        dialog.addEventListener('close', () => {
            clearTimeout(timer); dialog.remove();
            if (!saving && edit.sessionId && account() === owner && thread === conversation) void run(() => action('end-edit'));
        }, { once: true });
        dialog.dataset.messageEditor = 'open'; main.ownerDocument.body.append(dialog); dialog.showModal();
        try {
            edit.sessionId = await action('begin-edit');
            if (!await accepted(edit.sessionId)) return;
            text.value = (await client.view()).drafts[draftKey] || body.text;
            if (!active()) return;
            notice.textContent = 'Only the text will change.'; text.disabled = false; save.disabled = false; text.focus();
            timer = setTimeout(renew, 10000);
        } catch (error) { notice.textContent = error.message; }
    }
    /** Resolve an accepted inquiry without adding its requester to the community roster. */ // NEW
    function inquiryConversation(source, row) {
        if (!row?.endpoints || row.status !== 'accepted') return null;
        const listing = { ...source.listing, inquiryId: row.id };
        const members = [row.requester, row.publisher].map((id, index) => {
            const endpoint = row.endpoints[index];
            return { id, name: index ? 'Publisher' : 'Requester', devices: [{ deviceId: endpoint.payload.deviceId, endpoint }] };
        });
        return { listing, context: { members, group: { kind: 'offer-inquiry', id: row.id, anchor: listing.anchor } } };
    }
    async function messages(local, token) {
        main.append(node('h2', 'Messages'));
        if (conversation) {
            const source = local.inquiries?.[conversation.communityId]; // NEW
            const community = conversation.inquiryId ? inquiryConversation(source, source?.rows.find(row => row.id === conversation.inquiryId)) : local.communities[conversation.communityId]; // CHANGE
            const request = local.requests[conversation.requestId], page = request?.result;
            if (!community || !conversation.inquiryId && !community.context?.member) { conversation = null; main.append(node('p', 'Conversation no longer available')); return; } // CHANGE
            main.append(button('Back to messages', () => { closeConversation(); return render('messages'); }), node('h3', conversation.name || community.listing.entry.title)); // CHANGE
            if (request?.error) main.append(node('p', globalThis.TrellisUIMessages?.errorMessage(request.error, 'Could not load these messages.') || request.error)); // CHANGE
            if (!page) {
                const reload = !request || request.evicted || request.error;
                main.append(node('p', reload ? 'Reload this conversation to view its latest messages.' : 'Messages are loading. Your saved messages remain on this phone.'), button('Retry', async () => {
                    if (reload) return openConversation(community, conversation);
                    await client.poll(); return render('messages');
                })); return;
            }
            const thread = conversation; // NEW
            if (page.head && !thread.before && page.head.version > (local.read?.[thread.id] || 0)) {
                await client.preference('read', thread.id, page.head.version); // NEW: older pages never mark the unseen latest page read.
                if (token !== generation) return;
            }
            if (page.head) main.append(button(local.muted?.[thread.id] ? 'Unmute' : 'Mute', async () => {
                await client.preference('muted', thread.id, !local.muted?.[thread.id]);
                if (thread === conversation) await render('messages');
            }));
            if (!thread.inquiryId && thread.participants && page.head) { // CHANGE
                const name = field('Conversation name'); name.input.maxLength = 120;
                if (page.head.name) {
                    const body = await client.decrypt(page.head.name.envelope).catch(() => null);
                    if (token !== generation) return;
                    name.input.value = body?.name || '';
                }
                main.append(name.wrap, button('Rename', async () => {
                    await client.messageAction(community, thread.participants, 'rename', { name: name.input.value, expectedNameVersion: page.head.name?.version || 0 });
                    if (thread === conversation) report({ message: 'Name change queued. Refresh after delivery.' });
                }));
            }
            if (page.next) main.append(button('Older messages', () => openConversation(community, { ...conversation, before: page.next }))); // NEW
            for (const item of page.messages) {
                const card = node('article'); card.className = 'message-card';
                const author = community.context?.members.find(person => person.id === item.author);
                card.append(node('strong', author?.name || item.author), node('small', ' · ' + new Date(item.acceptedAt).toLocaleString()));
                if (item.deleted) card.append(node('p', 'Message deleted'));
                else {
                    const body = await client.decrypt(item.envelope, item.grant).catch(() => null); // CHANGE
                    if (token !== generation) return;
                    if (!body || body.text) card.append(node('p', body?.text || 'Message history is still arriving.')); // CHANGE
                    for (const photo of Array.isArray(body?.photos) ? body.photos.slice(0, 3) : []) { // NEW
                        const preview = node('img'), status = node('small');
                        preview.alt = 'Attached photo'; preview.width = 120;
                        const load = async full => {
                            status.textContent = 'Loading photo…';
                            try {
                                const url = await client.photo(full ? photo.dataUrl : photo.thumbnail, !full, community, item);
                                if (token !== generation) return;
                                if (!url) { status.textContent = 'Download queued. Tap again after sync.'; return; }
                                status.textContent = '';
                                if (!full) { preview.src = url; return; }
                                const viewer = node('dialog'), image = node('img');
                                image.alt = 'Message photo'; image.src = url;
                                image.style.maxWidth = '85vw'; image.style.maxHeight = '78vh';
                                viewer.append(image, button('Close photo', () => viewer.close()));
                                viewer.onclose = () => viewer.remove();
                                card.append(viewer); viewer.showModal();
                            } catch { status.textContent = 'Photo unavailable. Tap to retry.'; }
                        };
                        card.append(preview, button('Open photo', () => load(true)), status);
                        void load(false);
                    }
                    if (item.edited) card.append(node('small', 'Edited'));
                    if (item.author === account().identityId) {
                        if (body) card.append(button('Edit', () => editMessage(community, thread, item, body)));
                        card.append(button('Delete', async () => {
                            if (!window.confirm('Delete this message for everyone?')) return;
                            await client.messageAction(community, thread.participants, 'delete', { item });
                            if (thread === conversation) report({ message: 'Deletion queued.' });
                        }));
                    }
                }
                main.append(card);
            }
            main.append(button('Refresh conversation', () => openConversation(community, { ...conversation, before: null }))); // CHANGE
            const draftKey = community.listing.entry.communityId + ':' + conversation.id, compose = field('Message');
            const photoKey = 'photos:' + draftKey, photos = [...(local.drafts[photoKey] || [])], tray = node('div'); // NEW
            let processing = false;
            async function drawPhotos() {
                tray.replaceChildren();
                for (const photo of photos) {
                    const preview = node('img'); preview.alt = 'Unsent photo'; preview.width = 100;
                    tray.append(preview, button('Remove photo', async () => {
                        if (processing || submit.disabled || !photos.includes(photo)) return;
                        revision++; photos.splice(photos.indexOf(photo), 1);
                        await client.draft(photoKey, [...photos]); await drawPhotos();
                    }));
                    preview.src = await client.photo(photo.thumbnail, true);
                }
            }
            const latest = Object.values(local.requests).filter(job => job.operation === 'message' &&
                job.listing.entry.communityId === community.listing.entry.communityId && job.conversationId === conversation.id)
                .sort((a, b) => b.at - a.at)[0]; // NEW: show only this conversation's most recent submission.
            if (latest) {
                const delivery = node('p', ({ queued: 'Saved on this phone', delivered: 'Delivered · confirmation pending',
                    accepted: 'Message accepted', rejected: 'Message declined', retryable: 'Delivery paused · saved on this phone' })[latest.delivery] || 'Confirmation pending');
                delivery.setAttribute('role', 'status'); main.append(delivery);
                if (latest.failedEnvelope) main.append(button('Recover unsent message', async () => { // CHANGE
                    const recovered = await client.decrypt(latest.failedEnvelope);
                    if (token !== generation || !recovered) return; // CHANGE
                    if (recovered.photos?.length) { // NEW
                        if (photos.length + recovered.photos.length > 3) throw Error('Remove draft photos before restoring this message.');
                        photos.push(...recovered.photos); revision++;
                        await client.draft(photoKey, [...photos]); await drawPhotos();
                    }
                    text.value = [text.value, recovered.text].filter(Boolean).join('\n');
                    text.dispatchEvent(new Event('input')); text.focus();
                }));
                if (latest.delivery === 'retryable') main.append(button('Retry delivery', async () => { await client.poll(); await render('messages'); }));
            }
            const text = node('textarea'); text.rows = 4; text.maxLength = 16000; text.value = local.drafts[draftKey] || ''; compose.input.replaceWith(text);
            let revision = 0; // CHANGE: even a retyped identical draft has a new revision.
            text.addEventListener('input', () => { revision++; void run(() => client.draft(draftKey, text.value)); });
            const submit = button('Send', async () => {
                if (submit.disabled || processing) return; // CHANGE
                const submitted = revision, who = account().identityId;
                submit.disabled = true;
                try {
                    await client.send(community, thread.participants, text.value, page.head ? undefined : thread.newName, [...photos]); // CHANGE
                    if (who !== account()?.identityId || token !== generation) return;
                    if (photos.length) { photos.length = 0; tray.replaceChildren(); await client.draft(photoKey, []); } // NEW
                    if (submitted === revision) {
                        await client.draft(draftKey, '');
                        if (submitted === revision) text.value = '';
                    }
                    report({ message: 'Saved on this phone · confirmation pending.' });
                } finally { submit.disabled = false; }
            });
            main.append(compose.wrap, tray); // CHANGE
            for (const camera of [true, false]) { // NEW: use the field observation JPEG normalizer and the system picker.
                const picker = node('input'); picker.type = 'file'; picker.accept = 'image/png,image/jpeg,image/webp';
                picker.multiple = !camera; picker.hidden = true;
                if (camera) picker.setAttribute('capture', 'environment');
                picker.onchange = () => run(async () => {
                    if (processing || submit.disabled) return;
                    processing = true; submit.disabled = true;
                    try {
                        if (photos.length + picker.files.length > 3) throw Error('Choose up to three photos.');
                        for (const file of picker.files) {
                            const normalized = await globalThis.TrellisObservationPhotos.normalize(file);
                            if (token !== generation) return;
                            const added = await client.addPhotos(thread.id, [normalized]);
                            if (token !== generation) return;
                            revision++; photos.push(...added); await client.draft(photoKey, [...photos]);
                        }
                        await drawPhotos();
                    } finally { processing = false; submit.disabled = false; picker.value = ''; }
                });
                main.append(picker, button(camera ? 'Take photo' : 'Choose photos', () => picker.click()));
            }
            main.append(submit); await drawPhotos(); // CHANGE
            return;
        }
        let count = 0; // CHANGE
        for (const [communityId, source] of Object.entries(local.inquiries || {})) for (const row of source.rows) { // NEW
            const card = node('article'); card.className = 'message-card';
            const publisher = row.publisher === account().identityId;
            card.append(node('h3', 'Offer inquiry'), node('small', row.status + (row.available ? '' : ' · Offer changed or withdrawn')));
            let readable = false;
            if (row.introduction) {
                const intro = await client.decrypt(row.introduction).catch(() => null);
                if (token !== generation) return;
                readable = typeof intro?.text === 'string' && !!intro.text.trim() && intro.text.length <= 1000;
                card.append(node('p', readable ? intro.text : 'Introduction unavailable.'));
            }
            if (publisher && row.status === 'pending') {
                for (const action of ['accept','decline','block']) {
                    if (action === 'accept' && (!readable || !row.available)) continue;
                    card.append(button(action[0].toUpperCase() + action.slice(1), async () => {
                        if (action === 'block' && !window.confirm('Block future inquiries from this person?')) return;
                        await client.inquire(source.listing, action, row);
                        report({ message: 'Decision queued.' });
                    }));
                }
            }
            const thread = inquiryConversation(source, row);
            if (thread) {
                const participants = [row.requester, row.publisher].sort();
                const { conversationId } = await wire.conversation(thread.context.group, participants);
                if (token !== generation) return;
                card.append(button('Open private conversation', () => openConversation(thread,
                    { communityId, inquiryId: row.id, id: conversationId, participants, name: 'Offer inquiry' })));
            }
            main.append(card); count++;
        }
        for (const community of Object.values(local.communities).filter(item => item.context?.member)) {
            const shared = await wire.conversation(community.context.group);
            if (token !== generation) return;
            const rows = community.inbox?.rows || [{ id: shared.conversationId, participants: null }];
            for (const row of rows) {
                const myId = account().identityId;
                const incoming = incomingPosition(row, myId); // CHANGE
                const unread = incoming > (local.read?.[row.id] || 0), muted = local.muted?.[row.id]; // NEW
                const named = row.name?.envelope && await client.decrypt(row.name.envelope).catch(() => null); // NEW
                if (token !== generation) return;
                const names = named?.name || row.participants?.filter(id => id !== account().identityId).map(id => community.context.members.find(person => person.id === id)?.name || id).join(', ');
                const card = node('article');
                card.append(node('h3', names || community.listing.entry.title), node('small', [row.participants ? 'Private conversation' : 'Community conversation',
                    unread ? 'Unread' : '', muted ? 'Muted' : ''].filter(Boolean).join(' · ')));
                const preview = community.previews?.[row.id]; // NEW
                if (preview) card.append(node('p', preview.deleted ? 'Message deleted' : preview.text));
                card.append(button('Open messages', () => openConversation(community, { communityId: community.listing.entry.communityId, id: row.id,
                    participants: row.participants, name: names || community.listing.entry.title }))); main.append(card); count++;
            }
            const people = community.context.members.filter(person => person.id !== account().identityId), select = node('select'); select.setAttribute('aria-label', 'Message a community member');
            if (people.length > 1) { // NEW: a new group exists only after its first encrypted message is accepted.
                const panel = node('details'), name = field('Group name'), choices = [];
                name.input.maxLength = 120;
                panel.append(node('summary', 'New private group'), name.wrap);
                for (const person of people) {
                    const check = field(person.name, 'checkbox'); choices.push({ person, input: check.input }); panel.append(check.wrap);
                }
                panel.append(button('Start group', async () => {
                    const selected = choices.filter(choice => choice.input.checked).map(choice => choice.person.id);
                    if (selected.length < 2 || !name.input.value.trim()) throw Error('Name the group and choose at least two other members.');
                    const participants = [account().identityId, ...selected], { conversationId } = await wire.conversation(community.context.group, participants);
                    if (token !== generation) return;
                    return openConversation(community, { communityId: community.listing.entry.communityId, id: conversationId, participants,
                        name: name.input.value.trim(), newName: name.input.value.trim() });
                }));
                main.append(panel);
            }
            select.append(node('option', 'Choose a member')); for (const person of people) { const option = node('option', person.name); option.value = person.id; select.append(option); }
            main.append(select, button('New private message', async () => { if (!people.some(person => person.id === select.value)) throw Error('Choose a community member.'); const participants = [account().identityId, select.value], id = (await wire.conversation(community.context.group, participants)).conversationId; return openConversation(community, { communityId: community.listing.entry.communityId, id, participants, name: people.find(person => person.id === select.value).name }); })); // CHANGE
        }
        if (!count) main.append(node('p', 'Join a community, then refresh its membership to open community and private messages.'));
    }
    async function exchange(local, token) { // CHANGE
        if (!cities && Object.values(local.communities).some(item => item.offers?.length)) {
            const rows = await fetch('cities.json').then(response => response.json()).catch(() => []);
            if (token !== generation) return;
            if (rows.length) cities = new Map(rows.map(city => [city.cityId, city]));
        }
        const choice = (key, label, values) => {
            const wrap = node('label'), select = node('select'); wrap.append(node('span', label), select);
            for (const [id, title] of values) { const option = node('option', title); option.value = id; select.append(option); }
            select.value = filters[key] || '';
            select.onchange = () => { filters[key] = select.value; void run(() => discover('offers')); };
            return wrap;
        };
        const groups = new Map(Object.values(local.communities).filter(item => item.context?.member).map(item => [item.listing.entry.communityId, item.listing.entry.title]));
        for (const row of results?.rows || []) if (!groups.has(row.communityId)) groups.set(row.communityId, row.communityName || row.communityId);
        if (filters.communityId && !groups.has(filters.communityId)) groups.set(filters.communityId, filters.communityId);
        main.append(node('h2', 'Exchange'), node('p', 'Explore seeds, wanted items and CSA offers. Publishing and formal requests are managed in Trellis desktop.'), searchBox('offers'));
        if (loading) main.append(node('p', 'Searching…'));
        main.append(choice('type', 'Category', [['','All offers'], ['seed','Available seeds'], ['wanted','Wanted seeds'], ['csa','CSA']]),
            choice('communityId', 'Community', [['','All communities'], ...groups]));
        const matches = browseOffers(local.communities, results?.rows || [], { ...filters, query: search }, account().homeCity?.payload.city, cities);
        if (results && !matches.length) main.append(node('p', 'No offers match this search.'));
        for (const row of matches) main.append(listingCard(row, local));
        if (results?.next) main.append(button('More offers', () => discover('offers', true)));
    }
    async function render(next) {
        if (destination !== next) ++opening; // NEW
        if (destination !== next) { results = null; search = ''; filters = {}; resultKey = null; loading = false; } // CHANGE
        destination = next; const token = ++generation, local = await client.view(); if (token !== generation) return;
        if (next === 'messages' && !restored) { // NEW: never restore a conversation after a membership loss.
            const saved = local.lastConversation;
            if (saved && local.communities[saved.communityId]?.context?.member) conversation = saved;
            restored = true;
        }
        rememberScroll();
        const page = next === 'messages' ? [next, conversation?.id, conversation?.before] : [next, next === 'communities' && selected?.listing.entry.communityId];
        const key = JSON.stringify(page);
        main.replaceChildren(); if (next === 'communities') await communities(local); else if (next === 'messages') await messages(local, token); else await exchange(local, token); // CHANGE
        if (token !== generation) return; const pending = Object.values(local.requests).filter(job => !['complete', 'failed'].includes(job.status)).length; // CHANGE
        if (pending) main.append(node('p', pending + ' request' + (pending === 1 ? '' : 's') + ' pending. Keep the app open to continue.')); // CHANGE: give the next action without explaining Android process suspension.
        displayed = key; // NEW: scroll belongs to one destination and page in the active session.
        if (scroll.size > 48) scroll.delete(scroll.keys().next().value);
        viewport.requestAnimationFrame?.(() => {
            if (token === generation && displayed === key) viewport.scrollTo(0, scroll.get(key) || 0);
        });
    }
    function back() { // NEW
        if (destination === 'messages' && conversation) closeConversation();
        else if (destination === 'communities' && selected) selected = null;
        else return false;
        void run(() => render(destination)); return true;
    }
    return { render, reset, back, deactivate() { rememberScroll(); ++opening; ++generation; loading = false; }, // CHANGE
        openNotification({ community, row, source, inquiry }) {
            if (inquiry) {
                const thread = inquiryConversation(source, inquiry);
                if (thread) return openConversation(thread, { communityId: source.listing.entry.communityId,
                    inquiryId: inquiry.id, id: row.id, participants: [inquiry.requester, inquiry.publisher].sort(), name: 'Offer inquiry' });
                return;
            }
            return openConversation(community, { communityId: community.listing.entry.communityId,
                id: row.id, participants: row.participants, name: community.listing.entry.title });
        }
    };
} // NEW
