/** Shared inventory navigation and editors. Graph adapters retain the editor's unsaved document. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const S = root.TrellisSeedsCore; // NEW
    function element(tag, text) { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; } // NEW
    function button(text, action) { // NEW
        const node = element('button', text); node.type = 'button'; node.addEventListener('click', action); // NEW
        root.Trellis?.ui?.applyButtonStyle?.(node, 'neutral'); return node; // NEW
    } // NEW
    function showError(error) { root.alert(error.message || String(error)); } // NEW
    /** Independent overlays leave the active Year Planner and its draft mounted underneath. */ // NEW
    function modal(title, options = {}) { // CHANGE: reusable dialogs may carry an explicit fixed startup palette.
        const previous = document.activeElement, overlay = element('div'), dialog = element('section'), heading = element('h2', title), body = element('div'), footer = element('div'), status = element('p'); // NEW
        overlay.style.cssText = 'position:fixed;inset:0;z-index:12000;background:#0006;display:flex;align-items:center;justify-content:center;padding:24px;'; // NEW
        dialog.style.cssText = 'background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#222);border:1px solid var(--trellis-control-border,#888);border-radius:8px;width:1000px;max-width:100%;max-height:90vh;overflow:auto;padding:20px;box-sizing:border-box;font:13px/1.5 system-ui,sans-serif;'; // NEW
        dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', title); // NEW
        dialog.classList.add('trellis-surfaces'); body.dataset.trellisSurface = 'entry'; heading.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
        if (options.surfaceTheme === 'parchment') dialog.dataset.trellisSurfaceTheme = 'parchment'; // NEW
        status.setAttribute('role', 'status'); footer.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:18px;'; // NEW
        let dirty = () => false, busy = false; const disposers = []; // NEW // NEW
        const destroy = () => { overlay.remove(); disposers.forEach(dispose => dispose()); previous?.focus?.(); return true; }; // NEW
        const close = () => { if (busy || dirty() && !root.confirm('Discard unsaved changes?')) return false; return destroy(); }; // NEW
        overlay.addEventListener('keydown', event => { // NEW
            if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); } // NEW
            if (event.key === 'Tab') { // NEW
                const nodes = [...dialog.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(node => !node.disabled && node.offsetParent !== null), first = nodes[0], last = nodes.at(-1); // NEW
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } // NEW
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } // NEW
            } // NEW
        }); // NEW
        footer.append(button('Close', close)); dialog.append(heading, body, status, footer); overlay.append(dialog); document.body.append(overlay); footer.firstChild.focus(); // NEW
        return { body, footer, status, close, destroy, onClose: fn => disposers.push(fn), dirty: fn => { dirty = fn; }, async run(action) { if (busy) return; busy = true; status.textContent = ''; status.style.color = ''; try { return await action(); } catch (error) { status.style.color = 'var(--trellis-red,#b91c1c)'; status.textContent = error.message; } finally { busy = false; } } }; // NEW
    } // NEW
    function input(value, change, type = 'text') { // NEW
        const node = element('input'); node.type = type; node.value = value ?? ''; node.defaultValue = node.value; node.style.width = type === 'number' ? '100px' : '150px'; node.style.maxWidth = '100%'; node.addEventListener('input', () => node.setCustomValidity('')); node.addEventListener('change', () => { try { change(node.value); } catch (error) { node.setCustomValidity(error.message); node.reportValidity(); } }); return node; // NEW
    } // NEW
    function select(values, value, change) { // NEW
        const node = element('select'); for (const entry of values) { const option = element('option', entry.label); option.value = entry.id; node.append(option); } // NEW
        node.value = value; node.addEventListener('change', () => change(node.value)); return node; // NEW
    } // NEW
    function graphAdapter(ui, garden, options) { // CHANGE
        const graph = ui.editor.graph, model = graph.getModel(), raw = name => garden.getAttribute(name) || ''; // NEW
        const users = graph.__trellisUsers; // NEW
        const canEdit = () => !users?.isEnabled?.() || users.getCurrentUser()?.admin || raw('trellis_owner_user_id') === users.getCurrentUser()?.id || users.effectiveCapabilitiesForCell(garden).includes('manage_scope_content'); // NEW
        return { // NEW
            async read() { // NEW
                const seeds = S.normalize(raw(S.ATTR) || null), plans = JSON.parse(raw('plan_year_json') || '{}'), references = JSON.parse(raw('trellis_references_json') || 'null'); // NEW
                return { seeds, plans, references, ...S.planningStatus(seeds, plans, references), canEdit: canEdit(), revision: raw(S.ATTR) }; // CHANGE
            }, // NEW
            async save(snapshot, items) { // NEW
                if (model.getCell(garden.id) !== garden || !canEdit()) throw new Error('Garden access changed. Reopen Inventories.'); // NEW
                if (raw(S.ATTR) !== snapshot.revision) throw new Error('The seed inventory changed. Keep this draft open and reconcile the latest stock before saving.'); // NEW
                S.validateDefinitions(items, JSON.parse(raw('trellis_references_json') || 'null')); // NEW
                const next = S.normalize({ ...snapshot.seeds, items }); // NEW
                const node = garden.value?.cloneNode?.(true) || mxUtils.createXmlDocument().createElement('object'); node.setAttribute(S.ATTR, JSON.stringify(next)); // NEW
                const context = graph.__trellisEditContext || root.TrellisEditContext?.install(ui); // CHANGE
                const apply = () => { model.beginUpdate(); try { model.setValue(garden, node); } finally { model.endUpdate(); } }; // CHANGE
                if (context?.apply) context.apply({ cells: [garden], manualSources: [garden], includeAncestors: false }, apply); else apply(); // CHANGE
                snapshot.seeds = S.normalize(raw(S.ATTR)); snapshot.revision = raw(S.ATTR); return { persistence: 'diagram-draft' }; // NEW
            }, // NEW
            equipment: () => graph.__trellisEquipment.openDialog(garden, { surfaceTheme: options.surfaceTheme }) // CHANGE
        }; // NEW
    } // NEW
    async function chooseGarden(options) { // CHANGE
        if (!root.trellisInventories) throw new Error('Inventories requires the Trellis desktop bridge.'); // NEW
        const result = await root.trellisInventories.list(); // NEW
        if (!result.gardens.length) throw new Error(result.errors?.[0]?.message || 'Add a garden with accepted crop references to Garden Projects first.'); // NEW
        if (result.gardens.length === 1) return result.gardens[0]; // NEW
        return new Promise(resolve => { // NEW
            const view = modal('Choose a garden', options); let selected = result.gardens[0]; // CHANGE
            view.body.append(select(result.gardens.map((garden, index) => ({ id: String(index), label: garden.name })), '0', index => { selected = result.gardens[Number(index)]; })); // NEW
            view.footer.prepend(button('Open inventory', () => { resolve(selected); view.close(); })); // NEW
            view.onClose(() => resolve(null)); // NEW
        }); // NEW
    } // NEW
    async function provider(options) { // NEW
        if (options.garden && options.ui) return graphAdapter(options.ui, options.garden, options); // CHANGE
        const garden = options.gardenRef || await chooseGarden(options); if (!garden) return null; // CHANGE
        return { // NEW
            read: () => root.trellisInventories.read({ garden }), // NEW
            async save(snapshot, items) { await root.trellisInventories.saveSeeds({ garden, items, base: snapshot.seeds }); Object.assign(snapshot, await root.trellisInventories.read({ garden })); return { persistence: 'accepted' }; }, // NEW // NEW
            async equipment() { // NEW
                let snapshot = await root.trellisInventories.read({ garden }); // CHANGE: advance the accepted comparison base after every save.
                if (!root.TrellisEquipmentEditor) throw new Error('The Equipment editor is still loading.'); // NEW
                root.TrellisEquipmentEditor.open(JSON.parse(JSON.stringify(snapshot)), async catalogs => { // CHANGE: the editor receives a draft, never the comparison base.
                    const result = await root.trellisInventories.saveEquipment({ garden, catalogs, base: { equipment: snapshot.equipment, taskTypes: snapshot.taskTypes, capabilities: snapshot.capabilities, manifest: snapshot.references?.current || '' } }); // CHANGE
                    snapshot = await root.trellisInventories.read({ garden }); root.alert('Equipment saved. Review definition changes in Garden references.'); return result; // CHANGE
                }, { surfaceTheme: options.surfaceTheme }); // CHANGE: detached equipment inherits this opening's appearance.
            } // NEW
        }; // NEW
    } // NEW
    /** Crop choices use accepted portable entities, never display-name matching. */ // NEW
    function cropChoices(references) { // NEW
        if (!references) return []; // NEW
        const projected = root.TrellisReferenceCore.project(references); // NEW
        return projected.entities.filter(entry => !entry.retired && entry.table === 'Plants').flatMap(entry => { // NEW
            const plant = projected.tables.Plants.find(row => String(row.plant_id) === String(entry.key.plant_id)), name = plant?.plant_name || plant?.name || entry.entityId; // NEW
            const varieties = projected.entities.filter(variety => !variety.retired && variety.table === 'PlantVarieties').map(variety => ({ entry: variety, row: projected.tables.PlantVarieties.find(row => String(row.variety_id) === String(variety.key.variety_id)) })).filter(variety => String(variety.row?.plant_id) === String(entry.key.plant_id)); // NEW
            return [{ cropRef: entry.entityId, varietyRef: '', label: name }, ...varieties.map(variety => ({ cropRef: entry.entityId, varietyRef: variety.entry.entityId, label: name + ' / ' + (variety.row.variety_name || variety.row.name || variety.entry.entityId) }))]; // NEW
        }); // NEW
    } // NEW
    async function openSeeds(options = {}) {
        if (!options.editTransitionResolved && root.Trellis?.sharing?.transitionEditor) return root.Trellis.sharing.transitionEditor(() => openSeeds({ ...options, editTransitionResolved: true })); // CHANGE // NEW
        const source = await provider(options); if (!source) return; // NEW
        const snapshot = await source.read(), view = modal('Seeds inventory', options), items = JSON.parse(JSON.stringify(snapshot.seeds.items)), choices = cropChoices(snapshot.references); // CHANGE
        let baseline = JSON.stringify(items); view.dirty(() => baseline !== JSON.stringify(items) || [...view.body.querySelectorAll('input')].some(node => node.value !== node.defaultValue)); // NEW
        const warnings = element('div'); warnings.style.color = 'var(--trellis-warning,#92400e)'; warnings.setAttribute('aria-live', 'polite'); view.body.append(warnings); // CHANGE: recompute warnings alongside the editable stock view.
        view.body.append(element('p', 'Balances are current stock. Gram and packet conversions are estimates. Published sowing needs and accepted trades reduce available surplus.')); // NEW
        const table = element('table'); table.style.cssText = 'width:100%;min-width:630px;border-collapse:collapse;text-align:left;'; const body = element('tbody'); // NEW
        const header = element('tr'); for (const name of ['Crop / variety', 'Unit', 'Seeds per unit', 'Stock', 'Seeds', 'Protected', 'Reserved', 'Available']) { const th = element('th', name); th.scope = 'col'; th.style.cssText = 'padding:8px 8px 8px 0;border-bottom:1px solid var(--trellis-surface-border,#ddd);white-space:nowrap;'; header.append(th); } // NEW
        table.append(header, body); const tableScroll = element('div'); tableScroll.style.cssText = 'max-width:100%;overflow-x:auto;margin:12px 0;'; tableScroll.append(table); view.body.append(tableScroll); // NEW
        tableScroll.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
        function render() { // NEW
            body.replaceChildren(); // NEW
            const current = S.normalize({ ...snapshot.seeds, items }), protection = S.planningStatus(current, snapshot.plans, snapshot.references), availability = protection.availability; // CHANGE
            warnings.replaceChildren(...protection.warnings.map(warning => element('p', warning))); // NEW
            for (const item of items) { // NEW
                const row = element('tr'), entry = availability.find(entry => S.key(entry) === S.key(item)), name = choices.find(choice => S.key(choice) === S.key(item))?.label || item.label || S.key(item); // NEW
                row.append(element('td', name)); // NEW
                const unit = select([{ id: 'seed', label: 'Seeds' }, { id: 'g', label: 'Grams' }, { id: 'packet', label: 'Packets' }], item.unit, value => { item.unit = value; item.seedsPerUnit = value === 'seed' ? 1 : item.seedsPerUnit || 1; render(); }); // NEW
                const conversion = input(item.seedsPerUnit, value => { if (!(Number(value) > 0)) { view.status.style.color = 'var(--trellis-red,#b91c1c)'; view.status.textContent = 'Enter a positive estimated seed count per unit.'; return; } item.seedsPerUnit = Number(value); render(); }, 'number'); conversion.required = true; conversion.min = '0.000001'; conversion.step = 'any'; conversion.disabled = item.unit === 'seed'; // NEW
                const quantity = input(item.seeds / item.seedsPerUnit, value => { const number = Number(value); if (!Number.isFinite(number)) return; item.seeds = Math.sign(number) * S.counts(Math.abs(number), item); render(); }, 'number'); quantity.required = true; quantity.step = 'any'; // NEW
                for (const [name, control] of Object.entries({ unit, conversion, quantity })) { control.dataset.seedRecoveryKey = S.key(item); control.dataset.seedRecoveryField = name; } // NEW
                for (const control of [unit, conversion, quantity]) { if (!snapshot.canEdit) control.disabled = true; const cell = element('td'); cell.append(control); row.append(cell); } // NEW
                for (const value of [item.seeds, entry.planned, entry.reserved, entry.available]) row.append(element('td', value == null ? 'Unknown' : String(value))); // CHANGE
                if (entry.shortage) { row.style.color = '#a82020'; row.lastChild.textContent += ' — short ' + entry.shortage; } // NEW
                [...row.children].forEach(cell => { cell.style.cssText = 'padding:8px 8px 8px 0;border-bottom:1px solid var(--trellis-surface-border,#eee);'; }); body.append(row); // NEW
            } // NEW
        } // NEW
        const pageId = options.ui?.currentPage?.getId?.() || options.ui?.currentPage?.node?.getAttribute('id') || ''; // NEW
        const hold = options.garden && options.ui ? root.Trellis?.sharing?.registerEditor?.({ // NEW
             // NEW
            kind: 'inventory', inventoryType: 'seeds', targets: [JSON.stringify([pageId, options.garden.id])], // NEW
            element: view.body.closest('[role="dialog"]'), freeze() { view.dirty(() => false); }, // CHANGE
            capture: () => ({ pageId, objectId: options.garden.id, inventoryType: 'seeds', items: JSON.parse(JSON.stringify(items)), fields: [...view.body.querySelectorAll('input,select')].map(node => ({ type: node.type, value: node.value })) }), // NEW
            restore: draft => { if (draft) { items.splice(0, items.length, ...JSON.parse(JSON.stringify(draft.items))); baseline = JSON.stringify(items); render(); } }, // CHANGE
            save: async () => await save() === true, discard: () => view.destroy() // NEW
        }) : null; // NEW
        view.onClose(() => hold?.dispose(true)); // NEW
        view.body.addEventListener('input', () => hold?.touch()); view.body.addEventListener('change', () => hold?.touch()); // NEW
        async function save() { // NEW
            if (hold?.frozen?.()) return false; // CHANGE: programmatic Save cannot mutate a retained inventory draft.
            return view.run(async () => { // NEW
                for (const node of [...view.body.querySelectorAll('input')]) { if (!node.checkValidity()) { node.reportValidity(); throw new Error('Correct the highlighted inventory quantity.'); } if (node.value !== node.defaultValue) node.dispatchEvent(new Event('change')); } // NEW
                if (hold && root.Trellis?.sharing?.getInfo?.()?.managed) await hold.acquire(); // NEW
                const submitted = JSON.stringify(items), result = await source.save(snapshot, JSON.parse(submitted)); // CHANGE: native IPC receives immutable choices while later typing stays local.
                const unchanged = JSON.stringify(items) === submitted; // CHANGE
                if (unchanged) items.splice(0, items.length, ...JSON.parse(JSON.stringify(snapshot.seeds.items))); // CHANGE
                baseline = JSON.stringify(snapshot.seeds.items); render(); if (unchanged) hold?.complete?.(); // CHANGE
                view.status.textContent = !unchanged ? 'Earlier inventory changes saved. Newer edits remain in this editor.' : result.persistence === 'accepted' ? 'Seed inventory saved.' : 'Seed inventory applied. Project save is pending.'; return unchanged ? true : { draftRetained: true }; // CHANGE
            }); // NEW
        } // NEW
        if (snapshot.canEdit) { // NEW
            const picker = select([{ id: '', label: 'Choose a crop / variety' }, ...choices.map(choice => ({ id: S.key(choice), label: choice.label }))], '', () => {}); // NEW
            view.body.append(picker, button('Add seed definition', () => { const choice = choices.find(choice => S.key(choice) === picker.value); if (!choice || items.some(item => S.key(item) === S.key(choice))) return; items.push({ ...choice, seeds: 0, unit: 'seed', seedsPerUnit: 1 }); render(); })); // NEW
            view.footer.prepend(button('Save', save)); // NEW
        } // NEW
        render(); hold?.checkpoint?.(); // CHANGE: capture named inventory controls after their first render.
    } // NEW
    let activeMenu = null, menuId = 0; // NEW: detached navigation has one owner per window.
    /** Dismiss only the inventory menu belonging to this launcher; never move focus during owner cleanup. */ // NEW
    function closeMenu(anchor) { // NEW
        if (activeMenu && activeMenu.anchor === anchor) activeMenu.close(); // NEW
    } // NEW
    function showMenu(anchor, options = {}) { // CHANGE: repeat activation toggles instead of stacking detached menus.
        const toggling = activeMenu?.anchor === anchor; activeMenu?.close(); if (toggling) return; // NEW
        const menu = element('div'), bounds = anchor.getBoundingClientRect(); menu.setAttribute('role', 'menu'); // NEW
        menu.id = 'trellis-inventories-menu-' + ++menuId; menu.setAttribute('aria-label', 'Inventories'); // NEW
        menu.classList.add('trellis-surfaces'); // NEW: detached inventory navigation follows the dialog theme.
        if (options.surfaceTheme === 'parchment') menu.dataset.trellisSurfaceTheme = 'parchment'; // NEW
        menu.style.cssText = 'position:fixed;z-index:13000;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;padding:8px;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;box-shadow:0 8px 20px rgba(0,0,0,.18);'; menu.style.left = Math.max(0, Math.min(bounds.left, root.innerWidth - 180)) + 'px'; menu.style.top = bounds.bottom + 4 + 'px'; // CHANGE: match the garden picker shell and trigger gap.
        const ownerDialog = anchor.closest('.geDialog,.geTransDialog'), ownerZ = ownerDialog ? parseInt(root.getComputedStyle(ownerDialog).zIndex, 10) || 0 : 0; // NEW
        menu.style.zIndex = String(Math.max(13000, ownerZ + 1)); // NEW: the library launcher lives inside a native dialog above the editor's overlay layer.
        const close = () => { // CHANGE: every dismissal releases document listeners and launcher state.
            menu.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside, true); document.removeEventListener('keydown', escape, true); // NEW
            anchor.setAttribute('aria-expanded', 'false'); anchor.removeAttribute('aria-controls'); if (activeMenu?.menu === menu) activeMenu = null; // NEW
        }; // NEW
        const outside = event => { if (!menu.contains(event.target) && !anchor.contains(event.target)) close(); }; // CHANGE: trigger descendants belong to the toggle, including its pointerdown.
        const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); if (anchor.isConnected) anchor.focus(); } }; // NEW
        for (const [name, action] of [['Equipment', async () => { const source = await provider(options); await source?.equipment(); }], ['Seeds', () => openSeeds(options)]]) { // CHANGE
            const item = button(name, () => { close(); if (anchor.isConnected) anchor.focus(); Promise.resolve().then(action).catch(showError); }); // NEW
            item.setAttribute('role', 'menuitem'); root.Trellis?.ui?.applyButtonStyle?.(item, 'open'); menu.append(item); // NEW: inventory entries open editors under the shared blue action contract.
        } // NEW
        activeMenu = { anchor, menu, close }; anchor.setAttribute('aria-haspopup', 'menu'); anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-controls', menu.id); // NEW
        document.body.append(menu); document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside, true); document.addEventListener('keydown', escape, true); menu.firstChild.focus(); // CHANGE
    } // NEW
    let exchangeTooltipId = 0; // NEW
    /** Scope Exchange colors separately from the shared blue navigation buttons and inline host styles. */ // NEW
    function ensureExchangeButtonStyles() { // NEW
        if (document.getElementById('trellis-exchange-button-styles')) return; // NEW
        const style = element('style'); style.id = 'trellis-exchange-button-styles'; // NEW
        style.textContent = [ // NEW
            '.trellis-exchange-button{background:#f5dc89!important;border:1px solid #d3ad45!important;color:#435322!important;font-weight:500!important;opacity:1!important}', // NEW
            '.trellis-exchange-button:not([aria-disabled="true"]):hover{background:#efd072!important}', // NEW
            '.trellis-exchange-button[aria-disabled="true"],.trellis-exchange-button[aria-disabled="true"]:hover{background:var(--trellis-surface-header,#e5e7eb)!important;border-color:var(--trellis-control-border,#9ca3af)!important;color:var(--trellis-surface-muted,#4b5563)!important;cursor:not-allowed!important}', // NEW
            '.trellis-exchange-button:focus-visible{outline:2px solid var(--trellis-blue-border,#2563eb);outline-offset:2px}', // NEW
            '.trellis-exchange-explanation{position:fixed;z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;padding:10px 12px;border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#222);box-shadow:0 4px 14px #0003;font:13px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}' // NEW
        ].join('\n'); document.head.append(style); // NEW
    } // NEW
    /** Bind one entry button; callers dismiss on hiding and dispose when their owning surface is destroyed. */ // NEW
    function bindExchangeButton(anchor, getOptions = () => ({})) { // NEW
        ensureExchangeButtonStyles(); // NEW
        const tooltip = element('div'), disposers = [], originalTitle = anchor.title; // NEW
        tooltip.id = 'trellis-exchange-explanation-' + ++exchangeTooltipId; tooltip.className = 'trellis-exchange-explanation'; tooltip.setAttribute('role', 'tooltip'); // NEW
        tooltip.classList.add('trellis-surfaces'); // NEW
        let available = false, reason = 'Checking Exchange availability…', disposed = false, generation = 0, pending = null, activating = false, exchangeStatus = null; // NEW
        let hovering = false, tooltipHovering = false, pinned = false, explanationRequested = false, leaveTimer = null; // NEW
        anchor.classList.add('trellis-exchange-button'); anchor.disabled = false; // NEW: aria-disabled preserves focus and explanation activation.
        function listen(target, name, callback, options) { // NEW
            target.addEventListener(name, callback, options); disposers.push(() => target.removeEventListener(name, callback, options)); // NEW
        } // NEW
        function visible() { return !disposed && anchor.isConnected && anchor.getClientRects().length > 0; } // NEW
        function dismiss() { // NEW
            root.clearTimeout(leaveTimer); hovering = tooltipHovering = pinned = explanationRequested = false; tooltip.remove(); // NEW
            const ids = (anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tooltip.id); // NEW
            if (ids.length) anchor.setAttribute('aria-describedby', ids.join(' ')); else anchor.removeAttribute('aria-describedby'); // NEW
        } // NEW
        /** Body mounting avoids clipped toolbars; measured positioning also handles narrow windows and scrolling. */ // NEW
        function position() { // NEW
            if (!tooltip.isConnected) return; // NEW
            if (!visible()) { dismiss(); return; } // NEW
            const bounds = anchor.getBoundingClientRect(), width = tooltip.getBoundingClientRect().width, height = tooltip.getBoundingClientRect().height; // NEW
            const top = bounds.bottom + 6 + height <= root.innerHeight - 8 ? bounds.bottom + 6 : bounds.top - height - 6; // NEW
            tooltip.style.left = Math.max(8, Math.min(bounds.left, root.innerWidth - width - 8)) + 'px'; // NEW
            tooltip.style.top = Math.max(8, Math.min(top, root.innerHeight - height - 8)) + 'px'; // NEW
        } // NEW
        function show() { // NEW
            if (available || !visible()) return; // NEW
            if (getOptions()?.surfaceTheme === 'parchment') tooltip.dataset.trellisSurfaceTheme = 'parchment'; else tooltip.removeAttribute('data-trellis-surface-theme'); // NEW: refresh the detached scope for each explanation.
            root.clearTimeout(leaveTimer); tooltip.textContent = reason; document.body.append(tooltip); // NEW
            const ids = new Set((anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)); ids.add(tooltip.id); anchor.setAttribute('aria-describedby', [...ids].join(' ')); position(); // NEW
        } // NEW
        function render() { // NEW
            anchor.setAttribute('aria-disabled', String(!available)); anchor.title = available ? (originalTitle || 'Open community seed trading and CSA') : ''; // NEW
            if (available || !visible()) dismiss(); else if (tooltip.isConnected) { tooltip.textContent = reason; position(); } // NEW
        } // NEW
        /** Coalesce interaction reads and reject late results from an obsolete identity or disposed surface. */ // NEW
        function refresh() { // NEW
            if (disposed) return Promise.resolve(false); // NEW
            if (pending) return pending; // NEW
            const token = ++generation; // NEW
            const work = (async () => { // NEW
                let nextAvailable = false, nextReason, nextStatus = null; // NEW
                try { // NEW
                    if (!root.trellisExchange?.status || !root.trellisIdentity?.getSession) nextReason = 'The Grand Exchange is unavailable in this build.'; // NEW
                    else if (!await root.trellisIdentity.getSession()) nextReason = 'Log in to your Trellis identity to use The Grand Exchange.'; // NEW
                    else if (token === generation && !disposed) { // NEW
                        const status = nextStatus = await root.trellisExchange.status(); nextAvailable = status.qualified === true; // NEW
                        nextReason = /^The Grand Exchange is awaiting qualified coordinator/.test(status.reason || '') // NEW
                            ? 'The Grand Exchange is not available in this build yet. An app update is needed before you can use it.' // NEW
                            : status.reason || 'The Grand Exchange service is not ready yet. Please try again later.'; // NEW
                    } // NEW
                } catch (error) { nextReason = 'Unable to check Exchange availability. ' + (error.message || String(error)); } // NEW
                if (disposed || token !== generation) return false; // NEW
                available = nextAvailable; reason = nextReason; exchangeStatus = nextStatus; render(); return available; // NEW
            })(); // NEW
            pending = work; void work.finally(() => { if (pending === work) pending = null; }); return work; // NEW
        } // NEW
        function invalidate() { // NEW
            generation++; pending = null; available = false; reason = 'Checking Exchange availability…'; render(); void refresh(); // NEW: update an already-visible explanation without discarding its keyboard focus context.
        } // NEW
        function leave() { // NEW
            root.clearTimeout(leaveTimer); leaveTimer = root.setTimeout(() => { if (!hovering && !tooltipHovering && !pinned && document.activeElement !== anchor) dismiss(); }, 120); // NEW
        } // NEW
        function explain() { // NEW
            explanationRequested = true; show(); // NEW
            void refresh().then(() => { if (explanationRequested && (hovering || document.activeElement === anchor)) show(); }); // NEW: newly unavailable results explain themselves without another hover, while dismissal stays respected.
        } // NEW
        async function activate(event) { // NEW
            event.preventDefault(); event.stopPropagation(); // NEW
            if (disposed || activating) return; // NEW
            activating = true; if (!available) { pinned = true; show(); } // NEW
            const check = refresh(), token = generation; // NEW
            try { // NEW
                const ready = await check; // NEW
                if (disposed || token !== generation || !visible()) return; // NEW
                if (!ready) { pinned = true; show(); return; } // NEW
                dismiss(); await openExchange(getOptions(), exchangeStatus); // NEW: render from this activation's checked status without a second asynchronous opening race.
            } catch (error) { // NEW
                if (!disposed && token === generation) { available = false; reason = 'Unable to open The Grand Exchange. ' + (error.message || String(error)); render(); pinned = true; show(); } // NEW
            } finally { activating = false; } // NEW
        } // NEW
        listen(anchor, 'mouseenter', () => { hovering = true; explain(); }); // NEW
        listen(anchor, 'mouseleave', () => { hovering = false; leave(); }); // NEW
        listen(anchor, 'focus', explain); listen(anchor, 'blur', () => { pinned = false; leave(); }); listen(anchor, 'click', activate); // NEW
        for (const event of ['pointerdown', 'mousedown']) listen(anchor, event, event => event.stopPropagation()); // NEW: preserve native focus instead of allowing the dashboard wrapper to consume the press.
        for (const event of ['keydown', 'keyup']) listen(anchor, event, event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }); // NEW: keep native activation keys out of graph shortcuts.
        listen(tooltip, 'mouseenter', () => { tooltipHovering = true; root.clearTimeout(leaveTimer); }); // NEW
        listen(tooltip, 'mouseleave', () => { tooltipHovering = false; leave(); }); // NEW
        listen(document, 'pointerdown', event => { if (!anchor.contains(event.target) && !tooltip.contains(event.target)) dismiss(); }, true); // NEW
        listen(document, 'keydown', event => { if (event.key === 'Escape' && tooltip.isConnected) { event.preventDefault(); event.stopPropagation(); dismiss(); } }, true); // NEW
        listen(root, 'focus', () => { void refresh(); }); listen(root, 'resize', position); listen(document, 'scroll', position, true); // NEW
        for (const event of ['onStatus', 'onLocked']) { const dispose = root.trellisIdentity?.[event]?.(invalidate); if (typeof dispose === 'function') disposers.push(dispose); } // NEW
        render(); void refresh(); // NEW
        return { refresh, dismiss() { generation++; pending = null; dismiss(); }, dispose() { if (disposed) return; disposed = true; generation++; dismiss(); disposers.forEach(dispose => dispose()); } }; // NEW: hiding a surface also cancels its pending activation even if it immediately reopens.
    } // NEW
    async function openExchange(options = {}, checkedStatus = null) { // CHANGE: entry controllers may reuse the status checked immediately before opening.
        const view = modal('The Grand Exchange', options), tabs = element('div'), content = element('div'); view.body.append(tabs, content); // CHANGE
        if (!root.trellisExchange) { content.append(element('p', 'The Exchange service is unavailable in this build.')); return; } // NEW
        const status = checkedStatus || await root.trellisExchange.status(); // CHANGE: direct callers retain the existing status check.
        view.status.style.color = status.qualified ? '' : 'var(--trellis-red,#b91c1c)'; view.status.textContent = status.qualified ? '' : status.reason; // NEW
        content.append(element('p', status.currency ? 'Your display currency: ' + status.currency : 'Choose your city and confirm a currency before publishing priced records.')); // NEW
        for (const name of ['Seed Library', 'CSA', 'Activity']) tabs.append(button(name, () => view.run(async () => { // NEW
            content.replaceChildren(); content.append(element('h3', name)); // NEW
            const listing = await root.trellisExchange.list(); // NEW
            if (!listing.qualified) { content.append(element('p', listing.reason)); return; } // NEW
            content.append(element('p', 'Choose an existing community to browse its offers and programs.')); // NEW
        }))); // NEW
        if (options.publishCsa) { content.append(element('p', 'CSA publication uses the saved yearly plan. Save your plan before publishing.')); } // NEW
    } // NEW
    root.TrellisInventories = Object.freeze({ showMenu, closeMenu, bindExchangeButton, openSeeds: options => openSeeds(options).catch(showError), openExchange: options => openExchange(options).catch(showError) }); // CHANGE: owners can dismiss detached inventory navigation on hide or disposal.
})(window); // NEW
