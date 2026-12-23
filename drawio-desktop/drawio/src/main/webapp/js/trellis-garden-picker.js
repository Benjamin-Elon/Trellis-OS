/** Garden choices are supplied by the caller after applying its access and workflow rules. */
(function (root) {
    'use strict';
    let sequence = 0;
    const compare = (a, b) => a.name.localeCompare(b.name);
    const searchThreshold = 6;
    const searchLabel = 'Search gardens, projects or communities';
    function element(tag, text, parent) {
        const node = document.createElement(tag);
        if (text) node.textContent = text;
        parent?.append(node);
        return node;
    }
    function installStyles() {
        if (document.getElementById('trellis-garden-picker-style')) return;
        const style = element('style', null, document.head);
        style.id = 'trellis-garden-picker-style';
        style.textContent = `
button.trellis-garden-source{min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:left;padding:4px 24px 4px 8px;position:relative;font:inherit;color:inherit;background:var(--trellis-surface-base,#fffdfa);border:1px solid var(--trellis-control-border,#9b8c78);border-radius:4px;cursor:pointer}
.trellis-settings-dialog .trellis-garden-source{flex:1}
.trellis-exchange-workspace .trellis-garden-source{padding:7px 28px 7px 10px;border-radius:5px}
.trellis-garden-source::after{content:"";position:absolute;top:calc(50% - 4px);right:10px;width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.trellis-garden-source:disabled{opacity:.65;cursor:wait}
.trellis-garden-sources{position:fixed;z-index:10000;inset:auto;margin:0;padding:5px;box-sizing:border-box;overflow:hidden;border:1px solid var(--trellis-control-border,#9b8c78);border-radius:7px;box-shadow:0 5px 20px #0003;background:var(--trellis-surface-base,#fffdfa);color:var(--trellis-surface-ink,#3d352c);font:inherit;flex-direction:column;overflow-wrap:anywhere}
.trellis-garden-sources:popover-open{display:flex}
.trellis-garden-sources input{width:100%;box-sizing:border-box;margin-bottom:5px;flex:none}
.trellis-garden-sources input,.trellis-garden-recipients input[type=search]{font:inherit;padding:6px 8px;border:1px solid var(--trellis-control-border,#9b8c78);border-radius:4px;color:inherit;background:var(--trellis-surface-base,#fffdfa)}
.trellis-garden-sources [role=listbox]{overflow:auto;overscroll-behavior:contain;scroll-padding-top:32px;outline:none}
.trellis-garden-sources [role=option]{position:relative;border-radius:4px;cursor:pointer;padding:6px 20px 6px 8px}
.trellis-garden-sources .trellis-source-default{position:sticky;top:0;z-index:1;background:var(--trellis-surface-base,#fffdfa);padding-left:8px}
.trellis-garden-sources [role=option][aria-selected=true]::after{content:"✓";position:absolute;right:7px;font-weight:bold}
.trellis-garden-sources [role=option]:is(:hover,.is-active){background:var(--trellis-teal-soft,#ecfeff);color:var(--trellis-teal,#155e75)}
.trellis-garden-sources .is-active{outline:1px solid currentColor;outline-offset:-1px}
.trellis-source-community{padding:8px 8px 3px;border-top:1px solid var(--trellis-surface-border,#d7cbba);font-size:12px;font-weight:bold;color:var(--trellis-teal,#155e75)}
.trellis-source-project{padding:5px 8px 2px 20px;font-weight:600}
.trellis-garden-sources [role=status]:not(:empty){padding:10px;color:var(--trellis-surface-muted,#6b6054)}
.trellis-garden-sources.is-grouped [role=option]:not(.trellis-source-default){padding-left:34px}
.trellis-garden-recipients{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin-block:6px;overflow-wrap:anywhere}
.trellis-garden-recipients [role=group]{max-height:215px;overflow:auto;overscroll-behavior:contain}
.trellis-garden-recipients label{display:flex;align-items:center;justify-content:flex-start;gap:6px;padding:3px 8px 3px 30px;cursor:pointer}
.trellis-garden-recipients input[type=checkbox]{flex:none;width:auto}
.trellis-garden-recipients label:focus-within{outline:1px solid currentColor;outline-offset:-1px}
.trellis-garden-recipients input[type=search]{box-sizing:border-box;width:100%}
.trellis-recipient-summary{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.trellis-recipient-summary button{font:inherit;color:inherit;background:transparent;border:1px solid var(--trellis-control-border,#9b8c78);border-radius:12px;padding:2px 8px;cursor:pointer;overflow-wrap:anywhere}
`;
    }

    async function directory() {
        try { return (await root.trellisGardenCommunities?.list())?.communities ?? null; }
        catch { return null; }
    }

    // Membership annotates eligible gardens only. Never parse display labels or use them as IDs.
    function groupGardens(choices, communities) {
        const memberships = new Map(), groups = new Map();
        for (const community of communities || []) {
            for (const project of community.gardens || []) {
                if (project.diagramId) memberships.set(project.diagramId, community);
            }
        }
        const unassigned = communities ? 'Independent gardens' : 'Community information unavailable';
        for (const garden of choices) {
            const id = garden.diagramId, community = memberships.get(id), groupId = community?.id ?? null;
            if (!groups.has(groupId)) groups.set(groupId, { name: community?.name || unassigned, communityId: groupId, projects: new Map() });
            const projects = groups.get(groupId).projects;
            if (!projects.has(id)) projects.set(id, { name: garden.projectName || 'Current project', gardens: [] });
            projects.get(id).gardens.push(garden);
        }
        const last = groups.get(null);
        groups.delete(null);
        const ordered = [...groups.values()].sort(compare);
        if (last) ordered.push(last);
        for (const group of ordered) {
            group.projects = [...group.projects.values()].sort(compare);
            for (const project of group.projects) project.gardens.sort(compare);
        }
        return ordered;
    }

    function renderGardens(list, filter, choices, groups, option) {
        const query = filter.trim().toLocaleLowerCase();
        const matches = name => name.toLocaleLowerCase().includes(query);
        if (!groups) {
            for (const garden of choices) if (matches(garden.name)) option(garden);
            return;
        }
        for (const group of groups) {
            let shown = false;
            const communityMatch = group.communityId !== null && matches(group.name);
            for (const project of group.projects) {
                const gardens = communityMatch || matches(project.name) ? project.gardens :
                    project.gardens.filter(garden => matches(garden.name));
                if (!gardens.length) continue;
                if (!shown) element('div', group.name, list).className = 'trellis-source-community';
                shown = true;
                element('div', project.name, list).className = 'trellis-source-project';
                for (const garden of gardens) option(garden, group.name);
            }
        }
    }

    const description = garden => [garden.projectName, garden.name].filter(Boolean).join(' / ');
    function single(label) {
        installStyles();
        const control = element('button');
        control.type = 'button';
        control.className = 'trellis-garden-source';
        root.Trellis?.ui?.applyButtonStyle?.(control,'open');
        control.setAttribute('aria-haspopup', 'listbox');
        control.setAttribute('aria-expanded', 'false');
        let choices, groups, defaults, prompt, dismiss;
        function setOptions(gardens, options = {}) {
            dismiss?.();
            choices = gardens;
            defaults = options.defaults;
            prompt = options.prompt || '';
            groups = options.grouped ? groupGardens(choices, options.communities) : null;
            if (!groups) choices.sort(compare);
        }
        function setValue(key) {
            const current = choices.find(garden => garden.key === key);
            control.value = key;
            const text = current ? description(current) : defaults || prompt;
            if (control.textContent !== text) control.textContent = text;
            control.setAttribute('aria-label', label + ': ' + text);
            control.title = text;
        }
        function open() {
            if (dismiss || control.disabled) return;
            const popup = element('div'), id = 'garden-sources-' + ++sequence;
            popup.className = 'trellis-garden-sources' + (groups ? ' is-grouped' : '');
            popup.setAttribute('popover', 'manual');
            const search = choices.length + (defaults ? 1 : 0) >= searchThreshold ? element('input', null, popup) : null;
            const list = element('div', null, popup), focus = search || list;
            list.id = id;
            list.setAttribute('role', 'listbox');
            list.setAttribute('aria-label', label);
            // Keep keyboard focus when clicking headings or dragging across an option.
            list.addEventListener('mousedown', event => { if (event.target !== list) event.preventDefault(); });
            if (search) {
                search.type = 'search';
                search.placeholder = groups ? searchLabel : 'Search gardens';
                search.setAttribute('aria-label', search.placeholder);
                search.setAttribute('role', 'combobox');
                search.setAttribute('aria-expanded', 'true');
                search.setAttribute('aria-autocomplete', 'list');
                search.setAttribute('aria-controls', id);
                search.addEventListener('input', render);
            } else list.tabIndex = -1;
            const status = element('div', null, popup);
            status.setAttribute('role', 'status');
            let active, rows;
            function highlight(row) {
                active?.classList.remove('is-active');
                active = row;
                if (!active) { focus.removeAttribute('aria-activedescendant'); return; }
                active.classList.add('is-active');
                focus.setAttribute('aria-activedescendant', active.id);
                active.scrollIntoView?.({ block: 'nearest' });
            }
            function option({ key, name, projectName }, community) {
                const row = element('div', name, list);
                row.id = id + '-' + rows.length;
                if (key === '') row.className = 'trellis-source-default';
                row.setAttribute('role', 'option');
                row.setAttribute('aria-selected', String(key === control.value));
                row.setAttribute('aria-label', [name, projectName, community].filter(Boolean).join(', '));
                row.addEventListener('click', () => {
                    close(true);
                    if (control.value === key) return;
                    setValue(key);
                    control.dispatchEvent(new root.Event('change', { bubbles: true }));
                });
                rows.push(row);
            }
            function render() {
                const query = search?.value.trim() || '';
                list.replaceChildren();
                rows = [];
                if (defaults) option({ key: '', name: defaults });
                renderGardens(list, query, choices, groups, option);
                const firstMatch = rows[defaults ? 1 : 0];
                status.textContent = query && !firstMatch ? 'No matching gardens' : !rows.length ? 'No eligible gardens' : '';
                list.scrollTop = 0;
                highlight(query ? firstMatch : rows.find(row => row.getAttribute('aria-selected') === 'true') || rows[0]);
            }
            const events = new root.AbortController();
            const removed = new root.MutationObserver(() => {
                if (!control.isConnected || !popup.isConnected || control.closest('[hidden]')) close();
            });
            function close(restoreFocus = false) {
                events.abort();
                removed.disconnect();
                dismiss = null;
                popup.remove();
                control.setAttribute('aria-expanded', 'false');
                control.removeAttribute('aria-controls');
                if (restoreFocus && control.isConnected) control.focus({ preventScroll: true });
            }
            dismiss = () => close();
            // Keep ephemeral search outside forms (including positional CSA draft fields) and labels.
            const host = control.closest('form') || control.closest('.trellis-quickstart-card') || control.closest('label') || control;
            host.after(popup);
            removed.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
            control.setAttribute('aria-expanded', 'true');
            control.setAttribute('aria-controls', id);
            const rect = control.getBoundingClientRect();
            const width = Math.min(Math.max(340, rect.width), root.innerWidth - 16);
            const below = root.innerHeight - rect.bottom - 12, above = rect.top - 12;
            const up = below < 300 && above > below;
            popup.style.width = width + 'px';
            popup.style.left = Math.max(8, Math.min(rect.left, root.innerWidth - width - 8)) + 'px';
            popup.style[up ? 'bottom' : 'top'] = (up ? root.innerHeight - rect.top : rect.bottom) + 4 + 'px';
            popup.style.maxHeight = Math.min(395, up ? above : below) + 'px';
            popup.showPopover?.();
            render();
            focus.focus({ preventScroll: true });
            const outside = event => { if (!popup.contains(event.target) && !control.contains(event.target)) close(); };
            const listen = (node, name, handler) => node?.addEventListener(name, handler, { capture: true, signal: events.signal });
            listen(document, 'pointerdown', outside);
            listen(document, 'focusin', outside);
            listen(root, 'resize', dismiss);
            listen(control.closest('.trellis-settings-dialog'), 'trellisSettingsTabChanged', dismiss);
            listen(document, 'scroll', event => { if (event.target.contains?.(control)) close(); });
            listen(document, 'keydown', event => {
                if (event.isComposing || !popup.contains(event.target)) return;
                const { key } = event;
                if (key === 'Tab') { close(true); return; }
                if (key === 'Escape') close(true);
                else if (key === 'Enter' || (!search && key === ' ')) active?.click();
                else if (key === 'ArrowDown' || key === 'ArrowUp') {
                    const next = rows.indexOf(active) + (key === 'ArrowDown' ? 1 : -1);
                    highlight(rows[Math.max(0, Math.min(rows.length - 1, next))]);
                } else if (!search && (key === 'Home' || key === 'End')) highlight(key === 'Home' ? rows[0] : rows.at(-1));
                else return;
                event.preventDefault();
                event.stopImmediatePropagation();
            });
        }
        control.addEventListener('click', () => dismiss ? dismiss() : open());
        control.addEventListener('keydown', event => {
            if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            open();
        });
        return { control, setOptions, setValue, close: () => dismiss?.() };
    }

    // Keep existing form values, validation and change handlers authoritative. A workflow may
    // reject a change (e.g. dirty procurement edits), so sync back after dispatch.
    const bindings = new WeakMap();
    function enhance(select, { label, gardens, communities, defaults = false }) {
        let binding = bindings.get(select);
        if (!binding) {
            const picker = single(label), control = picker.control;
            const sync = () => {
                picker.setValue(select.value);
                control.disabled = select.disabled;
                if (select.disabled) picker.close();
            };
            control.addEventListener('change', event => {
                event.stopPropagation();
                select.value = control.value;
                select.dispatchEvent(new root.Event('change', { bubbles: true }));
                sync();
            });
            select.addEventListener('change', sync);
            new root.MutationObserver(sync).observe(select, { attributes: true, attributeFilter: ['disabled'] });
            Object.assign(control.dataset, select.dataset);
            select.hidden = true;
            select.style.display = 'none';
            select.before(control);
            binding = { ...picker, sync };
            bindings.set(select, binding);
        }
        const choices = [];
        let empty;
        for (const option of select.options) {
            if (option.value === '') { empty = option.textContent; continue; }
            const garden = gardens?.[Number(option.value)];
            choices.push({
                key: option.value, name: garden?.gardenName || option.textContent,
                projectName: garden?.projectName, diagramId: garden?.diagramId
            });
        }
        binding.setOptions(choices, { grouped: !!gardens, communities, defaults: defaults && empty, prompt: empty });
        binding.sync();
        return binding;
    }

    function multiple(parent, label, selected) {
        installStyles();
        const panel = element('div', null, parent);
        panel.className = 'trellis-garden-recipients';
        const summary = element('div', null, panel), search = element('input', null, panel);
        summary.className = 'trellis-recipient-summary';
        search.type = 'search';
        search.placeholder = searchLabel;
        search.setAttribute('aria-label', searchLabel);
        const list = element('div', null, panel), status = element('div', null, panel);
        list.setAttribute('role', 'group');
        list.setAttribute('aria-label', label);
        status.setAttribute('role', 'status');
        let choices, groups;
        const boxes = new Map();
        function updateSummary() {
            summary.replaceChildren();
            element('span', label + ' (' + selected.size + ')', summary).setAttribute('role', 'status');
            for (const item of choices) {
                if (!selected.has(item.key)) continue;
                const name = description(item), remove = element('button', name + ' ×', summary);
                remove.type = 'button';
                root.Trellis?.ui?.applyButtonStyle?.(remove,'close',{compact:true});
                remove.setAttribute('aria-label', 'Remove ' + name);
                remove.addEventListener('click', () => {
                    selected.delete(item.key);
                    const box = boxes.get(item.key);
                    if (box) box.checked = false;
                    updateSummary();
                    (box || (search.hidden ? boxes.values().next().value : search))?.focus();
                });
            }
        }
        function render() {
            list.replaceChildren();
            boxes.clear();
            renderGardens(list, search.value, choices, groups, (garden, community) => {
                const row = element('label', null, list), box = element('input', null, row);
                box.type = 'checkbox';
                box.checked = selected.has(garden.key);
                box.setAttribute('aria-label', [garden.name, garden.projectName, community].filter(Boolean).join(', '));
                row.append(garden.name);
                boxes.set(garden.key, box);
                box.addEventListener('change', () => {
                    if (box.checked) selected.add(garden.key);
                    else selected.delete(garden.key);
                    updateSummary();
                });
            });
            status.textContent = boxes.size ? '' : 'No matching gardens';
            list.scrollTop = 0;
        }
        search.addEventListener('input', render);
        panel.addEventListener('keydown', event => {
            if (event.isComposing || event.target !== search && !list.contains(event.target)) return;
            const rows = [...boxes.values()], index = rows.indexOf(event.target);
            if (event.key === 'Escape' && (search.value || index >= 0 && !search.hidden)) {
                if (search.value) { search.value = ''; render(); }
                search.focus();
            } else if (event.key === 'ArrowDown') rows[Math.min(index + 1, rows.length - 1)]?.focus();
            else if (event.key === 'ArrowUp') (index <= 0 && !search.hidden ? search : rows[Math.max(0, index - 1)])?.focus();
            else if (event.key === 'Enter') {
                if (index >= 0) rows[index].click();
                else rows[0]?.focus();
            } else return;
            event.preventDefault();
            event.stopPropagation();
        });
        return (gardens, communities) => {
            const focused = [...boxes].find(([, box]) => box === document.activeElement)?.[0];
            choices = gardens;
            groups = groupGardens(choices, communities);
            search.hidden = choices.length < searchThreshold;
            updateSummary();
            render();
            boxes.get(focused)?.focus({ preventScroll: true });
        };
    }

    root.TrellisGardenPicker = Object.freeze({ directory, single, enhance, multiple });
})(window);
