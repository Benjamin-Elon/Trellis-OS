/** Reusable draft forms: private identity settings and explicitly reviewed project snapshots. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const core = root.TrellisPersonalProfile; // NEW
    function node(tag, text) { const result = document.createElement(tag); if (text) result.textContent = text; return result; } // NEW
    function button(label, run, variant = 'open', tooltip) { const result = node('button', label); result.type = 'button'; if (tooltip) result.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(result, variant); if (run) result.addEventListener('click', run); return result; } // NEW // CHANGE: P2 tooltip scope and prerequisites.
    const auth = session => ({ identityId: session.identityId, generation: session.generation }); // NEW
    async function assertSession(session) { const current = await root.trellisIdentity.getSession(); if (current?.identityId !== session.identityId || current?.generation !== session.generation) throw new Error('The active identity changed. Reopen this form.'); } // NEW
    function legacyAvatar(session) { return root.TrellisSplashEnhancements?.readAvatarRecord('trellis.splash.avatar.v1:identity:' + session.identityId) || null; } // NEW
    async function defaults(session, setupEmail) { // CHANGE
        const result = await root.trellisIdentity.getProfile(auth(session)); await assertSession(session); // NEW
        if (result.profile) return core.normalize(result.profile); // CHANGE: a saved blank contact email is intentional.
        const draft = core.normalize({ avatar: legacyAvatar(session) }); // NEW
        if (setupEmail) { // NEW
            try { draft.email = core.normalize({ email: setupEmail }).email; } // NEW
            catch (_) { /* An incompatible oath email must not block profile setup. */ } // NEW
        } // NEW
        return draft; // NEW
    } // NEW
    /** Source names must come from the same authenticated login as the profile draft. */ // NEW
    async function nameOptions(session, startup) { // NEW
        const state = startup || await root.trellisIdentity.getStartupState(); await assertSession(session); // NEW
        if (state.session?.identityId !== session.identityId || state.session?.generation !== session.generation) throw new Error('The active identity changed. Reopen this form.'); // NEW
        return { username: state.session.username || '', signerName: state.license?.name || '' }; // NEW
    } // NEW
    let nameSequence = 0; // NEW
    /** Keep source names read-only and retain a nickname draft when another choice is previewed. */ // NEW
    function nameSelector(wrap, input, choices, readOnly) { // NEW
        const values = { username: choices.username.trim(), signer: choices.signerName.trim() }, group = node('fieldset'), radios = [], radioName = 'trellis-profile-name-' + (++nameSequence); // NEW
        const usable = value => { try { return !!core.normalize({ displayName: value }).displayName; } catch (_) { return false; } }; // NEW
        let selected = 'nickname', nickname = input.value; // CHANGE
        if ((!input.value || input.value === values.username) && usable(values.username)) selected = 'username'; // NEW: username wins when both sources have the same text.
        else if (input.value === values.signer && usable(values.signer)) selected = 'signer'; // NEW
        if (selected !== 'nickname') nickname = ''; // NEW
        group.className = 'trellis-profile-name-options'; group.append(node('legend', 'Name to display')); // NEW
        function show() { input.value = selected === 'nickname' ? nickname : values[selected]; input.readOnly = readOnly || selected !== 'nickname'; radios.forEach(radio => { radio.checked = radio.value === selected; }); } // NEW
        for (const [key, label] of [['username', 'Username'], ['signer', 'Signer’s name'], ['nickname', 'Nickname']]) { // NEW
            const option = node('label'), radio = node('input'); radio.type = 'radio'; radio.name = radioName; radio.value = key; radio.dataset.profileName = key; radio.disabled = readOnly || key !== 'nickname' && !usable(values[key]); // NEW
            option.append(radio, node('span', label)); group.append(option); radios.push(radio); // NEW
            radio.addEventListener('change', () => { if (!radio.checked || radio.disabled) return; if (selected === 'nickname') nickname = input.value; selected = key; show(); if (key === 'nickname') input.focus(); }); // NEW
        } // NEW
        if (!usable(values.signer)) group.append(node('p', values.signer ? 'Signer’s name cannot be used as a display name. Use a nickname of at most 120 characters.' : 'Signer’s name is unavailable.')); // NEW
        group.append(node('p', 'Your display name is shared with linked projects.')); wrap.before(group); input.required = true; show(); // NEW
        return () => { const value = selected === 'nickname' ? input.value : values[selected]; if (!value.trim()) throw new Error('Enter a display name before continuing.'); return value; }; // NEW
    } // NEW
    /** Project setup uses the verified profile directly and never opens an editable project-specific review. */ // NEW
    async function current() { const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in before sharing your profile.'); const result = await root.trellisIdentity.getProfile(auth(session)); await assertSession(session); return core.snapshot(result.profile || {}); } // NEW
    /** Avatar Save commits only this form's draft; the enclosing form owns persistence and consent. */ // NEW
    function editor(host, initial = {}, { photoMode = 'edit', readOnly = false, nameChoices, onChange } = {}) { // CHANGE
        const profile = core.normalize(initial), controls = {}, form = node('div'); form.className = 'trellis-profile-form trellis-home-form'; // NEW
        let avatar = profile.avatar, displayName; // CHANGE
        if (avatar && !avatar.editing) avatar = { ...avatar, editing: { sourceDataUrl: avatar.dataUrl, centerX: 0.5, centerY: 0.5, zoom: 1, shape: avatar.shape || 'rounded' } }; // NEW: shared thumbnails still retain their chosen mask when edited.
        const initialAvatar = JSON.stringify(avatar); // NEW
        const photo = photoMode === 'edit' ? root.TrellisSplashEnhancements?.createAvatarControl(document, { read: () => avatar, write: value => { avatar = value; onChange?.(); return true; }, clear: () => { avatar = null; onChange?.(); return true; } }) : null; // CHANGE
        if (photo) { const label = node('div', 'Photo (optional)'); label.className = 'trellis-profile-photo'; label.append(photo); form.append(label); } // CHANGE
        const linkedPhoto = photoMode === 'linked' ? node('div') : null; // NEW
        function renderLinkedPhoto() { // CHANGE
            if (!linkedPhoto) return; linkedPhoto.replaceChildren(node('p', 'Photo and shape follow the user’s profile automatically.')); // CHANGE
            const source = core.avatarImageSource(avatar); if (!source) return; // CHANGE
            const image = node('img'), frame = node('span'); frame.className = 'trellis-profile-photo-frame'; // NEW
            image.src = source; image.alt = 'Profile photo'; image.width = image.height = 58; frame.append(image); linkedPhoto.prepend(frame); // CHANGE
            root.TrellisSplashEnhancements?.decoratePhotoFrame?.(frame, { shape: avatar.shape || 'rounded' }); // NEW
        } // CHANGE
        if (linkedPhoto) { linkedPhoto.className = 'trellis-profile-linked-photo'; renderLinkedPhoto(); form.append(linkedPhoto); } // NEW
        for (const [key, label, type] of [['displayName', 'Display name', 'text'], ['aboutMe', 'About me', 'textarea'], ['email', 'Contact email', 'email'], ['phone', 'Phone', 'tel'], ['website', 'Website', 'text']]) { // CHANGE
            const wrap = node('label'), input = node(type === 'textarea' ? 'textarea' : 'input'); wrap.className = 'trellis-home-field'; // NEW
            if (type !== 'textarea') input.type = type; else input.rows = 4; // NEW
            if (key === 'website') { input.inputMode = 'url'; input.placeholder = 'example.com'; } // NEW: browser URL validation must not require a scheme.
            input.value = profile[key]; input.readOnly = readOnly; input.maxLength = core.limits[key]; input.dataset.profileField = key; input.setAttribute('aria-label', label); wrap.append(node('span', label + (key === 'displayName' && nameChoices ? '' : ' (optional)')), input); form.append(wrap); controls[key] = input; // CHANGE
            if (key === 'displayName' && nameChoices) displayName = nameSelector(wrap, input, nameChoices, readOnly); // NEW
        } // NEW
        host.append(form); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'profile-fields': form }); // NEW
        /** Compare raw fields so invalid input still receives unsaved-work protection. */ // CHANGE
        function snapshot() { return JSON.stringify({ ...Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])), avatar }); } // CHANGE
        let savedSnapshot = snapshot(); // CHANGE
        return { controls, snapshot, acknowledge(value) { savedSnapshot = value; }, isDirty: () => !!photo?.querySelector('.trellis-avatar-control')?.trellisAvatarEdit || snapshot() !== savedSnapshot, setAvatar(value) { if (photoMode === 'linked') { avatar = core.snapshot({ avatar: value }).avatar; renderLinkedPhoto(); } }, photoChanged: () => JSON.stringify(avatar) !== initialAvatar, value() { // CHANGE
            if (photo?.querySelector('.trellis-avatar-control')?.trellisAvatarEdit) throw new Error('Save or cancel the photo crop before continuing.'); // NEW
            return core.normalize({ ...Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])), ...(displayName ? { displayName: displayName() } : {}), avatar }); // CHANGE
        }, dispose() { const control = photo?.querySelector('.trellis-avatar-control'); if (control) root.TrellisSplashEnhancements.finishAvatarEditing(control, false); } }; // NEW
    } // NEW
    /** Returning null means cancel; omissions are intentional and must never be filled from the private profile. */ // NEW
    async function review(ui, { profile, title = 'Review your project profile' } = {}) { // NEW
        const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in before reviewing your profile.'); // NEW
        const initial = profile === undefined ? (await root.trellisIdentity.getProfile(auth(session))).profile || {} : profile; await assertSession(session); // CHANGE: public photo previews come only from the verified identity profile.
        return new Promise(resolve => { // NEW
            const host = node('div'), status = node('p'), actions = node('div'); host.className = 'trellis-surfaces trellis-home-panel'; host.style.cssText = 'box-sizing:border-box;padding:20px;max-height:75vh;overflow:auto;'; host.append(node('h2', title), node('p', 'These details will be visible to people who can view this project. Changes here do not change your personal profile.')); // NEW
            const fields = editor(host, initial, { photoMode: 'linked' }); status.setAttribute('role', 'status'); host.append(status, actions); let finished = false, photoRead = 0; // CHANGE
            root.TrellisQuickstartCatalog?.bindSurface(host, 'profile', {}, host.querySelector('h2')); // NEW
            async function refreshPhoto(event) { if (profile !== undefined || finished) return; const confirmed = event?.detail; if (confirmed?.identityId === session.identityId && confirmed.generation === session.generation && Object.hasOwn(confirmed, 'avatar')) fields.setAvatar(confirmed.avatar); const version = ++photoRead; try { const latest = await root.trellisIdentity.getProfile(auth(session)); await assertSession(session); if (!finished && version === photoRead) fields.setAvatar(latest.profile?.avatar || null); } catch (error) { if (!finished && version === photoRead) status.textContent = error.message; } } // CHANGE
            const unsubscribe = root.trellisIdentity.onStatus?.(value => { if (value.session?.identityId === session.identityId && value.session?.generation === session.generation) void refreshPhoto(); }); root.addEventListener('trellisPersonalProfileChanged', refreshPhoto); // NEW
            function finish(value) { if (finished) return; finished = true; photoRead++; unsubscribe?.(); root.removeEventListener('trellisPersonalProfileChanged', refreshPhoto); fields.dispose(); resolve(value); } // CHANGE
            const save = button('Use these details', async () => { // NEW
                save.disabled = true; // NEW
                try { const value = core.snapshot(fields.value()); await assertSession(session); if (finished) return; finish(value); ui.hideDialog(); } catch (error) { status.textContent = error.message; } finally { save.disabled = false; } // NEW
            }, 'add', "Use these details as this project’s visible profile without changing your personal profile."); // NEW // CHANGE: P2 tooltip scope and prerequisites.
            root.TrellisQuickstartCatalog?.bindControls({ 'profile-save': save }); // NEW
            actions.append(button('Cancel', () => { finish(null); ui.hideDialog(); }, 'close'), save); // NEW
            ui.showDialog(host, 520, 620, true, true, () => finish(null)); // NEW
        }); // NEW
    } // NEW
    /** A settings section keeps its draft on failure and discards it when the identity changes. */ // NEW
    function mountSettings(host, { focusPhoto = false, focusField, ui, onController, layout = 'inline' } = {}) { // CHANGE
        host.dataset.quickstartInline = '1'; // NEW: the inline profile editor has independent help without replacing User Preferences guidance.
        host.classList.add('trellis-profile-editor'); // NEW
        host.dataset.profileLayout = layout; // CHANGE: standalone hosts constrain the body while the footer remains visible.
        let disposed = false, version = 0, publicationVersion = 0, editVersion = 0, fields, unsubscribe, savingPromise, content, footer, status, publicationState, savedSnapshot, saveCurrent = async () => false; // CHANGE
        onController?.({ isDirty: () => !!fields?.isDirty(), isSaving: () => !!savingPromise, save: () => saveCurrent() }); // CHANGE
        /** A successful result belongs to the submitted draft, never to subsequent edits. */ // CHANGE
        function clearSuccess() { editVersion++; if (savedSnapshot !== undefined) { savedSnapshot = undefined; status.textContent = ''; renderPublication(); } } // CHANGE
        function edited(event) { if (event.target.closest('.trellis-profile-form')) clearSuccess(); } // CHANGE
        host.addEventListener('input', edited); host.addEventListener('change', edited); // CHANGE
        async function load() {
            const loadingScope = root.TrellisLoading?.begin('profile-load', { owner: host }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const request = ++version; publicationVersion++; fields?.dispose(); fields = null; savedSnapshot = undefined; publicationState = null; retryPublication.disabled = false; pendingDetails.open = false; saveCurrent = async () => false; host.replaceChildren(); // CHANGE
            content = node('div'); content.className = 'trellis-profile-content'; footer = node('footer'); footer.className = 'trellis-profile-footer'; // CHANGE
            const loading = node('p', 'Loading personal profile…'); loading.setAttribute('role', 'status'); content.append(loading); host.append(content); // CHANGE
            const saveStatus = node('p'); saveStatus.className = 'trellis-profile-save-status'; saveStatus.setAttribute('role', 'status'); status = saveStatus; // CHANGE
            try { // NEW
                const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in to edit your personal profile.'); // NEW
                const initial = await defaults(session), nameChoices = await nameOptions(session); if (disposed || request !== version) return; // CHANGE
                loading.remove(); fields = editor(content, initial, { nameChoices, onChange: clearSuccess }); fields.controls.aboutMe.rows = 3; // CHANGE
                const explanation = node('p', 'Your personal details and photo are shared with all linked projects. Edit them here to update your linked role cards.'); explanation.className = 'trellis-profile-sharing'; content.append(explanation); // CHANGE
                footer.append(saveStatus, publication, syncStatus, retry); host.append(footer); renderPublication(); showSyncStatus(); // CHANGE
                if (focusField && fields.controls[focusField]) fields.controls[focusField].focus(); // NEW
                if (focusPhoto) host.querySelector('.trellis-avatar-edit:not([hidden]),.trellis-avatar-control')?.focus(); // NEW
                const save = button('Save profile', () => void saveProfile(), 'add', "Save your personal profile and update its linked project role cards."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                /** The button and exit confirmation share one save and its validation result. */ // CHANGE
                const saveProfile = () => { // CHANGE
                    if (disposed || request !== version) return Promise.resolve(false); // CHANGE
                    if (savingPromise) return savingPromise; // CHANGE
                    clearSuccess(); saveStatus.textContent = ''; save.disabled = true; save.title = 'Wait for the profile save to finish.'; save.dataset.profileSaving = '1'; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    const currentFields = fields; // CHANGE
                    savingPromise = (async () => { // CHANGE
                        try { // CHANGE
                            const value = currentFields.value(), submitted = currentFields.snapshot(), submittedEdit = editVersion; await assertSession(session); // CHANGE
                            if (disposed || request !== version) return false; // CHANGE
                            const result = await root.trellisIdentity.saveProfile({ ...auth(session), profile: value }); await assertSession(session); // CHANGE
                            if (disposed || request !== version) return false; // CHANGE
                            currentFields.acknowledge(submitted); changed(session, result?.profile || value, result?.revision); // CHANGE
                            if (editVersion === submittedEdit && currentFields.snapshot() === submitted && !currentFields.isDirty()) { savedSnapshot = submitted; saveStatus.textContent = 'Profile saved.'; } // CHANGE
                            renderPublication(); void showPublication().catch(() => {}); return true; // CHANGE
                        } catch (error) { if (!disposed && request === version) saveStatus.textContent = error.message; return false; } // CHANGE
                        finally { save.disabled = false; save.title = 'Save your personal profile and update its linked project role cards.'; delete save.dataset.profileSaving; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    })().finally(() => { savingPromise = null; }); return savingPromise; // CHANGE
                }; // CHANGE
                saveCurrent = saveProfile; // CHANGE
                footer.prepend(save); root.TrellisQuickstartCatalog?.bindSurface(host, 'profile'); root.TrellisQuickstartCatalog?.bindControls({ 'profile-save': save }); // CHANGE
                unsubscribe?.(); unsubscribe = root.trellisIdentity.onStatus?.(value => { if (value.session?.identityId !== session.identityId || value.session?.generation !== session.generation) void load(); }); // NEW
                void showPublication().catch(() => {}); // CHANGE
            } catch (error) { if (!disposed && request === version) { loading.textContent = error.message; content.append(button('Retry profile', load, 'neutral')); } } // CHANGE
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        const publication = node('section'), publicationText = node('p'), pendingDetails = node('details'), pendingList = node('ul'); publication.className = 'trellis-profile-publication'; publicationText.setAttribute('role', 'status'); pendingDetails.append(node('summary', 'Show details'), pendingList); // CHANGE
        const retryPublication = button('Retry pending updates', async () => { const request = version; retryPublication.disabled = true; try { const value = await root.trellisIdentity.retryProfileSync(); if (!disposed && request === version) await showPublication(value); } catch (error) { if (!disposed && request === version) { publication.hidden = false; publicationText.textContent = error.message; retryPublication.hidden = false; } } finally { if (!disposed && request === version) retryPublication.disabled = false; } }, 'neutral'); publication.append(publicationText, pendingDetails, retryPublication); // CHANGE
        /** Pending work is persistent; successful counts require an unchanged, saved draft in this editor. */ // CHANGE
        function renderPublication() { // CHANGE
            const state = publicationState, success = savedSnapshot !== undefined && fields?.snapshot() === savedSnapshot, pending = state?.pending || []; // CHANGE
            publication.hidden = !state || !success && !pending.length && !(retryPublication.disabled && state.running); if (!state) return; // CHANGE
            publicationText.textContent = state.running ? 'Updating linked projects...' : success ? 'Updated ' + state.updated + ' projects; ' + pending.length + ' pending.' : pending.length + ' project update' + (pending.length === 1 ? '' : 's') + ' pending.'; // CHANGE
            pendingList.replaceChildren(...pending.map(item => node('li', item.name + ': ' + item.reason))); pendingDetails.hidden = !pending.length; retryPublication.hidden = !pending.length || state.running; // CHANGE
        } // CHANGE
        async function showPublication(value) { // NEW
            const request = version; if (disposed || !value && !root.trellisIdentity.getProfileSyncStatus) return; const active = await root.trellisIdentity.getSession(); if (disposed || request !== version || !active || value?.identityId && value.identityId !== active.identityId || value?.generation !== undefined && value.generation !== active.generation) return; // CHANGE
            const reading = ++publicationVersion, state = value || await root.trellisIdentity.getProfileSyncStatus(); await assertSession(active); if (disposed || request !== version || reading !== publicationVersion || state.identityId && state.identityId !== active.identityId || state.generation !== undefined && state.generation !== active.generation) return; // CHANGE
            publicationState = state; renderPublication(); // CHANGE
        } // NEW
        const unsubscribePublication = root.trellisIdentity.onProfileSyncStatus?.(value => { void showPublication(value).catch(() => {}); }); // NEW
        const syncStatus = node('p'), retry = button('Retry profile synchronization', () => root.TrellisRoleAvatars?.get(ui)?.refresh(), 'neutral'); syncStatus.setAttribute('role', 'status'); // NEW
        function showSyncStatus(event) { if (disposed) return; const error = event?.detail?.error || root.TrellisRoleAvatars?.get(ui)?.getStatus()?.error; syncStatus.textContent = error ? 'Project profile update pending: ' + error : ''; syncStatus.hidden = retry.hidden = !error; retry.style.display = error ? 'inline-flex' : 'none'; } // CHANGE
        root.addEventListener('trellisRoleAvatarSyncStatusChanged', showSyncStatus); void load(); return () => { unsubscribePublication?.(); disposed = true; version++; unsubscribe?.(); root.removeEventListener('trellisRoleAvatarSyncStatusChanged', showSyncStatus); host.removeEventListener('input', edited); host.removeEventListener('change', edited); fields?.dispose(); host.classList.remove('trellis-profile-editor'); delete host.dataset.profileLayout; }; // CHANGE
    } // NEW
    function changed(session, profile, revision) { root.dispatchEvent(new CustomEvent('trellisPersonalProfileChanged', { detail: { ...auth(session), ...(profile ? { profile: core.snapshot(profile), avatar: core.snapshot(profile).avatar, ...(revision === undefined ? {} : { revision }) } : {}) } })); } // CHANGE: confirmed saves carry only the public thumbnail, including an explicit removal.
    /** Read local avatar storage only as an identity-scoped migration draft; all subsequent saves are native. */ // NEW
    function bindSplashAvatar(section, refreshing = false) { // CHANGE
        const scope = section.dataset.avatarScope; if (section.__trellisProfileScope === scope) return; section.__trellisProfileScope = scope; const request = section.__trellisProfileRequest = (section.__trellisProfileRequest || 0) + 1; // CHANGE
        const old = section.querySelector('.trellis-avatar-control'); if (old && !refreshing) { root.TrellisSplashEnhancements.finishAvatarEditing(old, false); old.parentNode.remove(); } // CHANGE: a reused section cannot display the previous identity's photo while loading.
        void (async () => { // NEW
            try { // NEW
                const session = await root.trellisIdentity.getSession(); if (session?.identityId !== scope) return; // NEW
                let profile = await defaults(session); if (!section.isConnected || section.dataset.avatarScope !== scope || request !== section.__trellisProfileRequest) return; // CHANGE
                if (refreshing && old && JSON.stringify(old.trellisAvatarStorageKey?.read?.()) === JSON.stringify(profile.avatar)) return; // NEW: unchanged status events keep the mounted editor and avoid photo flicker.
                const adapter = { read: () => profile.avatar, write: async avatar => { // NEW
                    await assertSession(session); const latest = await root.trellisIdentity.getProfile(auth(session)); // NEW
                    const result = await root.trellisIdentity.saveProfile({ ...auth(session), profile: { ...(latest.profile || profile), avatar } }); profile = result.profile; changed(session, profile, result.revision); return true; // CHANGE
                }, clear: async () => adapter.write(null) }; // NEW
                const photo = root.TrellisSplashEnhancements.createAvatarControl(document, adapter), existing = section.querySelector('.trellis-avatar-wrap') || section.querySelector('.trellis-license-icon'); // NEW
                if (existing) existing.replaceWith(photo); else section.prepend(photo); // NEW
            } catch (error) { if (section.isConnected && section.dataset.avatarScope === scope && request === section.__trellisProfileRequest) { section.__trellisProfileScope = null; const status = node('p', 'Photo unavailable: ' + error.message); status.setAttribute('role', 'status'); section.append(status); } } // CHANGE
        })(); // NEW
    } // NEW
    root.addEventListener('trellisPersonalProfileChanged', event => { for (const section of document.querySelectorAll('[data-avatar-scope]')) if (section.dataset.avatarScope === event.detail.identityId) { section.__trellisProfileScope = null; bindSplashAvatar(section, true); } }); // CHANGE
    root.trellisIdentity?.onStatus?.(value => { // NEW
        for (const section of document.querySelectorAll('[data-avatar-scope]')) { // NEW
            if (section.dataset.avatarScope !== value.session?.identityId) { const control = section.querySelector('.trellis-avatar-control'); if (control) { root.TrellisSplashEnhancements.finishAvatarEditing(control, false); control.parentNode.remove(); } section.__trellisProfileScope = null; section.__trellisProfileRequest = (section.__trellisProfileRequest || 0) + 1; continue; } // NEW
            if (section.querySelector('.trellis-avatar-control')?.trellisAvatarEdit) continue; // NEW
            section.__trellisProfileScope = null; bindSplashAvatar(section, true); // CHANGE
        } // NEW
    }); // NEW
    /** Prefer the compact member surface over leaving the currently open diagram. */ // NEW
    function openProfile(ui, { focusPhoto = false, focusField } = {}) { // NEW
        if (root.TrellisMemberHub && root.trellisMemberHub) return root.TrellisMemberHub.open(ui, { view: 'profile', focusPhoto, focusField }); // NEW
        return root.TrellisGardenHome?.showAccount(ui, { view: 'profile', focusPhoto, focusField }); // NEW
    } // NEW
    root.TrellisProfileUI = Object.freeze({ editor, review, current, defaults, nameOptions, mountSettings, bindSplashAvatar, changed, openProfile }); // CHANGE
})(window); // NEW
