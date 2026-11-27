/** Reusable draft forms: private identity settings and explicitly reviewed project snapshots. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const core = root.TrellisPersonalProfile; // NEW
    function node(tag, text) { const result = document.createElement(tag); if (text) result.textContent = text; return result; } // NEW
    function button(label, run, variant = 'open') { const result = node('button', label); result.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(result, variant); if (run) result.addEventListener('click', run); return result; } // NEW
    const auth = session => ({ identityId: session.identityId, generation: session.generation }); // NEW
    async function assertSession(session) { const current = await root.trellisIdentity.getSession(); if (current?.identityId !== session.identityId || current?.generation !== session.generation) throw new Error('The active identity changed. Reopen this form.'); } // NEW
    function legacyAvatar(session) { return root.TrellisSplashEnhancements?.readAvatarRecord('trellis.splash.avatar.v1:identity:' + session.identityId) || null; } // NEW
    async function defaults(session) { // NEW
        const result = await root.trellisIdentity.getProfile(auth(session)); await assertSession(session); // NEW
        return core.normalize(result.profile || { avatar: legacyAvatar(session) }); // NEW
    } // NEW
    /** Project setup uses the verified profile directly and never opens an editable project-specific review. */ // NEW
    async function current() { const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in before sharing your profile.'); const result = await root.trellisIdentity.getProfile(auth(session)); await assertSession(session); return core.snapshot(result.profile || {}); } // NEW
    /** Avatar Save commits only this form's draft; the enclosing form owns persistence and consent. */ // NEW
    function editor(host, initial = {}, { photoMode = 'edit', readOnly = false } = {}) { // CHANGE
        const profile = core.normalize(initial), controls = {}, form = node('div'); form.className = 'trellis-profile-form trellis-home-form'; // NEW
        let avatar = profile.avatar; // NEW
        if (avatar && !avatar.editing) avatar = { ...avatar, editing: { sourceDataUrl: avatar.dataUrl, centerX: 0.5, centerY: 0.5, zoom: 1, shape: avatar.shape || 'rounded' } }; // NEW: shared thumbnails still retain their chosen mask when edited.
        const initialAvatar = JSON.stringify(avatar); // NEW
        const photo = photoMode === 'edit' ? root.TrellisSplashEnhancements?.createAvatarControl(document, { read: () => avatar, write: value => { avatar = value; return true; }, clear: () => { avatar = null; return true; } }) : null; // CHANGE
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
            input.value = profile[key]; input.readOnly = readOnly; input.maxLength = core.limits[key]; input.dataset.profileField = key; input.setAttribute('aria-label', label); wrap.append(node('span', label + ' (optional)'), input); form.append(wrap); controls[key] = input; // NEW
        } // NEW
        host.append(form); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'profile-fields': form }); // NEW
        /** Compare raw fields so invalid input still receives unsaved-work protection. */ // CHANGE
        function snapshot() { return JSON.stringify({ ...Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])), avatar }); } // CHANGE
        let savedSnapshot = snapshot(); // CHANGE
        return { controls, snapshot, acknowledge(value) { savedSnapshot = value; }, isDirty: () => !!photo?.querySelector('.trellis-avatar-control')?.trellisAvatarEdit || snapshot() !== savedSnapshot, setAvatar(value) { if (photoMode === 'linked') { avatar = core.snapshot({ avatar: value }).avatar; renderLinkedPhoto(); } }, photoChanged: () => JSON.stringify(avatar) !== initialAvatar, value() { // CHANGE
            if (photo?.querySelector('.trellis-avatar-control')?.trellisAvatarEdit) throw new Error('Save or cancel the photo crop before continuing.'); // NEW
            return core.normalize({ ...Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])), avatar }); // NEW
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
            }, 'add'); // NEW
            root.TrellisQuickstartCatalog?.bindControls({ 'profile-save': save }); // NEW
            actions.append(button('Cancel', () => { finish(null); ui.hideDialog(); }, 'close'), save); // NEW
            ui.showDialog(host, 520, 620, true, true, () => finish(null)); // NEW
        }); // NEW
    } // NEW
    /** A settings section keeps its draft on failure and discards it when the identity changes. */ // NEW
    function mountSettings(host, { focusPhoto = false, focusField, ui, onController } = {}) { // CHANGE
        host.dataset.quickstartInline = '1'; // NEW: the inline profile editor has independent help without replacing User Preferences guidance.
        host.classList.add('trellis-profile-editor'); // NEW
        let disposed = false, version = 0, publicationVersion = 0, fields, unsubscribe, savingPromise, saveCurrent = async () => false; // CHANGE
        onController?.({ isDirty: () => !!fields?.isDirty(), isSaving: () => !!savingPromise, save: () => saveCurrent() }); // CHANGE
        async function load() { // NEW
            const request = ++version; fields?.dispose(); host.replaceChildren(); const status = node('p', 'Loading personal profile…'); status.setAttribute('role', 'status'); host.append(status); // NEW
            try { // NEW
                const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in to edit your personal profile.'); // NEW
                const initial = await defaults(session); if (disposed || request !== version) return; // NEW
                status.textContent = ''; fields = editor(host, initial); host.append(node('p', 'Your personal details and photo are shared with all linked projects. Edit them here to update your linked role cards.')); // CHANGE
                if (focusField && fields.controls[focusField]) fields.controls[focusField].focus(); // NEW
                if (focusPhoto) host.querySelector('.trellis-avatar-edit:not([hidden]),.trellis-avatar-control')?.focus(); // NEW
                const save = button('Save profile', () => void saveProfile(), 'add'); // CHANGE
                /** The button and exit confirmation share one save and its validation result. */ // CHANGE
                const saveProfile = () => { // CHANGE
                    if (disposed || request !== version) return Promise.resolve(false); // CHANGE
                    if (savingPromise) return savingPromise; // CHANGE
                    save.disabled = true; save.dataset.profileSaving = '1'; // CHANGE
                    const currentFields = fields; // CHANGE
                    savingPromise = (async () => { // CHANGE
                        try { // CHANGE
                            const value = currentFields.value(), submitted = currentFields.snapshot(); await assertSession(session); // CHANGE
                            if (disposed || request !== version) return false; // CHANGE
                            const result = await root.trellisIdentity.saveProfile({ ...auth(session), profile: value }); await assertSession(session); // CHANGE
                            if (disposed || request !== version) return false; // CHANGE
                            currentFields.acknowledge(submitted); changed(session, result?.profile || value, result?.revision); status.textContent = 'Profile saved.'; return true; // CHANGE
                        } catch (error) { if (!disposed && request === version) status.textContent = error.message; return false; } // CHANGE
                        finally { save.disabled = false; delete save.dataset.profileSaving; } // CHANGE
                    })().finally(() => { savingPromise = null; }); return savingPromise; // CHANGE
                }; // CHANGE
                saveCurrent = saveProfile; // CHANGE
                host.append(save); root.TrellisQuickstartCatalog?.bindSurface(host, 'profile'); root.TrellisQuickstartCatalog?.bindControls({ 'profile-save': save }); // CHANGE
                unsubscribe?.(); unsubscribe = root.trellisIdentity.onStatus?.(value => { if (value.session?.identityId !== session.identityId || value.session?.generation !== session.generation) void load(); }); // NEW
            } catch (error) { if (!disposed && request === version) { status.textContent = error.message; host.append(button('Retry profile', load, 'neutral')); } } // NEW
        } // NEW
        const publication = node('section'), publicationText = node('p'), pendingList = node('ul'); publication.setAttribute('role', 'status'); // NEW
        const retryPublication = button('Retry pending updates', async () => { retryPublication.disabled = true; try { showPublication(await root.trellisIdentity.retryProfileSync()); } catch (error) { publicationText.textContent = error.message; } finally { retryPublication.disabled = false; } }, 'neutral'); publication.append(publicationText, pendingList, retryPublication); // NEW
        async function showPublication(value) { // NEW
            const reading = ++publicationVersion; if (disposed || !root.trellisIdentity.getProfileSyncStatus) return; const active = await root.trellisIdentity.getSession(); if (disposed || !active || value?.identityId && value.identityId !== active.identityId || value?.generation !== undefined && value.generation !== active.generation) return; // NEW
            const state = value || await root.trellisIdentity.getProfileSyncStatus(); await assertSession(active); if (disposed || reading !== publicationVersion || state.identityId && state.identityId !== active.identityId) return; // NEW
            publicationText.textContent = state.running ? 'Updating linked projects...' : 'Updated ' + state.updated + ' projects; ' + state.pending.length + ' pending.'; pendingList.replaceChildren(...state.pending.map(item => node('li', item.name + ': ' + item.reason))); retryPublication.hidden = !state.pending.length || state.running; if (!publication.isConnected) host.append(publication); // NEW
        } // NEW
        const unsubscribePublication = root.trellisIdentity.onProfileSyncStatus?.(value => { void showPublication(value).catch(() => {}); }); // NEW
        const syncStatus = node('p'), retry = button('Retry profile synchronization', () => root.TrellisRoleAvatars?.get(ui)?.refresh(), 'neutral'); syncStatus.setAttribute('role', 'status'); // NEW
        function showSyncStatus(event) { if (disposed) return; const error = event?.detail?.error || root.TrellisRoleAvatars?.get(ui)?.getStatus()?.error; syncStatus.textContent = error ? 'Project profile update pending: ' + error : ''; syncStatus.hidden = retry.hidden = !error; retry.style.display = error ? 'inline-flex' : 'none'; if (!syncStatus.isConnected) host.append(syncStatus, retry); } // NEW
        root.addEventListener('trellisRoleAvatarSyncStatusChanged', showSyncStatus); void load().then(() => { showSyncStatus(); void showPublication().catch(() => {}); }); return () => { unsubscribePublication?.(); disposed = true; version++; unsubscribe?.(); root.removeEventListener('trellisRoleAvatarSyncStatusChanged', showSyncStatus); fields?.dispose(); }; // CHANGE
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
    root.TrellisProfileUI = Object.freeze({ editor, review, current, defaults, mountSettings, bindSplashAvatar, changed, openProfile }); // CHANGE
})(window); // NEW
