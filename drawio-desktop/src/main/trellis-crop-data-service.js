/** Desktop crop generation: provider calls only, with no database or filesystem writes. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-crop-contract.js';
import '../../drawio/src/main/webapp/js/trellis-crop-data-core.js';
import artSpec from '../../drawio/src/main/webapp/js/trellis-crop-art-v1.json' with { type: 'json' };
import { jsonRequest } from './trellis-city-data-service.js';

const C = globalThis.TrellisCropContract, core = globalThis.TrellisCropDataCore;
const clean = (value, limit = 20000) => { if (typeof value !== 'string' || value.length > limit) throw new Error('Crop input is missing or too long.'); return value.trim(); };
const singular = token => token.endsWith('ies') && token.length > 4 ? token.slice(0, -3) + 'y' : token.endsWith('oes') && token.length > 4 ? token.slice(0, -2) : token.endsWith('s') && !token.endsWith('ss') && token.length > 3 ? token.slice(0, -1) : token;
const tokens = text => new Set(core.nameKey(text).replaceAll(',', ' ').split(/\s+/).filter(word => word.length > 1).map(singular).filter(word => !C.nonIdentityTokens.includes(word)));
const overlap = (left, right) => [...left].filter(word => right.has(word)).length;

/** Port the seeder's raw-commodity ranking; branded and unrelated foods cannot win. */
export function bestFood(plant, alias, foods) {
    const a = tokens(alias), p = tokens(plant), wanted = new Set([...a, ...p]);
    return foods.flatMap(food => {
        const description = core.nameKey(food.description), d = tokens(description), priority = C.foodPriorities[food.dataType];
        if (priority === undefined || /branded|babyfood|restaurant|fast food/.test(description) || !description.includes('raw') && /cooked|canned|fried|prepared|juice/.test(description)) return [];
        if (!wanted.size || overlap(wanted, d) < (wanted.size >= 2 ? 2 : 1)) return [];
        const score = 100 - priority * 10 + 5 * overlap(a, d) + 3 * overlap(p, d) - (/canned|cooked|frozen|dried|juice|sauce|babyfood/.test(description) ? 25 : 0);
        return score >= 90 ? [{ food, score }] : [];
    }).sort((a, b) => b.score - a.score)[0]?.food || null;
}
export function foodValues(food) {
    const values = {};
    for (const item of food.foodNutrients || []) {
        const nutrient = item.nutrient || {}, name = core.nameKey(nutrient.name), amount = item.amount ?? item.value;
        for (const key of Object.keys(C.nutrientIds)) if (!(key in values) && (C.nutrientIds[key].some(id => [String(nutrient.id), String(nutrient.number)].includes(id)) || C.nutrientNames[key].every(token => name.includes(token)))) {
            if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) values[key] = core.round(amount, 4);
        }
    }
    return values;
}

