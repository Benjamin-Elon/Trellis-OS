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
        return Object.keys(requirements(before, after, changed)); // CHANGE: renderer and coordinator derive the same dependency purposes.
    } // CHANGE

    /** Ancestors establish containment; only spatial commands depend on their geometry. */ // CHANGE
    function requirements(before, after, changed) { // CHANGE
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
            }
        }
        const purposes = Object.fromEntries([...result].map(key => [key, changed.includes(key) ? 'write' : 'full'])); // CHANGE
        const spatial = changed.some(key => before.get(key)?.geometry !== after.get(key)?.geometry || before.get(key)?.parent !== after.get(key)?.parent); // CHANGE
        for (const index of [before, after]) for (const key of result) { // CHANGE
            const seen = new Set(); for (let parent = index.get(key)?.parent; parent && !seen.has(parent); parent = index.get(parent)?.parent) { // CHANGE
                if (!Object.hasOwn(purposes, parent)) purposes[parent] = spatial ? 'spatial' : 'ancestor'; seen.add(parent); // CHANGE
            } // CHANGE
        } // CHANGE
        return purposes; // CHANGE
    }

    /** Purpose-specific evidence never relaxes an object whose complete value is restored. */ // CHANGE
    function evidence(cell, purpose) { // CHANGE
        if (!cell) return null; // CHANGE
        if (purpose === 'ancestor') return canonical([cell.parent]); // CHANGE
        if (purpose === 'spatial') return canonical([cell.parent, cell.geometry]); // CHANGE
        return fingerprint(cell, purpose !== 'write'); // CHANGE
    } // CHANGE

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
                    hash, dependencyHash, geometry: canonical(cell.getElementsByTagName('mxGeometry')[0] ? normalize(cell.getElementsByTagName('mxGeometry')[0]) : null), // CHANGE: detached and coordinator indexes share spatial evidence.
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

    const stages = {
        save: 'Waiting for project save', objects: 'Checking affected objects',
        permissions: 'Checking permissions', access: 'Confirming editing access',
        recheck: 'Rechecking recent changes', apply: 'Restoring changes',
        recovery: 'Recovering the previous state'
    };

    // Keep the editor's status and callback intact. Native status renders replace
    // the children of the slot, so reattach only the current operation's node.
    function createProgress(ui) {
        const graph = ui.editor.graph;
        let sequence = 0, state = null, node = null, timer = null, disposed = false;
        let finishFrame = null;
        const now = () => root.performance.now();
        function render() {
            root.clearTimeout(timer);
            timer = null;
            const host = ui.statusContainer;
            if (!host || !state || state.stage === 'review') {
                node?.remove();
                node = null;
                return;
            }
            const elapsed = now() - state.startedAt;
            if (elapsed < 2000) {
                const current = state;
                timer = root.setTimeout(() => {
                    if (current === state) render();
                }, Math.ceil((elapsed < 200 ? 200 : 2000) - elapsed));
            }
            if (elapsed < 200) return;
            if (!node) {
                node = root.document.createElement('span');
                node.className = 'trellis-history-progress';
                node.setAttribute('role', 'status');
                node.setAttribute('aria-live', 'polite');
                node.setAttribute('aria-atomic', 'true');
            }
            const action = state.direction === 'undo' ? 'Undoing' : 'Redoing';
            const text = action + (elapsed < 2000 ? '' : ' · ' + stages[state.stage]) + '…';
            if (node.parentNode !== host) host.appendChild(node);
            if (node.textContent !== text) node.textContent = text;
        }
        function publish(value) {
            state = value;
            render();
            graph.fireEvent(new root.mxEventObject('trellisSessionHistoryProgress', 'progress', state));
        }
        function start(direction, stage) {
            const prior = ui.statusContainer?.querySelector('.trellis-history-notice');
            if (prior?.classList.contains('geStatusDiv') && !ui.editor.statusFunction) ui.editor.setStatus('');
            else prior?.remove();
            publish(Object.freeze({ id: ++sequence, direction, stage, startedAt: now() }));
        }
        function stage(name) {
            if (state && state.stage !== name) publish(Object.freeze({ ...state, stage: name }));
        }
        // Only a visible slow managed request needs a paint opportunity. Bound
        // the wait even when a background Electron window throttles frames.
        function afterPaint(run) {
            if (!node?.isConnected || !root.requestAnimationFrame || root.document.hidden) return run();
            return new Promise(resolve => {
                let frame, timeout;
                finishFrame = () => {
                    root.cancelAnimationFrame(frame);
                    root.clearTimeout(timeout);
                    finishFrame = null;
                    resolve();
                };
                timeout = root.setTimeout(finishFrame, 80);
                frame = root.requestAnimationFrame(() => { frame = root.requestAnimationFrame(finishFrame); });
            }).then(run);
        }
        function clear() {
            finishFrame?.();
            if (state) publish(null);
        }
        ui.editor.addListener?.('statusChanged', render);
        return { start, stage, clear, afterPaint, read: () => state, disposed: () => disposed,
            dispose() {
                disposed = true;
                ui.editor.removeListener?.(render);
                clear();
            }
        };
    }

    /** Install once per editor. Native edit.undo()/redo() remain available to internal compensation. */ // NEW
    function install(ui, options) {
        const graph = ui.editor.graph, model = graph.getModel(), manager = ui.editor.undoManager; // NEW
        if (!manager || graph.__trellisSessionHistory) return graph.__trellisSessionHistory; // NEW
        const entries = new WeakMap(), pending = new WeakMap(), identifiers = new WeakMap(), skipped = new Map(), original = { execute: model.execute, record: manager.undoableEditHappened, undo: manager.undo, redo: manager.redo, canUndo: manager.canUndo, canRedo: manager.canRedo, clear: manager.clear }; // CHANGE
        let sequence = 0, confirmation = null, firstFailure = null, lastFailure = null, activeFailure = null; // CHANGE
        const recordingFailures = new WeakMap(), origins = new WeakMap();
        const recent = [];
        let generation = 0, revision = 0, busy = false, applying = false, reversal = null, identity = options.user()?.id || '', knownFile = ui.getCurrentFile?.(); // NEW
        const enabled = () => options.enabled?.() !== false; // NEW
        const activePage = () => ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        const remote = () => ui.openingFile || graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring; // NEW
        const progress = createProgress(ui);
        const notice = message => {
            progress.clear();
            if (!progress.disposed()) options.notice?.(message);
        };
        const changedEvent = () => graph.fireEvent(new root.mxEventObject('trellisSessionHistoryChanged')); // CHANGE
        const reset = () => { generation++; progress.clear(); confirmation = null; skipped.clear(); recent.length = 0; firstFailure = lastFailure = activeFailure = null; original.clear.call(manager); changedEvent(); };
        const updateIdentity = () => { const user = options.user()?.id || '', file = ui.getCurrentFile?.(); if (user !== identity || file !== knownFile) { identity = user; knownFile = file; reset(); } }; // NEW
        const read = () => capture(ui.getFileData()); // NEW
        model.execute = function (change) {
            updateIdentity(); // NEW
            if (!remote() && !applying) confirmation = null; // CHANGE: a new local command cannot confirm an earlier skip.
            if (enabled() && !remote() && !applying && !pending.has(model.currentEdit)) { try { pending.set(model.currentEdit, { before: read(), actor: identity, generation, file: knownFile, page: activePage() }); } catch (_) { pending.set(model.currentEdit, null); } } // NEW
            return original.execute.apply(this, arguments); // NEW
        };
        model.addListener(root.mxEvent.CHANGE, () => { revision++; }); // NEW
        manager.undoableEditHappened = function (edit) {
            if (remote() || applying || edit.__trellisUsersRejected) return; // NEW: incoming updates cannot trim a user's Redo branch.
            if (graph.__trellisLocalView?.moduleLayout?.historyEntry(edit)) {
                updateIdentity();
                confirmation = null;
                return original.record.call(manager, edit);
            }
            const start = pending.get(edit); pending.delete(edit); // NEW
            if (!start) recordingFailures.set(edit, start === null ? 'CAPTURE_FAILED' : 'MISSING_SNAPSHOT'); // NEW
            if (enabled() && start) {
                try {
                    const after = read(), changed = [...new Set([...start.before.objects.keys(), ...after.objects.keys()])].filter(key => fingerprint(start.before.objects.get(key)) !== fingerprint(after.objects.get(key))); // NEW
                    const purposes = requirements(start.before.objects, after.objects, changed), keys = Object.keys(purposes), actors = new Set(edit.changes.map(c => c.__trellisOperation?.actorUserId).filter(Boolean)); // CHANGE
                    const supported = edit.source === model && edit.changes.every(c => typeof c.execute === 'function' && (nativeChanges.has(c.constructor?.name) || c.__trellisUsersActorStamp === true)); // NEW: page/root replacements and arbitrary custom commands are never probed on the live graph.
                    const references = [...new Set(edit.changes.flatMap(c => [c.cell, c.child, c.parent, c.previous, c.terminal]).filter(cell => cell instanceof root.mxCell))]; // NEW: a same-ID replacement must not reuse changes that reference detached native objects.
                    const issue = !supported ? 'UNSUPPORTED_COMMAND' : !changed.length ? 'EMPTY_CHANGE' : start.page !== activePage() ? 'PAGE_CHANGED' : // NEW
                        start.before.envelope !== after.envelope ? 'ENVELOPE' : actors.size && (actors.size > 1 || !actors.has(start.actor)) ? 'AUTHOR_MISMATCH' : null; // NEW
                    if (issue) recordingFailures.set(edit, issue); // NEW
                    else entries.set(edit, { // CHANGE
                        actor: start.actor, generation: start.generation, file: start.file, page: start.page, // NEW
                        references, changes: edit.changes.slice(), envelope: after.envelope, changed, keys, purposes, // CHANGE
                        before: image(start.before.objects, keys), after: image(after.objects, keys) // NEW
                    }); // NEW
                } catch (_) { recordingFailures.set(edit, 'CAPTURE_FAILED'); } // CHANGE
            }
            return original.record.apply(this, arguments); // NEW
        };
        manager.clear = reset; // CHANGE
        const available = direction => !busy && original[direction === 'undo' ? 'canUndo' : 'canRedo'].call(manager); // NEW
        manager.canUndo = () => available('undo'); manager.canRedo = () => available('redo'); // NEW

        /** Stable session IDs and descriptions contain identities, never serialized object values. */ // CHANGE
        function description(edit, entry) { // CHANGE
            if (!identifiers.has(edit)) identifiers.set(edit, 'session-history-' + (++sequence)); // CHANGE
            const objects = [...new Set(edit.changes.map(change => change.cell?.id || change.child?.id).filter(Boolean).map(String))]; // CHANGE
            const created = entry?.changed.some(key => !entry.before.get(key) && entry.after.get(key)), removed = entry?.changed.some(key => entry.before.get(key) && !entry.after.get(key)); // CHANGE
            const moved = entry?.changed.some(key => entry.before.get(key) && entry.after.get(key) &&
                (entry.before.get(key).parent !== entry.after.get(key).parent || entry.before.get(key).geometry !== entry.after.get(key).geometry));
            return { id: identifiers.get(edit), action: created ? 'Create object' : removed ? 'Remove object' : moved ? 'Move object' : 'Edit object', objects }; // CHANGE
        } // CHANGE
        function failure(reason, check, key = null, properties = []) { return Object.assign(new Error(reason), { check, key, properties }); } // CHANGE
        const recordingReasons = { // NEW
            CAPTURE_FAILED: 'The original diagram state could not be recorded.', MISSING_SNAPSHOT: 'The starting state of this edit is missing.', // NEW
            EMPTY_CHANGE: 'No reversible diagram change was recorded.', UNSUPPORTED_COMMAND: 'This command cannot be reversed safely.', // NEW
            PAGE_CHANGED: 'The page changed while recording this edit.', ENVELOPE: 'The document structure changed.', // NEW
            AUTHOR_MISMATCH: 'The edit contains changes from a different author.' // NEW
        }; // NEW
        /** Use object types and stable identifiers only. Never retain object values or exception text. */ // NEW
        function detail(error, edit, entry, direction) { // CHANGE
            const info = description(edit, entry), key = error.key || null; // NEW
            const id = entry?.before.get(key)?.id || entry?.after.get(key)?.id || info.objects[0]; // NEW
            const cell = id && model.getCell(id); // NEW
            const type = cell?.getAttribute?.('lane_key') ? 'task lane' : cell?.getAttribute?.('kanban_card') === '1' ? 'task' : cell?.getAttribute?.('tiler_group') === '1' ? 'planting' : 'object'; // NEW
            const status = graph.__trellisSharing?.getStatus?.(); // NEW
            const properties = error.properties || []; // NEW
            const order = error.check === 'CONFLICT' && type === 'task lane' && properties.includes('children'); // NEW
            const reason = order ? 'The tasks or their order changed.' : error.message || 'The reversal could not be checked.'; // NEW
            return { ...info, direction, reason, check: error.check, key, properties, objectId: id, addedId: error.addedId,
                dependency: !!key && entry?.purposes[key] !== 'write' && error.check === 'CONFLICT',
                item: id ? type + ' ' + id : info.action,
                revision: graph.__trellisSharedPolicy?.policyRevision ?? null, cursor: manager.indexOfNextAdd, // NEW
                holds: status?.collaboration?.holds?.filter(hold => !key || hold.key === key).length ?? null, // NEW
                available: status?.editingAvailability?.available ?? null }; // NEW
        } // NEW
        // Resolve short canvas names at display time. Never retain object values in diagnostics.
        function displayName(id, fallback) {
            const cell = id && model.getCell(id);
            if (!cell?.getAttribute) return fallback;
            const attr = name => cell.getAttribute(name);
            const name = attr('garden_module') === '1' ? attr('garden_name') || attr('label') :
                attr('garden_bed') === '1' ? attr('user_bed_name') || attr('label') :
                ['team_module','task_module','roadmap_module','tiler_group'].some(key => attr(key) === '1') ? attr('label') : '';
            return name && !/[<>]/.test(name) ? name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 80) || fallback : fallback;
        }
        function explain(info) {
            const item = displayName(info.objectId, info.item);
            const verb = { 'Create object': 'creating', 'Remove object': 'removing', 'Move object': 'moving' }[info.action] || 'editing';
            const title = info.direction === 'undo' ? 'Undo' : 'Redo';
            if (info.temporary) return title + ' ' + info.reason;
            if (info.dependency) return 'Cannot ' + info.direction + ' because a related object changed (' + item + '). ' + info.reason;
            const target = 'Cannot ' + info.direction + ' ' + verb + ' ' + item;
            if (info.addedId) return target + ' because it now contains ' + displayName(info.addedId, 'another object') + '.';
            if (info.check === 'CONFLICT' && info.properties.includes('geometry')) return target + ' because its position or size changed.';
            return target + '. ' + info.reason;
        }
        function recordDiagnostic(diagnostic) {
            firstFailure ||= diagnostic;
            lastFailure = diagnostic;
            recent.unshift(diagnostic);
            if (recent.length > 50) recent.pop();
        }
        function remember(error, edit, entry, direction) { // NEW
            const diagnostic = detail(error, edit, entry, direction); // NEW
            if (!origins.has(edit)) origins.set(edit, diagnostic); // NEW
            recordDiagnostic(diagnostic);
            activeFailure = { ...diagnostic, original: origins.get(edit) }; // NEW
            const item = skipped.get(diagnostic.id); if (item) item.detail = activeFailure; // NEW
            return activeFailure; // NEW
        } // CHANGE
        /** Diagnose differing property names without placing XML or profile values in diagnostics. */ // CHANGE
        function differingProperties(actual, prior) { // CHANGE
            const properties = ['parent', 'geometry', 'children'].filter(name => canonical(actual?.[name]) !== canonical(prior?.[name])); // CHANGE
            const node = cell => cell?.node || (cell?.xml ? new root.DOMParser().parseFromString(cell.xml, 'text/xml').documentElement : null); // CHANGE
            const left = node(actual), right = node(prior); // CHANGE
            if (!left || !right) return ['existence']; // CHANGE
            const compare = (a, b, prefix) => { const x = attrs(a), y = attrs(b); for (const name of new Set([...Object.keys(x), ...Object.keys(y)])) if (x[name] !== y[name]) properties.push(prefix + name); }; // CHANGE
            compare(left, right, 'attributes.'); // CHANGE
            compare(left.nodeName === 'mxCell' ? left : left.getElementsByTagName('mxCell')[0], right.nodeName === 'mxCell' ? right : right.getElementsByTagName('mxCell')[0], 'model.'); // CHANGE
            return properties.length ? properties : ['content']; // CHANGE
        } // CHANGE
        /** First failure warns; a matching second request parks exactly one entry without executing another. */ // CHANGE
        function blocked(error, edit, entry, direction, index, retrying) { // CHANGE
            const diagnostic = remember(error, edit, entry, direction); // CHANGE
            const signature = canonical([diagnostic.check, diagnostic.key, diagnostic.properties, diagnostic.reason, diagnostic.addedId || null]); // NEW: volatile hold counts are not confirmation evidence.
            const same = confirmation?.edit === edit && confirmation.direction === direction && confirmation.page === activePage() && confirmation.signature === signature; // CHANGE
            if (retrying) { notice(diagnostic.reason); changedEvent(); return false; } // CHANGE
            if (same) { // CHANGE
                skipped.set(diagnostic.id, { edit, direction, detail: diagnostic }); // CHANGE
                manager.history.splice(index, 1); if (index < manager.indexOfNextAdd) manager.indexOfNextAdd--; confirmation = null; // CHANGE
                notice('Skipped ' + direction + ' action; retained in History → Skipped actions. No diagram content changed.'); // CHANGE
            } else { // CHANGE
                confirmation = { edit, direction, page: activePage(), signature }; // CHANGE
                notice(explain(diagnostic) + ' Press ' + direction + ' again to skip this action and keep it in History.');
            } // CHANGE
            changedEvent(); return false; // CHANGE
        } // CHANGE

        /** Verify current native identities and object versions, then construct a detached candidate. */ // NEW
        function preparePreview(entry, edit, direction) {
            const current = read(), expected = direction === 'undo' ? entry.after : entry.before; // NEW
            const changedCommands = entry.changes.length !== edit.changes.length || entry.changes.some((change, i) => change !== edit.changes[i]); // NEW
            const detachedReference = entry.references.some(cell => expected.get(keyFor(entry.page, String(cell.id))) && model.getCell(cell.id) !== cell); // NEW
            if (entry.page !== activePage() || changedCommands || detachedReference) throw failure('The page changed or an object was replaced.', 'IDENTITY', null, ['page', 'nativeIdentity']); // CHANGE
            if (current.envelope !== entry.envelope) throw failure('The document structure changed.', 'ENVELOPE', null, ['envelope']); // CHANGE
            for (const key of entry.keys) if (evidence(current.objects.get(key), entry.purposes[key]) !== evidence(expected.get(key), entry.purposes[key])) { // CHANGE
                const actual = current.objects.get(key), prior = expected.get(key), properties = differingProperties(actual, prior); // CHANGE
                const added = actual?.children.find(child => !prior?.children.includes(child));
                const reason = properties.includes('existence') ? 'The object was removed or replaced.' :
                    properties.includes('parent') ? 'The object moved to a different container.' :
                    properties.includes('children') ? 'The contents or their order changed.' :
                    properties.includes('geometry') ? 'The position or size changed.' :
                    'The object’s properties changed.';
                const error = failure(reason, 'CONFLICT', key, properties);
                if (added && prior) error.addedId = current.objects.get(added)?.id;
                throw error;
            } // CHANGE
            const proposed = preview(current, direction === 'undo' ? entry.before : entry.after, entry.changed), after = capture(proposed); // NEW
            const ranks = { ancestor: 0, spatial: 1, full: 2, write: 3 }, needed = requirements(current.objects, after.objects, entry.changed); // CHANGE
            if (Object.keys(needed).some(key => !entry.keys.includes(key) || ranks[needed[key]] > ranks[entry.purposes[key]])) throw failure('Another object now depends on it.', 'NEW_DEPENDENCY', null, ['relationships']); // CHANGE
            return { current, proposed, after }; // NEW
        }

        /** Compensate a failed native reversal before allowing any graph capture or save. */ // NEW
        function executeEntry(edit, direction, before) {
            const priorReversal = reversal; reversal = { snapshot: before, clocks: new Map() }; // CHANGE: native XML swaps may omit metadata written after their original execution.
            const completed = [], methods = edit.changes.map(change => [change, change.execute]), flags = { undone: edit.undone, redone: edit.redone }; // NEW
            for (const [change, execute] of methods) change.execute = function () { const value = execute.apply(this, arguments); completed.push([change, execute]); return value; }; // NEW
            try { edit[direction](); manager.indexOfNextAdd += direction === 'undo' ? -1 : 1; return true; } // NEW
            catch (error) {
                progress.stage('recovery');
                const loading = ui.openingFile, sharing = graph.__trellisSharingApplying; ui.openingFile = true; graph.__trellisSharingApplying = true; // NEW
                try {
                    for (const [change, execute] of completed.reverse()) execute.call(change); Object.assign(edit, flags); // NEW
                    try { edit.notify(); } catch (_) { /* Snapshot verification below decides whether compensation succeeded. */ } // NEW
                    graph.refresh(); const restored = read(); // NEW
                    if (restored.envelope !== before.envelope || [...new Set([...restored.objects.keys(), ...before.objects.keys()])].some(key => fingerprint(restored.objects.get(key)) !== fingerprint(before.objects.get(key)))) throw new Error('The original diagram could not be restored.'); // NEW
                    notice(remember(failure('Undo/Redo failed and the original state was restored.', 'EXECUTION_FAILED'), edit, entries.get(edit), direction).reason); // CHANGE
                } catch (_) { // CHANGE
                    const problem = failure('Undo/Redo recovery failed. Reopen the saved project before saving.', 'RECOVERY_QUARANTINE'); // NEW
                    graph.__trellisEditContext?.quarantine(problem); // NEW
                    notice(remember(problem, edit, entries.get(edit), direction).reason); // NEW
                } // NEW
                finally { ui.openingFile = loading; graph.__trellisSharingApplying = sharing; } return false; // NEW
            } finally { reversal = priorReversal; for (const [change, execute] of methods) change.execute = execute; } // CHANGE
        }

        /** Check every native entry before reversing it; rejected requests never walk past it. */ // CHANGE
        function run(direction, retrying = false, event = null) { // CHANGE
            updateIdentity(); // CHANGE
            if (busy || event?.repeat || progress.disposed()) return false;
            // Only entries registered by this view can bypass shared-history checks.
            // A stale layout action consumes one keypress, never an adjacent project edit.
            const position = manager.indexOfNextAdd - (direction === 'undo' ? 1 : 0);
            const local = graph.__trellisLocalView?.moduleLayout?.historyEntry(manager.history[position]);
            if (local) {
                confirmation = null;
                if (!local()) {
                    manager.history.splice(position, 1);
                    if (direction === 'undo') manager.indexOfNextAdd--;
                    manager.fireEvent(new root.mxEventObject(root.mxEvent.CLEAR));
                    changedEvent();
                    return false;
                }
                original[direction].call(manager);
                changedEvent();
                return true;
            }
            if (confirmation?.direction !== direction || confirmation?.page !== activePage()) confirmation = null; // CHANGE
            if (!enabled()) return original[direction].call(manager, event); // CHANGE
            try { graph.__trellisEditContext?.assertCapturable(); } catch (error) { confirmation = null; notice(error.message); return false; } // CHANGE
            const requestGeneration = generation, requestFile = knownFile, requestActor = identity, requestPage = activePage(); // CHANGE
            const requestSharing = graph.__trellisSharing, format = graph.__trellisProjectFormat;
            const requestRoot = model.getRoot();
            const pause = (check, reason) => {
                confirmation = activeFailure = null;
                const info = { direction, check, reason, temporary: true, cursor: manager.indexOfNextAdd };
                // A retired project must never populate the next project's History.
                if (generation === requestGeneration) recordDiagnostic(info);
                notice(explain(info));
                return false;
            };
            function invalidation(cursor, edit) {
                if (progress.disposed()) return ['DISPOSED', 'canceled because the editor closed.'];
                updateIdentity();
                if (requestFile !== knownFile) return ['PROJECT_CHANGED', 'canceled because you switched projects.'];
                if (requestActor !== identity) return ['USER_CHANGED', 'canceled because the signed-in user changed.'];
                if (requestPage !== activePage()) return ['PAGE_CHANGED', 'canceled because you switched pages.'];
                if (requestGeneration !== generation || requestRoot !== model.getRoot()) return ['SESSION_CHANGED', 'canceled because the document or its history was reloaded.'];
                if (requestSharing !== graph.__trellisSharing || format !== graph.__trellisProjectFormat || !enabled())
                    return ['ACCESS_CHANGED', 'canceled because the editing session changed. Try again.'];
                if (cursor !== manager.indexOfNextAdd || manager.history[cursor - (direction === 'undo' ? 1 : 0)] !== edit)
                    return ['ORDER_CHANGED', 'canceled because another edit changed the ' + direction + ' order.'];
                return null;
            }
            const unavailable = () => pause('CHECK_UNAVAILABLE', 'paused because editing access could not be confirmed. Try again.');
            const accessChanged = () => pause('ACCESS_CHANGED', 'canceled because permissions or editing access changed. Try again.');
            let retries = 0;
            const next = (approved = null, rechecking = false) => {
                if (!original[direction === 'undo' ? 'canUndo' : 'canRedo'].call(manager)) return false; // CHANGE
                const index = direction === 'undo' ? manager.indexOfNextAdd - 1 : manager.indexOfNextAdd, edit = manager.history[index], entry = entries.get(edit); // CHANGE
                const reject = error => blocked(error, edit, entry, direction, index, retrying); // CHANGE
                const issue = recordingFailures.get(edit); // NEW
                if (issue) return reject(failure(recordingReasons[issue], issue)); // NEW
                if (!entry || !identity || entry.actor !== identity || entry.generation !== generation || entry.file !== knownFile || (direction === 'undo' ? edit.undone : !edit.undone)) return reject(failure('This action belongs to another session or its author could not be verified.', 'SESSION')); // CHANGE
                progress.stage(rechecking ? 'recheck' : 'objects');
                let candidate;
                try { candidate = preparePreview(entry, edit, direction); } catch (error) { return reject(error.check ? error : failure('History entry cannot be reconstructed safely.', 'INVALID_ENTRY')); } // CHANGE
                const { current, proposed, after } = candidate; // CHANGE
                progress.stage('permissions');
                let decision;
                const validate = () => options.validate(permissionSnapshot(current), permissionSnapshot(after), entry.changes); // NEW
                try { decision = validate(); } catch (_) { decision = { allowed: false, reason: 'The reversal is not permitted.' }; } // CHANGE
                if (!decision.allowed) return rechecking ? accessChanged() : reject(failure(decision.reason, 'PERMISSION_DENIED', decision.key, decision.properties));
                const localRevision = revision, localXml = ui.getFileData(), sharing = graph.__trellisSharing;
                const cursor = manager.indexOfNextAdd;
                const stale = () => invalidation(cursor, edit);
                if (approved && (!decision.review || approved !== decision.fingerprint)) return accessChanged();
                if (decision.review && !approved) {
                    confirmation = null;
                    progress.stage('review');
                    return decision.review().then(ok => {
                        const changed = stale();
                        if (changed) return pause(...changed);
                        return ok ? next(decision.fingerprint, true) : false;
                    });
                }
                const apply = result => {
                    // Never reuse a stale proposal or its claims. Recheck the same
                    // native entry after release, including any edits during release.
                    const release = then => result?.cancel ?
                        Promise.resolve().then(() => result.cancel()).then(then, () => pause('RELEASE_FAILED', 'paused because an editing hold could not be released. Try again.')) : then();
                    const changed = stale();
                    if (changed) return release(() => pause(...changed));
                    if (localRevision !== revision || localXml !== ui.getFileData() || result?.code === 'BASELINE_CHANGED') {
                        progress.stage('recheck');
                        return release(() => {
                            const retired = stale();
                            if (retired) return pause(...retired);
                            if (++retries > 2) return pause('DOCUMENT_BUSY', 'paused because the diagram kept changing during validation. Try again.');
                            return next(approved, true);
                        });
                    }
                    if (!result?.ok) return release(() => {
                        const retired = stale();
                        if (retired) return pause(...retired);
                        if (result?.code === 'ACCESS_CHANGED') return accessChanged();
                        if (!result || result.unavailable || result.code === 'CHECK_UNAVAILABLE')
                            return result?.reason ? pause(result.code || 'CHECK_UNAVAILABLE', 'paused. ' + result.reason) : unavailable();
                        return reject(failure(result.reason || 'The coordinator refused this action.', result.code || 'REJECTED', result.key, result.properties));
                    });
                    if (result.isCurrent && !result.isCurrent()) return release(accessChanged);
                    if (format === 2) {
                        let latest;
                        try { latest = validate(); } catch (_) { return release(unavailable); }
                        if (!latest.allowed || latest.fingerprint !== decision.fingerprint) return release(accessChanged);
                    }
                    progress.stage('apply');
                    let applied; applying = true; try { applied = executeEntry(edit, direction, current); } finally { applying = false; } // CHANGE
                    if (!applied) { confirmation = null; return release(() => false); }
                    confirmation = activeFailure = null; origins.delete(edit); // CHANGE
                    if (!retrying && !edit.isSignificant()) return next(); // CHANGE
                    manager.fireEvent(new root.mxEventObject(direction === 'undo' ? root.mxEvent.UNDO : root.mxEvent.REDO, 'edit', edit)); return true; // CHANGE
                }; // CHANGE
                if (graph.__trellisProjectFormat === 2) { // CHANGE
                    if (!sharing?.preflightHistory) return unavailable();
                    // A garden being restored may exist only in the detached preview.
                    const digests = new Set(), core = root.TrellisReferenceCore;
                    for (const key of entry.changed) for (const snapshot of [current, after]) {
                        const raw = snapshot.objects.get(key)?.node.getAttribute(core.ATTR);
                        if (!raw) continue;
                        const pointer = JSON.parse(raw);
                        if (core.externalReference(pointer)) digests.add(pointer.digest);
                    }
                    const check = () => {
                        const changed = stale();
                        if (changed) return pause(...changed);
                        if (localRevision !== revision) return apply(null);
                        progress.stage(rechecking ? 'recheck' : 'access');
                        return Promise.resolve(sharing.preflightHistory({ direction, currentXml: localXml, xml: proposed, keys: entry.keys, requirements: entry.purposes, referenceDigests: [...digests] }))
                            .then(result => {
                                if (!result?.ok) return apply(result);
                                progress.stage('apply');
                                return progress.afterPaint(() => apply(result));
                            }, () => apply(null));
                    };
                    return progress.afterPaint(check);
                }
                return apply({ ok: true }); // CHANGE
            }; // CHANGE
            const settled = () => {
                busy = false;
                progress.clear();
                if (!progress.disposed()) { manager.fireEvent(new root.mxEventObject(root.mxEvent.CLEAR)); changedEvent(); }
            };
            busy = true; let result; // CHANGE
            try { // CHANGE
                const cursor = manager.indexOfNextAdd, edit = manager.history[position];
                const waiting = format === 2 && requestSharing?.waitForHistorySave;
                progress.start(direction, waiting ? 'save' : 'objects');
                for (const name of ['undo', 'redo']) ui.actions?.get?.(name)?.setEnabled?.(false);
                result = waiting ? requestSharing.waitForHistorySave().then(() => {
                    progress.stage('objects');
                    return progress.afterPaint(() => {
                        const changed = invalidation(cursor, edit);
                        return changed ? pause(...changed) : next();
                    });
                }) : next();
            } catch (_) { settled(); return unavailable(); }
            if (result?.then) return result.catch(unavailable).finally(settled);
            settled(); return result; // CHANGE
        } // CHANGE
        /** Retry is a temporary cursor insertion, not a new edit that trims the existing Redo branch. */ // CHANGE
        function retrySkipped(id) { // CHANGE
            updateIdentity(); const item = skipped.get(id); if (!item || busy) return false; // CHANGE
            const cursor = manager.indexOfNextAdd, requestGeneration = generation; // CHANGE
            confirmation = null; manager.history.splice(cursor, 0, item.edit); if (item.direction === 'undo') manager.indexOfNextAdd++; // CHANGE
            const finish = ok => { // CHANGE
                if (requestGeneration === generation) { // CHANGE
                    if (ok) skipped.delete(id); // CHANGE
                    else { const index = manager.history.indexOf(item.edit); if (index >= 0) { manager.history.splice(index, 1); if (index < manager.indexOfNextAdd) manager.indexOfNextAdd--; } } // CHANGE: remove only our temporary insertion; never replace newer local history after a canceled asynchronous retry.
                    confirmation = null; manager.fireEvent(new root.mxEventObject(root.mxEvent.CLEAR)); changedEvent(); // CHANGE
                } // CHANGE
                return ok; // CHANGE
            }; // CHANGE
            try { const result = run(item.direction, true); return result?.then ? result.then(finish, () => finish(false)) : finish(result); } // CHANGE
            catch (_) { return finish(false); } // CHANGE
        } // CHANGE
        manager.undo = event => run('undo', false, event); manager.redo = event => run('redo', false, event); // CHANGE: keyboard evidence travels with its own request, without global event timing.
        root.addEventListener?.('trellisUsersSessionChanged', updateIdentity); // CHANGE
        ui.editor.addListener?.('pageSelected', () => { confirmation = null; }); // CHANGE
        ui.editor.addListener?.('fileLoaded', () => { knownFile = ui.getCurrentFile?.(); identity = options.user()?.id || ''; reset(); }); // CHANGE
        /** Advance only clocks observed by this authorized local mutation; unmatched remote clocks remain conflicts.
         * Native Undo/Redo swaps XML values: previous is the value being reversed, restored is its replacement.
         * Reconcile only those exact field clocks, retaining authored snapshots and every other field's clock. */ // CHANGE
        function rebaseFieldVersions(cell, fields, previous, restored, versions, apply) { // CHANGE
            const key = keyFor(activePage(), String(cell.id)); // CHANGE
            const observed = reversal?.clocks.get(key) || JSON.parse(reversal?.snapshot.objects.get(key)?.node.getAttribute('trellis_field_versions_json') || '{}'); // CHANGE: use the checked pre-reversal image, then this reversal's own subsequent clock writes.
            for (const field of ['progress', 'annotation']) if (!fields.includes(field) && observed[field] && root.TrellisFieldProtocol.compareVersions(observed[field], versions[field]) > 0) versions[field] = observed[field]; // CHANGE: preserve the independent field clock from the actual checked source, not a historical XML replacement.
            apply?.(versions); // CHANGE: reconcile history only after the producer's native metadata write succeeds.
            for (const edit of new Set([...manager.history, ...Array.from(skipped.values(), item => item.edit)])) { // CHANGE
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
        const api = { reset, busy: () => busy, progress: progress.read, dispose: progress.dispose, replaying: () => applying, rebaseFieldVersions, retrySkipped,
            listSkipped: () => JSON.parse(JSON.stringify(Array.from(skipped.values(), item => item.detail))), // CHANGE: detach nested originals too.
            explain, diagnostics: () => JSON.parse(JSON.stringify({ firstFailure, lastFailure, activeFailure, recent })) };
        graph.__trellisSessionHistory = api; return api; // CHANGE
    }
    root.TrellisSessionHistory = { install, capture, permissionSnapshot, dependencies, requirements, evidence, fingerprint, linkedIds, normalizeObject: normalize }; // CHANGE: native history uses the same complete field-clock normalization as the renderer.
})(globalThis);
