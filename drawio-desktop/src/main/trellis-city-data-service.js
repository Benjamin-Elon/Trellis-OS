/** Desktop city generation. Provider secrets and raw daily history never leave this service. */ // NEW
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const DAY = 86400000, BASE = 5;
const URLS = Object.freeze({ lookup: 'https://geocoding-api.open-meteo.com/v1/search', monthly: 'https://power.larc.nasa.gov/api/temporal/monthly/point', daily: 'https://archive-api.open-meteo.com/v1/archive', forecast: 'https://api.open-meteo.com/v1/forecast', openai: 'https://api.openai.com/v1/responses' });
const FROST = ['last_spring_frost', 'first_fall_frost'];
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
/** Match Python round(), including its even-integer tie rule used by the seeder. */
export function seedRound(value) { const lower = Math.floor(value); return value - lower === 0.5 ? lower + (lower % 2 ? 1 : 0) : Math.round(value); }
function number(value, min = -100, max = 70) { const n = typeof value === 'number' ? value : NaN; if (!Number.isFinite(n) || n < min || n > max) throw new Error('Weather data contains missing or invalid values.'); return n; }
function iso(value) { return new Date(value).toISOString().slice(0, 10); }
function days(start, end) { const values = []; for (let t = Date.parse(start); t < Date.parse(end); t += DAY) values.push(iso(t)); return values; }
function doy(day) { const [, month, date] = day.split('-').map(Number); return Math.round((Date.UTC(2001, month - 1, month === 2 && date === 29 ? 28 : date) - Date.UTC(2001, 0, 1)) / DAY) + 1; }
function percentile(values, p) { if (!values.length) return null; const sorted = [...values].sort((a, b) => a - b), pos = (sorted.length - 1) * p, low = Math.floor(pos); return seedRound(sorted[low] * (1 - pos + low) + sorted[Math.min(low + 1, sorted.length - 1)] * (pos - low)); }

/** Complete years only: do not quietly shift the baseline when a provider lacks data. */
export function cityHistoryWindow(years, today = new Date()) {
    if (![3, 5, 10].includes(years)) throw new Error('Choose 3, 5, or 10 history years.');
    const endYear = today.getUTCFullYear() - 1, startYear = endYear - years + 1;
    return { years, startYear, endYear, startDate: `${startYear}-01-01`, endDate: `${endYear}-12-31` };
}

/** NASA monthly arithmetic mirrors summarize_city_monthly_weather in the Python seeder. */
export function summarizeMonthly(payload, window, fetchedAt, timezone) {
    const parameters = payload?.properties?.parameter;
    const lows = Array.from({ length: 12 }, () => []), highs = lows.map(() => []), annual = [], rows = [];
    if (!parameters) throw new Error('NASA monthly history is unavailable.');
    for (let year = window.startYear; year <= window.endYear; year++) {
        let total = 0;
        for (let month = 1; month <= 12; month++) {
            const key = `${year}${String(month).padStart(2, '0')}`, lo = number(parameters.T2M_MIN?.[key]), hi = number(parameters.T2M_MAX?.[key]), avg = number(parameters.T2M?.[key]);
            if (lo > hi || avg < lo || avg > hi) throw new Error('NASA monthly temperature values are inconsistent.');
            const precipitation = number(parameters.PRECTOTCORR?.[key], 0, 100000);
            const gdd = Math.max(0, avg - BASE) * new Date(Date.UTC(year, month, 0)).getUTCDate(); total += gdd;
            lows[month - 1].push(lo); highs[month - 1].push(hi);
            rows.push({ weather_month: `${year}-${String(month).padStart(2, '0')}`, provider: 'nasa-power', dataset: 'nasa-power-monthly', timezone, temp_min_c: lo, temp_max_c: hi, temp_mean_c: avg, precipitation_mm: precipitation, gdd_base_5c: Math.round(gdd * 100) / 100, fetched_at: fetchedAt, source_url: 'https://power.larc.nasa.gov/' }); // CHANGE: seeder stores monthly GDD to two decimal places.
        }
        annual.push(total);
    }
    const fields = { gdd_annual: seedRound(mean(annual)), gdd_base_c: BASE };
    lows.forEach((values, i) => { fields[`avg_monthly_low_c${i + 1}`] = seedRound(mean(values)); fields[`avg_monthly_high_c${i + 1}`] = seedRound(mean(highs[i])); });
    return { fields, rows };
}

