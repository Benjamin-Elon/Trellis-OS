/** Project/community journal viewer and guided composer; native APIs own authority and persistence. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const document = root.document, MAX_PHOTOS = 10; // NEW
    let activeViewer = null; // NEW
    const node = (tag, text, className) => { const value = document.createElement(tag); if (text != null) value.textContent = text; if (className) value.className = className; return value; }; // NEW
    function button(label, action, primary = false, tooltip) { const value = node('button', label); value.type = 'button'; if (tooltip) value.title = tooltip; if (primary) value.classList.add('trellis-journal-primary'); root.Trellis?.ui?.applyButtonStyle?.(value, primary ? 'action' : 'neutral'); value.addEventListener('click', action); return value; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    function rich(value) { const host = node('div', null, 'trellis-journal-rich'); if (root.DOMPurify && root.TrellisContentPolicy) host.innerHTML = root.TrellisContentPolicy.richText(root.DOMPurify.sanitize(value || '', { ALLOWED_TAGS: ['p', 'div', 'br', 'strong', 'b', 'em', 'i', 'h3', 'ul', 'ol', 'li', 'a', 'span'], ALLOWED_ATTR: ['href'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i })); else host.textContent = value || ''; return host; } // NEW
    const date = value => value ? new Intl.DateTimeFormat(root.mxLanguage && root.mxLanguage !== 'none' ? root.mxLanguage : root.navigator.language, { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(value)) : ''; // NEW
    function openDialog(dialog) { document.body.append(dialog); if (dialog.showModal) dialog.showModal(); else { dialog.setAttribute('open', ''); dialog.setAttribute('aria-modal', 'true'); } } // NEW
    function field(label, control) { const wrap = node('label', null, 'trellis-journal-field'); wrap.append(node('span', label), control); control.setAttribute('aria-label', label); return wrap; } // NEW

    /** Infer protocols only for composer input; saved HTML still uses the shared content policy. */ // NEW
    function normalizeJournalLink(value) { // NEW
        if (/[\u0000-\u001f\u007f\\]/.test(value)) return null; // NEW: reject controls and URL parser backslash repair.
        const address = value.trim(); // NEW
        if (!address) return null; // NEW
        if (/^mailto:/i.test(address)) return address; // NEW: retain existing explicit email-link support.
        const domain = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.?$/i; // NEW
        const email = address.match(/^([^\s@:/?#]+)@([^\s@]+)$/); // NEW
        if (email && domain.test(email[2])) return 'mailto:' + address; // NEW
        const explicit = /^https?:\/\//i.test(address); // NEW
        if (!explicit && (/^[/.?#]/.test(address) || /^https?(?::|\/)/i.test(address))) return null; // NEW
        const candidate = explicit ? address : 'https://' + address; // NEW
        try { // NEW
            const parsed = new root.URL(candidate); // NEW
            if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password || /^https?:\/\/[^/?#]*@/i.test(candidate)) return null; // NEW: reject even empty URL credentials, such as @example.com.
            if (explicit && !/^https?:\/\/[^/]/i.test(address)) return null; // NEW: do not silently repair a missing authority.
            if (!explicit && !domain.test(parsed.hostname) && !parsed.hostname.startsWith('[')) return null; // NEW: single-label hosts require an explicit protocol; URL validates IP literals.
            return candidate; // NEW
        } catch (_) { return null; } // NEW
    } // NEW

    /** Reopening restores the existing viewer rather than stacking dialogs and background observers. */ // NEW
    function show(options) { // NEW
        if (!root.trellisJournal) return null; // NEW
        if (activeViewer) { activeViewer.navigate(() => { activeViewer.destroy(); show(options); }); return activeViewer; } // NEW
        const origin = document.activeElement, dialog = node('dialog', null, 'trellis-journal'), header = node('header', null, 'trellis-journal-header'), body = node('div', null, 'trellis-journal-body'), footer = node('footer', null, 'trellis-journal-footer'), status = node('p', '', 'trellis-journal-status'); // NEW
        const heading = node('h2', options.name || 'Journal'), close = button('×', () => navigate(destroy)); close.setAttribute('aria-label', 'Close journal'); heading.id = 'trellis-journal-title'; dialog.setAttribute('aria-labelledby', heading.id); // NEW
        const label = node('div'); label.append(node('small', options.owner.kind === 'community' ? 'COMMUNITY JOURNAL' : 'PROJECT JOURNAL'), heading); header.append(label, close); status.setAttribute('role', 'status'); dialog.append(header, status, body, footer); // NEW
        const auxiliary = new Set(); // NEW
        let alive = true, ticket = 0, busy = false, editor = null, journal = null, tab = 'published', before, operation = null, pollTimer, recoveryTimer, identityTimer, statusTimer, imagesCleanup; // NEW
        const controller = { navigate, destroy, dialog }; activeViewer = controller; // NEW
        const valid = () => alive && (!options.isActive || options.isActive()); // NEW
        const call = (method, data = {}) => root.trellisJournal[method]({ owner: options.owner, expectedIdentityId: options.identityId, expectedGeneration: options.generation, ...data }); // CHANGE
        function report(error) { if (!valid()) return; root.TrellisLoading?.requireInput(dialog, 'journal-retry'); status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this journal action.") || error.message; status.classList.add('is-error'); if (['JOURNAL_ACCESS_REMOVED', 'JOURNAL_IDENTITY_CHANGED'].includes(error.code)) { editor = null; for (const frame of auxiliary) frame.remove(); auxiliary.clear(); body.replaceChildren(); footer.replaceChildren(); } } // NEW // CHANGE: plain-language UI.
        function clearStatus() { root.TrellisLoading?.clearInput(dialog); status.textContent = ''; status.classList.remove('is-error'); } // NEW
        function dirty() { return editor && JSON.stringify(editor.content()) !== editor.saved; } // NEW
        function setBusy(value) { busy = value || !!operation; dialog.setAttribute('aria-busy', String(busy)); for (const control of footer.querySelectorAll('button')) control.disabled = busy && !control.dataset.allowPending; if (editor) editor.panel.inert = busy; } // NEW
        /** Exit decisions remain inside the viewer; no browser confirm dialogs or silent draft loss. */ // NEW
        function navigate(action) { // NEW
            if (operation && action === destroy) { destroy(); return true; } // NEW
            if (!alive || busy) return false; // NEW
            const crops = [...dialog.querySelectorAll('.trellis-avatar-control')].filter(control => control.trellisAvatarEdit); // NEW
            if (crops.length) { // NEW
                if (crops.some(control => control.trellisAvatarEdit.saving)) { status.textContent = 'Wait for the image save to finish.'; return false; } // NEW
                footer.replaceChildren(node('span', 'Save or discard the active image crop.'), button('Keep editing', () => { footer.replaceChildren(button('Done', () => navigate(home))); }), button('Discard crop', () => { for (const control of crops) root.TrellisSplashEnhancements.finishAvatarEditing(control, false); action(); }, undefined, "Discard the active image crop before continuing."), button('Save crop', async () => { for (const control of crops) if (!await root.TrellisSplashEnhancements.saveAvatarDraft(control)) return; action(); }, true, "Save the active image crop before continuing.")); return false; // NEW // CHANGE: P2 tooltip scope and prerequisites.
            } // NEW
            if (!dirty()) { action(); return true; } // NEW
            footer.replaceChildren(node('span', 'You have unsaved changes.'), button('Keep editing', () => editor.footer()), button('Discard changes', () => { void call('recovery', { entryId: editor.id, clear: true }); editor = null; action(); }, undefined, "Discard this post’s unsaved changes and continue."), button('Save draft', () => save(false, action), true, "Save this journal draft for managers without publishing it.")); return false; // NEW // CHANGE: P2 tooltip scope and prerequisites.
        } // NEW
        function destroy() { // NEW
            if (!alive) return; alive = false; ticket++; clearTimeout(pollTimer); clearTimeout(recoveryTimer); clearInterval(identityTimer); clearInterval(statusTimer); imagesCleanup?.(); for (const control of dialog.querySelectorAll('.trellis-avatar-control')) root.TrellisSplashEnhancements?.finishAvatarEditing(control, false); // NEW
            for (const frame of auxiliary) frame.remove(); auxiliary.clear(); // NEW
            if (dialog.open && dialog.close) dialog.close(); dialog.remove(); if (activeViewer === controller) activeViewer = null;
            if (origin?.isConnected) origin.focus();
            else options.getReturnFocus?.()?.focus({ preventScroll: true });
        } // NEW
        dialog.addEventListener('cancel', event => { event.preventDefault(); navigate(destroy); }); // NEW
        dialog.addEventListener('keydown', event => { // NEW
            if (event.key === 'Escape') { event.stopPropagation(); return; } // NEW
            if (event.key !== 'Tab') return; // NEW
            const controls = [...dialog.querySelectorAll('button,input,textarea,select,[contenteditable="true"],a[href]')].filter(value => !value.disabled && !value.closest('[inert]') && !value.hidden); // NEW
            const first = controls[0], last = controls[controls.length - 1]; // NEW
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } // NEW
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } // NEW
        }); // NEW
        function resetView() { ticket++; imagesCleanup?.(); imagesCleanup = null; editor = null; before = undefined; body.replaceChildren(); footer.replaceChildren(); clearStatus(); return ticket; } // NEW
        /** Acknowledgement failures remain visible and retryable; reading never depends on saving progress. */ // NEW
        async function acknowledge(method, data, version) { // NEW
            try { const result = await call(method, data); if (!valid()) return; options.onReadChange?.(result); if (ticket === version) { if (method === 'markAllRead') { body.querySelectorAll('.trellis-journal-unread-dot').forEach(dot => dot.remove()); body.querySelector('[data-mark-journal-read]')?.remove(); } clearStatus(); } } // NEW
            catch (error) { if (!valid() || ticket !== version) return; report(error); const retry = button('Retry saving read progress', () => { retry.remove(); void acknowledge(method, data, version); }); footer.append(retry); } // NEW
        } // NEW

        /** Photos are requested lazily from an accepted entry, never by arbitrary renderer-supplied hashes. */ // NEW
        function photo(entryId, index, details, draft = false, full = false) { // NEW
            const frame = node('figure', null, 'trellis-journal-photo'), open = button('', () => lightbox(entryId, index, details, draft)), image = node('img'); image.alt = details.alt || details.caption || 'Garden photo'; image.loading = 'lazy'; open.setAttribute('aria-label', 'View photo: ' + (details.caption || image.alt)); open.append(image); frame.append(open); // NEW
            if (details.caption) frame.append(node('figcaption', details.caption)); // NEW
            const load = async () => { try { const result = await call('media', { entryId, index, draft, thumbnail: !full }); if (valid() && image.isConnected) image.src = result.dataUrl; } catch (error) { if (valid() && frame.isConnected) { image.remove(); open.textContent = 'Photo unavailable · Click to retry'; open.onclick = () => { open.textContent = ''; open.append(image); void load(); }; } } }; // NEW
            if (root.IntersectionObserver) { const observer = new root.IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); void load(); } }, { root: body, rootMargin: '160px' }); observer.observe(frame); const old = imagesCleanup; imagesCleanup = () => { old?.(); observer.disconnect(); }; } else root.setTimeout(load, 0); // NEW
            return frame; // NEW
        } // NEW
        async function lightbox(entryId, index, details, draft, dataUrl) { // NEW
            const origin = document.activeElement, frame = node('dialog', null, 'trellis-journal-lightbox'), image = node('img'), text = node('p', details.caption || ''), close = button('Close photo', () => { frame.close?.(); frame.remove(); origin?.focus(); }); // NEW
            auxiliary.add(frame); image.alt = details.alt || details.caption || 'Garden photo'; frame.setAttribute('aria-label', 'Journal photo'); frame.append(close, image, text); frame.addEventListener('close', () => { auxiliary.delete(frame); frame.remove(); origin?.focus(); }); openDialog(frame); close.focus(); // NEW
            try { const result = dataUrl ? { dataUrl } : await call('media', { entryId, index, draft, thumbnail: false }); if (valid() && frame.isConnected) image.src = result.dataUrl; } catch (error) { if (frame.isConnected) text.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this journal action.") || error.message; } // NEW // CHANGE: plain-language UI.
        } // NEW
        function toolbar() { // NEW
            const tools = node('div', null, 'trellis-journal-tools'); // NEW
            if (journal.canManage) { // NEW
                tools.append(node('span', options.owner.kind === 'project' ? 'Project manager' : 'Community administrator', 'trellis-journal-badge'), button('Manage images', () => navigate(manageImages)), button('Edit introduction', () => navigate(() => compose('introduction'))), button('New post', () => navigate(() => compose(root.crypto.randomUUID())), true)); // NEW
                const tabs = node('nav', null, 'trellis-journal-tabs'); tabs.setAttribute('aria-label', 'Journal entries'); // NEW
                for (const value of ['published', 'drafts']) { const control = button(value === 'published' ? 'Published' : 'Drafts', () => navigate(() => { tab = value; void home(); })); control.setAttribute('aria-pressed', String(tab === value)); tabs.append(control); } // NEW
                tools.append(tabs); // NEW
            } // NEW
            return tools; // NEW
        } // NEW
        async function home() {
            const loadingScope = root.TrellisLoading?.begin('journal-view', { owner: dialog }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const version = resetView(); status.textContent = 'Loading journal…'; // NEW
            try { // NEW
                journal = await call('read'); if (!valid() || ticket !== version) return; heading.textContent = journal.name || options.name; clearStatus(); body.append(toolbar()); // NEW
                if (tab === 'published') { // NEW
                    if (journal.cover?.content.photos[0]) { const hero = photo('cover', 0, journal.cover.content.photos[0], false, true); hero.classList.add('trellis-journal-cover'); body.append(hero); } // NEW
                    else if (options.getCover?.() || options.cover) { const source = options.getCover?.() || options.cover, hero = node('figure', null, 'trellis-journal-cover trellis-journal-photo'), image = node('img'), open = button('', () => lightbox(null, 0, { alt: 'Cover for ' + options.name }, false, source)); open.setAttribute('aria-label', 'View project cover'); image.alt = 'Cover for ' + options.name; image.src = source; open.append(image); hero.append(open); body.append(hero); } // NEW
                    const intro = node('section', null, 'trellis-journal-introduction'); // NEW
                    if (journal.introduction) { intro.append(node('h3', journal.introduction.content.title || 'Welcome'), rich(journal.introduction.content.body));  } // NEW
                    else { intro.append(node('h3', 'Welcome to ' + (options.name || journal.name)), node('p', options.description || 'Photos, stories, and updates from our garden.')); } // NEW
                    if (journal.introduction?.content.photos.length) { const gallery = node('div', null, 'trellis-journal-gallery'); journal.introduction.content.photos.forEach((details, index) => gallery.append(photo('introduction', index, details))); intro.append(gallery); } // NEW
                    const updates = node('div', null, 'trellis-journal-updates-heading'); updates.append(node('h3', 'Latest updates')); // NEW
                    if (journal.tracking && journal.unread && root.trellisJournal.markAllRead) { const mark = button('Mark all as read', () => { mark.disabled = true; void acknowledge('markAllRead', {}, version); }); mark.dataset.markJournalRead = ''; updates.append(mark); } // NEW
                    body.append(intro, updates); // CHANGE
                } else body.append(node('h3', 'Shared drafts'), node('p', 'Saved drafts are visible to current managers only.', 'trellis-journal-muted')); // NEW
                const feed = node('div', null, 'trellis-journal-feed'); body.append(feed); await loadPage(feed, version); if (valid() && ticket === version && journal.readError) report(Error(journal.readError)); // CHANGE
            } catch (error) { report(error); } // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        async function loadPage(feed, version) {
            const loadingScope = root.TrellisLoading?.begin('journal-view', { owner: dialog }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            try { // NEW
                const result = await call('list', { drafts: tab === 'drafts', ...(before === undefined ? {} : { before }) }); if (!valid() || ticket !== version) return; // NEW
                for (const entry of result.entries) { // NEW
                    const card = node('article', null, 'trellis-journal-post'); // NEW
                    if (entry.unavailable) { card.append(node('p', entry.reason)); feed.append(card); continue; } // NEW
                    const info = node('div'), title = node('h4', entry.content.title || 'Garden update'); // CHANGE
                    if (tab !== 'drafts' && entry.unread) { const dot = node('span', null, 'trellis-journal-unread-dot'); dot.title = 'Unread post'; dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', 'Unread post'); title.prepend(dot); } // NEW
                    info.append(title, node('p', tab === 'drafts' ? 'Shared draft · Updated ' + date(entry.updatedAt) : date(entry.publishedAt) + (entry.updatedAt > entry.publishedAt ? ' · Edited ' + date(entry.updatedAt) : ''), 'trellis-journal-muted')); // CHANGE
                    const summary = rich(entry.content.body); info.append(node('p', summary.textContent.slice(0, 220))); // NEW
                    info.append(button(tab === 'drafts' ? 'Edit draft' : 'Read post →', () => tab === 'drafts' ? compose(entry.id) : readPost(entry.id))); // NEW
                    if (journal.canManage && tab !== 'drafts') info.append(button(entry.hasDraft ? 'Edit draft' : 'Edit', () => compose(entry.id)), button('More…', () => postActions(entry))); // NEW
                    card.append(info); if (entry.content.photos[0]) card.append(photo(entry.id, 0, entry.content.photos[0], tab === 'drafts')); feed.append(card); // NEW
                } // NEW
                if (!feed.children.length) feed.append(node('p', tab === 'drafts' ? 'No saved drafts.' : 'No updates yet. Our story starts here.', 'trellis-journal-empty')); // NEW
                before = result.before; footer.replaceChildren(button('Close', () => navigate(destroy))); // NEW
                if (result.readError) report(Error(result.readError)); // NEW
                if (before !== null) footer.prepend(button('Load older posts', event => { event.currentTarget.disabled = true; void loadPage(feed, version); })); // NEW
            } catch (error) { report(error); } // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        async function readPost(id) {
            const loadingScope = root.TrellisLoading?.begin('journal-view', { owner: dialog }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const version = resetView(); status.textContent = 'Loading post…'; // NEW
            try { // NEW
                const result = await call('entry', { entryId: id }); if (!valid() || ticket !== version) return; clearStatus(); // NEW
                const entry = result.entry; if (!entry) { status.textContent = 'This post is no longer published.'; footer.append(button('Back to journal', home)); return; } // NEW
                body.append(button('← Back to journal', home), node('h3', entry.content.title || 'Garden update'), node('p', date(entry.publishedAt), 'trellis-journal-muted'), rich(entry.content.body)); // NEW
                const gallery = node('div', null, 'trellis-journal-gallery'); entry.content.photos.forEach((value, index) => gallery.append(photo(id, index, value, false, true))); body.append(gallery); // NEW
                if (journal.canManage) footer.append(button('Edit post', () => compose(id))); footer.append(button('Close', () => navigate(destroy))); // NEW
                if (root.trellisJournal.markRead) void acknowledge('markRead', { entryId: id }, version); // NEW: acknowledge only after the active viewer has rendered the post.
            } catch (error) { report(error); } // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        function postActions(entry) { // NEW
            footer.replaceChildren(node('span', 'Manage this post'), button('Cancel', () => home()), button('Unpublish', () => changeEntry(entry, 'unpublish'), undefined, "Unpublish this journal post."), button('Delete post', () => { // NEW // CHANGE: P2 tooltip scope and prerequisites.
                footer.replaceChildren(node('span', 'Delete this post and its saved draft?'), button('Cancel', home), button('Delete post', () => changeEntry(entry, 'remove'), undefined, "Delete this journal post and its saved draft.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
            }, undefined, "Delete this journal post and its saved draft.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        } // NEW
        async function changeEntry(entry, method) { // NEW
            setBusy(true); try { const result = await call(method, { entryId: entry.id, expectedRevision: entry.revision, operationId: root.crypto.randomUUID() }); await finish(result, () => { tab = method === 'unpublish' ? 'drafts' : 'published'; void home(); }); } catch (error) { report(error); } finally { if (alive) setBusy(false); } // NEW
        } // NEW

        /** The composer shares saved revisions, with local protected recovery for unsaved changes. */ // NEW
        async function compose(id) {
            const loadingScope = root.TrellisLoading?.begin('journal-view', { owner: dialog }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const version = resetView(); status.textContent = 'Loading draft…'; // NEW
            try { // NEW
                const result = await call('entry', { entryId: id, draft: true }), recovery = await call('recovery', { entryId: id }); if (!valid() || ticket !== version) return; // NEW
                const entry = result.entry, initial = entry?.content || { title: '', body: '', photos: [] }; clearStatus(); // NEW
                const panel = node('section', null, 'trellis-journal-composer'), main = node('div'), side = node('aside', null, 'trellis-journal-draft-details'), title = node('input'), text = node('div', null, 'trellis-journal-text-editor'), photos = node('div', null, 'trellis-journal-edit-photos'); // NEW
                title.maxLength = 120; title.value = initial.title; text.setAttribute('contenteditable', 'true'); text.setAttribute('role', 'textbox'); text.setAttribute('aria-label', 'Post text'); text.setAttribute('aria-multiline', 'true'); text.innerHTML = rich(initial.body).innerHTML; // NEW
                let images = initial.photos.map(value => ({ ...value })); // NEW
                const value = () => ({ title: title.value, body: rich(text.innerHTML).innerHTML, photos: images.map(({ asset, thumbnail, caption, alt }) => ({ asset, thumbnail, caption: caption || '', alt: alt || '' })) }); // NEW
                editor = { id, panel, revision: entry?.revision || 0, content: value, saved: JSON.stringify(initial), footer: editorFooter }; // NEW
                const bar = node('div', null, 'trellis-journal-formatting'); // NEW
                for (const [label, command, argument] of [['Bold', 'bold'], ['Italic', 'italic'], ['Heading', 'formatBlock', 'h3'], ['List', 'insertUnorderedList']]) { const control = button(label, () => { text.focus(); document.execCommand(command, false, argument); changed(); }); control.addEventListener('mousedown', event => event.preventDefault()); bar.append(control); } // NEW
                bar.append(button('Link', () => { // NEW
                    const url = node('input'); url.type = 'text'; url.placeholder = 'example.com or name@example.com'; const label = field('Link address', url); // CHANGE
                    bar.append(label, button('Insert link', () => { // CHANGE
                        const normalized = normalizeJournalLink(url.value), safe = normalized && root.TrellisContentPolicy?.link(normalized); // NEW
                        if (!safe || !/^(?:https?:|mailto:)/i.test(safe)) { // NEW
                            const malformed = /^https?(?::|\/)/i.test(url.value.trim()) && !/^https?:\/\/[^/\\]/i.test(url.value.trim()); // NEW
                            report(Error(malformed ? 'Correct the prefix to http:// or https://, or omit it.' : 'Enter a website address or email address.')); return; // NEW
                        } // NEW
                        clearStatus(); text.focus(); document.execCommand('createLink', false, safe); label.remove(); changed(); // CHANGE
                    })); // CHANGE
                    url.focus(); // NEW
                })); // NEW
                const textField = node('div', null, 'trellis-journal-field'); textField.append(node('span', 'Post text'), bar, text); // NEW
                const picker = node('input'); picker.type = 'file'; picker.accept = 'image/png,image/jpeg,image/webp'; picker.multiple = true; picker.hidden = true; // NEW
                main.append(field(id === 'introduction' ? 'Introduction title' : 'Post title', title), textField, node('h3', 'Photos'), button('+ Add photos', () => picker.click()), picker, photos, node('p', 'Drag photos to reorder, or use the Move buttons.', 'trellis-journal-muted')); // NEW
                side.append(node('h3', 'Draft details'), node('strong', 'Access'), node('p', options.owner.kind === 'project' ? 'Project managers only' : 'Community managers only'), node('strong', 'Published audience'), node('p', 'Everyone who can view this ' + options.owner.kind), node('p', 'Publishing makes this entry visible in the journal.', 'trellis-journal-notice'), node('p', 'The current published version stays visible until you publish these changes.')); // NEW
                panel.append(main, side); const composerHeading = node('div', null, 'trellis-journal-composer-heading'); composerHeading.append(button('← Back to journal', () => navigate(home)), node('h3', id === 'introduction' ? 'Edit introduction' : 'Edit post'), node('span', 'Shared draft · Visible to managers only', 'trellis-journal-badge')); body.append(composerHeading, panel); // NEW
                function changed() { // NEW
                    if (!editor || editor.id !== id) return; clearTimeout(recoveryTimer); // NEW
                    recoveryTimer = root.setTimeout(() => { if (valid() && dirty()) void call('recovery', { entryId: id, content: value(), expectedRevision: editor.revision }).catch(report); }, 700); // NEW
                } // NEW
                function reorder(from, to) { if (to < 0 || to >= images.length) return; const [image] = images.splice(from, 1); images.splice(to, 0, image); drawPhotos(); changed(); } // NEW
                function drawPhotos() { // NEW
                    photos.replaceChildren(); // NEW
                    images.forEach((image, index) => { // NEW
                        const tile = node('div', null, 'trellis-journal-edit-photo'), preview = node('img'), caption = node('input'), alt = node('input'); tile.draggable = true; tile.dataset.photoIndex = String(index); preview.alt = image.alt || 'Draft photo'; caption.value = image.caption || ''; caption.maxLength = 500; alt.value = image.alt || ''; alt.maxLength = 500; // NEW
                        if (image.preview) preview.src = image.preview; else void call('media', { entryId: id, index, draft: true, thumbnail: true, photoAsset: image.asset }).then(value => { if (valid() && preview.isConnected) { preview.src = value.dataUrl; image.preview = value.dataUrl; } }).catch(report); // NEW
                        caption.addEventListener('input', () => { image.caption = caption.value; changed(); }); alt.addEventListener('input', () => { image.alt = alt.value; changed(); }); // NEW
                        const tools = node('div', null, 'trellis-journal-photo-tools'); tools.append(button('Move left', () => reorder(index, index - 1), undefined, "Move this photo earlier in the post."), button('Move right', () => reorder(index, index + 1), undefined, "Move this photo later in the post."), button('Remove', () => { images.splice(index, 1); drawPhotos(); changed(); }, undefined, "Remove this photo from the current draft.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                        tile.addEventListener('dragstart', event => { event.dataTransfer.setData('text/plain', String(index)); }); tile.addEventListener('dragover', event => event.preventDefault()); tile.addEventListener('drop', event => { event.preventDefault(); const from = Number(event.dataTransfer.getData('text/plain')); if (Number.isSafeInteger(from) && from >= 0 && from < images.length) reorder(from, index); }); // NEW
                        tile.append(preview, tools, field('Caption', caption), field('Image description', alt)); photos.append(tile); // NEW
                    }); // NEW
                } // NEW
                picker.addEventListener('change', async () => { // NEW
                    if (images.length + picker.files.length > MAX_PHOTOS) { report(Error('Choose at most ten photos per post.')); picker.value = ''; return; } // NEW
                    setBusy(true); try { // NEW
                        for (const file of picker.files) { // NEW
                            const normalized = await normalizePhoto(file), saved = await call('upload', normalized); if (!valid() || ticket !== version) return; // NEW
                            images.push({ asset: saved.asset, thumbnail: saved.thumbnail, caption: '', alt: '', preview: normalized.thumbnail }); // NEW
                        } // NEW
                        drawPhotos(); changed(); // NEW
                    } catch (error) { report(error); } finally { picker.value = ''; if (alive) setBusy(false); } // NEW
                }); // NEW
                function editorFooter() { footer.replaceChildren(node('span', editor.revision ? 'Saved draft · Version ' + editor.revision : 'New draft'), button('Cancel', () => navigate(home)), button('Save draft', () => save(false), undefined, "Save this journal draft for managers without publishing it."), button('Publish', () => save(true), true, "Publish this post’s current draft to the journal.")); } // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                title.addEventListener('input', changed); text.addEventListener('input', changed); drawPhotos(); editorFooter(); // NEW
                if (recovery.recovery) { // NEW
                    status.textContent = 'Unsaved work from this device is available.'; // NEW
                    footer.prepend(button('Restore unsaved work', () => { // NEW
                        const recovered = recovery.recovery; title.value = recovered.content.title; text.innerHTML = rich(recovered.content.body).innerHTML; images = recovered.content.photos.map((value, index) => ({ ...value, preview: recovered.previews?.[index] })); editor.revision = recovered.expectedRevision; drawPhotos(); changed(); status.textContent = 'Unsaved work restored. Review it before saving.'; // NEW
                    }, undefined, "Restore the recovered unsaved work into this journal editor.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
                title.focus(); // NEW
            } catch (error) { report(error); } // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        async function save(publish, after) { // NEW
            if (!editor || busy) return; // NEW
            const draft = editor, content = draft.content(); setBusy(true); clearStatus(); // NEW
            try { // NEW
                if (!content.title.trim() && !rich(content.body).textContent.trim() && !content.photos.length) throw Error('Add text or a photo before saving.'); // NEW
                await call('recovery', { entryId: draft.id, content, expectedRevision: draft.revision }); // NEW
                const result = await call('saveDraft', { entryId: draft.id, expectedRevision: draft.revision, content, operationId: root.crypto.randomUUID() }); // NEW
                await finish(result, async () => { // NEW
                    if (!valid() || editor !== draft) return; draft.revision = result.revision; draft.saved = JSON.stringify(content); // NEW
                    clearTimeout(recoveryTimer); await call('recovery', { entryId: draft.id, clear: true }); draft.footer(); status.textContent = 'Draft saved. Other managers can now edit it.'; // NEW
                    if (publish) { // NEW
                        const published = await call('publish', { entryId: draft.id, expectedRevision: draft.revision, operationId: root.crypto.randomUUID() }); // NEW
                        await finish(published, () => { editor = null; tab = 'published'; void home(); }); // NEW
                    } else if (after) after(); // NEW
                }); // NEW
            } catch (error) { // NEW
                report(error); // NEW
                if (error.code === 'JOURNAL_CONFLICT') footer.prepend(button('Review latest version', () => { // NEW // CHANGE: plain-language UI.
                    const comparison = node('section', null, 'trellis-journal-conflict'); // NEW
                    void call('entry', { entryId: draft.id, draft: true }).then(result => { // NEW
                        if (!valid() || !result.entry) return; comparison.replaceChildren(node('h3', 'Latest saved version'), node('h4', result.entry.content.title), rich(result.entry.content.body), node('p', 'Your unsaved work remains in the editor. Copy any changes you need before retrying.'), button('Edit from this version', () => { draft.revision = result.entry.revision; comparison.remove(); status.textContent = 'Review your text, then save to replace the latest draft.'; }, undefined, "Keep your text and edit from the latest saved version. Review before saving.")); body.prepend(comparison); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                    }).catch(report); // NEW
                })); // NEW
            } finally { if (alive) setBusy(false); } // NEW
        } // NEW
        /** Pending operations retain their exact native intent and finish only after accepted receipts arrive. */ // NEW
        async function finish(result, accepted, rejected) {
            if (!result.ok || result.state === 'rejected') { const error = Error(result.reason || 'This change was rejected.'); error.code = result.code; throw error; } // NEW
            if (result.state === 'accepted') { await accepted(); return; } // NEW
            status.textContent = root.TrellisUIMessages?.errorMessage(result.reason) || result.reason || 'Saved on this device · confirmation pending.'; operation = { result, accepted }; const dismiss = button('Close · Keep trying', destroy); dismiss.dataset.allowPending = '1'; footer.replaceChildren(dismiss); setBusy(true); // CHANGE: one pending status covers both delivery and confirmation without claiming that transmission has not started.
            const check = async () => { // NEW
                if (!valid() || !operation) return; // NEW
                try { // NEW
                    const value = await call('operationStatus', { operationId: operation.result.operationId }); // NEW
                    if (!valid()) return; // NEW
                    if (value.state === 'pending' && value.reason) status.textContent = value.reason; // CHANGE
                    if (value.state === 'accepted') { const done = operation.accepted; operation = null; setBusy(false); await done(); return; } // NEW
                    if (value.state === 'rejected') {
                        operation = null; setBusy(false);
                        if (editor) editor.footer(); else footer.replaceChildren(button('Back to journal', () => navigate(home)));
                        const error = Error(value.reason || 'This change was rejected. Your work remains in the editor.');
                        error.code = value.code; rejected?.(error); report(error); return;
                    }
                } catch (error) { report(error); } // NEW
                pollTimer = root.setTimeout(check, 2500); // NEW
            }; // NEW
            pollTimer = root.setTimeout(check, 1500); // NEW
        } // NEW
        async function manageImages() {
            const loadingScope = root.TrellisLoading?.begin('journal-view', { owner: dialog }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            resetView(); body.append(button('← Back to journal', () => navigate(home)), node('h3', 'Manage images')); // NEW
            if (options.manageImages) { const host = node('div', null, 'trellis-journal-image-manager'); body.append(host); options.manageImages(host); footer.append(button('Done', () => navigate(home))); return; } // NEW
            if (options.owner.kind === 'project') { report(Error('Download this project before managing its cover and thumbnail.')); footer.append(button('Back to journal', home)); return; } // NEW
            if (!root.TrellisSplashEnhancements) { report(Error('Image controls are still loading. Reopen this viewer.')); return; } // NEW
            const panel = node('section', null, 'trellis-journal-image-manager');
            body.append(node('p', 'The cover introduces your community. A custom thumbnail can use a different crop or photo.'), panel);
            try {
                // The viewer stays busy while its existing delivery monitor awaits a receipt.
                const confirmSave = result => new Promise((resolve, reject) => {
                    finish(result, () => resolve(true), reject).catch(reject);
                });
                await communityImageControls(panel, { call, valid, name: options.name, confirmSave, onChange: options.onImagesChanged });
            } catch (error) { report(error); return; }
            if (!valid() || !panel.isConnected) return;
            footer.append(button('Done', () => navigate(home))); // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        openDialog(dialog); close.focus(); void home(); // NEW
        identityTimer = root.setInterval(() => { if (!valid()) destroy(); }, 1000); // NEW
        statusTimer = root.setInterval(async () => { // NEW
            if (!valid() || busy) return; // NEW
            try { const fresh = await call('read'); if (!valid()) return; if (journal?.canManage && !fresh.canManage) { editor = null; journal = fresh; void home(); } } catch (error) { report(error); } // NEW
        }, 20000); // NEW
        return controller; // NEW
    } // NEW

    // The library starts with just the published pixels. Only an explicit edit or
    // opening Manage images needs the private source and current cover revision.
    async function communityImageControls(panel, { call, valid, name, confirmSave, onChange, inline }) {
        const controls = [], records = {}, active = () => valid() && panel.isConnected;
        let photos, revision, saving = false;
        async function hydrate(current = active) {
            const entry = (await call('entry', { entryId: 'cover', draft: true })).entry;
            if (!current()) return false;
            const next = entry?.content.photos || [], images = {};
            for (let index = 0; index < Math.min(2, next.length); index++) {
                const photo = next[index], request = { entryId: 'cover', index, draft: true, photoAsset: photo.asset };
                const image = await call('media', request);
                if (!current()) return false;
                const source = photo.editing ? await call('media', { ...request, source: true }) : image;
                if (!current()) return false;
                const shape = photo.shape || (index ? 'landscape' : 'square');
                images[index ? 'thumbnail' : 'full'] = {
                    version: '1', dataUrl: image.dataUrl, shape,
                    editing: { sourceDataUrl: source.dataUrl, centerX: photo.editing?.centerX ?? .5,
                        centerY: photo.editing?.centerY ?? .5, zoom: photo.editing?.zoom || 1, shape }
                };
            }
            photos = next; revision = entry?.revision || 0;
            records.full = images.full; records.thumbnail = images.thumbnail;
            for (const control of controls) root.TrellisSplashEnhancements.renderAvatarControl(control);
            return true;
        }
        if (inline) records[inline.slot] = inline.record;
        else if (!await hydrate()) return;

        async function saveImage(target, image) {
            if (!active() || !photos || saving) return false;
            saving = true;
            try {
                const next = photos.map(photo => ({ ...photo }));
                if (image) {
                    const normalized = await normalizePhoto(dataFile(image.dataUrl));
                    const source = await normalizePhoto(dataFile(image.editing.sourceDataUrl));
                    if (!active()) return false;
                    const uploaded = await call('upload', { ...normalized, source: source.asset });
                    next[target === 'full' ? 0 : 1] = {
                        asset: uploaded.asset, thumbnail: uploaded.thumbnail, caption: '',
                        alt: (target === 'full' ? 'Cover' : 'Thumbnail') + ' for ' + name,
                        shape: image.shape || image.editing.shape,
                        editing: { source: uploaded.source, centerX: image.editing.centerX, centerY: image.editing.centerY, zoom: image.editing.zoom }
                    };
                } else next.splice(1, 1);
                if (!active()) return false;
                const result = await call('saveDraft', {
                    entryId: 'cover', expectedRevision: revision, publishCover: true,
                    content: { title: 'Community images', body: '', photos: next }, operationId: root.crypto.randomUUID()
                });
                // A queued library save owns its own pending notice and later refresh.
                const published = await confirmSave(result);
                if (!published) return true;
                onChange?.();
                return await hydrate();
            } finally { saving = false; }
        }
        let attempt = 0;
        for (const target of inline ? [inline.target] : ['full', 'thumbnail']) {
            const full = target === 'full';
            const host = inline ? panel : node('div', null, 'trellis-project-image-host trellis-project-image-' + target);
            if (!inline) { host.append(node('h4', full ? 'Cover image' : 'List thumbnail')); panel.append(host); }
            const read = () => records[target] || (!full && records.full ? {
                ...records.full, shape: 'landscape', editing: records.full.editing && { ...records.full.editing, shape: 'landscape' }
            } : null);
            let current = active;
            const widget = root.TrellisSplashEnhancements.createAvatarControl(document,
                { read, write: image => saveImage(target, image), clear: () => saveImage(target, null) }, {
                    editorHost: panel, placeholderIcon: 'image', label: full ? 'community cover' : 'community thumbnail',
                    aspectRatio: full ? 16 / 9 : 1, exportWidth: full ? 640 : 96, exportHeight: full ? 360 : 96,
                    shapes: full ? [] : ['landscape', 'circle', 'rounded', 'square', 'hexagon'],
                    defaultShape: full ? 'square' : 'landscape',
                    shapeFormats: full ? null : { landscape: { aspectRatio: 16 / 9, exportWidth: 96, exportHeight: 54 } },
                    allowRemove: !full, canRemove: () => !!records.thumbnail, removeLabel: 'Use full image instead',
                    isActive: () => active() && current(),
                    beforeEdit: async () => {
                        if (saving || !active()) return false;
                        if (controls.some(control => control.trellisAvatarEdit)) throw Error('Finish the current crop before editing another image.');
                        const request = ++attempt;
                        current = inline?.beginEdit() || active;
                        if (!await hydrate(() => request === attempt && active() && current())) return false;
                        if (!full && !records.full) throw Error('Add a community cover before customizing its thumbnail.');
                        return true;
                    }
                });
            if (inline) host.prepend(widget); else host.append(widget);
            controls.push(widget.querySelector('.trellis-avatar-control'));
        }
    }

    /** Existing photo crop controls return embedded images; decoding stays local to this document. */ // NEW
    function dataFile(dataUrl) { const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl); if (!match) throw Error('Invalid photo.'); const bytes = Uint8Array.from(root.atob(match[2]), character => character.charCodeAt(0)); return new root.File([bytes], 'journal-photo', { type: match[1] }); } // NEW
    /** Normalize photos before IPC; canvas export removes source metadata and bounds decoded dimensions. */ // NEW
    async function normalizePhoto(file) { // NEW
        if (root.TrellisObservationPhotos) { const photo = await root.TrellisObservationPhotos.normalize(file); return { asset: photo.dataUrl, thumbnail: photo.thumbnail }; } // NEW: field observations and journals share normalization with their existing wire names.
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) throw Error('Choose a PNG, JPEG, or WebP photo under 20 MB.'); // NEW
        if (root.TrellisContentPolicy?.rasterInfo) root.TrellisContentPolicy.rasterInfo(new Uint8Array(await file.arrayBuffer())); // NEW
        const bitmap = await root.createImageBitmap(file); // NEW
        try { // NEW
            function render(maximum) { // NEW
                const scale = Math.min(1, maximum / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale)); // NEW
                const context = canvas.getContext('2d'); context.fillStyle = '#faf7f0'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); // NEW
                for (const quality of [0.9, 0.8, 0.65, 0.5]) { const value = canvas.toDataURL('image/jpeg', quality); if (value.length <= 2 * 1024 * 1024 * 4 / 3) return value; } // NEW
                throw Error('This photo is too large. Choose a smaller image.'); // NEW
            } // NEW
            return { asset: render(2048), thumbnail: render(480) }; // NEW
        } finally { bitmap.close(); } // NEW
    } // NEW
    root.TrellisJournal = Object.freeze({ show, communityImageControls, normalizePhoto, normalizeLink: normalizeJournalLink, close: () => activeViewer?.navigate(activeViewer.destroy) });
})(typeof window !== 'undefined' ? window : globalThis); // NEW

