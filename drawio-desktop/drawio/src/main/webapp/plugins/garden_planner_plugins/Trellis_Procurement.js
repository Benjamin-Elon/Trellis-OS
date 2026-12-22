/** Catalogue and purchasing screens. All writes go through accepted native owner commands. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const P = () => root.TrellisProcurementCore, money = (amount, currency) => amount === null ? 'Price needed' : new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount); // NEW
    const uid = prefix => prefix + '-' + (root.crypto.randomUUID ? root.crypto.randomUUID() : Array.from(root.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')); // NEW
    function el(tag, text, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; } // NEW
    function field(label, control) { const node = el('label'); node.append(el('span', label), control); return node; } // NEW
    function input(value, update, type = 'text') { const node = el('input'); node.type = type; node.value = value ?? ''; if (type === 'number') { node.min = '0'; node.step = 'any'; } node.addEventListener('input', () => update(node.value)); return node; } // NEW
    function select(rows, value, update) { const node = el('select'); for (const row of rows) { const option = el('option', row.name); option.value = row.id; node.append(option); } node.value = value || ''; node.addEventListener('change', () => update(node.value)); return node; } // NEW
    function button(label, action, kind = '', tooltip) { const node = el('button', label, 'procurement-button ' + kind); node.type = 'button'; if (tooltip) node.title = tooltip; node.addEventListener('click', action); return node; } // NEW // CHANGE: P2 tooltip scope and prerequisites.
    function table(headers) { const scroll = el('div', undefined, 'procurement-scroll'), node = el('table'), head = el('thead'), row = el('tr'), body = el('tbody'); for (const name of headers) { const cell = el('th', name); cell.scope = 'col'; row.append(cell); } head.append(row); node.append(head, body); scroll.append(node); return { scroll, body, append(tr) {
        Array.from(tr.cells).forEach((cell, index) => {
            if (!headers[index] || cell.colSpan > 1) return;
            cell.dataset.column = headers[index];
            const controls = cell.querySelectorAll('input,select');
            if (controls.length === 1 && !controls[0].closest('label') && !controls[0].hasAttribute('aria-label')) controls[0].setAttribute('aria-label', headers[index]);
        });
        body.append(tr);
    } }; } // NEW
    function td(row, value) { const cell = el('td'); if (value?.nodeType) cell.append(value); else cell.textContent = value ?? ''; row.append(cell); return cell; } // NEW
    function download(name, content, type = 'text/csv;charset=utf-8') { const url = URL.createObjectURL(new Blob([content], { type })), link = el('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); } // NEW
    function installStyles() { // NEW
        if (document.getElementById('trellis-procurement-styles')) return; // NEW
        const style = el('style'); style.id = 'trellis-procurement-styles'; // NEW
        style.textContent = [ // NEW
            '.trellis-procurement{color:var(--trellis-surface-ink,#3d352c)}', // NEW
            '.procurement-toolbar,.procurement-actions{display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:12px 0}', // NEW
            '.trellis-procurement label{display:flex;flex-direction:column;gap:5px}.trellis-procurement input,.trellis-procurement select{max-width:100%}', // NEW
            '.trellis-procurement label:has(input[type=checkbox]){flex-direction:row;align-items:center}.trellis-procurement input[type=checkbox]{width:auto;min-width:0;flex:none}', // NEW
            '.procurement-split{display:grid;grid-template-columns:minmax(220px,340px) minmax(0,1fr);gap:18px}', // NEW
            '.procurement-panel{padding:16px;border:1px solid var(--trellis-surface-border,#d7cbba);border-radius:6px;background:var(--trellis-surface-base,#fffdfa);margin-bottom:14px;min-width:0}', // NEW
            '.procurement-button{background:var(--trellis-surface-base,#fffdfa);color:var(--trellis-blue-border,#2563eb);border:1px solid currentColor;border-radius:5px;padding:7px 12px;cursor:pointer}.procurement-button.confirm{color:var(--trellis-green,#23703b)}.procurement-button.danger{color:var(--trellis-red,#b91c1c)}.procurement-button:disabled{opacity:.5;cursor:not-allowed}', // NEW
            '.procurement-list{display:flex;flex-direction:column;gap:9px}.procurement-list button{text-align:left;white-space:normal}.procurement-list button[aria-pressed=true]{background:var(--trellis-blue-soft,#eff6ff);box-shadow:inset 3px 0 var(--trellis-blue-border,#2563eb)}', // NEW
            '.procurement-scroll{max-width:100%;overflow:auto}.trellis-procurement table{width:100%;border-collapse:collapse}.trellis-procurement th,.trellis-procurement td{padding:9px;text-align:left;border-bottom:1px solid var(--trellis-surface-border,#d7cbba);vertical-align:top}.trellis-procurement th{background:var(--trellis-surface-header,#ece4d7)}.trellis-procurement td input{min-width:75px;width:100%}', // NEW
            `.trellis-procurement .procurement-scroll{container:products / inline-size}
            .trellis-procurement th{overflow-wrap:normal}
            @container products (max-width:980px){
                .trellis-procurement table,.trellis-procurement tbody{display:block}
                .trellis-procurement thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
                .trellis-procurement tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:14px 0;border-top:1px solid var(--trellis-surface-border,#d7cbba)}
                .trellis-procurement tbody td{display:flex;flex-direction:column;gap:5px;padding:0;border:0;min-width:0}
                .trellis-procurement td[data-column]::before{content:attr(data-column);font-size:13px;font-weight:600;color:var(--trellis-surface-muted,#6b6054)}
                .trellis-procurement td:last-child,.trellis-procurement td[colspan]{grid-column:1/-1}
                .trellis-procurement td>*{min-width:0;max-width:100%}
                .trellis-procurement td button{white-space:normal}
            }
            @container products (max-width:460px){.trellis-procurement tbody tr{grid-template-columns:minmax(0,1fr)}}`,
            '.procurement-notice{padding:10px;border-left:3px solid var(--trellis-blue-border,#2563eb);background:var(--trellis-blue-soft,#eff6ff);margin:10px 0}.procurement-notice.warning{border-color:#b77918;background:var(--trellis-warning-soft,#fffbeb);color:var(--trellis-surface-ink,#3d352c)}', // NEW
            '.procurement-muted{font-size:12px;color:var(--trellis-surface-muted,#6b6054)}', // NEW
            `.supplier-matches{overflow-wrap:anywhere}
            .supplier-matches h4,.supplier-matches h5,.supplier-matches p{margin:0 0 8px}
            .supplier-match-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
            .supplier-match-heading p{margin:0}
            .supplier-match-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:12px;align-items:start;margin:12px 0}
            .supplier-match-card{padding:15px;min-width:0;border:1px solid var(--trellis-surface-border,#d7cbba);border-radius:8px}
            .supplier-match-card:first-child{border-top:3px solid var(--trellis-green,#23703b);padding-top:13px}
            .supplier-match-card h5{font-size:15px}
            .supplier-match-card strong{font-size:23px;color:var(--trellis-green,#23703b);font-variant-numeric:tabular-nums}
            .supplier-match-card summary{cursor:pointer;font-weight:600;color:var(--trellis-blue-border,#2563eb)}
            .supplier-match-card section{padding:12px 0;border-top:1px solid var(--trellis-surface-border,#d7cbba);margin-top:12px}
            .supplier-match-card section p{margin:6px 0}
            .supplier-match-card label{margin-bottom:12px}
            .supplier-match-savings{color:var(--trellis-green,#23703b);font-weight:600}`,
            '.csa-availability-scroll{overflow:auto;margin:12px 0}.csa-availability{min-width:600px;width:100%;border-collapse:collapse}.csa-availability th,.csa-availability td{padding:9px;border-bottom:1px solid var(--trellis-surface-border,#d7cbba);text-align:left}.csa-availability td{position:relative;background:repeating-linear-gradient(to right,transparent 0,transparent calc(25% - 1px),var(--trellis-surface-border,#d7cbba) calc(25% - 1px),var(--trellis-surface-border,#d7cbba) 25%)}', // NEW
            '.csa-availability-track{position:relative;height:26px;min-width:400px}.csa-availability-bar{position:absolute;top:7px;height:12px;background:#87a779;border-radius:6px}.csa-availability-pickup{position:absolute;top:8px;color:var(--trellis-blue-border,#2563eb);font-size:11px}.csa-availability-match{background:var(--trellis-warning-soft,#fff4d6)}', // NEW
            '@media(max-width:850px){.procurement-split{grid-template-columns:1fr}.procurement-toolbar>*{max-width:100%}}' // NEW
        ].join('\n'); document.head.append(style); // NEW
    } // NEW
    /** Presence-only seasonal Gantt. Exact quantities and production forecasts never enter this renderer. */ // NEW
    function renderAvailability(host, summary, pickups = [], needs = [], withBasket = false) {
        installStyles(); host.replaceChildren(); // NEW
        if (!summary?.length) { host.append(el('p', 'Crop availability not published.')); return; } // NEW
        const rows = P().availability(summary), dates = rows.flatMap(row => row.periods.flatMap(period => [period.from, period.to])); // NEW
        if (!dates.length) { host.append(el('p', 'No advertised availability periods.')); return; } // NEW
        dates.sort(); const start = Date.parse(dates[0] + 'T12:00:00Z'), end = Date.parse(dates.at(-1) + 'T12:00:00Z') + 86400000, span = end - start; // NEW
        const position = day => (Date.parse(day + 'T12:00:00Z') - start) / span * 100; // NEW
        host.append(el('h4', 'Crops through the season'), el('p', withBasket
            ? 'Grower’s published crop dates and your selected pickups'
            : 'Producer-published availability · quantities are not specified', 'procurement-muted'));
        const scroll = el('div', undefined, 'csa-availability-scroll'), chart = el('table', undefined, 'csa-availability'), head = el('thead'), labels = el('tr'), body = el('tbody'); // NEW
        labels.append(el('th', 'Crop')); const axis = el('th'), track = el('div', undefined, 'csa-availability-track'); // NEW
        const first = new Date(start); first.setUTCDate(1); // NEW
        for (let cursor = new Date(first); cursor.getTime() <= end; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) { // NEW
            const label = el('span', cursor.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })); label.style.cssText = 'position:absolute;left:' + Math.max(0, Math.min(90, (cursor.getTime() - start) / span * 100)) + '%;white-space:nowrap'; track.append(label); // NEW
        } // NEW
        axis.append(track); labels.append(axis); head.append(labels); // NEW
        const matching = P().matchSeason(rows, needs); // NEW
        for (const crop of rows) { // NEW
            const row = el('tr'), name = el('th', crop.name); name.scope = 'row'; if (matching.matches.some(match => match.cropRef === crop.cropRef)) name.className = 'csa-availability-match'; // NEW
            row.append(name); const cell = el('td'), lane = el('div', undefined, 'csa-availability-track'); // NEW
            for (const period of crop.periods) { const bar = el('span', undefined, 'csa-availability-bar'); bar.style.left = position(period.from) + '%'; bar.style.width = ((Date.parse(period.to + 'T12:00:00Z') + 86400000 - Date.parse(period.from + 'T12:00:00Z')) / span * 100) + '%'; bar.title = crop.name + ' · ' + period.from + '–' + period.to; bar.tabIndex = 0; bar.setAttribute('aria-label', bar.title); lane.append(bar); } // NEW
            cell.append(lane); row.append(cell); body.append(row); // NEW
        } // NEW
        const pickupRow = el('tr'); pickupRow.append(el('th', 'Pickup dates')); const pickupCell = el('td'), pickupTrack = el('div', undefined, 'csa-availability-track'); // NEW
        for (const pickup of pickups) { const day = pickup.date || pickup.plannedDate; if (!day || pickup.cancelled || position(day) < 0 || position(day) > 100) continue; const marker = el('span', '◇', 'csa-availability-pickup'); marker.style.left = position(day) + '%'; marker.title = day; marker.setAttribute('aria-label', 'Pickup ' + day); pickupTrack.append(marker); } // NEW
        pickupCell.append(pickupTrack); pickupRow.append(pickupCell); body.append(pickupRow); chart.append(head, body); scroll.append(chart); host.append(scroll); // NEW
        if (matching.matches.length && !withBasket) host.append(el('p', 'Why this season? ' + matching.matches.map(row => row.name + ' overlaps ' + row.periods + (row.periods === 1 ? ' shortfall period' : ' shortfall periods')).join(' · ')));
        host.append(el('p', 'Your household needs stay private. Suggestions do not fulfill demand.', 'procurement-muted')); // NEW
    } // NEW
    /** Producer editing is a public-data preview with a separate explicit publication action. */ // NEW
    function availabilityEditor(host, season, run, publish) { // NEW
        installStyles(); const panel = el('details', undefined, 'procurement-panel'), title = el('summary', 'Publish crop availability'), editor = el('div'), preview = el('div'); // NEW
        panel.append(title, el('p', 'Advertise crop names and dates only. Review the timeline before publishing.')); // NEW
        const draft = structuredClone(season.cropAvailability || []); let previewed = null; // CHANGE
        panel.append(button('Build draft from offered pickups', () => run(async () => { const source = await root.trellisExchange.csaRead({ seasonId: season.id, method: 'plan' }); const rows = P().availabilityFromPickups(season.pickups, season.resources, source.plan?.crops || []); draft.splice(0, draft.length, ...rows); previewed = null; preview.replaceChildren(); render(); }))); // NEW: private quantities are reduced to a reviewable crop/date draft before any publication.
        function render() { // NEW
            editor.replaceChildren(); const grid = table(['Crop name', 'Crop reference', 'From', 'To', '']); // NEW
            draft.forEach((row, index) => { // NEW
                row.periods ||= [{ from: season.pickups[0].plannedDate, to: season.pickups.at(-1).plannedDate }]; // NEW
                row.periods.forEach((period, periodIndex) => { const tr = el('tr'); td(tr, input(row.name, value => row.name = value)); td(tr, input(row.cropRef, value => row.cropRef = value)); td(tr, input(period.from, value => period.from = value, 'date')); td(tr, input(period.to, value => period.to = value, 'date')); td(tr, button('Remove period', () => { row.periods.splice(periodIndex, 1); if (!row.periods.length) draft.splice(index, 1); render(); }, 'danger', "Remove this availability period from the current draft.")); grid.append(tr); }); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                const controls = el('tr'); const cell = td(controls, button('Add availability period', () => { row.periods.push({ from: season.pickups[0].plannedDate, to: season.pickups.at(-1).plannedDate }); render(); })); cell.colSpan = 5; grid.append(controls); // NEW
            }); // NEW
            editor.append(grid.scroll, button('Add crop', () => { const keys = Object.values(season.resources || {}).map(resource => JSON.parse(resource.key)[0]); draft.push({ id: uid('crop'), cropRef: keys[0] || '', name: '', periods: [{ from: season.pickups[0].plannedDate, to: season.pickups.at(-1).plannedDate }] }); render(); })); // NEW
        } // NEW
        const actions = el('div', undefined, 'procurement-actions'); // NEW
        actions.append(button('Preview availability', () => run(() => { const rows = P().availability(draft); renderAvailability(preview, rows, season.pickups); previewed = JSON.stringify(rows); })), button('Publish reviewed availability', () => run(async () => { const rows = P().availability(draft); if (previewed !== JSON.stringify(rows)) { renderAvailability(preview, rows, season.pickups); previewed = JSON.stringify(rows); throw new Error('Review the updated preview, then publish the availability summary.'); } await publish(rows); }), 'confirm', "Publish the reviewed crop-availability periods.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        panel.append(editor, actions, preview); host.append(panel); render(); // NEW
    } // NEW
    async function mount({ view, cataloguesPanel, purchasingPanel, options = {}, openOrders, findSeeds }) { // NEW
        installStyles(); cataloguesPanel.classList.add('trellis-procurement'); purchasingPanel.classList.add('trellis-procurement'); // NEW
        const api = root.trellisInventories; let loading = false, starterDraft = null, stockDirty = false; // CHANGE
        let disposed = false, current, selectedProject = options.garden?.diagramId || options.ui?.editor?.graph?.__trellisSharing?.context?.().diagramId || '', selectedGarden = '', year = Number(options.year) || new Date().getFullYear(), section = 'seeds', selectedCatalogue = '', purchasingTab = 'Shopping list', editorDraft = null, dirty = false, communityId = '', communityCatalogues = [], communityFarms = {}, generation = 0, directoryGeneration = 0, initialContext = true; // CHANGE
        let matchOptions = null, matches = null;
        view.onClose(() => { disposed = true; generation++; editorDraft = null; current = null; matches = matchOptions = null; });
        view.dirty(() => dirty || stockDirty); // NEW: use the existing dialog discard guard for purchasing edits.
        const listed = await api.list(); if (disposed) return; // NEW
        const projects = listed.inventories || [], gardens = listed.gardens || []; // NEW
        if (!projects.some(p => p.diagramId === selectedProject) && !gardens.some(g => g.diagramId === selectedProject)) {
            const currentDiagram = options.ui?.getCurrentFile?.()?.__trellisLibraryProject?.diagramId;
            selectedProject = projects.find(p => p.diagramId === currentDiagram)?.diagramId || projects[0]?.diagramId || gardens[0]?.diagramId || '';
        } // NEW
        let communities = []; // NEW
        try { communities = (await root.trellisExchange.list({})).communities || []; } catch (_) { if (disposed) return; } // NEW
        if (disposed) return; // NEW
        const run = action => view.run(async () => { if (disposed) return; await action(); }); // NEW
        const reference = () => { const garden = gardens.find(row => row.diagramId === selectedProject && (row.canTrade || row.canManageCsa || row.selfCreated)); return garden ? { diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId } : { diagramId: selectedProject, ownerIdentityId: current?.owner?.ownerIdentityId || projects.find(row => row.diagramId === selectedProject)?.ownerIdentityId }; }; // NEW
        const command = async (action, data) => { // CHANGE: acceptance acknowledges a snapshot, not later input in the mounted editor.
            if (!current) throw new Error('Load Purchasing first.'); // CHANGE
            if (action === 'catalogue.select') data = { ...data, revisions: Object.fromEntries(catalogueList().map(row => [row.id, row.revision])) }; // CHANGE
            if (stockDirty && ['order.receive', 'order.correctReceipt', 'stock.set'].includes(action))
                throw new Error('Save or discard your starter stock changes before updating inventory.');
            const submitted = structuredClone(data); // NEW
            await api.procurementCommand({ garden: reference(), year, baseRevision: current.revision, action, data: submitted, ...(communityId ? { communityId } : {}) }); // CHANGE
            if (['order.receive', 'order.correctReceipt', 'stock.set', 'starters.save', 'order.update'].includes(action)) {
                root.dispatchEvent(new root.CustomEvent('trellisOwnerPlanningChanged', { detail: { diagramId: selectedProject } }));
            }
            if (action === 'orders.match') matches = matchOptions = null;
            if (action === 'starters.save' && JSON.stringify(starterDraft) === JSON.stringify(submitted.items)) { starterDraft = null; stockDirty = false; } // CHANGE
            await load(); // CHANGE
        }; // CHANGE
        const switchScope = (control, change) => { if (loading || dirty || stockDirty) { view.status.textContent = loading ? 'Wait for the project to load.' : 'Save or discard catalogue and inventory edits before changing project, garden or section.'; control?.(); return; } change(); void run(load); }; // CHANGE // CHANGE: plain-language UI.
        function toolbar(host) { // NEW
            const controls = el('div', undefined, 'procurement-toolbar'); // NEW
            const project = select(projects.map(row => ({ id: row.diagramId, name: row.name || row.diagramId })), selectedProject, value => switchScope(() => project.value = selectedProject, () => { selectedProject = value; selectedGarden = ''; selectedCatalogue = ''; })); // NEW
            const garden = select([{ id: '', name: 'Project defaults / all gardens' }, ...(current?.gardens || []).map(row => ({ id: row.key, name: row.name }))], selectedGarden, value => switchScope(() => garden.value = selectedGarden, () => selectedGarden = value)); // NEW
            const season = input(year, value => { const next = Number(value); if (next >= 1900 && next <= 9999) switchScope(() => season.value = year, () => year = next); }, 'number'); // NEW
            controls.append(field('Project', project), field('Garden', garden), field('Planning year', season), button('Refresh', () => run(load))); // NEW
            host.append(controls); // NEW
        } // NEW
        async function load() { // CHANGE
            const loadingScope = root.TrellisLoading?.begin('procurement-load', { owner: cataloguesPanel }); // NEW
            try { if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const token = ++generation; // NEW
            if (!selectedProject) { for (const host of [cataloguesPanel, purchasingPanel]) host.replaceChildren(el('p', 'Download a garden project with an owner inventory to manage catalogues and purchasing.')); return; } // NEW
            loading = true; let data; try { data = await api.procurementRead({ garden: reference(), year }); } finally { loading = false; } // CHANGE
            if (disposed || token !== generation) return; // NEW
            matches = null;
            if (matchOptions && (matchOptions.project !== selectedProject || matchOptions.year !== year)) matchOptions = null;
            current = data; if (initialContext && options.garden) selectedGarden = data.gardens.find(row => row.gardenId === (options.garden.gardenId || String(options.garden.id || '')))?.key || ''; initialContext = false; renderCatalogues(); renderPurchasing(); // CHANGE
            if (matchOptions) await findMatches(matchOptions);
        
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        function catalogueList() { return P().availableCatalogues(current.state, current.shared.catalogues); } // NEW
        function renderCatalogues() { // NEW
            cataloguesPanel.replaceChildren(el('h3', 'Supplier catalogues')); toolbar(cataloguesPanel); // NEW
            const sections = el('div', undefined, 'procurement-actions'); // NEW
            for (const value of P().SECTIONS) { const tab = button(value[0].toUpperCase() + value.slice(1), () => switchScope(null, () => { section = value; selectedCatalogue = ''; })); tab.setAttribute('aria-pressed', String(section === value)); sections.append(tab); } // NEW
            cataloguesPanel.append(sections); // NEW
            const controls = el('div', undefined, 'procurement-toolbar'); // NEW
            const community = select([{ id: '', name: 'Project catalogues' }, ...communities.map(row => ({ id: row.id, name: row.name }))], communityId, value => { communityId = value;
                const request = ++directoryGeneration;
                communityCatalogues = []; communityFarms = {}; renderCatalogues();
                if (value) void run(async () => {
                    const rows = new Map(), cursors = new Set(), farms = {};
                    let cursor;
                    do {
                        const page = await api.procurementCatalogues({ communityId: value, ...(cursor ? { cursor } : {}) });
                        if (disposed || request !== directoryGeneration) return;
                        for (const cat of page.catalogues || []) rows.set(cat.id, cat);
                        Object.assign(farms, page.farms);
                        cursor = page.next;
                        if (cursor && cursors.has(JSON.stringify(cursor))) throw Error('Catalogues changed. Reselect the community to refresh.');
                        if (cursor) cursors.add(JSON.stringify(cursor));
                    } while (cursor);
                    communityCatalogues = [...rows.values()]; communityFarms = farms; renderCatalogues();
                }); }); // NEW
            controls.append(field('Community', community), button('New catalogue', () => { if (dirty) { view.status.textContent = 'Save or discard the current catalogue first.'; return; } editorDraft = { id: uid('catalogue'), name: '', section, supplier: '', currency: 'USD', scope: 'project', items: [] }; selectedCatalogue = editorDraft.id; dirty = true; renderCatalogues(); })); // NEW
            cataloguesPanel.append(controls); // NEW
            const split = el('div', undefined, 'procurement-split'), list = el('div', undefined, 'procurement-panel procurement-list'), detail = el('div', undefined, 'procurement-panel'); // NEW
            const available = catalogueList().filter(row => row.section === section), selection = structuredClone(selectedGarden ? current.state.overrides[selectedGarden] || current.shared.defaults : current.shared.defaults); // NEW
            const query = input('', value => { for (const row of list.querySelectorAll('[data-search]')) row.hidden = !row.dataset.search.includes(value.toLowerCase()); }); list.append(field('Search catalogues', query)); // NEW
            for (const cat of available) { // NEW
                const row = el('div'); row.dataset.search = (cat.name + ' ' + cat.supplier).toLowerCase(); // NEW
                const checkbox = input('', () => { selection[section] = checkbox.checked ? [...new Set([...selection[section], cat.id])] : selection[section].filter(id => id !== cat.id); }); checkbox.type = 'checkbox'; checkbox.checked = selection[section].includes(cat.id); checkbox.setAttribute('aria-label', 'Use ' + cat.name); // NEW
                const choose = button(cat.name + ' · v' + cat.revision + (cat.withdrawn ? ' · Withdrawn' : '') + ' · ' + cat.scope, () => { if (dirty) { view.status.textContent = 'Save or discard the current catalogue first.'; return; } selectedCatalogue = cat.id; editorDraft = null; renderCatalogues(); }); choose.setAttribute('aria-pressed', String(selectedCatalogue === cat.id)); // NEW
                row.append(checkbox, choose); list.append(row); // NEW
            } // NEW
            list.append(button('Save selections', () => run(() => command('catalogue.select', { selections: selection, gardenKey: selectedGarden || null })), 'confirm')); // NEW
            for (const source of communityCatalogues.filter(row => row.section === section)) { // NEW
                const adopted = current.state.adopted.find(row => row.id === source.id), row = el('div', undefined, 'procurement-notice' + (source.withdrawn ? ' warning' : '')); // NEW
                row.dataset.search = (source.name + ' ' + source.supplier).toLowerCase();
                row.append(el('strong', source.name + ' · v' + source.revision + (source.withdrawn ? ' · Withdrawn' : ''))); // NEW
                if (root.TrellisFulfillmentCore) row.append(el('small',root.TrellisFulfillmentCore.summary(communityFarms[source.id])));
                if (!adopted || source.revision > adopted.revision) row.append(button('Review version', () => { detail.replaceChildren(el('h4', source.name + ' · version review'), el('p', 'Products: ' + (adopted?.items.length || 0) + ' → ' + source.items.length), el('p', 'Existing orders retain their product and price snapshots.')); const changes = table(['SKU', 'Previous pack / price', 'Proposed pack / price']); for (const product of source.items) { const previous = adopted?.items.find(row => row.id === product.id), tr = el('tr'); td(tr, product.sku); td(tr, previous ? previous.packQuantity + ' / ' + previous.price : 'New'); td(tr, product.packQuantity + ' / ' + product.price); changes.body.append(tr); } detail.append(changes.scroll, button('Adopt reviewed version', () => run(() => command('catalogue.adopt', { id: source.id, revision: source.revision })), 'confirm', "Use this supplier catalogue version for the selected project or item.")); })); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                list.append(row); // NEW
            } // NEW
            split.append(list, detail); cataloguesPanel.append(split); // NEW
            if (editorDraft) renderEditor(detail, editorDraft, true); // NEW
            else { // NEW
                const cat = available.find(row => row.id === selectedCatalogue) || available[0]; // NEW
                if (!cat) { detail.append(el('p', 'Create a catalogue or adopt a community publication to begin.')); return; } // NEW
                selectedCatalogue = cat.id; const owned = current.state.catalogues.some(row => row.id === cat.id); // NEW
                renderEditor(detail, structuredClone(cat), owned); // NEW
            } // NEW
        } // NEW
        function renderEditor(host, draft, owned) { // NEW
            host.append(el('h4', draft.name || 'New supplier catalogue')); // NEW
            if (draft.withdrawn) host.append(el('p', 'Withdrawn · this adopted version remains usable.', 'procurement-notice warning')); // NEW
            const latest = current.shared.catalogues.find(row => row.id === draft.id); // NEW
            if (latest && latest.revision > draft.revision) host.append(el('p', 'Version ' + latest.revision + ' is available. Review it before adoption.', 'procurement-notice'), button('Review project update', () => { const review = table(['SKU', 'Previous pack', 'New pack', 'New price']); for (const item of latest.items) { const tr = el('tr'); td(tr, item.sku); td(tr, draft.items.find(old => old.id === item.id)?.packQuantity ?? 'New'); td(tr, item.packQuantity); td(tr, money(item.price, latest.currency)); review.body.append(tr); } host.replaceChildren(el('h4', 'Review catalogue update'), review.scroll, button('Adopt reviewed version', () => run(() => command('catalogue.adopt', { id: latest.id, revision: latest.revision })), 'confirm', "Use this supplier catalogue version for the selected project or item.")); })); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            const change = update => value => { update(value); if (owned) { editorDraft = draft; dirty = true; } }; // NEW
            const controls = el('div', undefined, 'procurement-toolbar'); // NEW
            for (const [key, label] of [['name', 'Catalogue name'], ['supplier', 'Supplier'], ['currency', 'Currency']]) { const control = input(draft[key], change(value => draft[key] = value)); control.disabled = !owned; controls.append(field(label, control)); } // NEW
            const scope = select([{ id: 'project', name: 'Project' }, { id: 'community', name: 'Community' }], draft.scope, change(value => draft.scope = value)); scope.disabled = !owned; controls.append(field('Sharing', scope)); host.append(controls); // NEW
            const grid = table(['Product', 'SKU', 'Material', 'Variety', 'Unit', 'Per pack', 'Pack price', 'From / to', 'Actions']); // CHANGE
            function products() { // NEW
                grid.body.replaceChildren(); // NEW
                draft.items.forEach((item, index) => { // NEW
                    const tr = el('tr'); for (const key of ['name', 'sku']) { const control = input(item[key], change(value => item[key] = value)); control.disabled = !owned; td(tr, control); } // CHANGE
                    const known = (current.materials || []).filter(row => draft.section === 'irrigation' ? row.section === 'irrigation' : row.section === 'plants'), chosen = known.find(row => row.ref === item.ref && row.varietyRef === item.varietyRef); // NEW
                    const mapping = select([{ id: '', name: 'Unmapped' }, ...known.map((row, index) => ({ id: String(index), name: row.name + (row.varietyRef ? ' · variety' : '') })), ...(!chosen && item.ref ? [{ id: 'retained', name: 'Retained reference · ' + item.ref }] : [])], chosen ? String(known.indexOf(chosen)) : item.ref ? 'retained' : '', change(value => { const target = known[Number(value)]; item.ref = value !== '' && target ? target.ref : ''; item.varietyRef = value !== '' && target ? target.varietyRef : ''; })); mapping.disabled = !owned; td(tr, mapping); td(tr, item.varietyRef ? 'Selected variety' : 'Any / unspecified'); // NEW
                    const unit = select((draft.section === 'irrigation' ? ['m', 'each'] : [draft.section === 'seeds' ? 'seed' : 'plant']).map(id => ({ id, name: id })), item.unit, change(value => item.unit = value)); unit.disabled = !owned; td(tr, unit); // NEW
                    for (const key of ['packQuantity', 'price']) { const control = input(item[key], change(value => item[key] = value === '' ? null : Number(value)), 'number'); control.disabled = !owned; td(tr, control); } // NEW
                    const dates = el('div'); for (const key of ['availableFrom', 'availableTo']) { const control = input(item[key], change(value => { if (value) item[key] = value; else delete item[key]; }), 'date'); control.disabled = !owned; dates.append(control); } td(tr, dates); // NEW
                    const actions = el('div'); // NEW
                    actions.append(button('Use for planning', () => run(async () => { // NEW
                        if (dirty) throw new Error('Save the catalogue before choosing a product for planning.'); // NEW
                        if (!item.ref) throw new Error('Map this product to an accepted material first.'); // NEW
                        const selected = structuredClone(selectedGarden ? current.state.overrides[selectedGarden] || current.shared.defaults : current.shared.defaults); // NEW
                        if (!selected[draft.section].includes(draft.id)) { selected[draft.section].push(draft.id); await command('catalogue.select', { selections: selected, gardenKey: selectedGarden || null }); } // NEW
                        const key = P().resource({ section: draft.section, ref: item.ref, varietyRef: item.varietyRef }); // NEW
                        await command('mapping.set', { key: selectedGarden ? JSON.stringify([selectedGarden, key]) : key, mapping: { catalogueId: draft.id, productId: item.id, revision: draft.revision } }); // NEW
                        view.status.textContent = 'Preferred supplier product saved for future matching plantings.'; // NEW
                    }))); // NEW
                    if (owned) actions.append(button('Remove', () => { draft.items.splice(index, 1); editorDraft = draft; dirty = true; products(); }, 'danger', 'Remove this product from the supplier-catalogue draft.')); td(tr, actions); grid.append(tr); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                }); // NEW
            } // NEW
            host.append(grid.scroll); products(); // NEW
            const actions = el('div', undefined, 'procurement-actions'); // NEW
            if (owned) { // NEW
                const file = input('', () => {}, 'file'); file.accept = '.csv,text/csv'; file.addEventListener('change', () => run(async () => { if (!file.files[0]) return; const parsed = P().parseCsv(await file.files[0].text()); draft.items = parsed; editorDraft = draft; dirty = true; products(); view.status.textContent = 'CSV staged for review. Save the catalogue to apply these products.'; })); // NEW
                actions.append(button('Add product', () => { draft.items.push({ id: uid('product'), name: '', sku: '', ref: '', varietyRef: '', unit: draft.section === 'irrigation' ? 'each' : draft.section === 'seeds' ? 'seed' : 'plant', packQuantity: null, price: null }); editorDraft = draft; dirty = true; products(); }), field('Import CSV for review', file), button('CSV template', () => download('catalogue-template.csv', P().csv([['id', 'name', 'sku', 'ref', 'varietyRef', 'unit', 'packQuantity', 'price', 'availableFrom', 'availableTo']])))); // NEW
                const save = async () => { const submitted = JSON.stringify(draft); await command('catalogue.save', JSON.parse(submitted)); if (editorDraft === draft && JSON.stringify(draft) === submitted) { editorDraft = null; dirty = false; } await load(); }; // CHANGE: keep edits made while the submitted catalogue is being accepted.
                actions.append(button('Save catalogue', () => run(save), 'confirm', "Save this supplier catalogue and its product edits."), button('Discard changes', () => { editorDraft = null; dirty = false; renderCatalogues(); }, 'danger', "Discard the unsaved supplier-catalogue edits.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                if (current.state.catalogues.some(row => row.id === draft.id)) { // NEW
                    actions.append(button(draft.withdrawn ? 'Restore catalogue' : 'Withdraw catalogue', () => run(async () => { draft.withdrawn = !draft.withdrawn; editorDraft = draft; dirty = true; await save(); }), 'danger', draft.withdrawn ? 'Restore this supplier catalogue.' : 'Withdraw this supplier catalogue.')); // CHANGE: every catalogue write acknowledges the same submitted snapshot and retains later edits. // CHANGE: P2 tooltip scope and prerequisites.
                    actions.append(button('Publish sharing change', () => run(async () => { if (dirty) throw new Error('Save the catalogue and review its products before publishing.'); if (!communityId) throw new Error('Choose the community first.'); await api.procurementPublish({ garden: reference(), year, id: draft.id, communityId }); view.status.textContent = 'Sharing publication submitted. Refresh community catalogues to check acceptance.'; }), undefined, "Publish the reviewed supplier-catalogue sharing change.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
            } else actions.append(button('Copy to project', () => { editorDraft = { ...structuredClone(draft), id: uid('catalogue'), name: draft.name + ' (project copy)', withdrawn: false, scope: 'project' }; selectedCatalogue = editorDraft.id; dirty = true; renderCatalogues(); })); // NEW
            host.append(actions, el('p', 'Material references use the accepted crop/variety identity or irrigation part ID. Product selection does not change technical definitions.', 'procurement-muted')); // NEW
        } // NEW
        function renderPurchasing() { // NEW
            purchasingPanel.replaceChildren(); toolbar(purchasingPanel);
            if (purchasingTab !== 'Shopping list') purchasingPanel.append(el('p', 'These records cover all gardens in this project.', 'procurement-muted'));
            if (purchasingTab === 'Orders') renderOrders(); else if (purchasingTab === 'Stock') renderInventory(); else renderBom(); // NEW
        } // NEW
        async function findMatches({ wider = false, unlock = false } = {}) {
            const token = generation, project = selectedProject, season = year, previous = matchOptions;
            let result;
            loading = true;
            try { result = await api.procurementMatches({ garden: reference(), year, wider, unlock }); }
            finally { if (token === generation) loading = false; }
            if (disposed || token !== generation || project !== selectedProject || season !== year || previous !== matchOptions) return;
            if (result.revision !== current.revision) {
                matches = null;
                if (purchasingTab === 'Shopping list') renderMatches();
                throw Error('The shopping list changed. Refresh before comparing suppliers.');
            }
            matchOptions = { project, year, wider, unlock };
            matches = result;
            if (purchasingTab === 'Shopping list') renderMatches();
        }
        function renderMatches() {
            const host = purchasingPanel.querySelector('.supplier-matches') || el('section', undefined, 'procurement-panel supplier-matches');
            host.replaceChildren();
            host.setAttribute('aria-label', 'Supplier comparison');
            const header = el('div', undefined, 'supplier-match-heading');
            header.append(el('p', 'Compare whole packs for irrigation, seeds and starters across all your gardens.'),
                button(matches ? 'Refresh matches' : 'Find supplier matches', () => run(() => findMatches(matchOptions || {})), 'open'));
            host.append(header);
            if (!host.parentNode) purchasingPanel.append(host);
            if (!matches) return;
            const result = matches, { wider, unlock } = matchOptions;
            const controls = el('div', undefined, 'procurement-actions');
            const keep = el('input');
            keep.type = 'checkbox';
            keep.checked = !unlock;
            keep.addEventListener('change', () => {
                const next = !keep.checked;
                keep.checked = !unlock;
                void run(() => findMatches({ wider, unlock: next }));
            });
            controls.append(field('Lock saved product choices', keep),
                button(wider ? 'Use enabled catalogues' : 'Search more suppliers', () => run(() => findMatches({ wider: !wider, unlock }))),
                button('Close comparison', () => { matches = matchOptions = null; renderMatches(); }));
            host.append(controls, el('p', wider ? 'Includes accessible project and community catalogues. New catalogues require your approval.' :
                'Using enabled catalogues and garden overrides. Changes here apply only to this comparison.', 'procurement-muted'));
            for (const message of result.warnings || []) {
                if (!current.warnings?.includes(message)) host.append(el('p', message, 'procurement-notice warning'));
            }
            if (result.limited) host.append(el('p', 'Estimated matches. The search checked a limited set of combinations, so a better option may exist.', 'procurement-notice warning'));
            if (!result.requirements) host.append(el('p', 'No outstanding requirements across your gardens.'));
            const qty = value => Number(value.toFixed(6));
            function unresolved(rows) {
                if (!rows.length) return;
                const detail = el('details', undefined, 'procurement-notice warning');
                detail.append(el('summary', rows.length + ' uncovered requirement' + (rows.length === 1 ? '' : 's')));
                for (const row of rows) detail.append(el('p', row.name + ' · ' + row.garden + ' · ' + qty(row.needed) + ' ' + row.unit + ' — ' + row.reason));
                host.append(detail);
            }
            unresolved(result.unresolved);
            if (!result.groups.length) return;
            const drafts = current.state.orders.filter(order => order.status === 'draft');
            if (drafts.length) host.append(el('p', 'Check your ' + drafts.length + ' existing draft' + (drafts.length === 1 ? '' : 's') + ' in Orders. Drafts still count as unpurchased.', 'procurement-notice warning'));
            for (const group of result.groups) {
                const { currency, productsOnly, choices } = group;
                const price = n => money(n, currency);
                host.append(el('h4', (productsOnly ? 'Products only' : 'Including delivery or pickup') + ' · ' + currency));
                if (productsOnly) host.append(el('p', 'Some fees or arrangements need confirmation. This comparison excludes all shipping and delivery fees.', 'procurement-muted'));
                if (currency !== result.currency && result.currency) host.append(el('p', 'Conversion unavailable. Compare these prices separately.', 'procurement-muted'));
                if (choices.length > 1) {
                    const savings = choices[0].total - choices[1].total;
                    host.append(el('p', 'Splitting between ' + choices[1].suppliers + ' suppliers saves ' +
                        price(savings) + (productsOnly ? ' before fees.' : ' including fees.'), 'supplier-match-savings'));
                }
                function units(value, unit) {
                    const n = qty(value);
                    return n + ' ' + (unit === 'm' ? 'm' : unit === 'each' ? (n === 1 ? 'piece' : 'pieces') : unit + (n === 1 ? '' : 's'));
                }
                const grid = el('div', undefined, 'supplier-match-grid');
                for (const choice of choices) {
                    const card = el('article', undefined, 'supplier-match-card');
                    const title = { both: 'Fewest suppliers and lowest ' + (productsOnly ? 'product cost' : 'total'),
                        fewest: 'Fewest suppliers', lowest: productsOnly ? 'Lowest product cost' : 'Lowest total' }[choice.mode];
                    const converted = choice.orders.some(order => order.rate);
                    card.append(el('h5', title), el('strong', (converted ? '≈ ' : '') + price(choice.total)),
                        el('p', choice.suppliers + ' supplier' + (choice.suppliers === 1 ? '' : 's') + ' · ' + choice.covered + ' of ' + result.requirements + ' needs covered'));
                    if (!productsOnly) card.append(el('p', price(choice.products) + ' products + ' + price(choice.fee) + ' fees', 'procurement-muted'));
                    card.append(el('p', [...new Set(choice.orders.map(order => order.supplier))].join(' · ')));
                    const detail = el('details');
                    detail.append(el('summary', 'Review ' + choice.orders.length + ' order' + (choice.orders.length === 1 ? '' : 's')));
                    for (const order of choice.orders) {
                        const section = el('section'), original = n => money(n, order.currency);
                        section.append(el('b', order.supplier + ' · ' + order.currency + ' · ' + original(order.subtotal)));
                        const terms = order.fulfillment;
                        if (terms) section.append(el('p', root.TrellisFulfillmentCore.describe({ ...terms, reason: order.reason, level: order.confirmed ? 0 : 1 })));
                        else section.append(el('p', order.reason || 'Confirm delivery or collection with the supplier.'));
                        if (order.rate) section.append(el('p', 'Converted estimate · ' + order.rate.date + (order.rate.stale ? ' · older cached rate' : ''), 'procurement-muted'));
                        for (const line of order.lines) {
                            const item = line.product;
                            section.append(el('p', item.name + ' · ' + item.sku + ' · ' + line.packs + ' × ' + units(item.packQuantity, item.unit) +
                                ' at ' + original(item.price) + ' per pack · ' + original(line.estimate)),
                                el('p', line.allocations.map(a => a.garden + ' ' + units(a.quantity, item.unit)).join(' · ') +
                                    ' · Excess ' + units(line.excess, item.unit), 'procurement-muted'));
                        }
                        detail.append(section);
                    }
                    detail.append(el('p', 'Drafts stay private in Orders. Place orders directly with each supplier.', 'procurement-muted'));
                    const create = button('Create order drafts', () => run(async () => {
                        if (disposed || result !== matches || result.revision !== current.revision) throw Error('Refresh supplier matches before drafting.');
                        if (checks.some(box => !box.checked)) throw Error('Review the new catalogues first.');
                        await command('orders.match', { basketId: choice.id, wider, unlock,
                            reviewed: choice.reviews.map(({ id, revision }) => ({ id, revision })) });
                        if (!disposed) openOrders?.();
                    }), 'confirm');
                    const checks = choice.reviews.map(cat => {
                        const box = el('input');
                        box.type = 'checkbox';
                        box.addEventListener('change', () => create.disabled = checks.some(item => !item.checked));
                        detail.append(field('Adopt ' + cat.name + ' · ' + cat.supplier + ' · v' + cat.revision +
                            (cat.communityId ? ' · ' + cat.communityId : ''), box));
                        return box;
                    });
                    create.disabled = !!checks.length;
                    detail.append(create);
                    card.append(detail);
                    grid.append(card);
                }
                host.append(grid);
                unresolved(group.unresolved);
            }
        }
        function renderBom() { // NEW
            const bom = current.bom, visibleRows = bom.rows.filter(row => !selectedGarden || row.gardenKey === selectedGarden); // NEW
            const summary = el('div', undefined, 'procurement-toolbar procurement-panel'); summary.append(el('span', 'Estimated purchase · all gardens: ' + (Object.entries(bom.totals).map(([currency, total]) => money(total, currency)).join(' · ') || 'No priced purchases')), el('span', bom.unresolved.length + ' to review across all gardens')); const unpriced = bom.purchases.filter(row => row.estimate === null).length; if (unpriced) summary.append(el('span', 'Excludes ' + unpriced + ' unpriced purchase line(s)')); // CHANGE
            const projected={...bom.totals};
            const totals=()=>{
                summary.firstChild.textContent='Estimated purchase · all gardens: '+(Object.entries(projected).map(([currency,total])=>money(total,currency)).join(' · ')||'No priced purchases');
            };
            purchasingPanel.append(summary); // NEW
            for (const warning of current.warnings || []) purchasingPanel.append(el('p', warning, 'procurement-notice warning')); // NEW
            if (api.procurementMatches) renderMatches();
            const groups = new Map(); // NEW
            for (const row of visibleRows) { const supplier = row.chosen?.catalogue.supplier || 'Unresolved supplier'; if (!groups.has(supplier)) groups.set(supplier, []); groups.get(supplier).push(row); } // NEW
            for (const [supplier, rows] of groups) { // NEW
                const panel = el('section', undefined, 'procurement-panel'), grid = table(['Product / garden', 'Required', 'Available', 'On order', 'Still to buy', 'Supplier product / review']); // NEW
                panel.append(el('h4', supplier)); // NEW
                for (const row of rows) { // NEW
                    const tr = el('tr'); td(tr, row.name + ' · ' + row.garden); if (row.section !== 'irrigation') root.TrellisCropArt?.thumbnail(tr.firstChild, row.name.split(/ · | \/ /)[0]);
                    const reviewRoute = row.section === 'irrigation' && row.unit === 'm' && row.blocker;
                    const required = td(tr, reviewRoute ? 'Review route' : row.required + ' ' + row.unit);
                    if (!reviewRoute && row.allowanceM > 0) {
                        required.append(el('div', 'Includes ' + Number(row.allowanceM.toFixed(3)) + ' m elevation allowance', 'procurement-muted'));
                    }
                    const available = el('div', row.available + ' ' + row.unit + ' allocated here');
                    if (!row.issue?.includes('propagation')) available.append(stockEditor(row));
                    td(tr, available);
                    td(tr, Number(row.onOrder.toFixed(3))); td(tr, reviewRoute ? 'Unknown' : Number(row.needed.toFixed(3)));
                    const picker = select([{ id: '', name: row.issue || 'Choose supplier product' }, ...row.eligible.map((offer, index) => ({ id: String(index), name: offer.catalogue.supplier + ' · ' + offer.product.name + ' · ' + offer.product.sku + (offer.method?' · '+money(offer.subtotal,offer.catalogue.currency)+' · '+root.TrellisFulfillmentCore.describe(offer.method):'') + (offer.catalogue.withdrawn ? ' · Withdrawn' : '') }))], row.chosen ? String(row.eligible.findIndex(offer => offer.catalogue.id === row.chosen.catalogue.id && offer.product.id === row.chosen.product.id)) : '', () => {}); // NEW
                    const choice = el('div'); choice.append(picker, button('Remember selection', () => run(async () => { const offer = row.eligible[Number(picker.value)]; if (picker.value === '' || !offer) throw new Error('Choose a supplier product.'); await command('mapping.set', { key: JSON.stringify([row.gardenKey, P().resource(row)]), mapping: { catalogueId: offer.catalogue.id, productId: offer.product.id, revision: offer.catalogue.revision } }); }))); // NEW
                    if (row.section === 'seeds') {
                        if (row.substitute || row.incoming) choice.append(el('span', (row.substitute || 0) + ' substitutes · ' + (row.incoming || 0) + ' incoming'));
                        if (findSeeds && root.trellisExchange?.seedMatches && row.needed > 0) choice.append(button('Find seed matches', () => run(() => findSeeds(selectedProject, year, P().stockKey(row))), 'open'));
                    }
                    if (row.issue) choice.append(el('p', row.issue, 'procurement-muted')); td(tr, choice); grid.append(tr); // NEW
                } // NEW
                panel.append(grid.scroll); purchasingPanel.append(panel); // NEW
            } // NEW
            if (!visibleRows.length) purchasingPanel.append(el('p', 'No outstanding saved planting or irrigation requirements for this selection.')); // NEW
            const purchases = el('section', undefined, 'procurement-panel'); purchases.append(el('h4', 'Combined supplier purchases · all gardens')); // NEW
            if (bom.purchases.length) purchases.append(el('p', 'A draft combines the quantities below across all gardens. It stays in Orders until you place the order directly with the supplier.'));
            const grouped = new Map(); // NEW
            for (const row of bom.purchases) { const key = JSON.stringify([row.project||'',row.supplier, row.currency]); if (!grouped.has(key)) grouped.set(key, []); grouped.get(key).push(row); } // NEW
            for (const rows of grouped.values()) { // NEW
                const group = el('div'); group.append(el('h4', rows[0].supplier + ' · ' + rows[0].currency)); // NEW
                for (const row of rows) { const detail = el('details'); detail.append(el('summary', row.product.name + ' · ' + row.packs + ' pack(s) · ' + money(row.estimate, row.currency) + ' · excess ' + Number(row.excess.toFixed(3)) + ' ' + row.product.unit)); for (const allocation of row.allocations) detail.append(el('p', allocation.garden + ' · ' + allocation.quantity + ' ' + row.product.unit)); group.append(detail); } // NEW
                const options=rows[0].methods;
                let fulfillment;
                if(options) {
                    const methods=options.filter(o=>o.currency), description=el('p');
                    let prior=options[0]?.fee || 0;
                    const show=id=>{
                        const selected=methods.find(m=>m.method===id);
                        if(!selected) {description.textContent=options.map(o=>o.reason).join(' · ');return;}
                        const {level,reason,...quote}=selected;
                        fulfillment=quote;
                        projected[quote.currency]+=(quote.fee||0)-prior;prior=quote.fee||0;totals();
                        description.textContent='Products '+money(quote.subtotal,quote.currency)+' · '+root.TrellisFulfillmentCore.describe(selected);
                    };
                    const choice=select(methods.map(m=>({id:m.method,name:root.TrellisFulfillmentCore.methods[m.method]})),methods[0]?.method,show);
                    choice.setAttribute('aria-label','Supplier order method');show(choice.value);group.append(choice,description);
                } else group.append(el('small','Confirm shipping or collection directly with the supplier.'));
                group.append(button('Create supplier order draft', () => run(async () => {
                    await command('order.create', { id: uid('order'), ...(fulfillment ? {fulfillment}:{}), purchaseIds: rows.map(row => row.id) });
                    if (!disposed) openOrders?.();
                }), 'confirm', "Create a supplier order draft from the reviewed shortages and pack quantities.")); purchases.append(group); // NEW // CHANGE: P2 tooltip scope and prerequisites.
            } // NEW
            purchasingPanel.append(purchases, button('Export BOM CSV', () => download('purchasing-bom-' + year + '.csv', P().csv([['Supplier', 'Product', 'Garden', 'Required', 'Unit', 'Available', 'Outstanding orders', 'Still to buy', 'Review'], ...visibleRows.map(row => [row.chosen?.catalogue.supplier || '', row.name, row.garden, row.required, row.unit, row.available, row.onOrder, row.needed, row.issue])])))); // NEW
        } // NEW
        function stockEditor(item) {
            const { section, ref, varietyRef = '', unit, name } = item;
            const box = el('div'), value = current.onHand?.[P().resource(item)];
            const amount = input(value < 0 ? '' : value, () => {}, 'number');
            amount.placeholder = 'Uncounted';
            amount.step = unit === 'm' ? 'any' : '1';
            amount.required = true;
            amount.setAttribute('aria-label', name + ' · Project stock (' + unit + ')');
            if (value < 0) box.append(el('p', 'Short by ' + -value + ' ' + unit, 'procurement-notice warning'));
            const save = button('Save count', () => run(async () => {
                if (!amount.reportValidity() || !save.isConnected) return;
                save.disabled = true;
                try { await command('stock.set', { section, ref, varietyRef, unit, name, quantity: Number(amount.value) }); }
                finally { save.disabled = false; }
            }), 'confirm', 'Set the total on hand across all of your gardens in this project.');
            box.append(field('Project stock (' + unit + ')', amount), save);
            return box;
        }
        function renderStockSection(section, title) {
            const list = new Map(), seeds = section === 'seeds';
            const add = item => list.set(P().resource(item), item);
            const materials = current.materials || [];
            for (const material of materials.filter(m => m.section === (seeds ? 'plants' : 'irrigation'))) {
                const crop = material.varietyRef && materials.find(m => m.ref === material.ref && !m.varietyRef);
                add({ ...material, section, name: crop ? crop.name + ' · ' + material.name : material.name, unit: seeds ? 'seed' : material.unit });
            }
            for (const item of current.requirements.filter(r => r.section === section)) add(item);
            if (!seeds) for (const item of current.state.irrigation.items) add({ ...item, section });
            for (const key of Object.keys(current.onHand || {})) {
                const [kind, ref, varietyRef] = JSON.parse(key);
                if (kind === section && !list.has(key)) add({ section, ref, varietyRef, unit: 'seed', name: varietyRef || ref });
            }
            const panel = el('section', undefined, 'procurement-panel');
            panel.append(el('h4', title));
            const available = [...list.values()].sort((a, b) => a.name.localeCompare(b.name));
            const controls = el('div', undefined, 'procurement-toolbar'), editor = el('div');
            const pick = select([{ id:'', name:'Choose an item' }, ...available.map((item, i) => ({ id:String(i), name:item.name }))], '', value => {
                editor.replaceChildren();
                if (value !== '') editor.append(stockEditor(available[Number(value)]));
            });
            controls.append(field(seeds ? 'Crop / variety' : 'Part', pick), editor);
            panel.append(controls);
            const grid = table(['Item', 'Allocated to garden needs', 'On hand']);
            for (const item of available) {
                const key = P().resource(item);
                if (!Object.hasOwn(current.onHand || {}, key)) continue;
                const tr = el('tr'), allocated = current.bom.rows.filter(r => P().resource(r) === key).reduce((n, r) => n + r.available, 0);
                td(tr, item.name); td(tr, Number(allocated.toFixed(6)) + ' ' + item.unit); td(tr, stockEditor(item)); grid.append(tr);
            }
            panel.append(grid.body.rows.length ? grid.scroll : el('p', 'No counts recorded yet.', 'procurement-muted'));
            purchasingPanel.append(panel);
        }
        function renderReceipt(order, line, row) {
            const total = P().ordered(line), unit = line.product.unit;
            const quantity = n => n + ' ' + ({ seed:'seeds', plant:'plants', each:'pieces', m:'m' })[unit];
            const receipt = el('div', quantity(line.received) + ' of ' + quantity(total));
            const change = el('div');
            td(row, receipt); td(row, change);
            if (!['ordered', 'received'].includes(order.status)) {
                change.textContent = order.status === 'draft' ? 'Mark ordered before recording a delivery.' : 'Cancelled. Received stock retained.';
                return;
            }
            const before = current.onHand?.[P().resource({ ...line.product, section: line.section })] ?? 0;
            const amount = input(line.received, preview, 'number');
            amount.max = String(total); amount.required = true;
            amount.step = unit === 'm' ? 'any' : '1';
            const description = el('div'), submit = button('Record receipt', () => run(async () => {
                if (!submit.isConnected || !preview()) return;
                const received = Number(amount.value);
                submit.disabled = true; amount.disabled = true;
                try {
                    await command(received < line.received ? 'order.correctReceipt' : 'order.receive', { id: order.id, lineId: line.id, received });
                } finally { amount.disabled = false; preview(); }
            }), 'confirm');
            description.setAttribute('aria-live', 'polite');
            receipt.append(field('Total received to date', amount));
            change.append(description, submit);
            function preview() {
                const received = Number(amount.value), correcting = received < line.received;
                submit.disabled = true;
                submit.textContent = correcting || line.received === total ? 'Correct receipt' : 'Record receipt';
                if (amount.value === '' || !amount.checkValidity()) {
                    description.textContent = 'Enter a valid total between 0 and ' + quantity(total) + '.';
                    return false;
                }
                if (received === line.received) {
                    description.textContent = 'On hand · ' + quantity(before) + ' · ' + quantity(Number((total - received).toFixed(9))) + ' on order';
                    return false;
                }
                try {
                    const { delta, remaining } = P().receiptChange(order, line, received, correcting);
                    const next = Number((before + delta).toFixed(9));
                    description.replaceChildren(el('strong', quantity(before) + ' → ' + quantity(next)),
                        el('p', (delta > 0 ? '+' : '') + quantity(delta) + ' · ' + quantity(remaining) + ' still on order'));
                    if (order.status === 'received') description.append(el('p', 'This will reopen the order.'));
                    if (correcting && next < 0) throw Error('There is not enough stock left for this correction.');
                    submit.disabled = false;
                    return true;
                } catch (error) { description.textContent = error.message; return false; }
            }
            preview();
        }
        function renderOrders() { // NEW
            if (!current.state.orders.length) purchasingPanel.append(el('p', 'No supplier orders yet. Create a draft from your shopping list.')); // NEW
            for (const order of current.state.orders) { // NEW
                const panel = el('section', undefined, 'procurement-panel'); panel.append(el('h4', order.supplier + ' · ' + (order.reference || 'Order ' + (current.state.orders.indexOf(order) + 1))), el('p', order.status + ' · ' + order.currency)); // NEW
                panel.append(el('p', 'Orders are private records. Place or cancel orders directly with your supplier.', 'procurement-muted'));
                if (order.lines.every(line => Number.isFinite(line.product.price))) {
                    const total = order.lines.reduce((sum, line) => sum + line.quantity * line.product.price, 0);
                    if (order.fulfillment) panel.append(el('p','Products '+money(total,order.currency)+' · '+root.TrellisFulfillmentCore.describe(order.fulfillment)));
                    else panel.append(el('strong', 'Order total · ' + money(total, order.currency)), el('p', 'Products only. Confirm shipping or collection with the supplier.', 'procurement-muted'));
                }
                const referenceInput = input(order.reference, () => {}), actions = el('div', undefined, 'procurement-actions'); // NEW
                actions.append(field('External order reference', referenceInput), button('Save reference', () => run(() => command('order.update', { id: order.id, reference: referenceInput.value })))); // NEW
                if (order.status === 'draft') actions.append(button('Mark ordered', () => run(() => command('order.update', { id: order.id, status: 'ordered' })), 'confirm', "Mark this supplier order as ordered.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                if (order.status === 'ordered' && order.lines.every(line => line.received === P().ordered(line))) actions.append(button('Complete received order', () => run(() => command('order.update', { id: order.id, status: 'received' })), 'confirm', "Complete this received supplier order.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                if (!['cancelled', 'received'].includes(order.status)) actions.append(button('Cancel order', () => run(() => command('order.update', { id: order.id, status: 'cancelled' })), 'danger', "Cancel this supplier order.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                panel.append(actions); // NEW
                const grid = table(['Product', 'Packs', 'Received', 'Stock change']); // NEW // CHANGE: plain-language UI.
                for (const line of order.lines) { // NEW
                    const row = el('tr'); td(row, line.product.name + ' · ' + line.product.sku); // CHANGE
                    root.TrellisCropArt?.thumbnail(row.firstChild, line.product.name.split(/ · | \/ /)[0]);
                    const packs = el('div', line.quantity + ' × ' + line.product.packQuantity + ' ' + line.product.unit); if (order.status === 'draft') { const amount = input(line.quantity, () => {}, 'number'); packs.append(field('Packs to order', amount), button('Save packs', () => run(() => command('order.update', { id: order.id, lineId: line.id, quantity: Number(amount.value) })))); } td(row, packs); // NEW
                    renderReceipt(order, line, row);
                    grid.append(row);
                } // NEW
                panel.append(grid.scroll, button('Export order CSV', () => download(order.id + '.csv', P().csv([['Supplier', 'SKU', 'Product', 'Packs', 'Quantity per pack', 'Unit', 'Pack price', 'Currency'], ...order.lines.map(line => [order.supplier, line.product.sku, line.product.name, line.quantity, line.product.packQuantity, line.product.unit, line.product.price, order.currency])])))); purchasingPanel.append(panel); // NEW
            } // NEW
        } // NEW
        function renderInventory() { // NEW
            purchasingPanel.append(el('p', 'Your stock is shared across all your gardens in this project. Recording a delivery adds the amount received.'), el('h4', 'Starter plants')); // NEW
            const rows = starterDraft || structuredClone(current.state.starters.items), crops = (current.materials || []).filter(row => row.section === 'plants'), grid = table(['Crop / variety', 'Name', 'Plants on hand', 'Reserved', 'Available', '']); // CHANGE
            function render() { // NEW
                grid.body.replaceChildren(); // CHANGE
                for (const [index, item] of rows.entries()) { // NEW
                    const row = el('tr'), changed = () => { starterDraft = rows; stockDirty = true; }, chosen = crops.findIndex(crop => crop.ref === item.cropRef && crop.varietyRef === String(item.varietyRef || '')); // NEW
                    const choices = [{ id: '', name: 'Choose crop / variety' }, ...crops.map((crop, index) => ({ id: String(index), name: crop.name + (crop.varietyRef ? ' · variety' : '') }))]; if (chosen < 0 && item.cropRef) choices.push({ id: 'retained', name: item.name || 'Retained crop' }); // NEW
                    td(row, select(choices, chosen >= 0 ? String(chosen) : item.cropRef ? 'retained' : '', value => { const crop = value !== '' ? crops[Number(value)] : null; if (!crop) return; item.cropRef = crop.ref; item.varietyRef = crop.varietyRef; item.name = crop.name; changed(); render(); })); // NEW
                    td(row, input(item.name, value => { item.name = value; changed(); })); // NEW
                    const reserved = item.cropRef ? Object.values(current.state.starters.reservations).filter(reservation => reservation.key === P().stockKey(item)).reduce((sum, reservation) => sum + reservation.quantity, 0) : 0, available = el('span', Math.max(0, item.plants - reserved)); // NEW
                    td(row, input(item.plants, value => { item.plants = Number(value); available.textContent = Math.max(0, item.plants - reserved); changed(); }, 'number')); td(row, reserved); td(row, available); // NEW
                    td(row, button('Remove', () => { rows.splice(index, 1); changed(); render(); }, 'danger', 'Remove this starter-stock entry from the inventory draft.')); grid.append(row); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                } // NEW
            } // NEW
            purchasingPanel.append(grid.scroll, button('Add starter stock', () => { const candidate = current.requirements.find(row => row.section === 'starters'); rows.push({ cropRef: candidate?.ref || '', varietyRef: candidate?.varietyRef || '', name: candidate?.name || '', plants: 0 }); starterDraft = rows; stockDirty = true; render(); }), button('Save starter stock', () => run(() => command('starters.save', { items: rows })), 'confirm', "Save the edited starter-stock quantities.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            render(); // NEW
            purchasingPanel.append(button('Discard inventory edits', () => { starterDraft = null; stockDirty = false; renderPurchasing(); }, 'danger', "Discard the unsaved inventory edits.")); // NEW // CHANGE: P2 tooltip scope and prerequisites.
            renderStockSection('seeds', 'Seeds');
            if (root.TrellisInventories?.openSeeds) purchasingPanel.append(button('Open seed inventory', () => root.TrellisInventories.openSeeds({ garden: reference() }))); // NEW
            renderStockSection('irrigation', 'Irrigation materials');
        } // NEW
        await load(); // NEW
        return { async focusSeeds(project, season) {
            if (loading || dirty || stockDirty) throw new Error('Finish the current Supplies edit before opening seed packs.');
            selectedProject = project; year = season; section = 'seeds'; selectedGarden = ''; selectedCatalogue = '';
            await load();
        }, show(name) { if (current && purchasingTab !== name) { purchasingTab = name; renderPurchasing(); } }, reload: load, needs: () => current?.needs || [], dirty: () => dirty || stockDirty }; // CHANGE
    } // NEW
    root.TrellisProcurement = Object.freeze({ mount, renderAvailability, availabilityEditor }); // NEW
})(typeof window !== 'undefined' ? window : globalThis); // NEW

