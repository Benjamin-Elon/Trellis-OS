/** Device connection presentation shares native enrollment across the account menu and identity gate. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; }; // NEW
    const button = (label, action, variant = 'open', tooltip) => { const value = node('button', label); value.type = 'button'; if (tooltip) value.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(value, variant); value.addEventListener('click', action); return value; }; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    /** Clear identity-owned presentation and detach listeners when its host closes or its identity session changes. */ // NEW
    function watchIdentity(host, changed, { allowEnrollment = false } = {}) { // NEW
        let disposed = false, owner, initialized = false, sequence = 0; // NEW
        function expire() { if (disposed) return; dispose(); changed(); } // NEW
        async function inspect() { const token = ++sequence, next = await root.trellisIdentity?.getSession(); if (disposed || token !== sequence) return; if (!initialized) { owner = next; initialized = true; } else if (allowEnrollment && !owner && next) owner = next; else if (owner?.identityId !== next?.identityId || owner?.generation !== next?.generation) expire(); } // NEW
        const offLocked = root.trellisIdentity?.onLocked(expire), offStatus = root.trellisIdentity?.onStatus(() => void inspect().catch(expire)); // NEW
        const observer = new MutationObserver(() => { if (!host.isConnected) dispose(); }); observer.observe(document.body, { childList: true, subtree: true }); // NEW
        function dispose() { if (disposed) return; disposed = true; ++sequence; offLocked?.(); offStatus?.(); observer.disconnect(); } // NEW
        const ready = inspect().catch(expire); return { dispose, ready }; // NEW
    } // NEW
    function mount(host, { role = 'author', link, onComplete = () => {} } = {}) { // NEW
        const service = root.trellisConnections, status = node('p'), details = node('section'), controls = node('div'); // NEW
        status.setAttribute('role', 'status'); host.classList.add('trellis-surfaces'); host.dataset.trellisSurface = 'section'; host.append(details, controls, status); let current, timer, stopped = false, working = false; // CHANGE
        const scope = watchIdentity(host, () => { dispose(); details.replaceChildren(); controls.replaceChildren(); status.textContent = 'Your identity changed. Reopen device setup.'; }, { allowEnrollment: role === 'requester' || !!link }); // CHANGE
        async function perform(action) { if (working || stopped) return; working = true; for (const control of controls.querySelectorAll('button')) { control.dataset.connectionTitle = control.title; control.title = 'Wait for the connection operation to finish.'; control.disabled = true; } try { const result = await action(); if (!stopped && host.isConnected && result) draw(result); } catch (error) { if (!stopped) status.textContent = error.message; } finally { working = false; for (const control of controls.querySelectorAll('button')) { control.disabled = false; if (control.dataset.connectionTitle !== undefined) { control.title = control.dataset.connectionTitle; delete control.dataset.connectionTitle; } } } } // NEW // CHANGE: P2 tooltip scope and prerequisites.
        function schedule() { clearTimeout(timer); if (!stopped && current && !['complete'].includes(current.phase)) timer = setTimeout(async () => { if (!host.isConnected) { dispose(); return; } await perform(() => service.poll({ id: current.id })); schedule(); }, 2000); } // NEW
        function draw(value) { // NEW
            if (current && JSON.stringify(current) === JSON.stringify(value)) return; // NEW: background polls retain selected links, keyboard focus and confirmation ownership.
            current = value; details.replaceChildren(); controls.replaceChildren(); // NEW
            if (value.phase === 'complete') { status.textContent = 'Connected. Your identity and field work sync automatically.' + (value.warning ? ' ' + value.warning : ''); clearTimeout(timer); onComplete(value); return; } // NEW
            if (value.qr) { const image = node('img'); image.src = value.qr; image.alt = 'Scan in Trellis Field to connect this device'; image.style.cssText = 'max-width:100%;image-rendering:pixelated'; details.append(image); } // NEW
            if (value.link) { // CHANGE
                const label = node('label', value.role === 'requester' ? 'Open this link on your signed-in computer' : 'Connection link'), input = node('input'); input.readOnly = true; input.value = value.link; input.style.width = '100%'; label.append(input); // CHANGE
                details.append(label, button('Copy connection link', async () => { // CHANGE: false legacy-copy results need the same fallback as denied clipboard writes.
                    try { // NEW
                        input.select(); // NEW
                        if (root.navigator.clipboard?.writeText) await root.navigator.clipboard.writeText(value.link); // NEW
                        else if (!document.execCommand?.('copy')) throw new Error('Clipboard unavailable'); // NEW
                        if (!stopped && host.isConnected) status.textContent = 'Connection link copied.'; // NEW
                    } catch (_) { // NEW
                        if (stopped || !input.isConnected) return; // NEW
                        input.focus(); input.select(); status.textContent = 'Copy was unavailable. The complete link is selected; use your copy shortcut.'; // NEW
                    } // NEW
                })); // CHANGE
            } // CHANGE
            if (value.code) details.append(node('p', 'Confirmation code: ' + value.code)); // NEW
            if (value.phase === 'review') { // NEW
                details.append(node('p', 'Connect ' + (value.device?.name || 'this device') + '? Check that its code matches.')); // NEW
                controls.append(button('Connect device', () => void perform(() => service.approve({ id: value.id, code: value.code })), 'add', 'Connect ' + (value.device?.name || 'this device') + ' after checking that its confirmation code matches.')); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            } // NEW
            controls.append(button('Cancel connection', () => void perform(async () => { await service.cancel({ id: value.id }); dispose(); details.replaceChildren(); controls.replaceChildren(); status.textContent = 'Connection cancelled.'; }), 'close', "Cancel this pending device connection.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            status.textContent = value.phase === 'review' ? 'Waiting for your approval.' : value.phase === 'approved' ? 'Approved. Waiting for the new device.' : 'Keep both devices open while connecting.'; // NEW
        } // NEW
        async function start() { // NEW
            await scope.ready; if (stopped) return; if (!service) { status.textContent = 'Device connections are available in Trellis desktop.'; return; } // CHANGE
            await perform(async () => link ? service.connect({ link }) : (await service.resume({ role })) || service.begin({ role })); schedule(); // NEW
        } // NEW
        function dispose() { stopped = true; clearTimeout(timer); scope.dispose(); } // CHANGE
        void start(); return dispose; // NEW
    } // NEW
    const installed = new WeakSet(); // NEW
    function install(ui) { // NEW
        if (installed.has(ui) || !root.trellisConnections) return; installed.add(ui); // NEW
        let draining = false, timer; // CHANGE
        const retry = () => { clearTimeout(timer); timer = setTimeout(() => void drain(), 500); }; // NEW
        async function drain() { // NEW
            if (draining) return; draining = true; // NEW
            try { // CHANGE
                if ((ui.dialog && !document.querySelector('.trellis-projects-root, .trellis-splash-root')) ||
                    ui.__trellisGardenHome?.confirmation || document.querySelector('dialog[open]')) { retry(); return; }
                const link = await root.trellisConnections.takeLink({ communityOnly: !!ui.dialog });
                if (!link) { if (link === false) retry(); return; }
                const type = await root.trellisInvitations?.classify({ link }); // CHANGE
                if (type && type.kind !== 'pairing') { await root.TrellisInvitations.open(ui, link); retry(); return; } // CHANGE
                if (type?.direction !== 'request') await root.TrellisIdentityGate.ensure(ui); // CHANGE
                const dialog = node('dialog'), host = node('section'), close = button('Close', () => dialog.close(), 'close'); dialog.classList.add('trellis-surfaces'); dialog.dataset.trellisSurface = 'canvas'; dialog.append(node('h2', 'Connect a device'), host, close); document.body.append(dialog); // CHANGE
                const dispose = mount(host, { link }); dialog.addEventListener('close', () => { dispose(); dialog.remove(); retry(); }, { once: true }); dialog.showModal(); // CHANGE
            } catch (error) { ui.handleError(error); retry(); } finally { draining = false; } // CHANGE
        } // NEW
        root.addEventListener('unload', () => clearTimeout(timer), { once: true }); // NEW
        root.trellisConnections.onLink(() => void drain()); queueMicrotask(() => void drain()); // NEW
    } // NEW
    root.TrellisConnections = Object.freeze({ mount, install, watchIdentity }); // CHANGE
})(window); // NEW