/** Each complete half-year contributes one seasonal event; frost-free seasons are reported separately.
 * Southern spring is July–December. Feb 29 maps to Feb 28 on Trellis's non-leap calendar.
 * Percentiles describe observed frost events, with explicit warnings for censored/no-event seasons. */
export function summarizeFrost(payload, window, latitude) {
    const daily = payload?.daily, observations = new Map();
    if (!Array.isArray(daily?.time) || !Array.isArray(daily.temperature_2m_min)) throw new Error('Daily frost history is unavailable.');
    daily.time.forEach((day, i) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || iso(Date.parse(day)) !== day || observations.has(day)) throw new Error('Daily weather dates are invalid or duplicated.');
        try { observations.set(day, number(daily.temperature_2m_min[i])); } catch { observations.set(day, null); }
    });
    const fields = {}, seasons = {}, warnings = [];
    FROST.forEach((prefix, index) => {
        const secondHalf = index === 0 ? latitude < 0 : latitude >= 0, events = [];
        let complete = 0, frostFree = 0;
        for (let year = window.startYear; year <= window.endYear; year++) {
            const dates = days(`${year}-${secondHalf ? '07' : '01'}-01`, secondHalf ? `${year + 1}-01-01` : `${year}-07-01`);
            if (!dates.every(day => observations.has(day) && observations.get(day) !== null)) continue;
            complete++;
            const frosts = dates.filter(day => observations.get(day) <= 0).map(doy);
            if (!frosts.length) frostFree++; else events.push(index === 0 ? Math.max(...frosts) : Math.min(...frosts));
        }
        seasons[index === 0 ? 'spring' : 'fall'] = { complete, withFrost: events.length, frostFree, incomplete: window.years - complete };
        if (!complete) throw new Error('Daily history does not contain complete frost seasons.');
        for (const p of [10, 50, 90]) fields[`${prefix}_p${p}_doy`] = percentile(events, p / 100);
        fields[`${prefix}_doy`] = fields[`${prefix}_p50_doy`];
        if (complete < window.years) warnings.push(`Some ${index === 0 ? 'spring' : 'fall'} seasons were incomplete and excluded.`);
        if (frostFree) warnings.push(`${frostFree} ${index === 0 ? 'spring' : 'fall'} seasons had no observed frost; percentiles use seasons with frost only. Missing dates use monthly inference.`);
        if (events.length && events.length < 10) warnings.push(`${index === 0 ? 'Spring' : 'Fall'} frost percentiles use only ${events.length} annual samples and are rough estimates.`);
    });
    return { fields, seasons, warnings, checksum: createHash('sha256').update(JSON.stringify([...observations])).digest('hex') };
}

/** Validate location data before constructing fixed provider URLs. No renderer-supplied URLs are used. */
function location(value) {
    const result = {};
    for (const key of ['city_name', 'country_name', 'country_code', 'region_name', 'region_code', 'timezone']) { result[key] = clean(value?.[key]); if (result[key].length > 200) throw new Error('Location text is too long.'); }
    result.region_name ||= 'Unspecified';
    result.latitude = number(value?.latitude, -66.5, 66.5); result.longitude = number(value?.longitude, -180, 180);
    if (!result.city_name || !result.country_name || !result.timezone) throw new Error('Choose a city with a country and timezone.');
    try { new Intl.DateTimeFormat('en', { timeZone: result.timezone }).format(); } catch { throw new Error('The city timezone is invalid.'); }
    return result;
}

