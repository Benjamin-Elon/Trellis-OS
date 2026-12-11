const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const vm = require('node:vm'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // CHANGE

/** Exercise the production bed editor and hold registry above a retained scheduler, using the real graph fixture. */ // CHANGE
function createSchedulerSummaryFixture(t, options = {}) { // CHANGE
    const f = createSchedulerOverlapFixture(t, options), root = f.api.__testWindow, document = root.document, dom = document.defaultView; // CHANGE
    const stack = [], decisions = [], showDialog = f.ui.showDialog; let schedulerConfig, schedulerEditor; // CHANGE
    const buttonSource = fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'); // CHANGE
    vm.runInNewContext(buttonSource.slice(0, buttonSource.indexOf('    /** Hide connection affordances')) + '\n})();', { window: root, document }); // CHANGE: summary controls use production semantic classes and theme variables.
    f.ui.showDialog = (element, width, height, _modal, _closable, onClose) => { // CHANGE
        showDialog(element, width, height, _modal, _closable, onClose); // CHANGE: retain the base fixture's allocation-opening observation.
        const container = document.createElement('div'); container.className = 'geDialog'; container.appendChild(element); document.body.appendChild(container); // CHANGE
        stack.push({ element, container, width, height, onClose }); f.ui.dialog = stack[stack.length - 1]; // CHANGE
    }; // CHANGE
    f.ui.hideDialog = (_cancel, _escape, match) => { // CHANGE
        const dialog = stack[stack.length - 1]; if (!dialog || match && !dialog.container.contains(match)) return; // CHANGE
        stack.pop(); dialog.container.remove(); f.ui.dialog = stack[stack.length - 1] || null; dialog.onClose?.(); // CHANGE
    }; // CHANGE
    root.Event = dom.Event; root.MutationObserver = dom.MutationObserver; // CHANGE
    root.setInterval = dom.setInterval.bind(dom); root.clearInterval = dom.clearInterval.bind(dom); // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(webapp, 'js/trellis-editing-holds.js'), 'utf8'), { window: root, Date }); // CHANGE
    const holds = root.TrellisEditingHolds.create(f.ui, { isCollaborative: () => false, status: message => decisions.push(message), decide: async () => { decisions.push('decision'); return 'stay'; } }); // CHANGE
    const sharing = { // CHANGE
        registerEditor(config) { const handle = holds.register(config); if (config.kind === 'planting') { schedulerConfig = config; schedulerEditor = handle; } return handle; }, // CHANGE
        registerObjectForm: config => holds.registerForm(config), transitionEditor: (operation, navigation) => holds.transition(operation, navigation) // CHANGE
    }; // CHANGE
    root.Trellis = { ...root.Trellis, sharing }; f.graph.__trellisSharing = sharing; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Beds.js'), 'utf8'), { // CHANGE
        window: root, document, console, Draw: { loadPlugin: register => register(f.ui) }, mxEvent: f.window.mxEvent, mxUtils: f.window.mxUtils, setTimeout: dom.setTimeout.bind(dom) // CHANGE
    }); // CHANGE
    const active = () => stack[stack.length - 1]?.element; // CHANGE
    const button = (label, container = active()) => [...container.querySelectorAll('button')].find(node => node.textContent === label); // CHANGE
    const bedControl = label => [...active().querySelectorAll('label')].find(node => node.firstChild?.textContent === label)?.querySelector('input,select,textarea'); // CHANGE
    async function editBed() { // CHANGE
        const trigger = stack[0].element.querySelector('[data-scheduler-bed-context]'); await waitFor(() => !trigger.disabled); trigger.click(); // CHANGE: wait for the retained parent to finish returning from its previous child editor.
        button('Edit bed conditions').click(); await waitFor(() => active()?.classList.contains('trellis-bed-conditions-editor')); // CHANGE
        return active(); // CHANGE
    } // CHANGE
    return { ...f, stack, decisions, holds, active, button, bedControl, editBed, get schedulerConfig() { return schedulerConfig; }, get schedulerEditor() { return schedulerEditor; }, // CHANGE
        getDialog: () => stack[0]?.element, open: async () => { await f.open(); return stack[0]?.element; }, waitFor }; // CHANGE
} // CHANGE

module.exports = { createSchedulerSummaryFixture, waitFor }; // CHANGE
