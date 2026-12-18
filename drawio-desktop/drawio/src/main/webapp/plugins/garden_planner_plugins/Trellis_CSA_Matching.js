/** Local household comparisons. Only explicitly reviewed enrollment terms leave this view. */
(function (root) {
    'use strict';
    const core = root.TrellisCsaMatchingCore;
    const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
    const kg = n => n == null ? 'Unknown' : decimal.format(n) + ' kg';
    const pct = n => n == null ? 'Unknown' : (100 * n).toFixed(1).replace(/\.0$/, '') + '%';
    const money = (n, currency) => n == null || !currency ? 'Unavailable' :
        new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'code' }).format(n);
    const el = (tag, text, cls) => {
        const node = document.createElement(tag);
        if (text != null) node.textContent = text;
        if (cls) node.className = cls;
        return node;
    };
    const muted = text => el('p', text, 'exchange-muted');
    function styles() {
        if (document.getElementById('trellis-share-matches')) return;
        const style = el('style');
        style.id = 'trellis-share-matches';
        style.textContent = `
        .csa-match-summary{margin:14px 0}
        .csa-match-numbers{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
        .csa-match-numbers>div{display:grid;align-content:start;gap:4px;padding:12px;background:var(--exchange-soft);border-radius:7px}
        .csa-match-numbers strong{font-size:17px;color:var(--trellis-green);font-variant-numeric:tabular-nums}
        .csa-match-scroll{max-width:100%;overflow:auto;margin:12px 0}
        .csa-match-scroll table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
        .csa-match-scroll :is(th,td){text-align:left;vertical-align:top;border-bottom:1px solid var(--exchange-line);padding:9px;min-width:95px;overflow-wrap:normal}
        .csa-match-scroll th{background:var(--trellis-surface-header)}
        .csa-match-scroll .csa-best{color:var(--trellis-green);background:var(--trellis-green-soft);font-weight:bold}
        .csa-match-list button.exchange-row[aria-pressed=true]{background:var(--trellis-blue-soft)!important}
        .csa-match-list button.exchange-row{color:var(--trellis-surface-ink)!important;display:grid!important;gap:5px;font-size:14px!important}
        .csa-match-list small{color:var(--trellis-surface-muted);font-size:13px}
        .csa-matching .csa-match-list li>label{margin-left:12px!important;font-size:13px;display:flex!important;flex-direction:row-reverse!important;justify-content:flex-end;align-items:center;gap:7px}
        .csa-matching .csa-match-list li>label input{margin:0}
        .csa-match-list .exchange-tag{justify-self:start;color:var(--trellis-green);background:var(--trellis-green-soft)}
        .csa-match-tabs{display:flex;flex-wrap:wrap;gap:6px;padding:10px 0}
        .csa-matching .exchange-toolbar label,.csa-matching .exchange-detail label{max-width:100%;margin-right:0!important}
        .csa-matching .exchange-toolbar select{max-width:min(100%,320px)}
        .csa-matching input[type=checkbox]{width:auto!important}
        .csa-match-controls{display:flex;flex-wrap:wrap;gap:10px}
        .csa-match-controls>label{flex:1 1 130px}
        .csa-match-controls>label:first-child{flex-basis:190px}
        .csa-match-controls :is(input,select){width:100%!important}
        @media(min-width:851px){.csa-matching .exchange-split{grid-template-columns:minmax(270px,1fr) minmax(0,1.9fr)}}
        @media(max-width:650px){.csa-match-scroll th:first-child{position:sticky;left:0;min-width:90px;overflow-wrap:anywhere}.csa-match-scroll{font-size:13px}}
        `;
        document.head.append(style);
    }
    function table(headers, rows) {
        const scroll = el('div', null, 'csa-match-scroll'), grid = el('table'), head = grid.createTHead().insertRow(), body = grid.createTBody();
        for (const label of headers) head.append(el('th', label));
        for (const row of rows) {
            const tr = body.insertRow();
            row.forEach((value, i) => {
                const cell = el(i ? 'td' : 'th');
                if (value instanceof Node) cell.append(value);
                else cell.textContent = value;
                tr.append(cell);
            });
        }
        scroll.append(grid);
        return scroll;
    }
    function metrics(pairs) {
        const box = el('div', null, 'csa-match-numbers');
        for (const [label, value] of pairs) {
            const entry = el('div');
            entry.append(el('span', label), el('strong', value));
            box.append(entry);
        }
        return box;
    }

    function producer(host, season, view, send, button) {
        if (season.state !== 'active') return;
        styles();
        const section = el('details'), preview = el('div'), shared = !!season.basketLabels;
        const load = button('Review basket contents', () => view.run(async () => {
            const result = await root.trellisExchange.csaRead({ seasonId: season.id, method: 'basketPreview' });
            if (!section.isConnected) return;
            if (result.basket?.offerRevision !== season.offerRevision) throw new Error('Refresh CSA before reviewing this season.');
            const rows = result.basket.pickups.flatMap(pickup => pickup.items.map(item =>
                [pickup.date, item.name, ...season.sizes.map(size => {
                    const quantity = core.basketItems({ items: [item] }, size, 1)[0].quantity;
                    return decimal.format(quantity) + ' ' + item.unit;
                })]));
            preview.replaceChildren(table(['Pickup', 'Crop', ...season.sizes.map(size => size.name)], rows));
            if (!shared) preview.append(button('Share these quantities', () => view.run(() => send('csa.basket.share',
                { enabled: true, offerRevision: season.offerRevision, previewDigest: result.previewDigest })), 'confirm'));
        }), 'open');
        section.append(el('summary', 'Share expected basket contents'), el('p', shared ? 'Sharing with community members' : 'Off · Quantities are private'),
            muted('Members can see expected crops and quantities for each pickup and share size. Your harvest forecasts, subscriber details and allocations stay private. Changes to pickup dates and cancellations follow the calendar.'), load);
        if (shared) section.append(button('Stop sharing quantities', () => view.run(() => send('csa.basket.share',
            { enabled: false, offerRevision: season.offerRevision })), 'danger'));
        section.append(preview);
        host.append(section);
    }

    const explanations = {
        balanced: 'Best overall weighs useful produce against your shortage and excess. Within five points of the top score, the lower total cost wins.',
        coverage: 'Highest coverage favors the most useful produce.',
        cost: 'Lowest cost favors the least expensive subscription that covers some of your shortage.',
        value: 'Best value favors the lowest cost per useful kilogram.'
    };
    function mount({ host, toolbar, offers, home, project, year, enabled, currency, button, select, input, field, reload, view }) {
        styles();
        host.classList.add('csa-matching');
        const summary = el('section'), comparison = el('section'), notice = el('p'), chosen = new Map();
        let current, submitRequest, selected, loading = false;
        const mode = select(core.modes.map((id, i) => ({ id, label: ['Best overall','Highest coverage','Best value','Lowest cost'][i] })), 'balanced', adjust);
        const budget = input('', adjust, 'number');
        budget.min = '0'; budget.step = 'any'; budget.placeholder = 'Any';
        const budgetLabel = field('Maximum seasonal budget' + (currency ? ' (' + currency + ')' : ''), budget);
        budget.disabled = !currency;
        toolbar.append(field('Sort by', mode), budgetLabel, button('Refresh recommendations', reload, 'open'));
        notice.setAttribute('role','status');
        toolbar.after(notice, summary, comparison);
        function query() {
            return { projectId: project.value, year: Number(year.value), match: enabled.checked,
                mode: mode.value, budget: !budget.disabled && budget.value !== '' && budget.validity.valid ? budget.valueAsNumber : null };
        }
        // A background Activity notification may concern a completely different
        // workflow. Keep local edits and comparisons when the forecasts haven't changed.
        function fingerprint(result) {
            return JSON.stringify([result.currency, result.reason, result.base, result.errors, result.discoveryErrors,
                result.offers.map(o => [o.id, o.communityId, o.offerRevision, o.unavailable, o.pickupDates, o.rate, o.basketUnavailable, !!o.basket])]);
        }
        function clear() {
            loading = mode.disabled = budget.readOnly = true;
            chosen.clear(); current = null; selected = null; submitRequest = null;
            home.hidden = true; home.replaceChildren();
            summary.replaceChildren(); comparison.replaceChildren(); offers.replaceChildren();
            notice.textContent = 'Checking household needs and published seasons…';
        }
        function directory(result) {
            if (!loading) return;
            notice.textContent = 'Checking expected baskets. You can review published dates while you wait.';
            const panel = el('section', null, 'exchange-section');
            panel.append(el('h4', 'Published farm shares'));
            for (const offer of result.offers) {
                const info = el('details'), chart = el('section');
                const dates = offer.pickupDates.map(p => p.date).sort();
                info.append(el('summary', [offer.name, offer.communityName,
                    dates.length ? dates[0] + ' – ' + dates.at(-1) : 'No remaining pickups'].filter(Boolean).join(' · ')), chart);
                info.addEventListener('toggle', () => {
                    if (info.open && !chart.children.length) root.TrellisProcurement.renderAvailability(chart, offer.cropAvailability, offer.pickupDates, result.needs);
                });
                panel.append(info);
            }
            summary.replaceChildren(panel);
        }
        function adjust() {
            if (!current || loading) return;
            if (!budget.validity.valid) { budget.reportValidity(); return; }
            chosen.clear(); selected = null;
            render(current, submitRequest, core.rank(current.base, current.offers, mode.value, query().budget));
        }
        function compare() {
            comparison.replaceChildren();
            if (!chosen.size) return;
            const rows = [...chosen.values()];
            const card = el('div', null, 'exchange-section csa-match-summary');
            card.append(el('h4', 'Compare farm shares · ' + rows.length + ' of 4'), muted('Each option uses the same household baseline. Changing a share updates this comparison.'));
            const units = new Set(rows.map(r => r.priceCurrency)), comparable = units.size === 1;
            const price = r => money(r.cost, r.priceCurrency);
            const specs = [
                ['Size', r => r.size], ['Shares', r => r.count], ['First pickup', r => r.first],
                ['Season cost', price, comparable && (r => -r.cost)],
                ['Shortfall covered', r => pct(r.filled), r => r.filled],
                ['Household coverage', r => pct(r.coverage), r => r.coverage],
                ['Excess', r => kg(r.excess), r => -r.excess], ['Useful produce', r => kg(r.useful), r => r.useful],
                ['Cost / useful kg', r => money(r.effective,r.priceCurrency), comparable && (r => -r.effective)]
            ];
            const grid = table(['Option', ...rows.map(row => row.name)], specs.map(([label, display]) => [label, ...rows.map(display)]));
            if (rows.length > 1) specs.forEach(([, , score], i) => {
                if (!score) return;
                const best = Math.max(...rows.map(score));
                rows.forEach((row, j) => {
                    if (Math.abs(score(row) - best) < 1e-8) {
                        const cell = grid.querySelector('tbody').rows[i].cells[j+1];
                        cell.className = 'csa-best'; cell.append(' ✓');
                    }
                });
            });
            card.append(grid, muted(comparable ? '✓ Best in this comparison. Converted prices are estimates.' : 'Prices in different currencies are shown separately.'));
            card.append(button('Clear comparison', () => {
                chosen.clear();
                offers.querySelectorAll('[data-compare]').forEach(box => { box.checked = false; });
                compare();
            }, 'open'));
            comparison.append(card);
        }
        function render(result, request, ranking = result.ranking) {
            current = result; submitRequest = request; loading = mode.disabled = budget.readOnly = false;
            const { base, offers: seasons, reason } = result;
            if (currency !== result.currency) {
                currency = result.currency;
                budget.value = '';
                budget.disabled = !currency;
                budgetLabel.querySelector('span').textContent = 'Maximum seasonal budget' + (currency ? ' (' + currency + ')' : '');
                ranking = core.rank(base, seasons, mode.value);
            }
            const limit = query().budget, warnings = [];
            summary.replaceChildren(); comparison.replaceChildren();
            home.hidden = true; home.replaceChildren();
            if (reason) warnings.push(reason);
            if (result.discoveryErrors?.length) warnings.push('Some communities could not be checked. Refresh to retry.');
            if (seasons.some(row => row.basketUnavailable)) warnings.push('Some growers could not be reached. Showing published dates for those seasons.');
            if (base?.incomplete || result.errors?.length) warnings.push('Partial estimate. Some crops or existing subscriptions could not be included.');
            if (base) {
                const panel = el('section', null, 'exchange-section csa-match-summary');
                panel.append(el('h4', 'Your household · ' + base.year), metrics([
                    ['Personal use', kg(base.target)], ['Garden produce used', kg(base.harvest)],
                    ['Farm shares used', base.unknownSubscriptions && !base.existing ? 'Unknown' : kg(base.existing)], ['Remaining shortage', kg(base.shortage)], ['Annual coverage', pct(base.coverage)]
                ]));
                panel.append(muted('Based on the saved plan. ' + (base.elapsed ? kg(base.elapsed) + ' of unmet needs in elapsed weeks are excluded from the remaining shortage. ' : '') + 'Pending requests do not count as supply.'));
                if (!base.shortage) panel.append(el('strong', 'No remaining personal-use shortage for this year.'));
                else if (ranking.ordered.length) {
                    panel.append(muted(explanations[mode.value]));
                    const best = ranking.ordered.find(row => row.priceCurrency === result.currency) || ranking.ordered[0];
                    const peak = Math.max(...ranking.ordered.map(row => row.coverage));
                    const text = el('div');
                    text.append(el('h4', 'Improve your household coverage'), el('p', ranking.ordered.length + (ranking.ordered.length === 1 ? ' farm share could help ' : ' farm shares could help ') + project.selectedOptions[0].text + ' · ' + base.year),
                        el('p', 'Highest projected coverage ' + pct(base.coverage) + ' → ' + pct(peak) + (base.incomplete ? ' · Partial estimate' : '')));
                    home.append(text, button('Review farm shares', () => home.openMatches(best.id), 'open'));
                    home.hidden = false;
                } else panel.append(muted(limit != null ? 'No verified match within this budget.' : 'No quantity-based match found. You can still review published seasons.'));
                summary.append(panel);
            }
            notice.textContent = warnings.join(' ');
            const list = el('div',null,'exchange-list csa-match-list'), detail = el('section',null,'exchange-detail'), ul = el('ul');
            list.append(el('h4', 'Published farm shares'), ul);
            offers.className = 'exchange-split'; offers.replaceChildren(list, detail);
            if (!seasons.length) list.append(muted('No published seasons are available.'));
            const recommended = new Map(ranking.ordered.map(row => [row.id,row]));
            const overlap = offer => root.TrellisProcurementCore.matchSeason(offer.cropAvailability, base?.needs || []).score;
            const other = seasons.filter(offer => !recommended.has(offer.id)).sort((a,b) => overlap(b)-overlap(a) || a.name.localeCompare(b.name));
            const byId = new Map(seasons.map(offer => [offer.id,offer]));
            const groups = new Set();
            let first;
            for (const offer of [...ranking.ordered.map(row => byId.get(row.id)), ...other]) {
                const pick = recommended.get(offer.id), li = el('li'), top = pick && !groups.has(pick.priceCurrency);
                const open = button('', () => show(true), 'open');
                open.className += ' exchange-row';
                open.dataset.season = offer.id;
                if (top) {
                    groups.add(pick.priceCurrency);
                    open.append(el('span', pick.priceCurrency === result.currency ? 'Recommended' : 'Best in ' + pick.priceCurrency + ' · no conversion', 'exchange-tag'));
                }
                open.append(el('strong',offer.name), el('small',[offer.communityName,offer.area].filter(Boolean).join(' · ')));
                if (pick) {
                    const size = offer.sizes.find(s => s.id === pick.sizeId);
                    open.append(el('span', pick.count + ' × ' + size.name + ' from ' + pick.first),
                        el('span', pct(pick.filled) + ' of shortfall · ' + money(pick.total,pick.currency) + (offer.rate?.approximate ? ' (≈ ' + money(pick.cost,pick.priceCurrency) + ')' : '')),
                        el('small', 'Annual coverage ' + pct(base.coverage) + ' → ' + pct(pick.coverage) + ' · ' + kg(pick.excess) + ' excess'));
                } else {
                    const why = offer.unavailable || (base && offer.year !== base.year ? 'Outside selected year' :
                        !offer.basket ? (overlap(offer) ? overlap(offer) + ' matching crop weeks · dates only' : 'Quantities unavailable') :
                        limit != null && !offer.rate ? 'Budget conversion unavailable' : 'Review options');
                    open.append(el('small', why));
                }
                const check = input('', () => {}, 'checkbox');
                check.dataset.compare = offer.id;
                if (pick?.fulfillment) open.append(el('small',root.TrellisFulfillmentCore.describe({...pick.fulfillment,reason:pick.reason})));
                else if(!pick && offer.preferences) open.append(el('small',offer.fulfillment ? root.TrellisFulfillmentCore.describe(root.TrellisFulfillmentCore.options(offer.fulfillment,offer.preferences,offer.sizes[0]?.price||0,offer.currency,{dates:offer.pickupDates})[0]) : 'Needs confirmation · Ask about collection'));
                li.append(open);
                if (pick) li.append(field('Compare ' + offer.name,check));
                ul.append(li);
                let terms = pick || { sizeId: offer.sizes[0]?.id, count: 1, pickupId: offer.pickupDates[0]?.id }, value;
                let method = pick?.fulfillment?.method;
                const calculate = () => base && offer.year === base.year && core.evaluate(base, offer, terms.sizeId, terms.count, terms.pickupId, method);
                function record() {
                    if (!check.checked || !value || value.incomplete || !value.useful) { check.checked = false; chosen.delete(offer.id); }
                    else chosen.set(offer.id, { ...value, name: offer.name, size: offer.sizes.find(s => s.id === terms.sizeId).name });
                    compare();
                }
                check.addEventListener('change', () => {
                    if (check.checked && chosen.size >= 4) { check.checked = false; notice.textContent = 'Choose up to four farm shares.'; return; }
                    value = calculate(); record();
                });
                function show(focus) {
                    selected = offer.id;
                    ul.querySelectorAll('button').forEach(row => row.setAttribute('aria-pressed', String(row === open)));
                    detail.replaceChildren();
                    if (focus) offers.classList.add('exchange-show-detail');
                    const back = button('Back to seasons', () => { offers.classList.remove('exchange-show-detail'); open.focus(); }, 'open');
                    back.classList.add('exchange-mobile-back');
                    const heading = el('h4', offer.name);
                    heading.tabIndex = -1;
                    detail.append(back,heading,muted([offer.communityName,offer.area].filter(Boolean).join(' · ')));
                    const size = select(offer.sizes.map(s => ({ id:s.id,label:s.name + ' · ' + money(s.price, offer.currency) + ' / pickup' })),terms.sizeId,()=>{});
                    const count = input(terms.count,()=>{},'number');
                    count.min = '1'; count.step = '1';
                    const pickup = select(offer.pickupDates.map(p => ({ id:p.id,label:p.date })),terms.pickupId,()=>{});
                    const controls = el('div',null,'csa-match-controls');
                    if(offer.fulfillment) {
                        const F=root.TrellisFulfillmentCore;
                        const methods=['pickup','delivery'].filter(k=>offer.fulfillment[k]).map(id=>({id,label:F.methods[id]+' · '+F.format(id==='delivery'?offer.fulfillment.fee:0,offer.currency)+' per date'}));
                        method ||= core.quote(offer,terms.sizeId,terms.count,terms.pickupId)?.fulfillment?.method || methods[0].id;
                        const choice=select(methods,method,()=>{});
                        choice.addEventListener('change',()=>{method=choice.value;update();});
                        controls.append(field('Receive by',choice));
                    }
                    controls.append(field('Share size',size),field('Whole share count',count),field('First pickup',pickup));
                    const section = el('div'), tabs = el('div',null,'exchange-actions csa-match-tabs'), total = el('p');
                    total.setAttribute('aria-live','polite');
                    let tab = 'Overview';
                    const submit = button('Request CSA enrollment', () => view.run(async () => {
                        if (!submit.isConnected || submit.disabled || current !== result) return;
                        const accepted = core.quote(offer, size.value, count.valueAsNumber, pickup.value, method);
                        if (!accepted) return;
                        submit.disabled = true;
                        try { await request(offer,accepted); }
                        catch (error) { await reload(); throw error; }
                    }), 'add');
                    for (const name of ['Overview','Crop breakdown','Season calendar','Cost and value']) {
                        tabs.append(button(name, () => { tab = name; update(); }, 'open'));
                    }
                    function update() {
                        terms = { sizeId:size.value,count:count.valueAsNumber,pickupId:pickup.value };
                        const quote = core.quote(offer,terms.sizeId,terms.count,terms.pickupId,method);
                        value = calculate();
                        if (check.checked) record();
                        submit.disabled = !!offer.unavailable || !quote;
                        total.textContent = quote ? 'Enrollment total · ' + money(quote.total,offer.currency) + ' for ' + quote.pickupIds.length + ' pickups' : 'Choose a valid size, count and remaining pickup within capacity.';
                        if (quote?.fulfillment) total.append(' · Shares '+money(quote.fulfillment.subtotal,offer.currency)+' · '+root.TrellisFulfillmentCore.methods[method]+' '+money(quote.fulfillment.fee,offer.currency)+' · '+(quote.level?root.TrellisFulfillmentCore.labels[quote.level]+' · ':'')+quote.reason);
                        if (value && limit != null && offer.rate && value.cost > limit) total.append(' · Above your budget');
                        tabs.hidden = !value;
                        section.replaceChildren();
                        for (const control of tabs.children) control.setAttribute('aria-pressed',String(control.textContent === tab));
                        if (offer.unavailable) section.append(muted(offer.unavailable));
                        if (!value) {
                            if (base) section.append(muted('Quantity estimates unavailable for this selection. Showing published availability where available.'));
                            const chart = el('section'); section.append(chart);
                            root.TrellisProcurement.renderAvailability(chart,offer.cropAvailability,offer.pickupDates,base?.needs || []);
                            return;
                        }
                        if (value.incomplete) {
                            section.append(muted('Incomplete estimate. Some quantities cannot be converted to kilograms. Only the known weights are shown.'));
                            if (!value.delivered) {
                                tabs.hidden = true;
                                section.append(table(['Pickup','Crop','Quantity'],value.items.map(item => [item.date,item.name,decimal.format(item.quantity)+' '+item.unit])));
                                return;
                            }
                        }
                        if (value.plants || base.plants) section.append(muted('Plant weights use your household plan’s kg per plant.'));
                        if (tab === 'Overview') {
                            section.append(metrics([['Annual coverage', pct(base.coverage) + ' → ' + pct(value.coverage)],['Shortfall covered',pct(value.filled)],['Useful produce',kg(value.useful)],['Excess',kg(value.excess)]]));
                            const gaps = value.breakdown.filter(c => c.remaining > 1e-8).map(c => c.name + ' (' + kg(c.remaining) + ')');
                            section.append(el('p','Remaining shortages · ' + (gaps.join(', ') || 'None')));
                            if (pick) section.append(muted('Suggested · ' + pick.count + ' × ' + offer.sizes.find(s => s.id === pick.sizeId).name + ' from ' + pick.first));
                            if (top) section.append(muted(offer.name + ' ranks first in ' + pick.priceCurrency + ' with ' + kg(pick.useful) + ' useful produce, ' + kg(pick.excess) + ' excess and a seasonal cost of ' + money(pick.cost, pick.priceCurrency) + (offer.rate?.approximate ? ' (estimated).' : '.')));
                        } else if (tab === 'Crop breakdown') {
                            section.append(table(['Crop','Short','Expected','Useful','Still short'],value.breakdown.map(c => [c.name,kg(c.need),kg(c.delivered),kg(c.used),kg(c.remaining)])));
                            section.append(el('h4','Expected baskets'),table(['Pickup','Crop','Quantity'],value.items.map(item => [item.date,item.name,decimal.format(item.quantity)+' '+item.unit])));
                        } else if (tab === 'Season calendar') {
                            const pickups = offer.pickupDates.filter(p => value.pickupIds.includes(p.id));
                            const rows = value.calendar.flatMap((week, i) => {
                                const dates = pickups.filter(p => p.date >= week.from && p.date <= week.to).map(p => p.date);
                                if (!week.demand && !week.delivered && !dates.length) return [];
                                const gaps = value.breakdown.filter(c => c.weekly[i] > 1e-8).map(c => c.name + ' ' + kg(c.weekly[i]));
                                return [[week.from, kg(week.demand), dates.join(', ') || '—', kg(week.delivered), kg(week.used), gaps.join(', ') || 'None']];
                            });
                            section.append(table(['Week of','Need','Pickup dates','Delivered','Used','Still short'], rows));
                            if (offer.cropAvailability?.length) {
                                const chart = el('section'); section.append(chart);
                                root.TrellisProcurement.renderAvailability(chart, offer.cropAvailability, pickups, base.needs, true);
                            }
                        } else {
                            section.append(metrics([['Season cost',money(value.cost,value.priceCurrency)],['Per useful kg',money(value.effective,value.priceCurrency)],['Grocery value',money(value.grocery,result.currency)],['Estimated savings',money(value.savings,result.currency)]]));
                            section.append(muted('Grocery values use saved personal-use package prices in your preferred currency. If a needed price is missing, grocery value and savings are unavailable.'));
                            if (offer.rate?.approximate) section.append(muted('Display estimate · '+offer.rate.date+(offer.rate.stale?' · older cached rate':'')));
                            if (!offer.rate) section.append(muted('Currency conversion unavailable. Compare original prices separately.'));
                        }
                    }
                    size.addEventListener('change',update); count.addEventListener('input',update); pickup.addEventListener('change',update);
                    detail.append(controls,total,tabs,section,muted('Basket quantities are estimates. The grower must approve your request. Arrange payment directly with them.'),submit);
                    update();
                    if (focus) heading.focus();
                }
                first ||= show;
                if (selected === offer.id) show(false);
            }
            if (!detail.children.length) first?.(false);
        }
        return { clear, query, directory, render, ready: () => !!current, loading: () => loading,
            unchanged: result => current && fingerprint(current) === fingerprint(result),
            failure: message => {
            loading = mode.disabled = budget.readOnly = false;
            notice.textContent = message;
        } };
    }
    root.TrellisCsaMatching = Object.freeze({ mount, producer });
})(globalThis);