const regionCodes = Object.fromEntries('British Columbia:BC|Alberta:AB|Manitoba:MB|New Brunswick:NB|Newfoundland and Labrador:NL|Nova Scotia:NS|Ontario:ON|Prince Edward Island:PE|Quebec:QC|Saskatchewan:SK|Northwest Territories:NT|Nunavut:NU|Yukon:YT|Alabama:AL|Alaska:AK|Arizona:AZ|Arkansas:AR|California:CA|Colorado:CO|Connecticut:CT|Delaware:DE|Florida:FL|Georgia:GA|Hawaii:HI|Idaho:ID|Illinois:IL|Indiana:IN|Iowa:IA|Kansas:KS|Kentucky:KY|Louisiana:LA|Maine:ME|Maryland:MD|Massachusetts:MA|Michigan:MI|Minnesota:MN|Mississippi:MS|Missouri:MO|Montana:MT|Nebraska:NE|Nevada:NV|New Hampshire:NH|New Jersey:NJ|New Mexico:NM|New York:NY|North Carolina:NC|North Dakota:ND|Ohio:OH|Oklahoma:OK|Oregon:OR|Pennsylvania:PA|Rhode Island:RI|South Carolina:SC|South Dakota:SD|Tennessee:TN|Texas:TX|Utah:UT|Vermont:VT|Virginia:VA|Washington:WA|West Virginia:WV|Wisconsin:WI|Wyoming:WY|District of Columbia:DC'.split('|').map(pair => pair.split(':')));
function geography(row) { return location({ city_name: row.name, country_name: row.country, country_code: row.country_code, region_name: row.admin1 || 'Unspecified', region_code: ['CA', 'US'].includes(row.country_code) ? regionCodes[row.admin1] || '' : '', latitude: row.latitude, longitude: row.longitude, timezone: row.timezone }); }

/** Fixed, bounded JSON requests. Errors intentionally omit response bodies, headers and secrets. */
export async function jsonRequest(fetcher, target, params, signal, init = {}, timeoutMs = 60000, attempts = 3) { // CHANGE: a manual address search makes a single request.
    const url = new URL(target); if (params) url.search = new URLSearchParams(params).toString();
    for (let attempt = 0; attempt < attempts; attempt++) { // CHANGE
        signal.throwIfAborted();
        let response;
        try { response = await fetcher(url.href, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), redirect: 'error' }); } // CHANGE
        catch { signal.throwIfAborted(); throw new Error('Provider request failed or timed out. Retry generation.'); }
        if ([429, 502, 503, 504].includes(response.status) && attempt + 1 < attempts) { await response.body?.cancel?.(); await delay(Math.min(5, Math.max(1, Number(response.headers?.get('retry-after')) || attempt + 1)) * 1000, undefined, { signal }); continue; } // CHANGE
        if (!response.ok) { await response.body?.cancel?.(); throw new Error(`Provider request failed (HTTP ${response.status}).`); } // CHANGE: release failed responses without reading potentially sensitive provider bodies.
        let text = '';
        if (response.body?.getReader) {
            const reader = response.body.getReader(); let length = 0; const chunks = [];
            try { for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength; if (length > 4 * 1024 * 1024) throw new Error('Provider response is too large.'); chunks.push(Buffer.from(value)); } text = Buffer.concat(chunks).toString('utf8'); }
            finally { await reader.cancel().catch(() => {}); }
        } else { text = await response.text(); if (text.length > 4 * 1024 * 1024) throw new Error('Provider response is too large.'); }
        signal.throwIfAborted();
        try { return JSON.parse(text); } catch { throw new Error('Provider returned invalid JSON.'); }
    }
}

