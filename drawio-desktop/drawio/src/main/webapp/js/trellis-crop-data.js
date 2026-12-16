/** Dialog-only crop staging, sequential batch orchestration and structured bundle review. */ // NEW
(function (root) {
    'use strict';
    const C = root.TrellisCropDataCore, contract = root.TrellisCropContract;

    /** The adapter owns existing form mechanics; this controller owns only generation state. */
    function installEditor({ ui, container, form, context, adapter, saveButton, button, showError, clearError = () => {} }) { // CHANGE
        const bridge = root.trellisCropData;
        if (!bridge || !context?.definitionEditor || !C) return null;
        let generationLoading = null; let hostSaveTitle = saveButton.title, generatedSaveTitle; // NEW: cancellation releases scheduling without waiting for a provider reply. // CHANGE: P2 tooltip scope and prerequisites.
        const doc = container.ownerDocument, node = (tag, text, parent) => { const el = doc.createElement(tag); if (text != null) el.textContent = text; parent?.appendChild(el); return el; };
        const panel = node('section'); panel.dataset.cropGeneration = 'true'; panel.className = 'trellis-crop-generation';
        const style = node('style', `.trellis-crop-generation{margin:10px 0;padding:10px;border:1px solid var(--trellis-surface-border,#D7CBBA);border-radius:6px}.trellis-crop-generation label{display:flex;gap:6px;align-items:center}.trellis-crop-generation textarea{min-height:52px}.trellis-crop-generation textarea,.trellis-crop-generation input:not([type=checkbox]){width:100%;box-sizing:border-box;min-width:0}.trellis-crop-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}.trellis-crop-review{display:grid;grid-template-columns:minmax(210px,260px) minmax(0,1fr);gap:12px}.trellis-crop-review[data-single=true]{display:block}.trellis-crop-queue{border:1px solid var(--trellis-surface-border,#D7CBBA);padding:8px;min-width:0;max-height:65vh;overflow:auto}.trellis-crop-queue-row{padding:8px 4px;border-bottom:1px solid var(--trellis-surface-border,#D7CBBA);overflow-wrap:anywhere}.trellis-crop-queue-row[aria-current=true]{background:var(--trellis-blue-soft,#eaf3ff)}.trellis-crop-extra{border:1px solid var(--trellis-surface-border,#D7CBBA);border-radius:6px;margin:8px 0;padding:8px}.trellis-crop-extra label{display:grid;grid-template-columns:minmax(120px,1fr) minmax(120px,2fr);gap:8px;margin:5px 0}.trellis-crop-extra input:not([type=checkbox]),.trellis-crop-extra textarea,.trellis-crop-extra select{width:100%;box-sizing:border-box;min-width:0}.trellis-crop-extra fieldset{min-width:0;margin:8px 0;border:1px solid var(--trellis-surface-border,#D7CBBA)}.trellis-crop-before{color:var(--trellis-surface-muted,#6B6054);font-size:12px;overflow-wrap:anywhere}[data-crop-generated=true]{box-shadow:inset 3px 0 var(--trellis-blue,#2563eb)}@media(max-width:700px){.trellis-crop-review{grid-template-columns:minmax(0,1fr)}.trellis-crop-queue{max-height:240px}.trellis-crop-extra label{grid-template-columns:minmax(0,1fr)}}`, panel);
        node('strong', 'Crop data generator', panel);
        node('p', 'Generate data, review editable results, then save. Estimates need review; linked pages are not fetched.', panel);
        const controls = node('div', null, panel); controls.className = 'trellis-crop-controls';
        let mode = 'single', entries = [], selected = null, single = null, busy = false, saving = false, disposed = false, stale = false, requestId = null, epoch = 0, identitySession, keyNotice = null; // CHANGE
        const comparisons = new Map(); let singleForm = adapter.capture(); // CHANGE: switching modes retains the current manual crop form.
        const tabSingle = button('Single crop', () => changeMode('single'), 'open'), tabBatch = button('Batch', () => changeMode('batch'), 'open'); controls.append(tabSingle, tabBatch);
        tabSingle.setAttribute('aria-pressed', 'true'); tabBatch.setAttribute('aria-pressed', 'false');
        const batchSetup = node('details', null, panel); batchSetup.hidden = true; batchSetup.open = true; const batchSummary = node('summary', 'Crop request and list', batchSetup); // CHANGE: completed batches keep the review area close to their controls.
        const request = input(batchSetup, 'Describe a batch (optional)', 'textarea');
        const suggest = button('Suggest crop list', async () => {
            await perform('suggest', { request: request.value, notes: notes.value }, result => { names.value = result.crops.join('\n'); status.textContent = 'Review the crop list, then generate. Existing crops will be excluded.'; });
        }, 'open'); batchSetup.appendChild(suggest);
        const names = input(batchSetup, 'Crop list — one name per line', 'textarea');
        const reviewList = button('Review crop list', async () => { try { await prepareList(); renderQueue(); if (entries.length) await select(entries[0]); } catch (error) { showError(error.message); } }, 'open'); batchSetup.appendChild(reviewList); // NEW: per-crop notes can be edited before any generation calls.
        const evidence = node('details', null, panel); node('summary', 'Sources and notes (optional)', evidence); evidence.className = 'trellis-crop-evidence'; // NEW
        const sources = input(evidence, 'Shared sources (optional, one per line)', 'textarea'); // CHANGE
        const notes = input(evidence, 'Shared notes (optional)', 'textarea'); // CHANGE
        const templateLabel = node('label', null, panel), templates = node('input', null, templateLabel); templates.type = 'checkbox'; templateLabel.appendChild(doc.createTextNode('Include task templates'));
        const artLabel = node('label', null, panel), illustrations = node('input', null, artLabel);
        illustrations.type = 'checkbox';
        artLabel.appendChild(doc.createTextNode('Generate crop illustrations'));
        const cost = node('small', 'Additional API charges apply for each crop and retry. Updates keep existing images unless you enable generation.', panel);
        let artMode = null;
        const actions = node('div', null, panel); actions.className = 'trellis-crop-controls';
        const generate = button('Generate crop data', generateAll, 'add'), cancel = button('Cancel generation', () => { stop(); status.textContent = 'Generation cancelled. Completed results remain available; nothing has been saved.'; renderQueue(); }, 'close'); actions.append(generate, cancel);
        const status = node('p', '', panel); status.setAttribute('role', 'status'); status.style.whiteSpace = 'pre-line';
        container.insertBefore(panel, form);
        const review = node('div'); review.className = 'trellis-crop-review'; review.dataset.single = 'true'; container.insertBefore(review, form);
        const queue = node('aside', null, review); queue.className = 'trellis-crop-queue'; queue.hidden = true; node('strong', 'Batch results — new crops only', queue);
        const search = input(queue, 'Search crops', 'input'), rows = node('div', null, queue);
        const retry = button('Retry failed', () => generateAll(true), 'open'); queue.appendChild(retry);
        review.appendChild(form);
        const extras = node('div', null, form); extras.dataset.cropBundleReview = 'true';
        const footer = saveButton.parentElement; footer?.classList.add('trellis-crop-footer'); // NEW: Save stays visible while reviewing a long bundle.
        node('style', `.trellis-crop-generation>strong{display:block;font-size:16px}.trellis-crop-generation details{margin:8px 0}.trellis-crop-generation summary{cursor:pointer;font-weight:600}.trellis-crop-generation details>label{display:grid;grid-template-columns:160px minmax(0,1fr);gap:8px;margin:6px 0}.trellis-crop-generation textarea{font:inherit;min-height:40px}.trellis-crop-generation button:disabled{opacity:.5}.trellis-crop-controls button[aria-pressed=true]{font-weight:700;box-shadow:inset 0 -2px var(--trellis-blue,#2563eb)}.trellis-crop-queue>strong{display:block;margin-bottom:8px}.trellis-crop-queue>label{display:flex;flex-direction:column;gap:4px;margin-bottom:8px}.trellis-crop-queue>label input{width:100%;box-sizing:border-box}.trellis-crop-footer{position:sticky;bottom:0;z-index:3;background:var(--trellis-surface-base,#FFFDFA);border-top:1px solid var(--trellis-surface-border,#D7CBBA);padding:10px 0}.trellis-crop-comparison{display:flex;flex:1 1 0;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;max-width:100%}.trellis-crop-comparison>.trellis-crop-before{flex:0 1 auto;min-width:5ch;max-width:100%;overflow-wrap:break-word}@media(max-width:700px){.trellis-crop-generation details>label{grid-template-columns:minmax(0,1fr)}}`, panel); // NEW

        function input(parent, label, tag = 'input') {
            const wrap = node('label', label, parent), el = node(tag, null, wrap); el.setAttribute('aria-label', label); if (tag === 'textarea') el.rows = 2; return el;
        }
        function guard() { if (disposed || stale || !container.isConnected) throw new Error('Reopen the crop editor before generating or saving.'); context.guard(); adapter.guard?.(); }
        function active() { return mode === 'batch' ? selected : single; }
        function saveActive() { const entry = active(); if (entry?.bundle && !entry.saved) adapter.capture(entry.bundle); }
        function clearComparisons() { // CHANGE
            for (const [field, value] of comparisons) { // NEW
                value.wrapper.replaceWith(field); field.removeEventListener('input', value.refresh); // NEW
                for (const [key, style] of Object.entries(value.styles)) field.style[key] = style; // NEW
                field.title = value.title; delete field.dataset.cropGenerated; // NEW
                if (value.description === null) field.removeAttribute('aria-describedby'); else field.setAttribute('aria-describedby', value.description); // NEW
            } comparisons.clear(); // NEW
        } // NEW
        function compare(before) {
            clearComparisons();
            for (const field of adapter.fields()) {
                const previous = before.get(field), current = field.type === 'checkbox' ? String(field.checked) : field.value;
                if (previous == null || previous === current) continue;
                const wrapper = node('span'), label = node('span', `${previous || '(blank)'} → `); wrapper.className = 'trellis-crop-comparison'; label.className = 'trellis-crop-before'; // CHANGE
                const styles = Object.fromEntries(['width', 'minWidth', 'flex', 'boxShadow'].map(key => [key, field.style[key]])), title = field.title, description = field.getAttribute('aria-describedby'); // CHANGE
                label.id = 'crop-before-' + root.crypto.randomUUID(); field.setAttribute('aria-describedby', [description, label.id].filter(Boolean).join(' ')); // NEW
                field.replaceWith(wrapper); wrapper.append(label, field); field.style.width = '0'; field.style.minWidth = '0'; field.style.flex = '1 1 80px'; // NEW
                const refresh = () => { const changed = (field.type === 'checkbox' ? String(field.checked) : field.value) !== previous; label.hidden = !changed; if (changed) field.dataset.cropGenerated = 'true'; else delete field.dataset.cropGenerated; field.title = changed ? `Before generation: ${previous || '(blank)'}. Editable before saving.` : title; }; // NEW
                comparisons.set(field, { label, wrapper, styles, title, description, refresh }); field.addEventListener('input', refresh); refresh(); // CHANGE
            }
        }
        function syncMode() {
            const artKey = mode === 'batch' ? mode : String(adapter.plantId() || 'new');
            if (artKey !== artMode) {
                illustrations.checked = mode === 'batch' || !adapter.plantId();
                artMode = artKey;
            }
        }
        function enable() {
            const generationBlocked = busy || saving || stale || !!keyNotice && !keyNotice.canGenerate(); const generationReason = stale ? 'Reopen the crop editor because its profile or editing authority changed.' : saving ? 'Wait for the crop save to finish.' : busy ? 'Wait for the current crop generation to finish.' : keyNotice && !keyNotice.canGenerate() ? 'Set up the required API key before generating crop data.' : ''; generate.title = generationReason || 'Generate reviewable crop data; results are not saved until you save them.'; cancel.title = saving ? 'Wait for the crop save to finish.' : !busy ? 'There is no crop generation to cancel.' : 'Stop generation; completed results remain available and nothing is saved.'; retry.title = generationReason || (!entries.some(entry => entry.error && !entry.exists) ? 'There are no failed crops to retry.' : 'Retry only the failed crops.'); // NEW: manual editing, list review and saving do not depend on credentials. // CHANGE: P2 tooltip scope and prerequisites.
            generate.disabled = suggest.disabled = generationBlocked; retry.disabled = generationBlocked || !entries.some(entry => entry.error && !entry.exists); // CHANGE
            for (const control of review.querySelectorAll('[data-crop-generation-action]')) control.disabled = generationBlocked; // NEW
            reviewList.disabled = busy || saving || stale; // NEW
            cancel.disabled = !busy || saving; tabSingle.disabled = tabBatch.disabled = busy || saving || stale;
            syncMode();
            artLabel.hidden = cost.hidden = !bridge.illustrate;
            for (const el of [request, names, sources, notes, templates, illustrations]) el.disabled = busy || saving || stale;
            for (const el of extras.querySelectorAll('[data-crop-request-input]')) el.disabled = busy || saving || stale; // NEW: generation uses a stable reviewed request.
            adapter.lockSelectors(mode === 'batch' || busy || saving || stale);
            adapter.lockFields?.(mode === 'single' && busy || saving || stale); // NEW
            adapter.showForm?.(mode === 'single' || !!selected?.bundle); // NEW: waiting queue entries must not show another crop's form.
            saveButton.disabled = busy || saving || stale; if (saveButton.title !== generatedSaveTitle) hostSaveTitle = saveButton.title; generatedSaveTitle = stale ? 'Reopen the crop editor because its profile or editing authority changed.' : saving ? 'Wait for the crop save to finish.' : busy ? 'Wait for crop generation to finish before saving.' : mode === 'batch' ? 'Save the selected generated crops to the local database.' : hostSaveTitle || 'Save this plant or variety record to the local database.'; saveButton.title = generatedSaveTitle; // CHANGE: P2 tooltip scope and prerequisites.
            if (mode === 'batch') saveButton.textContent = `Save selected (${entries.filter(entry => entry.checked && entry.bundle && !entry.saved && !entry.exists).length})`;
            else if (single?.bundle) saveButton.textContent = 'Save plant';
            generate.textContent = mode === 'batch' ? 'Generate crops' : adapter.plantId() ? 'Update crop data' : 'Generate crop data';
        }
        function stop() { void generationLoading?.finish(); generationLoading = null; epoch++; if (requestId) bridge.cancel({ requestId }).catch(() => {}); requestId = null; busy = false; enable(); } // CHANGE: user cancellation ends the scheduling lease before any late provider reply.
        /** Versioned responses cannot overwrite a different crop, login, or cancelled request. */
        async function perform(method, payload, apply) {
            const loadingScope = root.TrellisLoading?.begin('crop-generation', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            if (keyNotice && !keyNotice.canGenerate()) return; // NEW
            stop(); generationLoading = loadingScope; guard(); clearError(); const version = epoch; busy = true; requestId = root.crypto.randomUUID(); enable(); // CHANGE
            try { const value = await bridge[method]({ ...payload, requestId }); if (version !== epoch) return; guard(); await apply(value); }
            catch (error) { if (version === epoch && !disposed) { status.textContent = error.message; showError(error.message); } }
            finally { if (version === epoch) { busy = false; requestId = null; enable(); } }
            } finally { if (generationLoading === loadingScope) generationLoading = null; if (loadingScope) await loadingScope.finish().catch(() => {}); } // CHANGE
        }
        async function changeMode(next) {
            try {
                saveActive(); if (mode === 'single') singleForm = adapter.capture(); clearComparisons(); mode = next; batchSetup.hidden = queue.hidden = next !== 'batch'; review.dataset.single = String(next === 'single'); // CHANGE
                tabSingle.setAttribute('aria-pressed', String(next === 'single')); tabBatch.setAttribute('aria-pressed', String(next === 'batch'));
                if (next === 'single') { await adapter.apply(single?.bundle || null, singleForm); renderExtras(single); } // CHANGE
                else { if (selected?.bundle) await adapter.apply(selected.bundle); renderExtras(selected); renderQueue(); } // CHANGE: returning to a batch preserves its active edited result.
                enable();
            } catch (error) { showError(error.message); }
        }
        /** Editable queue metadata is separate from the reviewed, generated crop bundle. */
        function renderQueue() {
            rows.replaceChildren();
            for (const entry of entries.filter(entry => C.nameKey(entry.name).includes(C.nameKey(search.value)))) {
                const row = node('div', null, rows); row.className = 'trellis-crop-queue-row'; row.setAttribute('aria-current', String(entry === selected));
                const label = node('label', null, row), check = node('input', null, label); check.type = 'checkbox'; check.checked = !!entry.checked; check.disabled = !!entry.exists || !!entry.saved || saving;
                check.setAttribute('aria-label', `Select ${entry.name}`); check.addEventListener('change', () => { entry.checked = check.checked; enable(); });
                const open = button(entry.name, () => select(entry), 'open'); label.appendChild(open);
                const state = entry.saved ? 'Saved' : entry.exists ? 'Already exists — use single crop to update' : entry.running ? 'Generating…' : entry.error ? `Failed: ${entry.error}` : entry.bundle ? entry.bundle.warnings.length ? 'Ready · warnings' : 'Ready' : 'Waiting';
                node('div', state, row);
                if (entry.error && !busy && !entry.exists) { const again = button('Retry', () => runEntries([entry]), 'open'); again.dataset.cropGenerationAction = 'true'; row.appendChild(again); } // CHANGE
            }
            enable();
        }
        async function select(entry) {
            try { saveActive(); clearComparisons(); selected = entry; if (entry.bundle) await adapter.apply(entry.bundle); renderExtras(entry); renderQueue(); }
            catch (error) { showError(error.message); }
        }
        search.addEventListener('input', renderQueue);
        function details(title) { const el = node('details', null, extras); el.className = 'trellis-crop-extra'; node('summary', title, el); return el; }
        /** Plain structured fields keep generated extras editable without asking users to edit JSON. */
        function fields(parent, object, keys = Object.keys(object), definitions = {}, baseline = {}) {
            for (const key of keys) {
                const value = object[key]; if (value && typeof value === 'object') continue;
                const def = definitions[key] || {}, type = [].concat(def.type || []), nullable = type.includes('null') || value === null;
                const isNumber = typeof value === 'number' || type.includes('number') || type.includes('integer');
                const isBool = typeof value === 'boolean';
                const el = input(parent, key.replaceAll('_', ' '), def.enum ? 'select' : typeof value === 'string' && value.length > 100 ? 'textarea' : 'input');
                if (def.enum) for (const option of def.enum) { const item = node('option', option === null ? '(none)' : String(option), el); item.value = option === null ? '' : String(option); }
                else if (el.tagName === 'INPUT') el.type = isNumber ? 'number' : isBool ? 'checkbox' : 'text'; // CHANGE: textarea.type is read-only in Chromium.
                if (isNumber) el.step = type.includes('integer') ? '1' : 'any';
                if (isBool) el.checked = value; else el.value = value ?? '';
                if (Object.hasOwn(baseline, key) && baseline[key] !== value) { const prior = node('span', `Before: ${baseline[key] ?? '(blank)'}`, el.parentElement); prior.className = 'trellis-crop-before'; el.dataset.cropGenerated = 'true'; }
                el.addEventListener('input', () => { if (el.value === '' && def.omitWhenBlank) delete object[key]; else object[key] = isBool ? el.checked : isNumber ? el.value === '' && nullable ? null : el.value === '' ? NaN : Number(el.value) : el.value === '' && nullable ? null : el.value; }); // CHANGE
            }
        }
        function renderExtras(entry) {
            extras.replaceChildren();
            if (!entry) return;
            const meta = details(`${entry.name} — sources and notes`); meta.open = !entry.bundle;
            const ownSources = input(meta, 'Sources for this crop (one per line)', 'textarea'); ownSources.value = entry.sources.join('\n');
            ownSources.dataset.cropRequestInput = 'true'; // NEW
            ownSources.addEventListener('input', () => { entry.sources = ownSources.value.split('\n').map(value => value.trim()).filter(Boolean); });
            const ownNotes = input(meta, 'Notes for this crop', 'textarea'); ownNotes.value = entry.notes; ownNotes.addEventListener('input', () => { entry.notes = ownNotes.value; });
            ownNotes.dataset.cropRequestInput = 'true'; // NEW
            if (!entry.bundle) { node('p', entry.exists ? 'This crop already exists; batches only add new crops.' : 'Generate this entry to review its crop data.', meta); return; }
            const bundle = entry.bundle;
            if (entry.saved) { node('p', 'Saved to the garden reference draft.', meta); return; }
            if (bridge.illustrate) {
                const review = details('Crop illustrations');
                review.open = !!entry.images || !!entry.artError;
                if (entry.artError) node('p', entry.artError, review);
                node('small', 'Each generation or retry uses a paid image request.', review);
                const row = node('div', null, review);
                row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin:8px 0';
                const retry = (parent, title, role) => {
                    const control = button(title, () => retryArt(entry, role), 'open');
                    control.dataset.cropGenerationAction = 'true'; parent.appendChild(control);
                };
                if (entry.images) for (const role of root.TrellisCropArt.roles) {
                    const block = node('div', null, row), img = node('img', null, block);
                    img.width = img.height = 76; img.alt = role; img.style.display = 'block'; img.src = entry.images[role];
                    retry(block, 'Retry ' + role, role);
                }
                retry(review, entry.images ? 'Regenerate set' : 'Generate illustrations');
                if (entry.images) {
                    const discard = button('Discard new artwork', () => { delete entry.images; delete entry.artwork; renderExtras(entry); enable(); }, 'close');
                    discard.dataset.cropGenerationAction = 'true'; review.appendChild(discard);
                }
            }
            const warnings = details(`Sources and estimates${bundle.warnings.length ? ` — ${bundle.warnings.length} warnings` : ''}`);
            for (const message of bundle.warnings) node('p', message, warnings);
            node('p', `Generated ${bundle.provenance.generatedAt}. Estimated crop values; source links were not fetched.`, warnings);
            for (const source of bundle.crop.provenance.field_sources) node('p', `${source.field}: ${source.source}`, warnings);
            const additional = details('Additional crop fields');
            fields(additional, bundle.crop.row, Object.keys(bundle.crop.row).filter(key => !adapter.boundKeys.includes(key)), contract.plantSchema.properties.row.properties, entry.original?.row);
            if (entry.original) { // NEW: related records absent from the main form still expose their pre-generation values.
                const before = details('Before generation — related records'); // NEW
                for (const [title, records] of [['Maturity profiles', entry.original.profiles], ['Growing stages', entry.original.stages], ['Nutrition mappings', entry.original.mappings], ['Nutrition values', entry.original.values], ['Task templates', entry.original.templates]]) { // NEW
                    const group = node('fieldset', null, before); node('legend', title, group); // NEW
                    for (const record of records || []) { // NEW
                        const item = node('details', null, group); node('summary', record.variety_name || record.stage_label || record.nutrient_key || record.method_id || record.food_form || title, item); // NEW
                        const readable = value => { for (const [key, content] of Object.entries(value || {})) { if (content && typeof content === 'object') { node('strong', key, item); if (Array.isArray(content)) content.forEach(readable); else readable(content); } else node('p', `${key}: ${content ?? '(blank)'}`, item); } }; readable(record); // NEW
                    } // NEW
                } // NEW
            } // NEW
            const profiles = details(`Maturity profiles — ${bundle.profiles.length}`);
            for (const profile of bundle.profiles) { // CHANGE
                const group = node('fieldset', null, profiles); node('legend', profile.variety_name, group); // NEW
                fields(group, profile, ['variety_name', 'maturity_class'], { maturity_class: { enum: contract.profiles.map(item => item.maturity_class) } }); // NEW
                node('p', 'Blank timing overrides inherit the base crop.', group); // NEW
                fields(group, profile.overrides, ['days_maturity', 'gdd_to_maturity'], { days_maturity: { type: ['integer', 'null'], omitWhenBlank: true }, gdd_to_maturity: { type: ['number', 'null'], omitWhenBlank: true } }); // NEW
            } // NEW
            const nutrition = details(bundle.nutrition ? 'Nutrition — editable per 100 g' : 'Nutrition — unavailable');
            if (bundle.nutrition) {
                fields(nutrition, bundle.nutrition.mapping, undefined, { fdc_id: { type: ['integer', 'null'] }, match_confidence: { enum: ['low', 'medium', 'high', 'reviewed'] }, match_status: { enum: ['pending', 'reviewed', 'missing'] } }); // CHANGE
                for (const value of bundle.nutrition.values) { const group = node('fieldset', null, nutrition); node('legend', contract.nutrients.find(item => item.nutrient_key === value.nutrient_key)?.nutrient_name || value.nutrient_key, group); fields(group, value, ['amount_per_100g', 'source_fdc_id'], { source_fdc_id: { type: ['integer', 'null'] } }); }
            }
            const retryNutrition = button('Retry nutrition', () => retryExtra(entry, 'nutrition'), 'open'); retryNutrition.dataset.cropGenerationAction = 'true'; nutrition.appendChild(retryNutrition); // CHANGE
            const task = details(bundle.templates.length ? `Task templates — ${bundle.templates.length}` : 'Task templates — not requested');
            for (const item of bundle.templates) for (const rule of item.template.rules) {
                const group = node('fieldset', null, task); node('legend', `${item.method_id}: ${rule.title}`, group); // CHANGE
                if (!Object.hasOwn(rule, 'instructions')) rule.instructions = ''; // NEW: deterministic schedules still expose an editable guidance field.
                fields(group, rule, Object.keys(rule).filter(key => key !== 'id' && key !== 'instructionProvenance'), contract.templateSchema.properties.rules.items.properties); // CHANGE
                const original = rule.instructions; group.addEventListener('input', () => { if (rule.instructions !== original) rule.instructionProvenance = { ...(rule.instructionProvenance || {}), status: 'customized' }; }); // NEW
            }
            const retryInstructions = button('Generate / retry task instructions', () => retryExtra(entry, 'templates'), 'open'); retryInstructions.dataset.cropGenerationAction = 'true'; task.appendChild(retryInstructions); // CHANGE
        }
        function entry(name, plantId = null, baseline = null) { return { name, plantId, baseline, sources: [], notes: '', checked: true, bundle: null }; }
        async function prepareList() {
            const loadingScope = root.TrellisLoading?.begin('crop-generation', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            guard(); saveActive(); // NEW
            const existing = new Set((await adapter.listPlants()).map(row => C.nameKey(row.plant_name))), old = new Map(entries.map(item => [C.nameKey(item.name), item])); // NEW
            entries = [...new Map(names.value.split('\n').map(value => value.trim()).filter(Boolean).map(value => [C.nameKey(value), value])).entries()].map(([key, name]) => { // NEW
                const item = old.get(key) || entry(name); item.exists = existing.has(key); if (item.exists) item.checked = false; return item; // NEW
            }); // NEW
            if (selected && !entries.includes(selected)) selected = null; // NEW
            batchSummary.textContent = `Crop list — ${entries.length} crops (edit)`; // NEW
            } finally { if (generationLoading === loadingScope) generationLoading = null; if (loadingScope) await loadingScope.finish().catch(() => {}); } // CHANGE
        } // NEW
        async function generateAll(retryOnly = false) {
            if (keyNotice && !keyNotice.canGenerate()) return; // NEW
            try {
                guard(); if (adapter.isVariety()) throw new Error('Select the base plant before generating crop data.'); saveActive();
                if (mode === 'single') {
                    const name = adapter.name().trim(); if (!name) throw new Error('Enter a plant name first.');
                    single ||= entry(name, adapter.plantId(), adapter.baseline()); single.name = name; // CHANGE
                    if (!single.original) single.original = await adapter.original?.(); // NEW: related-record comparisons use the captured pre-generation data.
                    await runEntries([single]); return;
                }
                if (!retryOnly) await prepareList(); // CHANGE
                if (!entries.length) throw new Error('Review or enter a crop list first.');
                batchSetup.open = false; // NEW: queue and editable results become the primary view after list review.
                renderQueue(); await runEntries(entries.filter(item => !item.exists && !item.saved && (retryOnly ? item.error : !item.bundle)));
            } catch (error) { showError(error.message); }
        }
        async function runEntries(targets) {
            const loadingScope = root.TrellisLoading?.begin('crop-generation', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            if (busy || saving || keyNotice && !keyNotice.canGenerate()) return; // CHANGE
            try {
                guard(); saveActive(); clearError(); stop(); generationLoading = loadingScope; const version = epoch; busy = true; enable(); // CHANGE
                for (const item of targets) {
                    if (version !== epoch || keyNotice && !keyNotice.canGenerate()) break; // CHANGE: a key removed during a batch cannot start another provider request.
                    guard(); item.running = true; item.error = ''; renderQueue(); requestId = root.crypto.randomUUID();
                    const before = new Map(adapter.fields().map(field => [field, field.type === 'checkbox' ? String(field.checked) : field.value]));
                    try {
                        const bundle = await bridge.generate({ requestId, name: item.name, sources: [...sources.value.split('\n'), ...item.sources].map(value => value.trim()).filter(Boolean), notes: [notes.value, item.notes].filter(Boolean).join('\n'), methods: adapter.methods, includeTemplates: templates.checked });
                        if (version !== epoch) break; guard(); // CHANGE
                        if (bundle.nutrition && !['NutritionNutrients', 'PlantNutritionMappings', 'PlantNutritionValues'].every(table => context.store.schema[table])) { bundle.nutrition = null; bundle.warnings.push('This catalog lacks nutrition tables. The core crop can be saved; nutrition was omitted.'); } // NEW
                        for (const template of bundle.templates) { // NEW: unavailable instruction drafts cannot erase an existing custom schedule.
                            const previous = item.original?.templates?.find(value => value.method_id === template.method_id); // NEW
                            if (template.instructionsUnavailable && previous) template.template = C.clone(previous.template); // NEW
                        } // NEW
                        item.bundle = bundle; item.checked = true;
                        delete item.images; delete item.artwork; item.artError = '';
                        if (mode === 'single') { await adapter.apply(bundle); compare(before); }
                        else if (!selected || selected === item) { selected = item; await adapter.apply(bundle); }
                        if (version !== epoch) break;
                        if (active() === item) { renderExtras(item); enable(); }
                        if (illustrations.checked && bridge.illustrate) {
                            try {
                                const src = await bridge.illustrate({ requestId, name: item.name, perennial: !!bundle.crop.row.perennial });
                                if (version !== epoch) break;
                                await acceptArt(item, src, version);
                            } catch (error) {
                                if (version !== epoch) break;
                                item.artError = 'Artwork unavailable. You can retry or save the crop without it. ' + error.message;
                                bundle.warnings.push(item.artError);
                            }
                            if (version !== epoch) break;
                            if (active() === item) renderExtras(item);
                        }
                    } catch (error) { if (version !== epoch) break; item.error = error.message; }
                    finally { item.running = false; }
                    renderQueue();
                }
                if (version === epoch) { busy = false; requestId = null; status.textContent = mode === 'single' ? single.error || 'Generated. Review highlighted values before saving.' : `${entries.filter(item => item.bundle && !item.saved).length} ready · ${entries.filter(item => item.error).length} failed · ${entries.filter(item => item.exists).length} already exist. Nothing saved yet.`; }
            } catch (error) { showError(error.message); busy = false; }
            finally { for (const item of targets) item.running = false; enable(); }
            } finally { if (generationLoading === loadingScope) generationLoading = null; if (loadingScope) await loadingScope.finish().catch(() => {}); } // CHANGE
        }
        async function acceptArt(item, src, version, role) {
            const edge = role ? 1 : 2, images = await root.TrellisCropSheet.split(src, edge, edge);
            if (version !== epoch) return;
            guard();
            item.images = role ? { ...item.images, [role]: images[0] }
                : Object.fromEntries(root.TrellisCropArt.roles.map((key, i) => [key, images[i]]));
            if (item.artError) item.bundle.warnings = item.bundle.warnings.filter(value => value !== item.artError);
            item.artError = ''; delete item.artwork;
        }
        async function retryArt(item, role) {
            if (busy || saving || stale) return;
            saveActive();
            await perform('illustrate', { name: item.bundle.crop.row.plant_name, perennial: !!item.bundle.crop.row.perennial, role }, async src => {
                const version = epoch;
                await acceptArt(item, src, version, role);
                if (version !== epoch) return;
                if (active() === item) renderExtras(item);
                renderQueue(); status.textContent = 'Review illustrations before saving.';
            });
        }
        async function retryExtra(item, step) {
            const loadingScope = root.TrellisLoading?.begin('crop-generation', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            if (busy || saving || !item.bundle || keyNotice && !keyNotice.canGenerate()) return; // CHANGE
            try { // CHANGE
                if (step === 'nutrition' && !['NutritionNutrients', 'PlantNutritionMappings', 'PlantNutritionValues'].every(table => context.store.schema[table])) throw new Error('Use a current garden catalog to add nutrition.'); // NEW
                saveActive(); await perform('generate', { name: item.bundle.crop.row.plant_name, sources: [...item.bundle.provenance.sources, ...item.sources], notes: [item.bundle.provenance.notes, item.notes].join('\n'), methods: adapter.methods, crop: item.bundle.crop, templates: item.bundle.templates, only: step, includeTemplates: step === 'templates' }, result => { // CHANGE: retries retain the reviewed crop name.
                if (step === 'nutrition') { if (result.nutrition) item.bundle.nutrition = result.nutrition; } else if (result.templates.length) item.bundle.templates = result.templates; // CHANGE: failed retries retain previous extras.
                item.bundle.warnings = [...new Set([...item.bundle.warnings.filter(message => !message.toLowerCase().includes(step === 'nutrition' ? 'nutrition' : 'instructions')), ...result.warnings])]; renderExtras(item); renderQueue(); // CHANGE
            }); } catch (error) { showError(error.message); }
            } finally { if (generationLoading === loadingScope) generationLoading = null; if (loadingScope) await loadingScope.finish().catch(() => {}); } // CHANGE
        }
        const offProgress = bridge.onProgress(value => { if (!disposed && value.requestId === requestId) status.textContent = value.message; });
        function invalidate() { if (disposed || stale) return; stale = true; keyNotice?.dispose(); stop(); status.textContent = 'Profile or editing authority changed. Reopen the crop editor.'; enable(); } // CHANGE
        function checkSession(session) { const key = session ? JSON.stringify([session.identityId, session.generation]) : null; if (key === null || identitySession !== undefined && key !== identitySession) invalidate(); identitySession = key; }
        const offIdentity = root.trellisIdentity?.onStatus?.(value => checkSession(value.session)), offLock = root.trellisIdentity?.onLocked?.(invalidate);
        root.trellisIdentity?.getSession?.().then(checkSession).catch(invalidate);
        const timer = root.setInterval(() => { if (!disposed && container.isConnected) try { context.guard(); adapter.guard?.(); } catch { invalidate(); } }, 500);
        keyNotice = ui?.actions?.get?.('trellisApiKeys') && ui.__trellisApiKeysUI?.installNotice({ container: panel, kind: 'crop', isActive: () => { guard(); return true; }, onChange: enable, focusTarget: () => generate }); // NEW
        enable();
        return {
            syncMode,
            handlesSave: () => mode === 'batch' || !!single?.bundle,
            async save() {
                guard(); if (busy || saving) throw new Error('Wait for generation or cancel it before saving.'); saveActive(); clearError(); // CHANGE
                const selectedEntries = mode === 'batch' ? entries.filter(item => item.checked && item.bundle && !item.exists && !item.saved) : [single];
                saving = true; enable();
                try {
                    for (const item of selectedEntries) {
                        if (!item.images || item.artwork) continue;
                        guard();
                        const current = root.Trellis?.sharing?.context?.();
                        try {
                            item.artwork = await root.trellisShare.storeCropArtwork({ images: item.images, diagramId: current?.diagramId, documentGeneration: current?.documentGeneration });
                        } catch (err) {
                            throw Error('Could not store artwork for ' + item.name + '. Retry saving or discard new artwork to save just the crop. ' + err.message);
                        }
                        guard();
                    }
                    const result = await C.saveBundles(context, selectedEntries, adapter.methods, guard); for (const item of selectedEntries) item.saved = true; clearComparisons(); renderExtras(active()); renderQueue(); return result; }
                finally { saving = false; enable(); }
            },
            load() { stop(); if (mode === 'single') { single = null; clearComparisons(); extras.replaceChildren(); } },
            dispose() { disposed = true; keyNotice?.dispose(); stop(); root.clearInterval(timer); offProgress?.(); offIdentity?.(); offLock?.(); clearComparisons(); } // CHANGE
        };
    }
    root.TrellisCropData = Object.freeze({ installEditor });
})(globalThis);
