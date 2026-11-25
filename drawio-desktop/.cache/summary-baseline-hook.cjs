// Reconstruct the scheduler before this task in memory, retaining the user's pre-existing changes.
// The hook only affects test-process reads; repository source files are never replaced.
const fs = require('node:fs');
const read = fs.readFileSync;
function replaceRange(s, from, to, replacement) {
    const start = s.indexOf(from), end = s.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error('Missing baseline boundary: ' + from);
    return s.slice(0, start) + replacement + s.slice(end);
}
function baseline(s) {
    s = s.replace("context: String(cityName || '').trim() || '(none)', // CHANGE: the year is an editable peer field in the summary.", "context: [cityName, seasonStartYear].filter(value => String(value || '').trim()).join(' / ') || '(none)',");
    s = s.replace(/\['context', 'City'\], \/\/ CHANGE\r?\n\s*\['feasibility', 'Feasibility'\], \/\/ CHANGE\r?\n\s*\['bed', 'Bed'\], \/\/ CHANGE\r?\n\s*\['year', 'Season start year'\] \/\/ CHANGE/, "['context', 'City / year'],\n            ['feasibility', 'Feasibility']");
    s = s.replace("item.className = 'usl-scheduler-summary-item'; // CHANGE: all five fields share one row at desktop widths.", "item.className = key === 'feasibility' ? 'usl-scheduler-summary-item usl-scheduler-summary-item--wide' : 'usl-scheduler-summary-item';");
    s = s.replace(/^.*item.dataset.schedulerSummaryField = key;.*\r?\n/gm, '');
    s = s.replace("makeSection('Growing method'); // CHANGE", "makeSection('Context');");
    s = replaceRange(s, "        appendFieldRows(contextSection.body, fieldRows, ['methodSelection', 'growthStage']);", "        const legacyMethodControls", "        appendFieldRows(contextSection.body, fieldRows, ['seasonStartYear', 'methodSelection', 'growthStage']);\n");
    s = replaceRange(s, '        const bedSummaryButton =', '        const savedCityId =', `        const contextSummary = document.createElement('div');
        contextSummary.dataset.schedulerBedContext = '1';
        contextSummary.style.overflowWrap = 'anywhere';
        contextSummary.style.marginTop = '8px';
        contextSummary.style.padding = '6px 8px';
        contextSummary.style.border = '1px solid var(--trellis-surface-border,#d1d5db)';
        contextSummary.style.background = 'var(--trellis-surface-inset,#f9fafb)';
        contextSummary.style.borderRadius = '4px';
        contextSummary.style.fontSize = '12px';
        contextSummary.style.color = 'var(--trellis-surface-ink,#374151)';
        contextSection.body.appendChild(contextSummary);

`);
    s = s.replace('summaryView.root.after(cityNotice);', 'contextSection.body.appendChild(cityNotice);');
    s = replaceRange(s, '        /** Read authored conditions', '        windowSection.body.appendChild(sowingSeasonRowObj.row);', `        function refreshContextSummary() {
            const bedCell = allocationDraftContext?.draft.bed || bedCreationContext?.bedCell || findContainingBedForScheduleCell(cell);
            const bedName = String(bedCell?.getAttribute?.('label') || bedCell?.getAttribute?.('name') || (typeof bedCell?.value === 'string' ? bedCell.value : '')).trim();
            const bed = bedCell ? window.TrellisGardenBeds?.readBedConditions?.(bedCell) || {} : {};
            const conditions = [['Sun', bed.sunExposure], ['Drainage', bed.drainage], ['Soil texture', bed.soilTexture], ['Wind', bed.windExposure], ['Season extension', bed.seasonExtension]]
                .filter(([, value]) => value && String(value).trim() !== 'unknown').map(([label, value]) => label + ': ' + prettifyBedConditionValue(value));
            contextSummary.style.display = bedName ? '' : 'none';
            contextSummary.textContent = bedName ? [bedName, conditions.join('; ')].filter(Boolean).join(' | ') : '';
            setTooltip(contextSummary, contextSummary.textContent);
        }

`);
    s = s.replace(", anchorCalculationError = null", '');
    s = s.replace(/^.*anchorCalculationError = null; \/\/ CHANGE\r?\n/gm, '');
    s = s.replace(/^.*revision !== calculationRevision.*anchorCalculationError = e;.*\r?\n/gm, '');
    s = s.replace(/^.*closeBedPopover\(\); \/\/ CHANGE: tab changes.*\r?\n/gm, '');
    s = s.replace(/^.*const bedVersion = bedRefreshVersion;.*\r?\n/gm, '');
    s = s.replace(/^.*if \(bedVersion !== bedRefreshVersion.*\r?\n/gm, '');
    s = s.replace(/^.*if \(bedRefreshPending \|\| allocationDialogClosed\).*\r?\n/gm, '');
    s = s.replace(/^.*if \(bedRefreshError\).*\r?\n/gm, '');
    s = s.replace('scheduleSavePending || bedRefreshPending ||', 'scheduleSavePending ||');
    s = s.replaceAll('formState.timingDefaultEdits, formState.bedProfile, formState.bedProfileSource, taskRules', 'formState.timingDefaultEdits, taskRules');
    s = s.replace('allocationDialogClosed || requestVersion !== taskPreviewVersion || allocationDraftContext', 'allocationDialogClosed || allocationDraftContext');
    s = replaceRange(s, '            .usl-scheduler-summary-grid{', '            .usl-scheduler-summary-label{', `            .usl-scheduler-summary-grid{display:grid!important;grid-template-columns:repeat(4,minmax(120px,1fr))!important;gap:6px!important}
            .usl-scheduler-summary-item{border:1px solid var(--usl-neutral-300);border-radius:6px;background:var(--trellis-surface-base,#fff);padding:6px 7px;min-width:0}
            .usl-scheduler-summary-item--wide{grid-column:span 2!important}
`);
    for (const name of ['bedRefresh', 'bedPopover', 'bedSummaryButton', 'anchorCalculationError']) if (s.includes(name)) throw new Error('Unremoved task code: ' + name);
    return s;
}
fs.readFileSync = function(file, ...args) {
    const result = read.call(this, file, ...args);
    if (!/Garden_Scheduler_Dialog\.js$/.test(String(file))) return result;
    const transformed = baseline(Buffer.isBuffer(result) ? result.toString('utf8') : result);
    return Buffer.isBuffer(result) ? Buffer.from(transformed) : transformed;
};