/** Fetch and validate the current forecast as an optional generation stage. */
function forecastRows(payload, now, timezone) {
    const daily = payload?.daily;
    if (!Array.isArray(daily?.time) || !daily.time.length || daily.time.length > 16) throw new Error('Forecast is unavailable.');
    const seen = new Set();
    return daily.time.map((day, i) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || iso(Date.parse(day)) !== day || seen.has(day)) throw new Error('Forecast dates are invalid.'); seen.add(day);
        const lo = number(daily.temperature_2m_min?.[i]), hi = number(daily.temperature_2m_max?.[i]); if (lo > hi) throw new Error('Forecast temperatures are inconsistent.');
        const row = { forecast_date: day, run_timestamp: now, provider: 'open-meteo', model: 'best_match', timezone, temp_min_c: lo, temp_max_c: hi, temp_mean_c: (lo + hi) / 2, source_url: 'https://open-meteo.com/' };
        for (const [field, source, maximum] of [['precipitation_mm', 'precipitation_sum', 100000], ['rain_mm', 'rain_sum', 100000], ['precipitation_probability_max', 'precipitation_probability_max', 100], ['et0_fao_evapotranspiration_mm', 'et0_fao_evapotranspiration', 1000]]) row[field] = daily[source]?.[i] == null ? null : number(daily[source][i], 0, maximum);
        return row;
    });
}

/** Optional benchmark classification uses the seeder's prompt and strict two-field schema. */ // NEW
async function labelCity(request, city, climate, config, key) { // NEW
    const schema = { // NEW
        type: 'object', additionalProperties: false, // NEW
        properties: { is_major_city: { type: 'integer', enum: [0, 1] }, climate_band: { type: 'string', enum: ['hot', 'temperate', 'cold'] } }, // NEW
        required: ['is_major_city', 'climate_band'] // NEW
    }; // NEW
    const body = { // NEW
        model: config.openaiModel, reasoning: { effort: config.openaiReasoningEffort }, // NEW
        input: [ // NEW
            { role: 'system', content: 'You classify cities for Trellis crop-model benchmark selection. Return whether the city is a major city and one broad agricultural climate band. Use major city to mean a nationally or regionally important population center likely to have reliable weather and agronomic reference data.' }, // NEW
            { role: 'user', content: JSON.stringify({ city: { ...city, ...climate }, rules: { is_major_city: '1 for major city, otherwise 0', climate_band: ['hot', 'temperate', 'cold'], labels_only: true } }) } // NEW
        ], // NEW
        text: { format: { type: 'json_schema', name: 'trellis_city_benchmark_label', strict: true, schema } } // NEW
    }; // NEW
    const payload = await request(URLS.openai, null, { // NEW
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) // NEW
    }); // NEW
    const text = payload.output_text || (payload.output || []).flatMap(row => row.content || []).find(row => row.type === 'output_text')?.text; // NEW
    const value = JSON.parse(text || 'null'); // NEW
    if (![0, 1].includes(value?.is_major_city) || !['hot', 'temperate', 'cold'].includes(value?.climate_band)) throw new Error('Invalid city labels.'); // NEW
    return { is_major_city: value.is_major_city, climate_band: value.climate_band }; // NEW
} // NEW

/** NEW: keep only display text, locality and an editable point from Photon. */
function addressMatches(payload) {
    if (!Array.isArray(payload?.features)) throw Error('Invalid address response.');
    const matches = [], seen = new Set();
    for (const feature of payload.features) {
        const p = feature?.properties, point = feature?.geometry;
        if (!p || point?.type !== 'Point' || !Array.isArray(point.coordinates)) continue;
        const [lng, lat] = point.coordinates;
        if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 85.05112878 || Math.abs(lng) > 180) continue;
        const field = key => typeof p[key] === 'string' ? p[key].trim().slice(0, 120) : '';
        const city = field('city') || (['city','town','village'].includes(p.type) && field('name')) || field('county');
        const street = [field('housenumber'), field('street')].filter(Boolean).join(' ');
        const label = [...new Set([street || field('name'), city, field('state'), field('postcode'), field('country')].filter(Boolean))].join(', ');
        const key = JSON.stringify([label, lat, lng]);
        if (!label || seen.has(key)) continue;
        seen.add(key);
        matches.push({label, lat, lng, city, region:field('state'), country:field('country'), code:field('countrycode').toUpperCase()});
        if (matches.length === 5) break;
    }
    return matches;
}

/** NEW: use the same GDD and frost calculations as City Manager without sending street data,
 * requesting forecasts or consulting credentials. POWER's dates use local solar time. */
