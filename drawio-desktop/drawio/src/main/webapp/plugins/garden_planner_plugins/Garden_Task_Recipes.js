/** Garden recipe library UI. Scheduling, reference identities and persistence stay in their existing owners. */ // CHANGE
(function (root) { // CHANGE
    'use strict'; // CHANGE
    const clone = value => JSON.parse(JSON.stringify(value)); // CHANGE
    const fingerprint = value => JSON.stringify(value || null); // CHANGE

    /** Each opening owns its draft, asynchronous generation and history listeners. */ // CHANGE
    async function open({ ui, garden, api, options = {} }) { // CHANGE
        const graph = ui.editor.graph, model = graph.getModel(), originalRoot = model.getRoot(), opener = document.activeElement; // CHANGE
        const actor = () => (graph.__trellisUsers || root.Trellis?.users)?.getCurrentUser?.()?.id || ''; const originalActor = actor(); // CHANGE
        let disposed = false, busy = false, tab = options.mode === 'import' ? 'other' : 'current', selected = null, draft = null, baseline = 'null', generation = 0, ruleEditor = null, ruleGeneration = 0, pendingTransition = null; // CHANGE
        let importSources = [], importErrors = [], importLoading = false, importLoaded = false, importGeneration = 0; const treeExpansion = new Map(); // CHANGE
        let prefillNewRecipe = false; // CHANGE
        const methodDrafts = new Map(); // CHANGE: temporary schedules belong only to the currently edited crop and recipe.
        let retainedSchedule = null, scheduleBaseline = 'null', editorLoading = false, compatibilityFailed = false, methodReports = new Map(); // CHANGE
        let sources = [], choices = { plants: [], methods: [], growthStages: [] }, savedDraft = 'null', copyReview = null, resolveClosed; // CHANGE
        const closed = new Promise(resolve => { resolveClosed = resolve; }); // CHANGE
        const importedRecipeIds = new Set(), savedRecipeIds = new Set(); // CHANGE: callers distinguish imported additions from ordinary recipe saves.
        function node(tag, text, parent, className) { const value = document.createElement(tag); if (text != null) value.textContent = text; if (className) value.className = className; parent?.appendChild(value); return value; } // CHANGE
        function button(label, action, parent, variant = 'neutral', tooltip) { // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            const value = node('button', label, parent); value.type = 'button'; if (tooltip) value.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(value, variant); value.dataset.trellisButtonVariant = variant; value.addEventListener('click', () => { if (!busy) Promise.resolve().then(action).catch(showError); }); return value; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        } // CHANGE
        function input(label, parent, type = 'text') { const value = node('input', null, parent); value.type = type; value.setAttribute('aria-label', label); return value; } // CHANGE
        function select(label, parent, values, value) { const result = node('select', null, parent); result.setAttribute('aria-label', label); values.forEach(option => { const entry = node('option', option.label, result); entry.value = option.value; }); if (value != null) result.value = String(value); return result; } // CHANGE
        function field(label, control, parent) { const wrap = node('label', null, parent, 'tr-field'); node('span', label, wrap); wrap.appendChild(control); return control; } // CHANGE
        const panel = node('div', null, null, 'trellis-surfaces trellis-task-recipes'); panel.dataset.trellisSurface = 'base'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Task recipes'); panel.setAttribute('aria-modal', 'true'); // CHANGE
        const style = node('style', null, panel); style.textContent = [ // CHANGE
            '.trellis-task-recipes{height:100%;display:flex;flex-direction:column;box-sizing:border-box;color:var(--trellis-surface-text,#202124);background:var(--trellis-surface-base,#fff);font:13px Segoe UI,Arial,sans-serif}', // CHANGE
            '.trellis-task-recipes *{box-sizing:border-box}.trellis-task-recipes button{cursor:pointer;padding:7px 11px;border-radius:5px;border:1px solid var(--trellis-control-border,#bbb);background:var(--trellis-surface-base,#fff);color:inherit}.trellis-task-recipes button:disabled{cursor:default;opacity:.55}', // CHANGE
            '.trellis-task-recipes input,.trellis-task-recipes select,.trellis-task-recipes textarea{min-width:0;padding:6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:4px;background:var(--trellis-surface-base,#fff);color:inherit;font:inherit}', // CHANGE
            '.trellis-task-recipes .tr-bar{display:flex;align-items:center;gap:10px;padding:12px;border-bottom:1px solid var(--trellis-surface-border,#ddd);flex-shrink:0}.trellis-task-recipes .tr-spacer{flex:1}.trellis-task-recipes h2,.trellis-task-recipes h3{margin:0}', // CHANGE
            '.trellis-task-recipes .tr-body{display:grid;grid-template-columns:minmax(230px,30%) minmax(0,1fr);flex:1;min-height:0}.trellis-task-recipes .tr-sidebar{padding:12px;border-right:1px solid var(--trellis-surface-border,#ddd);display:flex;flex-direction:column;gap:10px;min-height:0}', // CHANGE
            '.trellis-task-recipes .tr-list{overflow:auto;flex:1;min-height:0}.trellis-task-recipes .tr-recipe{display:block;width:100%;text-align:left;margin:0 0 7px;padding:10px}.trellis-task-recipes .tr-tree-group{margin:5px 0 8px 8px}.trellis-task-recipes .tr-tree-group>summary{padding:5px 0;font-weight:600}.trellis-task-recipes [aria-selected=true],.trellis-task-recipes [aria-pressed=true]{background:var(--trellis-surface-selected,#e3efdf);border-color:#538548}', // CHANGE
            '.trellis-task-recipes .tr-muted{font-size:12px;color:var(--trellis-surface-muted,#666);line-height:1.5}.trellis-task-recipes .tr-content{padding:14px;overflow:auto;min-width:0}.trellis-task-recipes .tr-field{display:flex;flex-direction:column;gap:5px;margin:10px 0}.trellis-task-recipes .tr-field>span{font-weight:600}', // CHANGE
            '.trellis-task-recipes .tr-inline{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.trellis-task-recipes .tr-checks{display:flex;gap:8px 14px;flex-wrap:wrap}.trellis-task-recipes .tr-checks label{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}.trellis-task-recipes .tr-checks label>span:first-of-type{white-space:nowrap}.trellis-task-recipes .tr-checks label>.tr-muted{flex-basis:100%;margin-left:20px}', // CHANGE: explanations sit below their method instead of squeezing the method name.
            '.trellis-task-recipes .tr-schedule{display:grid;grid-template-columns:minmax(180px,40%) minmax(0,1fr);gap:12px;margin-top:12px}.trellis-task-recipes .tr-rule{padding:9px;margin-bottom:7px;border:1px solid var(--trellis-surface-border,#ddd);border-radius:5px}.trellis-task-recipes .tr-rule p{margin:4px 0;line-height:1.4}', // CHANGE
            '.trellis-task-recipes .tr-editor{padding:10px;background:var(--trellis-surface-inset,#f5f5f5);min-width:0;border-radius:5px}.trellis-task-recipes .usl-scheduler-row{flex-wrap:wrap}.trellis-task-recipes .usl-scheduler-row-label{min-width:100px!important}.trellis-task-recipes .usl-scheduler-row>div{flex-wrap:wrap}.trellis-task-recipes .usl-scheduler-row input[type=number]{width:75px}.trellis-task-recipes textarea{width:100%}', // CHANGE
            '.trellis-task-recipes .tr-footer{border-top:1px solid var(--trellis-surface-border,#ddd);border-bottom:0}.trellis-task-recipes .tr-feedback{padding:0 12px;white-space:pre-wrap;max-height:90px;overflow:auto;color:var(--trellis-red,#b91c1c)}.trellis-task-recipes .tr-prompt{padding:12px;border:1px solid #a88032;background:var(--trellis-surface-inset,#f8f6ee)}', // CHANGE
            '.trellis-task-recipes fieldset{border:0;margin:0;padding:0;min-width:0}@media(max-width:850px){.trellis-task-recipes .tr-schedule{grid-template-columns:1fr}.trellis-task-recipes .tr-body{grid-template-columns:230px minmax(0,1fr)}}' // CHANGE
        ].join('\n'); // CHANGE
        const heading = node('div', null, panel, 'tr-bar'), title = node('div', null, heading); node('h2', 'Task recipes', title); node('div', garden.getAttribute?.('garden_name') || garden.getAttribute?.('label') || 'Garden', title, 'tr-muted'); node('div', null, heading, 'tr-spacer'); button('Close', () => requestClose(), heading, 'close'); // CHANGE
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'recipes', { gardenId: garden.id }, heading); // NEW
        panel.__trellisQuickstartView = {
            isStepApplicable: id => id === 'choose' || !!api.access(garden).create,
            validateGroup: id => id !== 'definition' || !!draft?.name.trim() && !!draft.plantId && !!draft.methodIds.length && !!draft.template.rules.length && !compatibilityFailed && !draft.methodIds.some(key => methodReports.get(key)?.compatible === false)
        };
        const tabs = node('div', null, panel, 'trellis-dialog-tabs'), currentTab = button('This Garden', () => changeTab('current'), tabs), otherTab = button('import recipes', () => changeTab('other'), tabs); node('div', null, tabs, 'tr-spacer'); const newButton = button('+ New recipe', () => transition(() => newRecipe()), tabs, 'add'); // CHANGE: only navigation buttons opt in; New recipe remains an action.
        tabs.style.paddingInline = '12px'; currentTab.classList.add('trellis-dialog-tab'); otherTab.classList.add('trellis-dialog-tab'); // NEW
        const prompt = node('div', null, panel); prompt.hidden = true; const feedback = node('div', '', panel, 'tr-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite'); // CHANGE
        const body = node('div', null, panel, 'tr-body'), sidebar = node('div', null, body, 'tr-sidebar'), search = input('Search recipes', sidebar, 'search'); search.placeholder = 'Search recipes…'; // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'recipes-tabs': [currentTab, otherTab], 'recipes-search': search, 'recipes-new': newButton }); // NEW: semantic guide targets retain native behavior.
        const filters = node('div', null, sidebar, 'tr-inline'), cropFilter = select('Filter crop', filters, [{ value: '', label: 'All crops' }]), methodFilter = select('Filter method', filters, [{ value: '', label: 'All methods' }]), stageFilter = select('Filter grown-for stage', sidebar, [{ value: '', label: 'All grown-for stages' }]); // CHANGE
        const count = node('div', '', sidebar, 'tr-muted'), list = node('div', null, sidebar, 'tr-list'); list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Task recipes'); // CHANGE
        node('div', 'Import independent copies from locally available projects.', sidebar, 'tr-muted'); const content = node('div', null, body, 'tr-content'); // CHANGE
        const footer = node('div', null, panel, 'tr-bar tr-footer'); node('div', 'Changes apply to future uses. Existing tasks stay unchanged.', footer, 'tr-muted'); node('div', null, footer, 'tr-spacer'); button('Cancel', () => requestClose(), footer, 'close'); const saveButton = button('Save recipe', () => save(), footer, 'add', "Save this recipe in the current garden; changes apply to future uses."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        root.TrellisQuickstartCatalog?.bindControls({ 'recipes-save': saveButton }); // NEW: semantic guide targets retain native behavior.

        function showError(error) { if (!disposed) feedback.textContent = error?.message || String(error); } // CHANGE
        function dirty() { return !!copyReview || !!draft && (savedDraft !== fingerprint(draft) || !!ruleEditor?.dirty() || [...methodDrafts].some(([id, entry]) => !draft.methodIds.includes(id) && fingerprint(entry.template) !== entry.baseline)); } // CHANGE
        function editable() { const access = api.access(garden); return !!draft && !copyReview && (!selected || selected.source.garden === garden) && access.create && (!draft.id || access.replace); } // CHANGE
        function refreshActions() { if (disposed) return; const conflict = draft?.methodIds.some(id => methodReports.get(id)?.compatible === false); saveButton.disabled = busy || editorLoading || compatibilityFailed || conflict || !draft?.methodIds.length || !draft?.template.rules.length || !editable() || !dirty(); saveButton.title = busy || editorLoading ? 'Wait for the current recipe operation to finish.' : compatibilityFailed ? 'Reload the recipe’s method compatibility information before saving.' : conflict ? 'Resolve incompatible recipe methods before saving.' : !draft ? 'Choose or create a recipe first.' : !draft.methodIds.length ? 'Choose at least one planting method before saving.' : !draft.template.rules.length ? 'Add at least one task before saving.' : !editable() ? 'This recipe cannot be edited with the current garden access or import review.' : !dirty() ? 'There are no unsaved recipe changes.' : 'Save this recipe in the current garden; changes apply to future uses.'; newButton.disabled = busy || editorLoading || !api.access(garden).create; content.querySelectorAll('[data-recipe-duplicate]').forEach(value => { value.disabled = newButton.disabled; value.title = !api.access(garden).create ? 'You do not have permission to create recipes in this garden.' : busy || editorLoading ? 'Wait for the current recipe operation to finish.' : 'Create an independent copy of this recipe.'; }); content.querySelectorAll('[data-recipe-duplicate-reason]').forEach(value => { value.hidden = !newButton.disabled; value.textContent = !api.access(garden).create ? 'You do not have permission to create recipes in this garden.' : 'Wait for the current recipe operation to finish.'; }); content.querySelectorAll('fieldset').forEach(value => { value.disabled = busy || editorLoading || !editable(); }); content.querySelectorAll('[data-default-action]').forEach(value => { value.disabled = busy || editorLoading || dirty() || value.dataset.defaultAllowed !== 'true'; value.title = busy || editorLoading ? 'Wait for the current recipe operation to finish.' : dirty() ? 'Save or discard the recipe edits before changing defaults.' : value.dataset.defaultAllowed !== 'true' ? 'You do not have permission to change this recipe default.' : value.dataset.defaultTitle; }); } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        function assertCurrent() { if (disposed || actor() !== originalActor || model.getRoot() !== originalRoot || model.getCell(garden.id) !== garden) throw new Error('The garden changed. Your draft is retained; reopen the library before saving.'); } // CHANGE
        async function working(action) { // CHANGE
            if (busy || disposed) return; busy = true; feedback.textContent = ''; panel.setAttribute('aria-busy', 'true'); refreshActions(); // CHANGE
            try { assertCurrent(); return await action(); } finally { busy = false; panel.removeAttribute('aria-busy'); refreshActions(); } // CHANGE
        } // CHANGE
        /** Resolve dirty navigation in-place, keeping this dialog and its typed fields alive. */ // CHANGE
        async function transition(action) { // CHANGE
            if (busy || editorLoading || pendingTransition) return; // CHANGE
            if (!dirty()) return action(); // CHANGE
            const proceed = await new Promise(resolve => { // CHANGE
                pendingTransition = resolve; prompt.hidden = false; prompt.className = 'tr-prompt'; prompt.setAttribute('role', 'alertdialog'); prompt.setAttribute('aria-label', 'Unsaved recipe changes'); node('div', 'Discard your unsaved recipe changes before continuing?', prompt); // CHANGE
                const actions = node('div', null, prompt, 'tr-inline'); // CHANGE
                button('Discard changes', () => finish(true), actions, 'danger', "Discard the unsaved recipe changes."); button('Cancel', () => finish(false), actions, 'close'); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                function finish(value) { pendingTransition = null; prompt.replaceChildren(); prompt.hidden = true; resolve(value); } // CHANGE
                actions.querySelector('button').focus(); // CHANGE
            }); // CHANGE
            if (proceed && !disposed) return action(); // CHANGE
        } // CHANGE
        async function requestClose() { await transition(() => { allowClose = true; ui.hideDialog(false, false, panel); }); } // CHANGE
        function changeTab(value) { return transition(async () => { tab = value; selected = null; draft = null; ruleEditor = null; copyReview = null; renderList(); renderEmpty(); if (tab === 'other') await loadImportSources(); }); } // CHANGE
        function sourceKey(source) { return JSON.stringify(source.source ? [source.source.projectKey, source.source.pageId, source.source.gardenId] : [source.diagramId || 'current', source.pageId || '', cellId(source.garden)]); } // CHANGE
        function refreshSources() { sources = [...api.sources(garden).map(source => { try { return { ...source, projectKey: 'current-project', projectName: ui.getCurrentFile?.()?.getTitle?.() || 'This garden project', communities: importSources.find(item => item.garden === source.garden)?.communities || [{ id: 'current', name: 'Current project' }], recipes: api.read(source.garden) }; } catch (error) { return { ...source, recipes: [], error: error.message }; } }), ...importSources.filter(source => source.external)]; } // CHANGE
        /** One discovery per opening; filtering and expansion never reread files. Explicit refresh handles stale sources. */ // CHANGE
        async function loadImportSources(force = false) { // CHANGE
            if (importLoading || importLoaded && !force || !api.importSources) return; const request = ++importGeneration; importLoading = true; renderList(); // CHANGE
            try { const result = await api.importSources(garden); if (disposed || request !== importGeneration) return; importSources = result.sources; importErrors = result.errors || []; importLoaded = true; refreshSources(); sources = sources.map(source => source.external ? source : { ...source, communities: importSources.find(item => item.garden === source.garden)?.communities || source.communities }); refreshFilters(); } // CHANGE
            catch (error) { if (!disposed && request === importGeneration) importErrors = [error.message]; } // CHANGE
            finally { if (!disposed && request === importGeneration) { importLoading = false; renderList(); } } // CHANGE
        } // CHANGE // CHANGE
        function methodLabel(source, id) { return source?.methodLabels?.[id] || String(id).replace(/[._]/g, ' ').replace(/^./, value => value.toUpperCase()); } // CHANGE
        function filteredRows() { // CHANGE
            const query = search.value.trim().toLowerCase(); // CHANGE
            return sources.filter(source => tab === 'current' ? source.garden === garden : source.garden !== garden).flatMap(source => source.recipes.map(recipe => ({ source, recipe }))).filter(({ source, recipe }) => (!cropFilter.value || (recipe.plantName || String(recipe.plantId)).toLowerCase() === cropFilter.value) && (!methodFilter.value || recipe.methodIds.includes(methodFilter.value)) && (!stageFilter.value || recipe.growthStageKeys.includes(stageFilter.value)) && [recipe.name, recipe.plantName, recipe.ownerName, source.name, source.projectName, ...(source.communities || []).map(group => group.name), ...recipe.methodIds.map(id => methodLabel(source, id)), ...recipe.growthStageKeys, ...recipe.growthStageLabels].join(' ').toLowerCase().includes(query)); // CHANGE
        } // CHANGE
        function refreshFilters() { // CHANGE
            const crops = new Map(), methods = new Set(), stages = new Map(); sources.forEach(source => source.recipes.forEach(recipe => { crops.set((recipe.plantName || String(recipe.plantId)).toLowerCase(), recipe.plantName || String(recipe.plantId)); recipe.methodIds.forEach(id => methods.add(id)); recipe.growthStageKeys.forEach((key, index) => stages.set(key, recipe.growthStageLabels[index] || key)); })); // CHANGE
            function fill(control, entries, label) { const value = control.value; control.replaceChildren(); const all = node('option', label, control); all.value = ''; entries.forEach(([value, label]) => { const option = node('option', label, control); option.value = value; }); control.value = value; if (control.selectedIndex < 0) control.value = ''; } // CHANGE
            fill(cropFilter, [...crops].sort((a, b) => a[1].localeCompare(b[1])), 'All crops'); fill(methodFilter, [...methods].sort().map(value => [value, methodLabel(sources.find(source => source.recipes.some(recipe => recipe.methodIds.includes(value))), value)]), 'All methods'); fill(stageFilter, [...stages], 'All grown-for stages'); // CHANGE
        } // CHANGE
        /** The import hierarchy is Community → Garden project → Crop; leaves identify their source garden. */ // CHANGE
        function renderList() { // CHANGE
            currentTab.setAttribute('aria-selected', String(tab === 'current')); otherTab.setAttribute('aria-selected', String(tab === 'other')); list.replaceChildren(); // CHANGE
            const rows = filteredRows(), query = search.value.trim(); count.textContent = rows.length + (rows.length === 1 ? ' recipe' : ' recipes'); // CHANGE
            if (tab === 'other') { // CHANGE
                const refresh = button(importLoading ? 'Loading local projects…' : 'Refresh local projects', () => loadImportSources(true), list); refresh.disabled = importLoading; // CHANGE
                importErrors.forEach(message => node('p', message, list, 'tr-muted')); // CHANGE
            } // CHANGE
            const groups = new Map(); // CHANGE
            function group(parent, key, label, initiallyOpen) { // CHANGE
                if (groups.has(key)) return groups.get(key); // CHANGE
                const details = node('details', null, parent, 'tr-tree-group'); details.open = !!query || (treeExpansion.get(key) ?? initiallyOpen); const summary = node('summary', label, details); summary.style.cursor = 'pointer'; // CHANGE
                details.addEventListener('toggle', () => { if (!query && details.isConnected) treeExpansion.set(key, details.open); }); groups.set(key, details); return details; // CHANGE
            } // CHANGE
            sources.filter(source => (tab === 'current') === (source.garden === garden) && source.error).forEach(source => node('div', source.name + ': ' + source.error, list, 'tr-muted')); // CHANGE
            rows.forEach(entry => { // CHANGE
                const communities = tab === 'current' ? [{ id: 'current', name: '' }] : entry.source.communities || [{ id: 'ungrouped', name: 'Ungrouped projects' }]; // CHANGE
                for (const community of communities) { // CHANGE
                    let parent = list, key = community.id; // CHANGE
                    if (tab === 'other') { parent = group(parent, key, community.name, true); key += '/' + (entry.source.projectKey || entry.source.diagramId || 'current'); parent = group(parent, key, entry.source.projectName || 'This garden project', true); } // CHANGE
                    key += '/crop/' + (entry.recipe.plantName || entry.recipe.plantId); parent = group(parent, key, entry.recipe.plantName || 'Crop ' + entry.recipe.plantId, true); // CHANGE
                    const item = button('', () => transition(() => selectRecipe(entry, graph.__trellisQuickstart?.captureTask?.('inspect:choose'))), parent); item.classList.add("tr-recipe"); item.setAttribute('aria-pressed', String(!!selected && sourceKey(selected.source) === sourceKey(entry.source) && selected.recipe.id === entry.recipe.id)); // CHANGE // CHANGE: retain shared semantic classes.
                    node('strong', entry.recipe.name, item); node('div', entry.recipe.methodIds.map(id => methodLabel(entry.source, id)).join(', ') + ' · ' + entry.recipe.growthStageLabels.join(', '), item, 'tr-muted'); // CHANGE
                    node('div', (tab === 'other' ? entry.source.name + ' · ' : '') + entry.recipe.template.rules.length + (entry.recipe.template.rules.length === 1 ? ' task' : ' tasks'), item, 'tr-muted'); // CHANGE
                } // CHANGE
            }); // CHANGE
            if (!rows.length && !importLoading) node('div', 'No recipes found.', list, 'tr-muted'); refreshActions(); // CHANGE
        } // CHANGE
        function renderEmpty() { if (prompt.dataset.recipeDelete) { delete prompt.dataset.recipeDelete; prompt.replaceChildren(); prompt.hidden = true; } generation++; ruleGeneration++; resetMethodDrafts(); editorLoading = false; content.replaceChildren(); node('h3', 'Choose a recipe', content); node('p', tab === 'current' ? 'Create a recipe or select one to inspect its complete task schedule.' : 'Browse locally available projects across communities, then import a copy into this garden.', content); refreshActions(); } // CHANGE
        async function selectRecipe(entry, learning = null) { // CHANGE
            prefillNewRecipe = false; selected = entry; draft = clone(entry.recipe); baseline = fingerprint(entry.recipe); savedDraft = fingerprint(draft); copyReview = null; ruleEditor = null; resetMethodDrafts(); renderList(); await renderEditor(); // CHANGE
            if (!disposed && selected === entry) graph.__trellisQuickstart?.completeTask?.(learning); // NEW: initial loading and refreshes carry no user navigation capability.
        } // CHANGE
        async function newRecipe() { // CHANGE
            const learning = graph.__trellisQuickstart?.captureTask?.('inspect:choose');
            tab = 'current'; prefillNewRecipe = true; selected = null; copyReview = null; ruleEditor = null; draft = { name: '', plantId: null, plantName: '', methodIds: [], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: { version: 2, rules: [] } }; baseline = 'null'; savedDraft = fingerprint(draft); resetMethodDrafts(); renderList(); await renderEditor(); // CHANGE
            if (!disposed && !selected && draft && !editorLoading) graph.__trellisQuickstart?.completeTask?.(learning);
        } // CHANGE
        /** Render compatibility and the complete schedule, keeping source gardens read-only. */ // CHANGE
        async function renderEditor(prepared = null) { // CHANGE
            if (prompt.dataset.recipeDelete) { delete prompt.dataset.recipeDelete; prompt.replaceChildren(); prompt.hidden = true; } // NEW: a confirmation cannot follow selection or editor replacement.
            const version = ++generation; ruleGeneration++; ruleEditor = null; content.replaceChildren(); feedback.textContent = ''; // CHANGE
            editorLoading = true; compatibilityFailed = false; refreshActions(); // CHANGE
            node('div', 'Loading recipe…', content, 'tr-muted'); // CHANGE
            try { // CHANGE: obtain choices and compatibility before exposing editable controls.
                const foreign = selected && selected.source.garden !== garden; // CHANGE
                const nextChoices = prepared?.choices || (foreign ? { plants: [{ value: String(draft.plantId), label: draft.plantName }], methods: draft.methodIds.map(value => ({ value, label: methodLabel(selected.source, value) })), growthStages: draft.growthStageKeys.map((value, index) => ({ value, label: draft.growthStageLabels[index] || value })) } : await api.options(garden, draft.plantId)); // CHANGE
                const reports = prepared?.reports || (foreign ? [] : await api.compatibility(garden, draft.template, [...nextChoices.methods.map(method => method.value), ...draft.methodIds])); // CHANGE
                if (version !== generation || disposed) return; choices = nextChoices; methodReports = new Map(reports.map(report => [report.methodId, report])); // CHANGE
            } catch (error) { if (version !== generation || disposed) return; compatibilityFailed = true; methodReports.clear(); showError(error); } // CHANGE
            if (version === generation && !disposed) editorLoading = false; // CHANGE
            if (version !== generation || disposed) return; content.replaceChildren(); // CHANGE
            const tools = node('div', null, content, 'tr-inline'); node('h3', draft.name || 'New recipe', tools); node('div', null, tools, 'tr-spacer'); // CHANGE
            if (selected?.source.garden === garden) { const duplicateButton = button('Duplicate', () => transition(() => duplicate()), tools); duplicateButton.dataset.recipeDuplicate = ''; const duplicateReason = node('span', '', tools, 'tr-muted'); duplicateReason.dataset.recipeDuplicateReason = '';  const remove = button('Delete', () => deleteRecipe(), tools, 'danger', "Review deletion of this recipe from the current garden."); remove.disabled = !api.access(garden).replace; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            if (selected && selected.source.garden !== garden) { const copyButton = button('Import to this garden', () => beginCopy(), tools, 'add', "Review importing an independent copy of this recipe into this garden."); copyButton.disabled = !api.access(garden).create; node('p', 'Read only · ' + selected.source.name, content, 'tr-muted'); } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            const fields = node('fieldset', null, content), name = input('Recipe name'); name.value = draft.name; field('Recipe name', name, fields); name.addEventListener('input', () => { draft.name = name.value; refreshActions(); }); // CHANGE
            const crops = choices.plants.slice(); if (draft.plantId && !crops.some(option => Number(option.value) === Number(draft.plantId))) crops.push({ value: String(draft.plantId), label: (draft.plantName || draft.plantId) + ' (unavailable)' }); // CHANGE
            const crop = select('Crop', null, [{ value: '', label: 'Choose crop' }, ...crops], draft.plantId || ''); field('Crop', crop, fields); crop.disabled = !!draft.id; // CHANGE
            crop.addEventListener('change', () => changeCrop(crop).catch(showError)); // CHANGE
            checkboxes('Planting methods', 'methodIds', choices.methods, fields, changeMethods); // CHANGE
            checkboxes('Grown-for stages', 'growthStageKeys', choices.growthStages, fields); // CHANGE
            const scheduleHead = node('div', null, fields, 'tr-inline'); node('h3', 'Task schedule', scheduleHead); node('div', null, scheduleHead, 'tr-spacer'); const add = button('+ Add task', () => editTask(null, null), scheduleHead, 'add'); add.disabled = !draft.methodIds.length; // CHANGE
            root.TrellisQuickstartCatalog?.bindControls({ 'recipes-definition': fields, 'recipes-schedule': scheduleHead }); // NEW: semantic guide targets retain native behavior.
            const schedule = node('div', null, fields, 'tr-schedule'), tasks = node('div', null, schedule), editor = node('div', null, schedule, 'tr-editor'); editor.dataset.recipeRuleEditor = '1'; // CHANGE
            node('div', 'Select Edit on a task to change its instructions, timing or recurrence.', editor, 'tr-muted'); // CHANGE
            draft.template.rules.forEach((rule, index) => { // CHANGE
                const row = node('div', null, tasks, 'tr-rule'); node('strong', (rule.title || 'Untitled task').replace(/\{plant\}/g, draft.plantName || ''), row); node('p', api.describe(rule), row, 'tr-muted'); if (rule.instructions) node('p', rule.instructions, row, 'tr-muted'); // CHANGE
                const actions = node('div', null, row, 'tr-inline'); button('Edit', () => editTask(rule, index), actions, 'open'); button('Remove', () => { if (ruleEditor?.dirty()) { showError(new Error('Update or cancel the task edit before removing a task.')); return; } draft.template.rules.splice(index, 1); renderEditor().catch(showError); }, actions, 'danger'); // CHANGE
            }); // CHANGE
            if (!draft.template.rules.length) node('p', draft.methodIds.length ? 'No tasks defined. Add a task to build this schedule.' : 'Choose a planting method to restore your draft or start with its default tasks.', tasks, 'tr-muted'); // CHANGE
            const stages = new Map(choices.growthStages.map(option => [option.value, option.label])); draft.growthStageLabels = draft.growthStageKeys.map(key => stages.get(key) || key); // CHANGE
            renderDefaultAssignments(); // CHANGE
            refreshActions(); // CHANGE
        } // CHANGE
        /** Assignment edits save independently from recipe content and always identify their exact scope. */ // CHANGE
        function renderDefaultAssignments() { // CHANGE
            if (!selected || selected.source.garden !== garden) return; // CHANGE
            const recipe = selected.recipe, section = node('section', null, content), access = api.access(garden); // CHANGE
            section.setAttribute('aria-label', 'Default recipe assignments'); node('h3', 'Default recipe assignments', section); // CHANGE
            node('p', 'Changes save immediately. Clearing a variety default restores crop inheritance; clearing a crop default restores built-in tasks.', section, 'tr-muted'); // CHANGE
            const assignments = api.listDefaultAssignments(garden, { plantId: recipe.plantId }); // CHANGE
            const recipes = api.read(garden), methods = new Map(choices.methods.map(item => [item.value, item.label])), stages = new Map(choices.growthStages.map(item => [item.value, item.label])), varieties = new Map((choices.varieties || []).map(item => [item.value, item.label])); // CHANGE
            function action(label, handler, parent, allowed, variant, tooltip) { const value = button(label, () => working(handler), parent, variant, tooltip); value.dataset.defaultAction = '1'; value.dataset.defaultAllowed = String(allowed); value.dataset.defaultTitle = value.title; return value; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            for (const assignment of assignments) { // CHANGE
                const row = node('div', null, section, 'tr-rule'), scope = assignment.varietyId == null ? 'All varieties of ' + recipe.plantName : varieties.get(String(assignment.varietyId)) || 'Variety ' + assignment.varietyId; // CHANGE
                node('strong', scope + ' · ' + (methods.get(assignment.methodId) || assignment.methodId) + ' · ' + (stages.get(assignment.growthStageKey) || assignment.growthStageKey), row); // CHANGE
                node('div', recipes.find(item => item.id === assignment.recipeId)?.name || 'Unavailable recipe', row, 'tr-muted'); // CHANGE
                const actions = node('div', null, row, 'tr-inline'); // CHANGE
                if (assignment.recipeId !== recipe.id && recipe.methodIds.includes(assignment.methodId) && recipe.growthStageKeys.includes(assignment.growthStageKey)) action('Use this recipe', async () => { await api.setDefault(garden, assignment, recipe.id, fingerprint(assignment)); await renderEditor(); }, actions, access.replace, 'add', 'Immediately use this recipe as the default for ' + scope + ', ' + (methods.get(assignment.methodId) || assignment.methodId) + ', ' + (stages.get(assignment.growthStageKey) || assignment.growthStageKey) + '.'); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                action('Clear default', async () => { await api.clearDefault(garden, assignment, fingerprint(assignment)); await renderEditor(); }, actions, access.replace, 'danger', "Clear this recipe assignment; variety defaults return to crop inheritance and crop defaults return to built-in tasks."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            } // CHANGE
            if (!assignments.length) node('p', 'No default recipes assigned for this crop.', section, 'tr-muted'); // CHANGE
            const controls = node('div', null, section, 'tr-inline'); // CHANGE
            const method = select('Default planting method', controls, recipe.methodIds.map(value => ({ value, label: methods.get(value) || value })), options.context?.methodId); // CHANGE
            const stage = select('Default grown-for stage', controls, recipe.growthStageKeys.map(value => ({ value, label: stages.get(value) || value })), options.context?.growthStageKey); // CHANGE
            const variety = select('Default variety scope', controls, [{ value: '', label: 'All varieties of ' + recipe.plantName }, ...(choices.varieties || [])], options.context?.varietyId ?? ''); // CHANGE
            if (!method.value) method.selectedIndex = 0; if (!stage.value) stage.selectedIndex = 0; // CHANGE
            let baseline = 'null'; // CHANGE
            const assign = action('Set as default recipe', async () => { await api.setDefault(garden, context(), recipe.id, baseline); await renderEditor(); }, controls, access.create, 'add', "Immediately use this recipe as the default for the selected crop, variety, planting method and growth stage."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            function context() { return { plantId: recipe.plantId, varietyId: variety.value ? Number(variety.value) : null, methodId: method.value, growthStageKey: stage.value }; } // CHANGE
            function refreshAssignment() { // CHANGE
                const value = context(), direct = assignments.find(item => item.varietyId === value.varietyId && item.methodId === value.methodId && item.growthStageKey === value.growthStageKey), effective = api.resolveDefault(garden, value); // CHANGE
                baseline = fingerprint(direct); assign.dataset.defaultAllowed = String(access.create && (!effective.assignment || access.replace) && direct?.recipeId !== recipe.id); assign.textContent = direct?.recipeId === recipe.id ? 'Already the default' : 'Set as default recipe'; refreshActions(); // CHANGE
            } // CHANGE
            [method, stage, variety].forEach(control => control.addEventListener('change', refreshAssignment)); refreshAssignment(); // CHANGE
        } // CHANGE
        /** Crop changes discard alternate schedules only after the existing unsaved-changes decision. */ // CHANGE
        async function changeCrop(control) { // CHANGE
            const value = control.value; control.value = String(draft.plantId || ''); // CHANGE
            if (ruleEditor?.dirty()) { showError(new Error('Update or cancel the task edit before changing crop.')); return; } // CHANGE
            const apply = async () => { // CHANGE
                const plant = choices.plants.find(option => option.value === value); draft.plantId = Number(value) || null; draft.plantName = plant?.label || ''; // CHANGE
                if (prefillNewRecipe) { draft.methodIds = []; draft.growthStageKeys = ['mature']; draft.template = { version: 2, rules: [] }; } // CHANGE
                resetMethodDrafts(); await renderEditor(); // CHANGE
            }; // CHANGE
            if (fingerprint(draft.template) !== scheduleBaseline || [...methodDrafts].some(([id, entry]) => !draft.methodIds.includes(id) && fingerprint(entry.template) !== entry.baseline)) await transition(apply); else await apply(); // CHANGE
        } // CHANGE

        /** A remembered empty schedule is intentional; Map membership distinguishes it from missing defaults. */ // CHANGE
        function resetMethodDrafts() { // CHANGE
            methodDrafts.clear(); retainedSchedule = null; scheduleBaseline = fingerprint(draft?.template); methodReports.clear(); compatibilityFailed = false; // CHANGE
            if (draft && !draft.methodIds.length && draft.template.rules.length) { retainedSchedule = { template: clone(draft.template), baseline: scheduleBaseline }; draft.template = { version: 2, rules: [] }; } // CHANGE
        } // CHANGE

        /** Prepare the entire transition before replacing tasks so failed or obsolete loads retain the draft. */ // CHANGE
        async function changeMethods(next, wrapper) { // CHANGE
            const restoreChecks = () => wrapper.querySelectorAll('input').forEach(check => { check.checked = draft.methodIds.includes(check.value); }); // CHANGE
            if (busy || editorLoading) { restoreChecks(); return; } // CHANGE
            if (ruleEditor?.dirty()) { restoreChecks(); showError(new Error('Update or cancel the task edit before changing planting methods.')); return; } // CHANGE
            const added = next.filter(id => !draft.methodIds.includes(id)); // CHANGE
            if (draft.methodIds.length && added.some(id => compatibilityFailed || methodReports.get(id)?.compatible === false)) { restoreChecks(); return; } // CHANGE
            try { await working(async () => { // CHANGE
                const version = generation, currentDraft = draft, previous = draft.methodIds.slice(), previousTemplate = clone(draft.template); // CHANGE
                let template = previousTemplate, nextBaseline = scheduleBaseline; // CHANGE
                if (!next.length) template = { version: 2, rules: [] }; // CHANGE
                else if (!previous.length) { // CHANGE
                    let remembered = methodDrafts.get(next[0]); // CHANGE
                    if (!remembered && retainedSchedule) { // CHANGE
                        const reports = await api.compatibility(garden, retainedSchedule.template, [next[0]]); // CHANGE
                        if (reports[0]?.compatible) remembered = retainedSchedule; // CHANGE
                    } // CHANGE
                    template = clone(remembered ? remembered.template : await api.defaults(garden, draft.plantId, next[0])); // CHANGE
                    nextBaseline = remembered ? remembered.baseline : fingerprint(template); // CHANGE
                } // CHANGE
                const preparedChoices = choices, reports = await api.compatibility(garden, template, [...choices.methods.map(method => method.value), ...next]); // CHANGE
                if (disposed || version !== generation || currentDraft !== draft) return; assertCurrent(); // CHANGE
                for (const id of previous.filter(id => !next.includes(id))) { // CHANGE
                    retainedSchedule = { template: clone(previousTemplate), baseline: scheduleBaseline }; methodDrafts.set(id, retainedSchedule); // CHANGE
                } // CHANGE
                draft.methodIds = next; draft.template = template; scheduleBaseline = nextBaseline; // CHANGE
                await renderEditor({ choices: preparedChoices, reports }); // CHANGE
            }); } catch (error) { restoreChecks(); showError(error); } // CHANGE
        } // CHANGE

        function checkboxes(label, key, options, parent, onChange) { // CHANGE
            const wrapper = node('div'), values = new Set(draft[key]); wrapper.className = 'tr-checks'; // CHANGE
            const all = [...options, ...draft[key].filter(value => !options.some(option => option.value === value)).map(value => ({ value, label: value + ' (unavailable)' }))]; // CHANGE
            all.forEach((option, index) => { // CHANGE
                const entry = node('label', null, wrapper), check = input(label + ': ' + option.label, entry, 'checkbox'); check.checked = values.has(option.value); check.value = option.value; node('span', option.label, entry); // CHANGE
                if (key === 'methodIds') { // CHANGE
                    const report = methodReports.get(option.value), unavailable = !options.some(item => item.value === option.value); // CHANGE
                    const reason = unavailable ? 'This method is unavailable for this crop.' : draft.methodIds.length && report?.compatible === false ? report.issues.map(issue => issue.message.replace(/\{plant\}/g, draft.plantName || '')).join(' ') : compatibilityFailed && !check.checked ? 'Compatibility could not be checked. Select the recipe again to retry.' : ''; // CHANGE
                    check.disabled = !check.checked && !!reason; // CHANGE: checked conflicts stay removable for repair.
                    if (reason) { const description = node('span', (check.checked ? 'Conflict: ' : 'Unavailable: ') + reason, entry, 'tr-muted'); description.id = 'trellis-recipe-method-' + generation + '-' + index; check.setAttribute('aria-describedby', description.id); check.title = description.textContent; } // CHANGE
                } // CHANGE
                check.addEventListener('change', () => { const next = Array.from(wrapper.querySelectorAll('input:checked'), value => value.value); if (onChange) Promise.resolve(onChange(next, wrapper)).catch(showError); else { draft[key] = next; refreshActions(); } }); // CHANGE
            }); field(label, wrapper, parent); // CHANGE
        } // CHANGE
        async function editTask(rule, index) { // CHANGE
            if (!editable() || busy || editorLoading || !draft.methodIds.length) return; if (ruleEditor?.dirty()) { showError(new Error('Update or cancel the task edit before opening another task.')); return; } // CHANGE
            const version = ++ruleGeneration, container = content.querySelector('[data-recipe-rule-editor]'); // CHANGE
            const controller = await api.editRule(garden, container, rule, { methodIds: draft.methodIds.slice(), isCurrent: () => !disposed && version === ruleGeneration, onSave: async value => { if (index == null) draft.template.rules.push(value); else draft.template.rules[index] = value; ruleEditor = null; await renderEditor(); }, onCancel: () => { ruleEditor = null; renderEditor().catch(showError); }, onError: showError }); if (!disposed && version === ruleGeneration) ruleEditor = controller; refreshActions(); // CHANGE
        } // CHANGE
        async function duplicate() { assertCurrent(); if (busy || editorLoading || !selected || selected.source.garden !== garden || !api.access(garden).create) { refreshActions(); return; } prefillNewRecipe = false; draft = clone(selected.recipe); delete draft.id; draft.name += ' — copy'; selected = null; baseline = 'null'; savedDraft = 'null'; resetMethodDrafts(); await renderEditor(); renderList(); } // CHANGE
        async function save() {
            const learning = graph.__trellisQuickstart?.captureTask?.('recipe-saved'); // NEW // CHANGE
            if (copyReview) return saveCopy(); // CHANGE
            if (!editable() || editorLoading || compatibilityFailed || draft.methodIds.some(id => methodReports.get(id)?.compatible === false)) return false; // CHANGE
            let success = false; await working(async () => { // CHANGE
                if (ruleEditor?.dirty() && !await ruleEditor.save()) return; // CHANGE
                draft.name = draft.name.trim(); const stages = new Map(choices.growthStages.map(option => [option.value, option.label])); draft.growthStageLabels = draft.growthStageKeys.map(key => stages.get(key) || key); // CHANGE
                const saved = await api.save(garden, clone(draft), baseline); if (disposed) return; savedRecipeIds.add(saved.id); refreshSources(); refreshFilters(); const source = sources.find(source => source.garden === garden); await selectRecipe({ source, recipe: saved }); feedback.textContent = 'Recipe saved.'; graph.__trellisQuickstart?.completeTask?.(learning); success = true; // CHANGE
            }); return success; // CHANGE
        } // CHANGE
        async function deleteRecipe() { // CHANGE
            if (!selected || !api.access(garden).replace) return; if (dirty()) { showError(new Error('Save or discard your edits before deleting this recipe.')); return; } // CHANGE
            const entry = selected, expected = baseline; // NEW: confirmation belongs to the reviewed recipe version.
            prompt.replaceChildren(); prompt.hidden = false; prompt.dataset.recipeDelete = entry.recipe.id; prompt.className = 'tr-prompt'; prompt.setAttribute('role', 'alertdialog'); prompt.setAttribute('aria-label', 'Delete task recipe'); node('div', 'Delete “' + entry.recipe.name + '”? Existing plantings and tasks will stay unchanged.', prompt); // CHANGE
            const confirm = button('Delete recipe', async () => { if (selected !== entry || baseline !== expected || !prompt.contains(confirm)) return; await working(async () => { await api.remove(garden, entry.recipe.id, expected); prompt.hidden = true; prompt.replaceChildren(); selected = null; draft = null; refreshSources(); refreshFilters(); renderList(); renderEmpty(); }); }, prompt, 'danger', "Delete this recipe from the current garden."); button('Cancel', () => { prompt.hidden = true; prompt.replaceChildren(); }, prompt, 'close'); // CHANGE: retired callbacks cannot delete a replacement selection. // CHANGE: P2 tooltip scope and prerequisites.
        } // CHANGE
        /** Copy review makes foreign identity adoption explicit before any definition is written. */ // CHANGE
        async function beginCopy() { // CHANGE
            const entry = selected; if (!selected.source.external && fingerprint(api.read(selected.source.garden).find(recipe => recipe.id === selected.recipe.id)) !== baseline) throw new Error('The source recipe changed. Select it again before copying.'); // CHANGE
            const plan = await api.copyPlan(entry.source.garden || entry.source.source, garden, entry.recipe.id), sourceGarden = entry.source.garden || entry.source.source; if (disposed || selected !== entry) return; copyReview = { plan, sourceGarden, mappings: {}, name: selected.recipe.name }; content.replaceChildren(); node('h3', 'Import recipe to this garden', content); node('p', 'Reuse shared definitions. Match other definitions to this garden or approve importing them.', content, 'tr-muted'); // CHANGE
            const name = input('Copied recipe name'); name.value = selected.recipe.name; field('Recipe name', name, content); const mappings = copyReview.mappings; name.addEventListener('input', () => { copyReview.name = name.value; }); // CHANGE
            plan.dependencies.forEach(dependency => { // CHANGE
                if (dependency.shared) { node('p', dependency.label + ' · shared definition', content, 'tr-muted'); return; } // CHANGE
                const canImport = api.canImport(garden); const choice = select('Copy definition: ' + dependency.label, null, [{ value: canImport ? '' : '__choose__', label: canImport ? 'Import as a new definition' : 'Choose a match (owner required to import)' }, ...dependency.choices], canImport ? '' : '__choose__'); if (!canImport) mappings[dependency.entityId] = '__choose__'; field(dependency.label + ' (' + dependency.kind.replace('table:', '') + ')', choice, content); choice.addEventListener('change', () => { mappings[dependency.entityId] = choice.value; }); // CHANGE
            }); // CHANGE
            const actions = node('div', null, content, 'tr-inline'); button('Import recipe', () => saveCopy(), actions, 'add', "Import the reviewed independent recipe copy into this garden."); button('Cancel', () => { copyReview = null; renderEditor().catch(showError); }, actions, 'close'); refreshActions(); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        } // CHANGE
        async function saveCopy() {
            const learning = graph.__trellisQuickstart?.captureTask?.('recipe-saved'); // NEW // CHANGE
            let success = false; await working(async () => { // CHANGE
                const { sourceGarden, plan, mappings, name } = copyReview; const recipe = await api.copy(sourceGarden, garden, plan, clone(mappings), name); // CHANGE
                if (!disposed) graph.__trellisQuickstart?.completeTask?.(learning); // NEW // CHANGE
                if (disposed) return; tab = 'current'; copyReview = null; refreshSources(); refreshFilters(); await selectRecipe({ source: sources.find(source => source.garden === garden), recipe }); renderList(); savedRecipeIds.add(recipe.id); importedRecipeIds.add(recipe.id); feedback.textContent = 'Recipe imported.'; success = true; // CHANGE
            }); return success; // CHANGE
        } // CHANGE
        function historyChanged() { // CHANGE
            if (disposed || busy) return; refreshSources(); refreshFilters(); renderList(); // CHANGE
            if (selected && !dirty() && !copyReview) { const source = sources.find(source => sourceKey(source) === sourceKey(selected.source)), recipe = source?.recipes.find(recipe => recipe.id === selected.recipe.id); if (recipe) selectRecipe({ source, recipe }).catch(showError); else { selected = null; draft = null; renderEmpty(); } } // CHANGE
            else if (dirty()) feedback.textContent = 'Garden history changed. Your draft is retained; saving will check for conflicting changes.'; refreshActions(); // CHANGE // CHANGE
        } // CHANGE
        function keydown(event) { if (ui.dialog !== dialog) return; if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); requestClose().catch(showError); } } // CHANGE
        /** Report only imported copies still present after deletion or Undo; stale gardens must still close cleanly. */ // CHANGE
        function cleanup() { // CHANGE
            if (disposed) return; disposed = true; generation++; ruleGeneration++; importGeneration++; // CHANGE
            root.removeEventListener('trellisReferencesChanged', historyChanged); root.removeEventListener('trellisTaskRecipesChanged', historyChanged); root.removeEventListener('trellisUsersStoreChanged', historyChanged); model.removeListener?.(historyChanged); document.removeEventListener('keydown', keydown, true); pendingTransition?.(false); // CHANGE
            let surviving = new Set(); try { surviving = new Set(api.read(garden).map(recipe => recipe.id)); } catch (_) { /* A removed garden cannot contribute selectable imports. */ } // CHANGE
            resolveClosed({ savedRecipeIds: [...savedRecipeIds], importedRecipeIds: [...importedRecipeIds].filter(id => surviving.has(id)) }); if (opener?.isConnected) opener.focus(); // CHANGE
        } // CHANGE
        search.addEventListener('input', renderList); cropFilter.addEventListener('change', renderList); methodFilter.addEventListener('change', renderList); stageFilter.addEventListener('change', renderList); panel.addEventListener('input', refreshActions); panel.addEventListener('change', refreshActions); // CHANGE
        let allowClose = false, dialog; // CHANGE
        ui.showDialog(panel, Math.min(1260, Math.max(650, (root.innerWidth || 1400) - 80)), Math.min(800, Math.max(480, (root.innerHeight || 900) - 100)), true, false, cleanup, false, false, { width: 500, height: 400 }, true); dialog = ui.dialog; // CHANGE
        if (!options.setup) ui.editor?.graph?.__trellisReferences?.attachEditor?.(sidebar, garden); // CHANGE: legacy recipe drafts remain recoverable in the existing scrollable editor.
        if (dialog?.close) { const originalClose = dialog.close; dialog.close = function () { if (!allowClose) { requestClose().catch(showError); return false; } return originalClose.apply(this, arguments); }; } // CHANGE
        if (dialog?.container) dialog.container.classList.add('trellis-surfaces'); // CHANGE
        root.addEventListener('trellisReferencesChanged', historyChanged); root.addEventListener('trellisTaskRecipesChanged', historyChanged); root.addEventListener('trellisUsersStoreChanged', historyChanged); model.addListener?.(root.mxEvent?.CHANGE || 'change', historyChanged); document.addEventListener('keydown', keydown, true); // CHANGE
        try { // CHANGE
            refreshSources(); refreshFilters(); renderList(); // CHANGE
            const source = sources.find(source => cellId(source.garden) === (options.sourceGardenId || cellId(garden))), recipe = source?.recipes.find(recipe => recipe.id === options.recipeId); // CHANGE
            if (recipe) { tab = source.garden === garden ? 'current' : 'other'; await selectRecipe({ source, recipe }); } else renderEmpty(); if (tab === 'other') await loadImportSources(); search.focus(); // CHANGE
        } catch (error) { showError(error); } // CHANGE
        return closed; // CHANGE
        function cellId(cell) { return String(cell.id || cell.getId?.() || ''); } // CHANGE
    } // CHANGE
    root.TrellisTaskRecipes = Object.freeze({ open }); // CHANGE
})(window); // CHANGE
