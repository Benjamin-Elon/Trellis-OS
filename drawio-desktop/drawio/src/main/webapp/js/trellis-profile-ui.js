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
    /** Avatar Save commits only this form's draft; the enclosing form owns persistence and consent. */ // NEW
    function editor(host, initial = {}) { // NEW
        const profile = core.normalize(initial), controls = {}, form = node('div'); form.className = 'trellis-profile-form trellis-home-form'; // NEW
        let avatar = profile.avatar; // NEW
        if (avatar && !avatar.editing) avatar = { ...avatar, editing: { sourceDataUrl: avatar.dataUrl, centerX: 0.5, centerY: 0.5, zoom: 1, shape: avatar.shape || 'rounded' } }; // NEW: shared thumbnails still retain their chosen mask when edited.
        const initialAvatar = JSON.stringify(avatar); // NEW
        const photo = root.TrellisSplashEnhancements?.createAvatarControl(document, { read: () => avatar, write: value => { avatar = value; return true; }, clear: () => { avatar = null; return true; } }); // NEW
        if (photo) { const label = node('div', 'Photo (optional)'); label.className = 'trellis-profile-photo'; label.append(photo); form.append(label); } // CHANGE
        for (const [key, label, type] of [['displayName', 'Display name', 'text'], ['aboutMe', 'About me', 'textarea'], ['email', 'Contact email', 'email'], ['phone', 'Phone', 'tel'], ['website', 'Website', 'url']]) { // NEW
            const wrap = node('label'), input = node(type === 'textarea' ? 'textarea' : 'input'); wrap.className = 'trellis-home-field'; // NEW
            if (type !== 'textarea') input.type = type; else input.rows = 4; // NEW
            input.value = profile[key]; input.maxLength = core.limits[key]; input.dataset.profileField = key; input.setAttribute('aria-label', label); wrap.append(node('span', label + ' (optional)'), input); form.append(wrap); controls[key] = input; // NEW
        } // NEW
        host.append(form); // NEW
        return { controls, photoChanged: () => JSON.stringify(avatar) !== initialAvatar, value() { // CHANGE
            if (photo?.querySelector('.trellis-avatar-control')?.trellisAvatarEdit) throw new Error('Save or cancel the photo crop before continuing.'); // NEW
            return core.normalize({ ...Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])), avatar }); // NEW
        }, dispose() { const control = photo?.querySelector('.trellis-avatar-control'); if (control) root.TrellisSplashEnhancements.finishAvatarEditing(control, false); } }; // NEW
    } // NEW
    /** Returning null means cancel; omissions are intentional and must never be filled from the private profile. */ // NEW
    async function review(ui, { profile, title = 'Review your project profile' } = {}) { // NEW
        const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in before reviewing your profile.'); // NEW
        const initial = profile === undefined ? await defaults(session) : profile; await assertSession(session); // NEW
        return new Promise(resolve => { // NEW
            const host = node('div'), status = node('p'), actions = node('div'); host.className = 'trellis-surfaces trellis-home-panel'; host.style.cssText = 'box-sizing:border-box;padding:20px;max-height:75vh;overflow:auto;'; host.append(node('h2', title), node('p', 'These details will be visible to people who can view this project. Changes here do not change your personal profile.')); // NEW
            const fields = editor(host, initial); status.setAttribute('role', 'status'); host.append(status, actions); let finished = false; // NEW
            function finish(value) { if (finished) return; finished = true; fields.dispose(); resolve(value); } // NEW
            const save = button('Use these details', async () => { // NEW
                save.disabled = true; // NEW
                try { const value = core.snapshot(fields.value()); await assertSession(session); if (finished) return; finish(value); ui.hideDialog(); } catch (error) { status.textContent = error.message; } finally { save.disabled = false; } // NEW
            }, 'add'); // NEW
            actions.append(button('Cancel', () => { finish(null); ui.hideDialog(); }, 'close'), save); // NEW
            ui.showDialog(host, 520, 620, true, true, () => finish(null)); // NEW
        }); // NEW
    } // NEW
    /** A settings section keeps its draft on failure and discards it when the identity changes. */ // NEW
    function mountSettings(host) { // NEW
        let disposed = false, version = 0, fields, unsubscribe; // NEW
        async function load() { // NEW
            const request = ++version; fields?.dispose(); host.replaceChildren(); const status = node('p', 'Loading personal profile…'); status.setAttribute('role', 'status'); host.append(status); // NEW
            try { // NEW
                const session = await root.trellisIdentity.getSession(); if (!session) throw new Error('Log in to edit your personal profile.'); // NEW
                const initial = await defaults(session); if (disposed || request !== version) return; // NEW
                status.textContent = ''; fields = editor(host, initial); host.append(node('p', 'Saved details sync to your connected devices. You review them before sharing with a project. Existing role cards keep their contents.')); // NEW
                const save = button('Save profile', async () => { // NEW
                    save.disabled = true; // NEW
                    try { const value = fields.value(); await assertSession(session); if (disposed || request !== version) return; await root.trellisIdentity.saveProfile({ ...auth(session), profile: value }); if (disposed || request !== version) return; status.textContent = 'Profile saved.'; changed(session); } catch (error) { if (!disposed && request === version) status.textContent = error.message; } finally { save.disabled = false; } // NEW
                }, 'add'); host.append(save); // NEW
                unsubscribe?.(); unsubscribe = root.trellisIdentity.onStatus?.(value => { if (value.session?.identityId !== session.identityId || value.session?.generation !== session.generation) void load(); }); // NEW
            } catch (error) { if (!disposed && request === version) { status.textContent = error.message; host.append(button('Retry profile', load, 'neutral')); } } // NEW
        } // NEW
        void load(); return () => { disposed = true; version++; unsubscribe?.(); fields?.dispose(); }; // NEW
    } // NEW
    function changed(session) { root.dispatchEvent(new CustomEvent('trellisPersonalProfileChanged', { detail: auth(session) })); } // NEW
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
                    const result = await root.trellisIdentity.saveProfile({ ...auth(session), profile: { ...(latest.profile || profile), avatar } }); profile = result.profile; return true; // NEW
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
    root.TrellisProfileUI = Object.freeze({ editor, review, defaults, mountSettings, bindSplashAvatar, changed }); // NEW
})(window); // NEW