async function gardenClimate(request, input, today, stage) {
    const latitude = +number(input.lat, -85.05112878, 85.05112878).toFixed(1);
    const longitude = +number(input.lng, -180, 180).toFixed(1);
    const history = cityHistoryWindow(10, today), fetchedAt = today.toISOString();
    const params = {latitude, longitude, community:'AG', format:'JSON'};
    stage('Loading ten years of monthly weather…');
    const monthly = summarizeMonthly(await request(URLS.monthly, {...params, parameters:'T2M,T2M_MAX,T2M_MIN,PRECTOTCORR',
        start:history.startYear, end:history.endYear}), history, fetchedAt, 'LST');
    stage('Calculating frost dates…');
    const daily = await request('https://power.larc.nasa.gov/api/temporal/daily/point', {...params,
        parameters:'T2M_MIN', 'time-standard':'LST', start:history.startYear+'0101', end:history.endYear+'1231'});
    const minima = daily?.properties?.parameter?.T2M_MIN;
    if (!minima) throw Error('NASA daily history is unavailable.');
    const time = days(history.startDate, (history.endYear + 1)+'-01-01');
    const frost = summarizeFrost({daily:{time, temperature_2m_min:time.map(day=>minima[day.replaceAll('-','')])}}, history, latitude);
    return { city:{latitude, longitude, ...monthly.fields, ...frost.fields}, monthly:monthly.rows,
        provenance:{source:'nasa-power', history, fetchedAt, frostSeasons:frost.seasons, dailyChecksum:frost.checksum}, warnings:frost.warnings };
}

