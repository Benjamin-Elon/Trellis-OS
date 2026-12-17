/** Portable garden references. Shared by the renderer and signed-journal validator. // NEW
 * Records use portable identities; SQLite keys are garden-local bindings only. // NEW
 * Manifests and revisions are append-only, so saved consumers never follow a moving head. // NEW */
(function (root) { // NEW
    'use strict';
    const ATTR = 'trellis_references_json', PROPOSALS = 'trellis_reference_proposals_json', PIN = 'trellis_reference_pin';
    const CATALOGS = ['equipment_inventory_json', 'task_type_registry_json', 'equipment_capability_registry_json', 'workload_model_json', 'irrigation_catalog_json', 'task_recipe_library_json', 'task_recipe_defaults_json', 'scheduler_climate_model_defaults_json', 'scheduler_climate_model_plant_overrides_json']; // CHANGE
    const OPERATIONAL = {
        equipment_inventory_json: ['status', 'acquisitionMode', 'availability', 'availabilityStart', 'availabilityEnd', 'availabilityStartDate', 'availabilityEndDate', 'purchaseDate', 'replacementDate', 'replacementDateOverride', 'purchaseCost', 'purchasePrice', 'maintenanceCost', 'replacementCost', 'rentalCostPerDay', 'resaleValue', 'acquisitionCost', 'acquisitionDate', 'quantity', 'storageLocation', 'lastMaintenanceDate', 'storageNotes', 'notes'],
        irrigation_catalog_json: ['stockState', 'stockQuantity']
    };
    const clone = value => JSON.parse(JSON.stringify(value));
    const snapshotCache = new Map(); let snapshotBytes = 0; const SNAPSHOT_BUDGET = 32 * 1024 * 1024; // NEW: verified immutable definitions, never document or permission authority.
    /** Synchronous SHA-256 permits an atomic native graph edit; native publication independently verifies these bytes. */ // NEW
    function snapshotDigest(text) { // NEW
        const raw = unescape(encodeURIComponent(text)), words = [], constants = [], initial = []; // NEW
        for (let n = 2; constants.length < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; } if (prime) { if (initial.length < 8) initial.push((Math.sqrt(n) % 1 * 4294967296) | 0); constants.push((Math.cbrt(n) % 1 * 4294967296) | 0); } } // NEW
        for (let i = 0; i < raw.length; i++) words[i >> 2] = (words[i >> 2] || 0) | raw.charCodeAt(i) << (24 - (i % 4) * 8); // NEW
        words[raw.length >> 2] = (words[raw.length >> 2] || 0) | 0x80 << (24 - raw.length % 4 * 8); const size = ((raw.length + 9 + 63) >> 6) * 16; words[size - 2] = Math.floor(raw.length / 0x20000000); words[size - 1] = raw.length * 8; // NEW
        const rotate = (x, n) => x >>> n | x << (32 - n), hash = initial.slice(); // NEW
        for (let offset = 0; offset < size; offset += 16) { // NEW
            const w = [], h = hash.slice(); // NEW
            for (let i = 0; i < 64; i++) { // NEW
                if (i < 16) w[i] = words[offset + i] | 0; else { const a = w[i - 15], b = w[i - 2]; w[i] = (w[i - 16] + (rotate(a, 7) ^ rotate(a, 18) ^ a >>> 3) + w[i - 7] + (rotate(b, 17) ^ rotate(b, 19) ^ b >>> 10)) | 0; } // NEW
                const t = (h[7] + (rotate(h[4], 6) ^ rotate(h[4], 11) ^ rotate(h[4], 25)) + ((h[4] & h[5]) ^ (~h[4] & h[6])) + constants[i] + w[i]) | 0; // NEW
                const u = ((rotate(h[0], 2) ^ rotate(h[0], 13) ^ rotate(h[0], 22)) + ((h[0] & h[1]) ^ (h[0] & h[2]) ^ (h[1] & h[2]))) | 0; // NEW
                h.pop(); h.unshift((t + u) | 0); h[4] = (h[4] + t) | 0; // NEW
            } // NEW
            for (let i = 0; i < 8; i++) hash[i] = (hash[i] + h[i]) | 0; // NEW
        } // NEW
        return hash.map(n => (n >>> 0).toString(16).padStart(8, '0')).join(''); // NEW
    } // NEW
    /** A content address is a dependency, never a substitute for owner approval. */ // NEW
    function externalReference(value) { return !!value && value.version === 2 && /^[a-f0-9]{64}$/.test(value.digest || '') && Object.keys(value).every(key => ['version', 'digest'].includes(key)); } // NEW
    function registerSnapshot(store, expected) { // NEW
        if (expected && snapshotCache.has(expected)) return { version: 2, digest: expected }; // CHANGE: reuse verified immutable bytes; ignore retransmitted payloads instead of hashing them on the interaction thread.
        validate(store); const text = canonical(store), hash = snapshotDigest(text); assert(!expected || expected === hash, 'Reference snapshot failed content verification.'); // NEW
        return retainSnapshot(store, hash, text); // CHANGE
    } // CHANGE
    /** Verify arriving definitions asynchronously before synchronous consumers can resolve them. */ // NEW
    async function registerSnapshotAsync(store, expected) { // NEW
        if (expected && snapshotCache.has(expected)) return { version: 2, digest: expected }; // NEW
        if (!root.crypto?.subtle) return registerSnapshot(store, expected); // NEW: standalone test/older hosts retain the verified synchronous path.
        validate(store); const text = canonical(store), bytes = new TextEncoder().encode(text); // NEW
        const hash = Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join(''); // NEW
        assert(!expected || expected === hash, 'Reference snapshot failed content verification.'); // NEW
        return retainSnapshot(JSON.parse(text), hash, text); // NEW: callers cannot mutate bytes while verification is pending.
    } // NEW
    function retainSnapshot(store, hash, text) { // NEW
        if (!snapshotCache.has(hash)) { const bytes = text.length * 2; assert(bytes <= SNAPSHOT_BUDGET, 'Reference snapshot exceeds the cache budget.'); while (snapshotBytes + bytes > SNAPSHOT_BUDGET) { const key = snapshotCache.keys().next().value; snapshotBytes -= snapshotCache.get(key).bytes; snapshotCache.delete(key); } snapshotCache.set(hash, { store: freeze(store), bytes }); snapshotBytes += bytes; } // NEW
        return { version: 2, digest: hash }; // NEW
    } // NEW
    function resolveReference(value) { // NEW
        const record = typeof value === 'string' ? JSON.parse(value) : value; // NEW
        if (!externalReference(record)) return validate(record); // NEW
        const store = root.TrellisReferenceResolver ? root.TrellisReferenceResolver(record.digest) : snapshotCache.get(record.digest)?.store; // NEW
        assert(store, 'Reference definitions are unavailable. Wait for synchronization or restore the project files.'); return store; // NEW
    } // NEW
    const cachedSnapshot = hash => snapshotCache.get(hash)?.store; // NEW
    const validated = new WeakMap(); // NEW
    const immutableSnapshots = new WeakSet(); // NEW: a shallow-frozen root cannot qualify mutable descendants for reuse.
    function freeze(value) { // CHANGE
        if (value && typeof value === 'object' && !immutableSnapshots.has(value)) { // NEW
            Object.values(value).forEach(freeze); Object.freeze(value); immutableSnapshots.add(value); // NEW
        } // NEW
        return value; // NEW
    } // CHANGE
    function canonical(value) {
        if (value === undefined) return 'undefined';
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
        return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
    }
    const equal = (a, b) => canonical(a) === canonical(b);
    const uuid = () => root.crypto.randomUUID();
    function assert(ok, message) { if (!ok) throw new Error(message); }
    const UNSUPPORTED_GARDEN_FORMAT = 'This garden uses an unsupported older format. Create a new Trellis garden with its own reference definitions.'; // CHANGE
    /** Native gardens own their definitions; an unfinished new garden can only enter its setup flow. */ // CHANGE
    function requireGarden(cell, allowPending = false) { // CHANGE
        assert(cell, 'Select a Trellis garden first.'); // CHANGE
        const attr = key => cell.getAttribute?.(key) ?? cell.value?.getAttribute?.(key) ?? ''; // CHANGE
        if (allowPending && attr('trellis_reference_pending') === '1') return cell; // CHANGE
        assert(attr(ATTR), attr('trellis_reference_pending') === '1' ? 'Finish the new garden settings before using its definitions.' : UNSUPPORTED_GARDEN_FORMAT); return cell; // CHANGE
    } // CHANGE
    function identifier(value) { assert(typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value), 'Invalid reference schema identifier.'); return value; }
    function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
    function references(value, result = []) {
        if (!object(value) && !Array.isArray(value)) return result;
        if (object(value) && value.$ref) { assert(typeof value.$ref === 'string' && typeof value.column === 'string', 'Malformed portable relationship.'); result.push(value); }
        else Object.values(value).forEach(item => references(item, result));
        return result;
    }
    const JSON_RELATIONSHIPS = { plant_id: ['Plants', 'plant_id'], plantId: ['Plants', 'plant_id'], sourcePlantId: ['Plants', 'plant_id'], companionPlantId: ['Plants', 'plant_id'], anchorPlantId: ['Plants', 'plant_id'], variety_id: ['PlantVarieties', 'variety_id'], varietyId: ['PlantVarieties', 'variety_id'], city_id: ['Cities', 'city_id'], cityId: ['Cities', 'city_id'], default_planting_method: ['PlantingMethods', 'method_id'], default_planting_method_category: ['PlantingMethodCategories', 'method_category_id'] }; // NEW
    function portableJson(value, snapshot, rowEntities, key = '') { // NEW
        if (typeof value === 'string' && ['plant_set_key', 'plantSetKey', 'crop_set_key', 'cropSetKey', 'identityKey'].includes(key) && value) { // NEW: layout lookup keys are relationships too, even though legacy SQL stores them as strings.
            const plants = key === 'plant_set_key' || key === 'plantSetKey'; // NEW
            return { $join: value.split('+').map(token => { if (plants) return portableJson(token, snapshot, rowEntities, 'plantId'); const match = /^([pv]):(\d+)$/.exec(token); assert(match, 'Invalid companion crop identity.'); return { $join: [match[1], portableJson(match[2], snapshot, rowEntities, match[1] === 'v' ? 'varietyId' : 'plantId')], separator: ':' }; }), separator: '+', sort: plants ? 'numeric' : 'lexical' }; // NEW
        } // NEW
        if (value != null && value !== '' && typeof value !== 'object' && JSON_RELATIONSHIPS[key]) { const [table, column] = JSON_RELATIONSHIPS[key], matches = (snapshot.tables[table] || []).filter(row => String(row[column]) === String(value)); assert(matches.length === 1, 'A JSON reference is missing or ambiguous: ' + key); return { $ref: rowEntities.get(matches[0]), column }; } // NEW
        if (Array.isArray(value)) return value.map(item => portableJson(item, snapshot, rowEntities)); // NEW
        if (object(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, portableJson(item, snapshot, rowEntities, name)])); // NEW
        return value; // NEW
    } // NEW
    function schemaValid(schema) {
        assert(object(schema), 'Reference schema is missing.');
        for (const [name, table] of Object.entries(schema)) {
            identifier(name); assert(Array.isArray(table.columns) && table.columns.length > 0, 'Reference table needs columns.');
            const names = new Set();
            for (const column of table.columns) { identifier(column.name); assert(!names.has(column.name), 'Duplicate reference column.'); names.add(column.name); assert(/^(?:INTEGER|INT|SMALLINT|BIGINT|REAL|TEXT|STRING|BLOB|NUMERIC|BOOLEAN|BOOL|DATE|DATETIME|TIMESTAMP|FLOAT|DOUBLE(?: PRECISION)?|VARCHAR(?:\s*\(\d+\))?|CHAR(?:\s*\(\d+\))?|DECIMAL(?:\s*\(\d+(?:,\s*\d+)?\))?)?$/i.test(column.type || ''), 'Unsupported reference column type: ' + column.type); } // CHANGE
            assert(Array.isArray(table.pk) && table.pk.every(key => names.has(key)), 'Invalid reference primary key.');
            assert(Array.isArray(table.foreignKeys), 'Reference foreign keys are missing.');
            assert((table.uniqueKeys || []).every(keys => Array.isArray(keys) && keys.length && keys.every(key => names.has(key))), 'Invalid unique reference key.'); // NEW
            assert((table.normalizedUniqueKeys || []).every(keys => Array.isArray(keys) && keys.length && keys.every(key => names.has(key))), 'Invalid normalized reference key.'); // NEW
            for (const fk of table.foreignKeys) { identifier(fk.table); identifier(fk.from); identifier(fk.to); assert(names.has(fk.from) && schema[fk.table]?.columns.some(c => c.name === fk.to), 'Invalid reference relationship schema.'); }
        }
    }
    function validate(store, manifestId = store?.current) {
        const contentPolicy = root.TrellisContentPolicy, cached = immutableSnapshots.has(store) ? validated.get(store) : null; // CHANGE
        const sameValidator = !!cached && cached.policy === contentPolicy && cached.validator === contentPolicy?.jsonValue; // NEW
        if (sameValidator && cached.manifests.has(manifestId)) return store; // CHANGE: verified immutable bytes can reuse bounds and schema checks under the same validator.
        contentPolicy?.jsonValue(store); // CHANGE: a new or changed bounds validator must inspect the complete store again.
        assert(store?.version === 1 && object(store.revisions) && object(store.manifests) && object(store.bindings), 'Unsupported or missing garden references.');
        schemaValid(store.schema);
        const manifest = store.manifests[manifestId]; assert(manifest && object(manifest.heads), 'The pinned reference manifest is missing.');
        for (const [entityId, revisionId] of Object.entries(manifest.heads)) {
            const revision = store.revisions[revisionId];
            assert(revision?.id === revisionId && revision.entityId === entityId && object(revision.data), 'Reference revision identity is invalid.');
            validateArtwork(revision);
            assert(typeof revision.retired === 'boolean', 'Reference retirement state is missing.');
            if (revision.kind.startsWith('table:')) {
                const table = revision.kind.slice(6), schema = store.schema[table], binding = store.bindings[entityId];
                assert(schema && binding?.table === table && object(binding.key), 'Reference binding is missing.');
                assert(schema.pk.every(key => binding.key[key] != null), 'Reference primary key is missing.');
                assert(Object.keys(revision.data).every(key => schema.columns.some(c => c.name === key)), 'Unknown reference column.');
            } else assert(CATALOGS.includes(revision.kind), 'Unknown reference catalog.');
            for (const ref of references(revision.data)) {
                const target = store.revisions[manifest.heads[ref.$ref]], binding = store.bindings[ref.$ref]; // CHANGE
                assert(target && (binding?.key[ref.column] != null || target.data[ref.column] != null || target.data.item?.[ref.column] != null), 'A required portable relationship is missing.'); // CHANGE
            }
        }
        const used = new Set();
        for (const [entityId, binding] of Object.entries(store.bindings)) {
            assert(store.schema[binding.table], 'Unknown binding table.');
            const key = canonical([binding.table, binding.key]); assert(!used.has(key), 'Reference numeric keys collide.'); used.add(key);
        }
        for (const kind of CATALOGS) { // NEW
            const records = Object.values(manifest.heads).map(rid => store.revisions[rid]).filter(rev => rev.kind === kind && !rev.retired), items = records.filter(rev => rev.data.item), metadata = records.filter(rev => rev.data.metadata), payloads = records.filter(rev => rev.data.payload); // NEW
            checkCatalogIds(kind, items.map(rev => rev.data.item), true);
            assert(metadata.length <= 1 && payloads.length <= 1 && (!items.length || metadata.length === 1) && (!payloads.length || !metadata.length && !items.length), 'Catalog metadata identities must be explicitly mapped.'); // NEW
        } // NEW
        validateRecipeDefaults(store, manifestId); // CHANGE: review, templates and signed replay share assignment integrity checks.
        if (immutableSnapshots.has(store)) { const entry = sameValidator ? cached : { policy: contentPolicy, validator: contentPolicy?.jsonValue, manifests: new Set() }; entry.manifests.add(manifestId); validated.set(store, entry); } return store; // CHANGE: mutable validation cannot attest to later changes, and cache entries remain bound to their limits.
    }
    function newStore(schema, id = uuid) {
        schemaValid(schema); const current = id();
        return { version: 1, schema: clone(schema), revisions: {}, bindings: {}, manifests: { [current]: { id: current, heads: {} } }, current };
    }
    function validateArtwork(record) {
        if (record?.artwork === undefined) return;
        const art = record.artwork;
        assert(record.kind === 'table:Plants' && object(art) && Object.keys(art).length === 4 &&
            ['seedling','growing','harvest','thumbnail'].every(role => typeof art[role] === 'string' &&
                /^assets\/[0-9a-f]{16}\.webp$/.test(art[role])), 'Invalid crop artwork references.');
    }
    function revisionFields(record) {
        return { data: record.data, retired: record.retired, ...(record.artwork ? { artwork: record.artwork } : {}) };
    }
    function revision(entityId, kind, data, retired = false, provenance = {}, id = uuid) { return { id: id(), entityId, kind, data: clone(data), retired, provenance: clone(provenance) }; }
    function publish(store, changes, id = uuid) {
        const next = clone(store), heads = { ...next.manifests[next.current].heads };
        for (const change of changes) { assert(!next.revisions[change.id] || equal(next.revisions[change.id], change), 'An immutable revision was changed.'); next.revisions[change.id] = clone(change); heads[change.entityId] = change.id; }
        const manifestId = id(); next.manifests[manifestId] = { id: manifestId, heads }; next.current = manifestId;
        validate(next); return next;
    }
    /** Convert an explicit SQLite snapshot to portable rows, resolving relationships by declared keys. */
    function capture(snapshot, previous = null, provenance = {}, id = uuid) {
        // Keep managed paths on their plant revision only. The generator's provenance
        // is also copied to each related nutrient, instruction and variety revision.
        const cropArt = new Map();
        if (provenance.source === 'crop-generator' && Array.isArray(provenance.crops)) {
            provenance = { ...provenance, crops: provenance.crops.map(({ artwork, ...crop }) => {
                if (artwork) cropArt.set(crop.plantName, artwork);
                return crop;
            }) };
        }
        const store = previous ? clone(previous) : newStore(snapshot.schema, id);
        assert(equal(store.schema, snapshot.schema), 'Reference schema changed; use an explicit schema upgrade.');
        const byKey = new Map(Object.entries(store.bindings).map(([entity, binding]) => [canonical([binding.table, binding.key]), entity]));
        const rowEntities = new Map(), changes = [], present = new Set();
        for (const [table, rows] of Object.entries(snapshot.tables)) {
            const schema = store.schema[table]; assert(schema && Array.isArray(rows), 'Unknown snapshot table.');
            rows.forEach((row, index) => {
                const key = schema.pk.length ? Object.fromEntries(schema.pk.map(column => [column, row[column]])) : { __row: index };
                const encoded = canonical([table, key]), entity = byKey.get(encoded) || id();
                assert(!present.has(entity), 'Duplicate reference row key.'); present.add(entity);
                store.bindings[entity] = { table, key }; byKey.set(encoded, entity); rowEntities.set(row, entity);
            });
        }
        for (const [table, rows] of Object.entries(snapshot.tables)) for (const row of rows) {
            const data = clone(row), schema = store.schema[table], entity = rowEntities.get(row);
            for (const key of schema.pk) delete data[key];
            for (const fk of schema.foreignKeys) if (row[fk.from] != null && row[fk.from] !== '') { // CHANGE: empty optional relationships retain their original empty value.
                const targetRows = snapshot.tables[fk.table] || [], targets = targetRows.filter(candidate => equal(candidate[fk.to], row[fk.from])); // CHANGE
                assert(targets.length === 1, 'Missing or ambiguous ' + fk.table + ' dependency for ' + table + '.' + fk.from + '.'); const target = targets[0]; // CHANGE
                data[fk.from] = { $ref: rowEntities.get(target), column: fk.to };
            }
            for (const key of Object.keys(data)) if (/_json$/.test(key) && typeof data[key] === 'string' && data[key].trim()) { try { data[key] = { $json: portableJson(JSON.parse(data[key]), snapshot, rowEntities) }; } catch (error) { throw new Error(table + '.' + key + ': ' + error.message); } } // NEW
            for (const key of ['plant_set_key', 'crop_set_key']) if (typeof data[key] === 'string') data[key] = portableJson(data[key], snapshot, rowEntities, key); // NEW
            const old = store.revisions[store.manifests[store.current].heads[entity]];
            const artwork = table === 'Plants' ? cropArt.get(data.plant_name) ?? old?.artwork : undefined;
            if (!old || !equal(old.data, data) || !equal(old.artwork, artwork)) {
                const next = revision(entity, 'table:' + table, data, old?.retired || false, provenance, id);
                if (artwork) next.artwork = clone(artwork);
                changes.push(next);
            }
        }
        // Deletes become retirement; previous consumers retain their immutable rows.
        for (const [entity, rid] of Object.entries(store.manifests[store.current].heads)) {
            const old = store.revisions[rid];
            if (old.kind.startsWith('table:') && !present.has(entity) && !old.retired) changes.push({ ...revision(entity, old.kind, old.data, true, provenance, id), ...(old.artwork ? { artwork: old.artwork } : {}) });
        }
        return changes.length ? publish(store, changes, id) : validate(store);
    }
    function project(store, manifestId = store.current) {
        validate(store, manifestId); const tables = Object.fromEntries(Object.keys(store.schema).map(table => [table, []]));
        const heads = store.manifests[manifestId].heads, entities = [];
        for (const [entity, rid] of Object.entries(heads)) {
            const rev = store.revisions[rid]; if (!rev.kind.startsWith('table:')) continue;
            const binding = store.bindings[entity], row = { ...clone(rev.data), ...binding.key };
            delete row.__row;
            for (const [key, value] of Object.entries(rev.data)) if (object(value)) row[key] = Object.hasOwn(value, '$json') ? JSON.stringify(resolvePortableValue(store, heads, value.$json)) : resolvePortableValue(store, heads, value); // CHANGE
            tables[binding.table].push(row); entities.push({ entityId: entity, table: binding.table, key: binding.key, retired: rev.retired });
        }
        return { schema: clone(store.schema), tables, entities };
    }
    function rowByKey(store, manifestId, table, key) { // NEW
        validate(store, manifestId); const heads = store.manifests[manifestId].heads; // NEW
        for (const [entity, rid] of Object.entries(heads)) { const binding = store.bindings[entity]; if (binding?.table === table && Object.entries(key).every(([name, value]) => String(binding.key[name]) === String(value))) return { ...clone(store.revisions[rid].data), ...binding.key }; } // NEW
        return null; // NEW
    } // NEW
    function checkCatalogIds(kind, items, portable = false) {
        const seen = new Map();
        const label = item => item.name || item.plantName || item.label;
        for (const item of items) {
            if (typeof item.id !== 'string' || !item.id) {
                const reason = item.id == null || item.id === '' ? 'Missing' : 'Invalid';
                const name = label(item);
                throw new Error(reason + ' item ID in ' + kind + (name ? ' for "' + name + '"' : '') +
                    (reason === 'Invalid' ? ' (' + JSON.stringify(item.id) + ')' : '') + '. Expected a non-empty string.');
            }
            if (seen.has(item.id)) {
                const names = [label(seen.get(item.id)), label(item)].filter(Boolean);
                throw new Error('Duplicate item ID "' + item.id + '" in ' + kind +
                    (names.length ? ' for ' + names.map(name => '"' + name + '"').join(' and ') : '') +
                    '.' + (portable ? ' Map their identities explicitly.' : ''));
            }
            seen.set(item.id, item);
        }
        return seen;
    }
    function catalogDefinition(kind, payload) {
        const data = clone(payload), fields = [...(OPERATIONAL[kind] || [])]; // CHANGE
        if (kind === 'task_recipe_library_json') fields.push('ownerUserId', 'ownerName', 'createdByUserId', 'updatedByUserId'); // NEW: garden ownership replaces recipe-user policy in portable definitions.
        if (Array.isArray(data.items)) data.items = data.items.map(item => Object.fromEntries(Object.entries(item).filter(([key]) => !fields.includes(key)))).sort((a, b) => String(a.id).localeCompare(String(b.id), 'en')); // CHANGE: catalog order is presentation; rules within a definition retain their order.
        delete data.updatedAt; return data;
    }
    // Owner stock spans gardens. Only the selected garden supplies task and capability definitions.
    function equipmentChanges(base, stores, catalogs) {
        const kind = 'equipment_inventory_json';
        const accepted = catalog(base, kind) || { version: 1, items: [] };
        const definitions = stores.flatMap(store => catalogDefinition(kind, catalog(store, kind) || {items: []}).items);
        const inventory = catalogDefinition(kind, catalogs[kind] || {items: []});
        const missing = inventory.items.filter(row => !definitions.some(definition =>
            definition.id === row.id && equal(definition, row)));
        const updates = {};
        if (missing.length) {
            const rows = new Map(accepted.items.map(row => [row.id, row]));
            for (const row of missing) rows.set(row.id, row);
            updates[kind] = { ...accepted, items: [...rows.values()] };
        }
        for (const key of ['task_type_registry_json', 'equipment_capability_registry_json']) {
            const value = catalogs[key];
            if (value?.items.length && !equal(catalogDefinition(key, value), catalog(base, key))) updates[key] = catalogDefinition(key, value);
        }
        return { missing, updates };
    }

    // Scope the decision to this editor's batch. Never submit the user's unrelated reference draft.
    function equipmentApproval(base, updates, actor, target) {
        const candidate = putCatalogBatch(base, updates, {source: 'manual', author: actor});
        const request = proposal(base, candidate, actor, target, target, 'Equipment definitions');
        request.changes = request.changes.filter(change => !change.dependency || !base.manifests[base.current].heads[change.entityId]);
        const result = review(base, request, request.changes.map(change => change.entityId));
        assert(!result.conflicts.length, 'Resolve conflicting definitions in Garden references before saving.');
        const decision = { id: uuid(), proposalId: request.id, actor, items: result.selected, status: 'accepted',
            resolutions: {}, mappings: {}, plantingIds: [], before: base.current, after: result.store.current, at: new Date().toISOString() };
        return { request, decision, store: result.store };
    }
    function catalogChanges(store, kind, payload, provenance = {}, id = uuid) { // CHANGE: collect a batch before publishing or resolving cross-catalog dependencies.
        assert(CATALOGS.includes(kind), 'Unknown garden catalog.');
        const data = catalogDefinition(kind, payload);
        const old = Object.values(store.manifests[store.current].heads).map(rid => store.revisions[rid]).filter(rev => rev.kind === kind), changes = []; // CHANGE
        function change(previous, value) {
            const old = previous && resolvePortableValue(store, store.manifests[store.current].heads, previous.data);
            // Preserve historical revisions that predate private replacement and maintenance costs.
            if (kind === 'equipment_inventory_json' && old?.item && value.item && !previous.retired &&
                equal(catalogDefinition(kind, { items: [old.item] }).items[0], value.item)) return;
            if (!previous || !equal(old, value) || previous.retired) changes.push(revision(previous?.entityId || id(), kind, value, false, provenance, id));
        } // CHANGE
        if (Array.isArray(data.items)) { // NEW: every reusable item can be selected and decided separately.
            const seen = checkCatalogIds(kind, data.items);
            for (const item of data.items) change(old.find(rev => rev.data.item?.id === item.id), { item });
            change(old.find(rev => rev.data.metadata), { metadata: Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'items')) }); // NEW
            for (const previous of old.filter(rev => rev.data.item && !seen.has(rev.data.item.id) && !rev.retired)) changes.push(revision(previous.entityId, kind, previous.data, true, provenance, id)); // NEW
        } else change(old.find(rev => rev.data.payload), { payload: data }); // NEW
        return changes; // CHANGE
    }
    const CATALOG_RELATIONSHIPS = { equipmentIds: 'equipment_inventory_json', capabilities: 'equipment_capability_registry_json', requiredCapabilities: 'equipment_capability_registry_json', optionalCapabilities: 'equipment_capability_registry_json', recommendedCapabilities: 'equipment_capability_registry_json', capabilityId: 'equipment_capability_registry_json', relevantTaskTypes: 'task_type_registry_json', taskTypeId: 'task_type_registry_json' }; // NEW
    function encodeCatalogReferences(store, value, key = '', links = new Map()) { // NEW
        if (value == null || value === '') return value; // NEW
        if (Array.isArray(value)) return value.map(item => encodeCatalogReferences(store, item, key, links)); // NEW
        if (object(value)) { if (value.$ref) return value; return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, encodeCatalogReferences(store, item, name, links)])); } // NEW
        const heads = store.manifests[store.current].heads; // NEW
        if (key === 'relevantCropIds') { const binding = Object.entries(store.bindings).find(([entity, binding]) => heads[entity] && binding.table === 'Plants' && String(binding.key.plant_id) === String(value)); assert(binding, 'Select an accepted crop before linking equipment to it.'); return { $ref: binding[0], column: 'plant_id', format: 'text' }; } // CHANGE
        const kind = CATALOG_RELATIONSHIPS[key]; if (!kind) return value; // NEW
        const cacheKey = JSON.stringify([kind, value]);
        if (links.has(cacheKey)) return { $ref: links.get(cacheKey), column: 'id' };
        const targets = Object.entries(heads).filter(([, rid]) => store.revisions[rid].kind === kind && store.revisions[rid].data.item?.id === value);
        if (targets.length === 1) links.set(cacheKey, targets[0][0]); // NEW
        assert(targets.length === 1, 'A catalog dependency is missing or ambiguous: ' + key + ' ' + value); return { $ref: targets[0][0], column: 'id' }; // NEW
    } // NEW
    function resolvePortableValue(store, heads, value) { // NEW
        if (Array.isArray(value)) return value.map(item => resolvePortableValue(store, heads, item)); // NEW
        if (object(value) && value.$ref) { const target = store.revisions[heads[value.$ref]], binding = store.bindings[value.$ref]; assert(target, 'A portable definition dependency is missing.'); const resolved = binding?.key[value.column] ?? target.data.item?.[value.column] ?? target.data[value.column]; return value.format === 'lower' ? String(resolved).trim().toLowerCase() : value.format === 'text' ? String(resolved) : resolved; } // CHANGE
        if (object(value) && value.$join) { const values = value.$join.map(item => resolvePortableValue(store, heads, item)); if (value.sort) values.sort(value.sort === 'numeric' ? (a, b) => Number(a) - Number(b) : undefined); return values.join(value.separator); } // NEW
        if (object(value) && value.$entries) return Object.fromEntries(value.$entries.map(([key, item]) => [resolvePortableValue(store, heads, key), resolvePortableValue(store, heads, item)])); // NEW
        if (object(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolvePortableValue(store, heads, item)])); // NEW
        return value; // NEW
    } // NEW
    function putCatalogBatch(store, payloads, provenance = {}, id = uuid) { // NEW
        const collected = Object.entries(payloads).filter(([, payload]) => payload != null).flatMap(([kind, payload]) => catalogChanges(store, kind, payload, provenance, id)); // CHANGE: copying a missing optional catalog preserves its absence.
        const candidate = collected.length ? publish(store, collected, id) : store; // NEW: large source snapshots are copied once for a catalog batch.
        const changes = [], heads = candidate.manifests[candidate.current].heads; // NEW
        const defaultRecipes = new Set(recipeDefaultItems(candidate).map(item => item.recipeId));
        const reference = defaultRecipes.size ? recipeIndex(candidate, heads) : null, links = new Map(); // CHANGE
        for (const [entity, rid] of Object.entries(heads)) { const previous = candidate.revisions[rid], defaultRecipe = !previous.retired && previous.kind === 'task_recipe_library_json' && defaultRecipes.has(previous.data.item?.id); if (!Object.hasOwn(payloads, previous.kind) && !defaultRecipe) continue; let data = encodeCatalogReferences(candidate, previous.data, '', links); // CHANGE
            if (defaultRecipe) { // CHANGE: default dependency closures remain portable when crops have different local numeric keys.
                const item = resolvePortableValue(candidate, heads, data.item), crop = reference('Plants', 'plant_id', item.plantId); // CHANGE
                data = { item: { ...data.item, plantId: crop, methodIds: item.methodIds.map(value => reference('PlantingMethods', 'method_id', value)), growthStageKeys: item.growthStageKeys.map(value => value === 'mature' ? value : reference('PlantGrowthStages', 'stage_key', value, item.plantId)) } }; // CHANGE
            } // CHANGE
            if (!previous.retired && previous.kind === 'task_recipe_defaults_json' && data.item) data = { item: encodeRecipeDefault(candidate, data.item, reference) }; // CHANGE
            if (previous.kind === 'scheduler_climate_model_plant_overrides_json' && data.payload && !data.payload.$entries) data = { payload: { $entries: Object.entries(data.payload).map(([key, value]) => { const match = /^(.*)::(\d+)$/.exec(key); assert(match, 'Invalid climate override identity.'); const city = Object.entries(heads).find(([, rid]) => candidate.revisions[rid].kind === 'table:Cities' && String(candidate.revisions[rid].data.city_name).trim().toLowerCase() === match[1]), plant = Object.entries(candidate.bindings).find(([entity, binding]) => heads[entity] && binding.table === 'Plants' && String(binding.key.plant_id) === match[2]); assert(city && plant, 'A climate override dependency is missing.'); return [{ $join: [{ $ref: city[0], column: 'city_name', format: 'lower' }, { $ref: plant[0], column: 'plant_id' }], separator: '::' }, value]; }) } }; // NEW
            if (!equal(previous.data, data)) changes.push(revision(entity, previous.kind, data, previous.retired, provenance, id)); // CHANGE
        } // NEW
        return changes.length ? publish(candidate, changes, id) : candidate; // NEW
    } // NEW
    function putCatalog(store, kind, payload, provenance = {}, id = uuid) { return putCatalogBatch(store, { [kind]: payload }, provenance, id); } // NEW
    function catalog(store, kind, manifestId = store.current, itemId = null) {
        validate(store, manifestId);
        const revisions = Object.values(store.manifests[manifestId].heads).map(rid => store.revisions[rid]).filter(item => item.kind === kind && !item.retired); // CHANGE
        if (!revisions.length) return null; // NEW
        const heads = store.manifests[manifestId].heads; // NEW
        const payload = revisions.find(rev => rev.data.payload); if (payload) return resolvePortableValue(store, heads, payload.data.payload); // CHANGE
        const metadata = revisions.find(rev => rev.data.metadata); assert(metadata, 'Catalog metadata is missing.'); // NEW
        const items = revisions.filter(rev => rev.data.item && (itemId == null || rev.data.item.id === itemId))
            .map(rev => resolvePortableValue(store, heads, rev.data.item)); // CHANGE
        checkCatalogIds(kind, items, true);
        return { ...clone(metadata.data.metadata), items: items.sort((a, b) => String(a.id).localeCompare(String(b.id), 'en')) }; // NEW
    }
    /** Arrays are intentional ordered values. Overlapping changes require an explicit owner choice. */
    function merge(base, current, incoming, resolutions = {}, path = '', conflicts = []) {
        if (equal(incoming, base) || equal(current, incoming)) return { value: cloneDefined(current), conflicts };
        if (equal(current, base)) return { value: cloneDefined(incoming), conflicts };
        if (object(base) && object(current) && object(incoming)) {
            const value = {};
            for (const key of new Set([...Object.keys(base), ...Object.keys(current), ...Object.keys(incoming)])) {
                const result = merge(base[key], current[key], incoming[key], resolutions, path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'), conflicts);
                if (result.value !== undefined) value[key] = result.value;
            }
            return { value, conflicts };
        }
        if (resolutions[path] === 'current') return { value: cloneDefined(current), conflicts };
        if (resolutions[path] === 'incoming') return { value: cloneDefined(incoming), conflicts };
        conflicts.push({ path, base: cloneDefined(base), current: cloneDefined(current), incoming: cloneDefined(incoming) });
        return { value: cloneDefined(current), conflicts };
    }
    function cloneDefined(value) { return value === undefined ? undefined : clone(value); }
    function proposal(base, candidate, author, source, target, note = '', id = uuid) {
        validate(base); validate(candidate);
        const changes = [], before = base.manifests[base.current].heads;
        for (const [entity, rid] of Object.entries(candidate.manifests[candidate.current].heads)) {
            const old = base.revisions[before[entity]], next = candidate.revisions[rid];
            if (!old || !equal(revisionFields(old), revisionFields(next))) changes.push({ entityId: entity, base: old ? clone(old) : null, candidate: clone(next), binding: cloneDefined(candidate.bindings[entity]) });
        }
        assert(changes.length > 0, 'There are no definition changes to submit.');
        const allHeads = candidate.manifests[candidate.current].heads, dependencyIds = new Set(); // NEW
        function include(entity) { // NEW
            const next = candidate.revisions[allHeads[entity]]; assert(next, 'A proposal dependency is missing.'); // NEW
            if (!changes.some(item => item.entityId === entity)) { const old = base.revisions[before[entity]]; changes.push({ entityId: entity, base: old ? clone(old) : null, candidate: clone(next), binding: cloneDefined(candidate.bindings[entity]), dependency: true }); dependencyIds.add(entity); } // NEW
        } // NEW
        for (let index = 0; index < changes.length; index++) { // NEW
            const next = changes[index].candidate; references(next.data).forEach(ref => include(ref.$ref)); // NEW
            if (next.data.item) { const metadata = Object.values(allHeads).map(rid => candidate.revisions[rid]).find(rev => rev.kind === next.kind && rev.data.metadata); if (metadata) include(metadata.entityId); } // NEW
        } // NEW
        return { version: 1, id: id(), author, source: clone(source), target: clone(target), note: String(note).slice(0, 10000), schema: clone(candidate.schema), changes }; // CHANGE: dependencies are immutable proposal items, visible to the receiving owner.
    }
    function validateProposal(value) {
        root.TrellisContentPolicy?.jsonValue(value); root.TrellisContentPolicy?.textLimit(JSON.stringify(value), root.TrellisContentPolicy.LIMITS.metadata); // NEW: each exchange is bounded independently of its containing document.
        assert(value?.version === 1 && typeof value.id === 'string' && typeof value.author === 'string' && object(value.source) && object(value.target) && Array.isArray(value.changes) && value.changes.length > 0, 'Malformed reference proposal.');
        assert(!root.TrellisContentPolicy || root.TrellisContentPolicy.isSafeIdentifier(value.id), 'Invalid reference proposal identity.'); // NEW
        schemaValid(value.schema); const entities = new Set();
        for (const item of value.changes) {
            assert(!root.TrellisContentPolicy || root.TrellisContentPolicy.isSafeIdentifier(item.entityId) && root.TrellisContentPolicy.isSafeIdentifier(item.candidate?.id), 'Invalid reference item identity.'); // NEW
            assert(typeof item.entityId === 'string' && !entities.has(item.entityId) && item.candidate?.entityId === item.entityId && object(item.candidate.data) && typeof item.candidate.retired === 'boolean', 'Malformed proposal item.'); entities.add(item.entityId);
            validateArtwork(item.candidate);
            validateArtwork(item.base);
            assert(!item.base || item.base.entityId === item.entityId && item.base.kind === item.candidate.kind, 'Proposal base identity mismatch.');
        }
        return value;
    }
    function allocateBinding(store, entity, binding, data = {}) { // CHANGE
        if (store.bindings[entity]) return;
        assert(binding && store.schema[binding.table], 'New reference has no binding.');
        const next = clone(binding), schema = store.schema[binding.table];
        for (const key of schema.pk) if (data[key]?.$ref) { const ref = data[key], parent = store.bindings[ref.$ref]; assert(parent?.key[ref.column] != null, 'Select or map the required parent definition first.'); next.key[key] = parent.key[ref.column]; } // NEW
        const occupied = Object.values(store.bindings).filter(item => item.table === binding.table);
        if (occupied.some(item => equal(item.key, next.key))) {
            assert(schema.pk.length === 1, 'Composite key collision requires explicit identity mapping.');
            const key = schema.pk[0], column = schema.columns.find(c => c.name === key);
            assert(/INT/i.test(column.type), 'A catalog key already exists. Explicitly map its portable identity.'); next.key[key] = Math.max(0, ...occupied.map(item => Number(item.key[key]) || 0)) + 1; // CHANGE
        }
        store.bindings[entity] = next;
    }
    /** Preview is pure. Call again at commit and compare the whole source snapshot before mutation. */
    function review(store, request, selected, resolutions = {}, id = uuid, mappings = {}) { // CHANGE
        validate(store); validateProposal(request); assert(equal(store.schema, request.schema), 'The proposal uses a different reference schema.');
        request = mapProposal(request, mappings); // NEW
        const next = clone(store), changes = [], conflicts = [], heads = store.manifests[store.current].heads;
        const chosen = new Set(selected.map(entity => mappings[entity] || entity)); assert(chosen.size > 0, 'Select at least one proposal item.'); // CHANGE
        for (const entity of chosen) assert(request.changes.some(item => item.entityId === entity), 'Unknown selected proposal item.');
        function bind(item, visiting = new Set()) { // NEW: dependency order is independent of the order an editor selected rows.
            if (!item.candidate.kind.startsWith('table:') || next.bindings[item.entityId]) return; assert(!visiting.has(item.entityId), 'Cyclic new primary-key relationships require explicit identity mapping.'); visiting.add(item.entityId); // NEW
            for (const key of next.schema[item.binding.table].pk) { const ref = item.candidate.data[key]; if (!ref?.$ref || next.bindings[ref.$ref]) continue; const parent = request.changes.find(change => change.entityId === ref.$ref); assert(parent && chosen.has(parent.entityId), 'Select the required parent definition: ' + ref.$ref); bind(parent, visiting); } // NEW
            allocateBinding(next, item.entityId, item.binding, item.candidate.data); visiting.delete(item.entityId); // NEW
        } // NEW
        request.changes.filter(item => chosen.has(item.entityId)).forEach(item => bind(item)); // NEW
        for (const item of request.changes.filter(item => chosen.has(item.entityId))) {
            const current = store.revisions[heads[item.entityId]], incoming = item.candidate;
            assert(!current || current.kind === incoming.kind, 'Portable identity kind mismatch.');
            // An unknown UUID is explicitly adopted as a distinct entity; names and numbers never match identities.
            const result = !current ? { value: clone(revisionFields(incoming)), conflicts: [] } : merge(item.base ? revisionFields(item.base) : undefined, revisionFields(current), revisionFields(incoming), resolutions[item.entityId] || {}); // NEW
            result.conflicts.forEach(conflict => conflicts.push({ entityId: item.entityId, ...conflict }));
            if (!current || !equal(result.value, revisionFields(current))) {
                const nextRevision = revision(item.entityId, incoming.kind, result.value.data, result.value.retired, { ...incoming.provenance, proposalId: request.id, author: request.author }, id);
                if (result.value.artwork) nextRevision.artwork = result.value.artwork;
                changes.push(nextRevision);
            }
        }
        const result = changes.length ? publish(next, changes, id) : next;
        return { store: result, conflicts, selected: [...selected], mappedSelected: [...chosen] }; // CHANGE: decisions retain the submitted identities for idempotency and sender receipts.
    }
    function mapProposal(request, mappings = {}) { // NEW: an owner must explicitly map foreign identities; names and numbers are never sufficient.
        const mapped = clone(request), ids = new Set(); // NEW
        function remap(value) { if (!value || typeof value !== 'object') return; if (value.$ref && mappings[value.$ref]) value.$ref = mappings[value.$ref]; else Object.values(value).forEach(remap); } // NEW
        for (const item of mapped.changes) { // NEW
            const entity = mappings[item.entityId] || item.entityId; assert(!ids.has(entity), 'Two proposal items map to the same identity.'); ids.add(entity); item.entityId = entity; item.candidate.entityId = entity; if (item.base) item.base.entityId = entity; remap(item.candidate.data); if (item.base) remap(item.base.data); // NEW
        } // NEW
        return mapped; // NEW
    } // NEW
    /** Describe a recipe's portable dependency closure without matching foreign definitions by name. */ // CHANGE
    function recipeCopyPlan(source, target, recipeId, id = uuid) { // CHANGE
        validate(source); validate(target); assert(equal(source.schema, target.schema), 'The gardens use different reference schemas.'); // CHANGE
        const sourceHeads = source.manifests[source.current].heads, targetHeads = target.manifests[target.current].heads; // CHANGE
        const original = Object.values(sourceHeads).map(rid => source.revisions[rid]).find(rev => rev.kind === RECIPE_CATALOG && !rev.retired && rev.data.item?.id === recipeId); // CHANGE
        assert(original, 'The source recipe is no longer available.'); // CHANGE
        const item = clone(original.data.item), decoded = catalog(source, RECIPE_CATALOG).items.find(item => item.id === recipeId); // CHANGE
        function tableRef(table, column, value, predicate = () => true) { // CHANGE
            const matches = Object.entries(source.bindings).filter(([entity, binding]) => binding.table === table && sourceHeads[entity] && !source.revisions[sourceHeads[entity]].retired && String(binding.key[column] ?? source.revisions[sourceHeads[entity]].data[column]) === String(value) && predicate(source.revisions[sourceHeads[entity]].data)); // CHANGE
            assert(matches.length === 1, 'A recipe dependency is missing or ambiguous: ' + table + ' ' + value); return { $ref: matches[0][0], column }; // CHANGE
        } // CHANGE
        item.plantId = tableRef('Plants', 'plant_id', decoded.plantId); // CHANGE
        item.methodIds = decoded.methodIds.map(value => tableRef('PlantingMethods', 'method_id', value)); // CHANGE
        item.growthStageKeys = decoded.growthStageKeys.map(value => value === 'mature' ? value : tableRef('PlantGrowthStages', 'stage_key', value, data => data.plant_id?.$ref === item.plantId.$ref || String(data.plant_id) === String(decoded.plantId))); // CHANGE
        const dependencies = new Map(); // CHANGE
        function include(entity) { // CHANGE
            if (dependencies.has(entity)) return; const rev = source.revisions[sourceHeads[entity]]; assert(rev && !rev.retired, 'A required recipe definition is unavailable.'); // CHANGE
            dependencies.set(entity, rev); references(rev.data).forEach(ref => include(ref.$ref)); // CHANGE
            if (rev.data.item && !Object.values(targetHeads).some(rid => target.revisions[rid].kind === rev.kind && target.revisions[rid].data.metadata && !target.revisions[rid].retired)) { const metadata = Object.values(sourceHeads).map(rid => source.revisions[rid]).find(value => value.kind === rev.kind && value.data.metadata && !value.retired); assert(metadata, 'Required catalog metadata is unavailable.'); include(metadata.entityId); } // CHANGE
        } // CHANGE
        references(item).forEach(ref => include(ref.$ref)); // CHANGE
        const methodCategories = new Set(item.methodIds.map(ref => source.revisions[sourceHeads[ref.$ref]].data.method_category_id?.$ref).filter(Boolean)); // CHANGE
        for (const [entity, binding] of Object.entries(source.bindings)) { // CHANGE
            const rev = source.revisions[sourceHeads[entity]]; if (binding.table === 'PlantAllowedMethodCategories' && rev && !rev.retired && rev.data.plant_id?.$ref === item.plantId.$ref && methodCategories.has(rev.data.method_category_id?.$ref)) include(entity); // CHANGE: crop-method compatibility is a required reverse relationship.
        } // CHANGE
        const rows = [...dependencies].map(([entityId, rev]) => { // CHANGE
            const current = target.revisions[targetHeads[entityId]], data = rev.data.item || rev.data; // CHANGE
            const label = data.name || data.plant_name || data.method_name || data.stage_label || data.method_category_name || data.id || rev.kind; // CHANGE
            const choices = Object.entries(targetHeads).filter(([, rid]) => { const value = target.revisions[rid]; return value.kind === rev.kind && !value.retired && !!value.data.item === !!rev.data.item && !!value.data.metadata === !!rev.data.metadata; }).map(([value, rid]) => { const data = target.revisions[rid].data.item || target.revisions[rid].data; return { value, label: data.name || data.plant_name || data.method_name || data.stage_label || data.method_category_name || data.id || value }; }); // CHANGE
            return { entityId, kind: rev.kind, label: String(label), shared: !!current && !current.retired, choices }; // CHANGE
        }); // CHANGE
        return { sourceManifest: source.current, targetManifest: target.current, recipeId, item, dependencies: rows, newRecipeId: 'task_recipe_' + id(), newEntityId: id() }; // CHANGE
    } // CHANGE

    /** Resolve a reusable snapshot only when every dependency already shares a portable identity. No writes or name matching. */ // CHANGE
    function compatibleRecipe(source, target, recipeId, context) { // CHANGE
        const plan = recipeCopyPlan(source, target, recipeId); // CHANGE
        if (plan.dependencies.some(dependency => !dependency.shared)) return null; // CHANGE
        const recipe = resolvePortableValue(target, target.manifests[target.current].heads, plan.item); // CHANGE
        if (Number(recipe.plantId) !== Number(context.plantId) || !recipe.methodIds.includes(context.methodId) || !recipe.growthStageKeys.includes(context.growthStageKey || 'mature')) return null; // CHANGE
        return recipe; // CHANGE
    } // CHANGE

    /** Copy only approved dependencies and a fresh recipe; the caller commits this detached candidate atomically. */ // CHANGE
    function copyRecipe(source, target, plan, mappings = {}, name, id = uuid) { // CHANGE
        assert(source.current === plan.sourceManifest && target.current === plan.targetManifest, 'Garden definitions changed. Review the copy again.'); // CHANGE
        const sourceHeads = source.manifests[source.current].heads, targetHeads = target.manifests[target.current].heads, remap = {}; // CHANGE
        for (const dependency of plan.dependencies) { // CHANGE
            const mapping = mappings[dependency.entityId]; // CHANGE
            if (dependency.shared) remap[dependency.entityId] = dependency.entityId; // CHANGE
            else if (mapping) { assert(dependency.choices.some(choice => choice.value === mapping), 'Choose a valid destination definition.'); remap[dependency.entityId] = mapping; } // CHANGE
        } // CHANGE
        const changes = plan.dependencies.filter(row => !remap[row.entityId]).map(row => { const rev = clone(source.revisions[sourceHeads[row.entityId]]); return { entityId: row.entityId, base: null, candidate: rev, binding: cloneDefined(source.bindings[row.entityId]), dependency: true }; }); // CHANGE
        const item = clone(plan.item); item.id = plan.newRecipeId; item.name = String(name || '').trim(); assert(item.name, 'Task recipe name is required.'); // CHANGE
        delete item.ownerUserId; delete item.ownerName; item.createdAt = new Date().toISOString(); item.updatedAt = item.createdAt; // CHANGE
        const candidate = revision(plan.newEntityId, RECIPE_CATALOG, { item }, false, { source: 'recipe-copy' }, id); // CHANGE
        changes.push({ entityId: candidate.entityId, base: null, candidate }); // CHANGE
        const request = { version: 1, id: id(), author: 'recipe-copy', source: {}, target: {}, note: 'Copy task recipe and approved definitions.', schema: clone(source.schema), changes }; // CHANGE
        const mapped = mapProposal(request, remap), prepared = review(target, mapped, mapped.changes.map(change => change.entityId), {}, id); // CHANGE
        assert(!prepared.conflicts.length, 'Resolve the conflicting definition mappings before copying.'); // CHANGE
        const result = catalog(prepared.store, RECIPE_CATALOG).items.find(recipe => recipe.id === plan.newRecipeId); // CHANGE
        const cropEntity = remap[plan.item.plantId.$ref] || plan.item.plantId.$ref, crop = prepared.store.revisions[prepared.store.manifests[prepared.store.current].heads[cropEntity]]; // CHANGE
        result.plantName = crop.data.plant_name || result.plantName; // CHANGE
        checkRecipeNames(catalog(target, RECIPE_CATALOG)?.items || [], [...(catalog(target, RECIPE_CATALOG)?.items || []), result]); // CHANGE
        const recipes = catalog(prepared.store, RECIPE_CATALOG); recipes.items = recipes.items.map(recipe => recipe.id === result.id ? result : recipe); // CHANGE
        return { store: putCatalog(prepared.store, RECIPE_CATALOG, recipes, { source: 'recipe-copy' }, id), recipe: result }; // CHANGE
    } // CHANGE

    function retire(store, entity, retired, provenance = {}, id = uuid) {
        validate(store); const current = store.revisions[store.manifests[store.current].heads[entity]]; assert(current, 'Unknown reference entity.');
        return publish(store, [{ ...revision(entity, current.kind, current.data, !!retired, provenance, id), ...(current.artwork ? { artwork: current.artwork } : {}) }], id);
    }
    function template(store, id = uuid) {
        validate(store); const heads = clone(store.manifests[store.current].heads), current = id();
        const result = { version: 1, schema: clone(store.schema), bindings: clone(store.bindings), revisions: Object.fromEntries(Object.values(heads).map(rid => [rid, clone(store.revisions[rid])])), manifests: { [current]: { id: current, heads } }, current };
        return validate(result);
    }
    /** A fresh garden has no historical consumers. Carry weather for its chosen city, // NEW
     * and compact creation's intermediate manifests before the first document write. */ // NEW
    function creationSnapshot(store, cityId, id = uuid) { // NEW
        const result = template(store, id), heads = result.manifests[result.current].heads; // NEW
        const selectedCity = Object.entries(result.bindings).find(([entity, binding]) => binding.table === 'Cities' && String(binding.key.city_id) === String(cityId) && heads[entity]); // NEW
        assert(selectedCity && !result.revisions[heads[selectedCity[0]]].retired, 'The selected city is not an active city in the accepted template.'); // CHANGE
        for (const [entity, rid] of Object.entries(heads)) { const rev = result.revisions[rid]; if (/^table:CityWeather/.test(rev.kind) && rev.data.city_id?.$ref !== selectedCity[0]) { delete heads[entity]; delete result.revisions[rid]; delete result.bindings[entity]; } } // NEW
        return validate(result); // NEW
    } // NEW
    function resetInventory(kind, payload) {
        if (payload == null) return payload; // CHANGE: optional catalogs stay absent until their first explicit save.
        const result = clone(payload);
        if (Array.isArray(result.items)) result.items.forEach(item => {
            (OPERATIONAL[kind] || []).forEach(key => delete item[key]);
            if (kind === 'equipment_inventory_json') item.status = 'wishlist';
            if (kind === 'irrigation_catalog_json') { item.stockState = 'unknown'; item.stockQuantity = 0; }
        });
        return result;
    }
    function localToday(timezone, now = new Date()) {
        assert(typeof timezone === 'string' && timezone.length > 0, 'Garden timezone is required to update existing plantings.');
        const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
        const part = type => parts.find(item => item.type === type).value; return part('year') + '-' + part('month') + '-' + part('day');
    }
    function canRecalculate(attrs, tasks, today) {
        if (attrs.tg_completed === '1' || attrs.completed === '1' || attrs.actual_harvest_date || Number(attrs.actual_yield_kg) > 0 || Number(attrs.planting_actual_yield_kg) > 0 || attrs.harvest_actual) return { ok: false, reason: 'Actual work or harvest is recorded.' }; // CHANGE
        if (tasks.some(task => ['DOING', 'DONE'].includes(task.workflow_state) || task.completed === '1')) return { ok: false, reason: 'A task has started or completed.' };
        const dates = [attrs.sow_date, attrs.sow_start, attrs.start_date, attrs.establishment_date, attrs.planting_date, attrs.indoor_start, attrs.transplant_date, attrs.lifespan_start].filter(Boolean); // CHANGE
        if (!dates.length || dates.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date)) return { ok: false, reason: 'The planting start date is missing or ambiguous.' };
        return dates.some(date => date <= today) ? { ok: false, reason: 'The planting start date has arrived.' } : { ok: true };
    }
    function parse(value, fallback) { return value ? (root.TrellisContentPolicy ? root.TrellisContentPolicy.json(value, root.TrellisContentPolicy.LIMITS.diagram) : JSON.parse(value)) : fallback; } // CHANGE: embedded reference stores and message logs share the complete document budget. // NEW
    function logValid(log) { // NEW
        assert(log?.version === 1 && Array.isArray(log.requests) && Array.isArray(log.decisions), 'Invalid reference message log.'); // NEW
        const ids = new Set(); for (const request of log.requests) { validateProposal(request); assert(!ids.has(request.id), 'Duplicate reference request.'); ids.add(request.id); } // NEW
        const decisions = new Set(), items = new Set(); // NEW
        for (const decision of log.decisions) { // NEW
            assert(typeof decision.id === 'string' && !decisions.has(decision.id) && ['accepted', 'declined'].includes(decision.status) && typeof decision.actor === 'string' && Array.isArray(decision.items) && decision.items.length, 'Malformed reference decision.'); decisions.add(decision.id); // NEW
            const request = log.requests.find(item => item.id === decision.proposalId); assert(request, 'Decision proposal is missing.'); // NEW
            for (const item of decision.items) { const key = canonical([decision.proposalId, item]); assert(!items.has(key) && request.changes.some(change => change.entityId === item), 'Duplicate or unknown item decision.'); items.add(key); } // NEW
        } // NEW
        return log; // NEW
    } // NEW
    const DEFAULT_FIELDS = { // CHANGE
        Plants: ['default_planting_method', 'default_planting_method_category', 'days_transplant', 'harvest_window_days', 'spacing_cm', 'spacing_x_cm', 'spacing_y_cm', 'allowed_overhang_pct'],
        Companions: ['layout_template', 'layout_spacing_x_cm', 'layout_spacing_y_cm', 'layout_offset_x_cm', 'layout_offset_y_cm']
    }; // CHANGE
    const DEFAULT_TABLES = new Set(['PlantTaskTemplates', 'VarietyTaskTemplates', 'PlantGrowthStages', 'CompanionSetLayoutDefaults', 'CompanionLayoutGroupDefaults']); // CHANGE
    const CLIMATE_DEFAULTS = new Set(['scheduler_climate_model_defaults_json', 'scheduler_climate_model_plant_overrides_json']); // CHANGE
    const RECIPE_CATALOG = 'task_recipe_library_json', RECIPE_DEFAULTS = 'task_recipe_defaults_json'; // CHANGE
    /** Logical context keys survive independent first saves; portable relationships survive numeric remapping. */ // CHANGE
    function recipeDefaultKey(value) { // CHANGE
        return canonical([Number(value.plantId), value.varietyId == null ? null : Number(value.varietyId), String(value.methodId || '').trim().toLowerCase(), String(value.growthStageKey || '').trim().toLowerCase()]); // CHANGE
    } // CHANGE
    /** Read without calling validate recursively while a candidate manifest is being checked. */ // CHANGE
    function recipeDefaultItems(store, manifestId = store.current) { // CHANGE
        const heads = store.manifests[manifestId].heads; // CHANGE
        return Object.values(heads).map(rid => store.revisions[rid]).filter(row => row.kind === RECIPE_DEFAULTS && !row.retired && row.data.item).map(row => resolvePortableValue(store, heads, row.data.item)); // CHANGE
    } // CHANGE
    /** Encode each assignment dependency explicitly, including crop-scoped grown-for stages. */ // CHANGE
    // Resolve every dependency against this candidate exactly once per batch. The
    // key includes the crop because stage keys can repeat across the collection.
    function recipeIndex(store, heads) {
        const index = new Map();
        const columns = { Plants:'plant_id', PlantingMethods:'method_id', PlantVarieties:'variety_id', PlantGrowthStages:'stage_key' };
        function key(table, value, cropId) { return JSON.stringify([table, String(value), cropId ?? null]); }
        function put(k, entity) { index.set(k, index.has(k) ? null : entity); }
        for (const [entity, rid] of Object.entries(heads)) {
            const row = store.revisions[rid], binding = store.bindings[entity];
            if (row.retired) continue;
            if (row.kind === RECIPE_CATALOG && row.data.item) put(key(RECIPE_CATALOG, row.data.item.id), entity);
            if (!binding || !Object.hasOwn(columns, binding.table)) continue;
            const table = binding.table, column = columns[table];
            const crop = table === 'PlantGrowthStages' || table === 'PlantVarieties'
                ? Number(resolvePortableValue(store, heads, row.data.plant_id)) : null;
            put(key(table, binding.key[column] ?? row.data[column], crop), entity);
        }
        return (table, column, value, cropId) => {
            const entity = index.get(key(table, value, cropId));
            assert(entity, table === RECIPE_CATALOG ? 'The default recipe is unavailable.' :
                'A default recipe dependency is missing or ambiguous: ' + table);
            return { $ref: entity, column };
        };
    }
    function encodeRecipeDefault(store, item, reference) {
        const decoded = resolvePortableValue(store, store.manifests[store.current].heads, item);
        return { ...decoded, plantId: reference('Plants', 'plant_id', decoded.plantId),
            varietyId: decoded.varietyId == null ? null : reference('PlantVarieties', 'variety_id', decoded.varietyId, decoded.plantId),
            methodId: reference('PlantingMethods', 'method_id', decoded.methodId),
            growthStageKey: decoded.growthStageKey === 'mature' ? 'mature' : reference('PlantGrowthStages', 'stage_key', decoded.growthStageKey, decoded.plantId),
            recipeId: reference(RECIPE_CATALOG, 'id', decoded.recipeId) };
    }
    /** No active default may outlive its recipe, compatibility or crop/variety definitions. */ // CHANGE
    function validateRecipeDefaults(store, manifestId = store.current) { // CHANGE
        const defaults = recipeDefaultItems(store, manifestId); // CHANGE
        const records = Object.values(store.manifests[manifestId].heads).map(rid => store.revisions[rid]).filter(row => row.kind === RECIPE_DEFAULTS && !row.retired); // CHANGE
        if (!records.length) return; // CHANGE
        assert(records.some(row => equal(row.data.metadata, { version: 1 })) && !records.some(row => row.data.payload), 'Invalid default recipe catalog version.'); // CHANGE
        if (!defaults.length) return; // CHANGE
        const heads = store.manifests[manifestId].heads, active = Object.entries(heads).filter(([, rid]) => !store.revisions[rid].retired); // CHANGE
        const recipes = active.map(([, rid]) => store.revisions[rid]).filter(row => row.kind === RECIPE_CATALOG && row.data.item).map(row => resolvePortableValue(store, heads, row.data.item)); // CHANGE
        const rows = table => active.filter(([entity]) => store.bindings[entity]?.table === table).map(([entity, rid]) => ({ ...resolvePortableValue(store, heads, store.revisions[rid].data), ...store.bindings[entity].key })); // CHANGE
        const crops = rows('Plants'), varieties = rows('PlantVarieties'), methods = rows('PlantingMethods'), stages = rows('PlantGrowthStages'), seen = new Set(), incompatible = []; // CHANGE
        for (const item of defaults) { // CHANGE
            const key = recipeDefaultKey(item), label = 'crop ' + item.plantId + (item.varietyId == null ? '' : ', variety ' + item.varietyId) + ' / ' + item.methodId + ' / ' + item.growthStageKey; // CHANGE
            assert(item.id && !seen.has(key), 'Only one default recipe may be assigned to ' + label + '.'); seen.add(key); // CHANGE
            assert(crops.some(row => Number(row.plant_id) === Number(item.plantId)), 'The default crop is unavailable: ' + label); // CHANGE
            assert(item.varietyId == null || varieties.some(row => Number(row.variety_id) === Number(item.varietyId) && Number(row.plant_id) === Number(item.plantId)), 'The default variety does not belong to this crop: ' + label); // CHANGE
            assert(methods.some(row => String(row.method_id).trim().toLowerCase() === item.methodId), 'The default planting method is unavailable: ' + label); // CHANGE
            assert(item.growthStageKey === 'mature' || stages.some(row => Number(row.plant_id) === Number(item.plantId) && row.stage_key === item.growthStageKey && row.is_active !== 0 && row.active !== 0), 'The default grown-for stage is unavailable: ' + label); // CHANGE
            const recipe = recipes.find(recipe => recipe.id === item.recipeId); // CHANGE
            if (!(recipe && Number(recipe.plantId) === Number(item.plantId) && recipe.methodIds?.includes(item.methodId) && recipe.growthStageKeys?.includes(item.growthStageKey) && recipe.template?.rules?.length)) incompatible.push(label); // CHANGE
        } // CHANGE
        assert(!incompatible.length, 'Clear or reassign these defaults before deleting their recipe or changing compatibility: ' + incompatible.join('; ')); // CHANGE
    } // CHANGE
    const missingDefault = value => value == null || typeof value === 'string' && !value.trim(); // CHANGE
    const defaultCapabilities = ['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details', 'manage_scope_content']; // CHANGE
    function defaultAccess(owner, capabilities) { // CHANGE
        const grants = new Set(capabilities || []);
        return { create: !!owner || defaultCapabilities.some(capability => grants.has(capability)), replace: !!owner || grants.has('manage_scope_content') };
    } // CHANGE
    function requireDefaultEdit(access, before, after) { // CHANGE
        if (equal(before, after)) return;
        assert(access?.create, 'You do not have permission to save garden defaults.');
        assert(access.replace || missingDefault(before) && !missingDefault(after), 'Only the garden owner or a designated manager can replace an existing default.');
    } // CHANGE
    const GARDEN_DEFAULT_ATTRIBUTES = ['season_extension_defaults_json', RECIPE_CATALOG, RECIPE_DEFAULTS, ...CLIMATE_DEFAULTS]; // CHANGE
    function checkRecipeNames(before, after) { // CHANGE: enforce uniqueness without blocking a save because of old imported duplicates.
        const counts = items => {
            const groups = new Map();
            for (const item of items) {
                const key = canonical([String(item.plantId), String(item.name || '').trim().toLowerCase()]);
                groups.set(key, (groups.get(key) || 0) + 1);
            }
            return groups;
        };
        const previous = counts(before);
        for (const [key, count] of counts(after)) assert(count <= Math.max(1, previous.get(key) || 0), 'A task recipe with this name already exists for this crop.');
    } // CHANGE
    function validateGardenDefaultAttributes(name, before, after, access) { // CHANGE
        assert(GARDEN_DEFAULT_ATTRIBUTES.includes(name), 'Unknown garden defaults.');
        if (name === RECIPE_CATALOG || name === RECIPE_DEFAULTS) { // CHANGE
            const items = value => {
                const payload = parse(value, { items: [] });
                const rows = Array.isArray(payload) ? payload : payload?.items; // CHANGE
                assert(Array.isArray(rows), 'Invalid task recipe library.'); // CHANGE
                const byId = new Map(rows.map(item => [item.id, item])); // CHANGE
                assert(byId.size === rows.length, 'Task recipes need unique stable IDs.'); // CHANGE
                return byId; // CHANGE
            };
            const previous = items(before), next = items(after);
            for (const key of new Set([...previous.keys(), ...next.keys()])) { // CHANGE
                const old = previous.get(key), recipe = next.get(key);
                if (name === RECIPE_CATALOG && recipe && !equal(old, recipe)) assert(recipe.id && typeof recipe.name === 'string' && recipe.name.trim() && Array.isArray(recipe.template?.rules), 'A named task recipe requires a name and task rules.'); // CHANGE
                requireDefaultEdit(access, old, recipe);
            }
            if (name === RECIPE_CATALOG) checkRecipeNames(previous.values(), next.values()); // CHANGE
            return;
        }
        if (CLIMATE_DEFAULTS.has(name)) {
            const previous = parse(before, {}), next = parse(after, {});
            if (name.endsWith('plant_overrides_json')) {
                for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) validateClimateFields(previous[key], next[key], access);
            } else validateClimateFields(previous, next, access);
            return;
        }
        const previous = parse(before, {}); // CHANGE: older diagrams stored the season defaults as a plain map.
        const next = parse(after, { schemaVersion: 1, defaults: {} });
        assert(next.schemaVersion === 1 && object(next.defaults), 'Invalid season-extension defaults.'); // CHANGE
        const saved = object(previous.defaults) ? previous.defaults : previous; // CHANGE
        for (const key of new Set([...Object.keys(saved), ...Object.keys(next.defaults)])) requireDefaultEdit(access, saved[key], next.defaults[key]); // CHANGE
    } // CHANGE
    function validateClimateFields(before, after, access) { // CHANGE
        const previous = before || {}, next = after || {};
        checkDefaultFields(previous, next, ['springFrostRisk', 'weatherNormalsSource', 'forecastBlendWeight0To3Days', 'forecastBlendWeight4To7Days',
            'forecastBlendWeight8To16Days', 'soilGateConsecutiveDays', 'gddCalibrationEnabled', 'annualCrossYearHarvestAllowed'], access);
    } // CHANGE
    function checkDefaultFields(before, after, fields, access, inherited = {}) { // CHANGE
        for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (equal(before[key], after[key])) continue;
            assert(fields.includes(key), 'This save contains changes outside reusable defaults.');
            requireDefaultEdit(access, before[key] ?? inherited[key], after[key]);
        }
    } // CHANGE
    /** Check the actual published difference. Proposal labels and dependency flags confer no authority. */ // CHANGE
    function validateDefaultSave(before, after, access) { // CHANGE
        assert(access?.create, 'You do not have permission to save garden defaults.');
        const oldHeads = before.manifests[before.current].heads, nextHeads = after.manifests[after.current].heads;
        const oldRows = kind => Object.values(oldHeads).map(id => before.revisions[id]).filter(row => row.kind === kind && !row.retired);
        for (const [entity, rid] of Object.entries(nextHeads)) {
            if (oldHeads[entity] === rid) continue;
            const old = before.revisions[oldHeads[entity]], next = after.revisions[rid], kind = next.kind;
            const table = kind.startsWith('table:') ? kind.slice(6) : '';
            assert(!old || old.kind === kind, 'A saved default cannot change its type.');
            assert(equal(old?.artwork, next.artwork), 'Crop artwork requires reference review.');
            if (DEFAULT_FIELDS[table]) {
                assert(old && old.retired === next.retired, 'This save cannot add or remove a crop or companion definition.');
                checkDefaultFields(old.data, next.data, DEFAULT_FIELDS[table], access);
            } else if (table === 'PlantVarieties') {
                assert(old && old.retired === next.retired, 'This save cannot add or remove a variety.');
                const { overrides_json: prior, updated_at: priorUpdatedAt, ...oldIdentity } = old.data, { overrides_json: value, updated_at: nextUpdatedAt, ...nextIdentity } = next.data; // CHANGE: normal variety-default writes update their timestamp without changing variety identity.
                assert(equal(oldIdentity, nextIdentity), 'This save contains changes outside variety defaults.');
                const plant = before.revisions[oldHeads[oldIdentity.plant_id?.$ref]];
                checkDefaultFields(prior?.$json || {}, value?.$json || {}, DEFAULT_FIELDS.Plants, access, plant?.data);
            } else if (DEFAULT_TABLES.has(table)) {
                requireDefaultEdit(access, old && !old.retired ? old.data : undefined, next.retired ? undefined : next.data);
                if (!access.replace && !next.retired && (!old || old.retired)) { // CHANGE: a new numeric ID cannot replace a default for the same crop or set.
                    assert(!newDefaultMatch(before, { candidate: next, binding: after.bindings[entity] }), 'Only the garden owner or a designated manager can replace an existing reusable default.');
                } // CHANGE
                if (!access.replace && table === 'PlantGrowthStages') {
                    assert(!oldRows(kind).some(row => equal(row.data.plant_id, next.data.plant_id)), 'Only the garden owner or a designated manager can change an existing grown-for stage set.');
                }
                if (!access.replace && (table === 'PlantTaskTemplates' || table === 'VarietyTaskTemplates')) {
                    const key = after.bindings[entity].key;
                    const variety = table === 'VarietyTaskTemplates' && oldRows('table:PlantVarieties').find(row => before.bindings[row.entityId].key.variety_id === key.variety_id);
                    const plantId = variety ? before.bindings[variety.data.plant_id?.$ref]?.key.plant_id : key.plant_id;
                    const matches = row => {
                        const saved = before.bindings[row.entityId].key;
                        return String(saved.method_id).trim().toLowerCase() === String(key.method_id).trim().toLowerCase() ||
                            (row.data.method_ids_json?.$json || []).some(id => String(id).trim().toLowerCase() === String(key.method_id).trim().toLowerCase());
                    };
                    assert(!oldRows('table:PlantTaskTemplates').some(row => before.bindings[row.entityId].key.plant_id === plantId && matches(row)) &&
                        !oldRows(kind).some(row => table === 'VarietyTaskTemplates' && before.bindings[row.entityId].key.variety_id === key.variety_id && matches(row)),
                    'Only the garden owner or a designated manager can replace an existing task default.');
                }
            } else if (kind === RECIPE_DEFAULTS && next.data.item) { // CHANGE
                const nextItem = resolvePortableValue(after, nextHeads, next.data.item), oldItem = old && !old.retired ? resolvePortableValue(before, oldHeads, old.data.item) : undefined; // CHANGE
                assert(!old || old.data.item?.id === next.data.item.id, 'A default assignment cannot change identity.'); // CHANGE
                assert(!oldItem || recipeDefaultKey(oldItem) === recipeDefaultKey(nextItem), 'Clear an assignment before changing its context.'); // CHANGE
                const inherited = !oldItem && nextItem.varietyId != null ? recipeDefaultItems(before).find(item => item.varietyId == null && recipeDefaultKey(item) === recipeDefaultKey({ ...nextItem, varietyId: null })) : undefined; // CHANGE
                requireDefaultEdit(access, oldItem || inherited, next.retired ? undefined : nextItem); // CHANGE
                if (!oldItem && !next.retired && !access.replace) assert(!newDefaultMatch(before, { candidate: next }), 'Only the garden owner or a designated manager can replace an existing default.'); // CHANGE
            } else if (kind === RECIPE_CATALOG && next.data.item) {
                const item = next.data.item;
                assert(typeof item.name === 'string' && item.name.trim() && item.template && Array.isArray(item.template.rules), 'A named task recipe requires a name and task rules.');
                assert(!old || old.data.item?.id === item.id, 'This save cannot change a recipe identity.');
                requireDefaultEdit(access, old && !old.retired ? resolvePortableValue(before, oldHeads, old.data.item) : undefined, next.retired ? undefined : resolvePortableValue(after, nextHeads, item)); // CHANGE: encoding an unchanged dependency grants no replacement authority.
            } else if (CLIMATE_DEFAULTS.has(kind) && next.data.payload && !next.retired) {
                const oldPayload = old && !old.retired ? catalog(before, kind) : {}, payload = catalog(after, kind);
                const fields = kind.endsWith('plant_overrides_json') ? new Set([...Object.keys(oldPayload || {}), ...Object.keys(payload || {})]) : [null];
                for (const key of fields) {
                    const previous = (key == null ? oldPayload : oldPayload?.[key]) || {}, updated = (key == null ? payload : payload?.[key]) || {};
                    validateClimateFields(previous, updated, access);
                }
            } else {
                assert([RECIPE_CATALOG, RECIPE_DEFAULTS].includes(kind) && !old && next.data.metadata && equal(next.data.metadata, { version: 1 }), 'This save contains changes outside reusable defaults.'); // CHANGE
            }
        }
        checkRecipeNames(catalog(before, RECIPE_CATALOG)?.items || [], catalog(after, RECIPE_CATALOG)?.items || []); // CHANGE
    } // CHANGE
    /** Compare the logical value for records whose IDs may be allocated independently. */ // CHANGE
    function newDefaultMatch(store, change) { // CHANGE
        if (change.base) return null;
        const incoming = change.candidate, kind = incoming.kind, table = change.binding?.table;
        const rows = Object.values(store.manifests[store.current].heads).map(id => store.revisions[id]).filter(row => row.kind === kind && !row.retired);
        let sameKey, payload;
        if (kind === RECIPE_DEFAULTS && incoming.data.metadata) { // CHANGE: concurrent first assignments share one catalog metadata record.
            const match = rows.find(row => row.data.metadata); return match ? { sameValue: equal(match.data.metadata, incoming.data.metadata) } : null; // CHANGE
        } // CHANGE
        if (table === 'PlantTaskTemplates' || table === 'VarietyTaskTemplates') {
            const field = table === 'PlantTaskTemplates' ? 'plant_id' : 'variety_id';
            const key = change.binding.key;
            sameKey = row => store.bindings[row.entityId].key[field] === key[field] &&
                String(store.bindings[row.entityId].key.method_id).trim().toLowerCase() === String(key.method_id).trim().toLowerCase();
            payload = row => row.data.template_json;
        } else if (table === 'PlantGrowthStages') {
            sameKey = row => equal(row.data.plant_id, incoming.data.plant_id) && row.data.stage_key === incoming.data.stage_key;
            payload = row => { const { created_at, updated_at, ...fields } = row.data; return fields; };
        } else if (table === 'CompanionSetLayoutDefaults') {
            sameKey = row => equal(row.data.crop_set_key, incoming.data.crop_set_key);
            payload = row => row.data.layout_json;
        } else if (table === 'CompanionLayoutGroupDefaults') { // CHANGE
            sameKey = row => equal(row.data.plant_set_key, incoming.data.plant_set_key) && equal(row.data.anchor_plant_id, incoming.data.anchor_plant_id);
            payload = row => row.data.layout_json;
        } else if (kind === RECIPE_DEFAULTS && incoming.data.item) { // CHANGE
            const context = item => canonical([item.plantId, item.varietyId, item.methodId, item.growthStageKey]); // CHANGE
            sameKey = row => row.data.item && context(row.data.item) === context(incoming.data.item); payload = row => row.data.item.recipeId; // CHANGE
        } else if (kind === RECIPE_CATALOG && incoming.data.item) {
            const name = item => String(item?.name || '').trim().toLowerCase();
            sameKey = row => row.data.item && equal(row.data.item.plantId, incoming.data.item.plantId) && name(row.data.item) === name(incoming.data.item);
            payload = row => { const { id, createdAt, updatedAt, ...fields } = row.data.item; return fields; };
        } else return null;
        const match = rows.find(sameKey);
        return match ? { sameValue: equal(payload(match), payload(incoming)) } : null;
    } // CHANGE
    /** Explicit default saves have narrow authority. Other proposals still require an owner decision. */ // CHANGE
    function validateTransition(before, after, policy) { // NEW
        const empty = { version: 1, requests: [], decisions: [] }, oldLog = logValid(parse(before.proposals, empty)), nextLog = logValid(parse(after.proposals, empty)); // NEW
        for (const field of ['requests', 'decisions']) for (const item of oldLog[field]) assert(nextLog[field].some(next => next.id === item.id && equal(next, item)), 'Reference messages and decisions are immutable.'); // NEW
        const requests = nextLog.requests.filter(item => !oldLog.requests.some(old => old.id === item.id)), decisions = nextLog.decisions.filter(item => !oldLog.decisions.some(old => old.id === item.id)); // NEW
        for (const request of requests) assert(policy.editor && request.author === policy.actor && request.target.gardenId === policy.gardenId, 'Only an editor can submit their own proposal to this garden.'); // NEW
        for (const decision of decisions) { // CHANGE
            if (decision.kind !== 'save-defaults') {
                assert(policy.owner && decision.actor === policy.actor, 'Only the receiving garden owner may decide reference changes.');
                continue;
            }
            assert(policy.defaults?.create && decision.actor === policy.actor, 'You do not have permission to save garden defaults.');
            const request = requests.find(item => item.id === decision.proposalId);
            assert(request && request.source.gardenId === policy.gardenId && request.source.pageId === request.target.pageId && request.author === policy.actor &&
                decision.status === 'accepted' && !decision.plantingIds?.length && !Object.keys(decision.mappings || {}).length && !Object.keys(decision.resolutions || {}).length &&
                equal([...decision.items].sort(), request.changes.map(item => item.entityId).sort()), 'A default save must apply only its own local changes.');
        } // CHANGE
        const accepted = decisions.filter(decision => decision.status === 'accepted'); // CHANGE
        const changed = before.references !== after.references, oldStore = before.references ? resolveReference(before.references) : null, next = after.references ? resolveReference(after.references) : null; // CHANGE: compact pointers resolve only within the verified project context.
        if (changed) { // NEW
            assert(next && (policy.owner || oldStore && accepted.length && accepted.every(decision => decision.kind === 'save-defaults')), 'Only the receiving garden owner may accept reference data.'); validate(next); // CHANGE
            if (!oldStore) assert(policy.owner && policy.initializing && !decisions.length, 'Garden references may only be initialized during creation.'); // CHANGE
            else { // NEW
                validate(oldStore); assert(equal(oldStore.schema, next.schema), 'Reference schema changes require a versioned upgrade.'); // NEW
                for (const field of ['revisions', 'manifests', 'bindings']) for (const [key, value] of Object.entries(oldStore[field])) assert(equal(next[field][key], value), 'Saved reference revisions, manifests and bindings are immutable.'); // NEW
                assert(accepted.length, 'Reference changes need an authorized decision.'); // CHANGE
                const values = store => Object.fromEntries(Object.entries(store.manifests[store.current].heads).map(([entity, rid]) => { const rev = store.revisions[rid]; return [entity, { kind: rev.kind, ...revisionFields(rev), provenance: rev.provenance }]; })); // NEW
                let prior = oldStore; const seenManifests = new Set(), seenRevisions = new Set(); // CHANGE
                for (const decision of accepted) { // CHANGE
                    assert(decision.before === prior.current && next.manifests[decision.after], 'The acceptance preview is stale.');
                    const expected = review(prior, nextLog.requests.find(item => item.id === decision.proposalId), decision.items, decision.resolutions || {}, uuid, decision.mappings || {});
                    assert(!expected.conflicts.length, 'An overlapping reference field has no owner resolution.');
                    const actual = { ...prior, current: decision.after, bindings: {} };
                    const heads = next.manifests[decision.after].heads;
                    actual.manifests = { ...prior.manifests, [decision.after]: next.manifests[decision.after] };
                    actual.revisions = { ...prior.revisions };
                    for (const [entity, rid] of Object.entries(heads)) {
                        actual.revisions[rid] = next.revisions[rid]; seenRevisions.add(rid);
                        if (next.bindings[entity]) actual.bindings[entity] = next.bindings[entity];
                    }
                    Object.assign(actual.bindings, prior.bindings);
                    assert(equal(values(expected.store), values(actual)) && equal(expected.store.bindings, actual.bindings), 'Accepted data differs from the reviewed proposal.');
                    if (decision.kind === 'save-defaults') validateDefaultSave(prior, actual, policy.defaults);
                    seenManifests.add(decision.after); prior = actual;
                }
                assert(prior.current === next.current && equal(prior.bindings, next.bindings), 'The acceptance preview is stale.'); // CHANGE
                assert(Object.keys(next.revisions).every(rid => oldStore.revisions[rid] || seenRevisions.has(rid)) && Object.keys(next.manifests).every(mid => oldStore.manifests[mid] || seenManifests.has(mid)), 'Unreviewed reference history was inserted.'); // CHANGE
            } // NEW
        } else for (const decision of decisions.filter(item => item.status === 'accepted')) { // NEW
            assert(oldStore && decision.before === oldStore.current && decision.after === oldStore.current, 'Acceptance must publish its reviewed manifest.'); // NEW
            const expected = review(oldStore, nextLog.requests.find(item => item.id === decision.proposalId), decision.items, decision.resolutions || {}, uuid, decision.mappings || {}); assert(!expected.conflicts.length && expected.store.current === oldStore.current, 'Acceptance omitted reference changes.'); // CHANGE
        } // NEW
        if (next) { // NEW
            for (const kind of CATALOGS) { // NEW
                const stored = parse(after.catalogs?.[kind], null), data = externalReference(parse(after.references, null)) ? mergeOperational(next, kind, stored) : stored; // CHANGE
                if (externalReference(parse(after.references, null)) && stored) assert(equal(stored, operationalOverlay(kind, stored)), 'Reference operational overlays may contain only stock fields and item identities.'); // CHANGE
                if (before.catalogs?.[kind] === after.catalogs?.[kind] && !changed) continue; // NEW
                const accepted = catalog(next, kind); if (!accepted && !data) continue; assert(data && accepted && equal(catalogDefinition(kind, data), catalogDefinition(kind, accepted)), 'Reusable catalog definitions require owner acceptance.'); // CHANGE
            } // NEW
        } // NEW
        return true; // NEW
    } // NEW
    /** Compact operational overlays contain identities and mutable stock fields only. */ // NEW
    function operationalOverlay(kind, payload) { const names = OPERATIONAL[kind] || []; return { version: payload?.version || 1, items: (payload?.items || []).map(item => Object.fromEntries(['id', ...names].filter(key => item[key] !== undefined).map(key => [key, clone(item[key])]))).filter(item => Object.keys(item).length > 1) }; } // NEW
    function mergeOperational(store, kind, overlay) { const result = clone(catalog(store, kind)); if (!result) return result; if (result.items) for (const item of result.items) { const update = overlay?.items?.find(value => value.id === item.id); for (const key of OPERATIONAL[kind] || []) if (update?.[key] !== undefined) item[key] = clone(update[key]); } return result; } // NEW
    root.TrellisReferenceCore = Object.freeze({ ATTR, PROPOSALS, PIN, CATALOGS, OPERATIONAL, UNSUPPORTED_GARDEN_FORMAT, requireGarden, canonical, equal, clone, freeze, uuid, identifier, references, validate, newStore, capture, project, rowByKey, publish, revision, catalogDefinition, equipmentChanges, equipmentApproval, putCatalog, putCatalogBatch, catalog, merge, proposal, validateProposal, review, mapProposal, recipeCopyPlan, compatibleRecipe, copyRecipe, retire, template, creationSnapshot, resetInventory, localToday, canRecalculate, validateTransition, logValid, externalReference, registerSnapshot, registerSnapshotAsync, resolveReference, cachedSnapshot, snapshotDigest, operationalOverlay, mergeOperational, defaultAccess, requireDefaultEdit, validateDefaultSave, newDefaultMatch, GARDEN_DEFAULT_ATTRIBUTES, validateGardenDefaultAttributes }); // CHANGE
})(globalThis); // NEW
