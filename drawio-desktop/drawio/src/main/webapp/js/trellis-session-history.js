/** Session-only native history. Snapshots are detached; checking a reversal never executes it. */ // NEW
(function (root) {
    'use strict';
    const localView = new Set(['dx', 'dy', 'grid', 'gridSize', 'guides', 'tooltips', 'connect', 'arrows']); // NEW
    const attrs = node => Object.fromEntries(Array.from(node?.attributes || []).map(a => [a.name, a.value])); // NEW
    const canonical = value => root.TrellisReferenceCore.canonical(value); // NEW
    /** Compare field-clock JSON by its complete value, independent of object-key insertion order. */ // CHANGE
    function normalize(node) { // CHANGE
        if (node.nodeType !== 1) return node.nodeValue; // CHANGE
        const attributes = attrs(node); // CHANGE
        if (attributes.trellis_field_versions_json) try { attributes.trellis_field_versions_json = canonical(JSON.parse(attributes.trellis_field_versions_json)); } catch (_) { /* Invalid metadata retains its exact conflict evidence. */ } // CHANGE
        return { name: node.nodeName, attrs: attributes, children: Array.from(node.childNodes).filter(n => n.nodeType === 1 || n.nodeType === 3 && n.nodeValue.trim()).map(normalize) }; // CHANGE
    } // CHANGE
    const keyFor = (page, id) => id ? JSON.stringify([page, id]) : null; // NEW
    const fingerprint = (cell, dependency = false) => cell ? canonical([dependency ? cell.dependencyHash : cell.hash, cell.children]) : null; // CHANGE: immutable field acknowledgments do not conflict with an unchanged ancestor dependency.
    const nativeChanges = new Set(['mxChildChange', 'mxValueChange', 'mxStyleChange', 'mxTerminalChange', 'mxGeometryChange', 'mxCollapseChange', 'mxVisibleChange', 'mxCellAttributeChange']); // NEW

    /** Required source/navigation links participate in conflict checks as well as ordinary linkedTo edges. */ // NEW
    function linkedIds(node) {
        const tasks = JSON.parse(node.getAttribute('roadmap_task_ids_json') || '[]'); // NEW
        if (!Array.isArray(tasks)) throw new Error('Invalid history task links.'); // NEW
        return [...new Set([...String(node.getAttribute('linkedTo') || '').split(',').map(id => id.trim()), ...['derived_source_group_id', 'roadmap_source_object_id', 'roadmap_source_board_id'].map(name => node.getAttribute(name)), ...tasks].filter(Boolean))]; // NEW
    }

    /** Share the same object/dependency shape between the renderer and the coordinator adapter. */ // NEW
    function dependencies(before, after, changed) {
        const structural = new Set(changed.filter(key => before.get(key)?.hash !== after.get(key)?.hash)), result = new Set(changed); // NEW: parent membership changes do not reserve every unrelated sibling subtree.
        for (const index of [before, after]) {
            let added = true; // NEW
            while (added) { added = false; for (const cell of index.values()) if (structural.has(cell.parent) && !structural.has(cell.key)) { structural.add(cell.key); added = true; } } // NEW
        }
        for (const key of structural) result.add(key); // NEW
        for (const index of [before, after]) {
            for (const cell of index.values()) if (structural.has(cell.source) || structural.has(cell.target) || cell.links.some(key => structural.has(key))) result.add(cell.key); // NEW
            for (const key of [...result]) {
                const cell = index.get(key); if (!cell) continue; // NEW
                for (const linked of [cell.source, cell.target, ...cell.links]) if (linked) result.add(linked); // NEW
                const seen = new Set(); for (let parent = cell.parent; parent && !seen.has(parent); parent = index.get(parent)?.parent) { result.add(parent); seen.add(parent); } // NEW
            }
        }
        return [...result]; // NEW
    }

    /** Parse native XML into canonical object images, including ordered child membership. */ // NEW
    function capture(xml) {
        const document = new root.DOMParser().parseFromString(xml, 'text/xml'), objects = new Map(), pages = new Map(), serializer = new root.XMLSerializer(); // NEW
        if (document.getElementsByTagName('parsererror').length) throw new Error('Invalid history snapshot.'); // NEW
        const containers = document.documentElement.nodeName === 'mxGraphModel' ? [null] : Array.from(document.getElementsByTagName('diagram')); // NEW
        for (const container of containers) {
            let model = container ? Array.from(container.childNodes).find(n => n.nodeName === 'mxGraphModel') : document.documentElement; // NEW
            if (!model) { const decoded = root.Graph?.decompress(container.textContent); if (!decoded) throw new Error('History snapshot cannot be decoded.'); model = new root.DOMParser().parseFromString(decoded, 'text/xml').documentElement; container.textContent = ''; container.appendChild(document.importNode(model, true)); model = container.firstChild; } // NEW
            const page = container?.getAttribute('id') || '', parent = model.getElementsByTagName('root')[0]; // NEW
            if (!parent || pages.has(page)) throw new Error('Unsupported history page structure.'); // NEW
            pages.set(page, { parent, envelope: [page, attrs(container), Object.fromEntries(Object.entries(attrs(model)).filter(([key]) => !localView.has(key)))] }); // NEW
            for (const node of Array.from(parent.childNodes).filter(n => n.nodeType === 1)) {
                const cell = node.nodeName === 'mxCell' ? node : node.getElementsByTagName('mxCell')[0], id = node.getAttribute('id') || cell?.getAttribute('id'), key = keyFor(page, id); // NEW
                if (!cell || !key || objects.has(key)) throw new Error('Unsupported history object.'); // NEW
                const normalized = normalize(node), hash = root.TrellisReferenceCore.snapshotDigest(canonical(normalized)); let dependencyHash = hash; // CHANGE
                if (cell.getAttribute('parent') === '0' && cell.getAttribute('vertex') !== '1' && Object.hasOwn(normalized.attrs, 'trellis_field_acknowledgments_json')) { delete normalized.attrs.trellis_field_acknowledgments_json; dependencyHash = root.TrellisReferenceCore.snapshotDigest(canonical(normalized)); } // CHANGE: only a layer's receipt ledger is bookkeeping; task versions, grants, geometry and child membership remain conflict evidence.
                objects.set(key, { // NEW
                    key, page, id, node, model: cell, xml: serializer.serializeToString(node), // NEW
                    hash, dependencyHash, // CHANGE: changed objects retain their complete strict image for both conflict checks and detached previews.
                    parent: keyFor(page, cell.getAttribute('parent')), // NEW
                    source: keyFor(page, cell.getAttribute('source')), target: keyFor(page, cell.getAttribute('target')), // NEW
                    links: linkedIds(node).map(id => keyFor(page, id)), children: [] // NEW
                }); // NEW
            }
        }
        for (const cell of objects.values()) objects.get(cell.parent)?.children.push(cell.key); // NEW
        return { document, objects, pages, envelope: canonical([...pages.values()].map(p => p.envelope)) }; // NEW
    }

    /** Keep only relevant immutable strings in history; never retain a document DOM per entry. */ // NEW
    function image(index, keys) { return new Map(keys.map(key => { const cell = index.get(key); if (!cell) return [key, null]; const { node, model, ...value } = cell; return [key, value]; })); } // NEW

    /** Replace entry-owned images on a detached document while retaining unrelated current objects. */ // NEW
    function preview(current, desired, changed) {
        const next = capture(new root.XMLSerializer().serializeToString(current.document)); // NEW
        for (const key of changed) {
            const prior = next.objects.get(key), target = desired.get(key); prior?.node.remove(); // NEW
            if (target) { const node = next.document.importNode(new root.DOMParser().parseFromString(target.xml, 'text/xml').documentElement, true); next.pages.get(target.page).parent.appendChild(node); next.objects.set(key, { ...target, node }); } else next.objects.delete(key); // NEW
        }
        for (const [page, entry] of next.pages) {
            const visited = new Set(); // NEW
            const append = key => { const cell = next.objects.get(key); if (!cell || visited.has(key)) return; visited.add(key); entry.parent.appendChild(cell.node); for (const child of (changed.includes(key) ? desired.get(key)?.children : current.objects.get(key)?.children) || cell.children) append(child); }; // NEW
            for (const cell of next.objects.values()) if (cell.page === page && !cell.parent) append(cell.key); // NEW
            for (const cell of next.objects.values()) if (cell.page === page) append(cell.key); // NEW
        }
        return new root.XMLSerializer().serializeToString(next.document); // NEW
    }

    /** Match the main-process XML permission projection without treating badges as authority. */ // NEW
    function permissionSnapshot(snapshot) {
        let store = { usersEnabled: false, users: [] }; // NEW
        const cells = [...snapshot.objects.values()].map(cell => {
            const values = attrs(cell.node), model = attrs(cell.model), parent = snapshot.objects.get(cell.parent); // NEW
            if (values.trellis_users_json) store = JSON.parse(values.trellis_users_json); delete values.trellis_users_json; // NEW
            for (const key of ['id', 'parent', 'style', 'vertex', 'edge', 'source', 'target', 'collapsed', 'visible', 'trellis_users_json']) delete model[key]; // NEW
            const geometry = cell.model.getElementsByTagName('mxGeometry')[0]; // NEW
            return { // NEW
                key: cell.key, id: cell.id, pageId: cell.page, parent: cell.parent, // NEW
                root: !cell.parent, layer: !!parent && !parent.parent, attributes: values, // NEW
                style: cell.model.getAttribute('style') || '', // NEW
                vertex: cell.model.getAttribute('vertex') === '1', edge: cell.model.getAttribute('edge') === '1', // NEW
                source: cell.model.getAttribute('source') || '', target: cell.model.getAttribute('target') || '', model, // NEW
                modelContent: Array.from(cell.model.childNodes).filter(n => n.nodeType === 1 && n.nodeName !== 'mxGeometry').map(normalize), // NEW
                valueContent: cell.node === cell.model ? [] : Array.from(cell.node.childNodes).filter(n => n !== cell.model && (n.nodeType === 1 || n.nodeType === 3 && n.nodeValue.trim())).map(normalize), // NEW
                geometry: geometry ? normalize(geometry) : null, // NEW
                collapsed: cell.model.getAttribute('collapsed') || '', visible: cell.model.getAttribute('visible') || '' // NEW
            }; // NEW
        });
        return root.TrellisPermissionCore.snapshot({ store, cells }); // NEW
    }

    /** Install once per editor. Native edit.undo()/redo() remain available to internal compensation. */ // NEW
    function install(ui, options) {
        const graph = ui.editor.graph, model = graph.getModel(), manager = ui.editor.undoManager; // NEW
        if (!manager || graph.__trellisSessionHistory) return graph.__trellisSessionHistory; // NEW
        const entries = new WeakMap(), pending = new WeakMap(), original = { execute: model.execute, record: manager.undoableEditHappened, undo: manager.undo, redo: manager.redo, canUndo: manager.canUndo, canRedo: manager.canRedo, clear: manager.clear }; // NEW
        let generation = 0, revision = 0, busy = false, applying = false, reversal = null, identity = options.user()?.id || '', knownFile = ui.getCurrentFile?.(); // NEW
        const enabled = () => options.enabled?.() !== false; // NEW
        const activePage = () => ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        const remote = () => ui.openingFile || graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring; // NEW
        const notice = message => options.notice?.(message); // NEW
        const reset = () => { generation++; original.clear.call(manager); }; // NEW
        const updateIdentity = () => { const user = options.user()?.id || '', file = ui.getCurrentFile?.(); if (user !== identity || file !== knownFile) { identity = user; knownFile = file; reset(); } }; // NEW
        const read = () => capture(ui.getFileData()); // NEW
        model.execute = function (change) {
            updateIdentity(); // NEW
            if (enabled() && !remote() && !applying && !pending.has(model.currentEdit)) { try { pending.set(model.currentEdit, { before: read(), actor: identity, generation, file: knownFile, page: activePage() }); } catch (_) { pending.set(model.currentEdit, null); } } // NEW
            return original.execute.apply(this, arguments); // NEW
        };
        model.addListener(root.mxEvent.CHANGE, () => { revision++; }); // NEW
        manager.undoableEditHappened = function (edit) {
            if (remote() || applying || edit.__trellisUsersRejected) return; // NEW: incoming updates cannot trim a user's Redo branch.
            const start = pending.get(edit); pending.delete(edit); // NEW
            if (enabled() && start) {
                try {
                    const after = read(), changed = [...new Set([...start.before.objects.keys(), ...after.objects.keys()])].filter(key => fingerprint(start.before.objects.get(key)) !== fingerprint(after.objects.get(key))); // NEW
                    const keys = dependencies(start.before.objects, after.objects, changed), actors = new Set(edit.changes.map(c => c.__trellisOperation?.actorUserId).filter(Boolean)); // NEW
                    const supported = edit.source === model && edit.changes.every(c => typeof c.execute === 'function' && (nativeChanges.has(c.constructor?.name) || c.__trellisUsersActorStamp === true)); // NEW: page/root replacements and arbitrary custom commands are never probed on the live graph.
                    const references = [...new Set(edit.changes.flatMap(c => [c.cell, c.child, c.parent, c.previous, c.terminal]).filter(cell => cell instanceof root.mxCell))]; // NEW: a same-ID replacement must not reuse changes that reference detached native objects.
                    if (supported && changed.length && start.page === activePage() && start.before.envelope === after.envelope && actors.size <= 1 && (!actors.size || actors.has(start.actor))) entries.set(edit, { // NEW
                        actor: start.actor, generation: start.generation, file: start.file, page: start.page, // NEW
                        references, changes: edit.changes.slice(), envelope: after.envelope, changed, keys, // NEW
                        before: image(start.before.objects, keys), after: image(after.objects, keys) // NEW
                    }); // NEW
                } catch (_) { /* Unverifiable edits are retired on the next requested reversal. */ } // NEW
            }
            return original.record.apply(this, arguments); // NEW
        };
        manager.clear = function () { generation++; return original.clear.apply(this, arguments); }; // NEW
        const available = direction => !busy && original[direction === 'undo' ? 'canUndo' : 'canRedo'].call(manager); // NEW
        manager.canUndo = () => available('undo'); manager.canRedo = () => available('redo'); // NEW

        function retire(index, reason, skipped) {
            manager.history.splice(index, 1); if (index < manager.indexOfNextAdd) manager.indexOfNextAdd--; // NEW
            skipped.push(reason); manager.fireEvent(new root.mxEventObject(root.mxEvent.CLEAR)); // NEW
        }
        function report(skipped, message) { if (skipped.length) notice('Skipped ' + skipped.length + ' Undo/Redo entr' + (skipped.length === 1 ? 'y' : 'ies') + ': ' + [...new Set(skipped)].join('; ') + '.' + (message ? ' ' + message : '')); else if (message) notice(message); } // NEW

        /** Verify current native identities and object versions, then construct a detached candidate. */ // NEW
        function preparePreview(entry, edit, direction) {
            const current = read(), expected = direction === 'undo' ? entry.after : entry.before; // NEW
            const changedCommands = entry.changes.length !== edit.changes.length || entry.changes.some((change, i) => change !== edit.changes[i]); // NEW
            const detachedReference = entry.references.some(cell => expected.get(keyFor(entry.page, String(cell.id))) && model.getCell(cell.id) !== cell); // NEW
            if (entry.page !== activePage() || changedCommands || detachedReference) throw new Error('the native page or object identity changed'); // NEW
            if (current.envelope !== entry.envelope || entry.keys.some(key => { const dependency = !entry.changed.includes(key); return fingerprint(current.objects.get(key), dependency) !== fingerprint(expected.get(key), dependency); })) throw new Error('an affected object or dependency changed'); // CHANGE
            const proposed = preview(current, direction === 'undo' ? entry.before : entry.after, entry.changed), after = capture(proposed); // NEW
            if (dependencies(current.objects, after.objects, entry.changed).some(key => !entry.keys.includes(key))) throw new Error('a new dependency now uses this object'); // NEW
            return { current, proposed, after }; // NEW
        }

        /** Compensate a failed native reversal before allowing any graph capture or save. */ // NEW
        function executeEntry(edit, direction, before) {
            const priorReversal = reversal; reversal = { snapshot: before, clocks: new Map() }; // CHANGE: native XML swaps may omit metadata written after their original execution.
            const completed = [], methods = edit.changes.map(change => [change, change.execute]), flags = { undone: edit.undone, redone: edit.redone }; // NEW
            for (const [change, execute] of methods) change.execute = function () { const value = execute.apply(this, arguments); completed.push([change, execute]); return value; }; // NEW
            try { edit[direction](); manager.indexOfNextAdd += direction === 'undo' ? -1 : 1; return true; } // NEW
            catch (error) {
                const loading = ui.openingFile, sharing = graph.__trellisSharingApplying; ui.openingFile = true; graph.__trellisSharingApplying = true; // NEW
                try {
                    for (const [change, execute] of completed.reverse()) execute.call(change); Object.assign(edit, flags); // NEW
                    try { edit.notify(); } catch (_) { /* Snapshot verification below decides whether compensation succeeded. */ } // NEW
                    graph.refresh(); const restored = read(); // NEW
                    if (restored.envelope !== before.envelope || [...new Set([...restored.objects.keys(), ...before.objects.keys()])].some(key => fingerprint(restored.objects.get(key)) !== fingerprint(before.objects.get(key)))) throw new Error('The original diagram could not be restored.'); // NEW
                    notice('Undo/Redo failed; the original state was restored. ' + error.message); // NEW
                } catch (recoveryError) { graph.__trellisEditContext?.quarantine(new Error('Undo/Redo recovery failed. Reopen the saved project before saving. ' + recoveryError.message)); notice('Undo/Redo recovery failed. Reopen the saved project before saving.'); } // NEW
                finally { ui.openingFile = loading; graph.__trellisSharingApplying = sharing; } return false; // NEW
            } finally { reversal = priorReversal; for (const [change, execute] of methods) change.execute = execute; } // CHANGE
        }

        function run(direction) {
            updateIdentity(); if (busy) return false; if (!enabled()) return original[direction].call(manager); // NEW
            try { graph.__trellisEditContext?.assertCapturable(); } catch (error) { notice(error.message); return false; } // NEW
            const skipped = [], requestGeneration = generation, requestFile = knownFile, requestActor = identity; // NEW
            const next = () => {
                while (original[direction === 'undo' ? 'canUndo' : 'canRedo'].call(manager)) {
                    const index = direction === 'undo' ? manager.indexOfNextAdd - 1 : manager.indexOfNextAdd, edit = manager.history[index], entry = entries.get(edit); // NEW
                    if (!entry || !identity || entry.actor !== identity || entry.generation !== generation || entry.file !== knownFile || (direction === 'undo' ? edit.undone : !edit.undone)) { retire(index, 'entry belongs to another session or has no verifiable author', skipped); continue; } // NEW
                    let candidate; // NEW
                    try { candidate = preparePreview(entry, edit, direction); } // NEW
                    catch (error) { retire(index, error.message || 'entry cannot be reconstructed safely', skipped); continue; } // NEW
                    const { current, proposed, after } = candidate; // NEW
                    let decision; // NEW
                    try { decision = options.validate(permissionSnapshot(current), permissionSnapshot(after)); } catch (_) { decision = { allowed: false, reason: 'The reversal is not permitted.' }; } // NEW
                    if (!decision.allowed) { retire(index, decision.reason, skipped); continue; } // NEW
                    const localRevision = revision, localXml = ui.getFileData(), sharing = graph.__trellisSharing; // NEW
                    const apply = result => {
                        updateIdentity(); // NEW
                        const cancel = () => { if (result?.cancel) Promise.resolve(result.cancel()).catch(error => notice('Undo/Redo hold release failed: ' + error.message)); }; // NEW
                        if (requestGeneration !== generation || requestFile !== knownFile || requestActor !== identity || localRevision !== revision || manager.history[index] !== edit || localXml !== ui.getFileData()) { cancel(); report(skipped, 'Undo/Redo canceled because the editing context changed.'); return false; } // NEW
                        if (!result?.ok) { if (result?.unavailable) { report(skipped, result.reason || 'Undo/Redo checks are unavailable. Try again.'); return false; } retire(index, result?.reason || 'The reversal is not permitted.', skipped); return next(); } // NEW
                        if (result.isCurrent && !result.isCurrent()) { cancel(); report(skipped, 'Editing access changed. Try Undo/Redo again.'); return false; } // NEW
                        let applied; applying = true; try { applied = executeEntry(edit, direction, current); } finally { applying = false; } // NEW: native manager loops can otherwise execute unchecked insignificant entries.
                        if (!applied) { cancel(); return false; } // NEW
                        if (!edit.isSignificant()) return next(); // NEW: check every entry while retaining native significant-action grouping.
                        manager.fireEvent(new root.mxEventObject(direction === 'undo' ? root.mxEvent.UNDO : root.mxEvent.REDO, 'edit', edit)); report(skipped); return true; // NEW
                    };
                    if (graph.__trellisProjectFormat === 2) {
                        if (!sharing?.preflightHistory) { report(skipped, 'Undo/Redo checks are unavailable. Try again.'); return false; } // NEW
                        return Promise.resolve(sharing.preflightHistory({ direction, currentXml: localXml, xml: proposed, keys: entry.keys })).then(apply, error => { report(skipped, 'Undo/Redo checks are unavailable: ' + error.message); return false; }); // NEW
                    }
                    return apply({ ok: true }); // NEW
                }
                report(skipped); return false; // NEW
            };
            busy = true; let result; // NEW
            try { result = next(); } catch (error) { busy = false; notice('Undo/Redo could not be checked: ' + error.message); return false; } // NEW
            if (result?.then) return result.catch(error => { notice('Undo/Redo could not be completed: ' + error.message); return false; }).finally(() => { busy = false; manager.fireEvent(new root.mxEventObject(root.mxEvent.CLEAR)); }); // NEW
            busy = false; manager.fireEvent(new root.mxEventObject(root.mxEvent.CLEAR)); return result; // NEW
        }
        manager.undo = () => run('undo'); manager.redo = () => run('redo'); // NEW
        root.addEventListener?.('trellisUsersSessionChanged', updateIdentity); ui.editor.addListener?.('fileLoaded', () => { knownFile = ui.getCurrentFile?.(); identity = options.user()?.id || ''; reset(); }); // NEW
        /** Advance only clocks observed by this authorized local mutation; unmatched remote clocks remain conflicts.
         * Native Undo/Redo swaps XML values: previous is the value being reversed, restored is its replacement.
         * Reconcile only those exact field clocks, retaining authored snapshots and every other field's clock. */ // CHANGE
        function rebaseFieldVersions(cell, fields, previous, restored, versions, apply) { // CHANGE
            const key = keyFor(activePage(), String(cell.id)); // CHANGE
            const observed = reversal?.clocks.get(key) || JSON.parse(reversal?.snapshot.objects.get(key)?.node.getAttribute('trellis_field_versions_json') || '{}'); // CHANGE: use the checked pre-reversal image, then this reversal's own subsequent clock writes.
            for (const field of ['progress', 'annotation']) if (!fields.includes(field) && observed[field] && root.TrellisFieldProtocol.compareVersions(observed[field], versions[field]) > 0) versions[field] = observed[field]; // CHANGE: preserve the independent field clock from the actual checked source, not a historical XML replacement.
            apply?.(versions); // CHANGE: reconcile history only after the producer's native metadata write succeeds.
            for (const edit of manager.history) { // CHANGE
                const entry = entries.get(edit); if (!entry) continue; // CHANGE
                for (const index of [entry.before, entry.after]) { // CHANGE
                    const image = index.get(key); if (!image) continue; // CHANGE
                    const node = new root.DOMParser().parseFromString(image.xml, 'text/xml').documentElement; let clocks, changed = false; // CHANGE
                    try { clocks = JSON.parse(node.getAttribute('trellis_field_versions_json') || '{}'); if (!clocks || Array.isArray(clocks) || typeof clocks !== 'object') continue; } catch (_) { continue; } // CHANGE: malformed prior metadata stays unverifiable without breaking the authorized command.
                    for (const field of fields) { // CHANGE
                        if (!['progress', 'annotation'].includes(field) || ![previous[field], restored[field], observed[field]].some(value => canonical(value ?? null) === canonical(clocks[field] ?? null))) continue; // CHANGE
                        clocks[field] = versions[field]; changed = true; // CHANGE
                    } // CHANGE
                    if (!changed) continue; // CHANGE
                    node.setAttribute('trellis_field_versions_json', JSON.stringify(clocks)); // CHANGE
                    const hash = root.TrellisReferenceCore.snapshotDigest(canonical(normalize(node))); // CHANGE
                    index.set(key, { ...image, xml: new root.XMLSerializer().serializeToString(node), hash, dependencyHash: hash }); // CHANGE: all authored attributes, ordered children and native identities retain their strict images.
                } // CHANGE
            } // CHANGE
            reversal?.clocks.set(key, versions); // CHANGE: repeated native notifications may advance the same field more than once.
        } // CHANGE
        const api = { reset, busy: () => busy, rebaseFieldVersions }; graph.__trellisSessionHistory = api; return api; // CHANGE
    }
    root.TrellisSessionHistory = { install, capture, permissionSnapshot, dependencies, fingerprint, linkedIds, normalizeObject: normalize }; // CHANGE: native history uses the same complete field-clock normalization as the renderer.
})(globalThis);