/** Jobs belong to one renderer and authenticated login generation. Network waits never hold the identity queue. */
export function createCityDataService({ identities, fetcher = fetch, readConfig = async () => ({}), now = () => new Date() }) {
    const jobs = new Map();
    let nextSearch = 0; // NEW: limit the public geocoder across desktop windows.
    const sameSession = (left, right) => !!left && !!right && left.identityId === right.identityId && left.generation === right.generation;
    function cancel(owner) { const job = jobs.get(owner); job?.controller.abort(new Error('City generation was cancelled.')); jobs.delete(owner); }
    identities.onChange(() => { for (const [owner, job] of jobs) if (!sameSession(job.session, identities.session())) cancel(owner); });
    return {
        cancel,
        async request(owner, method, input = {}, progress = () => {}) {
            if (method === 'cancel') { if (!input.requestId || jobs.get(owner)?.id === input.requestId) cancel(owner); return { ok: true }; }
            if (!['lookup', 'generate', 'address', 'climate'].includes(method)) throw new Error('Unsupported city data operation.'); // CHANGE
            if (!/^[A-Za-z0-9_-]{1,80}$/.test(input.requestId || '')) throw new Error('Invalid city request identifier.');
            const session = await identities.requireReadySession(); cancel(owner);
            const job = { session, id: input.requestId, controller: new AbortController() }; jobs.set(owner, job);
            const signal = job.controller.signal;
            function guard() { signal.throwIfAborted(); if (!sameSession(session, identities.session())) throw new Error('The active profile changed. Reopen City Manager.'); }
            function stage(message) { guard(); progress({ requestId: job.id, message }); }
            const request = (target, params, init) => jsonRequest(fetcher, target, params, signal, init);
            try {
                if (method === 'address') { // NEW
                    const q = clean(input.query);
                    if (q.length < 3 || q.length > 240) throw Error('Enter an address or place name (3–240 characters).');
                    if (Date.now() < nextSearch) throw Error('Wait a second before searching again.');
                    nextSearch = Date.now() + 1000;
                    const result = await jsonRequest(fetcher, 'https://photon.komoot.io/api/', {q, limit:5}, signal,
                        {headers:{'User-Agent':'TrellisOS Desktop (garden location search)'}}, 15000, 1);
                    guard();
                    return {matches:addressMatches(result)};
                }
                if (method === 'climate') { // NEW
                    const result = await gardenClimate(request, input, now(), stage);
                    guard();
                    return result;
                }
                if (method === 'lookup') {
                    const city = clean(input.city), country = clean(input.country), region = clean(input.region);
                    if (!city || !country || [city, country, region].some(value => value.length > 200)) throw new Error('Enter city and country; region/state is optional.');
                    stage('Finding matching cities…');
                    const payload = await request(URLS.lookup, { name: city, count: '100', language: 'en', format: 'json' });
                    const locations = (payload.results || []).filter(row => [row.country, row.country_code].some(value => normalized(value) === normalized(country)) && (!region || [row.admin1, regionCodes[row.admin1]].some(value => normalized(value) === normalized(region)))).flatMap(row => { try { return [geography(row)]; } catch { return []; } }).slice(0, 30);
                    guard(); return { locations };
                }
                const city = location(input.location), window = cityHistoryWindow(input.historyYears, now()), fetchedAt = now().toISOString();
                stage(`Fetching NASA monthly history (${window.startYear}–${window.endYear})…`);
                const monthly = summarizeMonthly(await request(URLS.monthly, { parameters: 'T2M,T2M_MAX,T2M_MIN,PRECTOTCORR', community: 'AG', latitude: String(city.latitude), longitude: String(city.longitude), format: 'JSON', start: String(window.startYear), end: String(window.endYear) }), window, fetchedAt, city.timezone);
                const warnings = ['Weather is gridded and may differ from your garden’s microclimate.'], provenance = { source: 'city-generator', fetchedAt, history: window, gddBaseC: BASE, monthlyProvider: 'nasa-power', dailyProvider: 'open-meteo', dailyDataset: 'era5-land', frostDefinition: 'daily minimum <= 0 C', percentileDefinition: 'linear interpolation of complete seasons with observed frost' };
                let frost = {}, forecast = [], labels = {};
                stage('Calculating frost dates from daily history…');
                try {
                    const result = summarizeFrost(await request(URLS.daily, { latitude: String(city.latitude), longitude: String(city.longitude), timezone: city.timezone, start_date: window.startDate, end_date: window.endDate, daily: 'temperature_2m_min', models: 'era5_land' }), window, city.latitude);
                    frost = result.fields; provenance.frostSeasons = result.seasons; provenance.dailyChecksum = result.checksum; warnings.push(...result.warnings); provenance.frostStatus = 'calculated';
                } catch { guard(); provenance.frostStatus = 'unavailable'; warnings.push('Daily history unavailable. Existing frost dates are preserved; missing dates use monthly inference.'); }
                stage('Fetching the 16-day forecast…');
                try { forecast = forecastRows(await request(URLS.forecast, { latitude: String(city.latitude), longitude: String(city.longitude), timezone: city.timezone, forecast_days: '16', daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,rain_sum,precipitation_probability_max,et0_fao_evapotranspiration', models: 'best_match' }), fetchedAt, city.timezone); }
                catch { guard(); warnings.push('Forecast unavailable. Existing forecast records are preserved and may be stale.'); }
                stage('Checking optional city labels…');
                let key = '';
                try {
                    key = await identities.cityDataKey(session); guard();
                    if (!key) throw new Error('No key');
                    const config = await readConfig();
                    provenance.openaiModel = config.openai_model || 'gpt-5.5'; provenance.openaiReasoningEffort = config.openai_reasoning_effort || 'high'; // NEW: retain the configured label model alongside weather provenance.
                    labels = await labelCity(request, city, monthly.fields, provenance, key); // CHANGE: keep provider-specific parsing outside job orchestration.
                    provenance.labelsStatus = 'generated'; // NEW
                } catch { guard(); provenance.labelsStatus = 'unavailable'; warnings.push('OpenAI city labels were skipped. Weather generation does not require an OpenAI key.'); } // CHANGE
                finally { key = ''; }
                guard(); provenance.warnings = warnings;
                return { city: { ...city, ...monthly.fields, ...frost, ...labels }, monthly: monthly.rows, forecast, provenance, warnings };
            } finally { if (jobs.get(owner) === job) jobs.delete(owner); }
        }
    };
}