/** One renderer owns one cancellable request; the editor orchestrates sequential batches. */
export function createCropDataService({ identities, fetcher = fetch, readConfig = async () => ({}), now = () => new Date() }) {
    const jobs = new Map(), same = (a, b) => !!a && !!b && a.identityId === b.identityId && a.generation === b.generation;
    function cancel(owner) { jobs.get(owner)?.controller.abort(); jobs.delete(owner); }
    identities.onChange(() => { for (const [owner, job] of jobs) if (!same(job.session, identities.session())) cancel(owner); });
    return { cancel, async request(owner, method, input = {}, progress = () => {}) {
        if (method === 'cancel') { if (!input.requestId || jobs.get(owner)?.id === input.requestId) cancel(owner); return { ok: true }; }
        if (!['suggest', 'generate', 'illustrate'].includes(method)) throw new Error('Unsupported crop generation operation.');
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(input.requestId || '')) throw new Error('Invalid crop request identifier.');
        const session = await identities.requireReadySession(); cancel(owner);
        const job = { id: input.requestId, session, controller: new AbortController() }; jobs.set(owner, job);
        const signal = job.controller.signal;
        function guard() { signal.throwIfAborted(); if (!same(session, identities.session())) throw new Error('The active profile changed. Reopen the crop editor.'); }
        const stage = message => { guard(); progress({ requestId: job.id, message }); };
        const request = (url, params, init) => jsonRequest(fetcher, url, params, signal, init, url.includes('api.openai.com') ? 300000 : 60000); // CHANGE: crop reasoning remains cancellable without the weather timeout.
        let key = '';
        try {
            key = await identities.cropDataKey(session, 'openai'); guard();
            if (!key) throw new Error('Add an OpenAI key in Extras → API keys before generating crops.');
            if (method === 'illustrate') {
                const { model, size, quality, background, output_format } = artSpec;
                const name = clean(input.name, 200);
                if (!name || input.role && !['seedling','growing','harvest','thumbnail'].includes(input.role)) throw Error('Choose a crop and valid illustration.');
                const subject = role => role === 'harvest' && input.perennial === true ? artSpec.perennial : artSpec[role];
                const layout = input.role ? 'One isolated image. ' + subject(input.role) : artSpec.layout.replace(/\{(\w+)\}/g, (_, role) => subject(role));
                const prompt = artSpec.prompt.replace('{layout}', () => layout).replace('{name}', () => name);
                stage('Illustrating ' + name + '…');
                const result = await jsonRequest(fetcher, 'https://api.openai.com/v1/images/generations', null, signal, {
                    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type':'application/json' },
                    body: JSON.stringify({ model, size, quality, background, output_format, prompt })
                }, 300000, 1);
                guard();
                const bytes = result?.data?.[0]?.b64_json;
                if (typeof bytes !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(bytes)) throw Error('No illustration was returned.');
                return 'data:image/webp;base64,' + bytes;
            }
            const config = await readConfig(), model = config.openai_model || 'gpt-5.5', effort = config.openai_reasoning_effort || 'high';
            /** Strict structured output gets one repair attempt; provider errors never include bodies or secrets. */
            async function generate(schema, name, system, data, validate = value => core.validateSchema(value, schema)) {
                let repair = '';
                for (let attempt = 0; attempt < 2; attempt++) {
                    guard();
                    const response = await request('https://api.openai.com/v1/responses', null, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, reasoning: { effort }, input: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(data) + repair }], text: { format: { type: 'json_schema', name, strict: true, schema } } }) });
                    guard();
                    try {
                        if (response.status === 'incomplete') throw new Error('The response was incomplete.');
                        const text = response.output_text || (response.output || []).flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text;
                        const result = JSON.parse(text || 'null'); core.validateSchema(result, schema); validate(result); return result;
                    } catch (error) { if (attempt) throw new Error('Generated data failed validation. Retry generation.'); repair = '\nRepair this validation problem: ' + error.message; }
                }
            }
            if (method === 'suggest') {
                stage('Suggesting a crop list…');
                const schema = { type: 'object', additionalProperties: false, properties: { crops: { type: 'array', items: { type: 'string', minLength: 1 } } }, required: ['crops'] };
                const result = await generate(schema, 'trellis_crop_list', 'Suggest crop names matching the request. Return crop species, not cultivars. Do not invent a requested count. The user reviews the list before generation.', { request: clean(input.request), notes: clean(input.notes || '') });
                const crops = [...new Set(result.crops.map(name => clean(name, 200)).filter(Boolean))];
                if (!crops.length) throw new Error('No crops suggested. Refine the request.');
                guard(); return { crops };
            }
            const name = clean(input.name, 200), notes = clean(input.notes || ''), sources = (input.sources || []).map(source => clean(source, 2000));
            if (!name || !Array.isArray(input.methods) || !input.methods.length) throw new Error('Choose a crop name and a catalog with planting methods.');
            const methods = input.methods.map(method => ({ method_id: clean(method.method_id, 200), method_category_id: clean(method.method_category_id, 200), method_name: clean(method.method_name || '', 200), tasks_required_json: method.tasks_required_json }));
            stage(`Generating ${name}…`);
            const crop = input.only ? core.validateCrop(input.crop, methods) : await generate(C.plantSchema, 'trellis_crop_row', 'Create complete, realistic crop data for a general temperate home garden unless notes specify a region. Follow the field guide. Use supplied notes first and horticultural estimates for missing data. Links are references only and have not been fetched: do not claim otherwise. Use supplied source strings or explicitly identify estimates in provenance. Return harvest-form growth stages, including Mature with timing and yield ratios 1; do not return lifecycle milestones. Do not estimate nutrition in this response.', { crop: { name, notes, sources }, trellis_field_guide: C.fieldGuide, fixed_methods: methods, allowed_provenance_references: [...sources, notes].filter(Boolean) }, result => core.validateCrop(result, methods));
            crop.row.plant_name = name; // NEW: the reviewed request, not a model rename, owns crop identity.
            const bundle = { crop, profiles: core.maturityProfiles(crop.row), nutrition: null, templates: [], warnings: [], provenance: { source: 'crop-generator', generatedAt: now().toISOString(), model, reasoningEffort: effort, sources, notes, linksFetched: false, fieldSources: crop.provenance.field_sources, estimated: true } };
            if (input.only && !['nutrition', 'templates'].includes(input.only)) throw new Error('Unsupported crop retry step.'); // NEW
            if (input.only !== 'templates') { // NEW: retry optional stages without regenerating reviewed crop fields.
            stage(`Looking up nutrition for ${name}…`);
            try {
                let food = null, values = {}, fdcKey = await identities.cropDataKey(session, 'fdc'); guard();
                if (!fdcKey) { fdcKey = 'DEMO_KEY'; bundle.warnings.push('FoodData Central uses the shared demo quota. Add a profile key for a private quota.'); }
                const aliases = [...new Set([...(C.foodAliases[core.nameKey(name)] || []), name, `${name}, raw`, ...crop.nutrition_aliases])];
                try {
                    for (const alias of aliases) {
                        const result = await request('https://api.nal.usda.gov/fdc/v1/foods/search', { api_key: fdcKey, query: alias, pageSize: '50', dataType: 'Foundation,SR Legacy,Survey (FNDDS)' });
                        const candidate = bestFood(name, alias, result.foods || []);
                        if (!candidate || !Number.isSafeInteger(candidate.fdcId)) continue;
                        const detail = await request(`https://api.nal.usda.gov/fdc/v1/food/${candidate.fdcId}`, { api_key: fdcKey });
                        const found = foodValues(detail); if (Object.keys(found).length < 5) continue;
                        food = { ...candidate, ...detail }; values = found; break;
                    }
                } catch { guard(); bundle.warnings.push('FoodData Central was unavailable; nutrition estimates were attempted.'); }
                finally { fdcKey = ''; }
                const measured = new Set(Object.keys(values)), missing = Object.keys(C.nutrientIds).filter(key => !measured.has(key));
                let sourceNote = 'Auto-matched raw generic produce; review before treating as curated.';
                if (missing.length) {
                    const estimate = await generate(C.nutritionSchema, 'trellis_nutrition_estimate', 'Estimate conservative raw edible-portion nutrition per 100g for the fixed nutrient keys. Clearly identify this as an estimate. Return finite nonnegative values. This is crop reference data, not dietary advice.', { plant: crop.row, nutrition_aliases: aliases }, value => { for (const amount of Object.values(value.values)) if (amount < 0) throw new Error('Nutrition must be nonnegative.'); });
                    values = { ...estimate.values, ...values }; sourceNote += ' OpenAI estimates: ' + missing.join(', ') + '. ' + estimate.source_note;
                    bundle.warnings.push('Nutrition includes estimates. Review the source notes.');
                }
                bundle.nutrition = { mapping: { fdc_id: food?.fdcId || null, fdc_description: food?.description || 'OpenAI estimated raw edible portion', fdc_data_type: food?.dataType || 'OpenAI estimate', food_form: 'raw', match_confidence: food ? 'medium' : 'low', match_status: 'pending', source_url: food ? 'https://fdc.nal.usda.gov/download-datasets/' : null, source_note: sourceNote }, values: Object.entries(values).map(([nutrient_key, amount]) => ({ nutrient_key, amount_per_100g: core.round(amount, 4), source_fdc_id: measured.has(nutrient_key) ? food.fdcId : null })) };
            } catch { guard(); bundle.warnings.push('Nutrition unavailable. Existing nutrition will be preserved; retry nutrition to add it.'); }
            } // NEW
            if (input.includeTemplates) for (const method of methods.filter(method => crop.allowed_method_ids.includes(method.method_id))) {
                stage(`Drafting ${name}: ${method.method_name || method.method_id} instructions…`);
                let template; // CHANGE: an invalid optional method template must not fail the crop's core data.
                try { template = input.only === 'templates' && input.templates?.find(item => item.method_id === method.method_id)?.template ? core.clone(input.templates.find(item => item.method_id === method.method_id).template) : core.taskTemplate(method); } // CHANGE: instruction retries preserve edited timing.
                catch { guard(); bundle.warnings.push(`Template unavailable for ${method.method_id}; existing data is preserved.`); continue; } // NEW
                let instructionsUnavailable = false; // NEW
                try {
                    const instructions = await generate(C.instructionSchema, 'trellis_task_instructions', 'Write clear crop-specific task instructions for exactly the supplied rule IDs. Do not change timing. Source URLs must be drawn from supplied sources only. Identify estimates in sourceNote.', { plant: crop.row, method, rules: template.rules, sources, notes }, result => {
                        if (result.rules.length !== template.rules.length || new Set(result.rules.map(rule => rule.id)).size !== template.rules.length || result.rules.some(rule => !template.rules.some(base => base.id === rule.id) || !rule.instructions.trim() || !rule.sourceNote.trim() || rule.sourceUrls.some(url => !sources.includes(url)))) throw new Error('Instruction IDs or sources do not match.');
                    });
                    for (const rule of template.rules) { const item = instructions.rules.find(value => value.id === rule.id); rule.instructions = item.instructions; rule.instructionProvenance = { status: 'draft', sourceUrls: item.sourceUrls, sourceNote: item.sourceNote }; }
                } catch { guard(); instructionsUnavailable = true; bundle.warnings.push(`Instructions unavailable for ${method.method_id}; an existing template is preserved, otherwise the deterministic schedule is retained.`); } // CHANGE
                bundle.templates.push({ method_id: method.method_id, template, instructionsUnavailable }); // CHANGE
            }
            guard(); return bundle;
        } finally { key = ''; if (jobs.get(owner) === job) jobs.delete(owner); }
    } };
}
