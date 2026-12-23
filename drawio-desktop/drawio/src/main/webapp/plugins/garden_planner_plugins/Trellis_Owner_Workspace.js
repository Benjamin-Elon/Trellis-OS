/** Editor adapter for the same project-owner reducers. Managed plaintext is a local view, never graph content. */ // CHANGE
(function (root) { // CHANGE
    'use strict'; // CHANGE
    const W = root.TrellisOwnerWorkspaceCore, ATTR = 'trellis_owner_workspaces_json'; // CHANGE
    const fields = { plan_year_json: 'plans', plan_year_drafts_json: 'drafts', equipment_inventory_json: 'equipment', task_type_registry_json: 'taskTypes', equipment_capability_registry_json: 'capabilities', trellis_seeds_json: 'seeds' }; // CHANGE
    const clone = value => JSON.parse(JSON.stringify(value)); // CHANGE
    function pages(ui) { // CHANGE
        const graph = ui.editor.graph, model = graph.getModel(); // CHANGE
        return (ui.pages?.length ? ui.pages : [ui.currentPage || { root: model.getRoot() }]).map(page => { // CHANGE
            if (page === ui.currentPage) return { page, root: model.getRoot() }; // CHANGE
            if (!page.root && ui.updatePageRoot) ui.updatePageRoot(page); // CHANGE
            if (!page.root) throw new Error('Load the project pages before opening the owner workspace.'); // CHANGE
            return { page, root: page.root }; // CHANGE
        }); // CHANGE
    } // CHANGE
    function walk(cell, visit) { if (!cell) return; visit(cell); for (const child of cell.children || []) walk(child, visit); } // CHANGE
    function localRecord(ui) { // CHANGE
        const entries = pages(ui), matches = []; // CHANGE
        for (const entry of entries) walk(entry.root, cell => { if (cell.getAttribute?.(ATTR)) matches.push(cell); }); // CHANGE
        if (matches.length > 1) throw new Error('The file has conflicting owner workspace records. Restore a verified recovery copy.'); // CHANGE
        return { entries, cell: matches[0] || null }; // CHANGE
    } // CHANGE
    /** Registration is reported by main. An unresolved desktop classification is never treated as a local file. */ // CHANGE
    function mode(ui) { // CHANGE
        const sharing = ui.editor.graph.__trellisSharing, info = sharing?.getInfo?.(); // CHANGE
        if (root.trellisShare && typeof info?.managed !== 'boolean') throw new Error('Wait for the project registration check before opening this workspace.'); // CHANGE
        return info?.managed === true; // CHANGE
    } // CHANGE
    function facts(ui) { // CHANGE
        const cells = {}, gardenKeys = []; // CHANGE
        for (const { page, root: pageRoot } of pages(ui)) { // CHANGE
            const pageId = page.getId?.() || page.node?.getAttribute?.('id') || ''; // CHANGE
            walk(pageRoot, cell => { // CHANGE
                const key = JSON.stringify([pageId, String(cell.id)]), values = Object.fromEntries(Array.from(cell.value?.attributes || []).map(attr => [attr.name, attr.value])); // CHANGE
                cells[key] = { id: String(cell.id), key, pageId, parent: cell.parent ? JSON.stringify([pageId, String(cell.parent.id)]) : null, attributes: values,
                    geometry: cell.collapsed && cell.geometry?.alternateBounds ? { ...cell.geometry, ...cell.geometry.alternateBounds } : cell.geometry,
                    style: cell.style, source: cell.source?.id, target: cell.target?.id }; // CHANGE
                if (values.garden_module === '1' || values.trellis_garden_module === '1') gardenKeys.push(key); // CHANGE
            }); // CHANGE
        } // CHANGE
        return { cells, gardenKeys }; // CHANGE
    } // CHANGE
    function localReferences(inputs) { // CHANGE
        const raw = new Set(inputs.gardenKeys.map(key => inputs.cells[key].attributes.trellis_references_json).filter(Boolean)); // CHANGE
        return [...raw].map(value => JSON.parse(value)); // CHANGE
    } // CHANGE
    function createLocalCell(ui, record, edit) { // CHANGE
        const model = ui.editor.graph.getModel(), value = root.mxUtils.createXmlDocument().createElement('trellisOwnerWorkspace'), cell = new root.mxCell(value, new root.mxGeometry(), 'shape=none;opacity=0;noLabel=1;locked=1;'); // CHANGE
        const bytes = new Uint8Array(16); root.crypto.getRandomValues(bytes); cell.setId('owner-workspace-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')); cell.setVertex(true); cell.setVisible(false); cell.setConnectable(false); // CHANGE: local metadata also works on file/data origins without the secure-context randomUUID API.
        const parent = record.entries[0].root.children?.[0]; if (!parent) throw new Error('The project has no page layer.'); // CHANGE
        if (edit) { const change = new root.mxChildChange(model, parent, cell); change.execute(); edit.add(change); } // CHANGE
        else model.add(parent, cell); // CHANGE
        return cell; // CHANGE
    } // CHANGE
    function local(ui) { // CHANGE
        const record = localRecord(ui), raw = record.cell?.getAttribute(ATTR), selected = { projectId: 'standalone-project', ownerIdentityId: W.LOCAL_OWNER }; // CHANGE
        return { record, value: W.normalize(raw || null, selected), revision: raw || null }; // CHANGE
    } // CHANGE
    /** Native value/child changes join the user's original undo edit, including a task's local seed effect. */ // CHANGE
    function writeLocal(ui, value, edit) { // CHANGE
        const record = localRecord(ui), model = ui.editor.graph.getModel(), raw = JSON.stringify(value); // CHANGE
        if (!edit) model.beginUpdate(); // CHANGE
        try { // CHANGE
            const cell = record.cell || createLocalCell(ui, record, edit), node = cell.value.cloneNode(true); // CHANGE
            node.setAttribute(ATTR, raw); // CHANGE
            if (edit) { const change = new root.mxValueChange(model, cell, node); change.execute(); edit.add(change); } // CHANGE
            else model.setValue(cell, node); // CHANGE
        } finally { if (!edit) model.endUpdate(); } // CHANGE
    } // CHANGE
    function irrigationDesign(inputs, owner) {
        const { cells, gardenKeys } = inputs, groups = new Map(), installations = [], requirements = [];
        const gardens = new Set(gardenKeys);
        for (const key of gardens) {
            if (!owner || cells[key].attributes.trellis_owner_user_id === owner) groups.set(key, []);
        }
        for (const cell of Object.values(cells)) {
            let parent = cell;
            while (parent && !gardens.has(parent.key)) parent = cells[parent.parent];
            groups.get(parent?.key)?.push(cell);
        }
        for (const [key, children] of groups) {
            const garden = cells[key], raw = garden.attributes.trellis_references_json;
            if (!raw) continue;
            const refs = JSON.parse(raw);
            const result = root.TrellisProcurementCore.irrigationFacts({ ...garden, name: garden.attributes.garden_name || garden.id },
                children, refs.version === 2 ? root.TrellisReferenceCore.resolveReference(refs) : refs);
            installations.push(...result.installations);
            requirements.push(...result.requirements);
        }
        return { installations, requirements };
    }
    function deriveLocalIrrigation(workspace, inputs) {
        const state = workspace.procurement;
        if (state?.irrigation.items.length) state.irrigation = root.TrellisProcurementCore.reconcileIrrigation(
            state.irrigation, irrigationDesign(inputs).installations);
    }
    /** Use the live design for pending edits. Only the accepted document can change managed balances. */
    function manages(graph, garden, userId) {
        const users = graph.__trellisUsers;
        return !!userId && (users?.managesGarden ? users.managesGarden(garden) : garden?.getAttribute?.('trellis_owner_user_id') === userId);
    }
    function irrigationView(ui, adapter, garden) {
        adapter.assertCurrent();
        const owner = adapter.managed && ui.editor.graph.__trellisUsers?.getCurrentUser?.()?.id;
        if (adapter.managed && !manages(ui.editor.graph, garden, owner)) throw new Error(ui.editor.graph.__trellisUsers?.usesProjectOwnership?.() ? 'Only Project Owners can view project stock.' : 'Only the owner can view project stock.');
        const P = root.TrellisProcurementCore, project = adapter.managed ? adapter.snapshot : local(ui).value;
        const { installations, requirements } = irrigationDesign(facts(ui), ui.editor.graph.__trellisUsers?.usesProjectOwnership?.() ? null : owner);
        const pool = P.reconcileIrrigation(project.procurement.irrigation, installations);
        const items = new Map(pool.items.map(row => [row.ref, row])), allocations = new Map(), gardenKey = adapter.cellKey(garden);
        const stock = Object.fromEntries(pool.items.map(row => [P.resource({ section: 'irrigation', ref: row.ref }), Math.max(0, row.quantity)]));
        for (const row of P.bom(P.empty(), requirements, [], stock).rows) {
            if (row.gardenKey === gardenKey) allocations.set(JSON.stringify([row.partId, row.ref]), row.available);
        }
        return { items, allocations, canEdit: adapter.snapshot.canEdit };
    }
    function deriveLocal(ui, edit) { // CHANGE
        if (mode(ui)) return; // CHANGE
        const current = local(ui), inputs = facts(ui); // CHANGE
        if (!inputs.gardenKeys.length) return; // CHANGE
        const references = localReferences(inputs), tasks = W.sowings(inputs.cells, inputs.gardenKeys, current.value), next = W.derive(current.value, current.value, tasks, references); // CHANGE
        deriveLocalIrrigation(next, inputs);
        if (JSON.stringify(next) !== JSON.stringify(current.value)) writeLocal(ui, next, edit); // CHANGE
    } // CHANGE
    async function open(ui, garden, options = {}) { // CHANGE
        const graph = ui.editor.graph, sharing = graph.__trellisSharing; // CHANGE
        await sharing?.whenDocumentReady?.(); // CHANGE
        const managed = mode(ui), file = ui.getCurrentFile?.(), generation = sharing?.context?.().documentGeneration, userId = graph.__trellisUsers?.getCurrentUser?.()?.id || ''; // CHANGE
        const assertCurrent = () => { if (file !== ui.getCurrentFile?.() || generation !== sharing?.context?.().documentGeneration || userId !== (graph.__trellisUsers?.getCurrentUser?.()?.id || '') || managed && !manages(graph, garden, userId)) throw new Error('The document or owner changed. Reopen the workspace.'); }; // CHANGE
        if (!managed && file?.__trellisLocalGarden) { await file.__trellisLocalGarden.refresh(); assertCurrent(); }
        const gardenRef = { diagramId: sharing?.context?.().diagramId || file?.__trellisLibraryProject?.diagramId || '', pageId: ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '', gardenId: String(garden.id) }; // CHANGE
        let snapshot, saveQueue = Promise.resolve(), uncertain = null; // CHANGE
        if (managed) { // CHANGE
            if (!manages(graph, garden, userId) || !root.trellisInventories) throw new Error(graph.__trellisUsers?.usesProjectOwnership?.() ? 'Only Project Owners can open the project inventory and Year Plan.' : 'Only the owner may open the shared inventory and annual plan.'); // CHANGE
            snapshot = await root.trellisInventories.read({ garden: gardenRef }); assertCurrent(); // CHANGE
        } else { // CHANGE
            if (garden.getAttribute('trellis_references_json') && graph.__trellisReferences?.isDraftReady?.(garden) === false) await graph.__trellisReferences.restoreDraft(garden); // CHANGE
            const current = local(ui), references = JSON.parse(garden.getAttribute('trellis_references_json') || 'null'), core = root.TrellisReferenceCore; // CHANGE
            snapshot = { ...current.value, owner: current.value.scope, revision: current.revision, references, workspaceReferences: localReferences(facts(ui)), equipment: W.equipmentView(current.value, localReferences(facts(ui))), taskTypes: current.value.taskTypes.items.length ? current.value.taskTypes : references && core?.catalog(references, 'task_type_registry_json') || current.value.taskTypes, capabilities: current.value.capabilities.items.length ? current.value.capabilities : references && core?.catalog(references, 'equipment_capability_registry_json') || current.value.capabilities, canEdit: true, canTrade: false }; // CHANGE
        } // CHANGE
        const adapter = { managed, gardenRef, snapshot, assertCurrent, // CHANGE
            gardens() { const result = []; for (const entry of pages(ui)) walk(entry.root, cell => { if ((cell.getAttribute?.('garden_module') === '1' || cell.getAttribute?.('trellis_garden_module') === '1') && (!managed || manages(graph, cell, userId))) result.push(cell); }); return result; }, // CHANGE
            cellKey(cell) { let parent = cell; while (parent?.parent) parent = parent.parent; const entry = pages(ui).find(entry => entry.root === parent); return JSON.stringify([entry?.page.getId?.() || entry?.page.node?.getAttribute('id') || '', String(cell?.id || '')]); }, // CHANGE
            readAttribute(cell, name) { assertCurrent(); if (!Object.hasOwn(fields, name)) return null; if (managed && !manages(graph, cell, userId)) throw new Error('This garden belongs to another owner.'); return JSON.stringify(snapshot[fields[name]] || {}); }, // CHANGE
            async persist(command, baseRevision) { // CHANGE
                assertCurrent(); // CHANGE
                if (managed) { // CHANGE
                    const input = { garden: gardenRef, baseRevision }; // CHANGE
                    if (command.kind === 'seeds.save') await root.trellisInventories.saveSeeds({ ...input, items: command.items }); // CHANGE
                    else if (command.kind === 'procurement') await root.trellisInventories.procurementCommand({ ...input, ...command }); // NEW
                    else if (command.kind === 'equipment.save') await root.trellisInventories.saveEquipment({ ...input, catalogs: { equipment_inventory_json: command.equipment, task_type_registry_json: command.taskTypes, equipment_capability_registry_json: command.capabilities } }); // CHANGE
                    else await root.trellisInventories.savePlan({ ...input, ...command }); // CHANGE
                    const refreshed = await root.trellisInventories.read({ garden: gardenRef }); assertCurrent(); Object.assign(snapshot, refreshed); // CHANGE
                } else { // CHANGE
                    if (file?.__trellisLocalGarden) { await file.__trellisLocalGarden.refresh(); assertCurrent(); }
                    const current = local(ui); if (current.revision !== baseRevision) throw new Error('The local owner workspace changed. Keep the draft and reopen the current account.'); // CHANGE
                    const inputs = facts(ui), references = localReferences(inputs); // CHANGE
                    const saved = command.plan ? { ...command, plan: W.planDefinitions(command.plan, snapshot.references, references) } : command; // CHANGE
                    const next = W.edit(current.value, saved, references), derived = W.derive(current.value, next, W.sowings(inputs.cells, inputs.gardenKeys, next), references); // CHANGE
                    deriveLocalIrrigation(derived, inputs);
                    writeLocal(ui, derived); Object.assign(snapshot, derived, { equipment: W.equipmentView(derived, references), revision: local(ui).revision }); // CHANGE
                } // CHANGE
                if (command.kind.startsWith('plan.') || command.kind === 'seeds.allocate') root.dispatchEvent?.(new root.CustomEvent('trellisOwnerPlanningChanged')); // CHANGE
                return snapshot; // CHANGE
            } // CHANGE
        }; // CHANGE
        adapter.save = command => { // CHANGE
            const submitted = clone(command), result = saveQueue.then(async () => { // CHANGE
                if (uncertain) {
                    const same = JSON.stringify(uncertain.command) === JSON.stringify(submitted);
                    // Only an explicit retry may resubmit a deletion. A different write still
                    // has to match the captured revision if the deletion actually went through.
                    if (same || !['plan.remove', 'plan.discard', 'procurement'].includes(uncertain.command.kind)) {
                        await adapter.persist(uncertain.command, uncertain.baseRevision);
                    }
                    uncertain = null;
                    if (same) return snapshot;
                }
                uncertain = { command: submitted, baseRevision: snapshot.revision }; const saved = await adapter.persist(submitted, uncertain.baseRevision); uncertain = null; return saved; // CHANGE
            }); saveQueue = result.catch(() => {}); return result; // CHANGE
        }; // CHANGE
        if (!options.detached) graph.__trellisOwnerWorkspace = adapter;
        return adapter; // CHANGE
    } // CHANGE
    /** Read picker facts without restoring reference drafts, creating metadata, or opening an editable workspace. */ // CHANGE
    async function readPlanningContext(ui, garden) { // CHANGE
        const graph = ui.editor.graph, sharing = graph.__trellisSharing; // CHANGE
        await sharing?.whenDocumentReady?.(); // CHANGE
        const managed = mode(ui), file = ui.getCurrentFile?.(), generation = sharing?.context?.().documentGeneration; // CHANGE
        const userId = graph.__trellisUsers?.getCurrentUser?.()?.id || ''; // CHANGE
        if (!garden || managed && (!userId || !manages(graph, garden, userId) || !root.trellisInventories)) throw new Error('Owner planning data is unavailable.'); // CHANGE
        const entries = pages(ui), gardens = []; // CHANGE
        for (const entry of entries) walk(entry.root, cell => { // CHANGE
            if ((cell.getAttribute?.('garden_module') === '1' || cell.getAttribute?.('trellis_garden_module') === '1') && (!managed || manages(graph, cell, userId))) gardens.push(cell); // CHANGE
        }); // CHANGE
        const gardenPage = entries.find(entry => { let ancestor = garden; while (ancestor?.parent) ancestor = ancestor.parent; return ancestor === entry.root; }); // CHANGE
        if (!gardenPage || !gardens.includes(garden)) throw new Error('The planning garden is no longer in this project.'); // CHANGE
        if (!managed && file?.__trellisLocalGarden) await file.__trellisLocalGarden.refresh();
        const snapshot = managed ? await root.trellisInventories.read({ garden: { diagramId: sharing.context().diagramId, pageId: gardenPage.page.getId?.() || gardenPage.page.node?.getAttribute('id') || '', gardenId: String(garden.id) } }) : local(ui).value; // CHANGE
        if (file !== ui.getCurrentFile?.() || generation !== sharing?.context?.().documentGeneration || userId !== (graph.__trellisUsers?.getCurrentUser?.()?.id || '') || managed && !manages(graph, garden, userId)) throw new Error('The document or owner changed. Reopen the picker.'); // CHANGE
        return { plans: snapshot.plans || {}, drafts: snapshot.drafts || {}, gardens: gardens.filter(cell => !managed || manages(graph, cell, userId)) }; // CHANGE
    } // CHANGE
    root.TrellisOwnerWorkspace = { ATTR, fields, open, mode, deriveLocal, facts, readPlanningContext, irrigationView }; // CHANGE
})(typeof globalThis !== 'undefined' ? globalThis : window); // CHANGE
