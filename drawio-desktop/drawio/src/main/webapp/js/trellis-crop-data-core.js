/** Pure crop validation and scoped bundle persistence shared by desktop and editor. */ // NEW
(function (root) {
    'use strict';
    const contract = root.TrellisCropContract;
    const clone = value => JSON.parse(JSON.stringify(value));
    const nameKey = value => String(value || '').trim().normalize('NFKC').toLowerCase();
    const assert = (ok, message) => { if (!ok) throw new Error(message); };

    /** Validate provider responses again after user edits, without coercing invalid numbers. */
    function validateSchema(value, schema, path = 'Crop') {
        const types = [].concat(schema.type || []);
        const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
        assert(!types.length || types.includes(type) || type === 'number' && types.includes('integer') && Number.isInteger(value), `${path}: invalid value type.`);
        if (type === 'number') assert(Number.isFinite(value), `${path}: enter a finite number.`);
        if (schema.enum) assert(schema.enum.includes(value), `${path}: choose an allowed value.`);
        if (type === 'string' && schema.minLength) assert(value.trim().length >= schema.minLength, `${path}: a value is required.`);
        if (type === 'array') value.forEach((item, index) => validateSchema(item, schema.items, `${path}[${index + 1}]`));
        if (type === 'object') {
            for (const key of schema.required || []) assert(Object.hasOwn(value, key), `${path}: ${key} is required.`);
            for (const [key, item] of Object.entries(value)) {
                assert(schema.additionalProperties !== false || Object.hasOwn(schema.properties || {}, key), `${path}: unexpected ${key}.`);
                if (schema.properties?.[key]) validateSchema(item, schema.properties[key], `${path}.${key}`);
            }
        }
        return value;
    }

    /** Preserve Python's even-integer rounding for deterministic maturity profiles. */
    function round(value, places = 0) {
        const factor = 10 ** places, scaled = value * factor, low = Math.floor(scaled);
        return (Math.abs(scaled - low - 0.5) < 1e-10 ? low + low % 2 : Math.round(scaled)) / factor;
    }
    function maturityProfiles(row) {
        return contract.profiles.map(profile => ({ variety_name: profile.variety_name, maturity_class: profile.maturity_class,
            overrides: profile.multiplier === 1 ? {} : Object.fromEntries(['days_maturity', 'gdd_to_maturity'].filter(key => typeof row[key] === 'number' && Number.isFinite(row[key])).map(key => [key, round(row[key] * profile.multiplier, key === 'days_maturity' ? 0 : 2)])) }));
    }

    /** Physiological and referential checks supplement the strict response schema. */
    function validateCrop(result, methods) {
        validateSchema({ ...result, row: Object.fromEntries(Object.entries(result.row).filter(([key]) => Object.hasOwn(contract.plantSchema.properties.row.properties, key))) }, contract.plantSchema); // CHANGE: newer manual climate fields stay editable without weakening the provider schema.
        const row = result.row, categories = new Set(methods.map(method => method.method_category_id)), ids = new Set(methods.map(method => method.method_id));
        assert(row.plant_name.trim(), 'Plant name is required.');
        for (const [key, [min, max]] of Object.entries(contract.plantRanges)) assert(row[key] >= min && row[key] <= max, `${key} must be between ${min} and ${max}.`); // NEW: exported seeder hard ranges.
        for (const key of ['annual', 'biennial', 'perennial', 'direct_sow', 'transplant', 'succession', 'overwinter_ok']) assert([0, 1].includes(row[key]), `${key} must be 0 or 1.`);
        assert(row.annual + row.biennial + row.perennial === 1, 'Choose exactly one crop lifecycle.');
        assert(row.lifespan_years >= (row.perennial ? 3 : row.biennial ? 2 : 1), 'Lifespan does not match the lifecycle.');
        assert(row.perennial || row.gdd_to_maturity > 0, 'GDD to maturity must be positive.');
        for (const key of ['days_germ', 'days_transplant', 'days_maturity', 'harvest_window_days', 'yield_per_plant_kg']) assert(row[key] >= 0, `${key} must be nonnegative.`);
        for (const key of ['spacing_cm', 'spacing_x_cm', 'spacing_y_cm', 'veg_height_cm', 'veg_diameter_cm']) assert(row[key] > 0, `${key} must be positive.`);
        const temperatures = ['tmin_c', 'topt_low_c', 'topt_high_c', 'tmax_c'].map(key => row[key]);
        assert(temperatures.every((value, index) => index === 0 || value >= temperatures[index - 1]), 'Growth temperatures must be ordered.');
        assert(result.allowed_method_categories.length && result.allowed_method_categories.every(id => categories.has(id)), 'Choose supported method categories.');
        assert(result.allowed_method_ids.length && result.allowed_method_ids.every(id => ids.has(id)), 'Choose supported planting methods.');
        assert(result.allowed_method_ids.includes(row.default_planting_method), 'The default method must be allowed.');
        assert(methods.some(method => method.method_id === row.default_planting_method && method.method_category_id === row.default_planting_method_category), 'Default method category does not match.');
        assert(result.allowed_method_ids.every(id => result.allowed_method_categories.includes(methods.find(method => method.method_id === id).method_category_id)), 'Allowed methods must belong to enabled categories.');
        const stages = result.growth_stages, keys = stages.map(stage => stage.stage_key);
        assert(new Set(keys).size === keys.length && keys.includes('mature'), 'Growing stages require unique keys and Mature.');
        assert(stages.filter(stage => stage.is_default === 1).length === 1 && stages.some(stage => stage.is_default === 1 && stage.active === 1), 'Choose one active default stage.');
        for (const stage of stages) {
            assert(/^[a-z][a-z0-9_]*$/.test(stage.stage_key) && !contract.lifecycleStages.includes(stage.stage_key), 'Use harvest-form stage keys, not lifecycle milestones.');
            for (const key of ['gdd_ratio', 'yield_ratio', 'spacing_ratio', 'plant_diameter_ratio', 'plant_height_ratio']) assert(stage[key] === null || stage[key] > 0, `${stage.stage_label}: ${key} must be positive.`);
            if (stage.stage_key === 'mature') assert(stage.gdd_ratio === 1 && stage.yield_ratio === 1, 'Mature timing and yield ratios must be 1.');
        }
        return result;
    }

    /** Return one deterministic schedule per concrete method; only guidance is model-generated. */
    function taskTemplate(method) {
        const library = contract.taskLibraries[method.method_category_id === 'direct_sow' ? 'direct_sow' : 'transplant'];
        let required = method.tasks_required_json || {};
        if (typeof required === 'string') required = JSON.parse(required);
        const rules = contract.taskOrder.filter(id => id === 'harvest' || required[id]).map(id => {
            const override = typeof required[id] === 'object' && required[id] ? clone(required[id]) : {};
            if (override.offsetDays != null && override.startOffsetDays == null) override.startOffsetDays = override.offsetDays;
            if (override.offsetDirection && !override.startOffsetDirection) override.startOffsetDirection = override.offsetDirection;
            delete override.offsetDays; delete override.offsetDirection;
            return { ...clone(library[id]), ...override, id };
        });
        return { version: 2, rules };
    }

    /** Validate edited extras and natural keys before opening a writer. */ // NEW
    function validateBundle(bundle, methods) { // NEW
        validateCrop(bundle.crop, methods);
        const unique = (rows, key, label) => { assert(Array.isArray(rows) && new Set(rows.map(key)).size === rows.length, `${label} require unique keys.`); };
        unique(bundle.profiles, row => nameKey(row.variety_name), 'Maturity profiles');
        for (const profile of bundle.profiles) {
            assert(nameKey(profile.variety_name) && contract.profiles.some(item => item.maturity_class === profile.maturity_class), 'Enter a profile name and valid maturity class.');
            for (const [key, value] of Object.entries(profile.overrides)) assert(['days_maturity', 'gdd_to_maturity'].includes(key) && typeof value === 'number' && Number.isFinite(value) && value >= 0 && (key !== 'days_maturity' || Number.isInteger(value)), 'Profile timing overrides must be nonnegative numbers.'); // CHANGE: lifespan-only perennial profiles may have zero timing budgets.
        }
        if (bundle.nutrition) {
            const { mapping, values } = bundle.nutrition;
            assert(mapping.food_form === 'raw' && ['low', 'medium', 'high', 'reviewed'].includes(mapping.match_confidence) && ['pending', 'reviewed', 'missing'].includes(mapping.match_status), 'Choose valid nutrition review metadata.');
            assert(mapping.fdc_id === null || Number.isSafeInteger(mapping.fdc_id) && mapping.fdc_id > 0, 'FoodData Central ID must be a positive whole number or blank.');
            unique(values, row => row.nutrient_key, 'Nutrition values');
            for (const row of values) assert(contract.nutrients.some(item => item.nutrient_key === row.nutrient_key) && typeof row.amount_per_100g === 'number' && Number.isFinite(row.amount_per_100g) && row.amount_per_100g >= 0 && (row.source_fdc_id === null || Number.isSafeInteger(row.source_fdc_id) && row.source_fdc_id > 0), 'Nutrition requires known nutrients, nonnegative amounts and valid source IDs.');
        }
        unique(bundle.templates, row => row.method_id, 'Task templates');
        for (const item of bundle.templates) {
            assert(bundle.crop.allowed_method_ids.includes(item.method_id), 'Template method must be enabled for this crop.');
            unique(item.template.rules, row => row.id, 'Template rules');
            const schema = contract.templateSchema.properties.rules.items;
            for (const rule of item.template.rules) {
                validateSchema(Object.fromEntries(Object.entries(rule).filter(([key]) => Object.hasOwn(schema.properties, key))), schema, 'Task rule');
                for (const key of ['startOffsetDays', 'endAnchorOffsetDays', 'repeatCutoffOffsetDays']) assert(rule[key] >= 0, 'Task offsets must be nonnegative.');
                assert(rule.repeatEveryDays > 0 && rule.repeatTimes > 0 && (rule.durationDays === null || rule.durationDays >= 0), 'Task intervals and durations must be valid.');
            }
        }
        return bundle;
    }

    /** Save only allowlisted tables using the existing captured SQL context, never the shared DB. */
    async function saveBundles(context, entries, methods, check = () => {}) {
        assert(entries.length, 'Select at least one generated crop.');
        const names = entries.map(entry => nameKey(entry.bundle.crop.row.plant_name));
        assert(entries.filter(entry => entry.plantId).length === new Set(entries.filter(entry => entry.plantId).map(entry => entry.plantId)).size, 'A crop cannot be updated twice in one save.'); // NEW
        assert(new Set(names).size === names.length, 'Selected crops have duplicate names.');
        for (const entry of entries) validateBundle(entry.bundle, methods); // CHANGE
        const bridge = context.bridge, schema = context.store.schema;
        for (const table of ['Plants', 'PlantVarieties', 'PlantGrowthStages', 'PlantAllowedMethodCategories']) assert(schema[table], `This catalog lacks ${table}. Use a current garden catalog or edit manually.`); // NEW
        assert(schema.PlantGrowthStages.columns.some(column => column.name === 'yield_ratio'), 'This catalog lacks growth-stage yield ratios. Use a current garden catalog.'); // NEW
        const quote = key => { assert(/^[A-Za-z_][A-Za-z0-9_]*$/.test(key), 'Invalid column.'); return '"' + key + '"'; };
        const { dbId } = await bridge.open('', { readOnly: false });
        const query = async (sql, values = []) => (await bridge.query(dbId, sql, values)).rows;
        let transaction = false;
        /** Natural keys retain IDs and avoid removing custom rows absent from generation. */
        async function upsert(table, row, key) {
            assert(['Plants', 'PlantAllowedMethodCategories', 'PlantVarieties', 'PlantGrowthStages', 'NutritionNutrients', 'PlantNutritionMappings', 'PlantNutritionValues', 'PlantTaskTemplates'].includes(table) && schema[table], `This catalog lacks ${table}.`);
            const columns = schema[table].columns.map(column => column.name);
            const where = Object.keys(key).map(name => `${quote(name)} = ?`).join(' AND '), existing = (await query(`SELECT * FROM ${quote(table)} WHERE ${where}`, Object.values(key)))[0];
            const now = new Date().toISOString(); // NEW: generated rows obey existing timestamp constraints.
            row = { ...row, ...(columns.includes('updated_at') ? { updated_at: now } : {}) }; // NEW
            const payload = Object.fromEntries(Object.entries({ ...row, ...key }).filter(([name]) => columns.includes(name) && !schema[table].pk.includes(name)));
            if (existing) {
                const keys = Object.keys(payload);
                if (keys.length) await bridge.exec(dbId, `UPDATE ${quote(table)} SET ${keys.map(name => `${quote(name)} = ?`).join(',')} WHERE ${where}`, [...Object.values(payload), ...Object.values(key)]);
                return { ...existing, ...payload };
            }
            const insert = Object.fromEntries(Object.entries({ ...(columns.includes('created_at') ? { created_at: now } : {}), ...row, ...key }).filter(([name]) => columns.includes(name))); // CHANGE
            await bridge.exec(dbId, `INSERT INTO ${quote(table)} (${Object.keys(insert).map(quote).join(',')}) VALUES (${Object.keys(insert).map(() => '?').join(',')})`, Object.values(insert));
            return (await query(`SELECT * FROM ${quote(table)} WHERE ${where}`, Object.values(key)))[0];
        }
        try {
            context.guard(); check(); await bridge.exec(dbId, 'BEGIN;'); transaction = true;
            const saved = [];
            for (const entry of entries) {
                const { bundle } = entry, row = bundle.crop.row;
                const current = entry.plantId ? (await query('SELECT * FROM Plants WHERE plant_id = ?', [entry.plantId]))[0] : null;
                if (entry.plantId) assert(current && (!entry.baseline || JSON.stringify(current) === entry.baseline), 'The crop changed. Reopen the editor before saving.');
                const collision = (await query('SELECT plant_id, plant_name FROM Plants')).find(item => nameKey(item.plant_name) === nameKey(row.plant_name) && item.plant_id !== entry.plantId);
                assert(!collision, `${row.plant_name} already exists. Use single crop to update it.`);
                const plant = await upsert('Plants', row, entry.plantId ? { plant_id: entry.plantId } : { plant_name: row.plant_name }), plant_id = plant.plant_id;
                await bridge.exec(dbId, 'DELETE FROM PlantAllowedMethodCategories WHERE plant_id = ?', [plant_id]);
                for (const method_category_id of new Set(bundle.crop.allowed_method_categories)) await upsert('PlantAllowedMethodCategories', {}, { plant_id, method_category_id });
                for (const variety of bundle.profiles) await upsert('PlantVarieties', { maturity_class: variety.maturity_class, overrides_json: JSON.stringify(variety.overrides) }, { plant_id, variety_name: variety.variety_name });
                if (bundle.crop.growth_stages.some(stage => stage.is_default)) await bridge.exec(dbId, 'UPDATE PlantGrowthStages SET is_default = 0 WHERE plant_id = ?', [plant_id]);
                for (const stage of bundle.crop.growth_stages) await upsert('PlantGrowthStages', stage, { plant_id, stage_key: stage.stage_key });
                if (bundle.nutrition) {
                    for (const nutrient of contract.nutrients) {
                        if (!(await query('SELECT nutrient_key FROM NutritionNutrients WHERE nutrient_key = ?', [nutrient.nutrient_key])).length) await upsert('NutritionNutrients', nutrient, { nutrient_key: nutrient.nutrient_key });
                    }
                    await upsert('PlantNutritionMappings', bundle.nutrition.mapping, { plant_id, food_form: bundle.nutrition.mapping.food_form }); // CHANGE: preserve nutrition mappings for other food forms.
                    for (const value of bundle.nutrition.values) await upsert('PlantNutritionValues', value, { plant_id, nutrient_key: value.nutrient_key });
                }
                for (const template of bundle.templates) await upsert('PlantTaskTemplates', { template_json: JSON.stringify(template.template) }, { plant_id, method_id: template.method_id });
                saved.push(plant);
            }
            context.guard(); check();
            context.setProvenance?.({ source: 'crop-generator', crops: entries.map(entry => ({ plantName: entry.bundle.crop.row.plant_name, ...entry.bundle.provenance, ...(entry.artwork ? { artwork: entry.artwork } : {}), warnings: entry.bundle.warnings })) });
            await bridge.exec(dbId, 'COMMIT;'); transaction = false;
            return saved;
        } catch (error) { if (transaction) await bridge.exec(dbId, 'ROLLBACK;').catch(() => {}); throw error; }
        finally { try { context.setProvenance?.({}); } catch { /* Scope may have been invalidated. */ } await bridge.close(dbId); }
    }
    root.TrellisCropDataCore = Object.freeze({ nameKey, clone, round, validateSchema, validateCrop, validateBundle, maturityProfiles, taskTemplate, saveBundles }); // CHANGE
})(globalThis);
