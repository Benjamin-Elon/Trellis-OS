/** Shared project use declarations; personal signatures stay in private identity metadata. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const ATTR = 'trellis_project_license_json'; // NEW
    const categories = Object.freeze({ personal: 'Personal / Noncommercial', education: 'Education / Nonprofit / Public-interest', commercial: 'Commercial / Client / Company', unsure: 'Not sure' }); // NEW
    /** A declaration describes intended use and never records or implies approval. */ // NEW
    function normalize(value) { // NEW
        if (!value || value.version !== 1 || !Object.hasOwn(categories, value.category) || typeof value.organization !== 'string' || value.organization.length > 1000 || Object.keys(value).some(key => !['version', 'category', 'organization'].includes(key))) throw new Error('Choose a valid project use category and organisation.'); // NEW
        return { version: 1, category: value.category, organization: value.organization.trim() }; // NEW
    } // NEW
    /** Inspect all pages so conflicting or misplaced declarations cannot be silently selected. */ // NEW
    function fromCells(cells, attributes) { // NEW
        const entries = cells.filter(cell => attributes(cell)?.hasAttribute?.(ATTR)); // CHANGE: ordinary graph cells may have plain-string values.
        if (entries.length > 1 || entries.some(cell => !attributes(cell).hasAttribute('trellis_users_diagram_id') && !attributes(cell).hasAttribute('trellis_history_id'))) throw new Error('Project use must belong to one document identity metadata record.'); // NEW
        return entries.length ? normalize(JSON.parse(attributes(entries[0]).getAttribute(ATTR))) : null; // NEW
    } // NEW
    function read(ui) { return fromCells(root.TrellisProjectLocation.cells(ui).map(entry => entry.cell), cell => cell.value); } // NEW
    /** Existing declarations retain their page and edit target when other metadata moves. */ // NEW
    function metadata(ui) { return root.TrellisProjectLocation.cells(ui).find(entry => entry.cell.value?.hasAttribute?.(ATTR)) || root.TrellisProjectLocation.metadata(ui); } // NEW
    /** Join the caller's existing Settings transaction and ordinary native undo history. */ // NEW
    function write(ui, value) { // NEW
        if (!root.TrellisProjectLocation.canEdit(ui)) throw new Error('Only a project administrator may change project use.'); // NEW
        const next = normalize(value), model = ui.editor.graph.getModel(), entry = metadata(ui); // CHANGE
        const node = entry.cell.value?.nodeType === 1 ? entry.cell.value.cloneNode(true) : root.mxUtils.createXmlDocument().createElement('object'); // NEW: ordinary local files may not have an XML metadata value yet.
        if (typeof entry.cell.value === 'string') node.setAttribute('label', entry.cell.value); // NEW
        if (!node.hasAttribute('trellis_users_diagram_id') && !node.hasAttribute('trellis_history_id')) node.setAttribute('trellis_history_id', ui.editor.graph.__trellisUsers?.getDiagramKey?.(false) || root.crypto.randomUUID()); // NEW: reuse the document identity when available, otherwise initialize its ordinary history identifier.
        node.setAttribute(ATTR, JSON.stringify(next)); model.setValue(entry.cell, node); // NEW
        if (entry.page && entry.page !== ui.currentPage) entry.page.needsUpdate = true; // NEW
    } // NEW
    /** Settings owns one draft, including stale-value detection before its transaction starts. */ // NEW
    function settings(ui, row, creating) { // NEW
        const initial = read(ui), editable = root.TrellisProjectLocation.canEdit(ui), select = document.createElement('select'), organization = document.createElement('input'), notice = document.createElement('p'); // NEW
        select.setAttribute('aria-label', 'Project use category'); organization.setAttribute('aria-label', 'Project organisation (optional)'); organization.maxLength = 1000; organization.type = 'text'; // NEW
        select.style.flex = organization.style.flex = '1'; select.style.minWidth = organization.style.minWidth = '0'; notice.style.margin = '0'; // NEW: reuse the existing Settings rows within narrow dialogs.
        for (const [key, label] of [['', 'Not set — choose a category'], ...Object.entries(categories)]) { const option = document.createElement('option'); option.value = key; option.textContent = label; select.append(option); } // NEW
        select.value = initial?.category || (creating ? 'unsure' : ''); organization.value = initial?.organization || ''; select.disabled = organization.disabled = !editable; // NEW
        row('Project use:', select); row('Project organisation (optional):', organization); row('License guidance:', notice); // NEW
        function update() { notice.textContent = ['commercial', 'unsure'].includes(select.value) ? 'Written approval is still required before commercial use of Trellis plugin files. This selection does not grant approval.' : 'Each collaborator accepts the terms separately. This category describes the project’s use.'; } // NEW
        select.addEventListener('change', update); update(); // NEW
        const value = () => select.value ? normalize({ version: 1, category: select.value, organization: organization.value }) : null; // NEW
        function changed() { return JSON.stringify(value()) !== JSON.stringify(initial); } // NEW
        return { // NEW
            changed, // NEW
            validate() { // CHANGE
                if (JSON.stringify(read(ui)) !== JSON.stringify(initial)) throw new Error('Project use changed. Reopen Garden Settings.'); // NEW
                if (changed() && (!editable || !root.TrellisProjectLocation.canEdit(ui))) throw new Error('Only a project administrator may change project use.'); // NEW
                if ((initial && !value()) || (!select.value && organization.value.trim())) throw new Error('Choose a project use category.'); // NEW
            }, // NEW
            apply() { if (changed()) write(ui, value()); } // NEW
        }; // NEW
    } // NEW
    root.TrellisProjectLicense = Object.freeze({ ATTR, categories, normalize, fromCells, read, metadata, write, settings }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis); // NEW
