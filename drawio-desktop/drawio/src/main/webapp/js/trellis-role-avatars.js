/** Linked personal-profile publication and view-only role presentation. Native orchestration owns closed files. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const instances = new WeakMap(), core = root.TrellisPersonalProfile; // NEW
    const sessionKey = value => value ? value.identityId + ':' + value.generation : ''; // NEW
    function install(ui, users) { // NEW
        if (instances.has(ui)) return instances.get(ui); // NEW
        const graph = ui?.editor?.graph, model = graph?.getModel(); if (!model || !root.trellisIdentity?.getProfile) return null; // NEW
        let disposed = false, session = null, known = false, avatar = null, profile = core.snapshot({}), profileRevision = null, rosterKey, roster = new Map(), revision = 0, running, again = false, lastRoot = model.getRoot(), error = ''; // NEW
        const removers = []; let presentation; // CHANGE // NEW
        function attribute(cell, key) { return cell?.value?.getAttribute?.(key) || ''; } // NEW
        function flag(cell, name) { return new RegExp('(?:^|;)' + name + '=1(?:;|$)').test(model.getStyle ? model.getStyle(cell) : cell?.style || ''); } // NEW
        function roleFor(cell) { for (let current = cell, depth = 0; current && depth < 3; current = model.getParent(current), depth++) if (flag(current, 'role_card')) return current; return null; } // NEW
        function updateRoster() { // NEW
            const key = users.avatarRosterKey(); if (key === rosterKey) return false; // NEW
            const next = new Map(users.listUsers().map(user => [user.id, user])); rosterKey = key; roster = next; return true; // NEW
        } // NEW
        /** Only an authenticated, current project membership can use this window's private identity cache. */ // NEW
        function resolve(role) { // NEW
            const userId = attribute(role, 'trellis_role_user_id'); if (!userId) return { linked: false, avatar: null, imageSource: '', own: false }; // NEW
            const member = roster.get(userId), current = users.getCurrentUser(), own = !!member && !member.disabled && current?.id === userId && member.portableIdentityId === session?.identityId; // NEW
            const details = own && known ? profile : core.snapshot(member?.disabled ? {} : member?.projectProfile || {}), photo = details.avatar; // CHANGE // NEW
            return { linked: true, profile: details, avatar: photo, imageSource: core.avatarImageSource(photo), own }; // NEW
        } // NEW
        function imageSource(role, { summary = false } = {}) { const result = resolve(role); return result.imageSource || (summary && result.linked ? graph.__trellisModules?.getRoleFallbackImageSource(role) || '' : ''); } // NEW
        function invalidate() { // NEW
            if (disposed) return; presentation?.authored(() => {}); for (const cell of users.listRoleCards()) { const role = cell.cell || cell; if (attribute(role, 'trellis_role_user_id')) graph.refresh?.(role); } // NEW
            root.dispatchEvent(new CustomEvent('trellisRoleAvatarsChanged')); // NEW
        } // NEW
        function report(message = '') { error = message; root.dispatchEvent(new CustomEvent('trellisRoleAvatarSyncStatusChanged', { detail: { error } })); } // NEW
        function context() { return { root: model.getRoot(), file: ui.getCurrentFile?.(), diagram: users.getDiagramKey(), member: users.getCurrentUser()?.id }; } // NEW
        function current(captured, token) { const next = context(); return !disposed && token === revision && next.root === captured.root && next.file === captured.file && next.diagram === captured.diagram && next.member === captured.member; } // NEW
        /** Serialize/coalesce notifications; failures keep the last verified value, including a confirmed removal. */ // NEW
        async function read(token) { // NEW
            const captured = context(); // NEW
            try { // NEW
                const active = await root.trellisIdentity.getSession(); if (!current(captured, token)) return; // NEW
                if (sessionKey(active) !== sessionKey(session)) { session = active; known = false; avatar = null; invalidate(); } // NEW
                updateRoster(); const member = users.getCurrentUser(); // NEW
                if (!active || !member || member.disabled || member.portableIdentityId !== active.identityId || !captured.member) return; // NEW
                const result = await root.trellisIdentity.getProfile({ identityId: active.identityId, generation: active.generation }); // NEW
                const latest = await root.trellisIdentity.getSession(); if (!current(captured, token) || sessionKey(latest) !== sessionKey(active)) return; // NEW
                const details = core.snapshot(result.profile || {}), photo = details.avatar, changed = !known || JSON.stringify(details) !== JSON.stringify(profile); // CHANGE // NEW
                profile = details; profileRevision = result.revision || null; avatar = photo; known = true; session = active; if (changed) invalidate(); // NEW
                const published = users.updateProjectProfile ? users.updateProjectProfile(details, profileRevision, active) : users.updateProjectAvatar(photo, active); // CHANGE if (!published.ok) throw new Error(published.reason); // NEW
                if (updateRoster()) invalidate(); report(); // NEW
            } catch (cause) { if (current(captured, token)) report(cause.message || 'The current personal profile could not be verified.'); } // NEW
        } // NEW
        function refresh() { // NEW
            if (disposed) return Promise.resolve(); // NEW
            revision++; if (running) { again = true; return running; } // NEW
            running = (async () => { do { again = false; await read(revision); } while (again && !disposed); })().finally(() => { running = null; }); return running; // NEW
        } // NEW
        /** Chain the existing style/label/visibility hooks, leaving model data and unrelated assets untouched. */ // NEW
        const getCellStyle = graph.getCellStyle; // NEW
        if (getCellStyle) graph.getCellStyle = function (cell) { // NEW
            const original = getCellStyle.apply(this, arguments); if (disposed) return original; const role = roleFor(cell); if (!role) return original; const result = resolve(role); if (!result.linked) return original; // NEW
            if (cell === role) return { ...original, image: imageSource(role, { summary: true }) || null }; // CHANGE: mxGraph paints empty strings as images; absent presentation images must be null.
            if (flag(cell, 'role_imagerow')) return { ...original, shape: 'label', image: result.imageSource || null, imageWidth: 40, imageHeight: 40, imageAlign: 'center', imageVerticalAlign: 'middle', imageAspect: 1 }; // CHANGE: an empty profile keeps its label without drawing a rejected image.
            return original; // NEW
        }; // NEW
        const getLabel = graph.getLabel; // NEW
        if (getLabel) graph.getLabel = function (cell) { // CHANGE
            const role = !disposed && roleFor(cell); if (role) { const result = resolve(role); if (result.linked) { // NEW
                if (flag(cell, 'role_imagerow')) return result.imageSource ? '' : result.own ? 'click to add profile photo' : 'No photo'; // NEW
                const key = Object.entries(core.fields).find(([field]) => flag(cell, field))?.[1]; if (key) return core.label(result.profile[key]); // NEW
                if (cell === role) { const children = model.getChildren?.(role) || role.children || [], title = children.find(child => flag(child, 'role_title')); return core.roleSummary(result.profile.displayName, core.plainLabel(title && getLabel.call(this, title))); } // NEW
            } } return getLabel.apply(this, arguments); // NEW
        }; // NEW
        const isCellVisible = graph.isCellVisible; // NEW
        if (isCellVisible) graph.isCellVisible = function (cell) { if (!disposed && flag(cell, 'role_avatar')) { const role = roleFor(cell); if (role && resolve(role).linked) return false; } return isCellVisible.apply(this, arguments); }; // NEW
        function modelChanged() { // NEW
            if (disposed) return; try { if (model.getRoot() !== lastRoot) { lastRoot = model.getRoot(); rosterKey = undefined; void refresh(); } if (updateRoster()) invalidate(); } catch (cause) { report(cause.message); } // CHANGE: a verified identity-level removal remains known when another project opens.
        } // NEW
        function identityChanged(value) { // NEW
            if (sessionKey(value.session) !== sessionKey(session)) { revision++; session = value.session || null; known = false; avatar = null; invalidate(); } void refresh(); // NEW
        } // NEW
        function profileSaved(event) { // NEW
            const confirmed = event.detail, member = users.getCurrentUser(); // NEW
            if (sessionKey(confirmed) === sessionKey(session) && member?.portableIdentityId === session?.identityId && Object.hasOwn(confirmed || {}, 'avatar')) { // NEW
                try { // CHANGE
                    const next = core.snapshot(confirmed.profile || { ...profile, avatar: confirmed.avatar }), changed = !known || JSON.stringify(next) !== JSON.stringify(profile); // CHANGE
                    profile = next; profileRevision = confirmed.revision || profileRevision; avatar = next.avatar; known = true; if (changed) invalidate(); // CHANGE
                    const published = users.updateProjectProfile ? users.updateProjectProfile(profile, profileRevision, session) : users.updateProjectAvatar(avatar, session); if (!published.ok) report(published.reason); if (updateRoster()) invalidate(); // CHANGE
                } catch (cause) { report(cause.message); } // CHANGE
            } void refresh(); // NEW
        } // NEW
        function listen(name, handler) { root.addEventListener(name, handler); removers.push(() => root.removeEventListener(name, handler)); } // NEW
        model.addListener(root.mxEvent?.CHANGE || 'change', modelChanged); removers.push(() => model.removeListener?.(modelChanged)); // NEW
        listen('trellisUsersSessionChanged', refresh); listen('trellisUsersStoreChanged', modelChanged); listen('trellisPersonalProfileChanged', profileSaved); // CHANGE
        const unsubscribe = root.trellisIdentity.onStatus?.(identityChanged); if (unsubscribe) removers.push(unsubscribe); // NEW
        function dispose() { if (disposed) return; disposed = true; revision++; known = false; avatar = null; roster.clear(); removers.forEach(remove => remove()); instances.delete(ui); if (graph.__trellisRoleAvatars === controller) delete graph.__trellisRoleAvatars; } // NEW
        graph.addListener?.(root.mxEvent?.DESTROY || 'destroy', dispose); // NEW
        (ui.destroyFunctions ||= []).push(dispose);
        presentation = root.TrellisLocalView?.install(ui)?.registerPresentation('linked-personal-profiles', { always: true, restore() { // NEW
            if (disposed || !graph.__trellisModules?.applyRoleProfile) return; // NEW
            for (const entry of users.listRoleCards()) { const role = entry.cell || entry, result = resolve(role); if (result.linked) graph.__trellisModules.applyRoleProfile(role, result.profile, false, true); } // NEW
        } }); // NEW
        function personalField(cell) { return roleFor(cell) && Object.keys(core.fields).some(field => flag(cell, field)); } // NEW
        function editPersonal(cell) { const result = resolve(roleFor(cell)); if (result.own) root.TrellisProfileUI?.openProfile(ui, { focusField: Object.entries(core.fields).find(([field]) => flag(cell, field))?.[1] }); } // NEW
        const isCellEditable = graph.isCellEditable; if (isCellEditable) graph.isCellEditable = function (cell) { return !disposed && personalField(cell) && resolve(roleFor(cell)).linked ? false : isCellEditable.apply(this, arguments); }; // NEW
        for (const method of ['startEditingAtCell', 'dblClick']) { // NEW
            const original = graph[method]; if (!original) continue; graph[method] = function (...args) { const cell = method === 'dblClick' ? args[1] : args[0] || graph.getSelectionCell?.(); if (!disposed && cell && personalField(cell) && resolve(roleFor(cell)).linked) return editPersonal(cell); return original.apply(this, args); }; // NEW
        } // NEW
        /** Capture displayed personal fields separately from the canonical XML embedded in rendered exports. */ // NEW
        function exportProjection() { // NEW
            const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '', rows = []; // NEW
            if (!root.mxCodec || !root.mxUtils) return { [page]: rows }; // NEW
            for (const entry of users.listRoleCards()) { // NEW
                const role = entry.cell || entry; if (!resolve(role).linked) continue; // NEW
                const doc = root.mxUtils.createXmlDocument(), node = doc.createElement('root'); doc.appendChild(node); new root.mxCodec(doc).encodeCell(role, node, true); // NEW
                for (const encoded of Array.from(node.childNodes).filter(value => value.nodeType === 1)) { // NEW
                    const data = encoded.nodeName === 'mxCell' ? encoded : encoded.getElementsByTagName('mxCell')[0], cell = model.getCell(encoded.getAttribute('id') || data.getAttribute('id')); if (!cell) continue; // NEW
                    encoded.setAttribute(encoded === data ? 'value' : 'label', graph.getLabel(cell)); data.setAttribute('style', Object.entries(graph.getCellStyle(cell)).filter(([key, value]) => key !== 'image' || value != null && value !== '').map(([key, value]) => key + '=' + value).join(';') + ';'); // CHANGE: detached exports omit absent images instead of serializing null as a URL.
                    data.setAttribute('visible', graph.isCellVisible(cell) ? '1' : '0'); if (cell === role) data.removeAttribute('parent'); // NEW
                } // NEW
                rows.push({ id: role.id, xml: root.mxUtils.getXml(node) }); // NEW
            } return { [page]: rows }; // NEW
        } // NEW
        const exportVariables = graph.getExportVariables; graph.getExportVariables = function () { return { ...(exportVariables?.apply(this, arguments) || {}), __trellisProfileProjection: exportProjection() }; }; // NEW
        const controller = { resolve, imageSource, exportProjection, refresh, getStatus: () => ({ error }), dispose }; instances.set(ui, controller); graph.__trellisRoleAvatars = controller; // NEW
        try { updateRoster(); } catch (cause) { report(cause.message); } void refresh(); return controller; // NEW
    } // NEW
    root.TrellisRoleAvatars = Object.freeze({ install, get: ui => ui ? instances.get(ui) : null }); // NEW
})(window); // NEW
