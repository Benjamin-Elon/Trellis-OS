/** City generation UI and atomic saves; accepted climate is activated by the existing Settings flow. */ // NEW
(function (root) {
    'use strict';

    /** Save a reviewed city plus generated weather in one captured SQL transaction.
     * The outer handle remains open while the legacy city writer opens its own handle,
     * so draft capture occurs only after the whole transaction commits. */
    async function saveGenerated(context, row, result, saveCity) {
        context.guard();
        const schema = context.store.schema;
        for (const table of ['CityWeatherMonthly', 'CityWeatherForecastDaily']) if (!schema[table]) throw new Error('This city catalog lacks weather tables. Reopen Settings with a current catalog.');
        const bridge = context.bridge, { dbId } = await bridge.open('', { readOnly: false });
        let transaction = false;
        try {
            await bridge.exec(dbId, 'BEGIN;'); transaction = true;
            const saved = await saveCity();
            const labels = ['is_major_city', 'climate_band'].filter(key => result.city[key] != null && schema.Cities.columns.some(column => column.name === key));
            if (labels.length) await bridge.exec(dbId, `UPDATE Cities SET ${labels.map(key => key + ' = ?').join(', ')} WHERE city_id = ?;`, [...labels.map(key => result.city[key]), row.city_id]);
            const history = result.provenance.history;
            await bridge.exec(dbId, 'DELETE FROM CityWeatherMonthly WHERE city_id = ? AND provider = ? AND dataset = ? AND (weather_month < ? OR weather_month > ?);', [row.city_id, 'nasa-power', 'nasa-power-monthly', `${history.startYear}-01`, `${history.endYear}-12`]);
            if (result.forecast.length) await bridge.exec(dbId, 'DELETE FROM CityWeatherForecastDaily WHERE city_id = ? AND provider = ? AND model = ?;', [row.city_id, 'open-meteo', 'best_match']);
            for (const [table, rows] of [['CityWeatherMonthly', result.monthly], ['CityWeatherForecastDaily', result.forecast]]) {
                const keys = schema[table].pk;
                for (const value of rows) {
                    const payload = { ...value, city_id: row.city_id }, columns = schema[table].columns.map(column => column.name).filter(key => Object.hasOwn(payload, key));
                    const changes = columns.filter(key => !keys.includes(key));
                    await bridge.exec(dbId, `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT (${keys.join(',')}) DO UPDATE SET ${changes.map(key => key + '=excluded.' + key).join(',')};`, columns.map(key => payload[key]));
                }
            }
            context.setProvenance?.({ ...result.provenance, source: 'city-generator', reviewedCity: row });
            context.guard(); await bridge.exec(dbId, 'COMMIT;'); transaction = false;
            return saved;
        } catch (error) { if (transaction) await bridge.exec(dbId, 'ROLLBACK;').catch(() => {}); throw error; }
        finally { try { context.setProvenance?.({}); } catch { /* The captured scope can be invalidated while a save is pending. */ } await bridge.close(dbId); } // CHANGE
    }

    /** Mount generation beside the existing city form. A result is staged until the editor's Save action. */
    function installEditor({ ui, container, before, context, fields, read, fill, existingId, button, showError, clearError = () => {} }) { // CHANGE: the optional editor UI provides the existing API-key dialog.
        const bridge = root.trellisCityData;
        if (!bridge || !context) return null;
        let generationLoading = null; // NEW: cancellation releases scheduling without waiting for a provider reply.
        const document = container.ownerDocument, panel = document.createElement('section');
        panel.dataset.cityGeneration = 'true'; panel.style.cssText = 'padding:10px;margin:10px 0;border:1px solid var(--trellis-border,#bbb)';
        const heading = document.createElement('strong'); heading.textContent = 'City weather data'; panel.appendChild(heading);
        const help = document.createElement('p'); help.textContent = 'Find and select your city, then generate climate data. Three years emphasizes recent conditions; frost percentiles are rough estimates. Gridded weather may differ from your garden.'; panel.appendChild(help);
        const controls = document.createElement('div'); controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center'; panel.appendChild(controls);
        const yearsLabel = document.createElement('label'); yearsLabel.textContent = 'Complete history years: ';
        const years = document.createElement('select'); years.setAttribute('aria-label', 'City history years');
        for (const value of [3, 5, 10]) { const option = document.createElement('option'); option.value = value; option.textContent = value; years.appendChild(option); } yearsLabel.appendChild(years); controls.appendChild(yearsLabel);
        const matches = document.createElement('select'); matches.setAttribute('aria-label', 'Matching city locations'); matches.style.maxWidth = '100%'; matches.hidden = true;
        const status = document.createElement('p'); status.setAttribute('role', 'status'); status.style.whiteSpace = 'pre-line';
        let pending = null, selected = null, busy = false, requestId = null, version = 0, disposed = false, applying = false, stale = false, identitySession, keyNotice = null; // CHANGE
        const schemaReady = ['CityWeatherMonthly', 'CityWeatherForecastDaily'].every(table => context.store.schema[table]?.columns.some(column => column.name === (table === 'CityWeatherMonthly' ? 'weather_month' : 'forecast_date'))); // NEW
        if (!schemaReady) help.textContent = 'This catalog lacks current weather tables. City data can still be edited manually; generation requires a current catalog.'; // NEW
        const originalTitles = new Map(Object.values(fields).map(field => [field, field.title]));
        const comparisons = new Map(); // NEW: one successful update's baseline, in the form's displayed units and formats.
        /** Refresh only generation-changed fields; editing back to the baseline hides their comparison. */ // NEW
        function refreshComparison(field) { // NEW
            const comparison = comparisons.get(field); // NEW
            if (!comparison) return; // NEW
            const changed = field.value !== comparison.beforeValue; // NEW
            comparison.previous.hidden = !changed; // NEW
            if (changed) field.dataset.cityGenerated = 'true'; else delete field.dataset.cityGenerated; // NEW
            field.style.boxShadow = changed ? 'inset 3px 0 var(--trellis-blue,#2563eb)' : comparison.styles.boxShadow; // NEW
            field.title = changed ? `${originalTitles.get(field)} Before update: ${comparison.beforeValue || '(blank)'}. Current value; editable before saving.` : originalTitles.get(field); // NEW
            if (changed) field.setAttribute('aria-describedby', [comparison.describedBy, comparison.previous.id].filter(Boolean).join(' ')); // NEW
            else if (comparison.describedBy === null) field.removeAttribute('aria-describedby'); else field.setAttribute('aria-describedby', comparison.describedBy); // NEW
        } // NEW
        /** Keep the actual input intact so number validation, focus, and the monthly grid continue to work. */ // NEW
        function showComparison(field, beforeValue) { // NEW
            const wrapper = document.createElement('span'), previous = document.createElement('span'); // NEW
            wrapper.dataset.cityComparison = 'true'; // NEW
            wrapper.style.cssText = 'display:flex;flex:1 1 0;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;max-width:100%'; // NEW
            previous.id = `city-before-${root.crypto.randomUUID()}`; // NEW
            previous.textContent = `${beforeValue || '(blank)'} →`; // NEW
            previous.setAttribute('aria-label', `Before update: ${beforeValue || '(blank)'}.`); // NEW
            previous.style.cssText = 'max-width:100%;overflow-wrap:anywhere;color:var(--trellis-surface-muted,inherit)'; // NEW
            const styles = Object.fromEntries(['width', 'minWidth', 'flex', 'boxSizing', 'boxShadow'].map(key => [key, field.style[key]])); // NEW
            const onInput = () => refreshComparison(field); // NEW
            comparisons.set(field, { beforeValue, wrapper, previous, styles, describedBy: field.getAttribute('aria-describedby'), onInput }); // NEW
            field.replaceWith(wrapper); wrapper.append(previous, field); // NEW
            field.style.width = '0'; field.style.minWidth = '0'; field.style.flex = '1 1 8ch'; field.style.boxSizing = 'border-box'; // NEW
            field.addEventListener('input', onInput); refreshComparison(field); // NEW
        } // NEW
        /** Remove comparison markup and restore each input's original layout and accessible description. */ // NEW
        function clearHighlights() { // CHANGE
            for (const [field, comparison] of comparisons) { // NEW
                field.removeEventListener('input', comparison.onInput); // NEW
                comparison.wrapper.replaceWith(field); // NEW
                for (const [key, value] of Object.entries(comparison.styles)) field.style[key] = value; // NEW
                if (comparison.describedBy === null) field.removeAttribute('aria-describedby'); else field.setAttribute('aria-describedby', comparison.describedBy); // NEW
                delete field.dataset.cityGenerated; field.title = originalTitles.get(field); // NEW
            } // NEW
            comparisons.clear(); // NEW
        } // CHANGE
        function cancel() { void generationLoading?.finish(); generationLoading = null; version++; if (requestId) bridge.cancel({ requestId }).catch(() => {}); requestId = null; busy = false; enable(); } // CHANGE: user cancellation ends the scheduling lease before any late provider reply.
        function guard() { if (disposed || stale || !container.isConnected) throw new Error('Reopen City Manager before generating city data.'); context.guard(); }
        function location() { return Object.fromEntries(['city_name', 'country_name', 'country_code', 'region_name', 'region_code', 'latitude', 'longitude', 'timezone'].map(key => [key, ['latitude', 'longitude'].includes(key) ? (fields[key].value.trim() ? Number(fields[key].value) : null) : fields[key].value.trim()])); }
        function enable() {
            find.disabled = busy || stale; generate.disabled = busy || stale || !selected || !schemaReady; years.disabled = busy || stale; matches.disabled = busy || stale; stop.disabled = !busy; // CHANGE
            for (const field of Object.values(fields)) if (field !== fields.city_id) field.disabled = busy || stale;
            generate.textContent = existingId() == null ? 'Generate city data' : 'Update city data';
        }
        /** Fingerprints reject late results even if a caller programmatically changes disabled controls. */
        async function perform(method, input, apply) {
            const loadingScope = root.TrellisLoading?.begin('city-generation', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            cancel(); generationLoading = loadingScope; guard(); clearError(); busy = true; requestId = root.crypto.randomUUID(); // CHANGE
            const currentVersion = version, fingerprint = JSON.stringify(location()), id = requestId; enable();
            try {
                const result = await bridge[method]({ ...input, requestId: id });
                if (currentVersion !== version) return;
                guard(); if (JSON.stringify(location()) !== fingerprint) throw new Error('The location changed. Find the city and generate again.');
                apply(result);
            } catch (error) { if (currentVersion === version && !disposed) { status.textContent = error.message; showError(error.message); } }
            finally { if (currentVersion === version) { busy = false; requestId = null; enable(); } }
            } finally { if (generationLoading === loadingScope) generationLoading = null; if (loadingScope) await loadingScope.finish().catch(() => {}); } // CHANGE
        }
        const find = button('Find city', () => {
            if (!fields.city_name.value.trim() || !fields.country_name.value.trim()) { showError('Enter city and country; region/state is optional.'); return; }
            pending = null; selected = null; clearHighlights(); matches.replaceChildren(); matches.hidden = true; status.textContent = 'Finding matching cities…';
            perform('lookup', { city: fields.city_name.value.trim(), country: fields.country_name.value.trim(), region: fields.region_name.value.trim() === 'Unspecified' ? '' : fields.region_name.value.trim() }, result => {
                const placeholder = document.createElement('option'); placeholder.textContent = 'Choose a matching location'; placeholder.value = ''; matches.appendChild(placeholder);
                for (const [i, city] of result.locations.entries()) { const option = document.createElement('option'); option.value = String(i); option.textContent = `${city.city_name}, ${city.region_name}, ${city.country_name} (${city.latitude}, ${city.longitude}; ${city.timezone})`; matches.appendChild(option); }
                matches.hidden = !result.locations.length; matches.__locations = result.locations;
                status.textContent = result.locations.length ? 'Select the matching city before generating.' : 'No matching cities found. Check the country and optional region/state. The scheduler supports latitudes between -66.5° and 66.5°.'; // CHANGE
            }).catch(error => showError(error.message));
        }, 'open'); controls.appendChild(find);
        const generate = button('Generate city data', () => {
            if (!selected) return;
            const beforeValues = new Map(Object.values(fields).map(field => [field, field.value]));
            perform('generate', { location: selected, historyYears: Number(years.value) }, result => {
                const row = { ...read(), ...result.city }; applying = true;
                try { fill(row); } finally { applying = false; }
                pending = result; selected = location(); clearHighlights();
                for (const field of Object.values(fields)) if (beforeValues.get(field) !== field.value) showComparison(field, beforeValues.get(field)); // CHANGE: reveal the pre-update values beside the editable results.
                const history = result.provenance.history;
                const labels = result.city.climate_band ? `\nOptional benchmark labels: ${result.city.climate_band}; major city: ${result.city.is_major_city ? 'yes' : 'no'}.` : ''; // NEW
                status.textContent = `Generated ${history.startYear}–${history.endYear} history. Fetched ${result.provenance.fetchedAt}. Review highlighted values before saving.${labels}\n${result.warnings.join('\n')}`; // CHANGE
            }).catch(error => showError(error.message));
        }, 'add'); controls.appendChild(generate);
        const stop = button('Cancel generation', () => { cancel(); status.textContent = 'Generation cancelled. Saved city data is unchanged.'; }, 'close'); controls.appendChild(stop);
        panel.append(matches, status); container.insertBefore(panel, before);
        matches.addEventListener('change', () => {
            if (matches.value === '') return;
            const city = matches.__locations[Number(matches.value)]; if (!city) return;
            cancel(); pending = null; clearHighlights();
            for (const [key, value] of Object.entries(city)) if (fields[key]) fields[key].value = value;
            selected = location(); status.textContent = 'Location selected. Generate city data to populate climate fields.'; enable();
        });
        const geographyFields = ['city_name', 'country_name', 'country_code', 'region_name', 'region_code', 'latitude', 'longitude', 'timezone'];
        function invalidate() { if (applying) return; cancel(); pending = null; selected = null; matches.hidden = true; clearHighlights(); status.textContent = 'Location changed. Find and select the city again before generating.'; enable(); }
        for (const key of geographyFields) fields[key].addEventListener('input', invalidate);
        years.addEventListener('change', () => { cancel(); pending = null; clearHighlights(); status.textContent = 'History period changed. Generate again to refresh weather records.'; });
        const unsubscribe = bridge.onProgress(value => { if (!disposed && value.requestId === requestId) status.textContent = value.message; });
        const profileChanged = () => { if (disposed || stale) return; cancel(); pending = null; stale = true; keyNotice?.dispose(); status.textContent = 'Profile or editing authority changed. Reopen City Manager.'; enable(); }; // CHANGE
        const sessionKey = session => session ? JSON.stringify([session.identityId, session.generation]) : null; // NEW
        function checkSession(session) { if (disposed) return; const key = sessionKey(session); if (key === null || identitySession !== undefined && key !== identitySession) profileChanged(); identitySession = key; } // NEW
        const offIdentity = root.trellisIdentity?.onStatus?.(value => checkSession(value.session)), offLock = root.trellisIdentity?.onLocked?.(profileChanged); // CHANGE: routine transport status hints do not invalidate the same login.
        root.trellisIdentity?.getSession?.().then(checkSession).catch(profileChanged); // NEW
        const timer = root.setInterval(() => { if (disposed) return; try { context.guard(); } catch { profileChanged(); } }, 500);
        const api = {
            load() { if (applying) return; cancel(); pending = null; clearHighlights(); selected = existingId() == null ? null : location(); matches.hidden = true; status.textContent = ''; enable(); },
            async save(row, saveCity) { guard(); if (busy) throw new Error('Wait for generation or cancel it before saving.'); const saved = await (pending ? saveGenerated(context, row, pending, saveCity) : saveCity()); clearHighlights(); return saved; }, // CHANGE: failed saves retain comparisons for review.
            dispose() { disposed = true; keyNotice?.dispose(); cancel(); clearHighlights(); root.clearInterval(timer); unsubscribe?.(); offIdentity?.(); offLock?.(); for (const key of geographyFields) fields[key].removeEventListener('input', invalidate); } // CHANGE: release key notices and comparisons with their editor scope.
        };
        keyNotice = ui?.actions?.get?.('trellisApiKeys') && ui.__trellisApiKeysUI?.installNotice({ container: panel, kind: 'city', isActive: () => { guard(); return true; }, onChange: enable, focusTarget: () => generate.disabled ? find : generate }); // NEW: city weather remains usable while optional labels lack a key.
        enable(); return api;
    }
    root.TrellisCityData = Object.freeze({ saveGenerated, installEditor });
})(globalThis);
