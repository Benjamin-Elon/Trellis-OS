/** Desktop authentication boundary. Project permissions remain owned by the existing opening flow. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const enabled = () => typeof root.trellisIdentity?.getStartupState === 'function'; // NEW
    function node(tag, text, className) { const item = document.createElement(tag); if (text) item.textContent = text; if (className) item.className = className; return item; } // NEW
    function action(label, run, variant = 'open', options) { const control = node('button', label, 'geBtn'); control.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(control, variant, options); if (run) control.addEventListener('click', run); return control; } // NEW
    function field(label, type = 'text') { const wrap = node('label', null, 'trellis-home-field'), control = node('input'); control.type = type; control.setAttribute('aria-label', label); wrap.append(node('span', label), control); return { wrap, control }; } // NEW
    /** Keep visibility local to this attempt; toggling never submits or replaces the password input. */ // NEW
    function passwordVisibility(input) { // NEW
        const host = node('span', null, 'trellis-identity-password'), toggle = action('', null, 'neutral'), icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); // NEW
        icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); path.setAttribute('d', 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6'); icon.append(path); toggle.append(icon); // NEW
        input.type = 'password'; input.id ||= 'trellis-password-' + (++passwordVisibility.sequence); toggle.setAttribute('aria-controls', input.id); toggle.setAttribute('aria-label', 'Show ' + input.getAttribute('aria-label').toLowerCase()); toggle.setAttribute('aria-pressed', 'false'); toggle.title = toggle.getAttribute('aria-label'); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        input.closest('label').htmlFor = input.id; input.replaceWith(host); host.append(input, toggle); toggle.addEventListener('click', () => { const visible = input.type === 'password'; input.type = visible ? 'text' : 'password'; toggle.setAttribute('aria-pressed', String(visible)); toggle.setAttribute('aria-label', (visible ? 'Hide ' : 'Show ') + input.getAttribute('aria-label').toLowerCase()); toggle.title = toggle.getAttribute('aria-label'); }); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    } // NEW
    passwordVisibility.sequence = 0; // NEW
    /** Informational progress never offers a route around acceptance. */ // NEW
    function progress(controller, step) { // NEW
        const indicator = node('ol', null, 'trellis-identity-progress'); indicator.setAttribute('aria-label', 'Create identity progress'); // NEW
        for (const [index, label] of ['License & oath', 'Identity & password'].entries()) { const item = node('li', label); item.dataset.step = String(index + 1); if (index + 1 === step) item.setAttribute('aria-current', 'step'); if (index + 1 < step) item.dataset.complete = 'true'; indicator.append(item); } controller.heading.before(indicator); // CHANGE
    } // NEW
    function view(controller, name, title) { controller.panel.dataset.onboardingScreen = name; if (title) { controller.heading.textContent = title; controller.overlay.setAttribute('aria-label', title); } controller.body.scrollTop = 0; } // NEW
    function feedback(host, error) { host.textContent = error?.message || error || ''; host.setAttribute('data-feedback-tone', error ? 'error' : ''); if (error) host.scrollIntoView?.({ block: 'nearest' }); } // CHANGE: footer submissions must reveal feedback inside the scrolling body.
    function isReady(ui) { return !enabled() || ui.__trellisIdentityGate?.ready === true; } // NEW

    /** Install once after the Home module, before startup recovery or argument-driven loading. */ // NEW
    function install(ui) { // NEW
        root.TrellisConnections?.install(ui); // NEW
        if (!enabled() || ui.__trellisIdentityGate) return ui.__trellisIdentityGate; // NEW
        const controller = ui.__trellisIdentityGate = { ui, ready: false, session: null, version: 0, busy: false, originalSplash: ui.showSplash.bind(ui) }; // NEW
        controller.loading = root.TrellisLoading?.startup && !root.TrellisLoading.startup.ended ? root.TrellisLoading.startup : root.TrellisLoading?.begin('identity-load'); // CHANGE
        if (ui.editor?.graph?.addListener && ui.addListener) root.TrellisPreferences?.installPageAids(ui); // NEW: retain the existing personal view controller alongside live inherited settings.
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
        stopLoading(controller); // CHANGE: detached screens must not announce a slow operation later.
        controller.profileFields?.dispose(); controller.profileFields = null; // NEW: detached setup screens must release crop listeners and drafts.
        controller.wizard?.stopNarration?.(); controller.wizard = null; controller.removeFocus?.(); controller.chrome?.trellisSplashCleanup?.(); controller.overlay?.remove(); controller.overlay = null; controller.chrome = null; // NEW
        if (!controller.ui.dialog?.container?.querySelector('.trellis-splash-root')) controller.ui.container?.classList.remove('trellis-splash-active'); // NEW
    } // NEW
    /** The gate owns a blocking surface independent of dismissible editor dialog stacks. */ // NEW
    function screen(controller, title, subtitle, waitForVisuals = false) { // CHANGE
        removeScreen(controller); controller.version++; // NEW
        const overlay = node('div', null, 'trellis-identity-gate trellis-surfaces'), backdrop = node('div', null, 'geBackground trellis-splash-backdrop'), panel = node('section', null, 'trellis-identity-gate-panel'), body = node('div', null, 'trellis-identity-gate-body'); // NEW
        overlay.dataset.trellisSurfaceTheme = 'parchment'; overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', title); panel.tabIndex = -1; // NEW
        const brand = node('div', null, 'trellis-splash-identity'), copy = node('div', null, 'trellis-splash-brand-copy'); copy.append(node('div', 'TrellisOS', 'trellis-splash-title'), node('div', 'Plan Gardens. Grow Communities.', 'trellis-splash-tagline')); brand.append(node('div', null, 'trellis-splash-brand-mark'), copy); // NEW
        const header = node('header', null, 'trellis-identity-gate-header'), heading = node('h1', title), footer = node('footer', null, 'trellis-identity-gate-footer'); header.append(brand, heading, node('p', subtitle || '', 'trellis-identity-gate-intro')); panel.append(header, body, footer); overlay.append(backdrop, panel); document.body.append(overlay); Object.assign(controller, { overlay, body, panel, header, heading, footer }); // CHANGE
        controller.chrome = { container: panel, bg: backdrop }; root.TrellisSplashEnhancements?.decorateOuterDialog(controller.ui, { container: panel, isTrellisLicenseWizardComplete: () => true }, controller.chrome, { waitForVisuals }); // CHANGE
        panel.classList.remove('trellis-splash-dialog'); // NEW: gate sizing includes the full viewport, including the toolbar.
        overlay.addEventListener('keydown', event => { // NEW
            if (event.key === 'Tab') { // NEW
                const controls = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, a[href]')].filter(item => !item.closest('[hidden]') && (!item.closest('details:not([open])') || item.tagName === 'SUMMARY')); // CHANGE
                const first = controls[0] || panel, last = controls.at(-1) || panel; if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) { event.preventDefault(); first.focus(); } // NEW
            } // NEW
            if (event.key === 'Escape') event.preventDefault(); event.stopPropagation(); // NEW
        }); // NEW
        for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick', 'keypress', 'keyup']) overlay.addEventListener(type, event => event.stopPropagation()); // NEW
        const retainFocus = event => { if (!overlay.contains(event.target)) panel.focus(); }; document.addEventListener('focusin', retainFocus, true); controller.removeFocus = () => document.removeEventListener('focusin', retainFocus, true); // NEW: background plugin callbacks cannot move keyboard focus outside the gate.
        // Startup can wait for authentication before the editor reaches its own splash handoff.
        // The identity panel is ready to take focus, including during credential discovery.
        const startup = document.querySelector('#geInfo.trellis-startup-splash');
        if (startup) root.TrellisStartupSplash?.ready(startup, controller.ui);
        if (!waitForVisuals) void controller.loading?.pauseForInput('identity-input'); // NEW
        panel.focus(); return body; // NEW
    } // NEW
    /** One fixed message spans credentials, identity discovery and visual preparation without restarting the dots. */ // CHANGE
    function startLoading(controller) { // CHANGE
        controller.loading ||= root.TrellisLoading?.startup && !root.TrellisLoading.startup.ended ? root.TrellisLoading.startup : root.TrellisLoading?.begin('identity-load'); void controller.loading?.resume(); // CHANGE: late-installed gates still adopt and eventually release native bootstrap ownership.
        const body = screen(controller, 'Trellis', null, true), version = controller.version, dots = node('span', null, 'trellis-identity-loading-dots'); // CHANGE
        view(controller, 'loading'); controller.panel.classList.add('trellis-identity-loading'); body.setAttribute('aria-busy', 'true'); // NEW: keep live header statuses outside the busy content region.
        controller.heading.setAttribute('aria-live', 'polite'); controller.heading.setAttribute('aria-atomic', 'true'); dots.setAttribute('aria-hidden', 'true'); // CHANGE
        const ending = node('span'); ending.style.whiteSpace = 'nowrap'; ending.append(document.createTextNode('credentials'), dots); // NEW: keep the animated dots beside the final word on narrow screens.
        for (let index = 0; index < 3; index++) dots.append(node('span', '.')); controller.heading.replaceChildren(document.createTextNode('Loading user '), ending); controller.heading.setAttribute('aria-label', 'Loading user credentials…'); // CHANGE
        controller.header.querySelector('.trellis-identity-gate-intro').hidden = true; body.setAttribute('aria-live', 'polite'); // CHANGE: the heading is the sole loading-step announcement.
        controller.footer.append(action('Quit Trellis', () => root.electron.request({ action: 'exit' }), 'close')); // NEW
        const slow = node('p', null, 'trellis-home-muted trellis-identity-loading-slow'); slow.setAttribute('role', 'status'); slow.hidden = true; controller.header.append(slow); // NEW
        controller.loadingTimer = root.setTimeout(() => { if (version === controller.version) { slow.hidden = false; slow.textContent = 'This is taking longer than expected…'; } }, 15000); // NEW
        return body; // NEW
    } // NEW
    /** Animation belongs to CSS; only the slow-operation notice requires a timer. */ // NEW
    function stopLoading(controller) { root.clearTimeout(controller.loadingTimer); controller.loadingTimer = null; controller.body?.removeAttribute('aria-busy'); controller.header?.querySelector('.trellis-identity-loading-slow')?.remove(); controller.heading?.removeAttribute('aria-live'); controller.heading?.removeAttribute('aria-atomic'); const intro = controller.header?.querySelector('.trellis-identity-gate-intro'); if (intro) intro.hidden = false; } // CHANGE
    /** Replace content in place so a ready backdrop never reloads during login reveal. */ // NEW
    function revealLogin(controller) { // NEW
        stopLoading(controller); controller.panel.classList.remove('trellis-identity-loading'); controller.heading.removeAttribute('aria-label'); // NEW
        void controller.loading?.pauseForInput('identity-login'); // NEW
        view(controller, 'login', 'Welcome back'); const intro = controller.header.querySelector('.trellis-identity-gate-intro'); intro.textContent = 'Log in to your Trellis identity to continue.'; intro.removeAttribute('role'); // NEW
        controller.body.replaceChildren(); controller.body.removeAttribute('aria-live'); controller.footer.replaceChildren(); // NEW
    } // NEW
    function loadingFailure(controller, error) { // NEW
        controller.chrome?.trellisSplashVisualCleanup?.(); // CHANGE: authentication recovery releases its previous splash resources.
        stopLoading(controller); view(controller, 'loading-error', 'Unable to open Trellis'); controller.heading.removeAttribute('aria-label'); controller.header.querySelector('.trellis-identity-gate-intro').textContent = 'Please retry or quit Trellis.'; // NEW
        void controller.loading?.pauseForInput('identity-retry'); // NEW
        feedback(controller.body, error); controller.footer.replaceChildren(action('Retry', () => refresh(controller), 'neutral'), action('Quit Trellis', () => root.electron.request({ action: 'exit' }), 'close')); // CHANGE
    } // NEW
    async function complete(controller, state) { // NEW
        if (!state.session || state.licenseStatus !== 'accepted') throw new Error('Login and license acceptance must finish before continuing.'); // NEW
        const version = controller.version, epoch = controller.sessionEpoch;
        const pending = controller.newProjectPreference;
        if (pending || !state.profileRequired) {
            await root.TrellisPreferences?.prepareSession(controller.ui, state.session);
            if (version !== controller.version || epoch !== controller.sessionEpoch) return;
            if (pending && pending.owner.identityId === state.session.identityId && pending.owner.generation === state.session.generation) {
                root.TrellisProjectLicense.projectDefaults(controller.ui)?.patch({ commercial: pending.commercial });
            }
            controller.newProjectPreference = null;
        }
        if (state.profileRequired) return showProfile(controller, state);
        controller.session = state.session; controller.ready = true; controller.logoutNotice = null; controller.ui.__trellisIdentityLicense = state.license; // CHANGE
        const home = controller.ui.__trellisGardenHome; if (home) home.session = state.session; // NEW
        removeScreen(controller); void controller.loading?.finish(); controller.loading = null; // CHANGE
        const resolve = controller.resolve; controller.pending = controller.resolve = null; resolve?.(); // NEW
    } // NEW
    async function refresh(controller) { // CHANGE
        startLoading(controller); const version = controller.version, sessionEpoch = controller.sessionEpoch; // CHANGE
        try { // NEW
            if (controller.loading) await controller.loading.ready; if (controller.loading) await controller.loading.resume(); // NEW
            const state = await root.trellisIdentity.getStartupState(); if (version !== controller.version) return; // NEW
            if (sessionEpoch !== controller.sessionEpoch) return refresh(controller); // NEW: a late restored-session reply cannot override a subsequent lock event.
            controller.session = state.session; if (controller.ui.__trellisGardenHome) controller.ui.__trellisGardenHome.session = state.session; // NEW
            if (controller.discardError) { showDiscardFailure(controller); return; } // NEW
            if (!state.session) return showLogin(controller, true); // CHANGE: keep loading through the second asynchronous read.
            if (state.licenseStatus !== 'accepted') return showLicense(controller, false); // NEW
            await complete(controller, state); // NEW
        } catch (error) { if (version === controller.version) loadingFailure(controller, error); } // CHANGE
    } // NEW
    /** Form submission owns navigation; status events cannot erase credentials while awaiting IPC. */ // NEW
    async function submit(controller, host, work, after) { // NEW
        if (controller.busy) return; const version = controller.version; controller.busy = true; const controls = [...controller.panel.querySelectorAll('button')], disabled = controls.map(control => control.disabled); controls.forEach(control => { control.disabled = true; }); feedback(host, ''); // NEW
        try { if (controller.loading) await controller.loading.ready; if (controller.loading) await controller.loading.resume(); await work(); if (version === controller.version) await after(); } catch (error) { if (version === controller.version) feedback(host, error); } // NEW
        finally { if (controller.overlay && !controller.panel.classList.contains('trellis-identity-loading')) void controller.loading?.pauseForInput('identity-input'); controller.busy = false; controls.forEach((control, index) => { control.disabled = disabled[index]; }); } // NEW
    } // NEW
    async function showLogin(controller, continuing = false) { // CHANGE
        if (!continuing) startLoading(controller); // CHANGE: continuing discovery retains the heading, animated dots and slow-loading timer.
        const version = controller.version; // NEW
        try { // NEW
            if (controller.loading) await controller.loading.ready; // NEW
            const data = await root.trellisIdentity.list(); if (version !== controller.version) return; // NEW
            if (data.session) return refresh(controller); // NEW
            await controller.chrome.trellisSplashVisualReady; if (version !== controller.version) return; // NEW
            const identities = data.identities.filter(identity => !identity.error && !identity.revoked); // NEW
            revealLogin(controller); const body = controller.body, formHost = node('div', null, 'trellis-home-panel'), status = node('p'); status.setAttribute('role', 'status'); body.append(formHost, status); // NEW
            if (controller.logoutNotice) { const notice = node('p', controller.logoutNotice); notice.setAttribute('role', 'status'); formHost.before(notice); } // CHANGE
            const alternatives = node('div', null, 'trellis-identity-gate-actions'); alternatives.append(action('Create identity', () => showLicense(controller, true), 'add'), action('Connect existing identity', () => showConnect(controller))); body.append(alternatives, node('p', 'Your identity works offline on this device.', 'trellis-home-muted')); // CHANGE
            const information = node('details', null, 'trellis-home-panel'); information.append(node('summary', 'License information & support'), node('p', 'Each person accepts the Trellis terms using their own identity. A project’s use category is recorded separately in Garden Settings. Ordinary commercial work is allowed. Written approval is required for publicly traded companies, their controlled entities and anyone acting for them, including for evaluation.')); // CHANGE
            for (const [label, href] of [['Explore Trellis', 'https://github.com/Benjamin-Elon/trellis-studio'], ['Contact us about licensing', 'mailto:Benjaminyelon@gmail.com?subject=TrellisOS%20licensing']]) { const link = node('a', label); link.href = href; link.target = '_blank'; link.rel = 'noopener'; information.append(link, document.createTextNode(' ')); } // CHANGE
            body.append(information); controller.footer.append(action('Quit Trellis', () => root.electron.request({ action: 'exit' }), 'close')); // CHANGE: logged-out information contains no saved signer's details.
            if (!identities.length) { view(controller, 'login', 'Welcome to Trellis'); controller.header.querySelector('.trellis-identity-gate-intro').textContent = 'Your garden planning starts with your own identity.'; formHost.append(node('h2', 'Let’s get you started'), node('p', 'No identity is installed on this device. Create one or connect an existing identity to get started.')); alternatives.querySelector('button').focus(); return; } // CHANGE
            root.TrellisGardenHome.mountIdentityLogin(formHost, data.identities, { status, onBusy: busy => { controller.busy = busy; if (version === controller.version) { controller.panel.querySelectorAll('.trellis-identity-gate-actions button,.trellis-identity-gate-footer button,.trellis-identity-password button').forEach(control => { control.disabled = busy; }); if (!busy && status.textContent) status.scrollIntoView?.({ block: 'nearest' }); } }, onCancel: () => showLogin(controller), onSuccess: result => { controller.ui.__trellisGardenHome.persistenceWarning = result?.persistenceWarning || null; return refresh(controller); } }); // CHANGE
            const cancel = [...formHost.querySelectorAll('button')].find(control => control.textContent === 'Cancel'); cancel?.remove(); // NEW: startup has no dismiss-to-editor action.
            passwordVisibility(formHost.querySelector('input[type=password]')); formHost.querySelector('button[type=submit]').classList.add('trellis-identity-login-submit'); // NEW
            formHost.querySelector('select').focus(); // NEW: the form is complete before it receives focus.
        } catch (error) { if (version === controller.version) loadingFailure(controller, error); } // CHANGE
    } // NEW
    /** Reuse the complete existing oath ritual; only its storage and completion destination change. */ // NEW
    function showLicense(controller, creating, changing = false) { // NEW
        const renewing = !creating && !changing;
        const title = renewing ? 'Updated License & Terms' : creating ? 'Welcome to Trellis' : 'License & oath';
        const introduction = renewing
            ? 'Trellis has updated its licensing terms. Please review and accept the updated terms to continue using your existing identity. Your gardens and account information will be preserved.'
            : creating ? 'A support structure for projects that grow food, people, and shared capacity.' : 'Review the license for this identity and its connected devices.';
        const body = screen(controller, title, introduction), version = controller.version, owner = controller.session;
        view(controller, 'introduction');
        if (creating) progress(controller, 1);
        const leave = action(changing ? 'Cancel' : creating ? 'Back to log in' : 'Log out', async () => { // NEW
            if (controller.busy) return; controller.draftCommercial = false; controller.draftLicense = controller.draftUsername = controller.draftCity = controller.draftKeep = null;
            if (changing) { removeScreen(controller); return; } if (creating) return showLogin(controller); // NEW
            try { await root.trellisIdentity.lock(); } catch (error) { feedback(message, error); } // NEW
        }, 'close'), message = node('p'); message.setAttribute('role', 'status'); // NEW
        // Keep the shared wizard mounted so its footer handlers survive stage changes.
        const signedIn = node('p', 'Signed in as ' + (owner?.username || ''), 'trellis-home-panel');
        const wizardHost = node('div');
        const preference = creating && root.TrellisProjectLicense?.preferenceField?.(controller.ui, true);
        const defaults = node('div', null, 'trellis-home-panel');
        if (preference) {
            preference.input.value = controller.draftCommercial ? 'commercial' : 'personal';
            preference.input.addEventListener('change', () => { controller.draftCommercial = preference.input.value === 'commercial'; });
            defaults.append(preference.label, node('p', 'Personal includes garden and household planning. Commercial adds sales and CSA tools. You can change this default on this device in User Preferences. It is separate from your signature.', 'trellis-home-muted'));
        }
        function renderStage(stage) {
            defaults.hidden = stage !== 'oath';
            wizardHost.hidden = !creating && stage === 'introduction';
            signedIn.hidden = !wizardHost.hidden;
        }
        const wizard = new root.SplashDialog(controller.ui, { personalAcceptance: true, onboarding: true, license: null, prefill: controller.draftLicense || (!creating ? controller.ui.__trellisIdentityLicense : null), onStage: (stage, controls) => {
            if (version !== controller.version) return;
            view(controller, stage, stage === 'oath' && !renewing ? 'License & oath' : title);
            renderStage(stage);
            controller.footer.replaceChildren(...(stage === 'oath' ? controls : [leave, ...controls]));
            controller.header.querySelector('.trellis-identity-gate-intro').textContent = stage === 'oath' ? 'Review the terms and read or listen to the oath.' : introduction;
            controller.heading.tabIndex = -1; controller.heading.focus();
        }, onComplete: async license => { // CHANGE: never prefill a new identity from installation-wide or another identity's details.
            if (version !== controller.version) return; // NEW
            if (creating) { controller.draftLicense = license; showCreate(controller); return; } // NEW
            controller.busy = true; // NEW
            try { // NEW
                await root.trellisIdentity.acceptLicense({ identityId: owner.identityId, generation: owner.generation, license }); if (version !== controller.version) return; // NEW
                const state = await root.trellisIdentity.getStartupState(); if (version !== controller.version) return; await complete(controller, state); // NEW
                if (changing) { controller.ui.hideDialog(); controller.ui.showSplash(true); } // NEW
            } finally { controller.busy = false; } // NEW
        } }); // NEW
        controller.wizard = wizard; wizard.container.dataset.identityOnboarding = 'true';
        const actions = wizard.container.querySelector('.trellis-splash-actions'); if (actions) actions.hidden = true;
        wizardHost.append(wizard.container);
        body.append(signedIn, wizardHost, message);
        if (preference) body.append(defaults);
        renderStage(controller.panel.dataset.onboardingScreen);
    } // NEW
    function showCreate(controller) { // NEW
        const body = screen(controller, 'Create your identity', 'Step 2 of 2 · Identity & password'), home = controller.ui.__trellisGardenHome, status = node('p'); status.setAttribute('role', 'status'); // NEW
        view(controller, 'creation'); progress(controller, 2); // NEW
        body.append(node('p', '✓ License & oath complete', 'trellis-identity-license-complete')); // CHANGE: the identity has no project category.
        const form = node('form', null, 'trellis-home-panel trellis-home-form'), username = field('Username'), password = field('Password', 'password'), confirm = field('Confirm password', 'password'), city = root.TrellisGardenHome.homeCityField(home, controller.draftCity, { onChange: selected => { controller.draftCity = selected; } }), keep = root.TrellisGardenHome.keepLoggedInField(); form.id = 'trellis-identity-create'; // CHANGE
        city.wrap.querySelector('.trellis-city-picker').addEventListener('toggle', () => { if (city.wrap.querySelector('details').open) city.wrap.scrollIntoView?.({ block: 'nearest' }); }); // NEW
        username.control.required = password.control.required = confirm.control.required = true; username.control.maxLength = 80; username.control.autocomplete = 'username'; password.control.autocomplete = confirm.control.autocomplete = 'new-password'; // NEW
        const signerName = controller.draftLicense.name.trim(); // NEW
        username.control.defaultValue = signerName.length <= username.control.maxLength ? signerName : ''; // NEW: never truncate a long name into a different username.
        if (controller.draftUsername != null) username.control.value = controller.draftUsername; // NEW
        form.append(username.wrap, password.wrap, confirm.wrap, city.wrap, keep.wrap, node('p', 'Keep your password somewhere safe. You will use it to connect other devices.', 'trellis-home-muted')); // CHANGE
        passwordVisibility(password.control); passwordVisibility(confirm.control); // NEW
        const create = action('Create identity', null, 'add', { filled: true }); create.type = 'submit'; create.setAttribute('form', form.id); create.classList.add('trellis-identity-primary'); // CHANGE
        body.append(form, status); const back = action('Back', () => { // CHANGE
            if (controller.busy) return; // NEW
            controller.draftUsername = username.control.value === username.control.defaultValue ? null : username.control.value; // NEW: follow corrections to the signer name until the username is edited.
            controller.draftKeep = keep.control.checked; password.control.value = confirm.control.value = ''; showLicense(controller, true); // CHANGE
        }, 'neutral'), cancel = action('Cancel', () => { if (!controller.busy) { controller.draftCommercial = false; controller.draftLicense = controller.draftUsername = controller.draftCity = controller.draftKeep = null; password.control.value = confirm.control.value = ''; showLogin(controller); } }, 'close'); controller.footer.append(back, cancel, create); if (controller.draftKeep != null) keep.control.checked = controller.draftKeep; // CHANGE
        form.addEventListener('submit', event => { // NEW
            event.preventDefault(); if (!form.reportValidity()) return; if (password.control.value !== confirm.control.value) { feedback(status, 'The passwords do not match.'); confirm.control.focus(); return; } // NEW
            void submit(controller, status, async () => {
                const result = await root.trellisIdentity.create({ username: username.control.value, password: password.control.value, homeCityId: city.value(), license: controller.draftLicense, keepLoggedIn: keep.control.checked });
                password.control.value = confirm.control.value = '';
                home.persistenceWarning = result?.persistenceWarning || null;
                controller.draftLicense = controller.draftUsername = controller.draftCity = controller.draftKeep = null;
                controller.session = result?.session || await root.trellisIdentity.getSession();
                if (controller.draftCommercial && controller.session) controller.newProjectPreference = { owner: controller.session, commercial: true };
                controller.draftCommercial = false;
            }, () => refresh(controller));
        }); username.control.focus(); // NEW
    } // NEW
    /** Saving or retrying a profile never calls identity creation again. */ // NEW
    async function showProfile(controller, startup) { // CHANGE
        const body = screen(controller, 'Your personal profile', 'Choose your display name to finish setup. Photo and other details are optional.'), version = controller.version, session = controller.session, status = node('p'); view(controller, 'profile'); status.setAttribute('role', 'status'); body.append(status); // CHANGE
        controller.footer.append(action('Quit Trellis', () => { if (!controller.busy) root.electron.request({ action: 'exit' }); }, 'close')); // CHANGE
        try { // NEW
            const nameChoices = await root.TrellisProfileUI.nameOptions(session, startup); // CHANGE
            const initial = await root.TrellisProfileUI.defaults(session, startup.license?.email); if (version !== controller.version) return; // CHANGE
            const fields = controller.profileFields = root.TrellisProfileUI.editor(body, initial, { nameChoices }), save = action('Save profile', null, 'add'); // CHANGE
            body.append(node('p', 'These details sync to your connected devices and are shared with linked projects.')); // CHANGE
            save.addEventListener('click', () => { if (version !== controller.version) return; const profile = (() => { try { return fields.value(); } catch (error) { feedback(status, error); } })(); if (!profile) return; void submit(controller, status, () => root.trellisIdentity.saveProfile({ identityId: session.identityId, generation: session.generation, profile }), () => { root.TrellisProfileUI.changed(session); return refresh(controller); }); }); controller.footer.append(save); // CHANGE
        } catch (error) { if (version === controller.version) { feedback(status, error); body.append(action('Retry profile', () => showProfile(controller), 'neutral')); } } // NEW
    } // NEW
    function showConnect(controller) { // CHANGE
        const body = screen(controller, 'Connect an existing identity', 'Open the connection link on a computer where you are already signed in.'), host = node('section'); view(controller, 'connection'); // CHANGE
        body.append(host); root.TrellisConnections.mount(host, { role: 'requester', onComplete: () => refresh(controller) }); // CHANGE
        controller.footer.append(action('Back to log in', () => { if (!controller.busy) showLogin(controller); }, 'close')); // CHANGE
    } // CHANGE
    /** Only the first native request waits at the gate; later requests cannot silently replace it. */ // NEW
    async function openRequested(ui, options, resume) { // NEW
        const controller = install(ui); if (controller.ready && !controller.overlay) return resume(); // NEW
        if (!options.path && !options.create) { await ensure(ui); return controller.pendingOpen ? false : resume(); } // NEW: an ordinary startup must not occupy the slot reserved for the first actual file request.
        if (controller.pendingOpen || controller.ready && controller.overlay) { root.TrellisGardenHome.showEditorBusy(); return false; } // NEW
        const openingVersion = controller.openingVersion || 0; // NEW
        controller.pendingOpen = true; // CHANGE
        try { await ensure(ui); return openingVersion === (controller.openingVersion || 0) ? await resume() : false; } finally { if (openingVersion === (controller.openingVersion || 0)) { controller.pendingOpen = false; } } // CHANGE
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
        if (value.session) { if (!controller.busy && controller.session && (value.session.identityId !== controller.session.identityId || value.session.generation !== controller.session.generation)) { controller.openingVersion = (controller.openingVersion || 0) + 1; controller.pendingOpen = false; controller.ready = false; if (controller.pending) await refresh(controller); else await ensure(ui); } return; } // CHANGE: a replacement owner cannot inherit the previous opening request.
        if (controller.losingSession) return controller.losingSession; // NEW
        controller.openingVersion = (controller.openingVersion || 0) + 1; controller.pendingOpen = false; // NEW: duplicate already-signed-out events above preserve the first login intent; actual identity loss cancels it.
        const hadProject = !!ui.getCurrentFile(); controller.logoutNotice = value.reason === 'logout' ? 'You are logged out.' : (value.reason === 'device-revoked' ? 'This device was removed from your identity.' : value.reason === 'password-changed' ? 'Your identity password changed on another device.' : 'You were logged out.') + (hadProject ? ' Unsaved changes were discarded.' : ' Log in to continue.'); // NEW
        const returnHome = !controller.pending; if (returnHome) { controller.pending = new Promise(resolve => { controller.resolve = resolve; }); void controller.pending.then(() => { if (!controller.pendingOpen && !ui.getCurrentFile()) ui.showSplash(true); }); } // NEW
        document.querySelector('dialog.trellis-terms-review')?.close();
        controller.ready = false; controller.session = null; controller.draftLicense = controller.draftUsername = null; ui.__trellisIdentityLicense = null; screen(controller, 'Trellis is locked', 'Log in to continue. Unsaved changes have been discarded.'); // NEW
        controller.losingSession = (async () => { try { await discardCurrent(controller); if (ui.__trellisGardenHome) ui.__trellisGardenHome.session = null; await refresh(controller); } catch (error) { controller.discardError = error; showDiscardFailure(controller); } finally { controller.losingSession = null; } })(); // NEW
        return controller.losingSession; // NEW
    } // NEW
    function changeLicense(ui) { const controller = install(ui); if (!controller.ready || controller.overlay) return; showLicense(controller, false, true); } // NEW
    root.TrellisIdentityGate = { enabled, install, ensure, isReady, openRequested, statusChanged, changeLicense }; // NEW
})(window); // NEW
