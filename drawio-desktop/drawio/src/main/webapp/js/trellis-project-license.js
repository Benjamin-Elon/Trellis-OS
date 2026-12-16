/** Shared project use declarations; personal signatures stay in private identity metadata. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const ATTR = 'trellis_project_license_json', migrations = new WeakMap(), modeRequests = new WeakMap(); // CHANGE
    const categories = Object.freeze({ personal: 'Personal / Noncommercial', education: 'Education / Nonprofit / Public-interest', commercial: 'Commercial / Client / Company', unsure: 'Not sure' }); // NEW
    /** A declaration describes intended use and never records or implies approval. */ // NEW
    function normalize(value) { // NEW
        const fields = value?.version === 2 ? ['version', 'category', 'organization', 'legacyCategory', 'baselineCommercial', 'modeChanges'] : ['version', 'category', 'organization']; // CHANGE
        if (!value || ![1, 2].includes(value.version) || !Object.hasOwn(categories, value.category) || typeof value.organization !== 'string' || value.organization.length > 1000 || Object.keys(value).some(key => !fields.includes(key))) throw new Error('Choose a valid project use category and organisation.'); // CHANGE
        if (value.version === 1) return { version: 1, category: value.category, organization: value.organization.trim() }; // CHANGE
        if (typeof value.baselineCommercial !== 'boolean' || value.legacyCategory !== null && !Object.hasOwn(categories, value.legacyCategory) || !Array.isArray(value.modeChanges) || value.modeChanges.length > 8100) throw new Error('Invalid project commercial mode history.'); // NEW
        let previous = 1899; // NEW
        const modeChanges = value.modeChanges.map(change => { // NEW
            if (!change || Object.keys(change).some(key => !['year', 'commercial'].includes(key)) || !Number.isInteger(change.year) || change.year <= previous || change.year > 9999 || typeof change.commercial !== 'boolean') throw new Error('Invalid project commercial mode history.'); // NEW
            previous = change.year; return { year: change.year, commercial: change.commercial }; // NEW
        }); // NEW
        const latest = modeChanges.length ? modeChanges.at(-1).commercial : value.baselineCommercial; // NEW
        if (value.category !== (latest ? 'commercial' : 'personal')) throw new Error('Project category conflicts with its commercial mode history.'); // NEW
        return { version: 2, category: value.category, organization: value.organization.trim(), legacyCategory: value.legacyCategory, baselineCommercial: value.baselineCommercial, modeChanges }; // NEW
    } // NEW
    /** Calendar boundaries are captured in shared metadata, never recomputed for historical years. */ // NEW
    function currentYear(now = new Date()) { return new Date(now).getFullYear(); } // NEW
    function enabled(record, year = currentYear()) { // NEW
        if (!record || record.version === 1) return true; // NEW: unmigrated projects retain their existing availability.
        const value = normalize(record); let result = value.baselineCommercial; // NEW
        for (const change of value.modeChanges) { if (change.year > year) break; result = change.commercial; } // NEW
        return result; // NEW
    } // NEW
    /** Preserve historical legacy availability while applying the declared category from migration onward. */ // NEW
    function initialize(record, year = currentYear(), creating = false) { // NEW
        if (record?.version === 2) return normalize(record); // NEW
        const legacy = record ? normalize(record) : null, commercial = !creating && legacy?.category === 'commercial'; // NEW
        return normalize({ version: 2, category: commercial ? 'commercial' : 'personal', organization: legacy?.organization || '', legacyCategory: legacy?.category || null, baselineCommercial: !creating, modeChanges: [{ year, commercial }] }); // NEW
    } // NEW
    function setMode(record, commercial, year = currentYear()) { // NEW
        const value = initialize(record, year); // NEW
        return normalize({ ...value, category: commercial ? 'commercial' : 'personal', modeChanges: [...value.modeChanges.filter(change => change.year < year), { year, commercial }] }); // NEW
    } // NEW
    /** Neither ordinary edits nor undo may retroactively change the mode of a completed year. */ // NEW
    function validateChange(before, after, year = currentYear()) { // NEW
        if (after) normalize(after); // NEW
        if (after?.version === 2 && after.modeChanges.some(change => change.year > year)) throw new Error('Project commercial mode changes must start in the current calendar year.'); // NEW
        const years = new Set([1900, ...(before?.modeChanges || []).map(change => change.year), ...(after?.modeChanges || []).map(change => change.year)]); // NEW
        for (const previous of years) if (previous < year && before && enabled(before, previous) !== enabled(after, previous)) throw new Error('Past years must retain their project commercial mode.'); // NEW
    } // NEW
    /** Keep the established summary interface; historical declaration details remain in metadata. */ // NEW
    function summary(record, year = currentYear()) { return record?.version === 2 ? { version: 1, category: enabled(record, year) ? 'commercial' : 'personal', organization: record.organization } : record; } // NEW
    /** Inspect all pages so conflicting or misplaced declarations cannot be silently selected. */ // NEW
    function fromCells(cells, attributes) { // NEW
        const entries = cells.filter(cell => attributes(cell)?.hasAttribute?.(ATTR)); // CHANGE: ordinary graph cells may have plain-string values.
        if (entries.length > 1 || entries.some(cell => !attributes(cell).hasAttribute('trellis_users_diagram_id') && !attributes(cell).hasAttribute('trellis_history_id'))) throw new Error('Project use must belong to one document identity metadata record.'); // NEW
        return entries.length ? normalize(JSON.parse(attributes(entries[0]).getAttribute(ATTR))) : null; // NEW
    } // NEW
    function read(ui) { return fromCells(root.TrellisProjectLocation.cells(ui).map(entry => entry.cell), cell => cell.value); } // NEW
    /** Existing declarations retain their page and edit target when other metadata moves. */ // NEW
    function metadata(ui) { return root.TrellisProjectLocation.cells(ui).find(entry => entry.cell.value?.hasAttribute?.(ATTR)) || root.TrellisProjectLocation.metadata(ui); } // NEW
    /** Join the caller's existing Settings transaction and ordinary native undo history. */ // NEW
    function write(ui, value) { // NEW
        if (!root.TrellisProjectLocation.canEdit(ui)) throw new Error('Only a project administrator may change project use.'); // NEW
        const next = normalize(value), model = ui.editor.graph.getModel(), entry = metadata(ui); validateChange(read(ui), next); // CHANGE
        const node = entry.cell.value?.nodeType === 1 ? entry.cell.value.cloneNode(true) : root.mxUtils.createXmlDocument().createElement('object'); // NEW: ordinary local files may not have an XML metadata value yet.
        if (typeof entry.cell.value === 'string') node.setAttribute('label', entry.cell.value); // NEW
        if (!node.hasAttribute('trellis_users_diagram_id') && !node.hasAttribute('trellis_history_id')) node.setAttribute('trellis_history_id', ui.editor.graph.__trellisUsers?.getDiagramKey?.(false) || root.crypto.randomUUID()); // NEW: reuse the document identity when available, otherwise initialize its ordinary history identifier.
        node.setAttribute(ATTR, JSON.stringify(next)); model.setValue(entry.cell, node); // NEW
        if (entry.page && entry.page !== ui.currentPage) entry.page.needsUpdate = true; // NEW
    } // NEW
    /** Runtime policy stays at the previous accepted value while automatic initialization is saving. */ // NEW
    function commercialEnabled(ui, year) { const pending = migrations.get(ui); return enabled(pending && pending.file === ui.getCurrentFile?.() ? pending.initial : read(ui), year); } // CHANGE
    /** Migrate through the same metadata claim, edit context, and file-save hooks as ordinary settings. */ // NEW
    async function migrate(ui) { // NEW
        if (migrations.has(ui)) { if (migrations.get(ui).file === ui.getCurrentFile?.()) return migrations.get(ui).task; migrations.delete(ui); } // CHANGE
        const initial = read(ui), file = ui.getCurrentFile?.(), graph = ui.editor.graph; // NEW
        if (initial?.version === 2 || !file?.fileObject || file.__trellisStarterSetup || !root.TrellisProjectLocation.canEdit(ui)) return false; // NEW
        if (file.isModified?.() || file.savingFile) { ui.__trellisCommercialModeError = 'Commercial mode initialization is pending. Save existing changes and reopen the project to retry.'; ui.setStatus?.(ui.__trellisCommercialModeError); return false; } // CHANGE: initialization must not submit unrelated unfinished edits.
        const entry = metadata(ui), model = graph.getModel(), next = initialize(initial), originalValue = entry.cell.value; // NEW
        const pageId = entry.page?.getId?.() || entry.page?.node?.getAttribute('id') || '', target = JSON.stringify([pageId, String(entry.cell.id)]); // NEW
        const hold = root.Trellis?.sharing?.registerObjectForm?.({ element: root.document.createElement('div'), title: 'Initialize project commercial mode', targets: () => [target], save: () => true, discard: () => {} }); // CHANGE
        const migration = { initial, file, task: null, blocked: false }; let applied = false; migrations.set(ui, migration); // CHANGE
        const apply = operation => { const context = graph.__trellisEditContext || root.TrellisEditContext?.install(ui); return context ? context.apply({ cells: [entry.cell], manualSources: [entry.cell], includeAncestors: false, editor: hold }, operation) : operation(); }; // NEW
        migration.task = Promise.resolve().then(async () => { // NEW
            try { // NEW
                await hold?.acquire?.(); // NEW
                if (ui.getCurrentFile() !== file || !root.TrellisProjectLocation.canEdit(ui) || JSON.stringify(read(ui)) !== JSON.stringify(initial)) throw new Error('Project changed before commercial mode initialization.'); // NEW
                apply(() => { model.beginUpdate(); try { write(ui, next); } finally { model.endUpdate(); } }); // NEW
                applied = true; // NEW
                await new Promise((resolve, reject) => file.save(false, resolve, error => reject(error || new Error('Project commercial mode initialization could not be saved.')), null, null, () => reject(new Error('Project commercial mode initialization was not saved.')))); // NEW
                if (ui.getCurrentFile() !== file) return false; // NEW
                delete ui.__trellisCommercialModeError; hold?.complete?.(); return true; // CHANGE
            } catch (error) { // NEW
                if (applied && ui.getCurrentFile() === file && JSON.stringify(read(ui)) === JSON.stringify(next)) { // CHANGE: a refused claim cannot roll back somebody else's accepted initialization.
                    try { apply(() => model.setValue(entry.cell, originalValue)); } // NEW
                    catch (rollbackError) { migration.blocked = true; error = new Error(error.message + ' Open the latest saved project before retrying. ' + rollbackError.message); } // NEW: failed compensation retains legacy runtime policy until a verified reopen.
                } // NEW
                ui.__trellisCommercialModeError = 'Commercial mode initialization is pending. Existing availability is retained. ' + error.message; ui.setStatus?.(ui.__trellisCommercialModeError); return false; // CHANGE
            } finally { // NEW
                if (!migration.blocked) migrations.delete(ui); hold?.dispose?.(); // CHANGE
                if (ui.getCurrentFile() === file) root.dispatchEvent?.(new root.CustomEvent('trellisProjectCommercialModeChanged')); // NEW
            } // NEW
        }); // NEW
        return migration.task; // NEW
    } // NEW
    /** Ordinary file openings and late tool installation share the same authenticated migration entry point. */ // NEW
    function install(ui) { // NEW
        if (ui.__trellisCommercialModeInstalled) return; ui.__trellisCommercialModeInstalled = true; // NEW
        const opening = async () => { // NEW
            const file = ui.getCurrentFile?.(); if (!file || file.__trellisStarterSetup) return; // NEW
            try { // NEW
                await root.Trellis?.users?.whenLoginRestored?.(); await root.Trellis?.sharing?.whenOpenReady?.(); // NEW
                if (ui.getCurrentFile() === file && root.Trellis?.sharing && root.TrellisProjectLocation.cells(ui).some(({ cell }) => cell.getAttribute?.('garden_module') === '1')) await migrate(ui); // NEW
            } catch (error) { ui.__trellisCommercialModeError = 'Commercial mode initialization is pending. ' + error.message; ui.setStatus?.(ui.__trellisCommercialModeError); } // CHANGE
        }; // NEW
        ui.editor.addListener?.('fileLoaded', opening); root.addEventListener?.('trellisGardenToolsReady', opening); root.addEventListener?.('trellisUsersSessionChanged', opening); // CHANGE: becoming the project administrator can finish a previously deferred initialization.
        void opening(); // NEW
    } // NEW
    /** Both entry points describe the same year-effective declaration and retained planning data. */ // NEW
    function confirmMode(ui, commercial, year, finish, immediate = false) { // NEW
        const message = (commercial ? 'Enable commercial sales and CSA planning for ' + year + ' onward in every garden? This changes the project’s commercial features.' : 'Switch every garden to Non-commercial for ' + year + ' onward? Sales and CSA planning will be hidden and disabled. Saved data and individual enable settings are preserved for re-enabling Commercial. Existing CSA agreements can still be fulfilled and settled.') + (immediate ? ' This project setting applies immediately. Closing or discarding the Year Planner does not undo it.' : ' Choose OK in Settings to apply this change.'); // NEW
        if (ui.confirm) ui.confirm(message, () => finish(true), () => finish(false)); else finish(root.confirm(message)); // NEW
    } // NEW
    /** Shared joined buttons keep accessible selection and theme styling identical in both surfaces. */ // NEW
    function createModeToggle(onChange, label = 'Project use') { // NEW
        const element = root.document.createElement('div'), buttons = []; // NEW
        element.className = 'trellis-mode-toggle'; element.setAttribute('role', 'group'); element.setAttribute('aria-label', label); // NEW
        for (const [commercial, text] of [[false, 'Non-commercial'], [true, 'Commercial']]) { // NEW
            const button = root.document.createElement('button'); button.type = 'button'; button.textContent = text; root.Trellis?.ui?.applyButtonStyle?.(button, 'mode', { compact: true, active: false }); buttons.push({ button, commercial }); element.append(button); // CHANGE: classify and style each constructed button before the active-state update.
            button.addEventListener('click', event => { event.stopPropagation(); if (!button.disabled && button.getAttribute('aria-pressed') !== 'true') onChange(commercial); }); // NEW
        } // NEW
        return { element, update(commercial, disabled) { // NEW
            for (const { button, commercial: choice } of buttons) { if (button.disabled !== !!disabled) button.disabled = !!disabled; button.setAttribute('aria-pressed', String(commercial === choice)); root.Trellis?.ui?.applyButtonStyle?.(button, 'mode', { compact: true, active: commercial === choice }); } // NEW
        } }; // NEW
    } // NEW
    /** Apply only shared project metadata; the parent planner keeps its own draft and save boundary. */ // NEW
    async function changeMode(ui, commercial, { parentEditor, element, isCurrent = () => true } = {}) { // NEW
        if (modeRequests.has(ui)) throw new Error('Finish the current commercial mode change before trying again.'); // NEW
        if (typeof commercial !== 'boolean') throw new Error('Choose a valid commercial mode.'); // NEW
        const graph = ui.editor.graph, model = graph.getModel(), openedRoot = model.getRoot(), file = ui.getCurrentFile?.(), actor = graph.__trellisUsers?.getCurrentUser?.()?.id || '', workspace = graph.__trellisOwnerWorkspace, initial = read(ui), year = currentYear(), entry = metadata(ui); // NEW
        let invalidated = false, hold; const request = {}; modeRequests.set(ui, request); // NEW
        const invalidate = () => { invalidated = true; }; root.addEventListener?.('trellisUsersSessionChanged', invalidate); // NEW
        function validate() { // NEW
            if (invalidated || !isCurrent() || model.getRoot() !== openedRoot || ui.getCurrentFile?.() !== file || graph.__trellisOwnerWorkspace !== workspace || (graph.__trellisUsers?.getCurrentUser?.()?.id || '') !== actor || parentEditor?.active?.() === false) throw new Error('The project, user or planner changed. Review the current commercial mode and try again.'); // NEW
            if (!root.TrellisProjectLocation.canEdit(ui)) throw new Error('Only a project administrator in an editable project may change commercial mode.'); // NEW
            if (year !== currentYear()) throw new Error('The calendar year changed. Review the current commercial mode and try again.'); // NEW
            const pending = migrations.get(ui); if (pending && pending.file === file) throw new Error('Commercial mode initialization is pending. Reopen the latest saved project before changing mode.'); // NEW
            if (JSON.stringify(read(ui)) !== JSON.stringify(initial) || metadata(ui).cell !== entry.cell) throw new Error('Project use changed. Review the current commercial mode and try again.'); // NEW
        } // NEW
        try { // NEW
            const identityKey = session => JSON.stringify([session?.identityId, session?.generation]), identity = identityKey(await root.trellisIdentity?.getSession?.()); // NEW
            validate(); if (enabled(initial, year) === commercial && initial?.version === 2) return false; // NEW
            if (!await new Promise(resolve => confirmMode(ui, commercial, year, resolve, true))) return false; // NEW
            if (identityKey(await root.trellisIdentity?.getSession?.()) !== identity) throw new Error('The active account changed. Review the current commercial mode and try again.'); // NEW
            validate(); // NEW
            const pageId = entry.page?.getId?.() || entry.page?.node?.getAttribute('id') || ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
            hold = root.Trellis?.sharing?.registerObjectForm?.({ parentEditor, element: element || root.document.createElement('div'), title: 'Project commercial mode', targets: () => [JSON.stringify([pageId, String(entry.cell.id)])], save: () => false, discard: invalidate }); // NEW
            await hold?.acquire?.(); validate(); // NEW
            if (identityKey(await root.trellisIdentity?.getSession?.()) !== identity) throw new Error('The active account changed. Review the current commercial mode and try again.'); validate(); // NEW
            if (hold?.active?.() === false) throw new Error('The commercial mode editor is closed or frozen.'); // NEW
            const next = setMode(initial, commercial, year), context = graph.__trellisEditContext || root.TrellisEditContext?.install(ui); // NEW
            const apply = () => { validate(); model.beginUpdate(); try { write(ui, next); } finally { model.endUpdate(); } }; // NEW
            if (context) context.apply({ cells: [entry.cell], manualSources: [entry.cell], includeAncestors: false, editor: hold }, apply); else apply(); // NEW
            void hold?.complete?.(); root.dispatchEvent?.(new root.CustomEvent('trellisProjectCommercialModeChanged')); return true; // NEW
        } finally { // NEW
            hold?.dispose?.(true); root.removeEventListener?.('trellisUsersSessionChanged', invalidate); if (modeRequests.get(ui) === request) modeRequests.delete(ui); // NEW
        } // NEW
    } // NEW
    /** Settings owns the confirmed draft; switching never writes before the caller's OK transaction. */ // CHANGE
    function projectDefaults(ui) {
        return root.TrellisPreferences?.install(ui).bucket('new-project', [], { global: true });
    }
    function preferenceField(ui, onboarding = false) {
        const label = document.createElement('label'), input = document.createElement('select');
        label.append('Preferred project use ', input);
        for (const [value, text] of [['personal','Personal'], ['commercial','Commercial']]) {
            const option = document.createElement('option');
            option.value = value; option.textContent = text; input.append(option);
        }
        const defaults = onboarding ? null : projectDefaults(ui);
        function refresh() { input.value = defaults?.read('commercial', false) === true ? 'commercial' : 'personal'; }
        refresh();
        return { label, input, refresh, save: () => defaults?.patch({ commercial: input.value === 'commercial' }) };
    }
    function setupChoices(host, editable, change) {
        const group = document.createElement('div');
        group.className = 'trellis-setup-use';
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', 'Project use');
        const name = 'project-use-' + root.crypto.randomUUID();
        const choices = [
            ['Personal', 'Grow for yourself, your household or your community.', ['Garden design', 'Crop planning', 'Household demand', 'Irrigation', 'Task management', 'Collaboration']],
            ['Commercial', 'Grow produce for sale. Includes all Personal tools, plus', ['Sales planning', 'Revenue projections', 'Sales channels', 'CSA management']]
        ];
        const radios = choices.map(([title, description, features], index) => {
            const card = document.createElement('label'), heading = document.createElement('strong');
            const radio = document.createElement('input'), list = document.createElement('span');
            radio.type = 'radio'; radio.name = name; radio.value = title.toLowerCase(); radio.disabled = !editable;
            radio.setAttribute('aria-label', title);
            radio.addEventListener('change', () => { if (radio.checked) change(index === 1); });
            heading.append(radio, title);
            list.textContent = features.map(feature => '✓ ' + feature).join('\n');
            card.append(heading, description, list); group.append(card);
            return radio;
        });
        host.append(group);
        return { update(commercial) { radios[Number(commercial)].checked = true; } };
    }
    function settings(ui, row, creating, setupHost) {
        const initial = read(ui), editable = root.TrellisProjectLocation.canEdit(ui), year = currentYear(), organization = document.createElement('input'), notice = document.createElement('p'); // CHANGE
        let draft = initial?.version === 2 ? normalize(initial) : initialize(initial, year, !!creating), confirming = false; // NEW
        organization.setAttribute('aria-label', 'Project organisation (optional)'); organization.maxLength = 1000; organization.type = 'text'; organization.value = draft.organization; organization.disabled = !editable; // CHANGE
        organization.style.flex = '1'; organization.style.minWidth = '0'; notice.style.margin = '0'; // CHANGE
        if (setupHost && !initial && projectDefaults(ui)?.read('commercial', false) === true)
            draft = setMode(draft, true, year);
        const toggle = setupHost ? setupChoices(setupHost, editable, commercial => {
            if (editable && root.TrellisProjectLocation.canEdit(ui)) draft = setMode(draft, commercial, year);
            update();
        }) : createModeToggle(commercial => {
            if (!editable || confirming) return; confirming = true; update(); // CHANGE
            confirmMode(ui, commercial, year, accepted => { confirming = false; if (accepted && root.TrellisProjectLocation.canEdit(ui)) draft = setMode(draft, commercial, year); update(); }); // CHANGE
        }); // CHANGE
        if (!setupHost) row('Project use:', toggle.element);
        const orgRow = row('Project organisation (optional):', organization);
        if (setupHost) { notice.className = 'trellis-settings-note'; setupHost.append(notice); }
        else row('License guidance:', notice);
        function update() { // NEW
            const commercial = enabled(draft, year); toggle.update(commercial, !editable || confirming); // CHANGE
            if (setupHost) {
                orgRow.wrap.hidden = !commercial;
                notice.textContent = 'Applies to every garden in this project. You can change this later in Project Settings.';
                return;
            }
            notice.textContent = (commercial ? 'Commercial features are on. See License & Permissions on Home for restricted uses. ' : 'Commercial features are off. ') + 'Applies to ' + year + ' and future years across every garden. Past years retain their previous mode. Each collaborator accepts the terms separately.' + (!editable ? ' Only a project administrator may change this mode.' : '') + (initial?.version !== 2 && !creating ? ' Mode initialization needs an administrator; existing feature availability remains until it is saved.' : '') + (ui.__trellisCommercialModeError ? ' ' + ui.__trellisCommercialModeError : ''); // CHANGE
        } // NEW
        update(); // NEW
        const value = () => editable ? normalize({ ...draft, organization: setupHost && !enabled(draft, year) ? draft.organization : organization.value }) : initial;
        function changed() { return JSON.stringify(value()) !== JSON.stringify(initial); } // NEW
        return { // NEW
            changed, // NEW
            validate() { // CHANGE
                if (migrations.get(ui)?.blocked && migrations.get(ui).file === ui.getCurrentFile?.()) throw new Error('Open the latest saved project before changing commercial mode.'); // NEW
                if (JSON.stringify(read(ui)) !== JSON.stringify(initial)) throw new Error('Project use changed. Reopen Garden Settings.'); // NEW
                if (changed() && (!editable || !root.TrellisProjectLocation.canEdit(ui))) throw new Error('Only a project administrator may change project use.'); // NEW
                if (confirming) throw new Error('Finish the commercial mode confirmation before saving.'); // CHANGE
                if (year !== currentYear()) throw new Error('The calendar year changed. Reopen Project Settings.'); // NEW
                validateChange(initial, value(), year); // NEW
            }, // NEW
            apply() { if (changed()) write(ui, value()); } // NEW
        }; // NEW
    } // NEW
    root.TrellisProjectLicense = Object.freeze({ ATTR, categories, normalize, fromCells, read, metadata, write, settings, preferenceField, projectDefaults, createModeToggle, changeMode, currentYear, enabled, initialize, setMode, validateChange, summary, commercialEnabled, migrate, install }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis); // NEW
