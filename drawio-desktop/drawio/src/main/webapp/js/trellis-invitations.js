/** Link-based invitation review and approval. Existing project opening and identity gates remain authoritative. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const node = (tag, text) => { const element = document.createElement(tag); if (text != null) element.textContent = text; return element; }; // NEW
    function button(text, action, status, variant = 'open', tooltip) { const control = node('button', text); control.type = 'button'; if (tooltip) control.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(control, variant); control.onclick = async () => { control.disabled = true; try { await action(); } catch (error) { status.textContent = error.message; } finally { control.disabled = false; } }; return control; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    function linkView(value, host) { // NEW
        const status = node('p'), label = node('label', 'Invitation link'), input = node('input'); input.readOnly = true; input.value = value.link; input.style.width = '100%'; label.append(input); // NEW
        if (value.qr) { const image = node('img'); image.src = value.qr; image.alt = 'Trellis invitation link'; image.style.cssText = 'max-width:100%;image-rendering:pixelated'; host.append(image); } // NEW
        host.append(label, button('Copy invitation link', async () => { // CHANGE: missing or denied clipboard access must retain a usable manual-copy path.
            try { // NEW
                if (!root.navigator.clipboard?.writeText) throw new Error('Clipboard unavailable'); // NEW
                await root.navigator.clipboard.writeText(value.link); // NEW
                if (host.isConnected) status.textContent = 'Invitation link copied.'; // NEW
            } catch (_) { // NEW
                if (!input.isConnected) return; // NEW: an obsolete identity-owned dialog cannot restore private link controls.
                input.focus(); input.select(); status.textContent = 'Copy was unavailable. The complete link is selected; use your copy shortcut.'; // NEW
            } // NEW
        }, status), status); // CHANGE
    } // NEW
    function dialog(title, identityOwned = true) { const element = node('dialog'), body = node('section'), status = node('p'); element.classList.add('trellis-surfaces'); element.dataset.trellisSurface = 'canvas'; status.setAttribute('role', 'status'); element.append(node('h2', title), body, status, button('Close', () => element.close(), status, 'close')); document.body.append(element); const scope = identityOwned ? root.TrellisConnections.watchIdentity(element, () => element.close()) : null; element.addEventListener('close', () => { scope?.dispose(); element.remove(); }, { once: true }); element.showModal(); return { element, body, status }; } // CHANGE
    async function open(ui, link) { // NEW
        const service = root.trellisInvitations, preview = await service.preview({ link }), panel = dialog('Join ' + preview.label, false); // CHANGE: the public invitation intent survives the identity gate.
        panel.body.append(node('p', preview.kind === 'project-invitation' ? 'Review this project invitation, then continue using your own Trellis identity.' : 'Join this community using your own Trellis identity. Project access is requested separately.')); // NEW
        if (preview.email) panel.body.append(node('p', 'Invited address: ' + preview.email)); // NEW
        panel.body.append(button('Continue', async () => { panel.element.close(); await root.TrellisIdentityGate.ensure(ui); const value = await service.accept({ link }); progress(ui, value); }, panel.status, undefined, "Continue sign-in and accept this invitation.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
    } // NEW
    function progress(ui, value) { // NEW
        const panel = dialog(value.label || 'Invitation'), details = node('div'); panel.body.append(details); let stopped = false, timer; // NEW
        function draw(current) { // NEW
            value = current; details.replaceChildren(node('p', ({ pending: 'Waiting for community approval.', approved: 'Approved. Waiting for project download.', admitted: 'Admitted. Waiting for community synchronization.', waiting: 'Waiting for approval and synchronization.', joined: 'Community joined.', ready: 'Project ready to open.', complete: 'Project joined.', denied: 'Membership was denied.', rejected: 'The request was rejected.', conflict: 'The request needs a fresh review.' })[value.phase] || 'Synchronizing invitation…')); // NEW
            if (value.joinId && ['ready', 'complete'].includes(value.phase)) details.append(button('Open project', async () => { panel.element.close(); await root.TrellisGardenHome.finishInvitation(ui, value.joinId); }, panel.status)); // NEW
        } // NEW
        async function poll() { if (stopped || !panel.element.isConnected) return; try { draw(await root.trellisInvitations.poll({ id: value.id })); } catch (error) { panel.status.textContent = error.message; } if (!stopped && !['joined', 'complete', 'denied', 'rejected', 'conflict'].includes(value.phase)) timer = setTimeout(poll, 3000); } // NEW
        panel.element.addEventListener('close', () => { stopped = true; clearTimeout(timer); }, { once: true }); draw(value); timer = setTimeout(poll, 1000); // NEW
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
    function showLink(value, host) { linkView(value, host); } // NEW
    root.TrellisInvitations = Object.freeze({ open, inbox, progress, shareProject, showLink }); // NEW
})(window); // NEW
