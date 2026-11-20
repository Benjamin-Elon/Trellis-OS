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
    function modal(title) { // NEW
        const previous = document.activeElement, overlay = element('div'), dialog = element('section'), heading = element('h2', title), body = element('div'), footer = element('div'), status = element('p'); // NEW
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2000000100;background:#0006;display:flex;align-items:center;justify-content:center;padding:24px;'; // CHANGE: inventory and Exchange overlays sit above an open Year Planner while preserving its mounted draft.
        dialog.style.cssText = 'background:var(--ge-dialog-background,#fff);color:var(--ge-text-color,#222);border:1px solid #888;border-radius:8px;width:1000px;max-width:100%;max-height:90vh;overflow:auto;padding:20px;box-sizing:border-box;font:13px/1.5 system-ui,sans-serif;'; // NEW
        dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', title); // NEW
        dialog.classList.add('trellis-surfaces'); body.dataset.trellisSurface = 'entry'; heading.dataset.trellisSurface = 'header'; dialog.style.setProperty('--trellis-surface-base', 'var(--ge-dialog-background,#fff)'); dialog.style.setProperty('--trellis-surface-ink', 'var(--ge-text-color,#222)'); // NEW: shared surface hierarchy.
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
        return { body, footer, status, close, destroy, onClose: fn => disposers.push(fn), dirty: fn => { dirty = fn; }, async run(action) { if (busy) return; busy = true; status.textContent = ''; try { return await action(); } catch (error) { status.textContent = error.message; } finally { busy = false; } } }; // NEW
    } // NEW
    function input(value, change, type = 'text') { // NEW
        const node = element('input'); node.type = type; node.value = value ?? ''; node.defaultValue = node.value; node.style.width = type === 'number' ? '100px' : '150px'; node.style.maxWidth = '100%'; node.addEventListener('input', () => node.setCustomValidity('')); node.addEventListener('change', () => { try { change(node.value); } catch (error) { node.setCustomValidity(error.message); node.reportValidity(); } }); return node; // NEW
    } // NEW
    function select(values, value, change) { // NEW
        const node = element('select'); for (const entry of values) { const option = element('option', entry.label); option.value = entry.id; node.append(option); } // NEW
        node.value = value; node.addEventListener('change', () => change(node.value)); return node; // NEW
    } // NEW
    async function graphAdapter(ui, garden) { // CHANGE
        if (!root.TrellisOwnerWorkspace) throw new Error('The owner workspace is still loading.'); // CHANGE
        const workspace = await root.TrellisOwnerWorkspace.open(ui, garden); // CHANGE
        return { // CHANGE
            async read() { const snapshot = workspace.snapshot; return { ...snapshot, ...S.planningStatus(snapshot.seeds, snapshot.plans, snapshot.references), inventoryPending: false }; }, // CHANGE
            async save(_snapshot, items) { await workspace.save({ kind: 'seeds.save', items }); return { persistence: workspace.managed ? 'accepted' : 'diagram-draft' }; }, // CHANGE
            equipment() { // CHANGE
                if (!root.TrellisEquipmentEditor) throw new Error('The Equipment editor is still loading.'); // CHANGE
                root.TrellisEquipmentEditor.open({ ...JSON.parse(JSON.stringify(workspace.snapshot)), garden: workspace.gardenRef }, catalogs => workspace.save({ kind: 'equipment.save', equipment: catalogs.equipment_inventory_json, taskTypes: catalogs.task_type_registry_json, capabilities: catalogs.equipment_capability_registry_json })); // CHANGE
            } // CHANGE
        }; // CHANGE
    } // CHANGE
    async function chooseGarden() { // NEW
        if (!root.trellisInventories) throw new Error('Inventories requires the Trellis desktop bridge.'); // NEW
        const result = await root.trellisInventories.list(), choices = result.inventories || result.gardens; // CHANGE // NEW
        if (!choices.length) throw new Error(result.errors?.[0]?.message || 'Add a garden with accepted crop references to Garden Projects first.'); // NEW
        if (choices.length === 1) return choices[0]; // NEW
        return new Promise(resolve => { // NEW
            const view = modal('Choose an owner inventory'); let selected = choices[0]; // NEW
            view.body.append(select(choices.map((garden, index) => ({ id: String(index), label: garden.name })), '0', index => { selected = choices[Number(index)]; })); // NEW
            view.footer.prepend(button('Open inventory', () => { resolve(selected); view.close(); })); // NEW
            view.onClose(() => resolve(null)); // NEW
        }); // NEW
    } // NEW
    async function provider(options) { // NEW
        if (options.garden && options.ui) return graphAdapter(options.ui, options.garden); // NEW
        const garden = options.gardenRef || await chooseGarden(); if (!garden) return null; // NEW
        return { // NEW
            read: () => root.trellisInventories.read({ garden }), // NEW
            async save(snapshot, items) { await root.trellisInventories.saveSeeds({ garden, items, base: snapshot.seeds, baseRevision: snapshot.revision }); Object.assign(snapshot, await root.trellisInventories.read({ garden })); return { persistence: 'accepted' }; }, // NEW // NEW
            async equipment() { // NEW
                let snapshot = await root.trellisInventories.read({ garden }); // CHANGE: advance the accepted comparison base after every save.
                if (!root.TrellisEquipmentEditor) throw new Error('The Equipment editor is still loading.'); // NEW
                root.TrellisEquipmentEditor.open(JSON.parse(JSON.stringify(snapshot)), async catalogs => { // CHANGE: the editor receives a draft, never the comparison base.
                    const result = await root.trellisInventories.saveEquipment({ garden, catalogs, baseRevision: snapshot.revision, base: { equipment: snapshot.equipment, taskTypes: snapshot.taskTypes, capabilities: snapshot.capabilities, manifest: snapshot.references?.current || '' } }); // CHANGE
                    snapshot = await root.trellisInventories.read({ garden }); root.alert('Equipment saved. Review definition changes in Garden references.'); return result; // CHANGE
                }); // CHANGE
            } // NEW
        }; // NEW
    } // NEW
    /** Crop choices use accepted portable entities, never display-name matching. */ // NEW
    function cropChoices(references) { // NEW
        if (!references) return []; // NEW
        if (Array.isArray(references)) return [...new Map(references.flatMap(cropChoices).map(choice => [S.key(choice), choice])).values()]; // CHANGE
        const definitions = references.version === 2 ? root.TrellisReferenceCore.resolveReference(references) : references; // CHANGE
        const projected = root.TrellisReferenceCore.project(definitions); // NEW
        return projected.entities.filter(entry => !entry.retired && entry.table === 'Plants').flatMap(entry => { // NEW
            const plant = projected.tables.Plants.find(row => String(row.plant_id) === String(entry.key.plant_id)), name = plant?.plant_name || plant?.name || entry.entityId; // NEW
            const varieties = projected.entities.filter(variety => !variety.retired && variety.table === 'PlantVarieties').map(variety => ({ entry: variety, row: projected.tables.PlantVarieties.find(row => String(row.variety_id) === String(variety.key.variety_id)) })).filter(variety => String(variety.row?.plant_id) === String(entry.key.plant_id)); // NEW
            return [{ cropRef: entry.entityId, varietyRef: '', label: name }, ...varieties.map(variety => ({ cropRef: entry.entityId, varietyRef: variety.entry.entityId, label: name + ' / ' + (variety.row.variety_name || variety.row.name || variety.entry.entityId) }))]; // NEW
        }); // NEW
    } // NEW
    async function openSeeds(options = {}) {
        if (!options.editTransitionResolved && root.Trellis?.sharing?.transitionEditor) return root.Trellis.sharing.transitionEditor(() => openSeeds({ ...options, editTransitionResolved: true })); // CHANGE // NEW
        const source = await provider(options); if (!source) return; // NEW
        const snapshot = await source.read(), view = modal('Seeds inventory'), items = JSON.parse(JSON.stringify(snapshot.seeds.items)), choices = cropChoices(snapshot.workspaceReferences || snapshot.references); // NEW
        let baseline = JSON.stringify(items); view.dirty(() => baseline !== JSON.stringify(items) || [...view.body.querySelectorAll('input')].some(node => node.value !== node.defaultValue)); // NEW
        const warnings = element('div'); warnings.setAttribute('aria-live', 'polite'); view.body.append(warnings); // CHANGE: recompute warnings alongside the editable stock view.
        view.body.append(element('p', 'Balances are current stock. Gram and packet conversions are estimates. Published sowing needs and accepted trades reduce available surplus.')); // NEW
        const table = element('table'); table.style.cssText = 'width:100%;min-width:630px;border-collapse:collapse;text-align:left;'; const body = element('tbody'); // NEW
        const header = element('tr'); for (const name of ['Crop / variety', 'Unit', 'Seeds per unit', 'Stock', 'Seeds', 'Protected', 'Reserved', 'Available']) { const th = element('th', name); th.scope = 'col'; th.style.cssText = 'padding:8px 8px 8px 0;border-bottom:1px solid #ddd;white-space:nowrap;'; header.append(th); } // NEW
        table.append(header, body); const tableScroll = element('div'); tableScroll.style.cssText = 'max-width:100%;overflow-x:auto;margin:12px 0;'; tableScroll.append(table); view.body.append(tableScroll); // NEW
        tableScroll.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
        function render() { // NEW
            body.replaceChildren(); // NEW
            const current = S.normalize({ ...snapshot.seeds, items }), protection = S.planningStatus(current, snapshot.plans, snapshot.references), availability = protection.availability; // CHANGE
            warnings.replaceChildren(...[...(snapshot.inventoryPending ? ['Local inventory changes are provisional and remain pending until coordinator contact is restored.'] : []), ...protection.warnings].map(warning => element('p', warning))); // CHANGE
            for (const item of items) { // NEW
                const row = element('tr'), entry = availability.find(entry => S.key(entry) === S.key(item)), name = choices.find(choice => S.key(choice) === S.key(item))?.label || item.label || S.key(item); // NEW
                row.append(element('td', name)); // NEW
                const unit = select([{ id: 'seed', label: 'Seeds' }, { id: 'g', label: 'Grams' }, { id: 'packet', label: 'Packets' }], item.unit, value => { item.unit = value; item.seedsPerUnit = value === 'seed' ? 1 : item.seedsPerUnit || 1; render(); }); // NEW
                const conversion = input(item.seedsPerUnit, value => { if (!(Number(value) > 0)) { view.status.textContent = 'Enter a positive estimated seed count per unit.'; return; } item.seedsPerUnit = Number(value); render(); }, 'number'); conversion.required = true; conversion.min = '0.000001'; conversion.step = 'any'; conversion.disabled = item.unit === 'seed'; // NEW
                const quantity = input(item.seeds / item.seedsPerUnit, value => { const number = Number(value); if (!Number.isFinite(number)) return; item.seeds = Math.sign(number) * S.counts(Math.abs(number), item); render(); }, 'number'); quantity.required = true; quantity.step = 'any'; // NEW
                for (const [name, control] of Object.entries({ unit, conversion, quantity })) { control.dataset.seedRecoveryKey = S.key(item); control.dataset.seedRecoveryField = name; } // NEW
                for (const control of [unit, conversion, quantity]) { if (!snapshot.canEdit) control.disabled = true; const cell = element('td'); cell.append(control); row.append(cell); } // NEW
                for (const value of [item.seeds, entry.planned, entry.reserved, entry.available]) row.append(element('td', value == null ? 'Unknown' : String(value))); // CHANGE
                if (entry.shortage) { row.style.color = '#a82020'; row.lastChild.textContent += ' — short ' + entry.shortage; } // NEW
                [...row.children].forEach(cell => { cell.style.cssText = 'padding:8px 8px 8px 0;border-bottom:1px solid #eee;'; }); body.append(row); // NEW
            } // NEW
        } // NEW
        const pageId = options.ui?.currentPage?.getId?.() || options.ui?.currentPage?.node?.getAttribute('id') || ''; // NEW
        const hold = options.garden && options.ui ? root.Trellis?.sharing?.registerEditor?.({ // NEW
            recovery: { id: 'seed-inventory', groups: items.map(item => ['items[' + S.key(item) + ']']), capture: () => ({ items: items.map(item => ({ ...item, key: S.key(item), inputs: Object.fromEntries([...view.body.querySelectorAll('[data-seed-recovery-key]')].filter(field => field.dataset.seedRecoveryKey === S.key(item)).map(field => [field.dataset.seedRecoveryField, field.value])) })) }), apply: draft => { // CHANGE
                items.splice(0, items.length, ...draft.items.map(({ key, inputs, ...item }) => item)); render(); // NEW
                for (const field of view.body.querySelectorAll('[data-seed-recovery-key]')) { const item = draft.items.find(item => item.key === field.dataset.seedRecoveryKey); if (item?.inputs && Object.hasOwn(item.inputs, field.dataset.seedRecoveryField)) field.value = item.inputs[field.dataset.seedRecoveryField]; } // NEW
                view.dirty(() => baseline !== JSON.stringify(items) || [...view.body.querySelectorAll('input')].some(field => field.value !== field.defaultValue)); // NEW
            } }, // NEW
            kind: 'inventory', inventoryType: 'seeds', targets: [JSON.stringify([pageId, options.garden.id])], // NEW
            resume() { view.dirty(() => baseline !== JSON.stringify(items)); }, reopen: cell => openSeeds({ ...options, garden: cell, editTransitionResolved: true }), // CHANGE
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
    function showMenu(anchor, options = {}) { // NEW
        const menu = element('div'), bounds = anchor.getBoundingClientRect(); menu.setAttribute('role', 'menu'); // NEW
        menu.style.cssText = 'position:fixed;z-index:13000;background:var(--ge-dialog-background,#fff);border:1px solid #888;padding:8px;display:flex;flex-direction:column;gap:6px;box-shadow:0 4px 14px #0004;'; menu.style.left = Math.min(bounds.left, root.innerWidth - 180) + 'px'; menu.style.top = bounds.bottom + 'px'; // NEW
        const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true); }; // NEW
        const outside = event => { if (!menu.contains(event.target) && event.target !== anchor) close(); }; // NEW
        for (const [name, action] of [['Equipment', async () => { const source = await provider(options); await source?.equipment(); }], ['Seeds', () => openSeeds(options)]]) menu.append(button(name, () => { close(); anchor.focus(); Promise.resolve().then(action).catch(showError); })); // NEW
        menu.addEventListener('keydown', event => { if (event.key === 'Escape') { close(); anchor.focus(); } }); document.body.append(menu); document.addEventListener('pointerdown', outside, true); menu.firstChild.focus(); // NEW
    } // NEW
    let exchangeTooltipId = 0; // NEW
    /** Scope Exchange colors separately from the shared blue navigation buttons and inline host styles. */ // NEW
    function ensureExchangeButtonStyles() { // NEW
        if (document.getElementById('trellis-exchange-button-styles')) return; // NEW
        const style = element('style'); style.id = 'trellis-exchange-button-styles'; // NEW
        style.textContent = [ // NEW
            '.trellis-exchange-button{background:#f5dc89!important;border:1px solid #d3ad45!important;color:#435322!important;font-weight:500!important;opacity:1!important}', // NEW
            '.trellis-exchange-button:not([aria-disabled="true"]):hover{background:#efd072!important}', // NEW
            '.trellis-exchange-button[aria-disabled="true"],.trellis-exchange-button[aria-disabled="true"]:hover{background:#e5e7eb!important;border-color:#9ca3af!important;color:#4b5563!important;cursor:not-allowed!important}', // NEW
            '.trellis-exchange-button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}', // NEW
            '.trellis-exchange-explanation{position:fixed;z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;padding:10px 12px;border:1px solid #9ca3af;border-radius:6px;background:var(--ge-dialog-background,#fff);color:var(--ge-text-color,#222);box-shadow:0 4px 14px #0003;font:13px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}' // NEW
        ].join('\n'); document.head.append(style); // NEW
    } // NEW
    /** Bind one entry button; callers dismiss on hiding and dispose when their owning surface is destroyed. */ // NEW
    function bindExchangeButton(anchor, getOptions = () => ({})) { // NEW
        ensureExchangeButtonStyles(); // NEW
        const tooltip = element('div'), disposers = [], originalTitle = anchor.title; // NEW
        tooltip.id = 'trellis-exchange-explanation-' + ++exchangeTooltipId; tooltip.className = 'trellis-exchange-explanation'; tooltip.setAttribute('role', 'tooltip'); // NEW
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
            root.clearTimeout(leaveTimer); tooltip.textContent = reason; document.body.append(tooltip); // NEW
            const ids = new Set((anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)); ids.add(tooltip.id); anchor.setAttribute('aria-describedby', [...ids].join(' ')); position(); // NEW
        } // NEW
        function render() { // NEW
            if (exchangeStatus?.workflows?.activity) setBadge(anchor, exchangeStatus.badge, 'The Grand Exchange'); // NEW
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
                        const status = nextStatus = await root.trellisExchange.status(); nextAvailable = status.qualified === true && (status.online !== false || status.workflows?.activity); // CHANGE
                        if (status.workflows?.activity) nextStatus.badge = await root.trellisExchange.inbox({ limit: 1, expectedIdentityId: status.identityId }); // NEW // CHANGE: production online readiness also controls activation. // NEW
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
            generation++; pending = null; available = false; reason = 'Checking Exchange availability…'; exchangeStatus = null; setBadge(anchor, null, 'The Grand Exchange'); render(); void refresh(); // NEW: update an already-visible explanation without discarding its keyboard focus context.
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
        const exchangeDispose = root.trellisExchange?.onStatus?.(invalidate); if (typeof exchangeDispose === 'function') disposers.push(exchangeDispose); // NEW
        render(); void refresh(); // NEW
        return { refresh, dismiss() { generation++; pending = null; dismiss(); }, dispose() { if (disposed) return; disposed = true; generation++; dismiss(); disposers.forEach(dispose => dispose()); } }; // NEW: hiding a surface also cancels its pending activation even if it immediately reopens.
    } // NEW
const exchangeDrafts = new Map(); let activeExchange, draftIdentity; // NEW
    /** Session memory holds drafts and exact originals; durable tracking contains only the private operation ID. */ // NEW
    const draftKey = (...scope) => JSON.stringify(scope); // NEW
    function setBadge(target, state, label) { // NEW
        const count = state?.unread || 0, incomplete = state?.complete === false; // NEW
        target.textContent = count ? label + ' (' + count + (incomplete ? '+' : '') + ')' : label; // NEW
        if (incomplete) target.setAttribute('aria-label', label + ', unread count may be incomplete'); // NEW
        else target.removeAttribute('aria-label'); // NEW
    } // NEW
    const activityWrites = new Map(); // NEW
    function acknowledgeActivity(service, identityId, agreementId, through) { // NEW
        const key = 'trellis-exchange-activity-v1:' + identityId + ':' + agreementId; // NEW
        const previous = activityWrites.get(key) || Promise.resolve(); // CHANGE
        const task = previous.catch(() => {}).then(async () => { // NEW
            const pending = root.localStorage.getItem(key); // NEW
            if (pending) { // NEW
                const outcome = await service.operationStatus({ agreementId, operationId: pending }); // NEW
                if (!['accepted', 'resolved', 'rejected', 'conflict', 'unknown'].includes(outcome.state)) throw new Error('The earlier Activity change is still awaiting confirmation.'); // NEW
                root.localStorage.removeItem(key); // NEW
            } // NEW
            const operationId = root.crypto.randomUUID(); root.localStorage.setItem(key, operationId); // NEW
            const result = await service.ackActivity({ agreementId, operationId, expectedIdentityId: identityId, ...(through ? { through } : {}) }); // NEW
            if (result.state !== 'accepted') throw new Error('Waiting for the Activity change to be confirmed.'); // NEW
            root.localStorage.removeItem(key); // NEW
        }).finally(() => { if (activityWrites.get(key) === task) activityWrites.delete(key); }); // NEW
        activityWrites.set(key, task); return task; // NEW
    } // NEW
    /** Page inbox rows and use the existing agreement controls for any workflow action. */ // NEW
    function activityPanel(view, panel, tab, identityId, openAgreement) { // NEW
        const service = root.trellisExchange, notice = element('p'), list = element('ul'), feedback = element('p'), checkbox = element('input'); // NEW
        let filter = 'inbox', disposed = false, generation = 0, next = null, revision; const rows = new Map(); // NEW
        const refresh = button('Refresh Activity', () => view.run(() => load(undefined, undefined, true))), more = button('More agreements', () => view.run(() => load(next))); more.hidden = true; // NEW
        const filters = select([{ id: 'inbox', label: 'Inbox' }, { id: 'closed', label: 'Closed' }], filter, value => { filter = value; void view.run(() => load()); }); // NEW
        notice.setAttribute('role', 'status'); feedback.setAttribute('role', 'status'); checkbox.type = 'checkbox'; checkbox.disabled = true; // NEW
        panel.append(exchangeField('Show', filters), refresh, notice, list, more, exchangeField('Desktop notifications on this computer', checkbox), feedback); // NEW
        async function load(after, target, requestRefresh = false, passive = false) { // NEW
            const token = ++generation; let page; // NEW
            try { page = await service.inbox({ filter, expectedIdentityId: identityId, ...(target ? { focus: target } : {}), ...(requestRefresh ? { refresh: true } : {}), ...(after ? { after } : {}) }); } // NEW
            catch (error) { if (token !== generation || disposed) return; if (after && error.code === 'EXCHANGE_INVALID_CURSOR') return load(undefined, target); throw error; } // NEW
            if (token !== generation || disposed) return; // NEW
            if (passive && page.revision && page.revision === revision) return; revision = page.revision; // NEW
            const focused = document.activeElement, previous = new Map(rows); if (!after) rows.clear(); // NEW
            for (const row of page.rows) { // NEW
                const existing = previous.get(row.id), item = existing?.item || element('li'); // NEW
                if (existing && JSON.stringify(existing.row) === JSON.stringify(row)) { rows.set(row.id, existing); continue; } // NEW
                const title = button((row.type === 'enrollment' ? 'CSA enrollment' : 'Seed agreement') + ' · ' + row.garden, () => view.run(() => openAgreement(row))); // NEW
                const status = element('p', [row.update, row.status, row.unread ? row.unread + ' unread' : ''].filter(Boolean).join(' · ')); // NEW
                const unread = button('Mark as unread', () => view.run(async () => { if (row.type === 'enrollment') await service.command({ kind: 'csa.unread', target: row.seasonId, data: { enrollmentId: row.enrollmentId } }); else await acknowledgeActivity(service, identityId, row.id); feedback.textContent = 'Marked as unread. Activity will update when the change reaches this view.'; })); // NEW
                item.replaceChildren(title, status, unread); rows.set(row.id, { row, item, title, unread }); // NEW
            } // NEW
            next = page.next; more.hidden = !next; list.replaceChildren(...[...rows.values()].map(entry => entry.item)); // NEW
            const prior = [...previous.values()].find(entry => entry.title === focused || entry.unread === focused); // NEW
            if (target && rows.has(target)) rows.get(target).title.focus(); // NEW
            else if (prior) { const entry = rows.get(prior.row.id); (entry ? prior.unread === focused ? entry.unread : entry.title : refresh).focus(); } // NEW
            notice.textContent = !page.complete ? 'Some activity is temporarily unavailable. The unread count may be incomplete.' : rows.size ? '' : filter === 'closed' ? 'No read closed agreements.' : 'No open or unread agreements.'; // NEW
            setBadge(tab, page, 'Activity'); // NEW
        } // NEW
        checkbox.addEventListener('change', () => { // NEW
            checkbox.disabled = true; const desired = checkbox.checked; // NEW
            void service.notifications({ desktop: desired, expectedIdentityId: identityId }).then(value => { if (!disposed) checkbox.checked = value.desktop; }, error => { if (!disposed) { checkbox.checked = !desired; feedback.textContent = error.message; } }).finally(() => { if (!disposed) checkbox.disabled = false; }); // NEW
        }); // NEW
        void service.notifications({ expectedIdentityId: identityId }).then(value => { if (!disposed) { checkbox.checked = value.desktop; checkbox.disabled = false; } }, error => { if (!disposed) feedback.textContent = error.message; }); // NEW
        const dispose = service.onStatus?.(() => { void load(undefined, undefined, false, true).catch(error => { if (!disposed) notice.textContent = error.message; }); }); // NEW
        view.onClose(() => { disposed = true; dispose?.(); }); // NEW
        return target => load(undefined, target); // NEW
    } // NEW
    async function openExchange(options = {}, checkedStatus = null) {
        if (options.activity && activeExchange?.showActivity) return activeExchange.showActivity(options.agreementId); // NEW
        // CSA discovery and subscriber contacts are available from the identity's project library. // CHANGE // CHANGE // CHANGE: entry controllers may reuse the status checked immediately before opening.
        const view = modal('The Grand Exchange'), tabs = element('div'), content = element('div'); view.body.append(tabs, content); // NEW
        if (!root.trellisExchange) { content.append(element('p', 'The Exchange service is unavailable in this build.')); return; } // NEW
        const status = checkedStatus || await root.trellisExchange.status(); // CHANGE: direct callers retain the existing status check.
        view.status.textContent = status.reason || ''; // CHANGE
        if (!status.qualified || status.online === false && !status.workflows?.activity) { content.append(element('p', status.reason || 'Connect to The Grand Exchange to continue.')); return; } // NEW: direct Year Planner entry obeys the same online gate as toolbar entry.
        content.append(element('p', status.currency ? 'Your display currency: ' + status.currency : 'Choose your city and confirm a currency before publishing priced records.')); // NEW
        const panels = new Map(); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Exchange workflows'); // NEW
        for (const name of ['Seed Library', 'CSA', 'Activity']) { // NEW
            const panel = element('section'), tab = button(name, () => activate(name)); // NEW
            tab.setAttribute('role', 'tab'); panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-label', name); panels.set(name, { panel, tab }); tabs.append(tab); content.append(panel); // NEW
        } // NEW
        function activate(name) { panels.forEach((entry, key) => { entry.panel.hidden = key !== name; entry.tab.setAttribute('aria-selected', String(key === name)); entry.tab.tabIndex = key === name ? 0 : -1; }); } // NEW
        tabs.addEventListener('keydown', event => { // NEW
            const names = [...panels.keys()], index = names.findIndex(name => panels.get(name).tab === document.activeElement); // NEW
            if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; // NEW
            event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? names.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length; activate(names[next]); panels.get(names[next]).tab.focus(); // NEW
        }); // NEW
        let csa; // NEW
        if (!status.workflows?.csa) panels.get('CSA').panel.append(element('h3', 'CSA'), element('p', 'CSA publication uses a saved yearly plan. CSA agreements are unavailable in this build.')); // CHANGE // CHANGE
        if (draftIdentity !== status.identityId) { exchangeDrafts.clear(); draftIdentity = status.identityId; } // NEW
        const instance = {}; activeExchange = instance; view.onClose(() => { if (activeExchange === instance) activeExchange = null; }); // NEW
        let seed; const activity = panels.get('Activity'); // NEW
        if (status.workflows?.activity) { // NEW
            const load = activityPanel(view, activity.panel, activity.tab, status.identityId, async row => { // NEW
                if (row.type === 'enrollment' && csa) { activate('CSA'); await csa.open(row); return; } // NEW
                if (row.type !== 'trade' || !seed?.open) throw new Error('This agreement workflow is temporarily unavailable.'); // NEW
                activate('Seed Library'); await seed.open({ id: row.id, name: row.garden }, row.action, row.line); // NEW
            }); // NEW
            instance.showActivity = async target => { activate('Activity'); activity.tab.focus(); await load(target); }; // NEW
            void load(options.agreementId).catch(error => { view.status.textContent = error.message; }); // NEW
        } else activity.panel.append(element('p', 'Your private Activity inbox is unavailable in this build.')); // CHANGE
        const lock = () => { view.destroy(); exchangeDrafts.clear(); draftIdentity = undefined; }; // NEW
        const locked = root.trellisIdentity?.onLocked?.(lock); if (locked) view.onClose(locked); // NEW
        const identityChange = root.trellisIdentity?.onStatus?.(() => { void root.trellisIdentity.getSession().then(current => { if (current?.identityId !== status.identityId && activeExchange === instance) lock(); }).catch(() => { if (activeExchange === instance) lock(); }); }); // NEW
        if (identityChange) view.onClose(identityChange); // NEW
        activate(options.activity && status.workflows?.activity ? 'Activity' : options.publishCsa ? 'CSA' : 'Seed Library'); // CHANGE
        seed = await view.run(() => seedLibrary(view, panels.get('Seed Library').panel, status, options)); // CHANGE
        if (status.workflows?.csa) csa = await view.run(() => csaPanel(view, panels.get('CSA').panel, status, options)); // NEW // CHANGE
    } // NEW


    /** CSA screens share accepted service decisions and preserve mounted forms when delivery is uncertain. */ // NEW
    async function csaPanel(view, panel, initialStatus, options) {
        const service = root.trellisExchange, identityId = initialStatus.identityId, cards = new Map();
        let disposed = false, currentCommunity = options.communityId || '', forecast;
        const communities = await service.list(), gardens = (await root.trellisInventories.list()).gardens.filter(garden => garden.canTrade);
        if (disposed) return;
        const community = select([{ id: '', label: 'Choose a community' }, ...(communities.communities || []).map(row => ({ id: row.id, label: row.name }))], currentCommunity, value => { currentCommunity = value; void view.run(load); });
        const offers = element('section'), agreements = element('section'), manage = element('section'), pending = element('section'), feedback = element('p');
        feedback.setAttribute('role', 'status');
        panel.append(exchangeField('CSA community', community), button('Refresh CSA', () => view.run(load)), feedback, pending, offers, agreements, manage);
        async function action(kind, seasonId, data, after) {
            const result = await service.command({ kind, ...(seasonId ? { target: seasonId } : {}), ...(currentCommunity ? { communityId: currentCommunity } : {}), data });
            if (disposed) return;
            feedback.textContent = result.state === 'accepted' ? 'CSA change accepted. Publication and notices may still be arriving.' : 'CSA action is pending. Check its exact outcome before sending another action.';
            if (result.state === 'accepted') await after?.(result);
            await showPending(); return result;
        }
        async function showPending() {
            const result = await service.csaPending(); if (disposed) return;
            pending.replaceChildren();
            for (const row of result.actions) {
                const item = element('p', row.kind.replace('csa.', '') + ' · ' + row.reason);
                const retry = button('Send retained CSA action', () => view.run(async () => { const result = await service.csaRetry({ operationId: row.operationId }); feedback.textContent = result.state === 'accepted' ? 'Retained CSA action accepted.' : 'The original CSA action is still pending.'; await showPending(); }));
                retry.disabled = !row.eligible || row.state !== 'unknown'; pending.append(item, retry); // CHANGE
                if (row.conflict) pending.append(button('Keep current pickup decision', () => view.run(async () => { await service.csaRetry({ operationId: row.operationId, reviewed: true }); feedback.textContent = 'The current pickup decision is retained. Your original action remains in encrypted recovery history.'; await showPending(); }))); // NEW
            }
        }
        function actionButton(label, kind, callback, enrollmentId) { const control = button(label, callback); control.dataset.csaAction = kind; if (enrollmentId) control.dataset.csaEnrollment = enrollmentId; return control; } // NEW
        function labeled(label, value = '', type = 'text') { const node = input(value, () => {}, type); return { node, field: exchangeField(label, node) }; }
        function retainForm(form, scope) { // NEW
            const key = draftKey(identityId, 'csa-form', scope), controls = () => [...form.querySelectorAll('input,select,textarea')]; // NEW
            const saved = exchangeDrafts.get(key); // NEW
            if (saved) controls().forEach((control, index) => { if (saved[index]) { control.value = saved[index].value; control.checked = saved[index].checked; } }); // NEW
            const remember = () => { if (draftIdentity === identityId) exchangeDrafts.set(key, controls().map(control => ({ value: control.value, checked: control.checked }))); }; // NEW
            form.addEventListener('input', remember); form.addEventListener('change', remember); view.onClose(remember); // NEW
        } // NEW
        function actionForm(container, label, fields, callback) {
            const form = element('form'), controls = {};
            for (const [name, title, value, type] of fields) { const control = labeled(title, value, type); controls[name] = control.node; form.append(control.field); }
            form.append(button(label, () => form.requestSubmit()));
            form.addEventListener('submit', event => { event.preventDefault(); void view.run(() => callback(Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.type === 'number' ? Number(control.value) : control.value])))); });
            container.append(form); retainForm(form, (container.dataset.csaSeason || '') + ':' + label); return controls;
        }
        const publication = element('form'), garden = select([{ id: '', label: 'Choose an owned garden' }, ...gardens.map((row, index) => ({ id: String(index), label: row.name }))], '', () => { forecast = null; });
        const year = input(options.publishCsa?.year || new Date().getFullYear(), () => { forecast = null; }, 'number'), preview = element('p');
        const fields = { name: labeled('Season name'), area: labeled('Public general area'), capacity: labeled('Base-share capacity', 1, 'number'), currency: labeled('Original currency', initialStatus.currency || ''), timeZone: labeled('Pickup timezone', Intl.DateTimeFormat().resolvedOptions().timeZone), location: labeled('Private pickup address'), startTime: labeled('Pickup window starts', '09:00', 'time'), endTime: labeled('Pickup window ends', '10:00', 'time') };
        const sizes = element('div'), sizeRows = [], confirmation = element('input'); confirmation.type = 'checkbox';
        function addSize() {
            const id = root.crypto.randomUUID(), row = element('div'), name = labeled('Size name', sizeRows.length ? '' : 'Base'), multiplier = labeled('Base-share multiplier', 1, 'number'), price = labeled('Price per pickup', 0, 'number');
            multiplier.node.min = '0.001'; multiplier.node.step = 'any'; price.node.min = '0'; price.node.step = 'any'; price.node.addEventListener('input', () => { confirmation.checked = false; });
            const entry = { id, name: name.node, multiplier: multiplier.node, price: price.node };
            row.append(name.field, multiplier.field, price.field, button('Remove size', () => { sizeRows.splice(sizeRows.indexOf(entry), 1); row.remove(); })); sizeRows.push(entry); sizes.append(row);
        }
        function publicationData() {
            if (!forecast || garden.value === '' || forecast.year !== Number(year.value) || JSON.stringify(forecast.garden) !== JSON.stringify(gardenRef(gardens[Number(garden.value)]))) throw new Error('Preview the saved plan for this garden and year.');
            if (!confirmation.checked) throw new Error('Confirm the original currency and prices.');
            return { garden: gardenRef(gardens[Number(garden.value)]), year: Number(year.value), ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, key === 'capacity' ? Number(value.node.value) : value.node.value])), sizes: sizeRows.map(row => ({ id: row.id, name: row.name.value, multiplier: Number(row.multiplier.value), price: Number(row.price.value) })) };
        }
        fields.currency.node.addEventListener('input', () => { confirmation.checked = false; }); // NEW
        if (gardens.length) {
            manage.append(element('h3', 'Publish a saved season'), publication); addSize();
            publication.append(exchangeField('Producer garden', garden), exchangeField('Saved plan year', year), button('Preview saved CSA plan', () => view.run(async () => {
                if (garden.value === '') throw new Error('Choose an owned garden.');
                forecast = await root.trellisInventories.csaPreview({ garden: gardenRef(gardens[Number(garden.value)]), year: Number(year.value) });
                fields.capacity.node.value = String(forecast.capacity); preview.textContent = forecast.pickups.length + ' pickups · ' + forecast.pickups.map(row => row.plannedDate).join(', ');
            })), preview, ...Object.values(fields).map(value => value.field), sizes, button('Add share size', addSize), exchangeField('I confirm the original currency and per-pickup prices', confirmation), button('Publish CSA season', () => publication.requestSubmit()));
            retainForm(publication, 'publication'); // NEW
            publication.addEventListener('submit', event => { event.preventDefault(); void view.run(() => action('csa.publish', null, { ...publicationData(), id: publication.dataset.seasonId ||= root.crypto.randomUUID() }, async () => { delete publication.dataset.seasonId; await load(); })); });
        }
        async function openSeason(seasonId, row, targetAction = {}) {
            const result = row?.season ? row : await service.csaRead({ seasonId, ...(currentCommunity ? { communityId: currentCommunity } : {}) });
            if (!result.season) throw new Error('Waiting for the season coordinator.');
            const season = result.season, existing = cards.get(seasonId);
            if (existing && !targetAction.enrollmentId) { existing.article.hidden = false; existing.heading.focus(); return; } // CHANGE
            if (existing) { existing.article.remove(); cards.delete(seasonId); } // NEW
            const article = element('article'), heading = element('h3', season.name), status = element('p', season.state + ' · ' + season.currency), body = element('div'), thread = element('ol'), message = element('textarea');
            heading.tabIndex = -1; body.dataset.csaSeason = seasonId; article.append(heading, status, body, thread); agreements.append(article); cards.set(seasonId, { article, heading });
            async function refresh() { if (disposed) return; cards.delete(seasonId); article.remove(); await openSeason(seasonId); }
            const send = (kind, data) => action(kind, seasonId, data, refresh);
            body.append(element('p', season.pickups.map(pickup => pickup.date + (pickup.cancelled ? ' · cancelled' : '') + (pickup.location ? ' · ' + pickup.location : '')).join('\n')));
            const rows = result.owner ? Object.values(season.enrollments) : season.enrollments;
            const enrollmentChoices = rows.map(row => ({ id: row.id, label: (row.member === identityId ? 'Your enrollment' : row.member) + ' · ' + row.status }));
            const enrollment = select(enrollmentChoices, enrollmentChoices[0]?.id || '', () => {});
            const pickup = select(season.pickups.map(row => ({ id: row.id, label: row.date + (row.cancelled ? ' · cancelled' : '') })), '', () => {});
            body.append(exchangeField('Enrollment', enrollment), exchangeField('Pickup', pickup));
            if (result.owner) { // NEW
                const allocation = element('p'); allocation.style.whiteSpace = 'pre-line'; // NEW
                const showAllocation = () => { const items = season.allocations?.[pickup.value]; allocation.textContent = items ? items.map(item => item.cropKey + ' · ' + item.rows.map(row => row.id + ': ' + row.allocated + ' ' + item.unit).join(', ')).join('\n') || 'This pickup has no recipe components.' : 'This pickup has no applied allocation. Preview and apply allocations before confirming collection.'; }; // NEW
                pickup.addEventListener('change', showAllocation); showAllocation(); body.append(allocation); // NEW
            } // NEW
            for (const row of rows) {
                const item = element('p', (row.member === identityId ? 'Your enrollment' : row.member) + ' · ' + row.status + ' · ' + row.quote.total + ' ' + row.quote.currency + ' original quote');
                if (result.owner && row.status === 'requested') item.append(actionButton('Accept CSA request', 'csa.decide', () => view.run(() => send('csa.decide', { enrollmentId: row.id, accept: true })), row.id), button('Decline CSA request', () => view.run(() => send('csa.decide', { enrollmentId: row.id, accept: false }))));
                if (!result.owner && row.status === 'requested') item.append(button('Withdraw CSA request', () => view.run(() => send('csa.request.withdraw', { enrollmentId: row.id }))));
                for (const [id, collection] of Object.entries(row.collections || {})) item.append(element('span', ' · ' + id + ' ' + collection.status));
                body.append(item);
            }
            if (!result.owner) body.append(actionButton('Report collection', 'csa.collect', () => view.run(() => send('csa.collect', { enrollmentId: enrollment.value, pickupId: pickup.value })))); // CHANGE
            if (result.owner) {
                body.append(button(season.visible ? 'Unpublish season' : 'Republish season', () => view.run(() => send(season.visible ? 'csa.withdraw' : 'csa.republish', {}))));
                const preview = element('p'); let digest;
                body.append(actionButton('Preview future allocations', 'csa.apply', () => view.run(async () => { const result = await service.csaRead({ seasonId, method: 'preview' }); digest = result.previewDigest; preview.style.whiteSpace = 'pre-line'; preview.textContent = (result.previewRows || []).map(row => row.date + ' · ' + row.crop + ' · expected ' + row.available.toFixed(2) + ' ' + row.unit + ' · committed ' + row.required.toFixed(2) + ' ' + row.unit + (row.shortage ? ' · shortage ' + row.shortage.toFixed(2) + ' ' + row.unit : '')).join('\n') || 'No future unfrozen allocations to apply.'; })), preview, button('Apply previewed allocations', () => view.run(async () => { if (!digest) throw new Error('Preview the current forecast first.'); await send('csa.apply', { previewDigest: digest }); })));
                body.append(actionButton('Confirm collection', 'csa.collect', () => view.run(() => send('csa.collect', { enrollmentId: enrollment.value, pickupId: pickup.value, confirm: true }))), button('Record missed pickup', () => view.run(() => send('csa.missed', { enrollmentId: enrollment.value, pickupId: pickup.value }))));
                actionForm(body, 'Correct collection record', [['status', 'Corrected status (confirmed or missed)', 'confirmed'], ['reason', 'Correction reason', '']], data => send('csa.collection.correct', { ...data, enrollmentId: enrollment.value, pickupId: pickup.value }));
                const increaseSize = select(season.sizes.map(size => ({ id: size.id, label: size.name + ' · ' + size.price + ' ' + season.currency + ' per pickup' })), season.sizes[0]?.id, () => {}); body.append(exchangeField('Share size for increase', increaseSize)); // CHANGE
                actionForm(body, 'Increase future enrollment', [['count', 'Whole share count', 1, 'number']], data => send('csa.increase', { ...data, sizeId: increaseSize.value, enrollmentId: enrollment.value, pickupId: pickup.value })); // CHANGE
                actionForm(body, 'Change capacity', [['capacity', 'Base-share capacity', season.capacity, 'number']], data => send('csa.capacity', data));
                actionForm(body, 'Change future pickup', [['date', 'New local pickup date', '', 'date'], ['startTime', 'Window starts', '', 'time'], ['endTime', 'Window ends', '', 'time'], ['location', 'Private address', ''], ['announcement', 'Announcement for accepted subscribers', '']], data => send('csa.pickup.change', { ...data, pickupId: pickup.value, cancelled: false }));
                actionForm(body, 'Cancel future pickup', [['announcement', 'Cancellation announcement', '']], data => send('csa.pickup.change', { ...data, pickupId: pickup.value, cancelled: true }));
                actionForm(body, 'Message accepted subscribers', [['text', 'Private bulk message', '']], data => send('csa.bulk', data));
                actionForm(body, 'Close season', [['reason', 'Closure reason', ''], ['announcement', 'Closure announcement', '']], data => send('csa.end', data));
                if (!season.visible && !season.acceptedEver && season.state === 'active') {
                    body.append(button('Prepare season correction', () => view.run(async () => { // CHANGE
                        const result = await service.csaRead({ seasonId, method: 'plan' }), plan = structuredClone(result.plan), section = element('section'); // NEW
                        if (!plan) throw new Error('The saved plan is still arriving.'); // NEW
                        const start = labeled('Corrected season starts', plan.csa.start, 'date'), end = labeled('Corrected season ends', plan.csa.end, 'date'); // NEW
                        const recurrence = plan.csa.recurrence || { frequency: 'weekly', weekday: plan.weekStartDow || 1 }; // NEW
                        const frequency = select([{ id: 'weekly', label: 'Weekly' }, { id: 'biweekly', label: 'Every two weeks' }, { id: 'monthly', label: 'Monthly' }], recurrence.frequency, () => {}); // NEW
                        const weekday = select(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, id) => ({ id: String(id), label })), String(recurrence.weekday), () => {}); // NEW
                        const ordinal = select([{ id: '1', label: 'First' }, { id: '2', label: 'Second' }, { id: '3', label: 'Third' }, { id: '4', label: 'Fourth' }, { id: 'last', label: 'Last' }], String(recurrence.ordinal || 1), () => {}); // NEW
                        section.append(start.field, end.field, exchangeField('Corrected frequency', frequency), exchangeField('Corrected weekday', weekday), exchangeField('Monthly occurrence', ordinal)); // NEW
                        const recipe = []; // NEW
                        function component(entry = {}) { // NEW
                            const crop = select(plan.crops.map(row => ({ id: row.id, label: row.name || row.id })), entry.cropId || plan.crops[0]?.id, () => {}), quantity = labeled('Quantity per base share', entry.qty || 1, 'number'), unit = labeled('Saved crop package unit', entry.unit || 'kg'); // NEW
                            const line = element('div'), row = { crop, quantity: quantity.node, unit: unit.node }; recipe.push(row); // NEW
                            line.append(exchangeField('Recipe crop', crop), quantity.field, unit.field, button('Remove recipe component', () => { recipe.splice(recipe.indexOf(row), 1); line.remove(); })); section.append(line); // NEW
                        } // NEW
                        plan.csa.components.forEach(component); section.append(button('Add recipe component', () => component())); // NEW
                        section.append(button('Accept corrected plan and season', () => view.run(() => { // NEW
                            plan.csa = { ...plan.csa, start: start.node.value, end: end.node.value, recurrence: { frequency: frequency.value, weekday: Number(weekday.value), ...(frequency.value === 'monthly' ? { ordinal: ordinal.value === 'last' ? 'last' : Number(ordinal.value) } : {}) }, components: recipe.map(row => ({ cropId: row.crop.value, qty: Number(row.quantity.value), unit: row.unit.value })) }; // NEW
                            return send('csa.correct', { plan, name: season.name, area: season.area, capacity: season.capacity, currency: season.currency, timeZone: season.timeZone, sizes: season.sizes, location: season.pickups[0].location, startTime: season.pickups[0].start, endTime: season.pickups[0].end }); // NEW
                        }))); body.append(section); start.node.focus(); // NEW
                    })));
                }
            }
            let next = undefined;
            async function readThread(older = false) {
                const page = await service.csaRead({ seasonId, method: 'thread', ...(result.owner ? { enrollmentId: enrollment.value } : {}), ...(older ? { before: next } : {}) }); // CHANGE
                if (!page.page) throw new Error('The thread page is still arriving.'); // CHANGE
                if (!older) thread.replaceChildren();
                thread.append(...page.page.entries.filter(Boolean).map(entry => element('li', (entry.actor === identityId ? 'You' : 'CSA participant') + ' · ' + entry.text))); // CHANGE
                next = page.page.next; // CHANGE olderMessages.hidden = !next;
            }
            const olderMessages = button('Older CSA messages', () => view.run(() => readThread(true))); olderMessages.hidden = true;
            const draft = draftKey(identityId, 'csa-message', seasonId); message.rows = 3; message.maxLength = 10000; message.value = exchangeDrafts.get(draft) || '';
            message.addEventListener('input', () => exchangeDrafts.set(draft, message.value));
            body.append(button('Read private messages', () => view.run(() => readThread())), olderMessages, exchangeField('Private CSA message', message), button('Send CSA message', () => view.run(async () => { const original = message.value; const result = await action('csa.message', seasonId, { enrollmentId: enrollment.value, text: original }); if (result?.state === 'accepted' && message.value === original) { message.value = ''; exchangeDrafts.delete(draft); await readThread(); } })));
            if (result.owner && season.state === 'ended') { // NEW
                const settlement = new Set(['Confirm collection', 'Record missed pickup', 'Correct collection record', 'Message accepted subscribers', 'Read private messages', 'Older CSA messages', 'Send CSA message']); // NEW
                for (const control of body.querySelectorAll('button')) if (!settlement.has(control.textContent)) control.disabled = true; // NEW
            } // NEW
            if (targetAction.enrollmentId) enrollment.value = targetAction.enrollmentId; // NEW
            if (targetAction.pickupId) pickup.value = targetAction.pickupId; // NEW
            const selected = rows.find(row => row.id === enrollment.value), progress = season.activityByEnrollment?.[selected?.id]?.[identityId]; // NEW
            if (selected && progress && (!result.owner || targetAction.enrollmentId) && (progress.count > progress.read || (progress.reminderVersion || 0) > (progress.clearedVersion || 0))) void action('csa.read', seasonId, { enrollmentId: selected.id, through: progress.count, reminderVersion: progress.reminderVersion || 0 }).catch(error => { if (!disposed) feedback.textContent = error.message; }); // NEW
            const target = [...body.querySelectorAll('[data-csa-action]')].find(control => control.dataset.csaAction === targetAction.action && (!control.dataset.csaEnrollment || control.dataset.csaEnrollment === enrollment.value)); // NEW
            (target || heading).focus();
        }
        async function load() {
            const result = await service.csaList(currentCommunity ? { communityId: currentCommunity } : {}); if (disposed) return;
            offers.replaceChildren(element('h3', 'Published CSA seasons'));
            for (const offer of result.offers) {
                const article = element('article'), size = select(offer.sizes.map(row => ({ id: row.id, label: row.name + ' · ' + row.price + ' ' + offer.currency + ' per pickup' })), offer.sizes[0]?.id || '', () => {}), count = input(1, () => {}, 'number'), pickup = select(offer.pickupDates.map(row => ({ id: row.id, label: row.date })), '', () => {});
                count.min = '1'; count.step = '1'; // CHANGE
                const total = element('p'); const updateTotal = () => { const start = offer.pickupDates.findIndex(row => row.id === pickup.value), price = offer.sizes.find(row => row.id === size.value)?.price || 0, remaining = start < 0 ? 0 : offer.pickupDates.length - start; total.textContent = 'Enrollment total · ' + (price * Number(count.value) * remaining).toFixed(2) + ' ' + offer.currency + ' for ' + remaining + ' pickups.'; }; // NEW
                size.addEventListener('change', updateTotal); count.addEventListener('input', updateTotal); pickup.addEventListener('change', updateTotal); updateTotal(); // NEW
                article.append(element('h4', offer.name), element('p', offer.area || ''), exchangeField('Share size', size), exchangeField('Whole share count', count), exchangeField('First pickup', pickup), total, button('Request CSA enrollment', () => view.run(() => action('csa.request', offer.id, { id: root.crypto.randomUUID(), offerRevision: offer.offerRevision, sizeId: size.value, count: Number(count.value), pickupId: pickup.value }, load))));
                offers.append(article);
            }
            for (const row of result.enrollments) if (!cards.has(row.seasonId)) await openSeason(row.seasonId, row);
            if (result.errors.length) feedback.textContent = 'Some CSA records are temporarily unavailable. Your drafts remain available.';
            await showPending();
        }
        view.onClose(() => { disposed = true; });
        await load();
        return { open: async row => { await openSeason(row.seasonId || row.id, undefined, row); } };
    }

    /** Labels wrap controls so keyboard and screen-reader navigation do not depend on placeholder text. */ // NEW
    function exchangeField(label, control) { const node = element('label'); node.style.cssText = 'display:inline-flex;flex-direction:column;gap:4px;margin:0 12px 12px 0;vertical-align:top;'; node.append(element('span', label), control); return node; } // NEW
    const gardenRef = garden => ({ diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId }); // NEW
    const sameRef = (left, right) => JSON.stringify(gardenRef(left)) === JSON.stringify(gardenRef(right)); // NEW

    /** Public discovery and publication retain their mounted form through status changes and recoverable failures. */ // NEW
    async function seedLibrary(view, panel, initialStatus, options) { // NEW
        const service = root.trellisExchange, identityId = initialStatus.identityId || (await root.trellisIdentity?.getSession?.())?.identityId; // NEW
        let disposed = false, currentStatus = initialStatus, selectedCommunity = '', listings = { offers: [], wants: [], programs: [] }, source = null, choices = [], baseline = '', submitted = null, submittedFormValues = null, checkedOutcome = false, loadGeneration = 0; // CHANGE
        let requestDraft = null, respondingTo = null, recoverRequest = null; // CHANGE
        const requestTrackingKey = 'trellis-exchange-seed-request-v1:' + identityId; // CHANGE
        const requestTracking = element('div'); let trackedWithdrawal; // CHANGE
        async function withdrawTrackedRequest(tracking) { // CHANGE
            const result = await service.command({ kind: 'trade.request.withdraw', data: { garden: tracking.garden, requestOperationId: tracking.operationId } }); // CHANGE
            if (result.state !== 'accepted') throw new Error('Withdrawal awaits acceptance. Check the original request outcome before retrying.'); // CHANGE
            return { state: 'rejected', reason: 'Request withdrawn. Its local reservations and wanted capacity were released.' }; // CHANGE
        } // CHANGE
        function updateRequestTracking() { // CHANGE
            requestTracking.replaceChildren(); trackedWithdrawal = null; // CHANGE
            let tracking; try { tracking = JSON.parse(root.localStorage.getItem(requestTrackingKey) || 'null'); } catch (_) { return; } // CHANGE
            if (!tracking) return; // CHANGE
            requestTracking.append(button('Check previously submitted seed request', () => view.run(async () => { // CHANGE
                const outcome = await service.operationStatus(tracking); if (disposed) return; // CHANGE
                if (['delivered', 'rejected', 'conflict', 'unknown'].includes(outcome.state)) { root.localStorage.removeItem(requestTrackingKey); updateRequestTracking(); } // CHANGE
                if (!outcome.withdrawable) { trackedWithdrawal?.remove(); trackedWithdrawal = null; } // CHANGE
                else if (!trackedWithdrawal) { // CHANGE
                    trackedWithdrawal = button('Withdraw pending request', () => view.run(async () => { // CHANGE
                        const result = await withdrawTrackedRequest(tracking); if (disposed) return; // CHANGE
                        root.localStorage.removeItem(requestTrackingKey); updateRequestTracking(); view.status.textContent = result.reason; // CHANGE
                    })); requestTracking.append(trackedWithdrawal); // CHANGE
                } // CHANGE
                view.status.textContent = outcome.reason || (outcome.state === 'delivered' ? 'The request was delivered. Refresh Your seed agreements.' : outcome.state === 'unknown' ? 'No submitted request was found. Prepare a new request from an availability listing.' : 'Request outcome · ' + outcome.state); // CHANGE
            }))); // CHANGE
        } // CHANGE
        const mutationControls = new Set(), publicIntentKey = 'trellis-exchange-public-intent-v1:' + identityId; // NEW
        view.onClose(() => { disposed = true; loadGeneration++; }); // NEW
        const heading = element('h3', 'Seed Library'), browsing = element('div'), results = element('div'), details = element('section'), form = element('form'), pending = element('section'); // NEW
        const requests = element('section'); panel.append(heading, browsing, results, details, requests, requestTracking, form, pending); form.noValidate = false; // NEW
        const communities = await service.list(), gardens = (await root.trellisInventories.list()).gardens; if (disposed) return; // NEW
        const privateDraft = initialStatus.workflows?.privateCoordination ? seedAgreementPanel(view, panel, initialStatus, communities.agreements || []) : { dirty: () => false }; // NEW
        const community = select([{ id: '', label: 'Choose a community' }, ...(communities.communities || []).map(row => ({ id: row.id, label: row.name }))], '', value => { selectedCommunity = value; respondingTo = null; kind.disabled = false; responseLabel.replaceChildren(); void view.run(refreshListings); updateControls(); }); // NEW
        const search = input('', renderListings, 'search'); search.setAttribute('aria-label', 'Search public listings'); search.addEventListener('input', renderListings); // NEW
        browsing.append(exchangeField('Community', community), exchangeField('Search crops, varieties, or areas', search), button('Refresh listings', () => view.run(refreshListings))); // NEW
        if (!(communities.communities || []).length) browsing.append(element('p', 'Join a garden community from Garden Projects to discover seed listings.')); // NEW
        const kind = select([{ id: 'offer', label: 'Offer seeds' }, { id: 'want', label: 'Request seeds' }], 'offer', updatePreview); // NEW
        const garden = select([{ id: '', label: 'Choose a source or receiving garden' }, ...gardens.map((row, index) => ({ id: String(index), label: row.name }))], '', value => { void view.run(() => loadGarden(value)); }); // NEW
        const crop = select([], '', updatePreview), quantity = input('', updatePreview, 'number'), area = input('', updatePreview), name = input('', updatePreview), description = element('textarea'); // NEW
        quantity.min = '1'; quantity.step = '1'; quantity.required = true; name.maxLength = 120; area.maxLength = 200; description.maxLength = 1000; description.rows = 3; description.addEventListener('input', updatePreview); // NEW
        const terms = select([{ id: 'gift', label: 'Gift' }, { id: 'sale', label: 'Sale' }, { id: 'barter', label: 'Barter' }], 'gift', () => { confirmed.checked = false; updatePreview(); }); // NEW
        const amount = input('', () => { confirmed.checked = false; updatePreview(); }, 'number'), currency = input(initialStatus.currency || '', () => { confirmed.checked = false; updatePreview(); }), confirmed = element('input'); // NEW
        amount.min = '0'; amount.step = 'any'; currency.maxLength = 3; confirmed.type = 'checkbox'; confirmed.addEventListener('change', updatePreview); // NEW
        const responseLabel = element('div'), priced = element('div'), preview = element('pre'), submit = button('Publish listing', () => form.requestSubmit()); // NEW
        mutationControls.add(submit); priced.append(exchangeField('Advertised price for this listed quantity', amount), exchangeField('Original currency (three-letter code)', currency), exchangeField('I confirm this advertised currency', confirmed)); // NEW
        preview.style.cssText = 'white-space:pre-wrap;padding:12px;border:1px solid #888;border-radius:4px;font:inherit;'; preview.setAttribute('aria-label', 'Public publication preview'); // NEW
        form.append(element('h4', 'Publish to this community'), responseLabel, exchangeField('Listing type', kind), exchangeField('Garden', garden), exchangeField('Crop and variety', crop), exchangeField('Whole seed count', quantity), exchangeField('Public title', name), exchangeField('General area', area), exchangeField('Public description', description), exchangeField('Advertised terms', terms), priced, preview, element('p', 'These fields are public within the selected community. Keep exact pickup details out of the listing. Send private requests from an availability listing.'), submit); // NEW
        const values = () => JSON.stringify([respondingTo?.id, kind.value, garden.value, crop.value, quantity.value, area.value, name.value, description.value, terms.value, amount.value, currency.value, confirmed.checked]); // NEW
        baseline = values(); view.dirty(() => !initialStatus.workflows?.activity && (values() !== baseline || !!requestDraft || privateDraft.dirty())); // CHANGE
        const listingDraftKey = draftKey(identityId, 'listing'); // NEW
        if (initialStatus.workflows?.activity) view.onClose(() => { // NEW
            if (draftIdentity !== identityId) return; // NEW
            if (values() === baseline) exchangeDrafts.delete(listingDraftKey); // NEW
            else exchangeDrafts.set(listingDraftKey, { communityId: selectedCommunity, values: JSON.parse(values()), respondingTo }); // NEW
        }); // CHANGE
        form.addEventListener('input', updatePreview); form.addEventListener('submit', event => { event.preventDefault(); void view.run(publish); }); // NEW
        function updateControls() { // NEW
            const online = currentStatus.qualified && currentStatus.online !== false && currentStatus.available !== false && currentStatus.identityId === identityId; // NEW
            mutationControls.forEach(control => { control.disabled = !online || !selectedCommunity || !!submitted; }); // NEW
            if (!online) view.status.textContent = currentStatus.reason || 'Reconnect to continue. Your form is preserved.'; // NEW
            submit.disabled ||= !source?.canTrade || !crop.value; // NEW
        } // NEW
        function updatePreview() { // NEW
            priced.hidden = kind.value !== 'offer' || terms.value !== 'sale'; terms.disabled = kind.value === 'want'; // NEW
            preview.textContent = [kind.value === 'offer' ? 'Public seed offer' : 'Public seed request', choices[Number(crop.value)]?.label || 'Choose an accepted crop', quantity.value ? quantity.value + ' seeds' : 'Enter a whole seed count', name.value, area.value, description.value, kind.value === 'offer' ? terms.value === 'sale' ? amount.value + ' ' + currency.value.trim().toUpperCase() + ' for this listed quantity' : terms.options[terms.selectedIndex].textContent : ''].filter(Boolean).join('\n'); // NEW
            updateControls(); // NEW
        } // NEW
        async function refreshStatus() { // NEW
            const scope = selectedCommunity ? { communityId: selectedCommunity } : {}; if (source && garden.value !== '') scope.operation = { kind: kind.value + '.publish', data: { garden: gardenRef(gardens[Number(garden.value)]) } }; // NEW
            const status = await service.status(scope); if (disposed) return; currentStatus = status; updateControls(); // CHANGE
            if (status.identityId !== identityId) { requestDraft = null; requests.replaceChildren(); requestTracking.replaceChildren(); results.replaceChildren(); details.replaceChildren(); view.status.textContent = 'Your identity changed. Reopen The Grand Exchange.'; } // NEW
        } // NEW
        async function refreshListings() { // NEW
            await refreshStatus(); if (disposed || !selectedCommunity || currentStatus.identityId !== identityId) { listings = { offers: [], wants: [], programs: [] }; renderListings(); return; } // NEW
            const id = selectedCommunity, result = await service.list({ communityId: id }); if (disposed || id !== selectedCommunity) return; // NEW
            if (result.available === false) { currentStatus = result; updateControls(); return; } // NEW
            listings = result.discovery; renderListings(); // NEW
        } // NEW
        function renderListings() { // NEW
            results.replaceChildren(); const query = search.value.trim().toLocaleLowerCase(), rows = [...(listings.offers || []).map(row => ({ ...row, type: 'offer' })), ...(listings.wants || []).map(row => ({ ...row, type: 'want' }))].filter(row => !query || [row.name, row.description, row.area, row.cropRef, row.varietyRef].some(value => String(value || '').toLocaleLowerCase().includes(query))); // NEW
            if (!rows.length) { results.append(element('p', selectedCommunity ? 'No public seed listings match this search.' : 'Choose a community to browse its public seed listings.')); return; } // NEW
            const list = element('ul'); for (const row of rows) { const item = element('li'); item.append(button((row.type === 'offer' ? 'Offer: ' : 'Request: ') + (row.name || row.cropRef) + ' · ' + row.seeds + ' seeds' + (row.area ? ' · ' + row.area : ''), () => showListing(row))); list.append(item); } results.append(list); // NEW
        } // NEW
        function showListing(row) { // NEW
            details.replaceChildren(); const title = element('h4', row.name || row.cropRef); title.tabIndex = -1; details.append(title, element('p', row.description || ''), element('p', row.seeds + ' seeds · ' + (row.varietyRef || 'Variety unspecified')), element('p', row.area || 'General area not provided')); // NEW
            if (row.terms) details.append(element('p', row.terms.kind === 'sale' ? 'Advertised total: ' + row.terms.price.amount + ' ' + row.terms.price.currency : row.terms.kind === 'gift' ? 'Gift' : 'Barter')); // NEW
            if (row.terms?.price && initialStatus.currency && row.terms.price.currency !== initialStatus.currency) { // NEW
                const estimate = element('p'); details.append(button('Show display-currency estimate', () => view.run(async () => { const rate = await service.estimate({ base: row.terms.price.currency, quote: initialStatus.currency, amount: row.terms.price.amount }); if (!disposed) estimate.textContent = rate.unavailable ? 'Conversion estimate unavailable. The original advertised currency remains ' + row.terms.price.currency + '.' : 'Estimated ' + rate.amount.toFixed(2) + ' ' + rate.quote + ' · rate dated ' + rate.date + (rate.stale ? ' · older cached rate' : '') + '. Original price: ' + row.terms.price.amount + ' ' + row.terms.price.currency + '.'; })), estimate); // NEW
            } // NEW
            if (gardens.some(garden => garden.canTrade && sameRef(garden, row.garden))) { const withdraw = button('Withdraw listing', () => view.run(() => begin({ kind: row.type + '.withdraw', target: row.id, data: {} }))); mutationControls.add(withdraw); details.append(withdraw); updateControls(); } // CHANGE
            if (initialStatus.workflows?.seedRequests && row.type === 'offer' && row.owner !== identityId) { // CHANGE
                const want = row.wantId && listings.wants.find(want => want.id === row.wantId && want.owner === identityId); // CHANGE
                if (!row.wantId || want) details.append(button('Prepare seed request', () => view.run(() => openSeedRequest(row, want ? { want, seeds: Math.min(want.seeds, row.seeds) } : null)))); // CHANGE
            } // CHANGE
            if (initialStatus.workflows?.seedRequests && row.type === 'want' && row.owner !== identityId) { // CHANGE
                details.append(button('Respond with availability', () => { // CHANGE
                    respondingTo = row; kind.value = 'offer'; kind.disabled = true; // CHANGE
                    responseLabel.replaceChildren(element('p', 'Nonbinding availability response for ' + (row.name || row.cropRef)), button('Clear wanted listing', () => { respondingTo = null; kind.disabled = false; responseLabel.replaceChildren(); updatePreview(); })); // CHANGE
                    updatePreview(); garden.focus(); // CHANGE
                })); // CHANGE
            } // CHANGE
            if (initialStatus.workflows?.seedRequests && row.type === 'want' && row.owner === identityId) { // CHANGE
                const proposal = root.TrellisExchangeCore.suggestSuppliers(row, listings.offers); // CHANGE
                const choices = element('ul'); // CHANGE
                for (const { offer, seeds } of proposal.allocations) { // CHANGE
                    const item = element('li'); item.append(button((offer.name || offer.cropRef) + ' · ' + seeds + ' seeds' + (offer.area ? ' · ' + offer.area : ''), () => view.run(() => openSeedRequest(offer, { want: row, seeds })))); choices.append(item); // CHANGE
                } // CHANGE
                details.append(element('h5', 'Suggested suppliers'), choices); // CHANGE
                if (proposal.remaining) details.append(element('p', proposal.remaining + ' seeds have no matching suggestion.')); // CHANGE
            } // CHANGE
            title.focus(); // NEW
        } // CHANGE
        async function openSeedRequest(listing, allocation) { // CHANGE
            if (requestDraft) throw new Error('Close or finish the current private request first.'); // CHANGE
            const communityId = selectedCommunity, owned = gardens.filter(row => row.canTrade && (!allocation || sameRef(row, allocation.want.garden))), heading = element('h4', 'Review seed request'); heading.tabIndex = -1; // CHANGE
            const trackedKey = requestTrackingKey, key = draftKey(identityId, 'request', communityId, listing.id); // CHANGE
            const draft = initialStatus.workflows?.activity ? (exchangeDrafts.get(key) || {}) : {}; if (initialStatus.workflows?.activity) exchangeDrafts.set(key, draft); // CHANGE
            const saved = JSON.parse(root.localStorage.getItem(trackedKey) || 'null'); // CHANGE
            const form = element('form'), feedback = element('p'), outgoing = element('div'), fields = [], barter = []; feedback.setAttribute('role', 'status'); // CHANGE
            const destination = select([{ id: '', label: 'Choose your receiving garden' }, ...owned.map((row, index) => ({ id: String(index), label: row.name }))], '', () => { void view.run(loadBarter); }); // CHANGE
            let original = draft.original?.operationId === saved?.operationId ? draft.original || null : null, pending = saved, running = false, mayRetry = false, mayWithdraw = false, receiver; // CHANGE
            requestDraft = form; requests.replaceChildren(heading, form, feedback); heading.focus(); // CHANGE
            form.append(exchangeField('Receiving garden', destination), element('p', 'Source inventory: ' + (listing.sourceName || listing.garden.diagramId) + (listing.area ? ' · ' + listing.area : ''))); // CHANGE
            const pool = allocation ? [listing] : listings.offers.filter(row => row.owner === listing.owner && row.garden.diagramId === listing.garden.diagramId && row.terms.kind === listing.terms.kind && !row.wantId && (listing.terms.kind !== 'sale' || row.terms.price.currency === listing.terms.price.currency)); // CHANGE
            for (const row of pool) { // CHANGE
                const selected = element('input'), quantity = input(allocation?.seeds || row.seeds, () => {}, 'number'); // CHANGE
                selected.type = 'checkbox'; selected.checked = draft.incoming?.[row.id]?.selected ?? row.id === listing.id; quantity.value = draft.incoming?.[row.id]?.quantity ?? quantity.value; quantity.min = '1'; quantity.max = String(row.seeds); quantity.step = '1'; quantity.readOnly = row.terms.kind === 'sale'; // CHANGE
                const terms = row.terms.kind === 'sale' ? row.terms.price.amount + ' ' + row.terms.price.currency : row.terms.kind === 'barter' ? 'Barter' : 'Gift'; // CHANGE
                const line = element('div'); line.append(exchangeField((row.name || row.cropRef) + ' · ' + terms + (row.area ? ' · ' + row.area : ''), selected), exchangeField('Whole seed count', quantity)); form.append(line); fields.push({ row, selected, quantity }); // CHANGE
            } // CHANGE
            function addOutgoing(saved = {}) { // CHANGE // CHANGE
                const options = receiver ? cropChoices(receiver.workspaceReferences || receiver.references) : []; // CHANGE
                const crop = select(options.map((row, index) => ({ id: String(index), label: row.label })), saved.crop || '', () => {}), quantity = input(saved.quantity || '', () => {}, 'number'), line = element('div'); // CHANGE
                quantity.min = '1'; quantity.step = '1'; const entry = { options, crop, quantity }; barter.push(entry); // CHANGE
                line.append(exchangeField('Your barter variety', crop), exchangeField('Your outgoing seed count', quantity), button('Remove outgoing line', () => { barter.splice(barter.indexOf(entry), 1); line.remove(); rememberInput(); })); outgoing.append(line); // CHANGE
            } // CHANGE
            const addBarter = button('Add outgoing seed line', () => { addOutgoing(); rememberInput(); }); // NEW // CHANGE
            if (listing.terms.kind === 'barter') form.append(outgoing, addBarter); // CHANGE
            async function loadBarter() { // CHANGE
                const index = destination.value; receiver = null; addBarter.disabled = true; // CHANGE
                if (index === '' || listing.terms.kind !== 'barter') return; // CHANGE
                const current = await root.trellisInventories.read({ garden: gardenRef(owned[Number(index)]) }); // CHANGE
                if (requestDraft !== form || destination.value !== index) return; // CHANGE
                receiver = current; addBarter.disabled = !current.canTrade; // CHANGE
            } // CHANGE
            function rememberInput() { // NEW
                draft.destination = destination.value; // NEW
                draft.incoming = Object.fromEntries(fields.map(({ row, selected, quantity }) => [row.id, { selected: selected.checked, quantity: quantity.value }])); // NEW
                draft.barter = barter.map(({ crop, quantity }) => ({ crop: crop.value, quantity: quantity.value })); // NEW
            } // NEW
            form.addEventListener('input', rememberInput); form.addEventListener('change', rememberInput); // NEW
            addBarter.disabled = true; // CHANGE
            const send = button('Submit exact request', () => form.requestSubmit()), check = button('Check request outcome', () => view.run(checkRequest)), retry = button('Retry exact request', () => view.run(sendOriginal)), close = button('Close request form', () => { rememberInput(); requestDraft = null; recoverRequest = null; requests.replaceChildren(); updateRequestTracking(); requestTracking.hidden = false; }); // CHANGE
            const withdraw = button('Withdraw pending request', () => view.run(async () => { // CHANGE
                if (!pending || running || !mayWithdraw) return; // CHANGE
                running = true; update(); // CHANGE
                try { show(await withdrawTrackedRequest(pending)); } finally { running = false; update(); } // CHANGE
            })); // CHANGE
            form.append(send, check, retry, withdraw, close); form.addEventListener('submit', event => { event.preventDefault(); void view.run(submitRequest); }); // CHANGE
            function update() { updateRequestTracking(); requestTracking.hidden = !!requestDraft; send.disabled = running || !!pending; check.hidden = !pending; check.disabled = running; retry.hidden = !original || !pending; retry.disabled = running || !mayRetry; withdraw.hidden = !pending || !mayWithdraw; withdraw.disabled = running; close.disabled = running; } // CHANGE
            function show(result) { // CHANGE
                if (requestDraft !== form) return; // CHANGE
                if (['delivered', 'rejected', 'conflict'].includes(result.state) || result.state === 'unknown' && !original) { root.localStorage.removeItem(trackedKey); pending = null; original = null; delete draft.original; } // CHANGE
                mayRetry = result.state === 'unknown'; mayWithdraw = result.withdrawable === true; // CHANGE
                feedback.textContent = result.reason || ({ delivered: 'Request delivered. Open Your seed agreements to follow the supplier’s approval.', rejected: 'The request was rejected. Your draft is preserved.', conflict: 'This operation ID has different accepted contents.', unknown: original ? 'No accepted request was found. You can retry the unchanged submission while this draft is open.' : 'No submitted request was found. Review this draft before submitting.' })[result.state] || 'The request is awaiting delivery. Check its outcome before retrying.'; // CHANGE
                update(); // CHANGE
            } // CHANGE
            async function checkRequest() { // CHANGE
                if (!pending || running) return; running = true; update(); // CHANGE
                try { show(await service.operationStatus(pending)); } finally { running = false; update(); } // CHANGE
            } // CHANGE
            async function sendOriginal() { // CHANGE
                if (!original || !pending || running) return; running = true; mayRetry = false; update(); // CHANGE
                try { show(await service.command(original)); } // CHANGE
                catch (error) { // CHANGE
                    try { // CHANGE: an error after acceptance cannot discard the original request identity.
                        const outcome = await service.operationStatus(pending); show(outcome); // CHANGE
                        if (outcome.state === 'unknown' && !initialStatus.workflows?.activity) { root.localStorage.removeItem(trackedKey); pending = null; original = null; delete draft.original; } // CHANGE: only exact absence permits editing and submitting another request.
                    } catch (_) { /* Keep the immutable submission while its outcome is unavailable. */ } // CHANGE
                    feedback.textContent = error.message; throw error; // CHANGE
                } // CHANGE // CHANGE
                finally { running = false; update(); } // CHANGE
            } // CHANGE
            async function submitRequest() { // CHANGE
                if (pending || running || destination.value === '') throw new Error('Choose your receiving garden and resolve any submitted request first.'); // CHANGE
                const garden = gardenRef(owned[Number(destination.value)]), offers = fields.filter(entry => entry.selected.checked).map(({ row, quantity }) => ({ id: row.id, listingDigest: row.listingDigest, seeds: Number(quantity.value) })); // CHANGE
                if (!offers.length || offers.some(row => !Number.isSafeInteger(row.seeds) || row.seeds < 1)) throw new Error('Select an availability listing and a positive whole seed count.'); // CHANGE
                const lines = barter.map(({ options, crop, quantity }) => { const chosen = options[Number(crop.value)]; if (!chosen) throw new Error('Choose an accepted outgoing variety.'); return { cropRef: chosen.cropRef, varietyRef: chosen.varietyRef, seeds: Number(quantity.value) }; }); // CHANGE
                if (listing.terms.kind === 'barter' && (!lines.length || lines.some(row => !Number.isSafeInteger(row.seeds) || row.seeds < 1))) throw new Error('Choose your outgoing seed varieties and whole quantities.'); // CHANGE
                const operationId = root.crypto.randomUUID(), tracking = { communityId, garden, operationId }; // CHANGE
                root.localStorage.setItem(trackedKey, JSON.stringify(tracking)); pending = tracking; // CHANGE
                original = { kind: 'trade.propose', communityId, operationId, data: { garden, offers, ...(allocation ? { wantId: allocation.want.id } : {}), ...(lines.length ? { barter: lines } : {}) } }; // CHANGE
                draft.original = original; await sendOriginal(); // CHANGE
            } // CHANGE
            if (draft.destination != null) { destination.value = draft.destination; await loadBarter(); for (const line of draft.barter || []) if (receiver) addOutgoing(line); } // NEW
            recoverRequest = checkRequest; if (pending && initialStatus.workflows?.activity) void checkRequest().catch(error => { if (requestDraft === form) feedback.textContent = error.message; }); // NEW
            if (pending) feedback.textContent = 'A previous private request is awaiting outcome resolution.'; // CHANGE
            update(); // CHANGE
        } // NEW
        async function loadGarden(index) { // NEW
            const generation = ++loadGeneration; source = null; choices = []; crop.replaceChildren(); updateControls(); if (index === '') return; // NEW
            const result = await root.trellisInventories.read({ garden: gardenRef(gardens[Number(index)]) }); if (disposed || generation !== loadGeneration) return; source = result; choices = cropChoices(result.references); // NEW
            choices.forEach((choice, index) => { const option = element('option', choice.label); option.value = String(index); crop.append(option); }); await refreshStatus(); updatePreview(); // CHANGE
        } // NEW
        async function publish() { // NEW
            if (!source?.canTrade || !selectedCommunity || !choices[Number(crop.value)]) throw new Error('Choose a garden where you may trade seeds and an accepted crop variety.'); // NEW
            const seeds = Number(quantity.value); if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error('Enter a positive whole seed count.'); // NEW
            const choice = choices[Number(crop.value)], data = { id: root.crypto.randomUUID(), garden: gardenRef(gardens[Number(garden.value)]), cropRef: choice.cropRef, varietyRef: choice.varietyRef, seeds, name: name.value.trim() || choice.label, area: area.value, description: description.value }; // CHANGE
            if (kind.value === 'offer') { if (respondingTo) data.wantId = respondingTo.id; data.terms = { kind: terms.value }; if (terms.value === 'sale') { if (!confirmed.checked || !/^[A-Z]{3}$/.test(currency.value.trim().toUpperCase()) || amount.value === '' || !Number.isFinite(Number(amount.value)) || Number(amount.value) < 0) throw new Error('Confirm a nonnegative price and its three-letter currency.'); data.terms.price = { amount: Number(amount.value), currency: currency.value.trim().toUpperCase() }; data.currencyConfirmed = true; } } // NEW
            await begin({ kind: kind.value + '.publish', data }); // NEW
        } // NEW
        async function begin(operation) { // NEW
            await refreshStatus(); if (currentStatus.available === false || currentStatus.online === false || currentStatus.identityId !== identityId) throw new Error(currentStatus.reason || 'Reconnect before publishing.'); // NEW
            if (root.localStorage.getItem(publicIntentKey)) throw new Error('Resolve the previously submitted public operation before publishing another.'); // NEW
            const intent = { ...operation, communityId: selectedCommunity, operationId: root.crypto.randomUUID() }; // CHANGE
            root.localStorage.setItem(publicIntentKey, JSON.stringify(intent)); submitted = intent; submittedFormValues = operation.kind.endsWith('.publish') ? values() : null; checkedOutcome = false; renderPending(); updateControls(); // CHANGE: persistence must succeed before submission or a pending UI state.
            await sendOriginal(); // NEW
        } // NEW
        async function sendOriginal() { // NEW
            let outcome; // CHANGE
            try { outcome = await service.command(submitted); } // NEW
            catch (error) { // NEW: a known pre-submission rejection cannot become a queued offline publication.
                if (['EXCHANGE_OFFLINE', 'EXCHANGE_NOT_QUALIFIED', 'EXCHANGE_UNSUPPORTED', 'EXCHANGE_CURRENCY_CONFIRMATION', 'EXCHANGE_INVALID_LISTING', 'EXCHANGE_ACCESS_DENIED', 'EXCHANGE_STOCK_UNAVAILABLE'].includes(error.code)) { root.localStorage.removeItem(publicIntentKey); submitted = null; submittedFormValues = null; checkedOutcome = false; if (!disposed) { renderPending(); updateControls(); } } // NEW
                throw error; // NEW
            } // NEW
            if (disposed) return; // NEW
            if (outcome.state === 'accepted' || outcome.state === 'resolved') { root.localStorage.removeItem(publicIntentKey); submitted = null; if (submittedFormValues !== null) baseline = submittedFormValues; submittedFormValues = null; view.status.textContent = 'Public listing change accepted.'; await refreshListings(); } // CHANGE: a delayed reply must not mark newer form edits as saved.
            else view.status.textContent = 'The submitted change is awaiting confirmation. Check its outcome before retrying.'; // NEW
            checkedOutcome = false; renderPending(); updateControls(); // NEW
        } // NEW
        let publicChecking = false; // NEW
        async function checkPublicOutcome() { // NEW
            if (!submitted || publicChecking) return; publicChecking = true; // NEW
            try { // NEW
                const target = submitted, outcome = await service.operationStatus({ communityId: target.communityId, operationId: target.operationId }); // NEW
                if (disposed || submitted !== target) return; // NEW
                if (['accepted', 'resolved', 'rejected', 'conflict'].includes(outcome.state)) { // NEW
                    const accepted = ['accepted', 'resolved'].includes(outcome.state); // NEW
                    root.localStorage.removeItem(publicIntentKey); submitted = null; checkedOutcome = false; // NEW
                    if (accepted && submittedFormValues !== null) baseline = submittedFormValues; submittedFormValues = null; // NEW
                    view.status.textContent = outcome.reason || (accepted ? 'Public listing change accepted.' : 'The change was not accepted. Your form is preserved.'); // NEW
                    await refreshListings(); // NEW
                } else { // NEW
                    checkedOutcome = initialStatus.workflows?.activity ? outcome.state === 'unknown' : true; // NEW
                    view.status.textContent = outcome.state === 'unknown' ? 'No durable result is recorded yet. A retry will use the original operation ID and contents.' : 'The original operation is still awaiting confirmation.'; // NEW
                } // NEW
            } finally { publicChecking = false; if (!disposed) { renderPending(); updateControls(); } } // NEW
        } // NEW
        function renderPending() { // CHANGE
            pending.replaceChildren(); if (!submitted) return; pending.append(element('h4', 'Submitted public change'), element('p', 'This operation is retained on this computer. Check its durable outcome before retrying.')); // NEW
            pending.append(button('Check submitted outcome', () => view.run(checkPublicOutcome))); // NEW
            const retry = button('Retry original submission', () => view.run(async () => { if (!checkedOutcome) return; const outcome = await service.operationStatus({ communityId: submitted.communityId, operationId: submitted.operationId }); if (outcome.state === 'unknown' || !initialStatus.workflows?.activity && outcome.state === 'awaiting-validation') await sendOriginal(); else { checkedOutcome = false; view.status.textContent = 'The outcome changed. Check the submitted outcome again.'; renderPending(); } })); retry.disabled = !checkedOutcome; pending.append(retry); // NEW
        } // NEW
        const invalidate = () => { const wasOnline = currentStatus.online !== false; void refreshStatus().then(() => { if (initialStatus.workflows?.activity && !wasOnline && currentStatus.online) return checkPublicOutcome().then(() => recoverRequest?.()); }).catch(error => { if (!disposed) { currentStatus = { available: false, reason: error.message }; updateControls(); } }); }; // NEW
        for (const [bridge, names] of [[service, ['onStatus']], [root.trellisIdentity, ['onStatus', 'onLocked']]]) for (const name of names) { const dispose = bridge?.[name]?.(invalidate); if (dispose) view.onClose(dispose); } // NEW
        try { const raw = root.localStorage?.getItem(publicIntentKey); submitted = raw ? JSON.parse(raw) : null; } catch (_) { /* Missing browser storage prevents submission, while public discovery remains usable. */ } // NEW
        const draft = initialStatus.workflows?.activity && exchangeDrafts.get(listingDraftKey); // NEW
        selectedCommunity = options.communityId || draft?.communityId || submitted?.communityId || ''; community.value = selectedCommunity; if (community.value !== selectedCommunity) selectedCommunity = ''; // CHANGE
        if (draft) { // NEW
            const [, type, sourceIndex, cropIndex, seeds, savedArea, title, details, sale, price, code, checked] = draft.values; // NEW
            [kind.value, garden.value, quantity.value, area.value, name.value, description.value, terms.value, amount.value, currency.value, confirmed.checked] = [type, sourceIndex, seeds, savedArea, title, details, sale, price, code, checked]; // NEW
            respondingTo = draft.respondingTo; // NEW
            if (sourceIndex && garden.value === sourceIndex) { try { await loadGarden(sourceIndex); crop.value = cropIndex; } catch (error) { view.status.textContent = error.message; } } // NEW
        } // NEW
        renderPending(); updateRequestTracking(); updatePreview(); // CHANGE
        try { await refreshListings(); } catch (error) { view.status.textContent = error.message; } // NEW
        if (initialStatus.workflows?.activity && submitted && currentStatus.online) void checkPublicOutcome().catch(error => { if (!disposed) view.status.textContent = error.message; }); // NEW
        return privateDraft; // CHANGE
    } // NEW
    /** Private forms remain mounted through recoverable failures; only operation IDs leave the form for local tracking. */ // NEW
    function seedAgreementPanel(view, panel, initialStatus, references) { // NEW
        const service = root.trellisExchange, identityId = initialStatus.identityId, section = element('section'), cards = new Map(); let disposed = false; // NEW
        section.setAttribute('aria-label', 'Private seed agreements'); section.append(element('h3', 'Your seed agreements')); panel.append(section); // NEW
        const empty = element('p', 'No reachable seed agreements. Existing threads appear when their garden authorities are available.'); section.append(empty); // NEW
        function lock() { disposed = true; for (const card of cards.values()) card.clear(); cards.clear(); section.replaceChildren(element('p', 'Log in again to open private agreements.')); } // NEW
        function mount(reference) { // NEW
            if (disposed || cards.has(reference.id)) return; empty.hidden = true; // NEW
            const article = element('article'), body = element('div'), summary = element('div'), actions = element('div'), tradeStatus = element('p'), thread = element('ol'), status = element('p'), form = element('form'), message = element('textarea'), pending = element('div'); body.hidden = true; status.setAttribute('role', 'status'); // NEW
            const useActivity = initialStatus.workflows?.activity, key = draftKey(identityId, 'trade', reference.id); // NEW
            const draft = useActivity ? (exchangeDrafts.get(key) || {}) : {}; if (useActivity) exchangeDrafts.set(key, draft); // NEW
            message.value = draft.message || ''; // NEW
            const trackingKey = 'trellis-exchange-private-pending-v1:' + identityId + ':' + reference.id; let online = initialStatus.online !== false, loaded = false, next = null, through = null, submitted = null, originalText = null, checked = false; const messages = new Map(); // NEW
            try { const raw = root.localStorage.getItem(trackingKey); if (raw) { const value = JSON.parse(raw); if (!/^[A-Za-z0-9_-]{1,160}$/.test(value.operationId)) throw new Error('Invalid saved operation.'); submitted = { operationId: value.operationId }; if (draft.messageOriginal?.operationId === submitted.operationId) originalText = draft.messageOriginal.text; } } catch (_) { status.textContent = 'Saved operation tracking is unavailable. Refresh this agreement before sending.'; online = false; } // NEW
            async function openCard(action, line) { // NEW
                body.hidden = false; await refresh(true); // NEW
                const target = [...actions.querySelectorAll('[data-exchange-action]')].find(node => node.dataset.exchangeAction === action && (line === undefined || Number(node.dataset.exchangeLine) === line) && !node.disabled); // NEW
                (target || summary.querySelector('h4'))?.focus(); // CHANGE
                if (useActivity) void recoverPending(); // NEW
            } // NEW
            const open = button('Open seed agreement · ' + reference.name, () => view.run(() => openCard())), refreshButton = button('Refresh agreement', () => view.run(refresh)), older = button('Older messages', () => view.run(() => readMessages(next))), mark = button('Mark thread read', () => view.run(async () => { await available(); const progress = await service.markRead({ agreementId: reference.id, through }); if (!disposed) status.textContent = progress.unread ? progress.unread + ' unread messages remain.' : 'Messages marked read.'; })); // NEW
            message.rows = 3; message.maxLength = 10000; const send = button('Send private message', () => view.run(begin)), check = button('Check private outcome', () => view.run(checkOutcome)), retry = button('Retry original message', () => view.run(async () => { if (!submitted || !checked || originalText === null) return; await available(); await deliver(); })); // NEW
            form.append(exchangeField('Private message · ' + reference.name, message), send); form.addEventListener('submit', event => { event.preventDefault(); void view.run(begin); }); message.addEventListener('input', () => { draft.message = message.value; controls(); }); // NEW
            pending.append(element('p', 'The submitted message is retained by its operation ID. Check its durable outcome before retrying.'), check, retry); tradeStatus.setAttribute('role', 'status'); body.append(summary, actions, tradeStatus, refreshButton, thread, older, mark, form, pending, status); article.append(open, body); section.append(article); // NEW
            function controls() { send.disabled = !online || !loaded || !!submitted || !message.value.trim(); refreshButton.disabled = !online; older.hidden = !next; older.disabled = !online; mark.disabled = !online || !through; pending.hidden = !submitted; check.disabled = !online; retry.disabled = !online || !checked || originalText === null; } // NEW
            async function available() { const current = await service.status({ operation: { kind: 'readThread', target: reference.id } }); if (disposed) throw new Error('The private view was closed.'); if (current.identityId !== identityId) { lock(); throw new Error('Your identity changed. Reopen The Grand Exchange.'); } online = current.available !== false && current.online !== false; controls(); if (!online) throw new Error(current.reason || 'The required agreement authority is unavailable.'); } // NEW
            async function readMessages(after) { // NEW
                await available(); const page = await service.thread({ agreementId: reference.id, ...(after ? { after } : {}), limit: 30 }); if (disposed) return; // NEW
                for (const entry of page.entries) messages.set(entry.id, entry); next = page.next; if (!after) through = page.through; // NEW
                thread.replaceChildren(...[...messages.values()].sort((left, right) => right.sequence - left.sequence).map(entry => element('li', (entry.actor === identityId ? 'You' : 'Garden representative') + ': ' + entry.text))); controls(); // NEW
            } // NEW
            async function refresh(markOpened = false) { // CHANGE
                await available(); const result = await service.list({ agreementId: reference.id }); if (disposed) return; const trade = result.trades?.[0]; if (!trade) throw new Error('The agreement read is awaiting its durable outcome.'); // NEW
                const heading = element('h4', 'Seed agreement · ' + trade.status); heading.tabIndex = -1; const lines = element('ul'); trade.lines?.forEach((line, index) => lines.append(element('li', 'Seed line ' + (index + 1) + ': ' + line.seeds + ' seeds' + (trade.handovers?.includes(index) ? ' · handed over' : '') + (trade.receipts?.includes(index) ? ' · received' : '')))); // NEW
                summary.replaceChildren(heading, lines); // CHANGE
                if (trade.listingQuotes?.length) { // CHANGE
                    const quotes = element('ul'); // CHANGE
                    for (const quote of trade.listingQuotes) { // CHANGE
                        const originalPrice = quote.terms.kind === 'sale' ? ' · ' + quote.terms.price.amount + ' ' + quote.terms.price.currency : ''; // CHANGE
                        quotes.append(element('li', (quote.name || quote.id) + ' · ' + quote.advertisedSeeds + ' seeds' + originalPrice + (quote.area ? ' · ' + quote.area : ''))); // CHANGE
                    } // CHANGE
                    summary.append(element('h5', 'Original availability quotes'), quotes); // CHANGE
                } // CHANGE
                if (trade.price) summary.append(element('p', 'Agreed price: ' + trade.price.amount + ' ' + trade.price.currency)); if (trade.pauseReason) summary.append(element('p', trade.pauseReason)); if (typeof trade.pickup === 'string') summary.append(element('p', 'Private pickup details: ' + trade.pickup)); // NEW
                if (initialStatus.workflows?.seedRequests) tradeActions(trade); // CHANGE
                if (result.activity?.status) summary.append(element('p', result.activity.status)); // NEW
                if (result.activity?.update) summary.append(element('p', result.activity.update)); // NEW
                loaded = true; await readMessages(); // CHANGE
                if (markOpened === true && initialStatus.workflows?.activity && result.activity?.through && result.activity.unread) void acknowledgeActivity(service, identityId, reference.id, result.activity.through).catch(error => { if (!disposed) status.textContent = error.message; }); // NEW
                status.textContent = submitted ? 'A submitted message is awaiting outcome resolution.' : 'Private agreement refreshed.'; controls(); // NEW
            } // NEW
            const history = element('ol'), historyStatus = element('p'); let historyNext; // NEW
            if (useActivity && service.activityHistory) { // NEW
                const olderUpdates = button('Older updates', () => view.run(() => loadHistory(historyNext))); olderUpdates.hidden = true; // NEW
                async function loadHistory(after) { // NEW
                    const page = await service.activityHistory({ agreementId: reference.id, ...(after ? { after } : {}) }); if (disposed) return; // NEW
                    if (!after) history.replaceChildren(); // NEW
                    history.append(...page.entries.map(entry => element('li', entry.message))); // NEW
                    historyNext = page.next; olderUpdates.hidden = !historyNext; historyStatus.textContent = history.children.length ? '' : 'No visible updates in this page.'; // NEW
                } // NEW
                body.append(button('Show agreement updates', () => view.run(() => loadHistory())), history, olderUpdates, historyStatus); // NEW
            } // NEW
            const tradeKey = trackingKey + ':trade'; // CHANGE
            let tradeTracking = null, tradeOriginal = null, tradeChecked = false, tradeRunning = false; // CHANGE
            try { const saved = root.localStorage.getItem(tradeKey); if (saved) { tradeTracking = JSON.parse(saved); if (draft.tradeOriginal?.operationId === tradeTracking.operationId) tradeOriginal = draft.tradeOriginal; } } catch (_) { tradeStatus.textContent = 'Saved trade tracking is unavailable.'; } // CHANGE
            function clearTrade() { root.localStorage.removeItem(tradeKey); delete draft.tradeOriginal; tradeTracking = null; tradeOriginal = null; tradeChecked = false; } // CHANGE
            async function tradeOutcome() { // CHANGE
                if (!tradeTracking || tradeRunning) return; await available(); // CHANGE
                const result = await service.operationStatus({ agreementId: reference.id, operationId: tradeTracking.operationId }); // CHANGE
                if (disposed) return; // CHANGE
                tradeChecked = result.state === 'unknown'; // CHANGE
                if (['accepted', 'resolved', 'rejected', 'conflict'].includes(result.state) || result.state === 'unknown' && !tradeOriginal) { clearTrade(); await refresh(); } // CHANGE
                tradeStatus.textContent = result.reason || (result.state === 'unknown' && !tradeOriginal ? 'No submitted trade action was found. Review the current agreement before another action.' : tradeChecked ? 'No accepted operation was found. An unchanged retry is available while this view is open.' : 'Operation outcome · ' + result.state); // CHANGE
                const retry = actions.querySelector('[data-trade-retry]'); if (retry) retry.disabled = !tradeOriginal || !tradeChecked; // CHANGE
            } // CHANGE
            async function submitTrade(kind, data) { // CHANGE
                if (tradeTracking || tradeRunning) throw new Error('Resolve the submitted trade action first.'); // CHANGE
                await available(); // CHANGE
                const operationId = root.crypto.randomUUID(); root.localStorage.setItem(tradeKey, JSON.stringify({ operationId })); // CHANGE
                tradeTracking = { operationId }; tradeOriginal = { kind, target: reference.id, operationId, data }; draft.tradeOriginal = tradeOriginal; appendTradeTracking(); // CHANGE
                await sendTrade(); // CHANGE
            } // CHANGE
            async function sendTrade() { // CHANGE
                if (!tradeOriginal || tradeRunning) return; tradeRunning = true; tradeChecked = false; // CHANGE
                try { // CHANGE
                    const result = await service.command(tradeOriginal); if (disposed) return; // CHANGE
                    if (['accepted', 'resolved'].includes(result.state)) clearTrade(); // CHANGE
                    await refresh(); tradeStatus.textContent = result.state === 'awaiting-validation' ? 'The trade action is awaiting source confirmation.' : 'Trade action accepted.'; // CHANGE
                } catch (error) { // CHANGE
                    if (disposed) return; tradeStatus.textContent = error.message; // CHANGE
                    try { // CHANGE: handover and other stock-affecting actions resolve exact outcomes before another operation ID is allowed.
                        const outcome = await service.operationStatus({ agreementId: reference.id, operationId: tradeTracking.operationId }); // CHANGE
                        if (['accepted', 'resolved', 'rejected', 'conflict'].includes(outcome.state) || !useActivity && outcome.state === 'unknown') { // CHANGE
                            clearTrade(); actions.replaceChildren(); await refresh(); // CHANGE
                        } else if (useActivity && outcome.state === 'unknown') { tradeChecked = true; const retry = actions.querySelector('[data-trade-retry]'); if (retry) retry.disabled = false; } // NEW // CHANGE
                    } catch (_) { /* Unavailable evidence preserves the submitted action. */ } // CHANGE
                    appendTradeTracking(); // CHANGE
                    throw error; // CHANGE
                } finally { tradeRunning = false; } // CHANGE
            } // CHANGE
            function appendTradeTracking() { // CHANGE
                if (!tradeTracking || actions.querySelector('[data-trade-retry]')) return; // CHANGE
                actions.querySelectorAll('button').forEach(control => { control.disabled = true; }); // CHANGE: unresolved stock intent leaves outcome and unchanged-retry controls as the permitted actions.
                const retry = button('Retry exact trade action', () => view.run(async () => { if (!tradeChecked) return; await available(); await sendTrade(); })); // CHANGE
                retry.setAttribute('data-trade-retry', ''); retry.disabled = !tradeOriginal || !tradeChecked; // CHANGE
                actions.append(button('Check trade action outcome', () => view.run(tradeOutcome)), retry); // CHANGE
            } // CHANGE
            function tradeActions(trade) { // CHANGE
                actions.replaceChildren(); if (trade.sourceSettlementPending) actions.append(element('p', 'Final settlement is waiting for one or more source inventories.')); if (trade.releasePending?.length) actions.append(element('p', 'Reservations are still being released at one or more sources.')); // CHANGE
                if (trade.handoverIntent) actions.append(element('p', 'Handover is awaiting its source outcome. Resolve it before taking another action.')); // CHANGE
                const own = garden => (trade.partyGardens?.[identityId] || []).some(row => sameRef(row, garden)); // CHANGE
                const decision = (label, kind, data) => { const control = button(label, () => view.run(() => submitTrade(kind, data))); control.dataset.exchangeAction = kind; if (data.line !== undefined) control.dataset.exchangeLine = String(data.line); return control; }; // CHANGE // CHANGE
                const active = ['accepted', 'paused', 'handing-over'].includes(trade.status); // CHANGE
                const delivered = ['delivered', 'awaiting-validation'].includes(trade.status); // CHANGE
                if (delivered && !trade.approvals.includes(identityId)) actions.append(decision('Accept exact request', 'trade.accept', { termsDigest: trade.termsDigest })); // CHANGE
                if (delivered && trade.approvals.includes(identityId)) actions.append(element('p', 'Waiting for the supplier to approve these terms.')); // CHANGE
                if (!trade.handovers.length && !trade.handoverIntent && !trade.amendmentStage && (active || delivered)) actions.append(decision('Cancel agreement', 'trade.cancel', { termsDigest: trade.termsDigest })); // CHANGE
                if (active && trade.handovers.length && trade.handovers.length < trade.lines.length && !trade.handoverIntent) { // CHANGE
                    if (!trade.closure) actions.append(decision('Propose closing remaining lines', 'trade.close.propose', {})); // CHANGE
                    else { // CHANGE
                        if (trade.closure.proposedBy !== identityId) actions.append(decision('Accept partial closure', 'trade.close.accept', { proposalId: trade.closure.id })); // CHANGE
                        actions.append(decision(trade.closure.proposedBy === identityId ? 'Withdraw partial closure' : 'Decline partial closure', 'trade.close.accept', { proposalId: trade.closure.id, accept: false })); // CHANGE
                    } // CHANGE
                } // CHANGE
                trade.lines.forEach((line, index) => { // CHANGE
                    const pending = trade.handovers.includes(index); // CHANGE
                    if (active && !pending && !trade.amendmentStage && !trade.handoverIntent && !trade.closure && !trade.affectedLines?.includes(index) && own(line.from)) { // CHANGE
                        actions.append(decision('Record whole handover · line ' + (index + 1), 'trade.handover', { line: index, termsDigest: trade.termsDigest })); // CHANGE
                    } // CHANGE
                    if (pending && !trade.receipts.includes(index) && own(line.to)) { // CHANGE
                        const receive = button('Prepare whole receipt · line ' + (index + 1), () => view.run(async () => { // CHANGE
                            const source = await root.trellisInventories.read({ garden: line.to }); if (disposed || !actions.isConnected) return; // CHANGE
                            const options = cropChoices(source.workspaceReferences || source.references), match = options.findIndex(row => row.cropRef === line.cropRef && row.varietyRef === line.varietyRef); // CHANGE
                            const crop = select([{ id: '', label: 'Choose the receiving variety' }, ...options.map((row, i) => ({ id: String(i), label: row.label }))], draft.receipt?.line === index && draft.receipt.terms === trade.termsDigest ? draft.receipt.crop : match < 0 ? '' : String(match), value => { draft.receipt = { line: index, terms: trade.termsDigest, crop: value }; }); // CHANGE
                            actions.append(exchangeField('Receiving variety · line ' + (index + 1), crop), button('Confirm whole receipt', () => view.run(() => { // CHANGE
                                const chosen = crop.value !== '' && options[Number(crop.value)]; if (!chosen) throw new Error('Choose the receiving crop and variety.'); // CHANGE
                                return submitTrade('trade.receive', { line: index, termsDigest: trade.termsDigest, cropRef: chosen.cropRef, varietyRef: chosen.varietyRef }); // CHANGE
                            }))); crop.focus(); // CHANGE
                        })); receive.dataset.exchangeAction = 'trade.receive'; receive.dataset.exchangeLine = String(index); actions.append(receive); // CHANGE
                    } // CHANGE
                }); // CHANGE
                if (!trade.amendment && !trade.amendmentStage && !trade.handovers.length && !trade.handoverIntent && ['accepted', 'paused'].includes(trade.status)) { // CHANGE
                    actions.append(button('Prepare changed quantities', () => { // CHANGE
                        const form = element('form'), quantities = trade.lines.map((line, index) => { // CHANGE
                            const quantity = input(draft.amendment?.terms === trade.termsDigest ? draft.amendment.quantities[index] : line.seeds, () => {}, 'number'); quantity.addEventListener('input', () => { draft.amendment = { terms: trade.termsDigest, quantities: quantities.map(field => field.value) }; }); quantity.min = '1'; quantity.step = '1'; quantity.required = true; // CHANGE
                            form.append(exchangeField('Whole seed count · line ' + (index + 1), quantity)); return quantity; // CHANGE
                        }); // CHANGE
                        form.append(button('Submit proposed quantities', () => form.requestSubmit())); // CHANGE
                        form.addEventListener('submit', event => { // CHANGE
                            event.preventDefault(); void view.run(() => submitTrade('trade.amend', { lines: trade.lines.map((line, index) => ({ ...line, seeds: Number(quantities[index].value) })) })); // CHANGE
                        }); // CHANGE
                        actions.append(form); quantities[0]?.focus(); // CHANGE
                    })); // CHANGE
                } // CHANGE
                if (trade.amendment) { // CHANGE
                    actions.append(element('p', 'Proposed quantities · ' + trade.amendment.terms.lines.map(line => line.seeds).join(', '))); // CHANGE
                    const ownProposal = trade.amendment.proposedBy === identityId; // CHANGE
                    if (!ownProposal && !trade.amendment.approvals.includes(identityId)) actions.append(decision('Accept proposed quantities', 'trade.amend.accept', { proposalId: trade.amendment.id })); // CHANGE
                    actions.append(decision(ownProposal ? 'Withdraw proposed changes' : 'Decline proposed changes', ownProposal ? 'trade.amend.withdraw' : 'trade.amend.decline', { proposalId: trade.amendment.id })); // CHANGE
                } // CHANGE
                if (trade.amendmentStage) actions.append(element('p', 'The amendment is waiting for source accounting.')); // CHANGE
                if (trade.amendmentReason) actions.append(element('p', trade.amendmentReason)); // CHANGE
                appendTradeTracking(); // CHANGE
            } // CHANGE
            function completed() { root.localStorage.removeItem(trackingKey); submitted = null; checked = false; if (message.value === originalText) message.value = ''; draft.message = message.value; delete draft.messageOriginal; originalText = null; controls(); } // NEW
            async function deliver() { // NEW
                try { const result = await service.command({ kind: 'message', target: reference.id, operationId: submitted.operationId, data: { text: originalText } }); if (disposed) return; if (['accepted', 'resolved'].includes(result.state)) { completed(); await readMessages(); status.textContent = 'Private message accepted.'; } else status.textContent = 'The submitted message is awaiting confirmation. Check its outcome before retrying.'; checked = false; controls(); } // NEW
                catch (error) { checked = false; if (!disposed) { status.textContent = error.message; controls(); } throw error; } // NEW
            } // NEW
            async function begin() { // NEW
                await available(); if (submitted) throw new Error('Resolve the submitted message before sending another.'); if (!message.value.trim()) throw new Error('Enter a private message.'); // NEW
                const id = root.crypto.randomUUID(); root.localStorage.setItem(trackingKey, JSON.stringify({ operationId: id })); submitted = { operationId: id }; originalText = message.value; draft.messageOriginal = { operationId: id, text: originalText }; checked = false; controls(); // NEW
                try { await deliver(); } catch (error) { if (['EXCHANGE_NOT_QUALIFIED', 'EXCHANGE_UNSUPPORTED', 'EXCHANGE_INVALID_MESSAGE', 'EXCHANGE_COMMAND_REJECTED'].includes(error.code) || !useActivity && ['EXCHANGE_OFFLINE', 'EXCHANGE_ACCESS_DENIED', 'EXCHANGE_ACCESS_UNAVAILABLE'].includes(error.code)) { root.localStorage.removeItem(trackingKey); submitted = null; delete draft.messageOriginal; originalText = null; controls(); } throw error; } // NEW
            } // NEW
            async function checkOutcome() { // NEW
                if (!submitted) return; await available(); const result = await service.operationStatus({ agreementId: reference.id, operationId: submitted.operationId }); if (disposed) return; // NEW
                checked = !useActivity || result.state === 'unknown'; if (['accepted', 'resolved'].includes(result.state)) { completed(); await readMessages(); status.textContent = 'The private message was already accepted.'; } else if (['rejected', 'conflict'].includes(result.state) || useActivity && result.state === 'unknown' && originalText === null) { root.localStorage.removeItem(trackingKey); submitted = null; delete draft.messageOriginal; originalText = null; status.textContent = 'The private message was rejected. Your current draft is preserved.'; } else status.textContent = 'The durable outcome is not yet recorded. Reconnect before retrying the unchanged original message.'; controls(); // NEW
            } // NEW
            let recovering = false; // NEW
            async function recoverPending() { // NEW
                if (recovering || disposed || !online) return; recovering = true; // NEW
                try { if (tradeTracking) await tradeOutcome(); if (submitted) await checkOutcome(); } catch (error) { if (!disposed) status.textContent = error.message; } finally { recovering = false; } // NEW
            } // NEW
            cards.set(reference.id, { open: openCard, dirty: () => !!message.value || !!tradeTracking, clear() { message.value = ''; messages.clear(); tradeOriginal = null; }, async update() { // CHANGE
                if (body.hidden || disposed) return; const wasOnline = online; // NEW
                try { await available(); if (useActivity && !wasOnline) await recoverPending(); } catch (error) { if (!disposed) { online = false; status.textContent = error.message; controls(); } } // CHANGE
            } }); controls(); // NEW
        } // NEW
        references.forEach(mount); const refreshList = button('Refresh seed agreements', () => view.run(async () => { const current = await service.list(); if (!disposed) (current.agreements || []).forEach(mount); })); section.append(refreshList); // NEW
        const statusDispose = service.onStatus?.(() => { for (const card of cards.values()) void card.update(); }); if (statusDispose) view.onClose(statusDispose); // NEW
        const lockedDispose = root.trellisIdentity?.onLocked?.(lock); if (lockedDispose) view.onClose(lockedDispose); // NEW
        const identityDispose = root.trellisIdentity?.onStatus?.(() => { void root.trellisIdentity.getSession().then(session => { if (session?.identityId !== identityId) lock(); }).catch(lock); }); if (identityDispose) view.onClose(identityDispose); // NEW
        view.onClose(() => { disposed = true; }); return { open(reference, action, line) { mount(reference); return cards.get(reference.id)?.open(action, line); }, dirty: () => [...cards.values()].some(card => card.dirty()) }; // NEW
    } // NEW
    root.trellisExchange?.onOpenActivity?.(agreementId => { void openExchange({ activity: true, agreementId }).catch(showError); }); // NEW
    root.trellisIdentity?.onLocked?.(() => { exchangeDrafts.clear(); draftIdentity = undefined; }); // CHANGE
    root.trellisIdentity?.onStatus?.(() => { const identity = draftIdentity; if (identity) void root.trellisIdentity.getSession().then(session => { if (draftIdentity === identity && session?.identityId !== identity) { exchangeDrafts.clear(); draftIdentity = undefined; } }).catch(() => { if (draftIdentity === identity) { exchangeDrafts.clear(); draftIdentity = undefined; } }); }); // NEW // NEW
    root.TrellisInventories = Object.freeze({ showMenu, bindExchangeButton, openSeeds: options => openSeeds(options).catch(showError), openExchange: options => openExchange(options).catch(showError) }); // CHANGE: both entry surfaces share availability, styling, and explanation behavior.
    if (root.Draw?.loadPlugin) root.Draw.loadPlugin(function (ui) { root.TrellisEditingHolds?.defineRecoveryAdapter('seed-inventory', (_draft, cell) => openSeeds({ ui, garden: cell, editTransitionResolved: true })); }); // CHANGE
})(window); // NEW
