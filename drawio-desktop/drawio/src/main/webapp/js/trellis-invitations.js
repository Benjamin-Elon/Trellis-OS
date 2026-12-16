/** Link-based invitation review and approval. Existing project opening and identity gates remain authoritative. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const node = (tag, text) => { const element = document.createElement(tag); if (text != null) element.textContent = text; return element; }; // NEW
    function button(text, action, status, variant = 'open', tooltip) { const control = node('button', text); control.type = 'button'; if (tooltip) control.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(control, variant); control.onclick = async () => {
            if (control.getAttribute('aria-disabled') === 'true') return;
            const retainFocus = !!control.closest('[data-mail-controls]');
            if (!retainFocus) control.disabled = true;
            control.setAttribute('aria-disabled', 'true'); // CHANGE: keep keyboard focus in the dialog through asynchronous clipboard work.
            try { await action(); }
            catch (error) { status.textContent = error.message; }
            finally { if (!retainFocus) control.disabled = false; control.removeAttribute('aria-disabled'); }
        }; return control; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    // CHANGE: both invitation kinds share one verification, review and delivery view.
    const deliveryLabels = { queued: 'Queued', submitted: 'Submitted to the mail provider', failed: 'Failed', unconfirmed: 'Delivery unconfirmed. Sending again may deliver a duplicate.' };
    function emailPanel(host, value, status) {
        const service = root.trellisInviteMail, form = node('section');
        form.dataset.mailControls = 'true';
        form.style.cssText = 'display:grid;gap:10px;margin:12px 0;overflow-wrap:anywhere';
        host.append(form);
        let recipient = '', sender, review, busy = false, version = 0, timer;
        const current = token => form.isConnected && token === version;
        const reset = () => {
            ++version;
            clearTimeout(timer);
            if (review) void service.clear({ operationId: review.operationId }).catch(() => {});
            review = null;
            form.replaceChildren();
            status.textContent = '';
        };
        const observer = new MutationObserver(() => {
            if (!form.isConnected) { observer.disconnect(); reset(); }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        function control(label, fn, variant) {
            return button(label, async () => {
                if (busy) return;
                busy = true;
                const token = version;
                status.textContent = '';
                try { await fn(token); }
                catch (error) { if (current(token)) status.textContent = error.message; }
                finally { busy = false; }
            }, status, variant);
        }
        function field(label, initial, type = 'email') {
            const wrap = node('label', label), input = node('input');
            input.type = type;
            input.value = initial;
            input.style.cssText = 'display:block;box-sizing:border-box;width:100%;padding:6px';
            input.setAttribute('aria-label', label);
            wrap.append(input);
            form.append(wrap);
            return input;
        }
        function cancel() { form.append(button('Cancel', reset, status, 'close')); }
        function verify() {
            form.replaceChildren(node('p', 'Confirm your email once so people can reply to you. Trellis will send a six-digit code.'));
            const email = field('Your email address', sender.email || sender.suggestion || '');
            const sendCode = control('Send code', async token => {
                const address = email.value.trim();
                const challenge = await service.begin({ email: address, session: sender.session });
                if (!current(token)) return;
                email.readOnly = true;
                sendCode.remove();
                const code = field('Verification code', '', 'text');
                code.inputMode = 'numeric';
                code.autocomplete = 'one-time-code';
                code.maxLength = 6;
                form.append(control('Confirm email', async token => {
                    const result = await service.confirm({ challengeId: challenge.challengeId, code: code.value.trim(), session: sender.session });
                    if (!current(token)) return;
                    sender = { ...result, session: sender.session };
                    if (value) compose();
                    else form.replaceChildren(node('p', 'Replies will go to ' + result.email + '.'));
                }, 'add'), control('Resend or change address', () => { sender.suggestion = address; verify(); }));
                status.textContent = 'Check your inbox. The code expires in 10 minutes. You can request another after 60 seconds.';
                code.focus();
            }, 'add');
            form.append(sendCode);
            cancel();
            email.focus();
        }
        async function track(result, token) {
            if (!current(token)) return;
            status.textContent = deliveryLabels[result.state] || 'Checking delivery…';
            if (result.state !== 'queued') return;
            timer = setTimeout(async () => {
                if (!current(token)) return;
                try {
                    const update = await service.status();
                    const latest = update.deliveries.find(d => d.operationId === result.operationId);
                    if (latest) return track(latest, token);
                } catch { /* Keep the durable receipt visible while offline. */ }
                if (current(token)) status.textContent = 'Queued. Reopen Email invitation to check delivery.';
            }, 4000);
        }
        function compose() {
            form.replaceChildren(node('p', 'Recipients can reply to ' + sender.email + '.'));
            if (value.kind !== 'project-invitation') {
                const to = field('Recipient email address', recipient);
                to.oninput = () => { recipient = to.value; };
            }
            form.append(control('Review invitation', async token => {
                const snapshot = await service.prepare({ id: value.id, to: recipient.trim(), version: sender.version, session: sender.session });
                if (!current(token)) { void service.clear({ operationId: snapshot.operationId }).catch(() => {}); return; }
                review = snapshot;
                const message = node('pre', ['From: ' + review.from, 'To: ' + review.to, 'Reply-To: ' + review.replyTo,
                    'Subject: ' + review.subject, '', review.text].join('\n'));
                message.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;max-height:32vh;overflow:auto';
                form.replaceChildren(message, control('Send invitation', async token => {
                    const receipt = await service.send({ operationId: review.operationId });
                    if (!current(token)) return;
                    review = null;
                    form.replaceChildren();
                    await track(receipt, token);
                }, 'add'), button('Back', () => { reset(); compose(); }, status));
                cancel();
            }, 'add'), control('Change email address', verify));
            cancel();
        }
        return control(value ? 'Email invitation' : 'Change email address', async () => {
            if (form.childNodes.length) { status.textContent = 'Finish or cancel the current review.'; return; }
            clearTimeout(timer);
            const token = version;
            if (!service) throw Error('Email delivery is unavailable.');
            status.textContent = 'Checking email settings…';
            const result = await service.status();
            if (!current(token)) return;
            sender = result;
            status.textContent = '';
            if (result.paused) { status.textContent = 'Email is paused. Use the link or QR code.'; return; }
            if (!value || !sender.email) return verify();
            const latest = sender.deliveries.filter(d => d.exchangeId === value.id).at(-1);
            if (latest) {
                status.textContent = 'Last email · ' + deliveryLabels[latest.state];
                if (latest.state === 'queued') { await track(latest, token); return; }
            }
            compose();
        }, 'add');
    }
    function mailSettings(host) {
        const status = node('p');
        status.setAttribute('role', 'status');
        root.TrellisConnections?.watchIdentity(host, () => host.replaceChildren()); // NEW
        host.append(node('p', 'Your verified reply address is separate from your shared profile.'), emailPanel(host, null, status), status);
    }
    function linkView(value, host, validate = async () => {}) {
        const section = node('section'), controls = node('div'), status = node('p'), input = node('input'), image = node('img');
        status.setAttribute('role', 'status');
        section.append(controls, input, image);
        host.append(section);
        root.TrellisConnections?.watchIdentity(section, () => section.remove());
        input.readOnly = true;
        input.hidden = true; input.value = value.link;
        input.setAttribute('aria-label', 'Invitation link');
        input.style.width = '100%';
        image.hidden = true;
        image.alt = 'Trellis invitation link';
        image.style.cssText = 'max-width:100%;image-rendering:pixelated';
        controls.dataset.mailControls = 'true';
        controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
        const copy = button('Copy link', async () => {
            await validate();
            if (!section.isConnected) return;
            try {
                await root.navigator.clipboard.writeText(value.link);
                status.textContent = 'Invitation link copied.';
            } catch {
                if (!section.isConnected) return;
                input.hidden = false; input.value = value.link;
                input.focus(); input.select();
                status.textContent = 'Copy was unavailable. The complete link is selected; use your copy shortcut.';
            }
        }, status);
        copy.setAttribute('data-trellis-quickstart', 'share-delivery');
        controls.append(emailPanel(section, value, status), copy);
        if (value.qr) controls.append(button('Show QR code', async () => {
            await validate();
            if (section.isConnected) { image.src = value.qr; image.hidden = !image.hidden; }
        }, status));
        section.append(status);
    }
    function dialog(title, identityOwned = true) { const element = node('dialog'), body = node('section'), status = node('p'); element.classList.add('trellis-surfaces'); element.dataset.trellisSurface = 'canvas'; status.setAttribute('role', 'status'); element.append(node('h2', title), body, status, button('Close', () => element.close(), status, 'close')); document.body.append(element); const scope = identityOwned ? root.TrellisConnections.watchIdentity(element, () => element.close()) : null; element.addEventListener('close', () => { scope?.dispose(); element.remove(); }, { once: true }); element.showModal(); return { element, body, status }; } // CHANGE
    function pasteCommunity(ui) {
        const panel = dialog('Paste community link');
        const input = node('input');
        input.type = 'url';
        input.maxLength = 256;
        input.placeholder = 'https://mysterylawns.org/communities/…';
        input.setAttribute('aria-label', 'Community link');
        input.style.cssText = 'box-sizing:border-box;width:100%;padding:8px;margin:8px 0';
        panel.body.append(input, button('Review community', async () => {
            const link = input.value.trim();
            if (!link) throw Error('Paste a community link first.');
            await reviewCommunity(ui, link, panel.element);
        }, panel.status));
        input.focus();
    }

    async function reviewCommunity(ui, link, previous) {
        await root.TrellisIdentityGate.ensure(ui);
        const review = await root.trellisInvitations.reviewCommunity({ link });
        if (previous && !previous.open) return;
        previous?.close();
        if (['queued','waiting','pending','admitted','joined'].includes(review.phase)) return progress(ui, review);
        const panel = dialog('Join ' + review.label);
        panel.element.classList.add('trellis-directory-review');
        const policies = { open: 'Open to join', request: 'Administrator approval', invitation: 'Invitation only', approval: 'Invitation and approval' };
        const facts = node('dl');
        facts.append(node('dt', 'Your identity'), node('dd', review.username), node('dt', 'Joining policy'), node('dd', policies[review.admission]));
        panel.body.append(node('p', review.city), node('p', review.description), facts);
        const allowed = ['open','request'].includes(review.admission);
        const guidance = allowed ? review.admission === 'request' ? 'An administrator will review your request.' : 'You can join directly.' : 'Ask a member for a private invitation.';
        panel.body.append(node('aside', guidance + ' Joining this community does not give you access to garden projects.'));
        const actions = node('div'), close = panel.element.lastElementChild;
        if (allowed) close.textContent = 'Cancel';
        actions.append(close);
        if (allowed) actions.append(button(review.admission === 'open' ? 'Join community' : 'Send request', async () => {
            const value = await root.trellisInvitations.joinCommunity({ ...review, link });
            if (!panel.element.open) return;
            panel.element.close();
            progress(ui, value);
        }, panel.status, 'add'));
        panel.element.append(actions);
    }
    async function open(ui, link) { // NEW
        if (/^(trellis:\/\/community\/|https:\/\/mysterylawns\.org\/communities\/)/.test(link)) return reviewCommunity(ui, link);
        const service = root.trellisInvitations, preview = await service.preview({ link }), panel = dialog('Join ' + preview.label, false); // CHANGE: the public invitation intent survives the identity gate.
        panel.body.append(node('p', preview.kind === 'project-invitation' ? 'Review this project invitation, then continue using your own Trellis identity.' : 'Join this community using your own Trellis identity. Project access is requested separately.')); // NEW
        if (preview.email) panel.body.append(node('p', 'Invited address: ' + preview.email)); // NEW
        const project = preview.kind === 'project-invitation';
        if (project) {
            panel.element.dataset.quickstartSurface = 'projects';
            panel.element.dataset.quickstartForm = 'join-request';
            panel.body.firstElementChild.setAttribute('data-trellis-quickstart', 'join-details');
        }
        const proceed = button('Continue', async () => {
            // A top-layer dialog must not cover sign-in. Never carry a capture across the identity gate.
            const ready = root.TrellisIdentityGate.isReady?.(ui) === true;
            if (!ready) panel.element.close();
            await root.TrellisIdentityGate.ensure(ui);
            if (ready && !panel.element.open) return;
            const guide = ui.editor?.graph?.__trellisQuickstart;
            const token = ready && project ? guide?.captureTask?.('join-submitted', panel.element) : null;
            const value = await service.accept({ link });
            if (ready && !panel.element.open) return;
            if (token) {
                panel.body.replaceChildren();
                progress(ui, value, { panel, guide, token });
            } else {
                if (ready) panel.element.close();
                progress(ui, value);
            }
        }, panel.status, undefined, "Continue sign-in and accept this invitation.");
        if (project) proceed.setAttribute('data-trellis-quickstart', 'join-request');
        panel.body.append(proceed);
    } // NEW
    function progress(ui, value, request = null) {
        const panel = request?.panel || dialog(value.label || 'Invitation'), details = node('div'); panel.body.append(details); let stopped = false, timer;
        if (request) {
            const scope = root.TrellisConnections.watchIdentity(panel.element, () => panel.element.close());
            panel.element.addEventListener('close', () => scope?.dispose(), { once: true });
            details.setAttribute('data-trellis-quickstart', 'join-request');
        }
        function draw(current) { // NEW
            panel.status.textContent = ''; value = current; details.replaceChildren(node('p', ({ unavailable: 'The community is unavailable. Reopen its profile to check again.', queued: 'Request saved. Waiting for the community coordinator.', pending: 'Waiting for community approval.', approved: 'Approved. Waiting for project download.', admitted: 'Admitted. Waiting for community synchronization.', waiting: 'Waiting for approval and synchronization.', joined: 'Community joined.', ready: 'Project ready to open.', complete: 'Project joined.', denied: 'Membership was denied.', rejected: 'The request was rejected.', conflict: 'The request needs a fresh review.' })[value.phase] || 'Synchronizing invitation…')); // NEW
            if (value.kind === 'community-directory' && value.phase === 'joined') {
                details.append(button('View my communities', () => {
                    panel.element.close();
                    return root.TrellisGardenHome.showCommunities(ui);
                }, panel.status, 'add'));
            }
            if (request?.token && ['approved', 'ready', 'complete'].includes(value.phase)) {
                request.guide.completeTask(request.token);
                request.token = null;
            }
            if (value.joinId && ['ready', 'complete'].includes(value.phase)) details.append(button('Open project', async () => { panel.element.close(); await root.TrellisGardenHome.finishInvitation(ui, value.joinId); }, panel.status)); // NEW
        } // NEW
        async function poll() { if (stopped || !panel.element.isConnected) return; try { draw(await root.trellisInvitations.poll({ id: value.id })); } catch (error) { panel.status.textContent = error.message; } if (!stopped && !['unavailable', 'joined', 'complete', 'denied', 'rejected', 'conflict'].includes(value.phase)) timer = setTimeout(poll, 3000); } // NEW
        panel.element.addEventListener('close', () => { stopped = true; clearTimeout(timer); }, { once: true });
        draw(value);
        if (value.phase !== 'joined') timer = setTimeout(poll, 1000);
    } // NEW
    async function inbox(ui) { // NEW
        const panel = dialog('Invitations'), list = node('div'); panel.body.append(list); let timer, fingerprint; // CHANGE
        async function draw() { // NEW
            if (!panel.element.isConnected) return; // NEW
            try { const result = await root.trellisInvitations.list(); if (!panel.element.isConnected) return; const next = JSON.stringify(result); if (next === fingerprint) { clearTimeout(timer); timer = setTimeout(draw, 5000); return; } fingerprint = next; // CHANGE
                const active = document.activeElement, focus = list.contains(active) ? { exchange: active.closest('[data-invitation-exchange]')?.dataset.invitationExchange, request: active.closest('[data-invitation-request]')?.dataset.invitationRequest, label: active.textContent } : null, scroll = panel.element.scrollTop; list.replaceChildren(); // NEW
                for (const exchange of result.exchanges) { // NEW
                    const section = node('section'); section.dataset.invitationExchange = exchange.id; section.append(node('h3', exchange.label)); list.append(section); // CHANGE
                    if (exchange.role === 'recipient') { section.append(button('View progress', () => { panel.element.close(); progress(ui, exchange); }, panel.status)); continue; } // NEW
                    for (const request of exchange.requests) { // NEW
                        const row = node('p', request.name + ' · Identity ' + request.identityId + ' · Root ' + request.genesisHash + ' · Device ' + request.device + ' · ' + request.state); row.dataset.invitationRequest = request.id; // CHANGE
                        if (exchange.kind === 'project-invitation' && request.state === 'waiting') row.append(button('Approve this device', async () => { // NEW
                            if (exchange.diagramId) { const library = await root.trellisGardenLibrary.list(), entry = library.gardens.find(item => item.diagramId === exchange.diagramId); if (entry?.available && !await root.TrellisGardenHome.openPath(ui, entry.path)) return; } // NEW
                            await root.trellisInvitations.approve({ id: exchange.id, requestId: request.id }); await draw(); // NEW
                        }, panel.status, 'add', "Approve this requesting device for the project invitation.")); section.append(row); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    } // NEW
                    if (exchange.link) section.append(button('Show invitation link', async () => { const shared = dialog('Share invitation'); linkView(await root.trellisInvitations.describe({ id: exchange.id }), shared.body); }, panel.status)); // NEW
                    section.append(button('Revoke link', async () => { await root.trellisInvitations.revoke({ id: exchange.id }); await draw(); }, panel.status, 'danger', "Revoke this invitation link.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
                if (!result.exchanges.length) list.append(node('p', 'No active invitation links.')); panel.status.textContent = ''; // NEW
                if (focus) { const scope = [...list.querySelectorAll('[data-invitation-exchange]')].find(node => node.dataset.invitationExchange === focus.exchange), row = focus.request ? [...scope?.querySelectorAll('[data-invitation-request]') || []].find(node => node.dataset.invitationRequest === focus.request) : scope; const target = [...row?.querySelectorAll('button') || []].find(node => node.textContent === focus.label); (target || panel.element.querySelector('button'))?.focus({ preventScroll: true }); } panel.element.scrollTop = scroll; // NEW
            } catch (error) { panel.status.textContent = error.message; } // NEW
            clearTimeout(timer); if (panel.element.isConnected) timer = setTimeout(draw, 5000); // NEW
        } // NEW
        panel.element.addEventListener('close', () => clearTimeout(timer), { once: true }); await draw(); // NEW
    } // NEW
    async function shareProject(input, host) { const value = await root.trellisInvitations.createProject(input); if (host.isConnected) linkView(value, host); return value; } // NEW
    function showLink(value, host, validate) { linkView(value, host, validate); } // NEW
    root.TrellisInvitations = Object.freeze({ open, pasteCommunity, inbox, progress, shareProject, showLink, mailSettings }); // NEW
})(window); // NEW
