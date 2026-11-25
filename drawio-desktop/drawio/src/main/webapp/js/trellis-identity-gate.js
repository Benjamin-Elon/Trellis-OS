/** Desktop authentication boundary. Project permissions remain owned by the existing opening flow. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const enabled = () => typeof root.trellisIdentity?.getStartupState === 'function'; // NEW
    function node(tag, text, className) { const item = document.createElement(tag); if (text) item.textContent = text; if (className) item.className = className; return item; } // NEW
    function action(label, run, variant = 'open') { const control = node('button', label, 'geBtn'); control.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(control, variant); if (run) control.addEventListener('click', run); return control; } // NEW
    function field(label, type = 'text') { const wrap = node('label', null, 'trellis-home-field'), control = node('input'); control.type = type; control.setAttribute('aria-label', label); wrap.append(node('span', label), control); return { wrap, control }; } // NEW
    function feedback(host, error) { host.textContent = error?.message || error || ''; host.setAttribute('data-feedback-tone', error ? 'error' : ''); } // NEW
    function isReady(ui) { return !enabled() || ui.__trellisIdentityGate?.ready === true; } // NEW

    /** Install once after the Home module, before startup recovery or argument-driven loading. */ // NEW
    function install(ui) { // NEW
        if (!enabled() || ui.__trellisIdentityGate) return ui.__trellisIdentityGate; // NEW
        const controller = ui.__trellisIdentityGate = { ui, ready: false, session: null, version: 0, busy: false, originalSplash: ui.showSplash.bind(ui) }; // NEW
        ui.showSplash = function() { const args = arguments; if (controller.ready) return controller.originalSplash(...args); return ensure(ui).then(() => { if (!controller.pendingOpen && !ui.getCurrentFile()) return controller.originalSplash(...args); }); }; // NEW
        if (ui.checkDrafts) { const check = ui.checkDrafts; ui.checkDrafts = function() { const args = arguments; if (controller.ready) return check.apply(ui, args); return ensure(ui).then(() => { if (!controller.pendingOpen && !ui.getCurrentFile()) return check.apply(ui, args); }); }; } // NEW: resumed native startup owns its recovery discovery, even before its pending request releases.
        return controller; // NEW
    } // NEW
    /** Keep one promise across login, licensing, and retries so the original opening resumes once. */ // NEW
    function ensure(ui) { // NEW
        if (!enabled()) return Promise.resolve(); // NEW
        const controller = install(ui); if (controller.ready && !controller.discardError) return Promise.resolve(); // NEW
        if (!controller.pending) { controller.pending = new Promise(resolve => { controller.resolve = resolve; }); void refresh(controller); } // NEW
        return controller.pending; // NEW
    } // NEW
    function removeScreen(controller) { // NEW
        controller.wizard?.stopNarration?.(); controller.wizard = null; controller.removeFocus?.(); controller.chrome?.trellisSplashCleanup?.(); controller.overlay?.remove(); controller.overlay = null; controller.chrome = null; // NEW
        if (!controller.ui.dialog?.container?.querySelector('.trellis-splash-root')) controller.ui.container?.classList.remove('trellis-splash-active'); // NEW
    } // NEW
    /** The gate owns a blocking surface independent of dismissible editor dialog stacks. */ // NEW
    function screen(controller, title, subtitle) { // NEW
        removeScreen(controller); controller.version++; // NEW
        const overlay = node('div', null, 'trellis-identity-gate trellis-surfaces'), backdrop = node('div', null, 'geBackground trellis-splash-backdrop'), panel = node('section', null, 'trellis-identity-gate-panel'), body = node('div', null, 'trellis-identity-gate-body'); // NEW
        overlay.dataset.trellisSurfaceTheme = 'parchment'; overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', title); panel.tabIndex = -1; // NEW
        const brand = node('div', null, 'trellis-splash-identity'), copy = node('div', null, 'trellis-splash-brand-copy'); copy.append(node('div', 'Trellis OS', 'trellis-splash-title'), node('div', 'Plan Gardens. Grow Communities.', 'trellis-splash-tagline')); brand.append(node('div', null, 'trellis-splash-brand-mark'), copy); // NEW
        panel.append(brand, node('h1', title), node('p', subtitle || '', 'trellis-identity-gate-intro'), body); overlay.append(backdrop, panel); document.body.append(overlay); controller.overlay = overlay; controller.body = body; controller.panel = panel; // NEW
        controller.chrome = { container: panel, bg: backdrop }; root.TrellisSplashEnhancements?.decorateOuterDialog(controller.ui, { container: panel, isTrellisLicenseWizardComplete: () => true }, controller.chrome); // NEW
        panel.classList.remove('trellis-splash-dialog'); // NEW: gate sizing includes the full viewport, including the toolbar.
        overlay.addEventListener('keydown', event => { // NEW
            if (event.key === 'Tab') { // NEW
                const controls = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href]')].filter(item => !item.closest('[hidden]') && (!item.closest('details:not([open])') || item.tagName === 'SUMMARY')); // NEW
                const first = controls[0] || panel, last = controls.at(-1) || panel; if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) { event.preventDefault(); first.focus(); } // NEW
            } // NEW
            if (event.key === 'Escape') event.preventDefault(); event.stopPropagation(); // NEW
        }); // NEW
        for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick', 'keypress', 'keyup']) overlay.addEventListener(type, event => event.stopPropagation()); // NEW
        const retainFocus = event => { if (!overlay.contains(event.target)) panel.focus(); }; document.addEventListener('focusin', retainFocus, true); controller.removeFocus = () => document.removeEventListener('focusin', retainFocus, true); // NEW: background plugin callbacks cannot move keyboard focus outside the gate.
        panel.focus(); return body; // NEW
    } // NEW
    function complete(controller, state) { // NEW
        if (!state.session || state.licenseStatus !== 'accepted') throw new Error('Login and license acceptance must finish before continuing.'); // NEW
        controller.session = state.session; controller.ready = true; controller.logoutNotice = null; controller.ui.__trellisIdentityLicense = state.license; // NEW
        const home = controller.ui.__trellisGardenHome; if (home) home.session = state.session; // NEW
        removeScreen(controller); const resolve = controller.resolve; controller.pending = controller.resolve = null; resolve?.(); // NEW
    } // NEW
    async function refresh(controller) { // NEW
        const body = screen(controller, 'Opening Trellis…', 'Checking your saved login and identity license.'); body.setAttribute('aria-live', 'polite'); const version = controller.version, sessionEpoch = controller.sessionEpoch; // NEW
        try { // NEW
            const state = await root.trellisIdentity.getStartupState(); if (version !== controller.version) return; // NEW
            if (sessionEpoch !== controller.sessionEpoch) return refresh(controller); // NEW: a late restored-session reply cannot override a subsequent lock event.
            controller.session = state.session; if (controller.ui.__trellisGardenHome) controller.ui.__trellisGardenHome.session = state.session; // NEW
            if (controller.discardError) { showDiscardFailure(controller); return; } // NEW
            if (!state.session) return showLogin(controller); // NEW
            if (state.licenseStatus !== 'accepted') return showLicense(controller, false); // NEW
            complete(controller, state); // NEW
        } catch (error) { if (version === controller.version) { feedback(body, error); body.append(action('Retry', () => refresh(controller), 'neutral'), action('Quit Trellis', () => root.electron.request({ action: 'exit' }), 'close')); } } // NEW
    } // NEW
    /** Form submission owns navigation; status events cannot erase credentials while awaiting IPC. */ // NEW
    async function submit(controller, host, work, after) { // NEW
        if (controller.busy) return; const version = controller.version; controller.busy = true; const controls = [...controller.panel.querySelectorAll('button')], disabled = controls.map(control => control.disabled); controls.forEach(control => { control.disabled = true; }); feedback(host, ''); // NEW
        try { await work(); if (version === controller.version) await after(); } catch (error) { if (version === controller.version) feedback(host, error); } // NEW
        finally { controller.busy = false; controls.forEach((control, index) => { control.disabled = disabled[index]; }); } // NEW
    } // NEW
    async function showLogin(controller) { // NEW
        const body = screen(controller, 'Welcome back', 'Log in to your Trellis identity to continue.'), formHost = node('div', null, 'trellis-home-panel'), status = node('p'); status.setAttribute('role', 'status'); body.append(formHost, status); const version = controller.version; // NEW
        if (controller.logoutNotice) { const notice = node('p', controller.logoutNotice); notice.setAttribute('role', 'status'); formHost.before(notice); } // NEW
        const alternatives = node('div', null, 'trellis-identity-gate-actions'); alternatives.append(action('Create identity', () => showLicense(controller, true), 'add'), action('Connect existing identity', () => showConnect(controller))); body.append(alternatives, node('p', 'Your identity works offline on this device.', 'trellis-home-muted'), action('Quit Trellis', () => root.electron.request({ action: 'exit' }), 'close')); // NEW
        try { // NEW
            const data = await root.trellisIdentity.list(); if (version !== controller.version) return; // NEW
            if (data.session) return refresh(controller); // NEW
            const identities = data.identities.filter(identity => !identity.error && !identity.revoked); // NEW
            if (!identities.length) { formHost.append(node('p', 'No identity is installed on this device. Create one or connect an existing identity to get started.')); alternatives.querySelector('button').focus(); return; } // NEW
            root.TrellisGardenHome.mountIdentityLogin(formHost, data.identities, { status, onBusy: busy => { controller.busy = busy; alternatives.querySelectorAll('button').forEach(control => { control.disabled = busy; }); }, onCancel: () => showLogin(controller), onSuccess: result => { controller.ui.__trellisGardenHome.persistenceWarning = result?.persistenceWarning || null; return refresh(controller); } }); // NEW
            const cancel = [...formHost.querySelectorAll('button')].find(control => control.textContent === 'Cancel'); cancel?.remove(); // NEW: startup has no dismiss-to-editor action.
        } catch (error) { if (version === controller.version) { feedback(status, error); formHost.append(action('Retry login', () => showLogin(controller), 'neutral')); } } // NEW
    } // NEW
    function oldLicense() { try { return JSON.parse(root.localStorage.getItem('trellis.licenseWizard.v2')); } catch (_) { return null; } } // NEW
    /** Reuse the complete existing oath ritual; only its storage and completion destination change. */ // NEW
    function showLicense(controller, creating, changing = false) { // NEW
        const body = screen(controller, creating ? 'Create an identity' : 'Complete your identity license', creating ? 'Step 1 of 2 · License & oath' : 'Complete licensing once for this identity and its connected devices.'), version = controller.version, owner = controller.session; // NEW
        const wizard = new root.SplashDialog(controller.ui, { license: null, prefill: controller.draftLicense || controller.ui.__trellisIdentityLicense || oldLicense(), onComplete: async license => { // NEW
            if (version !== controller.version) return; // NEW
            if (creating) { controller.draftLicense = license; showCreate(controller); return; } // NEW
            controller.busy = true; // NEW
            try { // NEW
                await root.trellisIdentity.acceptLicense({ identityId: owner.identityId, generation: owner.generation, license }); if (version !== controller.version) return; // NEW
                const state = await root.trellisIdentity.getStartupState(); if (version !== controller.version) return; complete(controller, state); // NEW
                if (changing) { controller.ui.hideDialog(); controller.ui.showSplash(true); } // NEW
            } finally { controller.busy = false; } // NEW
        } }); // NEW
        controller.wizard = wizard; wizard.container.dataset.identityOnboarding = 'true'; body.append(wizard.container); const actions = wizard.container.querySelector('.trellis-splash-actions'); if (actions) actions.hidden = true; // NEW
        const back = action(changing ? 'Cancel' : creating ? 'Back to log in' : 'Log out', async () => { // NEW
            if (controller.busy) return; controller.draftLicense = null; // NEW
            if (changing) { removeScreen(controller); return; } // NEW
            if (creating) return showLogin(controller); // NEW
            try { await root.trellisIdentity.lock(); } catch (error) { feedback(message, error); } // NEW
        }, 'close'), message = node('p'); message.setAttribute('role', 'status'); body.append(back, message); // NEW
    } // NEW
    function showCreate(controller) { // NEW
        const body = screen(controller, 'Create your identity', 'Step 2 of 2 · Identity & password'), home = controller.ui.__trellisGardenHome, status = node('p'); status.setAttribute('role', 'status'); // NEW
        const paths = { personal: 'Personal / Noncommercial', education: 'Education / Nonprofit / Public-interest', commercial: 'Commercial / Client / Company', unsure: 'Not sure' }; body.append(node('p', '✓ License & oath complete · ' + paths[controller.draftLicense.path], 'trellis-identity-license-complete')); // NEW
        const form = node('form', null, 'trellis-home-panel trellis-home-form'), username = field('Username'), password = field('Password', 'password'), confirm = field('Confirm password', 'password'), city = root.TrellisGardenHome.homeCityField(home), keep = root.TrellisGardenHome.keepLoggedInField(); // NEW
        username.control.required = password.control.required = confirm.control.required = true; username.control.maxLength = 80; username.control.autocomplete = 'username'; password.control.autocomplete = confirm.control.autocomplete = 'new-password'; // NEW
        username.control.value = controller.draftUsername || ''; form.append(username.wrap, password.wrap, confirm.wrap, city.wrap, keep.wrap, node('p', 'Keep your password somewhere safe. You will use it to connect other devices.', 'trellis-home-muted')); // NEW
        const create = action('Create identity', null, 'add'); create.type = 'submit'; // NEW
        form.append(create); body.append(form, status, action('Back to license', () => { if (!controller.busy) { controller.draftUsername = username.control.value; password.control.value = confirm.control.value = ''; showLicense(controller, true); } }, 'neutral'), action('Cancel', () => { if (!controller.busy) { controller.draftLicense = controller.draftUsername = null; password.control.value = confirm.control.value = ''; showLogin(controller); } }, 'close')); // NEW
        form.addEventListener('submit', event => { // NEW
            event.preventDefault(); if (!form.reportValidity()) return; if (password.control.value !== confirm.control.value) { feedback(status, 'The passwords do not match.'); confirm.control.focus(); return; } // NEW
            void submit(controller, status, async () => { const result = await root.trellisIdentity.create({ username: username.control.value, password: password.control.value, homeCityId: city.value(), license: controller.draftLicense, keepLoggedIn: keep.control.checked }); password.control.value = confirm.control.value = ''; home.persistenceWarning = result?.persistenceWarning || null; controller.draftLicense = controller.draftUsername = null; }, () => refresh(controller)); // NEW
        }); username.control.focus(); // NEW
    } // NEW
    function showConnect(controller) { // NEW
        const body = screen(controller, 'Connect an existing identity', 'Use an existing device to approve this computer.'), status = node('p'), password = field('Identity password', 'password'), keep = root.TrellisGardenHome.keepLoggedInField(), form = node('form', null, 'trellis-home-panel trellis-home-form'); status.setAttribute('role', 'status'); password.control.required = true; password.control.autocomplete = 'current-password'; // NEW
        body.append(node('h2', '1 · Export a device request'), node('p', 'Save a request file from this computer.'), action('Export device request', () => submit(controller, status, async () => { const result = await root.trellisIdentity.createPairRequest({ deviceName: 'Desktop' }); await root.TrellisGardenHome.saveJson(result.request, 'trellis-device-request.json'); }, () => { feedback(status, 'Send the request file to your existing device.'); }), 'neutral')); // NEW
        body.append(node('h2', '2 · Approve on your existing device'), node('p', 'Open Account & devices in Trellis, approve the request, and export the approved setup.'), node('h2', '3 · Import approved setup')); // NEW
        form.append(password.wrap, keep.wrap); const connect = action('Import approved setup', null, 'add'); connect.type = 'submit'; form.append(connect); // NEW
        form.addEventListener('submit', event => { event.preventDefault(); if (!form.reportValidity()) return; let imported = false; void submit(controller, status, async () => { const setup = await root.TrellisGardenHome.chooseJson(() => form.isConnected); if (!setup) return; const result = await root.trellisIdentity.importSetup({ setup, password: password.control.value }); const unlocked = await root.trellisIdentity.unlock({ identityId: result.identityId, password: password.control.value, keepLoggedIn: keep.control.checked }); password.control.value = ''; controller.ui.__trellisGardenHome.persistenceWarning = unlocked?.persistenceWarning || null; imported = true; }, () => imported ? refresh(controller) : undefined); }); // NEW
        body.append(form, node('p', 'Your identity and completed license come with your approved setup.', 'trellis-home-muted'), status, action('Back to log in', () => { if (!controller.busy) { password.control.value = ''; showLogin(controller); } }, 'close')); // NEW
    } // NEW
    /** Only the first native request waits at the gate; later requests cannot silently replace it. */ // NEW
    async function openRequested(ui, options, resume) { // NEW
        const controller = install(ui); if (controller.ready && !controller.overlay) return resume(); // NEW
        if (!options.path && !options.create) { await ensure(ui); return controller.pendingOpen ? false : resume(); } // NEW: an ordinary startup must not occupy the slot reserved for the first actual file request.
        if (controller.pendingOpen || controller.ready && controller.overlay) { root.TrellisGardenHome.showEditorBusy(); return false; } // NEW
        controller.pendingOpen = true; // NEW
        try { await ensure(ui); return await resume(); } finally { controller.pendingOpen = false; } // NEW
    } // NEW
    /** Forced loss deliberately discards only the active document and its local draft. */ // NEW
    async function discardCurrent(controller) { // NEW
        const ui = controller.ui, file = ui.getCurrentFile(); ui.__trellisOpenOperation?.invalidate(); const home = ui.__trellisGardenHome; home?.accountPopover?.dispose(); home?.confirmation?.invalidate(); // NEW
        root.Trellis?.users?.logout?.({ forced: true }); // NEW: reuse author invalidation and registered-editor discard before closing the model.
        if (file) { // NEW
            if (file.saveDraftThread != null) root.clearTimeout(file.saveDraftThread); file.saveDraft = function() {}; // NEW: detached draft timers cannot resurrect discarded edits.
            const draft = !file.__trellisDisableDrafts && file.fileObject?.draftFileName; // NEW
            if (draft) await new Promise((resolve, reject) => root.electron.request({ action: 'deleteFile', file: draft }, resolve, reject)); // NEW
            file.setModified?.(false); await ui.fileLoaded(null, true); // NEW
        } // NEW
        for (let count = 0; ui.dialog && count < 20; count++) { const previous = ui.dialog; ui.hideDialog(); if (previous === ui.dialog) break; } // NEW
    } // NEW
    function showDiscardFailure(controller) { const body = screen(controller, 'Trellis is locked', 'Unsaved changes could not be completely discarded. Resolve this before continuing.'); feedback(body, controller.discardError); body.append(action('Retry cleanup', async () => { try { await discardCurrent(controller); controller.discardError = null; await refresh(controller); } catch (error) { controller.discardError = error; showDiscardFailure(controller); } }, 'neutral')); } // NEW
    async function statusChanged(ui, value) { // NEW
        const controller = install(ui); if (!controller) return; // NEW
        if (!value.session) controller.sessionEpoch = (controller.sessionEpoch || 0) + 1; // NEW
        if (!value.session && !controller.session && !controller.ready && !ui.getCurrentFile()) return; // NEW: duplicate logged-out transport events cannot erase onboarding drafts.
        if (value.session) { if (!controller.busy && controller.session && (value.session.identityId !== controller.session.identityId || value.session.generation !== controller.session.generation)) { controller.ready = false; await ensure(ui); } return; } // NEW
        if (controller.losingSession) return controller.losingSession; // NEW
        const hadProject = !!ui.getCurrentFile(); controller.logoutNotice = value.reason === 'logout' ? 'You are logged out.' : (value.reason === 'device-revoked' ? 'This device was removed from your identity.' : value.reason === 'password-changed' ? 'Your identity password changed on another device.' : 'You were logged out.') + (hadProject ? ' Unsaved changes were discarded.' : ' Log in to continue.'); // NEW
        const returnHome = !controller.pending; if (returnHome) { controller.pending = new Promise(resolve => { controller.resolve = resolve; }); void controller.pending.then(() => { if (!controller.pendingOpen && !ui.getCurrentFile()) ui.showSplash(true); }); } // NEW
        controller.ready = false; controller.session = null; controller.draftLicense = controller.draftUsername = null; ui.__trellisIdentityLicense = null; screen(controller, 'Trellis is locked', 'Log in to continue. Unsaved changes have been discarded.'); // NEW
        controller.losingSession = (async () => { try { await discardCurrent(controller); if (ui.__trellisGardenHome) ui.__trellisGardenHome.session = null; await refresh(controller); } catch (error) { controller.discardError = error; showDiscardFailure(controller); } finally { controller.losingSession = null; } })(); // NEW
        return controller.losingSession; // NEW
    } // NEW
    function changeLicense(ui) { const controller = install(ui); if (!controller.ready || controller.overlay) return; showLicense(controller, false, true); } // NEW
    root.TrellisIdentityGate = { enabled, install, ensure, isReady, openRequested, statusChanged, changeLicense }; // NEW
})(window); // NEW
