// Child-process-only baseline: restore the prior positioning function and CSS without changing workspace source.
const fs = require('node:fs');
const read = fs.readFileSync.bind(fs);
const target = require('node:path').resolve('drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js');
let source = read(target, 'utf8');
const start = source.indexOf('    function positionSchedulerPopover(');
const end = source.indexOf('    let scheduleWarningPopoverId', start);
function positionSchedulerPopover(state, container) {
    const anchor = state.trigger.getBoundingClientRect(), dialog = container.getBoundingClientRect();
    const viewport = container.ownerDocument.defaultView || window;
    const leftEdge = Math.max(8, dialog.width ? dialog.left + 8 : 8);
    const rightEdge = Math.min(viewport.innerWidth - 8, dialog.width ? dialog.right - 8 : viewport.innerWidth - 8);
    const topEdge = Math.max(8, dialog.height ? dialog.top + 8 : 8), bottomEdge = Math.min(viewport.innerHeight - 8, dialog.height ? dialog.bottom - 8 : viewport.innerHeight - 8);
    state.popup.style.maxWidth = Math.max(0, rightEdge - leftEdge) + 'px';
    state.popup.style.maxHeight = Math.max(0, bottomEdge - topEdge) + 'px';
    const rect = state.popup.getBoundingClientRect();
    state.popup.style.left = Math.max(leftEdge, Math.min(anchor.left, rightEdge - rect.width)) + 'px';
    const below = anchor.bottom + 8;
    const top = below + rect.height <= bottomEdge ? below : anchor.top - rect.height - 8;
    state.popup.style.top = Math.max(topEdge, Math.min(top, bottomEdge - rect.height)) + 'px';
}
source = source.slice(0, start) + '    ' + positionSchedulerPopover.toString() + '\n\n' + source.slice(end);
source = source.split('\n').filter(line => !line.includes('.usl-scheduler-dialog{position:relative}') && !line.includes('.usl-scheduler-timing-popover[data-scheduler-timing-popover]{position:absolute}')).join('\n');
fs.readFileSync = (file, options) => {
    if (String(file) !== target) return read(file, options);
    return typeof options === 'string' || options?.encoding ? source : Buffer.from(source);
};
