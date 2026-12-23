/** Garden-scoped reference orchestration, templates, drafts and owner review. */ // NEW
(function (root) {
    function install(ui) {
        const C = root.TrellisReferenceCore, graph = ui.editor.graph, model = graph.getModel();
        if (graph.__trellisReferences) return;
        let referencesDisposed = false; // CHANGE
        const drafts = new Map(), contexts = new Set(), authorizedReferenceChanges = new WeakSet(), defaultChanges = new WeakSet(), draftLoads = new Map(), draftWrites = new Map(), draftReady = new Set(); // CHANGE
        const attr = (cell, key) => cell?.getAttribute?.(key) ?? cell?.value?.getAttribute?.(key) ?? '';
        const json = (cell, key, fallback) => { const raw = attr(cell, key); return raw ? JSON.parse(raw) : fallback; };
        const users = () => graph.__trellisUsers || root.Trellis?.users;
        const actor = () => users()?.isEnabled() ? users().getCurrentUser()?.id || '' : 'local-owner';
        const isGarden = cell => root.TrellisSpatial.garden(cell);
        const gardens = () => Object.values(model.cells || {}).filter(isGarden);
        function pageGardens() { // NEW: off-page roots use draw.io's existing page cache without changing the selection.
            const entries = gardens().map(cell => ({ cell, page: ui.currentPage })); // NEW
            for (const page of ui.pages || []) if (page !== ui.currentPage) { ui.updatePageRoot?.(page); function visit(cell) { if (!cell) return; if (isGarden(cell)) entries.push({ cell, page }); (cell.children || []).forEach(visit); } visit(page.root); } return entries; // NEW
        } // NEW
        function gardenFor(cell) { return root.TrellisSpatial.gardenAncestor(model, cell); }
        function owner(cell) { // CHANGE: accepted ownership can advance before the displayed XML refreshes.
            if (!users()?.isEnabled()) return true;
            if (users().usesProjectOwnership?.()) return users().isProjectOwner();
            const access = users().getAccessSummary?.(cell), userId = actor();
            return !!userId && (access ? String(access.ownerCellId) === String(cell?.id) && access.ownerUserId === userId : attr(cell, 'trellis_owner_user_id') === userId);
        } // CHANGE
        function editor(cell) { if (!users()?.isEnabled()) return true; const user = users().getCurrentUser(); return !!user && (user.admin || owner(cell) || users().effectiveCapabilitiesForCell(cell).some(cap => ['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details', 'manage_scope_content'].includes(cap))); }
        function defaultAccess(cell) { // CHANGE
            const garden = gardenFor(cell) || cell, user = users()?.getCurrentUser?.();
            const grants = user && (users().directCapabilitiesForCell?.(garden, user.id) || (!user.admin ? users().effectiveCapabilitiesForCell?.(garden, user.id) : []));
            return C.defaultAccess(owner(garden), grants);
        } // CHANGE
        function activeGarden() { return graph.__trellisGardenDashboard?.resolveContext?.().moduleCell || gardenFor(graph.getSelectionCell?.()) || (gardens().length === 1 ? gardens()[0] : null); }
        /** Check every page before opening or replacing a document, including compressed draw.io pages. */ // CHANGE
        function validateGardenFile(data) { // CHANGE
            if (!data) return; const parsed = mxUtils.parseXml(data).documentElement; // CHANGE
            const documentRoot = ui.editor.extractGraphModel(parsed, true); if (!documentRoot) return; // CHANGE
            const pages = documentRoot.nodeName === 'mxfile' ? Array.from(documentRoot.getElementsByTagName('diagram')).map(page => Editor.parseDiagramNode(page)) : [documentRoot]; // CHANGE
            for (const page of pages) for (const node of Array.from(page?.getElementsByTagName('*') || [])) if (isGarden(node)) C.requireGarden(node, true); // CHANGE
        } // CHANGE
        let verifiedFileData = null; // CHANGE
        function verifyGardenFile(data) { if (data && data !== verifiedFileData) { validateGardenFile(data); verifiedFileData = data; } } // CHANGE: retain only the last verified string across nested native file-load calls.
        if (ui.validateFileData) { const validateFileData = ui.validateFileData; ui.validateFileData = function (data) { const normalized = validateFileData.apply(this, arguments); verifyGardenFile(normalized); return normalized; }; } // CHANGE
        if (ui.fileLoaded) { const fileLoaded = ui.fileLoaded; ui.fileLoaded = function (file) { try { verifyGardenFile(file?.getData?.()); } catch (error) { this.handleError?.(error); return false; } return fileLoaded.apply(this, arguments); }; } // CHANGE: reject old gardens before closing or clearing the currently open file.
        function diagramId() { return Object.values(model.cells || {}).map(cell => attr(cell, 'trellis_users_diagram_id')).find(Boolean) || users()?.getDiagramKey?.() || ''; } // CHANGE
        function pageId(page = ui.currentPage) { return page?.getId?.() || page?.node?.getAttribute?.('id') || page?.id || ''; } // NEW
        function set(cell, key, value) {
            if (graph.__trellisProjectFormat === 2 && key === C.ATTR && !C.externalReference(value)) value = C.registerSnapshot(value); // CHANGE: native edits store only a verified content address.
            if (graph.__trellisProjectFormat === 2 && C.CATALOGS.includes(key)) value = C.operationalOverlay(key, value); // CHANGE: definitions live in immutable snapshots; stock remains mutable.
            let node = cell.value?.nodeType === 1 ? cell.value.cloneNode(true) : mxUtils.createXmlDocument().createElement('object');
            node.setAttribute(key, typeof value === 'string' ? value : JSON.stringify(value)); model.setValue(cell, node); // CHANGE
            const page = isGarden(cell) && model.getCell(cell.id) !== cell ? pageGardens().find(entry => entry.cell === cell)?.page : null; // CHANGE
            if (page && page !== ui.currentPage) { page.needsUpdate = true; const change = model.currentEdit?.changes?.at(-1); if (change) { const execute = change.execute; change.execute = function () { execute.call(this); page.needsUpdate = true; }; } } // NEW: off-page edits and their undo/redo invalidate the serialized page cache.
            if (key === C.ATTR && model.currentEdit?.changes?.length) authorizedReferenceChanges.add(model.currentEdit.changes[model.currentEdit.changes.length - 1]); // NEW: raw attribute edits cannot impersonate a reviewed acceptance.
        }
        function transact(fn) {
            model.beginUpdate(); const edit = model.currentEdit, start = edit?.changes?.length || 0;
            try { return fn(); }
            catch (error) { if (edit?.changes) for (const change of edit.changes.splice(start).reverse()) change.execute(); throw error; }
            finally { model.endUpdate(); }
        }
        const readCache = new WeakMap(); // NEW
        function read(cell) { const garden = gardenFor(cell) || cell, raw = attr(garden, C.ATTR), cached = readCache.get(garden); if (cached?.raw === raw) return cached.store; const store = C.freeze(C.resolveReference(raw ? JSON.parse(raw) : null)); readCache.set(garden, { raw, store }); return store; } // CHANGE
        function consumerCell(garden, manifestId) { if (!manifestId) return garden; return { parent: garden, getParent: () => garden, getAttribute: key => key === C.PIN ? manifestId : ['garden_module', 'trellis_garden_module', 'module_type'].includes(key) ? '' : attr(garden, key) }; } // CHANGE: implement mxGraph's parent contract while keeping a pinned view distinct from its real garden.
        function scopeForConsumer(garden, cell) { // NEW
            const seen = new Set(); for (let current = cell; current && current !== garden && !seen.has(current); current = model.getParent(current)) { seen.add(current); if (attr(current, C.PIN)) return consumerCell(garden, attr(current, C.PIN)); } // NEW
            for (const id of String(attr(cell, 'linkedTo')).split(',').map(id => id.trim())) { const linked = model.getCell(id); if (linked && gardenFor(linked) === garden && attr(linked, C.PIN)) return consumerCell(garden, attr(linked, C.PIN)); } // NEW
            return garden; // NEW
        } // NEW
        function notify(message) { ui.setStatus?.(message); }
        function draftKey(cell) { return JSON.stringify([diagramId(), pageId(), String(cell.id), actor()]); } // CHANGE
        function persistDraft(cell, remove = false, key = draftKey(cell)) { // CHANGE: an in-flight delivery retains its original author's storage key.
            const value = drafts.get(key), storage = root.TrellisReferenceDrafts; // CHANGE
            if (!storage) return Promise.resolve(); // CHANGE: older environments retain session drafts and their submission controls.
            const record = value ? { version: 1, author: value.actor, base: C.clone(value.base), candidate: C.clone(value.candidate), deliveries: [...(value.deliveries || new Map()).entries()] } : null; // CHANGE
            const operation = (draftWrites.get(key) || Promise.resolve()).catch(() => {}).then(() => remove ? storage.remove(key) : storage.write(key, record)); draftWrites.set(key, operation); // NEW
            operation.catch(error => notify('Local draft could not be saved. Keep this project open and retry sending from Reference changes: ' + error.message)); return operation; // CHANGE: preserve in-memory work when storage fails.
        } // NEW
        function restoreDraft(cell) { // NEW
            const key = draftKey(cell), author = actor(), diagram = model.getRoot(), guard = captureReviewContext(); if (drafts.has(key)) return Promise.resolve(drafts.get(key)); // CHANGE
            if (!draftLoads.has(key)) draftLoads.set(key, Promise.resolve().then(() => root.TrellisReferenceDrafts?.read(key)).then(record => { // NEW
                try { guard(); } catch (_) { draftLoads.delete(key); return null; } // CHANGE: a late load cannot cross an identity generation or page boundary.
                if (model.getRoot() !== diagram || actor() !== author || model.getCell(cell.id) !== cell) { draftLoads.delete(key); return null; } if (!record || record.author !== author) { draftReady.add(key); return null; } // CHANGE
                C.validate(record.base); C.validate(record.candidate); if (!C.equal(read(cell).schema, record.base.schema)) throw new Error('The saved draft uses a different garden schema.'); // NEW
                const draft = { base: record.base, candidate: record.candidate, actor: author, deliveries: new Map(record.deliveries || []) }; drafts.set(key, draft); draftReady.add(key); return draft; // CHANGE: invalid stored work stays recoverable and cannot be overwritten by an editor that mistakes it for a completed restore.
            }).catch(error => { draftLoads.delete(key); throw error; })); return draftLoads.get(key); // NEW
        } // NEW
        function putDraft(cell, base, candidate) {
            if (C.equal(base.manifests[base.current].heads, candidate.manifests[candidate.current].heads)) return;
            const key = draftKey(cell), old = drafts.get(key);
            if (old && old.candidate.current !== base.current) { const incoming = C.proposal(base, candidate, actor(), {}, { gardenId: cell.id }); const merged = C.review(old.candidate, incoming, incoming.changes.map(item => item.entityId)); if (merged.conflicts.length) throw new Error('Another unsent draft changed the same fields. Review that draft in Reference changes before saving this edit.'); candidate = merged.store; } // CHANGE
            drafts.set(key, { base: old?.base || C.clone(base), candidate, actor: actor() }); draftReady.add(key); // CHANGE
            const persisting = persistDraft(cell); // CHANGE
            notify('Reference draft saved. Use Reference changes in this editor or Member Hub Messages to review and send it.'); // CHANGE
            root.dispatchEvent(new CustomEvent('trellisReferenceDraftChanged', { detail: { gardenId: cell.id } }));
            return persisting; // NEW
        }
        const request = (method, payload) => {
            if (!root.trellisReferenceDatabase?.request) throw new Error('Garden reference database is unavailable in this build.');
            return root.trellisReferenceDatabase.request(method, payload);
        };
        /** A context captures both garden and consumer pin. No ambient selection is used by its SQL calls. */
        function sqlContext(cell, options = {}) {
            if (referencesDisposed) throw new Error("This reference editor has closed."); // CHANGE
            const project = options.project === true, garden = project ? cell : gardenFor(cell) || cell; // CHANGE: project city scopes use the real metadata owner, never a synthetic garden.
            if (!options.store) C.requireGarden(garden); // CHANGE: there is no shared-database fallback for older gardens.
            const base = options.store || read(garden), pin = options.manifestId || attr(cell, C.PIN) || base.current; // CHANGE
            const draft = !project && options.draft === true && drafts.get(draftKey(garden)); // CHANGE: project catalog edits never enter garden proposals.
            const store = options.store || (draft ? draft.candidate : base), manifestId = options.store ? options.manifestId || store.current : draft ? store.current : pin;
            C.validate(store, manifestId);
            const userId = actor(), diagramRoot = model.getRoot(); let scopePromise, released = false, dirty = false, inTransaction = false, draftBase = store, captureProvenance = {}; // CHANGE: generated city saves retain source and coverage metadata.
            const handles = new Set(), delegated = new Map(); let writeContext; // CHANGE
            function permissionIdentity() { // NEW: invalidate on authority changes, not an unrelated accepted content write.
                if (project) return C.canonical([actor(), window.TrellisProjectLocation.canEdit(ui), users()?.isEnabled?.()]); // NEW
                const access = users()?.getAccessSummary?.(garden) || { ownerUserId: attr(garden, 'trellis_owner_user_id'), directGrants: json(garden, 'trellis_access_grants_json', []) }, account = users()?.getCurrentUser(); // NEW
                return C.canonical([access.ownerUserId || '', !!access.directOpen, access.directGrants || [], access.directTeamGrants || [], access.inheritedAccessGrant || null, !!account?.admin, graph.__trellisSharedPolicy ? graph.__trellisSharedPolicy.teams?.[userId] || [] : access.effectiveCapabilities || []]); // NEW: derived copies and presentation labels are not authority.
            } // NEW
            const capturedPermission = permissionIdentity(); // NEW
            function guard() {
                if (project) { if (released || diagramRoot !== model.getRoot() || actor() !== userId || capturedPermission !== permissionIdentity() || !window.TrellisProjectLocation.cells(ui).some(entry => entry.cell === garden) || options.editable && !window.TrellisProjectLocation.canEdit(ui)) throw new Error('The project or active user changed. Reopen Settings.'); return; } // NEW
                if (released || diagramRoot !== model.getRoot() || model.getCell(garden.id) !== garden || actor() !== userId || capturedPermission !== permissionIdentity() || !editor(garden) && options.editable) throw new Error('The garden or active user changed. Reopen this dialog.'); // CHANGE: readers and writers both stop when their captured authority changes.
            }
            async function scope() { guard(); if (!scopePromise) scopePromise = request('create', { store, manifestId, editable: options.draft === true && options.editable === true }); return scopePromise; } // CHANGE
            async function captureDraft() {
                if (!dirty) return; guard(); const { scopeId } = await scope(), result = await request('snapshot', { scopeId });
                let candidate = C.capture(result.snapshot, options.getDraftStore?.() || draftBase, { source: 'manual', ...captureProvenance, author: userId }); // CHANGE: retain scoped edits and generation provenance across SQL writes.
                if (captureProvenance.source === 'city-generator') for (const [entity, rid] of Object.entries(candidate.manifests[candidate.current].heads)) { // NEW: extending the history window can explicitly restore previously pruned months.
                    const binding = candidate.bindings[entity]; // NEW
                    if (/^CityWeather/.test(binding?.table) && candidate.revisions[rid].retired && result.snapshot.tables[binding.table]?.some(row => Object.entries(binding.key).every(([key, value]) => row[key] === value))) candidate = C.retire(candidate, entity, false, { ...captureProvenance, author: userId }); // NEW
                } // NEW
                if (options.onCapture) await options.onCapture(candidate); else await putDraft(garden, draftBase, candidate); draftBase = candidate; dirty = false; // CHANGE: scoped setup owns its draft without importing unrelated private edits.
            }
            const bridge = {
                resolvePath: async () => ({ dbPath: (await scope()).scopeId }),
                open: async (_path, settings = {}) => { // CHANGE: legacy write helpers are redirected to a separate draft connection.
                    guard(); if (settings.readOnly === false && options.draft !== true) { await restoreDraft(garden); guard(); writeContext ||= sqlContext(garden, { editable: true, draft: true }); const result = await writeContext.bridge.open('', settings); delegated.set(result.dbId, writeContext.bridge); return result; } // CHANGE: recover prior unsent work before opening any delegated definition writer.
                    const result = await request('open', { scopeId: (await scope()).scopeId, readOnly: settings.readOnly !== false }); handles.add(result.dbId); return result; // NEW
                },
                query: async (dbId, sql, params) => { guard(); return delegated.has(dbId) ? delegated.get(dbId).query(dbId, sql, params) : request('query', { dbId, sql, params }); }, // CHANGE
                exec: async (dbId, sql, params) => { guard(); if (delegated.has(dbId)) return delegated.get(dbId).exec(dbId, sql, params); const result = await request('exec', { dbId, sql, params }); if (/^\s*BEGIN\b/i.test(sql)) inTransaction = true; if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)) dirty = true; if (/^\s*(COMMIT|ROLLBACK)\b/i.test(sql)) inTransaction = false; if (dirty && !inTransaction) await captureDraft(); return result; }, // CHANGE
                close: async dbId => { if (delegated.has(dbId)) { const bridge = delegated.get(dbId); delegated.delete(dbId); return bridge.close(dbId); } const result = await request('close', { dbId }); handles.delete(dbId); if (!handles.size) await captureDraft(); return result; } // CHANGE
            };
            bridge.run = bridge.exec;
            const context = { garden, store, manifestId, bridge, guard, definitionEditor: options.draft === true, filterRows(table, rows) { const retired = Object.entries(store.manifests[manifestId].heads).filter(([entity, rid]) => store.bindings[entity]?.table === table && store.revisions[rid].retired).map(([entity]) => store.bindings[entity].key); return rows.filter(row => !retired.some(key => Object.entries(key).every(([name, value]) => String(row[name]) === String(value)))); }, async release() { if (released) return; released = true; contexts.delete(context); await writeContext?.release(); if (scopePromise) await request('release', { scopeId: (await scopePromise).scopeId }); } }; // CHANGE
            context.setProvenance = value => { guard(); captureProvenance = C.clone(value || {}); }; // NEW: trusted editor saves attach provenance without changing table schemas.
            contexts.add(context); return context;
        }
        async function query(cell, sql, params = []) {
            const context = sqlContext(cell); // CHANGE
            try { const { dbId } = await context.bridge.open('', { readOnly: true }); try { return (await context.bridge.query(dbId, sql, params)).rows; } finally { await context.bridge.close(dbId); } }
            finally { await context.release(); }
        }
        /** Publish an explicit save from an isolated projection. Other private drafts are never read or written. */ // CHANGE
        async function saveDefaults(cell, save, check = () => {}, options = {}) { // CHANGE
            const garden = gardenFor(cell); // CHANGE
            if (!garden || !attr(garden, C.ATTR)) throw new Error('The garden reference data is unavailable.'); // CHANGE
            const base = read(garden), author = actor(), page = pageId(), diagram = diagramId(); // CHANGE
            let candidate = base, recipeCopy = false, saveKind = 'save-defaults'; // CHANGE
            const context = sqlContext(garden, { store: base, editable: true, draft: true, getDraftStore: () => candidate, onCapture: next => { guard(); candidate = next; } }); // CHANGE
            function guard() {
                check(); context.guard(); // CHANGE
                if (pageId() !== page || diagramId() !== diagram) throw new Error('The garden page changed. Reopen this dialog.'); // CHANGE
                if (!defaultAccess(garden).create) throw new Error('You do not have permission to save garden defaults.');
            }
            const scoped = { ...context, defaultsSave: true, guard, get store() { return candidate; }, get manifestId() { return candidate.current; },
                restoreRow(table, key) { // CHANGE: restore an explicitly saved row while retaining its history.
                    guard();
                    const heads = candidate.manifests[candidate.current].heads;
                    const entity = Object.keys(heads).find(id => candidate.bindings[id]?.table === table && C.equal(candidate.bindings[id].key, key));
                    if (entity && candidate.revisions[heads[entity]].retired) candidate = C.retire(candidate, entity, false, { source: 'save-defaults', author });
                },
                saveCatalog(kind, payload) { guard(); candidate = C.putCatalog(candidate, kind, payload, { source: 'save-defaults', author }); }, // CHANGE
                copyRecipe(source, plan, mappings, name) { guard(); const result = C.copyRecipe(source, candidate, plan, mappings, name); candidate = result.store; recipeCopy = true; return result.recipe; } // CHANGE: dependency imports and the new recipe share the defaults transaction.
            };
            try {
                guard(); const value = await save(scoped); guard();
                if (C.equal(base.manifests[base.current].heads, candidate.manifests[candidate.current].heads)) return { value, manifestId: read(garden).current };
                const location = { gardenId: garden.id, pageId: page, diagramId: diagram }; // CHANGE
                const original = C.proposal(base, candidate, author, location, location, 'Saved garden defaults.');
                let current, proposal, selected, prepared;
                for (let attempt = 0; attempt < 3; attempt++) {
                    current = read(garden);
                    proposal = { ...original, changes: original.changes.filter(item => {
                        if (item.dependency) return !current.manifests[current.current].heads[item.entityId];
                        const match = current !== base && C.newDefaultMatch(current, item);
                        if (match && !match.sameValue) throw new Error('Another editor saved a different default. Refresh and try again.');
                        return !match;
                    }) };
                    if (!proposal.changes.some(item => !item.dependency)) return { value, manifestId: current.current };
                    selected = proposal.changes.map(item => item.entityId);
                    try { prepared = C.review(current, proposal, selected); }
                    catch (error) { throw new Error('Garden defaults changed. Refresh and try again. ' + error.message); }
                    if (prepared.conflicts.length) throw new Error('Garden defaults changed while you were editing. Refresh and try again.');
                    if (prepared.store.current === current.current) return { value, manifestId: current.current };
                    try { C.validateDefaultSave(current, prepared.store, defaultAccess(garden)); saveKind = 'save-defaults'; } // CHANGE
                    catch (error) { if (!recipeCopy) throw error; if (!owner(garden)) throw new Error(users()?.usesProjectOwnership?.() ? 'Match existing definitions or ask a Project Owner to import the missing definitions.' : 'Only the garden owner can import missing definitions. Match existing definitions or ask the owner to copy this recipe.'); saveKind = 'recipe-copy'; } // CHANGE: use ordinary owner reference acceptance without broadening default-save authority.
                    await request('validate', { store: prepared.store }); await options.beforeCommit?.(); guard(); // CHANGE: external recipe imports recheck their source immediately before acceptance.
                    if (read(garden) === current) break;
                }
                if (read(garden) !== current) throw new Error('Garden defaults changed while saving. Refresh and try again.');
                const log = messages(garden);
                log.requests.push(proposal);
                log.decisions.push({ id: C.uuid(), kind: saveKind, proposalId: proposal.id, actor: author, items: selected, status: 'accepted', before: current.current, after: prepared.store.current, at: new Date().toISOString() }); // CHANGE
                const apply = () => {
                    set(garden, C.ATTR, prepared.store);
                    defaultChanges.add(model.currentEdit.changes.at(-1));
                    set(garden, C.PROPOSALS, log);
                    defaultChanges.add(model.currentEdit.changes.at(-1));
                    for (const kind of C.CATALOGS) {
                        if (kind === 'irrigation_catalog_json' && privateStock(kind)) continue;
                        if (C.equal(C.catalog(current, kind), C.catalog(prepared.store, kind))) continue;
                        const payload = C.catalog(prepared.store, kind); // CHANGE
                        if (recipeCopy && payload?.items && C.OPERATIONAL[kind]) { // CHANGE
                            const saved = json(garden, kind, { items: [] }); // CHANGE
                            payload.items = payload.items.map(item => { const next = C.resetInventory(kind, { items: [item] }).items[0], existing = saved.items?.find(value => value.id === item.id); if (existing) C.OPERATIONAL[kind].forEach(key => { if (existing[key] !== undefined) next[key] = C.clone(existing[key]); }); return next; }); // CHANGE: keep destination balances while imports receive reset operational values.
                        } // CHANGE
                        set(garden, kind, payload); // CHANGE
                    }
                };
                const editContext = graph.__trellisEditContext;
                if (editContext?.apply) editContext.apply({ exactCells: () => [garden], manualSources: [], includeAncestors: false }, apply); // CHANGE: defaults write only the garden record, so descendant drafts do not conflict.
                else transact(apply);
                if (read(garden).current !== prepared.store.current) throw new Error('Garden defaults could not be saved.');
                root.dispatchEvent(new CustomEvent('trellisReferencesChanged', { detail: { gardenId: garden.id } }));
                return { value, manifestId: prepared.store.current };
            } finally { await context.release(); }
        } // CHANGE
        function privateStock(kind) {
            return kind === 'equipment_inventory_json' || kind === 'irrigation_catalog_json' && !!root.TrellisOwnerWorkspace;
        }
        function catalog(cell, kind, options = {}) {
            const garden = gardenFor(cell) || cell; C.requireGarden(garden); // CHANGE
            const store = options.draft ? drafts.get(draftKey(garden))?.candidate || read(garden) : read(garden);
            const accepted = C.catalog(store, kind, attr(cell, C.PIN) || store.current, options.itemId);
            if (!accepted) throw new Error('The garden is missing its accepted ' + kind + ' definitions.');
            if (kind === 'irrigation_catalog_json' && privateStock(kind)) return accepted;
            const operational = json(garden, kind, {}), archived = json(garden, 'trellis_reference_operations_json', {})[kind] || {}; // CHANGE
            if (accepted.items && operational.items) accepted.items.forEach(item => {
                const saved = operational.items.find(value => value.id === item.id) || archived[item.id]; // CHANGE: retirement preserves a pinned consumer's existing inventory state.
                if (saved) (C.OPERATIONAL[kind] || []).forEach(key => { if (saved[key] !== undefined) item[key] = C.clone(saved[key]); });
            });
            return accepted;
        }
        function saveCatalog(cell, kind, payload, options = {}) {
            const garden = gardenFor(cell) || cell; C.requireGarden(garden); // CHANGE
            if (!editor(garden)) throw new Error('Editing access is required to propose definitions.');
            const base = read(garden);
            if (!options.operationalOnly) {
                const prior = drafts.get(draftKey(garden))?.candidate || base;
                const candidate = C.putCatalog(prior, kind, payload, { source: 'manual', author: actor() });
                putDraft(garden, prior, candidate);
            }
            // Persist operational fields only; accepted definitions stay unchanged until review.
            const accepted = C.catalog(base, kind), incoming = payload.items || [];
            if (accepted?.items && C.OPERATIONAL[kind] && !privateStock(kind)) { // CHANGE: equipment ownership/availability stay private in Inventories.
                const next = catalog(garden, kind);
                next.items.forEach(item => { const updated = incoming.find(value => value.id === item.id); if (updated) C.OPERATIONAL[kind].forEach(key => { if (updated[key] !== undefined) item[key] = C.clone(updated[key]); }); });
                transact(() => set(garden, kind, next));
            }
            return true;
        }
        const SETTINGS = [ // CHANGE: templates cannot own or replace the project's city.
             'module_external_margin']; // CHANGE: templates never carry user/device performance limits.
        function settings(cell) {
            const result = {}; for (const item of Array.from(cell.value?.attributes || [])) if (SETTINGS.includes(item.name)) result[item.name] = item.value; // CHANGE
            const margin = /(?:^|;)module_external_margin=([^;]+)/.exec(model.getStyle?.(cell) || cell.style || ''); if (margin) result.module_external_margin = margin[1]; // NEW
            const geometry = model.getGeometry(cell); if (geometry) result.geometry = { width: geometry.width, height: geometry.height }; return result;
        }
        function snapshot(cell, page = ui.currentPage) { return { name: attr(cell, 'garden_name') || attr(cell, 'label') || 'Garden', source: { gardenId: cell.id, diagramId: diagramId(), pageId: pageId(page) }, references: C.template(read(cell)), seeds: attr(cell, 'trellis_seeds_json') ? root.TrellisSeedsCore.reset(attr(cell, 'trellis_seeds_json')) : null, settings: settings(cell) }; } // CHANGE
        function currentProjectName() {
            return Object.values(model.cells || {}).map(cell => attr(cell, 'trellis_project_name')).find(Boolean)
                || ui.getCurrentFile?.()?.getTitle?.()?.replace(/\.drawio$/i, '') || 'Current project';
        }
        async function templates(target) {
            const projectName = currentProjectName();
            const values = pageGardens().filter(({ cell }) => cell !== target && attr(cell, C.ATTR)).map(({ cell, page }) => {
                const entry = snapshot(cell, page);
                entry.projectName = projectName;
                entry.gardenName = entry.name;
                if (page && page !== ui.currentPage) entry.name = (page.getName?.() || page.node?.getAttribute('name') || pageId(page)) + ' / ' + entry.name;
                return entry;
            });
            if (root.trellisGardenLibrary?.referenceTemplates) { // CHANGE: an unsigned-in library does not prevent local-default creation.
                try { const result = await root.trellisGardenLibrary.referenceTemplates(); values.push(...result.templates.filter(item => item.source.diagramId !== diagramId())); } catch (error) { notify('Library templates unavailable: ' + error.message); } // NEW
            }
            return values;
        }
        async function initialize(cell, source = null) {
            if (!owner(cell)) throw new Error(users()?.usesProjectOwnership?.() ? 'Only Project Owners can initialize garden definitions.' : 'Only the new garden owner can initialize its definitions.');
            if (attr(cell, C.ATTR) || attr(cell, 'trellis_reference_pending') !== '1') throw new Error('Only a new garden awaiting its first settings can initialize definitions.'); // NEW
            users()?.getDiagramKey?.({ create: true }); // NEW: private draft keys use the existing stable diagram identity.
            return prepareDefinitions(cell, source);
        }
        // Prepare and validate a snapshot without assigning a diagram ID or adding a cell.
        async function prepareGarden(source = null) {
            if (source) {
                const current = (await templates(null)).find(item => C.equal(item.source, source.source));
                // Each template export assigns a fresh manifest ID even when its definitions are unchanged.
                const heads = store => store.manifests[store.current].heads;
                if (!current?.source?.gardenId || !C.equal(heads(current.references), heads(source.references)))
                    throw new Error('The selected template changed or is unavailable. Choose Trellis defaults or reopen setup.');
            }
            return prepareDefinitions(null, source);
        }
        async function prepareDefinitions(cell, source) {
            const original = attr(cell, C.ATTR), userId = actor(), diagramRoot = model.getRoot();
            const shared = !source && pageGardens().find(entry => entry.cell !== cell && owner(entry.cell) && attr(entry.cell, C.ATTR)); // CHANGE: new gardens reuse the owner's verified portable identities across pages.
            const snapshot = source || shared ? null : (await request('defaults')).snapshot;
            let store = source ? C.template(source.references) : shared ? C.template(read(shared.cell)) : C.capture(snapshot, null, { source: 'local-defaults' }); // CHANGE
            const equipment = graph.__trellisEquipment?.starterDefinitions?.(), irrigation = graph.__trellisIrrigationPlanner; // CHANGE
            const defaults = {
                equipment_inventory_json: equipment?.equipment_inventory_json || { version: 1, items: [] }, // CHANGE
                task_type_registry_json: equipment?.task_type_registry_json || { version: 1, items: [] }, // CHANGE
                equipment_capability_registry_json: equipment?.equipment_capability_registry_json || { version: 1, items: [] }, // CHANGE
                workload_model_json: json(cell, 'workload_model_json', {}),
                irrigation_catalog_json: irrigation?.starterCatalog?.() || { version: 1, items: [] },
                task_recipe_library_json: { version: 1, items: [] }
                , scheduler_climate_model_defaults_json: root.USL?.scheduler?.referenceDefaults?.climatePolicy || {}, scheduler_climate_model_plant_overrides_json: {} // NEW
            };
            // Immutable references reuse the schema and bounds checks across catalog reads.
            if (snapshot) C.freeze(store);
            const missing = Object.fromEntries(C.CATALOGS.filter(kind => kind !== 'task_recipe_defaults_json' && !C.catalog(store, kind)).map(kind => [kind, C.resetInventory(kind, defaults[kind])]));
            // A template carries its own defaults, including any deliberate opt-outs.
            if (snapshot && root.TrellisStarterRecipes) Object.assign(missing,
                root.TrellisStarterRecipes.create(snapshot.tables, defaults.task_type_registry_json));
            store = C.putCatalogBatch(store, missing, { source: 'creation-defaults' });
            await request('validate', { store });
            if (referencesDisposed || original !== attr(cell, C.ATTR) || userId !== actor() || diagramRoot !== model.getRoot() || cell && model.getCell(cell.id) !== cell) throw new Error('The garden changed while preparing its defaults.');
            const existing = cell;
            return { store, source, replaceStore(next) { C.validate(next); store = next; this.store = next; }, finalize(cityId) { store = C.creationSnapshot(store, cityId); this.store = store; }, apply(target) {
                const cell = existing || target;
                if (!cell || referencesDisposed || diagramRoot !== model.getRoot() || model.getCell(cell.id) !== cell ||
                    attr(cell, 'trellis_reference_pending') !== '1' || original !== attr(cell, C.ATTR) || !owner(cell) || userId !== actor())
                    throw new Error('The garden changed. Prepare its settings again.');
                set(cell, C.ATTR, store); set(cell, 'trellis_reference_pending', '0');
                C.freeze(store);
                for (const kind of C.CATALOGS) {
                    if (privateStock(kind)) continue;
                    const payload = C.catalog(store, kind);
                    if (payload) set(cell, kind, C.resetInventory(kind, payload));
                }
                if (source) {
                    set(cell, 'trellis_template_source_json', source.source);
                    // A draft writes the reviewed margin to the style. Never copy identity or location fields.
                    if (existing) for (const key of SETTINGS) if (source.settings?.[key] != null) set(cell, key, source.settings[key]);
                }
            } };
        }
        function messages(cell) { return json(cell, C.PROPOSALS, { version: 1, requests: [], decisions: [] }); }
        function saveCatalogBatch(cell, payloads) { // NEW
            const garden = gardenFor(cell) || cell; C.requireGarden(garden); if (!editor(garden)) throw new Error('Editing access is required to propose definitions.'); // CHANGE
            const prior = drafts.get(draftKey(garden))?.candidate || read(garden), candidate = C.putCatalogBatch(prior, payloads, { source: 'manual', author: actor() }); putDraft(garden, prior, candidate); // NEW
            for (const [kind, payload] of Object.entries(payloads)) if (C.OPERATIONAL[kind] && !privateStock(kind)) { // CHANGE: ownership and availability are saved through Inventories.
                const accepted = catalog(garden, kind), incoming = payload.items || []; accepted.items.forEach(item => { const value = incoming.find(next => next.id === item.id); if (value) C.OPERATIONAL[kind].forEach(key => { if (value[key] !== undefined) item[key] = C.clone(value[key]); }); }); transact(() => set(garden, kind, accepted)); // NEW
            } // NEW
            return true; // NEW
        } // NEW
        function pendingCount(options = {}) { return (options?.scopeCell ? [gardenFor(options.scopeCell) || options.scopeCell] : gardens()).filter(cell => attr(cell, C.ATTR) && owner(cell)).reduce((count, cell) => { const log = messages(cell); return count + log.requests.filter(item => item.changes.some(change => !selectedItems(log, item.id).has(change.entityId))).length; }, 0); } // NEW
        function submit(source, target, base, candidate, note = '') {
            if (!editor(target)) throw new Error('Editing access to the receiving garden is required.');
            const request = C.proposal(base, candidate, actor(), { gardenId: source.id, diagramId: diagramId(), pageId: pageId() }, { gardenId: target.id, pageId: pageId() }, note); // CHANGE
            const targetHeads = read(target).manifests[read(target).current].heads; request.changes = request.changes.filter(item => !item.dependency || !targetHeads[item.entityId]); // NEW
            const log = messages(target); log.requests.push(request); transact(() => set(target, C.PROPOSALS, log)); return request;
        }
        async function sendDraft(source, draft, targets, note, assertCurrent) { // CHANGE
            const failures = [], storageKey = draftKey(source), diagramRoot = model.getRoot(), sourcePage = pageId(); draft.deliveries ||= new Map(); // CHANGE
            function guardDelivery() { assertCurrent?.(); if (actor() !== draft.actor || pageId() !== sourcePage || model.getRoot() !== diagramRoot || model.getCell(source.id) !== source || drafts.get(storageKey) !== draft || !editor(source)) throw new Error('The active user, page, diagram or draft changed. Reopen your draft to continue sending.'); } // CHANGE
            for (const target of targets) { // NEW
                guardDelivery(); // NEW
                const key = target.diagramId + ':' + (target.pageId || '') + ':' + target.gardenId; let delivery = draft.deliveries.get(key); // CHANGE
                if (delivery?.sent) continue; // NEW
                if (!delivery) { delivery = { request: C.proposal(draft.base, draft.candidate, actor(), { gardenId: source.id, diagramId: diagramId(), pageId: pageId() }, target, note) }; draft.deliveries.set(key, delivery); await persistDraft(source, false, storageKey); } guardDelivery(); // CHANGE
                try { // NEW
                    if (target.local) { // NEW
                        const cell = pageGardens().find(entry => String(entry.cell.id) === String(target.gardenId) && pageId(entry.page) === (target.pageId || ''))?.cell; if (!cell || !editor(cell)) throw new Error('Editing access to the receiving garden is required.'); // CHANGE
                        const log = messages(cell), heads = read(cell).manifests[read(cell).current].heads; delivery.request.changes = delivery.request.changes.filter(item => !item.dependency || !heads[item.entityId]); // NEW
                        if (!log.requests.some(item => item.id === delivery.request.id)) { log.requests.push(delivery.request); transact(() => set(cell, C.PROPOSALS, log)); } // NEW
                    } else { const result = await root.trellisGardenLibrary.sendReferenceProposal({ ...target, proposal: delivery.request }); if (!result.ok) throw new Error(result.reason + (result.recoveryPath ? ' Recovery: ' + result.recoveryPath : '')); } // NEW
                    delivery.sent = true; await persistDraft(source, false, storageKey); // CHANGE
                } catch (error) { failures.push(target.name + ': ' + error.message); } // NEW
            } // NEW
            if (failures.length) throw new Error('Some proposals remain unsent. ' + failures.join('\n')); // NEW
            guardDelivery(); await persistDraft(source, true, storageKey); guardDelivery(); drafts.delete(storageKey); // CHANGE: failed persistence leaves a recoverable in-memory draft and stable delivery receipts.
        } // NEW
        function selectedItems(log, requestId) { return new Set(log.decisions.filter(decision => decision.proposalId === requestId).flatMap(decision => decision.items)); }
        async function preview(cell, requestId, selected, resolutions = {}, mappings = {}, plantingIds = []) { // CHANGE
            if (!owner(cell)) throw new Error(users()?.usesProjectOwnership?.() ? 'Only Project Owners can accept definitions.' : 'Only the receiving garden owner can accept definitions.');
            const baseText = attr(cell, C.ATTR), logText = attr(cell, C.PROPOSALS), base = read(cell), log = messages(cell), proposal = log.requests.find(item => item.id === requestId);
            if (!proposal) throw new Error('Proposal is unavailable.');
            const decided = selectedItems(log, requestId); if (selected.some(item => decided.has(item))) throw new Error('A selected item already has an owner decision.');
            const result = C.review(base, proposal, selected, resolutions, C.uuid, mappings); // CHANGE
            if (!result.conflicts.length) await request('validate', { store: result.store });
            const recalculations = []; // NEW
            if (!result.conflicts.length && plantingIds.length) { // NEW
                const scheduler = root.USL?.scheduler?.forGarden?.(cell, { store: result.store, manifestId: result.store.current }); // NEW
                if (!scheduler?.prepareReferenceRecalculation) throw new Error('Scheduler reference recalculation is unavailable.'); // NEW
                for (const plantingId of plantingIds) { const planting = model.getCell(plantingId); if (!planting || gardenFor(planting) !== cell) throw new Error('A selected planting is unavailable.'); requireRecalculable(planting); requireRecalculable(planting, result.store); recalculations.push(await scheduler.prepareReferenceRecalculation(planting)); } // CHANGE
            } // NEW
            return { ...result, baseText, logText, proposal, actor: actor(), garden: cell, resolutions: C.clone(resolutions), mappings: C.clone(mappings), recalculations, plantingIds: [...plantingIds], diagramRoot: model.getRoot() }; // CHANGE
        }
        // Approve a single owner-reviewed equipment batch without consuming other reference drafts.
        async function approveEquipment(cell, manifest, updates, guard) {
            const base = read(cell);
            if (!owner(cell) || base.current !== manifest) throw Error('The garden or owner changed. Refresh the review.');
            const target = {diagramId: diagramId(), gardenId: cell.id, pageId: pageId()};
            const batch = C.equipmentApproval(base, updates, actor(), target);
            const preview = {garden: cell, actor: actor(), diagramRoot: model.getRoot(), baseText: attr(cell, C.ATTR),
                logText: attr(cell, C.PROPOSALS), store: batch.store, conflicts: []};
            await request('validate', {store: batch.store});
            guard();
            return commitReviewed(preview, batch);
        }
        function commit(preview) { return commitReviewed(preview, null); }
        function commitReviewed(preview, batch) {
            const cell = preview.garden;
            if (!owner(cell) || actor() !== preview.actor || model.getCell(cell.id) !== cell || attr(cell, C.ATTR) !== preview.baseText || attr(cell, C.PROPOSALS) !== preview.logText) throw new Error('The garden or owner changed. Refresh the review.');
            if (preview.conflicts.length) throw new Error('Resolve every overlapping field before acceptance.');
            const log = messages(cell), before = read(cell);
            if (preview.diagramRoot !== model.getRoot()) throw new Error('The diagram changed. Preview again.'); // NEW
            preview.recalculations?.forEach(item => { requireRecalculable(item.cell); requireRecalculable(item.cell, preview.store); item.check(); }); // CHANGE
            if (batch) log.requests.push(batch.request);
            const decision = batch?.decision || { id: C.uuid(), proposalId: preview.proposal.id, actor: actor(), items: preview.selected, status: 'accepted', resolutions: preview.resolutions, mappings: preview.mappings, plantingIds: preview.plantingIds, before: before.current, after: preview.store.current, at: new Date().toISOString() }; // CHANGE
            log.decisions.push(decision);
            C.logValid(log);
            transact(() => {
                if (batch && graph.__trellisProjectFormat === 2) {
                    // Managed projects already read these definitions through the snapshot.
                    // Leave all operational overlays and unrelated settings untouched.
                    set(cell, C.ATTR, preview.store);
                    set(cell, C.PROPOSALS, log);
                    return;
                }
                const operations = json(cell, 'trellis_reference_operations_json', {}); // NEW
                for (const [kind, keys] of Object.entries(C.OPERATIONAL)) { if (privateStock(kind)) continue; operations[kind] ||= {}; for (const item of json(cell, kind, {}).items || []) operations[kind][item.id] = Object.fromEntries(keys.filter(key => item[key] !== undefined).map(key => [key, C.clone(item[key])])); } set(cell, 'trellis_reference_operations_json', operations); // NEW: operational history is separate from immutable reusable definitions and omitted from templates.
                set(cell, C.ATTR, preview.store); set(cell, C.PROPOSALS, log);
                for (const kind of C.CATALOGS) {
                    // The reference store already carries tool definitions. Private inventory lives in the owner workspace.
                    if (root.TrellisOwnerWorkspace && privateStock(kind)) continue;
                    const accepted = C.catalog(preview.store, kind); if (!accepted) continue; const current = catalog(cell, kind); set(cell, kind, { ...accepted, ...(current?.items ? { items: accepted.items.map(item => { const old = current.items.find(value => value.id === item.id); const next = C.resetInventory(kind, { items: [item] }).items[0]; if (old) (C.OPERATIONAL[kind] || []).forEach(key => { if (old[key] !== undefined) next[key] = old[key]; }); return next; }) } : {}) }); }
                preview.recalculations?.forEach(item => item.apply()); // CHANGE: definitions, consumer pins, schedules and generated tasks share one graph transaction.
            });
            root.dispatchEvent(new CustomEvent('trellisReferencesChanged', { detail: { gardenId: cell.id } })); return decision;
        }
        function plantingStatus(cell, candidate) { // CHANGE
            const garden = gardenFor(cell), attrs = Object.fromEntries(Array.from(cell.value?.attributes || []).map(item => [item.name, item.value])), store = candidate || read(garden); // CHANGE
            const city = C.rowByKey(store, candidate ? store.current : attr(cell, C.PIN) || store.current, 'Cities', { city_id: attrs.city_id || attr(garden, 'city_id') }); // CHANGE
            const tasks = Object.values(model.cells || {}).filter(item => String(attr(item, 'linkedTo')).split(',').map(value => value.trim()).includes(String(cell.id))).map(item => Object.fromEntries(Array.from(item.value?.attributes || []).map(attr => [attr.name, attr.value]))); // NEW
            try { return C.canRecalculate(attrs, tasks, C.localToday(city?.timezone)); } catch (error) { return { ok: false, reason: error.message }; } // NEW
        } // NEW
        function requireRecalculable(cell, candidate) { const result = plantingStatus(cell, candidate); if (!result.ok) throw new Error((attr(cell, 'label') || cell.id) + ': ' + result.reason); } // CHANGE
        function reject(cell, proposalId, items, note = '') {
            if (!owner(cell)) throw new Error(users()?.usesProjectOwnership?.() ? 'Only Project Owners can decline definitions.' : 'Only the receiving garden owner can decline definitions.');
            const log = messages(cell), proposal = log.requests.find(item => item.id === proposalId), decided = selectedItems(log, proposalId);
            if (!proposal || !items.length || items.some(entity => decided.has(entity) || !proposal.changes.some(item => item.entityId === entity))) throw new Error('Refresh the selected proposal items.');
            log.decisions.push({ id: C.uuid(), proposalId, actor: actor(), items, status: 'declined', note, at: new Date().toISOString() }); transact(() => set(cell, C.PROPOSALS, log));
        }
        function button(label, fn, parent, variant = 'neutral', tooltip) { const control = document.createElement('button'); control.textContent = label; control.type = 'button'; if (tooltip) control.title = tooltip; control.addEventListener('click', () => Promise.resolve().then(fn).catch(error => ui.handleError ? ui.handleError(error) : mxUtils.alert(error.message))); parent.appendChild(control); root.Trellis?.ui?.applyButtonStyle?.(control, variant); return control; } // CHANGE: semantic roles belong to action owners. // CHANGE: P2 tooltip scope and prerequisites.
        function text(parent, value) { const node = document.createElement('div'); node.textContent = value; parent.appendChild(node); return node; }
        /** Every mounted review belongs to one identity, document and page, even across same-user relogins. */ // CHANGE
        function captureReviewContext() { // CHANGE
            const author = actor(), diagram = model.getRoot(), page = ui.currentPage, file = ui.getCurrentFile?.(), preferences = root.TrellisPreferences?.install(ui), identity = preferences?.context({global: true}); // CHANGE
            return () => { // CHANGE
                const current = preferences?.context({global: true}); // CHANGE
                if (author !== actor() || diagram !== model.getRoot() || page !== ui.currentPage || file !== ui.getCurrentFile?.() || identity && (identity.actor !== current.actor || identity.generation !== current.generation)) throw new Error('The active user, project or page changed. Reopen Reference changes.'); // CHANGE
            }; // CHANGE
        } // CHANGE
        /** Submission controls live beside the editor or inside Messages; accepted data never comes from this UI. */ // CHANGE
        function renderDraft(parent, cell, draft, refresh, assertCurrent, recipients) {
            const box = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = 'Your unsent draft — ' + (attr(cell, 'garden_name') || cell.id); box.appendChild(legend); parent.appendChild(box); // CHANGE
            const targets = new Map(), choices = new Map(), selectedKeys = new Set();
            const update = root.TrellisGardenPicker.multiple(box, 'Receiving gardens', selectedKeys);
            let communities = null;
            function addTarget(target, projectName, name) {
                const key = JSON.stringify([target.diagramId, target.pageId || '', target.gardenId]);
                targets.set(key, target);
                choices.set(key, { key, diagramId: target.diagramId, projectName, name });
                if (target.local && target.gardenId === cell.id && target.pageId === pageId()) selectedKeys.add(key);
            }
            const projectName = currentProjectName();
            for (const {cell: garden, page} of pageGardens()) {
                if (!editor(garden) || !attr(garden, C.ATTR)) continue;
                const name = attr(garden, 'garden_name') || attr(garden, 'label') || garden.id;
                addTarget({local: true, diagramId: diagramId(), pageId: pageId(page), gardenId: garden.id, name}, projectName, name);
            }
            const showRecipients = () => update([...choices.values()], communities);
            showRecipients();
            recipients.communities.then(result => {
                if (!box.isConnected) return;
                assertCurrent();
                communities = result;
                showRecipients();
            }).catch(() => {}); // An invalidated view cannot receive late results.
            recipients.library.then(result => {
                if (!box.isConnected) return;
                assertCurrent();
                for (const item of result.templates) {
                    if (item.canPropose && item.source.diagramId !== diagramId()) {
                        addTarget({...item.source, name: item.name}, item.projectName || item.source.diagramId, item.gardenName || item.name);
                    }
                }
                showRecipients();
            }).catch(error => { if (box.isConnected) text(box, 'Library recipients unavailable: ' + error.message); });
            const note = document.createElement('textarea'); note.placeholder = 'Reason and sources'; note.setAttribute('aria-label', 'Reason and sources'); box.appendChild(note); // CHANGE
            let busy = false; // CHANGE: delivery and discard must not race each other's receipt writes.
            async function run(operation) { // CHANGE
                assertCurrent(); if (!box.isConnected || busy) return; if (model.getCell(cell.id) !== cell || !editor(cell) || drafts.get(draftKey(cell)) !== draft) throw new Error('This draft or your editing access changed. Refresh Reference changes.'); busy = true; send.disabled = discard.disabled = true; // CHANGE
                try { await operation(); assertCurrent(); await refresh(); } finally { busy = false; send.disabled = discard.disabled = false; } // CHANGE
            } // CHANGE
            const send = button('Send proposal to selected gardens', () => run(async () => { const selected = Array.from(selectedKeys, key => targets.get(key)); if (!selected.length) throw new Error('Select at least one receiving garden.'); await persistDraft(cell); assertCurrent(); await sendDraft(cell, draft, selected, note.value, assertCurrent); }), box, 'add', "Save this draft and send its reference-data proposal to the selected receiving gardens.");
            const discard = button('Discard draft', () => run(async () => { const key = draftKey(cell); await persistDraft(cell, true, key); assertCurrent(); if (drafts.get(key) === draft) drafts.delete(key); }), box, 'danger', "Discard this garden’s saved reference-data draft."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        } // CHANGE
        /** Mount recoverable drafts and owner review without introducing another manager dialog. */ // CHANGE
        function renderChanges(parent, options = {}) { // CHANGE
            parent.__trellisReferenceChangesDispose?.(); const guard = captureReviewContext(); let disposed = false, mounted = parent.isConnected, sequence = 0, unsubscribe; // CHANGE
            const observer = new root.MutationObserver(() => { if (parent.isConnected) mounted = true; else if (mounted) dispose(); }); // CHANGE
            function dispose() { disposed = true; sequence++; unsubscribe?.(); parent.__trellisReferenceReviewDispose?.(); observer.disconnect(); model.removeListener?.(invalidate); root.removeEventListener('trellisReferenceDraftChanged', changed); root.removeEventListener('trellisUsersSessionChanged', invalidate); root.removeEventListener('trellisUsersStoreChanged', invalidate); } // CHANGE
            function assertCurrent() { guard(); if (disposed || mounted && !parent.isConnected) throw new Error('This Reference changes view is closed. Reopen it.'); } // CHANGE
            function invalidate() { try { assertCurrent(); } catch (_) { dispose(); parent.replaceChildren(); text(parent, 'The active user or project changed. Reopen Reference changes.'); } } // CHANGE
            function changed() { if (parent.isConnected) void refresh().catch(error => { if (!disposed) text(parent, error.message); }); } // CHANGE
            async function refresh() { // CHANGE
                assertCurrent(); const token = ++sequence; parent.__trellisReferenceReviewDispose?.(); parent.replaceChildren(); // CHANGE
                if (!options.scopeCell && ui.pages?.length > 1 && ui.selectPage) { // CHANGE: private drafts stay page-scoped; users can explicitly navigate the open project's pages.
                    const pages = document.createElement('select'); pages.setAttribute('aria-label', 'Reference changes page'); for (const page of ui.pages) { const option = document.createElement('option'); option.value = pageId(page); option.textContent = page.getName?.() || pageId(page); option.selected = page === ui.currentPage; pages.appendChild(option); } parent.appendChild(pages); // CHANGE
                    pages.addEventListener('change', () => { // CHANGE: intentional navigation replaces the page-bound mount only if its project and identity still match.
                        try { // CHANGE
                            assertCurrent(); const next = ui.pages.find(page => pageId(page) === pages.value), author = actor(), file = ui.getCurrentFile?.(), preferences = root.TrellisPreferences?.install(ui), identity = preferences?.context({global: true}); if (!next) return; // CHANGE
                            Promise.resolve(ui.selectPage(next)).then(() => { const current = preferences?.context({global: true}); if (parent.isConnected && parent.__trellisReferenceChangesOwner === guard && ui.currentPage === next && ui.pages.includes(next) && author === actor() && file === ui.getCurrentFile?.() && (!identity || identity.actor === current.actor && identity.generation === current.generation)) return renderChanges(parent, options); }).catch(error => { if (parent.isConnected) text(parent, error.message); }); // CHANGE
                        } catch (error) { text(parent, error.message); } // CHANGE
                    }); // CHANGE
                } // CHANGE
                const candidates = (options.scopeCell ? [gardenFor(options.scopeCell) || options.scopeCell] : gardens()).filter(cell => model.getCell(cell.id) === cell && attr(cell, C.ATTR) && (!users()?.canReadCell || users().canReadCell(cell))); let count = 0; // CHANGE: reject stale or no-longer-readable scopes before restoring private work.
                let recipients;
                for (const cell of candidates) { // CHANGE
                    if (!editor(cell)) continue; // CHANGE: private work is never restored for an unauthorized editor.
                    try {
                        await restoreDraft(cell);
                        assertCurrent();
                        if (token !== sequence) return 0;
                        const draft = drafts.get(draftKey(cell));
                        if (draft) {
                            recipients ||= {
                                communities: root.TrellisGardenPicker.directory(),
                                library: Promise.resolve().then(() => root.trellisGardenLibrary?.referenceTemplates?.() || { templates: [] })
                            };
                            renderDraft(parent, cell, draft, refresh, assertCurrent, recipients);
                            count++;
                        }
                    } catch (error) { assertCurrent(); if (token !== sequence) return 0; text(parent, error.message); count++; }
                } // CHANGE
                assertCurrent(); if (token !== sequence) return 0; count += renderMessages(parent, {...options, assertCurrent, onChange: refresh}); // CHANGE
                if (!count) text(parent, 'No reference changes for this page.'); // CHANGE
                button('Refresh reference changes', refresh, parent); return count; // CHANGE
            } // CHANGE
            parent.__trellisReferenceChangesOwner = guard; parent.__trellisReferenceChangesDispose = dispose; observer.observe(document.body, {childList: true, subtree: true}); root.addEventListener('trellisReferenceDraftChanged', changed); root.addEventListener('trellisUsersSessionChanged', invalidate); root.addEventListener('trellisUsersStoreChanged', invalidate); // CHANGE
            model.addListener?.(root.mxEvent?.CHANGE || 'change', invalidate); unsubscribe = root.TrellisPreferences?.install(ui).subscribe(invalidate); // CHANGE: hide private work immediately when a native identity or document changes.
            return refresh(); // CHANGE
        } // CHANGE
        /** Lazy editor section also supplies local-owner review when account Messages is unavailable. */ // CHANGE
        function attachEditor(parent, cell) { // CHANGE
            if (!cell || !attr(gardenFor(cell) || cell, C.ATTR)) return; // CHANGE
            const section = document.createElement('details'), summary = document.createElement('summary'), host = document.createElement('div'); summary.textContent = 'Reference changes'; section.append(summary, host); parent.appendChild(section); // CHANGE
            section.addEventListener('toggle', () => { if (section.open) renderChanges(host, {scopeCell: cell}).catch(error => { host.textContent = error.message; }); else host.__trellisReferenceChangesDispose?.(); }); // CHANGE
        } // CHANGE
        function renderMessages(parent, options = {}) {
            const assertCurrent = options.assertCurrent || captureReviewContext(), refresh = options.onChange || (() => { parent.replaceChildren(); return renderMessages(parent, options); }); // CHANGE: refresh the existing host after review.
            // One observer per mounted inbox; changes invalidate pending previews and late asynchronous results.
            parent.__trellisReferenceReviewDispose?.(); // CHANGE
            const invalidators = [], invalidateReviews = () => invalidators.forEach(invalidate => invalidate()); // CHANGE
            let mounted = parent.isConnected; // CHANGE
            const observer = new root.MutationObserver(() => { if (parent.isConnected) mounted = true; else if (mounted) disposeReviews(); }); // CHANGE
            function disposeReviews() { invalidateReviews(); model.removeListener?.(invalidateReviews); root.removeEventListener('trellisUsersSessionChanged', invalidateReviews); root.removeEventListener('trellisUsersStoreChanged', invalidateReviews); observer.disconnect(); } // CHANGE
            parent.__trellisReferenceReviewDispose = disposeReviews; // CHANGE
            model.addListener?.(root.mxEvent?.CHANGE || 'change', invalidateReviews); root.addEventListener('trellisUsersSessionChanged', invalidateReviews); root.addEventListener('trellisUsersStoreChanged', invalidateReviews); // CHANGE
            observer.observe(document.body, { childList: true, subtree: true }); // CHANGE
            const candidates = options.scopeCell ? [gardenFor(options.scopeCell) || options.scopeCell] : gardens(); let count = 0;
            candidates.forEach(cell => {
                if (model.getCell(cell.id) !== cell || !attr(cell, C.ATTR) || users()?.canReadCell && !users().canReadCell(cell)) return; // CHANGE: captured message routes cannot render removed or unreadable gardens.
                const log = messages(cell);
                log.requests.filter(item => (owner(cell) || item.author === actor()) && !log.decisions.some(decision => decision.proposalId === item.id && decision.kind === 'save-defaults')).forEach(proposal => { // CHANGE: direct saves are retained in history without entering proposal review.
                    count++; const box = document.createElement('fieldset'); parent.appendChild(box);
                    box.dataset.trellisSurface = 'section'; // NEW: shared surface hierarchy.
                    text(box, 'Reference proposal: ' + (attr(cell, 'garden_name') || cell.id) + ' — ' + proposal.author); text(box, proposal.note || 'No rationale supplied.');
                    const decided = selectedItems(log, proposal.id), checked = [], resolutions = {}, mappings = {}, plantingChoices = []; let prepared, accept, previewGeneration = 0; // CHANGE
                    function invalidatePreview() { prepared = null; previewGeneration++; if (accept) { accept.disabled = true; accept.title = 'Preview the current selection and resolve conflicts before accepting.'; } } // CHANGE
                    invalidators.push(invalidatePreview); // CHANGE
                    proposal.changes.forEach(item => {
                        const setupLabels = { 'table:Plants': 'Crop settings', 'table:PlantVarieties': 'Variety settings', 'table:PlantTaskTemplates': 'Legacy task defaults', 'table:VarietyTaskTemplates': 'Legacy variety task defaults', 'table:PlantGrowthStages': 'Grown-for stage', task_recipe_library_json: 'Task recipe', task_recipe_defaults_json: 'Default task recipe' }; // CHANGE
                        const kindLabel = setupLabels[item.candidate.kind] || item.candidate.kind; // CHANGE
                        const label = document.createElement('label'), check = document.createElement('input'); check.type = 'checkbox'; check.checked = !decided.has(item.entityId); check.disabled = decided.has(item.entityId); checked.push({ check, item }); label.appendChild(check); label.appendChild(document.createTextNode(kindLabel + ': ' + (item.candidate.data.plant_name || item.candidate.data.city_name || item.candidate.data.item?.name || item.candidate.data.item?.id || item.candidate.data.recipe_name || item.candidate.data.stage_label || item.candidate.data.name || item.entityId) + (!item.base ? ' (new distinct entity)' : '') + (decided.has(item.entityId) ? ' — decided' : ''))); box.appendChild(label); box.appendChild(document.createElement('br')); // CHANGE
                        if (item.candidate.artwork) root.TrellisCropArt?.thumbnail(label, item.candidate.data.plant_name, item.candidate.artwork);
                        const details = document.createElement('details'); text(details, 'Base and proposed definition'); const pre = document.createElement('pre'); pre.textContent = JSON.stringify({ base: item.base, candidate: item.candidate }, null, 2); details.appendChild(pre); box.appendChild(details);
                        details.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
                        if (owner(cell) && !decided.has(item.entityId) && !read(cell).manifests[read(cell).current].heads[item.entityId]) { // NEW
                            const select = document.createElement('select'), distinct = document.createElement('option'); distinct.value = ''; distinct.textContent = 'Adopt as a distinct new identity'; select.appendChild(distinct); // NEW
                            Object.entries(read(cell).manifests[read(cell).current].heads).forEach(([entity, rid]) => { const local = read(cell).revisions[rid]; if (local.kind !== item.candidate.kind) return; const option = document.createElement('option'); option.value = entity; option.textContent = 'Map to: ' + (local.data.item?.name || local.data.item?.id || local.data.plant_name || local.data.variety_name || local.data.city_name || (local.data.metadata ? 'Catalogue details' : entity)); select.appendChild(option); }); // NEW // CHANGE: plain-language UI.
                            select.setAttribute('aria-label', 'Identity mapping for ' + item.entityId); select.onchange = () => { if (select.value) mappings[item.entityId] = select.value; else delete mappings[item.entityId]; invalidatePreview(); }; box.appendChild(select); // NEW
                        } // NEW
                    });
                    log.decisions.filter(item => item.proposalId === proposal.id).forEach(decision => text(box, decision.status + ': ' + decision.items.length + ' item(s), ' + decision.actor + ' — ' + decision.at));
                    if (owner(cell) && checked.some(entry => !entry.check.disabled)) {
                        const status = text(box, ''), conflicts = document.createElement('div'); box.appendChild(conflicts); // CHANGE
                        const plantingPanel = document.createElement('details'); text(plantingPanel, 'Optional: recalculate selected unstarted plantings'); box.appendChild(plantingPanel); // CHANGE
                        plantingPanel.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
                        Object.values(model.cells || {}).filter(item => gardenFor(item) === cell && (attr(item, 'tiler_group') === '1' || /(?:^|;)tiler_group=1(?:;|$)/.test(model.getStyle?.(item) || item.style || ''))).forEach(planting => { // NEW
                            const status = plantingStatus(planting), label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.disabled = !status.ok; input.onchange = () => { invalidatePreview(); }; label.appendChild(input); label.appendChild(document.createTextNode((attr(planting, 'label') || planting.id) + (status.ok ? '' : ' — ' + status.reason))); plantingPanel.appendChild(label); plantingPanel.appendChild(document.createElement('br')); plantingChoices.push({ input, planting }); // NEW
                        }); // NEW
                        button('Preview selected changes', async () => {
                            assertCurrent(); if (!box.isConnected) return; // CHANGE
                            invalidatePreview(); const generation = previewGeneration; conflicts.replaceChildren(); const result = await preview(cell, proposal.id, checked.filter(entry => entry.check.checked && !entry.check.disabled).map(entry => entry.item.entityId), resolutions, mappings, plantingChoices.filter(entry => entry.input.checked && !entry.input.disabled).map(entry => entry.planting.id)); // CHANGE
                            assertCurrent(); if (generation !== previewGeneration || !box.isConnected) return; prepared = result; accept.disabled = !!prepared.conflicts.length; accept.title = accept.disabled ? 'Resolve every conflict and preview again.' : 'Accept the validated preview.'; // CHANGE
                            status.style.color = prepared.conflicts.length ? 'var(--trellis-red,#b91c1c)' : ''; // CHANGE
                            status.textContent = prepared.conflicts.length ? 'Choose a value for each overlapping field, then preview again.' : 'Validated. ' + prepared.recalculations.length + ' selected planting(s) will be recalculated. Other plantings retain their revisions.'; // CHANGE
                            if (prepared.recalculations.length) { const detail = document.createElement('pre'); detail.textContent = JSON.stringify(prepared.recalculations.map(item => ({ plantingId: item.cell.id, before: item.before, after: item.patch, generatedTasks: item.tasks })), null, 2); conflicts.appendChild(detail); } // NEW
                            prepared.conflicts.forEach(conflict => { text(conflicts, conflict.path + '\nCurrent: ' + JSON.stringify(conflict.current) + '\nIncoming: ' + JSON.stringify(conflict.incoming)); const select = document.createElement('select'); ['', 'current', 'incoming'].forEach(value => { const option = document.createElement('option'); option.value = value; option.textContent = value || 'Choose…'; select.appendChild(option); }); select.onchange = () => { (resolutions[conflict.entityId] ||= {})[conflict.path] = select.value; invalidatePreview(); }; conflicts.appendChild(select); }); // CHANGE
                        }, box, "open"); // CHANGE: shared button contract.
                        checked.forEach(entry => entry.check.addEventListener('change', () => { invalidatePreview(); })); // CHANGE
                        accept = button('Accept preview', () => { assertCurrent(); if (!box.isConnected || !prepared || prepared.conflicts.length) return; const reviewed = prepared; invalidatePreview(); commit(reviewed); return refresh(); }, box, "add"); invalidatePreview(); text(box, 'Preview the current selection and resolve conflicts before accepting.'); // CHANGE
                        button('Decline selected', () => { assertCurrent(); if (!box.isConnected) return; reject(cell, proposal.id, checked.filter(entry => entry.check.checked && !entry.check.disabled).map(entry => entry.item.entityId)); return refresh(); }, box, "danger", "Decline the selected reference-data changes in this proposal."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    }
                });
            }); return count;
        }
        function pin(cell, manifestId) { const garden = gardenFor(cell); if (garden && attr(garden, C.ATTR)) set(cell, C.PIN, manifestId || read(garden).current); }
        function changeAllowed(change, context) {
            const cell = change.cell || change.child;
            if (!cell) return null;
            let before = change.previous?.nodeType === 1 ? change.previous : null; const after = change.value?.nodeType === 1 ? change.value : cell.value; // CHANGE: each native value change must be checked against its own result.
            if (change.constructor.name === 'mxCellAttributeChange' && [C.ATTR, C.PROPOSALS, ...C.CATALOGS, ...C.GARDEN_DEFAULT_ATTRIBUTES].includes(change.attribute || change.key) && after?.nodeType === 1) { before = after.cloneNode(true); const key = change.attribute || change.key; if (change.previous == null) before.removeAttribute(key); else before.setAttribute(key, change.previous); } // CHANGE
            if (before && after?.nodeType === 1 && isGarden(cell)) { // CHANGE
                const keys = [C.ATTR, C.PROPOSALS, ...C.CATALOGS, ...C.GARDEN_DEFAULT_ATTRIBUTES], changed = keys.filter(key => before.getAttribute(key) !== after.getAttribute(key)); // CHANGE
                if (!changed.length) return null;
                try {
                    for (const name of C.GARDEN_DEFAULT_ATTRIBUTES.filter(name => changed.includes(name) && (!after.getAttribute(C.ATTR) || !C.CATALOGS.includes(name)))) C.validateGardenDefaultAttributes(name, before.getAttribute(name), after.getAttribute(name), defaultAccess(cell)); // CHANGE
                    if (before.getAttribute(C.ATTR) !== after.getAttribute(C.ATTR)) { // CHANGE: validate the complete action in signed replay; mxValueChanges here can be intermediate steps of that action.
                        if (!(defaultChanges.has(change) ? defaultAccess(cell).create : owner(cell) && authorizedReferenceChanges.has(change))) return false; C.resolveReference(after.getAttribute(C.ATTR)); // CHANGE
                    } // NEW
                    const oldLog = C.logValid(JSON.parse(before.getAttribute(C.PROPOSALS) || '{"version":1,"requests":[],"decisions":[]}')), log = C.logValid(JSON.parse(after.getAttribute(C.PROPOSALS) || '{"version":1,"requests":[],"decisions":[]}')); // NEW
                    for (const field of ['requests', 'decisions']) for (const item of oldLog[field]) if (!log[field].some(next => next.id === item.id && C.equal(next, item))) return false; // NEW
                    if (log.requests.some(item => !oldLog.requests.some(old => old.id === item.id) && (!editor(cell) || item.author !== actor()))) return false; // NEW
                    if (log.decisions.some(item => !oldLog.decisions.some(old => old.id === item.id) && (!(defaultChanges.has(change) && item.kind === 'save-defaults' ? defaultAccess(cell).create : owner(cell)) || item.actor !== actor()))) return false; // CHANGE
                    if (before.getAttribute(C.ATTR) === after.getAttribute(C.ATTR)) for (const kind of C.CATALOGS) if (before.getAttribute(kind) !== after.getAttribute(kind) && after.getAttribute(C.ATTR)) { const store = read(cell), accepted = C.catalog(store, kind), raw = JSON.parse(after.getAttribute(kind)), effective = C.externalReference(JSON.parse(after.getAttribute(C.ATTR))) ? C.mergeOperational(store, kind, raw) : raw; if (!C.equal(C.catalogDefinition(kind, effective), C.catalogDefinition(kind, accepted))) return false; } // CHANGE
                    const names = new Set([...Array.from(before.attributes), ...Array.from(after.attributes)].map(item => item.name));
                    return [...names].every(key => before.getAttribute(key) === after.getAttribute(key) || keys.includes(key)) ? true : null;
                } catch (_) { return false; }
            }
            return null;
        }
        /** Only readable gardens in this open project; no library downloads or page navigation. */ // CHANGE
        function recipeGardens() { // CHANGE
            return pageGardens().filter(({ cell }) => attr(cell, C.ATTR) && (!users()?.canReadCell || users().canReadCell(cell))).map(({ cell, page }) => { // CHANGE
                const methodLabels = {}; // CHANGE
                try { if (attr(cell, C.ATTR)) { const store = read(cell); for (const [entity, rid] of Object.entries(store.manifests[store.current].heads)) if (store.bindings[entity]?.table === 'PlantingMethods' && !store.revisions[rid].retired) methodLabels[store.bindings[entity].key.method_id] = store.revisions[rid].data.method_name || ''; } } catch (_) { /* The library reports unavailable definitions beside their garden. */ } // CHANGE
                return { garden: cell, gardenId: String(cell.id), pageId: pageId(page), diagramId: diagramId(), methodLabels, name: (page && page !== ui.currentPage ? (page.getName?.() || pageId(page)) + ' / ' : '') + (attr(cell, 'garden_name') || attr(cell, 'label') || cell.id) }; // CHANGE
            }); // CHANGE
        } // CHANGE
        const api = { read, approveEquipment, owner, editor, defaultAccess, gardenFor, activeGarden, recipeGardens, validateGardenFile, sqlContext, saveDefaults, query, catalog, saveCatalog, saveCatalogBatch, snapshot, templates, initialize, prepareGarden, submit, preview, commit, reject, messages, renderMessages, renderChanges, attachEditor, pendingCount, pin, consumerCell, scopeForConsumer, changeAllowed, putDraft, drafts, getDraft: cell => drafts.get(draftKey(cell)), isDraftReady: cell => draftReady.has(draftKey(cell)) || drafts.has(draftKey(cell)), restoreDraft, persistDraft, flushDrafts: () => Promise.all([...draftWrites.values()]), settings, request }; // CHANGE
        graph.__trellisReferences = api; root.Trellis = root.Trellis || {}; root.Trellis.references = api;
        // CHANGE: the retired References manager contributes no action or menu entry; editors and Messages host its remaining workflows.
        function releaseReferences() { drafts.clear(); draftLoads.clear(); draftReady.clear(); for (const context of [...contexts]) context.release().catch(() => {}); } // CHANGE
        ui.editor.addListener?.('fileLoaded', releaseReferences); // CHANGE
        function referenceIdentityChanged() { // CHANGE: same-user policy revalidation must not close a valid in-flight SQL view.
            for (const context of contexts) { try { context.guard(); } catch (_) { context.release().catch(() => {}); } } // NEW: actor, document and write-authority changes still invalidate their captured context.
        } // CHANGE
        root.addEventListener('trellisUsersSessionChanged', referenceIdentityChanged); // CHANGE
        const destroyReferencesGraph = graph.destroy; // CHANGE
        graph.destroy = function () { referencesDisposed = true; releaseReferences(); root.removeEventListener('trellisUsersSessionChanged', referenceIdentityChanged); ui.editor.removeListener?.(releaseReferences); return destroyReferencesGraph.apply(this, arguments); }; // CHANGE
    }
    Draw.loadPlugin(ui => { const ready = () => root.indexedDB && !root.TrellisReferenceDrafts ? mxscript('js/trellis-reference-drafts.js', () => install(ui)) : install(ui); if (root.TrellisReferenceCore) ready(); else mxscript('js/trellis-reference-core.js', ready); }); // CHANGE
})(window); // NEW
