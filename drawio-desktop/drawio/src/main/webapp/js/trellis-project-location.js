/** Project climate ownership, compact crop provenance and descriptive community geography. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const ATTR = 'trellis_project_location_json', CATALOG = 'trellis_project_city_catalog_json', locations = new WeakMap(); // CHANGE: editable city records are separate from active calculation snapshots.
    const attr = (cell, name) => cell?.getAttribute?.(name) ?? cell?.value?.getAttribute?.(name) ?? ''; // NEW

    /** Read cached pages without changing the selected page. */ // NEW
    function cells(ui) { // NEW
        const activeRoot = ui.editor.graph.getModel().getRoot(), roots = [{ root: activeRoot, page: ui.currentPage }]; // NEW
        for (const page of ui.pages || []) { // NEW: draw.io's current page cache can lag behind a native root change.
            if (page === ui.currentPage) continue; // NEW
            if (!page.root) ui.updatePageRoot?.(page); // NEW
            if (page.root && page.root !== activeRoot) roots.push({ root: page.root, page }); // NEW
        } // NEW
        const result = [], seen = new Set(); // NEW
        function visit(cell, page) { if (!cell || seen.has(cell)) return; seen.add(cell); result.push({ cell, page }); (cell.children || []).forEach(child => visit(child, page)); } // NEW
        for (const entry of roots) visit(entry.root, entry.page); // NEW
        return result; // NEW
    } // NEW

    /** Settings claims and writes name the same identity object, including off-page metadata. */ // NEW
    function metadata(ui) { // NEW
        const graph = ui.editor.graph, entries = cells(ui); // NEW
        return entries.find(({ cell }) => attr(cell, ATTR) || attr(cell, CATALOG)) || entries.find(({ cell }) => attr(cell, 'trellis_project_name') || attr(cell, 'trellis_users_diagram_id')) || { cell: graph.getDefaultParent?.() || graph.getModel().getRoot(), page: ui.currentPage }; // CHANGE
    } // NEW
    /** Existing city catalogs retain their own metadata target, including on another page. */ // NEW
    function catalogMetadata(ui) { return cells(ui).find(({ cell }) => attr(cell, CATALOG)) || metadata(ui); } // NEW
    /** Ordinary local diagrams acquire the same stable metadata identity used by project declarations. */ // NEW
    function metadataNode(ui, cell) { // NEW
        const node = cell.value?.nodeType === 1 ? cell.value.cloneNode(true) : root.mxUtils.createXmlDocument().createElement('object'); // NEW
        if (typeof cell.value === 'string') node.setAttribute('label', cell.value); // NEW
        if (!node.hasAttribute('trellis_users_diagram_id') && !node.hasAttribute('trellis_history_id')) node.setAttribute('trellis_history_id', ui.editor.graph.__trellisUsers?.getDiagramKey?.(false) || root.crypto.randomUUID()); // NEW
        return node; // NEW
    } // NEW

    /** Validate climate bytes before exposing their compact reference to a crop. */ // NEW
    function bind(city, referenceId, references) { // NEW
        const C = root.TrellisReferenceCore; // NEW
        if (!city || !String(city.city_name || '').trim() || city.city_id == null || !references || referenceId !== references.current) throw new Error('The captured project city definitions are missing or inconsistent.'); // NEW
        const projected = C.project(references).tables.Cities || []; // NEW
        if (!projected.some(row => String(row.city_id) === String(city.city_id) && C.equal(row, city))) throw new Error('The captured project city definitions are missing or inconsistent.'); // NEW
        const value = { version: 1, city: C.freeze(C.clone(city)), referenceId }; // NEW
        Object.defineProperty(value, 'references', { value: C.freeze(references), enumerable: false }); // NEW: JSON retains a compact pointer; weather stays in project metadata.
        return Object.freeze(value); // NEW
    } // NEW

    /** Keep the city and its accepted weather together; no ambient database lookup is permitted. */ // NEW
    function capture(cityId, store) { // NEW
        const C = root.TrellisReferenceCore, snapshot = C.project(store); // NEW
        const retired = snapshot.entities.filter(entity => entity.retired); // NEW: reference projection includes audit rows that cannot enter a new climate snapshot.
        if (retired.length) for (const [table, rows] of Object.entries(snapshot.tables)) if (table === 'Cities' || /^CityWeather/.test(table)) snapshot.tables[table] = rows.filter(row => !retired.some(entity => entity.table === table && Object.entries(entity.key).every(([key, value]) => row[key] === value))); // CHANGE: active-only catalogs keep the existing fast path.
        const city = snapshot.tables.Cities?.find(row => String(row.city_id) === String(cityId)); // NEW
        if (!city) throw new Error('Choose a project city from the captured reference catalog.'); // NEW
        const tables = Object.fromEntries(Object.keys(snapshot.schema).map(table => [table, table === 'Cities' ? [city] : /^CityWeather/.test(table) ? snapshot.tables[table].filter(row => String(row.city_id) === String(cityId)) : []])); // NEW
        const references = C.capture({ schema: snapshot.schema, tables }, null, { source: 'project-city' }); // NEW
        return bind(city, references.current, references); // NEW
    } // NEW

    /** Validate every retained snapshot, so a signed current-city record cannot hide invalid historical data. */ // NEW
    function validateRecord(value) { // NEW
        if (!value || value.version !== 1 || !value.snapshots || Array.isArray(value.snapshots) || !value.referenceId) throw new Error('Set the project city in Garden Settings.'); // NEW
        for (const [id, snapshot] of Object.entries(value.snapshots)) bind(snapshot.city, id, snapshot.references); // NEW
        const snapshot = value.snapshots[value.referenceId]; // NEW
        if (!snapshot || !root.TrellisReferenceCore.equal(value.city, snapshot.city)) throw new Error('The captured project city definitions are missing or inconsistent.'); // NEW
        return bind(value.city, value.referenceId, snapshot.references); // NEW
    } // NEW

    /** Cache immutable project data by its serialized value, rather than reprojecting weather on every render. */ // NEW
    function documentLocation(ui) { // NEW
        const entries = cells(ui).filter(({ cell }) => attr(cell, ATTR)); // NEW
        if (entries.length > 1) throw new Error('The project has more than one location record.'); // NEW
        if (!entries.length) return null; // NEW
        const cell = entries[0].cell, raw = attr(cell, ATTR), cached = locations.get(cell); // NEW
        if (cached?.raw === raw) return cached; // NEW
        const record = JSON.parse(raw), current = validateRecord(record); root.TrellisReferenceCore.freeze(record); // NEW
        const result = { raw, record, current }; locations.set(cell, result); return result; // NEW
    } // NEW

    const GARDEN = 'trellis_garden_location_json'; // NEW: private address and garden-specific snapshots live on the editable garden.
    const gardens = new WeakMap();
    function gardenRecord(cell) {
        const raw = attr(cell, GARDEN);
        if (!raw) return {};
        if (gardens.get(cell)?.raw === raw) return gardens.get(cell).data;
        const data = JSON.parse(raw);
        if (data.climate) validateRecord(data.climate);
        root.TrellisReferenceCore.freeze(data);
        gardens.set(cell, {raw, data});
        return data;
    }
    function address(ui) { return documentLocation(ui)?.record.address || null; } // NEW

    // A user-created city can have a high ID too. Only reuse actual NASA point lookups.
    function weatherSource(location) {
        const store = location?.references;
        if (!store) return null;
        for (const id of Object.values(store.manifests[store.current].heads)) {
            const revision = store.revisions[id];
            if (revision.kind === 'table:Cities' && revision.provenance?.source === 'nasa-power')
                return revision.provenance;
        }
        return null;
    }

    function savedWeather(ui, cell, lat, lng) {
        const records = [cell && gardenRecord(cell).climate, documentLocation(ui)?.record];
        for (const record of records) {
            if (!record) continue;
            for (const [id, snapshot] of Object.entries(record.snapshots).reverse()) {
                if (snapshot.city.latitude === lat && snapshot.city.longitude === lng && weatherSource(snapshot))
                    return bind(snapshot.city, id, snapshot.references);
            }
        }
        return null;
    }

    /** Resolve a saved crop pointer in this document; absent snapshots are an actionable error. */ // NEW
    function validate(value, ui) { // NEW
        if (value?.snapshots) return validateRecord(value); // NEW
        if (!value || value.version !== 1 || !value.referenceId) throw new Error('Set the project city in Garden Settings.'); // NEW
        if (value.references) return bind(value.city, value.referenceId, value.references); // NEW
        let snapshot = ui && documentLocation(ui)?.record.snapshots[value.referenceId]; // CHANGE
        if (ui && !snapshot) for (const {cell} of cells(ui)) { // NEW: also resolve historical garden climates after changing or removing a pin.
            snapshot = gardenRecord(cell).climate?.snapshots[value.referenceId];
            if (snapshot) break;
        }
        if (!snapshot || !root.TrellisReferenceCore.equal(value.city, snapshot.city)) throw new Error('The captured project city definitions are missing or inconsistent.'); // NEW
        return bind(value.city, value.referenceId, snapshot.references); // NEW
    } // NEW

    function read(ui, cell) { // CHANGE: callers without an editing target always receive the project default.
        for (let current = cell; current; current = current.parent) {
            const record = gardenRecord(current);
            if (record.local && record.climate) {
                const {city, referenceId, snapshots} = record.climate;
                return bind(city, referenceId, snapshots[referenceId].references);
            }
        }
        return documentLocation(ui)?.current || null;
    }

    /** NEW: generate a portable climate from the project's existing SQLite schema. Street text never enters a city or crop. */
    function generated(store, result, place) {
        const C = root.TrellisReferenceCore, schema = store.schema;
        if (!schema.CityWeatherMonthly?.columns.some(c => c.name === 'weather_month')) throw Error('Update the project city catalog to use weather history.');
        const city_id = 1000000000 + root.crypto.getRandomValues(new Uint32Array(1))[0];
        const projectRow = (table, row) => Object.fromEntries(schema[table].columns.map(({name}) => [name, row[name] ?? null]));
        const city = projectRow('Cities', {...result.city, city_id, city_name:place?.city || 'Local climate',
            region_name:place?.region || '', country_name:place?.country || 'Unspecified', country_code:place?.code || '',
            timezone:'UTC', is_major_city:0});
        const tables = Object.fromEntries(Object.keys(schema).map(name => [name, []]));
        tables.Cities = [city];
        tables.CityWeatherMonthly = result.monthly.map(row => projectRow('CityWeatherMonthly', {...row, city_id}));
        const references = C.capture({schema, tables}, null, result.provenance);
        return bind(city, references.current, references);
    }
    function canEdit(ui) { const users = ui.editor.graph.__trellisUsers, file = ui.getCurrentFile?.(); return file?.isEditable?.() !== false && (!users?.isEnabled?.() || !!users.getCurrentUser?.()?.admin); } // NEW

    /** Append immutable climate versions once; changing the current city cannot rewrite old crop pointers. */ // NEW
    function record(value, previous = null) { // NEW
        const location = validate(value); if (previous) validateRecord(previous); // NEW
        const snapshot = { city: location.city, references: location.references }, snapshots = { ...previous?.snapshots }; // NEW
        if (snapshots[location.referenceId] && !root.TrellisReferenceCore.equal(snapshots[location.referenceId], snapshot)) throw new Error('A captured project city snapshot cannot be rewritten.'); // NEW
        snapshots[location.referenceId] = snapshot; // NEW
        return { version: 1, city: location.city, referenceId: location.referenceId, snapshots }; // NEW
    } // NEW

    /** Called inside the settings transaction so first setup, location and undo share one boundary. */ // NEW
    function write(ui, value, place = address(ui)) { // CHANGE
        if (!canEdit(ui)) throw new Error('Only a project administrator may change the project city.'); // NEW
        const graph = ui.editor.graph, model = graph.getModel(), entry = metadata(ui); // NEW
        const next = record(value, documentLocation(ui)?.record); // NEW
        if (place) next.address = place; // NEW: save the precise point solely in administrator-controlled metadata.
        const node = metadataNode(ui, entry.cell); // CHANGE
        node.setAttribute(ATTR, JSON.stringify(next)); // NEW
        const change = new root.mxValueChange(model, entry.cell, node), execute = change.execute; // NEW
        change.execute = function () { // NEW: native undo changes the selected city, never deletes climate referenced by saved crops.
            const before = attr(this.cell, ATTR); execute.call(this); const after = attr(this.cell, ATTR); // NEW
            if (before && after) { // NEW
                const previous = JSON.parse(before), target = JSON.parse(after); // NEW
                for (const [id, snapshot] of Object.entries(previous.snapshots)) { // NEW
                    if (target.snapshots[id] && !root.TrellisReferenceCore.equal(target.snapshots[id], snapshot)) throw new Error('A captured project city snapshot cannot be rewritten.'); // NEW
                    target.snapshots[id] = snapshot; // NEW
                } // NEW
                const updated = this.cell.value.cloneNode(true); updated.setAttribute(ATTR, JSON.stringify(target)); model.valueForCellChanged(this.cell, updated); // NEW
            } // NEW
            if (entry.page && entry.page !== ui.currentPage) entry.page.needsUpdate = true; // NEW
        }; // NEW
        model.execute(change); // NEW
    } // NEW

    /** Keep only city/weather rows while retaining the established reference schema. */ // NEW
    function cityCatalog(store) { // NEW
        const C = root.TrellisReferenceCore, snapshot = C.project(store); // NEW
        snapshot.tables = Object.fromEntries(Object.entries(snapshot.tables).map(([name, rows]) => [name, name === 'Cities' || /^CityWeather/.test(name) ? rows : []])); // NEW
        return C.capture(snapshot, null, { source: 'project-city-catalog' }); // NEW
    } // NEW
    /** Read without migrating or dirtying an older project. Duplicate owners are rejected. */ // NEW
    function readCatalog(ui) { // NEW
        const entries = cells(ui).filter(({ cell }) => attr(cell, CATALOG)); // NEW
        if (entries.length > 1) throw new Error('The project has more than one city catalog.'); // NEW
        if (!entries.length) return null; // NEW
        if (!attr(entries[0].cell, 'trellis_users_diagram_id') && !attr(entries[0].cell, 'trellis_history_id')) throw new Error('Project city data must belong to document identity metadata.'); // NEW
        const store = JSON.parse(attr(entries[0].cell, CATALOG)); root.TrellisReferenceCore.validate(store); return store; // NEW
    } // NEW
    /** Overlay the captured city, including its weather, without importing garden drafts. */ // NEW
    function includeCity(store, location) { // NEW
        if (!location) return store; // NEW
        const C = root.TrellisReferenceCore, snapshot = C.project(store), climate = C.project(location.references), id = String(location.city.city_id); // NEW
        for (const [name, rows] of Object.entries(climate.tables)) if (name === 'Cities' || /^CityWeather/.test(name)) { // NEW
            snapshot.schema[name] ||= climate.schema[name]; snapshot.tables[name] = (snapshot.tables[name] || []).filter(row => String(row.city_id) !== id).concat(rows); // NEW
        } // NEW
        return C.capture(snapshot, store, { source: 'project-city' }); // NEW
    } // NEW
    /** Seed lazily from defaults; the project's captured climate wins ID collisions. */ // NEW
    function prepareCatalog(ui, defaults) { // CHANGE: add a generated city lazily without overwriting pending edits.
        const saved = readCatalog(ui), active = read(ui);
        if (!saved) return includeCity(cityCatalog(defaults), active);
        if (!active || Object.values(saved.bindings).some(b => b.table === 'Cities' && String(b.key.city_id) === String(active.city.city_id))) return saved;
        return includeCity(saved, active);
    }
    /** Join a caller-owned transaction; never activate climate as a side effect of city-editor Save. */ // NEW
    function writeCatalog(ui, store) { // NEW
        if (!canEdit(ui)) throw new Error('Only a project administrator may edit project city data.'); // NEW
        root.TrellisReferenceCore.validate(store); // NEW
        const model = ui.editor.graph.getModel(), entry = catalogMetadata(ui), node = metadataNode(ui, entry.cell); // CHANGE
        node.setAttribute(CATALOG, JSON.stringify(store)); model.setValue(entry.cell, node); // NEW
        if (entry.page && entry.page !== ui.currentPage) entry.page.needsUpdate = true; // NEW
    } // NEW
    /** Reference IDs can differ even when climate bytes are identical. */ // NEW
    function sameClimate(left, right) { // CHANGE: portable entity IDs are provenance, not climate data.
        if (!left || !right) return false; // NEW
        const C = root.TrellisReferenceCore, a = C.project(left.references), b = C.project(right.references); // NEW
        return C.equal({ schema: a.schema, tables: a.tables }, { schema: b.schema, tables: b.tables }); // NEW
    } // NEW
    function forCrop(ui, crop, cell) { return validate(crop?.calculationLocation || read(ui, cell), ui); } // CHANGE

    /** Community geography describes a network; it never supplies crop climate inputs. */ // NEW
    function homeLocation(value) { // NEW
        const text = item => typeof item === 'string' && item.trim() && item.length <= 200; // NEW
        if (!value || value.kind !== 'city' || !text(value.name) || !text(value.country) || !text(value.cityId) || Object.keys(value).some(key => !['kind', 'name', 'country', 'region', 'cityId'].includes(key))) throw new Error('Choose a home city for the community.'); // CHANGE: regions have no single distance origin and are unsupported.
        if (value.region !== undefined && (typeof value.region !== 'string' || value.region.length > 200)) throw new Error('Choose a valid community home city.'); // CHANGE
        return { kind: 'city', cityId: value.cityId.trim(), name: value.name.trim(), region: (value.region || '').trim(), country: value.country.trim() }; // CHANGE
    } // NEW
    function homeLabel(value) { const location = homeLocation(value); return [location.name, location.region, location.country].filter(Boolean).join(', '); } // NEW
    root.TrellisProjectLocation = Object.freeze({ ATTR, CATALOG, GARDEN, address, gardenRecord, generated, weatherSource, savedWeather, cells, capture, validate, validateRecord, record, read, write, metadata, catalogMetadata, canEdit, forCrop, homeLocation, homeLabel, cityCatalog, readCatalog, prepareCatalog, includeCity, writeCatalog, sameClimate });
})(typeof window !== 'undefined' ? window : globalThis); // NEW
