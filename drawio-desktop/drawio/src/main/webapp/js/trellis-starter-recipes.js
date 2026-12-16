/** Materialize editable starter recipes once, when local defaults create a garden. */
(function (root) {
    'use strict';
    const methods = {
        'direct_sow.field': 'Field',
        'direct_sow.pre_germinated': 'Pre-germinated',
        'direct_sow.plug': 'Plug',
        'transplant.indoor': 'Indoor start',
        'transplant.outdoor': 'Outdoor nursery',
        'transplant.purchased': 'Purchased plant',
        'transplant.cutting': 'Cutting'
    };
    const types = { prep:'bed_preparation', sow:'direct_sowing', start:'seedling_starting',
        transplant:'transplanting', harden:'hardening_off', thin:'thinning_check', harvest:'harvesting' };

    function picking(guide, stage) {
        const key = stage.stage_key;
        if (key === 'mature' || key.startsWith('mature_')) return guide.harvest;
        if (key === 'green_garlic' || key === 'scallion' || key === 'spring_onion')
            return 'Pull tender plants while the green tops are upright and bulbs are small';
        if (/^baby_root|^bunching_roots/.test(key)) return 'Test a few young roots for size and tenderness before lifting the row';
        if (/^baby_pickling|^small_slicer/.test(key)) return 'Snip firm small cucumbers before the seed cavity enlarges';
        if (key === 'new_potatoes') return 'Feel under the edge of the hill and lift only a few tender tubers';
        if (key === 'early') return 'Lift a sample while the skin is tender. Use promptly instead of curing for storage';
        if (key === 'baby') return 'Harvest a small sample while growth is compact and tender';
        if (key === 'microgreens') return 'Cut clean stems above the medium when the first true leaves emerge';
        if (/shoot|tips/.test(key)) return 'Clip tender growing tips above a node and leave lower leaves to regrow';
        if (/leaf|greens|bunching|sprig/.test(key)) return 'Select tender outer leaves and keep the growing center intact';
        if (key === 'snow_pods') return 'Pick flat pods before peas swell';
        if (/snap_pods|green_shell/.test(key)) return 'Pick tender filled pods while they are still green';
        if (/green_mature|^green$/.test(key)) return 'Pick firm full-sized fruit before the final color change';
        if (key === 'cut_and_come_again') return 'Clip outer stems above the growing point and leave young stems for the next cut';
        return 'Check for ' + stage.stage_label.toLowerCase() + ' size before the full crop matures. ' + guide.harvest;
    }

    function rulesFor(plant, method, stage, guide, taskTypes) {
        const rules = [], perennial = !!Number(plant.perennial);
        const field = method === 'direct_sow.field' || method === 'direct_sow.pre_germinated';
        const ready = method === 'direct_sow.plug' || method === 'transplant.purchased';
        const cutting = method === 'transplant.cutting', micro = stage.stage_key === 'microgreens';
        const anchor = field ? 'SOW' : 'TRANSPLANT';
        const name = plant.plant_name;
        function add(id, title, instructions, stage, offset = 0) {
            // Choose by authored job, never by keywords in translated instructions.
            const specialized = {
                prep: micro && 'tray_preparation',
                start: cutting && 'rooting_cuttings',
                sow: ['bulb sets', 'cloves', 'corms', 'seed potatoes', 'seed yam pieces', 'rhizome pieces'].includes(guide.stock) && 'bulb_planting',
                care: micro ? 'seedling_inspection' : guide.taskTypeId,
                support: 'trellising', cure: 'curing', followup: 'establishment_inspection', season: 'seasonal_inspection'
            }[id];
            const type = [specialized, types[id], 'general'].find(candidate => candidate && taskTypes.has(candidate));
            const rule = { id, title: title + ' · {plant}', instructions: instructions + '.',
                startAnchorStage: stage, startOffsetDays: Math.abs(offset),
                startOffsetDirection: offset < 0 ? 'before' : 'after',
                endMode: 'fixed_days', durationDays: 1, repeatMode: 'none' };
            if (taskTypes.has(type)) rule.taskTypeId = type;
            if (id === 'harvest') Object.assign(rule, { endMode:'anchor_range', endAnchorStage:'HARVEST_END', durationDays:null });
            rules.push(rule);
        }
        if (!field && !ready) {
            const start = cutting ? 'Root cuttings' : method === 'transplant.indoor' ? 'Start indoors' : 'Start in nursery';
            const lead = perennial ? -Math.max(14, Number(plant.days_transplant) || 35) : 0;
            add('start', start, cutting ? 'Set healthy cuttings in moist, free-draining medium' :
                'Start ' + name + ' in a clean tray and label the batch', 'SOW', lead);
            if (!cutting && !micro) add('harden', 'Harden off', 'Gradually increase outdoor exposure and shelter from harsh weather', anchor, -7);
        }
        const spacing = Math.round(Number(plant.spacing_x_cm || plant.spacing_cm) * Number(stage.spacing_ratio || 1) * 10) / 10;
        const prep = name === 'Water Spinach' ? 'Confirm local cultivation rules before obtaining planting stock and prepare a contained bed' :
            micro ? 'Level a clean tray of fresh growing medium' :
            'Mark planting positions ' + spacing + ' cm apart and check drainage';
        add('prep', micro ? 'Prepare tray' : 'Prepare site', prep, anchor, -3);
        if (field) {
            const label = guide.stock || 'seed';
            const instruction = name === 'Water Spinach' ? guide.care :
                method.endsWith('pre_germinated') ? 'Place sprouted ' + label + ' gently without damaging new roots' :
                'Plant ' + label + ' in the prepared ' + (micro ? 'tray' : 'bed') + ' and water lightly';
            add('sow', guide.stock ? 'Plant ' + label : 'Sow', instruction, anchor);
        } else {
            add('transplant', 'Plant out', 'Set ' + (guide.stock || 'rooted plants') + ' in place and water the root zone', anchor);
        }
        if (micro) {
            add('care', 'Inspect seedlings', 'Check moisture, light and airflow across the tray', anchor, 2);
        } else {
            const when = Math.max(2, Math.min(14, Math.round(Number(plant.days_maturity) * (stage.gdd_ratio || 1) / 4)));
            add('care', 'Check ' + (perennial ? 'establishment' : 'growth'), guide.care, anchor, when);
            if (name === 'Tomato') add('support', 'Install support', 'Position a cage or stake before roots spread', anchor, 0);
            if (perennial) {
                const woody = plant.crop_category === 'Fruit trees';
                const follow = woody ? 'Check tree ties and the root flare. Plan formative pruning for the local season' :
                    'Check for fresh growth and inspect for ' + String(plant.pests || 'pests').split(/[;,]/)[0].toLowerCase();
                add('followup', 'Review new growth', follow, anchor, 42);
                const cue = stage.stage_key === 'young_tree_establishment' ?
                    'Favor root and scaffold growth over carrying fruit this season' :
                    'Check local timing for ' + stage.stage_label.toLowerCase() + '. Once established, use this cue. ' + guide.harvest;
                add('season', 'Review seasonal care', cue, anchor, 90);
            }
        }
        if (!perennial) {
            add('harvest', 'Harvest ' + stage.stage_label.toLowerCase(), picking(guide, stage), 'HARVEST_START');
            if (stage.stage_key === 'mature' && ['Sweet Potato','Garlic','Shallot','Onion','Winter Squash'].includes(name))
                add('cure', 'Check curing', 'Separate damaged produce and check airflow around the curing crop', 'HARVEST_END', 1);
        }
        return rules;
    }

    function create(tables, registry) {
        const library = [], defaults = [], types = new Set((registry?.items || []).map(t => t.id));
        for (const p of tables.Plants || []) {
            const guide = root.TrellisStarterCare?.[p.plant_name];
            if (!guide || !Object.hasOwn(guide, 'care')) continue;
            const plantId = Number(p.plant_id);
            const groups = new Set(tables.PlantAllowedMethodCategories.filter(r => r.plant_id === plantId).map(r => r.method_category_id));
            const stages = tables.PlantGrowthStages.filter(r => r.plant_id === plantId && Number(r.active));
            for (const m of tables.PlantingMethods) {
                const method = m.method_id;
                if (!methods[method] || !groups.has(m.method_category_id)) continue;
                for (const stage of stages) {
                    const key = stage.stage_key;
                    // Abbreviations can be shared or missing in personal databases.
                    const id = ['starter_plant', plantId, method, key].join('_');
                    const rules = rulesFor(p,method,stage,guide,types);
                    library.push({ id, name: [p.plant_name, methods[method], stage.stage_label].join(' · '),
                        plantId, plantName:p.plant_name, methodIds:[method], growthStageKeys:[key],
                        growthStageLabels:[stage.stage_label], template:{ version:2, rules },
                        ownerName:'Trellis', ownerUserId:'', sourceUrl:guide.url });
                    defaults.push({ id:'default_' + id, plantId, varietyId:null,
                        methodId:method, growthStageKey:key, recipeId:id });
                }
            }
        }
        return library.length ? {
            task_recipe_library_json: { version:1, items:library },
            task_recipe_defaults_json: { version:1, items:defaults }
        } : {};
    }
    root.TrellisStarterRecipes = { create };
})(globalThis);
