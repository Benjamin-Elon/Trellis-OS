/** Device-local walkthroughs, contextual help and authority notices. Native workflows retain editing and validation. */ // CHANGE
(function (root) {
    'use strict';
    const GRAPH_OVERLAY_Z = Object.freeze({ ANNOTATION: 10000, CONNECTION: 10010, CONTROL: 10020, CONTROL_TOP: 10030 }); // CHANGE: floating guidance follows the Trellis control-layer contract.
    const TARGET = 'data-trellis-quickstart'; // NEW
    const narration = root.TrellisNarrationCatalog; // NEW: displayed and spoken instructions share one catalog.
    const catalog = root.TrellisQuickstartCatalog; // NEW: sections and journeys share one maintained catalog.
    const PLAN_GROUPS = catalog.planGroups; // NEW: stable device-local walkthrough positions.
    const CREATOR = catalog.journeys.creator, INVITEE = catalog.journeys.invitee; // CHANGE

    /** XML-backed mxCells and small test hosts share the same attribute reader. */ // NEW
    function attr(cell, name) {
        const value = cell && cell.value;
        return String((value && value.getAttribute ? value.getAttribute(name) : cell && cell.getAttribute && cell.getAttribute(name)) || '');
    }
    function id(cell) { return String(cell && (cell.id || cell.getId && cell.getId()) || ''); } // NEW
    function isBed(cell) { return ['garden_bed', 'gardenBed', 'is_garden_bed'].some(key => attr(cell, key) === '1'); } // NEW
    function gardenOf(cell, model) { // NEW
        return root.TrellisSpatial.gardenAncestor(model, cell);
    }
    /** Current-page descendants only; model roots may also contain inactive pages. */ // NEW
    function descendants(model, parent) {
        const out = [], queue = model.getChildren ? model.getChildren(parent) || [] : parent && parent.children || [];
        for (const cell of queue) { out.push(cell); out.push(...descendants(model, cell)); }
        return out;
    }
    function settingsReady(garden, ui) { // NEW
        const geo = garden && (garden.geometry || garden.getGeometry && garden.getGeometry());
        return !!garden && (root.TrellisProjectLocation && ui ? !!root.TrellisProjectLocation.read(ui) : !!(attr(garden, 'city_id') || attr(garden, 'city_name'))) && // CHANGE: personal defaults do not determine shared setup completeness.

            (!geo || geo.width > 0 && geo.height > 0) && attr(garden, 'trellis_reference_pending') !== '1';
    }
    /** A saved crop list without positive demand must not finish the planning milestone. */ // NEW
    function planReady(plan) {
        if (!plan || !Array.isArray(plan.crops) || !plan.crops.length) return false;
        const channels = new Set((plan.demandChannels || []).filter(channel => channel.enabled !== false).map(channel => String(channel.id))); // NEW
        const lines = [...(plan.demands || []).filter(line => channels.has(String(line.channelId))), ...(plan.selfSufficiency?.enabled !== false && plan.selfSufficiency?.lines || [])];
        return lines.some(line => Number(line.qty) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(line.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(line.to || '') && line.from <= line.to && Number(String(line.to).slice(0, 4)) >= Number(plan.year) && Number(String(line.from).slice(0, 4)) <= Number(plan.year) && plan.crops.some(crop => String(crop.id) === String(line.cropId) && crop.method && Number(crop.kgPerPlant) > 0)); // NEW
    }
    /** Ignore hidden ancestors, including collapsed details, without requiring a layout engine. */ // NEW
    function visible(node) {
        if (!node || !node.isConnected) return false;
        for (let item = node; item && item.nodeType === 1; item = item.parentElement) {
            if (item.hidden || item.getAttribute('aria-hidden') === 'true') return false;
            const style = root.getComputedStyle(item);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            if (item.tagName === 'DETAILS' && !item.open && !item.querySelector('summary')?.contains(node)) return false;
        }
        return true;
    }
    if (root.__TRELLIS_QUICKSTART_TEST__) root.__trellisQuickstartTest = { attr, settingsReady, planReady, visible }; // NEW
    if (!root.Draw) return;
    const scriptUrl = document.currentScript?.src || '';

    Draw.loadPlugin(function (ui) {
        const graph = ui.editor && ui.editor.graph;
        if (!graph || graph.__trellisQuickstart) return;
        let preferences, identity = '', active = false, offering = false, card = null, body = null; // CHANGE
        let cardAnchor = null; // NEW: keep the companion mounted while its stacking anchor stays the same.
        const sectionChildren = new WeakMap(), buttonActions = new WeakMap(), selectActions = new WeakMap(); // CHANGE: track launcher resolvers on reused native hosts.
        let observer = null, scheduled = null, highlighted = [], highlightedCell = null, cellHighlight = null, surface = null, observedModel = null, generation = 0; // CHANGE: grouped instructions own several highlights.
        let collapseButton = null, utterance = null, speechKey = '', speechWarning = '', guidanceGeneration = 0; // NEW
        let reviewing = false, pendingExit = null, joinHandoff = null; // NEW: session-only navigation and verified project handoffs.
        let modeVisit = null; // NEW: stable across renders of the same workflow.
        let contextual = null, suspended = null, returnFocus = null, helpObserver = null, authorityTimer = null, authorityGeneration = 0, managementNotice = null; // NEW
        let browser = null, focusTask = false, pendingFocus = null; const disclosures = new Map(); // NEW: presentation state never replaces the live guide or enters progress storage.
        const managementRows = new Map(); // NEW: mounted hosts and authority reads have separate lifecycles.
        const sessionPreferences = new Map(), unsavedPreferences = new Set(); // NEW: unavailable storage retains each identity's choices across project openings.
        let tip = null, tipVisits = new WeakMap(), dashboardProgress = null, dashboardDismissed = false;
        const confirmedManagementProjects = new Map(); // CHANGE: first-visit grant signals remain bound to the receiving identity.
        let authorityNeedsServices = true; // NEW: graph edits do not repeatedly enumerate remote catalogs.
        let identityStatusGeneration = 0; // NEW: initial identity discovery cannot overwrite a newer live status.
        let managementJoin = null; // NEW: a native join defers its first authority baseline even when the walkthrough is closed.
        let disposed = false; const subscriptions = []; // NEW: always-on registrations are owned by this graph's lifecycle.
        const focusedDemandLines = new Map(); // NEW: IDs only; planner renders replace their controls.
        let ownerFrame = null, sizeObserver = null, canvasPlacement = null; // CHANGE: logical ownership and temporary placement are independent of saved preferences.
        let notice = '', storageWarning = '', dragging = null, dragHandle = null, placementTarget = null, placementKey = '', lastPromptKey = '', contextKey = '', portableIdentity = ui.__trellisGardenHome?.session?.identityId || null; // NEW
        const model = () => graph.getModel(), file = () => ui.getCurrentFile && ui.getCurrentFile();
        const users = () => graph.__trellisUsers || root.Trellis && root.Trellis.users;
        const selected = () => graph.getSelectionCell && graph.getSelectionCell();
        const stages = () => preferences.journey === 'invitee' ? INVITEE : CREATOR;
        const stage = () => stages().find(item => item[0] === progress().stage) || stages()[0];
        const pageId=() => personalPreferences.context().pageId; // CHANGE

        let renderedContextDetail = null; // NEW
        let lesson = null, paused = false, browserOnly = false;
        let visitGeneration = 0; // NEW
        let discoveryTimer = null, inputIntent = null;
        const visits = new Map(), pendingAdvance = new Set(); let visitedFields = new WeakMap(); // NEW
        const SURFACES = '[data-quickstart-section],[data-quickstart-surface],[data-quickstart-form],[data-quickstart-registered]'; // NEW
        function selectionChanged() { schedule(); scheduleDiscovery(); } // NEW
        /** Automatic and manual entrances resolve the same native owner and dynamic canvas context. */ // NEW
        function surfaceRequest(owner, seen = new Set()) { // NEW
            if (!owner || owner.closest('.trellis-settings-dialog')?.dataset.settingsTab === 'preferences') return null; const registered = catalog.resolveRegistration(owner); // NEW
            const section = registered?.section || catalog.resolveSurface(owner.dataset.quickstartForm || owner.dataset.quickstartSection || (owner.dataset.quickstartSurface === 'share' ? owner.dataset.quickstartSession : owner.dataset.quickstartSurface)); // NEW
            // Embedded topics borrow their registered parent, including dialogs portaled to the body.
            if (!catalog.sections[section]?.standalone) {
                if (!catalog.sections[section] || seen.has(owner)) return null;
                seen.add(owner);
                const session = owner.dataset.quickstartParentSession;
                const parent = session ? [...document.querySelectorAll('[data-quickstart-session]')].find(node => node.dataset.quickstartSession === session) : owner.parentElement?.closest(SURFACES);
                return surfaceRequest(parent, seen);
            }
            return { section, context: { ...helpContext(owner), ...(registered?.context || {}), ownerElement: registered?.context?.ownerElement || owner } }; // NEW
        } // NEW
        function scheduleDiscovery() { if (!disposed && discoveryTimer == null) discoveryTimer = root.setTimeout(discoverSections, 40); } // NEW
        // The irrigation HUD is rebuilt after native edits. Only its live session can replace it.
        function currentOwner(owner) {
            if (!owner?.__trellisQuickstartVisit || owner.isConnected) return owner;
            return [...document.querySelectorAll(SURFACES)].find(node => node.__trellisQuickstartVisit === owner.__trellisQuickstartVisit
                && node.dataset.quickstartForm === owner.dataset.quickstartForm && node.dataset.quickstartObject === owner.dataset.quickstartObject) || owner;
        }
        /** A visit survives rerenders, but not closure, a new identity, or rebinding to another native object. */ // NEW
        function discoverSections() { // NEW
            discoveryTimer = null; if (disposed) return; // NEW
            if (file()?.__trellisStarterSetup) return;
            for (const [owner, visit] of visits) {
                const replacement = currentOwner(owner);
                if (replacement !== owner || !visible(owner)) visits.delete(owner);
                if (replacement !== owner) visits.set(replacement, visit);
            }
            if (suspended?.owner) suspended.owner = currentOwner(suspended.owner);
            if (!contextual && suspended?.active && suspended.owner && !visible(suspended.owner)) closeContext(true, false);
            // A reused host can switch to an unregistered workspace or the Preferences tab without closing.
            if (contextual?.automatic) {
                const owner = currentOwner(contextual.context.ownerElement);
                if (visible(owner) && surfaceRequest(owner)?.section !== contextual.section) closeContext(true, false);
            }
            const request = surfaceRequest(activeOwner());
            if (!request) {
                if (!active && !offering && !dashboardDismissed && file() && preferences.automatic !== false && !preferences.walkthroughFinished) {
                    offering = true;
                    observe();
                    schedule();
                }
                return;
            }
            const owner = request.context.ownerElement;
            const signature = JSON.stringify([request.section, ...['projectId','pageId','gardenId','year','objectId','communityId','agreementId'].map(key => request.context[key] || '')]); // NEW
            let visit = visits.get(owner); // NEW
            if (!visit || visit.signature !== signature) { visit = { signature, dismissed: false }; visits.set(owner, visit); } // NEW
            if ((active && !contextual?.automatic) || visit.dismissed || preferences.automatic === false || !sectionAllowed(request.section, request.context)) return;
            const guide = resolveLesson(request.section, owner, request.context);
            if (learningProgress(guide).finished) return;
            if (contextual?.context.ownerElement === owner && contextual.signature === signature) return;
            if (contextual && owner !== contextual.context.ownerElement && contextualOwners(contextual.context.ownerElement).includes(owner)) return;
            show({ ...request, automatic: true, signature });
        } // NEW
        function openQuickstart() { // NEW
            const request = surfaceRequest(activeOwner());
            if (request) {
                if (!contextual?.automatic && contextual?.context.ownerElement === request.context.ownerElement && contextual.section === request.section) {
                    browser = null; preferences.collapsed = false; render(); return;
                }
                show(request); return;
            }
            close(); contextual = suspended = null; browserOnly = true; active = true; preferences.collapsed = false; ensureCard(); openBrowser(); observe(); render(); // NEW
        } // NEW
        /** Closing either help flow dismisses automatic help for the current native visit. */ // NEW
        function dismissGuide() { // NEW
            dashboardDismissed = true;
            const owner = surfaceRequest(activeOwner())?.context.ownerElement || activeOwner();
            if (owner && visits.has(owner)) visits.get(owner).dismissed = true;
            if (contextual) closeContext(); else close(); // NEW
        } // NEW
        /** The checkbox is the inverse of the existing automatic preference, including changes made in Settings. */ // NEW
        function renderAutomaticControl(use) { // NEW
            const label = use('automatic-control', () => { // NEW
                const label = element('label'), input = element('input', null, label); input.type = 'checkbox'; input.dataset.quickstartFocus = 'disable-automatic'; // NEW
                label.appendChild(document.createTextNode(' Don’t show automatically again')); // NEW
                label.addEventListener('mousedown', event => event.preventDefault()); // NEW: toggling help must not blur-save a native draft.
                input.addEventListener('change', () => setPreferences({ automatic: !input.checked }));
                return label; // NEW
            }); // NEW
            label.firstElementChild.checked = preferences.automatic === false; // NEW
        } // NEW
        function teachingGuide() { // NEW
            if (!active || offering || browserOnly) return null; // CHANGE: hidden guidance cannot earn task credit.
            if (contextual) return contextualGuide(); // NEW
            const workflow = stage()[0], container = currentSurface();
            if (!catalog.sections[workflow] || !container || !workflowMatches(container)) return null;
            if (workflow === 'manual-succession' && container.dataset.quickstartSchedulerMode === 'turnover' && container.dataset.quickstartObject === id(successionContext().source))
                return resolveLesson('scheduler', container, { ...helpContext(container), ...guidanceBinding() }, progress());
            const owner = guidedForm(workflow, container) || container;
            const section = catalog.resolveSurface(owner.dataset.quickstartForm || owner.dataset.quickstartSurface);
            if (section !== workflow && owner === container && !(workflow === 'plan' && ['crop-picker', 'package-picker'].includes(section)) && !(workflow === 'people' && container.dataset.quickstartSurface === 'share')) return null;
            return resolveLesson(section || workflow, owner, { ...helpContext(owner), ...guidanceBinding() }, progress());
        }
        /** Rendering, completion and capture use the same native form and position store. */
        function resolveLesson(section, owner, context, saved = sectionProgress(context, section)) {
            const workflow = ['irrigation-source', 'irrigation-bed'].includes(section) ? 'irrigation' : section;
            return { section, owner, workflow, context, saved };
        }
        /** A finished flag cannot exempt tasks that became applicable after a role or route change. */
        function learningProgress(guide) {
            const saved = sectionProgress(guide.context, guide.section);
            if (saved.finished && guide.owner && teachingSteps(guide).some(step => applicable(guide, step) && !saved.completed[stepKey(guide, step)])) {
                saved.finished = false;
                persist();
            }
            return saved;
        } // NEW
        function teachingSteps(guide) { // NEW
            const form = guide.owner?.dataset.quickstartForm, groups = workflowGroups(guide.workflow, guide.owner); // NEW
            const steps = guide.section !== 'plan' && groups.length ? groups.map(([id, ...targets]) => ({ id, targets })) : catalog.sections[guide.section]?.groups || []; // NEW
            return steps.map(step => ({ ...step, completion: catalog.completionFor(guide.section, step.id, form) })); // NEW
        } // NEW
        function stepKey(guide, step) { return (guide.owner?.dataset.quickstartForm || guide.section) + ':' + step.id; } // NEW
        function applicable(guide, step) { // NEW
            const declared = guide.owner?.__trellisQuickstartView?.isStepApplicable?.(step.id, guide.context); if (declared === false) return false; // NEW
            const garden = (!guide.context.projectId || guide.context.projectId === documentId()) && guide.context.gardenId && model().getCell?.(guide.context.gardenId); // CHANGE
            return !(['fields','action'].includes(step.completion.kind) && (catalog.sections[guide.section]?.group !== 'Management' && garden && users()?.canEditCell?.(garden) === false)); // CHANGE // NEW
        } // NEW
        /** Target lookup is view-only: automatic progress never switches a native tab. */ // NEW
        function teachingNodes(guide, step, required = false) {
            if (guide.section !== 'plan') {
                if (!required) return groupTargets(step.targets || [], guide.owner);
                return (step.targets || []).flatMap(name => [...guide.owner.querySelectorAll('[' + TARGET + '="' + name + '"],[data-quickstart-controls~="' + name + '"]')]);
            }
            const previous = guide.saved.positions.planGroup; guide.saved.positions.planGroup = step.id; // NEW
            try { return planInstruction(guide.owner, guide.saved, guide.context, required).nodes || []; } finally { guide.saved.positions.planGroup = previous; } // NEW
        } // NEW
        function setTeachingPosition(guide, step) {
            guide.saved.groupId = step.id; // NEW
            if (guide.section === 'plan') guide.saved.positions.planGroup = step.id; // NEW
            else if (workflowGroups(guide.workflow, guide.owner).length) guide.saved.positions[(guide.owner?.dataset.quickstartForm || guide.workflow) + 'Group'] = step.id; // NEW
        }
        function selectTeachingStep(guide, step) {
            setTeachingPosition(guide, step);
            stopSpeech(); clearHighlight(); persist(); schedule();
        } // NEW
        function lessonPaused() { // NEW
            const owner = lesson?.guide.owner, top = activeOwner(); // NEW
            return paused || browser || (!contextual?.automatic && preferences.collapsed) || document.hidden || !active || !visible(owner) || top && !owner.contains(top) && !top.contains(owner); // CHANGE: an opt-out hint holds automatic teaching in place.
        } // NEW
        function earnStep(guide, step, advance = true) { // NEW
            if (!step || !applicable(guide, step)) return; const saved = learningProgress(guide), key = stepKey(guide, step), newly = !saved.completed[key]; if (saved.finished) return; // NEW
            if (!newly) return;
            saved.completed[key] = true;
            if (contextual?.automatic) {
                const required = teachingSteps(guide).filter(item => applicable(guide, item));
                const next = required.find(item => !saved.completed[stepKey(guide, item)]);
                if (!next) finishLesson(guide, saved);
                else if (advance && step.id === saved.groupId) setTeachingPosition(guide, next);
                persist(); schedule(); return;
            }
            persist();
            if (advance) {
                pendingAdvance.add(key);
                // A synchronous native submit may close the form before the next scheduled render.
                const required = teachingSteps(guide).filter(item => applicable(guide, item));
                const current = lesson?.guide.owner === guide.owner ? lesson.step.id : guide.saved.groupId;
                if (current === step.id && step.completion.kind === 'action' && required.at(-1)?.id === step.id &&
                    required.every(item => saved.completed[stepKey(guide, item)]) && !lessonPaused()) {
                    saved.finished = true; pendingAdvance.delete(key); persist();
                } else advanceLesson(guide, step);
            }
            schedule();
        } // NEW
        function advanceLesson(guide, step) { // NEW
            if (lessonPaused() || lesson?.guide.owner !== guide.owner || lesson?.step.id !== step.id) return; // NEW
            const saved = sectionProgress(guide.context, guide.section), steps = teachingSteps(guide).filter(item => applicable(guide, item)); // NEW
            pendingAdvance.delete(stepKey(guide, step)); // CHANGE
            const next = steps.find(item => !saved.completed[stepKey(guide, item)]); // NEW
            if (next) selectTeachingStep(guide, next); // NEW
            else if (steps.length && step.id !== steps.at(-1).id) { pendingAdvance.add(stepKey(guide, steps.at(-1))); selectTeachingStep(guide, steps.at(-1)); } // CHANGE
            else { finishLesson(guide, saved); persist(); schedule(); }
        }
        function finishLesson(guide, saved) {
            saved.finished = true;
            if (guide.owner?.dataset.quickstartForm === 'bed-setup') sectionProgress(guide.context, 'irrigation').completed['irrigation:irrigation-bed'] = true;
            clearHighlight();
        }
        function startLesson(guide, detail, unavailable) { // NEW
            if (unavailable || !guide.owner || !detail.sequence) { lesson = null; return; } // NEW
            const step = teachingSteps(guide)[detail.index || 0]; if (!step) return; lesson = { guide, step, detail }; // CHANGE
            const required = teachingSteps(guide).filter(item => applicable(guide, item)), saved = learningProgress(guide); // NEW
            if (!required.length && !saved.finished) { saved.finished = true; persist(); return; } // NEW
            if (!saved.finished && step.completion.kind !== 'explanation' && required.every(item => saved.completed[stepKey(guide, item)])) { advanceLesson(guide, step); return; } // NEW // NEW
            if (pendingAdvance.has(stepKey(guide, step))) { advanceLesson(guide, step); return; } // CHANGE
        } // NEW
        function renderLearning(use, guide, detail, unavailable) { // NEW
            startLesson(guide, detail, unavailable); const saved = sectionProgress(guide.context, guide.section), steps = teachingSteps(guide).filter(step => applicable(guide, step)); // NEW
            guideText(use, 'task-progress', 'div', saved.finished ? 'Guide complete' : steps.filter(step => saved.completed[stepKey(guide, step)]).length + ' of ' + steps.length + ' tasks complete', true); // CHANGE
            guideButton(use, 'pause-progress', paused ? 'Resume' : 'Pause', () => { paused = !paused; stopSpeech(); if (!paused && lesson && lesson.step.completion.kind !== 'explanation' && saved.completed[stepKey(guide, lesson.step)]) advanceLesson(guide, lesson.step); }); // NEW
            renderAutomaticControl(use); // CHANGE
        } // NEW
        /** A capability binds native asynchronous success to the initiating identity, visit and record. */ // NEW
        function captureTask(action, owner = activeOwner()) { // NEW
            const guide = teachingGuide(); if (!guide || !owner || !guide.owner || !(guide.owner.contains(owner) || owner.contains(guide.owner))) return null; // NEW
            return { identity, generation, visitGeneration, owner: guide.owner, section: guide.section, action, signature: taskSignature(guide.owner) }; // NEW
        } // NEW
        function taskSignature(owner) {
            const { ownerElement, tabId, ...binding } = helpContext(owner);
            return JSON.stringify([binding, owner.dataset.quickstartSession, owner.dataset.quickstartParentSession, owner.__trellisQuickstartView?.recordKey?.()]);
        }
        function consumeTask(token) { // NEW
            if (!token || disposed || identity !== token.identity || userKey() !== token.identity || generation !== token.generation || visitGeneration !== token.visitGeneration || !active) return; // NEW
            const guide = teachingGuide(); if (!guide || !visible(guide.owner) || guide.section !== token.section || guide.owner !== currentOwner(token.owner) || taskSignature(guide.owner) !== token.signature) return; // NEW
            if (token.consumed) return;
            token.consumed = true;
            return guide;
        }
        function completeTask(token) {
            const guide = consumeTask(token);
            if (!guide) return;
            const step = teachingSteps(guide).find(item => item.completion.action === token.action || item.completion.kind === 'inspect' && token.action === 'inspect:' + item.id);
            if (!step || !applicable(guide, step)) return;
            earnStep(guide, step);
            if (guide.section === 'crop-picker' && token.action === 'crops-applied') {
                sectionProgress(guide.context, 'plan').completed['plan:year-crops'] = true; persist();
            }
            if (token.action === 'source-saved') { const parent = sectionProgress(guide.context, 'irrigation'); parent.completed['irrigation:irrigation-source'] = true; persist(); } // CHANGE: native child success also satisfies the parent's source task. // NEW
            if (guide.section === 'scheduler' && token.action === 'schedule-saved' && guide.owner.dataset.quickstartSchedulerMode === 'turnover') {
                const saved = sectionProgress(guide.context, 'manual-succession');
                saved.completed['manual-succession:source'] = saved.completed['manual-succession:schedule'] = true;
                persist();
            }
        } // NEW
        /** Planner fields carry row IDs individually; compare those IDs rather than treating an input as its row. */ // NEW
        function fieldRecord(node) { // NEW
            const line = node.closest('[data-year-plan-self-line-id],[data-year-plan-demand-line-id]'); // NEW
            if (line) return line.dataset.yearPlanSelfLineId ? 'self:' + line.dataset.yearPlanSelfLineId : 'sales:' + line.dataset.yearPlanDemandLineId; // NEW
            const row = node.closest('[data-quickstart-row],[data-package-index]'); // NEW
            return row ? JSON.stringify([row.dataset.quickstartRow || '', row.dataset.cropId || '', row.dataset.packageIndex || '']) : ''; // NEW
        } // NEW
        /** Only deliberate pointer/keyboard input earns field credit; restored native focus does not. */ // NEW
        function followField(node, earn = true, committed = true) {
            if (tip?.root.contains(node) || card?.contains(node)) return;
            const guide = teachingGuide(); if (!guide || !guide.owner?.contains(node) || !visible(node) || browser) return;
            const steps = teachingSteps(guide);
            const step = steps.find(item => teachingNodes(guide, item).includes(node)) ||
                steps.find(item => teachingNodes(guide, item).some(target => target.contains(node)));
            if (!step || !applicable(guide, step)) return; // NEW
            if (!contextual?.automatic && (lesson?.step.id !== step.id || lesson?.guide.owner !== guide.owner)) selectTeachingStep(guide, step);
            if (!earn || step.completion.kind !== 'fields') return;
            const view = guide.owner.__trellisQuickstartView;
            const control = view?.fieldControl?.(step.id, node) || node;
            const record = fieldRecord(control), signature = taskSignature(guide.owner);
            visitedFields.set(control, signature + ':' + record);
            if (contextual?.automatic && !committed) return;
            const selector = 'input:not([type=hidden]),select,textarea,[contenteditable="true"],button[aria-haspopup][data-trellis-quickstart^="bed-"]';
            // Compound controls such as the project-city picker own their transient search boxes.
            const targets = teachingNodes(guide, step, true);
            const fields = [...new Set(targets.flatMap(target => {
                if (view?.fieldControl && target === control && !target.matches(selector)) return [control];
                return [target, ...target.querySelectorAll(selector)].filter(field => field.matches(selector));
            }))].filter(field => !field.readOnly && view?.isFieldApplicable?.(field, step.id) !== false &&
                (field.required || field.getAttribute('aria-required') === 'true' || visible(field) && !field.matches(':disabled')) &&
                (!record || !fieldRecord(field) || fieldRecord(field) === record));
            if (!fields.length || !fields.every(field => !field.matches(':disabled') && visitedFields.get(field) === signature + ':' + fieldRecord(field)
                && field.getAttribute('aria-invalid') !== 'true' && (!field.checkValidity || field.checkValidity()))) return;
            if (guide.owner.__trellisQuickstartView?.validateGroup?.(step.id, { ...guide.context, demandRoute: guide.saved.demand || 'self' }) === false) return; earnStep(guide, step); // NEW
        } // NEW

        /** Portable identities are global; legacy diagram users cannot alias identities in other files. */ // NEW
        const personalPreferences=root.TrellisPreferences.install(ui); let preferenceBaseline={}; // CHANGE
        function userKey() { const owner=personalPreferences.context(); return owner.actor==='signed-out' ? 'session:'+owner.rootId : 'identity:'+owner.actor; } // CHANGE
        function documentId() { const context=personalPreferences.context(); return context.documentId || context.rootId; } // CHANGE
        function flatten(value,prefix=[],result={}) { for (const [key,item] of Object.entries(value || {})) { if (item && typeof item==='object' && !Array.isArray(item) && Object.keys(item).length) flatten(item,[...prefix,key],result); else result[JSON.stringify([...prefix,key])]=item; } return result; } // NEW
        function readPreferences() { // CHANGE
            const bucket=personalPreferences.bucket('quickstart-v2',[],{global:true}), data={}; // CHANGE
            for (const field of bucket.fields()) { let parts; try { parts=JSON.parse(field); } catch (_) { continue; } if (!Array.isArray(parts) || !parts.length || parts.some(part => typeof part!=='string' || ['__proto__','prototype','constructor'].includes(part))) continue; let target=data; for (const key of parts.slice(0,-1)) target=target[key] ||= {}; const value=bucket.read(field,null); if (value!==null) target[parts.at(-1)]=value; } // NEW
            if (data.readAloud === undefined) data.readAloud = personalPreferences.bucket('quickstart',[],{global:true}).read(JSON.stringify(['readAloud']), false); // CHANGE: retain unrelated narration preference without importing legacy learning credit.
            preferenceBaseline=flatten(data); return {...data,sections:objectMap(data.sections),management:objectMap(data.management),workflowPositions:objectMap(data.workflowPositions),contexts:objectMap(data.contexts)}; // CHANGE
        } // CHANGE
        function persist() { // CHANGE
            const bucket=personalPreferences.bucket('quickstart-v2',[],{global:true}), current=flatten(preferences), patch={}; for (const field of new Set([...Object.keys(preferenceBaseline),...Object.keys(current)])) if (JSON.stringify(current[field])!==JSON.stringify(preferenceBaseline[field])) patch[field]=current[field] ?? null; // NEW
            try { const saved=Object.keys(patch).length ? bucket.patch(patch) : true; preferenceBaseline=current; storageWarning=bucket.warning; return saved; } catch (_) { storageWarning='Quickstart preferences could not be saved. Reopen the guide for the active user.'; return false; } // CHANGE
        } // CHANGE
        function objectMap(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } // NEW
        /** Native integrations register ownership without adding presentation controls. */ // CHANGE
        function registerSurface(host, section, context = {}) { catalog.registerSurface(host, section, context); scheduleDiscovery(); } // CHANGE
        /** Personal switches never mutate native drafts or project content. */ // CHANGE
        function setPreferences(value) { // CHANGE
            if (disposed) return; // CHANGE
            if (typeof value.readAloud === 'boolean') { preferences.readAloud = value.readAloud; speechWarning = ''; stopSpeech(); }
            if (typeof value.automatic === 'boolean') {
                preferences.automatic = value.automatic;
                dashboardDismissed = false;
                if (!value.automatic) dismissAutomatic();
            }
            persist(); schedule(); scheduleDiscovery(); root.dispatchEvent(new root.CustomEvent('trellisQuickstartPreferencesChanged')); // CHANGE
        } // CHANGE
        function helpContext(host) {
            const data = host.dataset, parent = host.parentElement?.closest('[data-quickstart-section],[data-quickstart-surface],[data-quickstart-form]'), inherited = parent ? helpContext(parent) : {}; // CHANGE
            return { ownerElement: host, sectionKey: data.quickstartSection || '', projectId: data.quickstartProject || inherited.projectId || (file() ? documentId() : ''), pageId: data.quickstartPage || inherited.pageId || (file() ? pageId() : ''), gardenId: data.quickstartGarden || inherited.gardenId || '', year: data.quickstartYear || inherited.year || '', objectId: data.quickstartObject || inherited.objectId || '', communityId: data.quickstartCommunity || inherited.communityId || '', agreementId: data.quickstartAgreement || inherited.agreementId || '', formId: data.quickstartForm || '', tabId: data.quickstartTab || '' }; // CHANGE
        }
        /** Personal learning credit follows a section across projects; native positions remain independent. */ // CHANGE
        function sectionProgress(context = contextual?.context || {}, section = contextual?.section || stage()[0]) { // CHANGE
            preferences.learning ||= {}; const saved = preferences.learning[section] ||= { positions: {}, completed: {}, groupId: '', finished: false }; // CHANGE
            saved.positions = objectMap(saved.positions); saved.completed = objectMap(saved.completed); return saved; // CHANGE
        } // CHANGE
        /** Shared resolvers receive an explicit binding; they never select the walkthrough's garden for contextual help. */ // NEW
        function guidanceBinding() { // NEW
            if (contextual) return contextual.effective?.context || contextual.context; // NEW
            const p = progress(); return { projectId: documentId(), pageId: pageId(), gardenId: p.gardenId, year: p.year }; // NEW
        } // NEW
        function closeContext(resume = false, restoreFocus = true) { // CHANGE: automatic dismissal leaves focus with the native workflow.
            const saved = suspended, launcher = returnFocus, owner = contextual?.context.ownerElement, retainedFocus = document.activeElement; // CHANGE
            if (restoreFocus && owner && visits.has(owner)) visits.get(owner).dismissed = true; // CHANGE
            close(); contextual = returnFocus = null; suspended = resume || !saved?.active ? null : { ...saved, owner }; // CHANGE: closing contextual help retains the suspended walkthrough for manual reopening.
            if (resume && saved?.active) { active = true; paused = !!saved.paused; reviewing = saved.reviewing; pendingExit = saved.pendingExit; observe(); render(); const prompt = card?.querySelector('[aria-live]'); if (restoreFocus && prompt) { prompt.tabIndex = -1; prompt.focus({ preventScroll: true }); } } // CHANGE
            else if (restoreFocus && owner?.contains(retainedFocus) && visible(retainedFocus)) { /* Native input keeps its focus and draft. */ } // CHANGE
            else if (restoreFocus && visible(launcher)) launcher.focus({ preventScroll: true }); // CHANGE
            else if (restoreFocus && visible(owner)) { const heading = owner.querySelector('h2,h3,header,[data-quickstart-header]') || owner; if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1; heading.focus({ preventScroll: true }); } // CHANGE
        }
        function sectionAllowed(key, context = contextual?.context || {}) {
            const authority = catalog.sections[key]?.authority || key; // NEW
            return !catalog.sections[key] || catalog.sections[key].group !== 'Management' || key === 'management' || [...managementRows.values()].flat().some(row => row.section === authority && ['projectId', 'communityId', 'gardenId'].every(field => !context[field] || !row.context[field] || String(row.context[field]) === String(context[field]))); // CHANGE
        }
        function navigateSection(key) {
            const rows = [...managementRows.values()].flat().filter(row => row.section === (catalog.sections[key]?.authority || key)), context = contextual?.effective?.context || contextual?.context || (active ? guidanceBinding() : {}); // CHANGE: browser entrances retain the current binding and confirmed management authority.
            const row = rows.find(row => ['projectId', 'gardenId', 'communityId'].every(field => !context[field] || !row.context[field] || String(context[field]) === String(row.context[field]))) || rows[0];
            const { ownerElement, formId, tabId, sectionKey, ...binding } = context; // CHANGE
            if (!contextual) { show({ section: key, context: row ? { ...row.context } : binding }); focusGuide(card?.querySelector('[aria-live]')); return; } // NEW: reuse walkthrough suspension and restore keyboard focus after replacing the browser.
            contextual = { section: key, context: row ? { ...row.context } : binding, focusPrompt: true }; stopSpeech(); // CHANGE
        }
        /** Follow only registered descendants/session children, retaining their ancestry through portaled parent removal. */ // NEW
        function contextualOwners(original, surfaces = document.querySelectorAll(SURFACES)) { // NEW
            const candidates = new Set([...surfaces, ...(contextual.effective?.owners || [])]); // NEW
            const owners = [original]; candidates.delete(original); // NEW
            for (let index = 0; index < owners.length; index++) { // NEW
                const parent = owners[index], session = parent.dataset.quickstartSession; // NEW
                for (const node of candidates) { // NEW
                    const section = catalog.resolveSurface(node.dataset.quickstartForm || node.dataset.quickstartSection || node.dataset.quickstartSurface); // NEW
                    if (catalog.sections[section] && node.dataset.quickstartInline !== '1' && (parent.contains(node) || session && node.dataset.quickstartParentSession === session)) { owners.push(node); candidates.delete(node); } // CHANGE: inline settings/profile topics open explicitly instead of stealing their parent's guide.
                } // NEW
            } // NEW
            return owners; // NEW
        } // NEW
        /** Child forms borrow the companion; unavailable children return to the nearest available parent before dismissal. */ // CHANGE
        function contextualGuide() { return resolveContextualView().guide; }
        function resolveContextualView() {
            // Owner selection and guide text share one DOM snapshot until this synchronous render returns.
            const surfaces = document.querySelectorAll(SURFACES);
            let owners, available; // NEW
            do { // NEW
                contextual.context.ownerElement = currentOwner(contextual.context.ownerElement);
                const original = contextual.context.ownerElement; owners = original ? contextualOwners(original, surfaces) : []; available = owners.filter(visible).sort(compareSurfaces).pop(); // NEW
                if (!original || available || !contextual.parents?.length) break; // NEW
                const parent = contextual.parents.pop(); Object.assign(contextual, parent); // NEW
            } while (true); // NEW
            const original = contextual.context.ownerElement, top = activeOwner(surfaces); let owner = available || original, section = contextual.section, context = contextual.context; // CHANGE
            if (!original && top && (!context.projectId || !top.dataset.quickstartProject || context.projectId === top.dataset.quickstartProject)) { // NEW
                const nativeSection = catalog.resolveSurface(top.dataset.quickstartSection || top.dataset.quickstartSurface); // NEW
                if (nativeSection === section || section === 'manage-access' && nativeSection === 'people' || section === 'csa' && nativeSection === 'csa-publication' || section === 'exchange' && nativeSection === 'seed-listing') { owner = top; context = { ...helpContext(top), ...context, ownerElement: top }; } // NEW
            } // NEW
            if (available && available !== original) { // CHANGE: a visible child can outlive its hidden or removed parent without borrowing unrelated surfaces.
                section = catalog.resolveSurface(available.dataset.quickstartForm || available.dataset.quickstartSection || available.dataset.quickstartSurface); context = { ...context, ...helpContext(available) }; // CHANGE
            } // NEW
            context = { ...context, formId: owner?.dataset.quickstartForm || '', tabId: owner?.dataset.quickstartTab || '' }; // NEW
            const guide = resolveLesson(section, owner, context);
            guide.owners = owners; contextual.effective = guide; return { guide, top };
        } // NEW
        function contextualInstruction(guide) { // NEW
            const { section, owner, workflow, saved, context } = guide; // NEW
            if (owner?.isConnected && (workflow === 'plan' && owner.dataset.quickstartSurface === 'plan' || workflow !== 'plan' && workflowGroups(workflow, owner).length)) return fieldInstruction(workflow, owner, saved, context); // NEW
            const groups = catalog.sections[section].groups, index = Math.max(0, groups.findIndex(group => group.id === (saved.groupId || context.tabId))), group = groups[index]; saved.groupId = group.id; // CHANGE
            let nodes = groupTargets(group.targets, owner); // CHANGE
            const rows = nodes.map(node => node.closest('[data-quickstart-row]')).filter(Boolean); // NEW
            if (rows.length) { // NEW
                saved.rows = objectMap(saved.rows); const focused = document.activeElement?.closest('[data-quickstart-row]'); // NEW
                const row = rows.includes(focused) ? focused : rows.find(item => item.dataset.quickstartRow === saved.rows[group.id]) || rows[0]; saved.rows[group.id] = row.dataset.quickstartRow; // NEW
                nodes = nodes.filter(node => !node.closest('[data-quickstart-row]') || row.contains(node)); // NEW: one repeated record owns the related editable fields.
            } // NEW
            const candidates = owner ? group.targets.flatMap(name => [...owner.querySelectorAll('[data-trellis-quickstart="' + name + '"],[data-quickstart-controls~="' + name + '"]')]) : []; // CHANGE
            const hidden = candidates.filter(node => !node.matches(':disabled') && !visible(node)), disabled = candidates.some(node => visible(node) && (node.matches(':disabled') || node.getAttribute('aria-disabled') === 'true')); // NEW
            const disclosures = [...new Set(hidden.flatMap(node => { const parents = []; for (let item = node.parentElement; item && owner.contains(item); item = item.parentElement) if (item.tagName === 'DETAILS' && !item.open) parents.push(item); return parents; }))]; // NEW
            const action = disclosures.length || hidden.length ? () => { groupTargets(group.targets, owner, true); for (const details of disclosures) details.open = true; schedule(); } : null; // NEW: expanding native disclosures is view-only and retains every draft node.
            const diagramContext = (!context.projectId || context.projectId === documentId()) && (!context.pageId || context.pageId === pageId()) && ['garden', 'layout', 'module', 'team', 'tasks', 'roadmap', 'structures', 'orientation', 'view-plantings'].includes(section); // NEW
            const cell = !nodes.length && diagramContext ? model().getCell?.(context.objectId || context.gardenId) : null; // NEW: canvas-only operations retain the existing bound-object highlight without selecting or editing it.
            const recovery = !nodes.length && !cell && !group.explanationOnly ? narration.text(action ? 'useShowFieldsToRevealThisGroup' : disabled ? 'thisControlIsDisabledResolveTheWorkflow' : 'theControlIsNotVisibleYetComplete') : ''; // CHANGE
            return { ...makePrompt(group.text || narration.text(group.message), recovery), nodes, node: nodes[0], cell, action, label: action ? 'Show fields' : null, index, total: groups.length, sequence: true, grouped: true, speechContext: section + ':' + group.id }; // CHANGE
        } // NEW
        function advanceContext(delta, guide) { // NEW
            const { workflow, owner, saved, section, context } = guide; // NEW
            if (owner?.isConnected && (workflow === 'plan' && owner.dataset.quickstartSurface === 'plan' || workflow !== 'plan' && workflowGroups(workflow, owner).length)) advanceField(delta, workflow, owner, saved); // NEW
            else { const groups = catalog.sections[section].groups, index = Math.max(0, groups.findIndex(group => group.id === saved.groupId)); saved.groupId = groups[Math.max(0, Math.min(groups.length - 1, index + delta))].id; stopSpeech(); clearHighlight(); persist(); } // NEW
        } // NEW
        function renderContext(use, guide, top) {
            const { section, saved, owner, context } = guide, definition = catalog.sections[section]; // CHANGE
            guideText(use, 'section-title', 'strong', definition.title);
            const boundGarden = context.gardenId && (!context.projectId || context.projectId === documentId()) ? model().getCell?.(context.gardenId) : null; // CHANGE
            const contextLabel = [context.label || (boundGarden && (attr(boundGarden, 'garden_name') || attr(boundGarden, 'label'))) || (context.gardenId ? 'Selected garden' : context.communityId ? 'Selected community' : ''), context.year].filter(Boolean).join(' · '); // CHANGE
            if (contextLabel) guideText(use, 'section-context', 'div', contextLabel);
            const permitted = sectionAllowed(section, context), changed = owner && ((context.sectionKey && owner.dataset.quickstartSection && context.sectionKey !== owner.dataset.quickstartSection) || ['projectId', 'pageId', 'gardenId', 'year', 'objectId', 'communityId', 'agreementId'].some(field => { const suffix = { projectId: 'Project', pageId: 'Page', gardenId: 'Garden', year: 'Year', objectId: 'Object', communityId: 'Community', agreementId: 'Agreement' }[field]; return owner.dataset['quickstart' + suffix] && context[field] && owner.dataset['quickstart' + suffix] !== String(context[field]); })); // CHANGE: reused Member hub hosts cannot silently switch an open topic's meaning.
            const modal = ui.dialog?.container || top?.closest('[aria-modal="true"]'), obscured = owner?.isConnected && visible(modal) && !modal.contains(owner) && !owner.contains(modal), blocked = owner && !owner.isConnected || changed || obscured; // NEW
            const resolved = introduceMode(owner?.closest('[data-quickstart-surface]') || owner, contextualInstruction(guide)), unavailable = !permitted || blocked; // CHANGE
            const detail = unavailable ? { ...resolved, nodes: [], node: null, cell: null, action: null, text: !permitted ? catalog.recovery.revoked : changed ? catalog.recovery.changed : obscured ? narration.text('finishOrCloseTheOpenDialogThen') : catalog.recovery.closed } : resolved; // CHANGE
            if (guide.workflow === 'plan' && !unavailable) choose(use, 'Planning for', [['self', 'Self-use'], ['sales', 'Sales']], saved.demand || 'self', value => { saved.demand = value; saved.positions.planGroup = 'year-crops'; stopSpeech(); clearHighlight(); persist(); }); // NEW
            const prompt = renderInstruction(use, detail, unavailable); // CHANGE
            const nativeSection = definition.authority || section, ownerSection = catalog.resolveSurface(owner?.dataset.quickstartSection || owner?.dataset.quickstartSurface), owningWorkflow = catalog.sections[ownerSection]?.authority || ownerSection; // NEW
            const alreadyOpen = owningWorkflow === nativeSection || nativeSection === 'manage-access' && owningWorkflow === 'people'; // NEW
            if (permitted && !blocked && !alreadyOpen && ['manage-access', 'manage-community', 'inventory', 'exchange', 'csa'].includes(nativeSection)) { // CHANGE
                const key = nativeSection; // CHANGE
                if (key === 'manage-access') guideButton(use, 'native-controls', context.projectId && context.projectId !== documentId() ? 'Open Garden Projects' : 'Open People & Access', () => context.projectId && context.projectId !== documentId() ? root.TrellisGardenHome.showProjects(ui) : invoke('trellisUsers'));
                else if (key === 'manage-community') guideButton(use, 'native-controls', 'Open Garden Projects', () => root.TrellisGardenHome.showProjects(ui));
                else if (key === 'inventory') guideButton(use, 'native-controls', 'Open inventory', () => root.TrellisInventories.openSeeds({ ui, gardenRef: { diagramId: context.projectId, pageId: context.pageId || '', gardenId: context.gardenId, ownerIdentityId: context.ownerIdentityId } })); // CHANGE
                else guideButton(use, 'native-controls', 'Open The Grand Exchange', () => root.TrellisInventories.openExchange({ ui, seeds: key === 'exchange', publishCsa: key === 'csa', communityId: context.communityId }));
            }
            renderedContextDetail = detail; // CHANGE: measure placement after the entire companion body is reconciled. // CHANGE
            if (contextual.section === 'management') {
                guideButton(use, 'refresh-management', 'Refresh responsibilities', () => { authorityNeedsServices = true; scheduleAuthority(); }); // NEW
                const rows = [...managementRows.values()].flat(), unique = new Map(rows.map(row => [row.section + ':' + row.key, row]));
                for (const row of unique.values()) guideButton(use, 'management:' + row.key, row.label, () => { contextual = { section: row.section, context: { ...row.context }, focusPrompt: true }; stopSpeech(); }); // CHANGE
                if (!unique.size) guideText(use, 'no-management', 'p', 'No management responsibilities are currently confirmed. Existing permissions and native controls remain authoritative.');
            }
            renderLearning(use, guide, detail, unavailable); // CHANGE
            guideButton(use, 'browse-sections', 'Browse help', openBrowser); // CHANGE
            if (contextual.focusPrompt || focusTask) { body.scrollTop = 0; pendingFocus = prompt; contextual.focusPrompt = focusTask = false; } // CHANGE: focus follows reconciliation so a newly created prompt is already mounted.
            if (suspended?.active) guideButton(use, 'resume-journey', 'Resume walkthrough', () => closeContext(true));
            const options = disclosure(use, 'more-options', 'More options'); // CHANGE
            updateSection(options, option => { // NEW
                guideButton(option, 'restart', 'Restart section', () => { visitGeneration++; saved.positions = {}; delete saved.groupId; saved.completed = {}; saved.finished = false; visitedFields = new WeakMap(); pendingAdvance.clear(); stopSpeech(); persist(); }); // CHANGE
                renderNarration(option, detail, 'section:' + identity + ':' + section + ':' + JSON.stringify(context, (key, value) => key === 'ownerElement' ? undefined : value) + ':' + detail.speechContext + ':' + detail.index, unavailable); // CHANGE
            }); // NEW
            if (notice || storageWarning || speechWarning) guideText(use, 'warning', 'p', [notice, storageWarning, speechWarning].filter(Boolean).join(' ')); // CHANGE: native navigation failures remain visible in contextual help.
            renderInstructionNavigation(use, detail, delta => advanceContext(delta, guide), unavailable); // NEW
        }
        /** Only complete, session-bound authority reads may advance a source's notice baseline. */ // NEW
        function acceptManagement(source, rows, complete, confirmationSource = source) { // CHANGE
            if (!complete) return;
            if (source.startsWith('project:') && managementJoin?.identity === identity && managementJoin.path === pathKey(file()?.fileObject?.path)) { managementRows.set(source, rows); return; } // NEW: accepted-account loading must not silently consume a still-finishing invitation's first grant.
            preferences.management ||= {};
            const prior = objectMap(preferences.management[source]);
            const previous = { initialized: prior.initialized === true, keys: Array.isArray(prior.keys) ? prior.keys.filter(key => typeof key === 'string') : [], pending: Array.isArray(prior.pending) ? prior.pending.filter(key => typeof key === 'string') : [] };
            const confirmed = confirmedManagementProjects.get(confirmationSource) === identity ? rows.map(row => row.key) : []; // CHANGE
            const next = catalog.reconcile(previous, rows, true, confirmed);
            managementRows.set(source, rows);
            if (JSON.stringify(previous) !== JSON.stringify(next)) { preferences.management[source] = next; persist(); }
            if (confirmed.length) confirmedManagementProjects.delete(confirmationSource); // CHANGE
        }
        /** Authority reads are coalesced and never run from render or field-input handlers. */ // NEW
        function scheduleAuthority() {
            if (disposed || authorityTimer != null) return; // CHANGE
            authorityTimer = root.setTimeout(() => { authorityTimer = null; void refreshAuthority(); }, 150);
        }
        async function refreshAuthority() {
            if (disposed) return; // NEW
            const token = ++authorityGeneration, scope = identity, project = documentId(), actor = users()?.getCurrentUser?.();
            const current = () => !disposed && token === authorityGeneration && scope === identity && project === documentId() && scope === userKey(); // CHANGE
            const reads = [];
            const readServices = authorityNeedsServices; authorityNeedsServices = false; // NEW
            if (file() && users()?.getManagementSummary) reads.push((async () => {
                try {
                    await root.Trellis?.sharing?.whenDocumentReady?.(); if (!current()) return;
                    const summary = users().getManagementSummary(); if (!summary.complete) return;
                    const confirmationSource = 'project:' + project, source = confirmationSource + (summary.summaryPageId != null ? ':page:' + summary.summaryPageId : ''), rows = []; // CHANGE
                    if (summary.admin) rows.push({ key: 'admin:' + project, section: 'manage-access', label: summary.projectOwner ? 'Project Owner' : 'Project administration', context: { projectId: project } });
                    for (const item of summary.scopes || []) {
                        rows.push({ key: 'access:' + item.key, coveredBy: ['admin:' + project, ...(item.ancestors || []).map(key => 'access:' + key)], selfCreated: item.selfCreated, section: 'manage-access', label: 'Manage access: ' + item.label, context: { projectId: project, pageId: item.pageId, objectId: item.id, label: item.label } }); // CHANGE: retaining scoped access after demotion is not an expansion.
                    }
                    if (!portableIdentity) for (const item of summary.ownedGardens || []) for (const section of ['inventory', 'exchange', 'csa']) rows.push({ key: section + ':' + item.key, selfCreated: item.selfCreated, section, label: catalog.sections[section].title + ': ' + item.label, context: { projectId: project, pageId: item.pageId, gardenId: item.id, label: item.label } }); // CHANGE: portable owner authority uses one stable cross-project source.
                    if (current()) { for (const key of managementRows.keys()) if (key.startsWith(confirmationSource + ':page:') && key !== source) managementRows.delete(key); acceptManagement(source, rows, true, confirmationSource); } // CHANGE
                } catch (_) { /* A failed or partial read preserves confirmed authority and its baseline. */ }
            })());
            if (readServices && portableIdentity && root.trellisGardenCommunities?.list) reads.push((async () => {
                try {
                    const result = await root.trellisGardenCommunities.list({ scope: 'accessible' });
                    if (!current() || result.inactive || result.ok === false || result.errors?.length) return;
                    const rows = (result.communities || []).filter(item => item.canAdminister).map(item => ({ key: 'community:' + item.id, section: 'manage-community', label: 'Community administration: ' + item.name, context: { communityId: item.id, label: item.name } }));
                    acceptManagement('communities', rows, true);
                } catch (_) { /* Unavailable directory authority is unknown, not revoked. */ }
            })());
            if (readServices && portableIdentity && root.trellisInventories?.list) reads.push((async () => {
                try {
                    const result = await root.trellisInventories.list();
                    if (!current() || !Array.isArray(result.authorityProjects) && result.errors?.length) return; // CHANGE: newer summaries report completeness independently for each project.
                    const inventoryRows = (result.inventories || []).map(item => ({ key: 'inventory:' + JSON.stringify([item.diagramId, item.ownerIdentityId]), selfCreated: true, section: 'inventory', label: 'Owner inventory: ' + item.name, context: { projectId: item.diagramId, ownerIdentityId: item.ownerIdentityId, label: item.name } })); // NEW: private inventory belongs to its identity even when no owned garden remains.
                    const rows = [...inventoryRows, ...(result.gardens || []).flatMap(item => [['exchange', item.canTrade], ['csa', item.canManageCsa || item.canPublishCsa]].filter(([, allowed]) => allowed === true).map(([section]) => ({ key: section + ':' + JSON.stringify([item.diagramId, item.pageId || '', item.gardenId]), selfCreated: item.selfCreated, section, label: catalog.sections[section].title + ': ' + item.name, context: { projectId: item.diagramId, pageId: item.pageId, gardenId: item.gardenId, label: item.name } })))]; // CHANGE: trading permission does not stand in for CSA authority.
                    const prefix = 'owner-project:', authorities = result.authorityProjects || [...new Set([...(result.inventories || []), ...(result.gardens || [])].map(item => item.diagramId))].map(diagramId => ({ diagramId, complete: true })); // NEW
                    for (const project of authorities) if (project.complete) acceptManagement(prefix + project.diagramId, rows.filter(row => String(row.context.projectId) === String(project.diagramId)), true); // NEW
                    if (result.catalogComplete !== false) { // NEW: only a complete catalog can confirm that a project was removed.
                        const known = new Set(authorities.map(project => String(project.diagramId)));
                        for (const source of new Set([...managementRows.keys(), ...Object.keys(preferences.management || {})])) if (source.startsWith(prefix) && !known.has(source.slice(prefix.length))) acceptManagement(source, [], true);
                    }
                } catch (_) { /* Native business services remain the sole authority for private operations. */ }
            })());
            await Promise.allSettled(reads);
            if (current()) { schedule(); renderManagementNotice(); }
        }
        /** A notice is an acknowledgement of exact expansions, independent of onboarding and launcher visibility. */ // NEW
        function renderManagementNotice() {
            if (disposed || !preferences) return; // CHANGE
            const pending = new Set(Object.values(preferences.management || {}).flatMap(value => Array.isArray(value?.pending) ? value.pending : []));
            const rows = [...managementRows.values()].flat().filter(row => pending.has(row.key));
            const blocked = rows.length && !active && (ui.dialog || [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some(visible)); // NEW: ordinary module toolbars do not block authority notifications.
            if (!rows.length || blocked) { managementNotice?.remove(); managementNotice = null; return; } // CHANGE
            const key = JSON.stringify(rows.map(row => [row.key, row.label])), parent = active && card?.isConnected ? card : document.body; // CHANGE: renamed areas update an outstanding notice without creating a new expansion.
            if (managementNotice?.isConnected && managementNotice.dataset.noticeKey === key && managementNotice.parentElement === parent) return;
            managementNotice?.remove(); managementNotice = element('section'); managementNotice.className = 'trellis-management-notice trellis-surfaces'; managementNotice.dataset.noticeKey = key; managementNotice.setAttribute('aria-label', 'New management access');
            if (parent === card) { managementNotice.style.position = 'static'; managementNotice.style.marginTop = '8px'; }
            const labels = rows.slice(0, 3).map(row => row.label).join('; ') + (rows.length > 3 ? '; and ' + (rows.length - 3) + ' more responsibilities' : ''); // NEW: large grants stay readable while the guide retains every exact target.
            const message = element('p', 'You can now manage: ' + labels + '.', managementNotice); message.setAttribute('role', 'status'); // CHANGE
            function acknowledge() {
                for (const state of Object.values(preferences.management || {})) if (Array.isArray(state?.pending)) state.pending = state.pending.filter(value => !rows.some(row => row.key === value));
                persist(); renderManagementNotice();
            }
            const showButton = element('button', 'Show me how', managementNotice); showButton.type = 'button'; showButton.className = 'geBtn';
            root.Trellis?.ui?.applyButtonStyle?.(showButton, 'open', { compact: true }); // CHANGE: guidance opens navigation.
            showButton.addEventListener('click', () => { const row = rows[0]; acknowledge(); show({ section: rows.length === 1 ? row.section : 'management', context: row.context }); });
            const dismiss = element('button', 'Dismiss', managementNotice); dismiss.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(dismiss, 'close', { compact: true }); dismiss.addEventListener('click', acknowledge); parent.appendChild(managementNotice);
        }
        function gardens() { return descendants(model(), graph.getDefaultParent()).filter(root.TrellisSpatial.garden); } // NEW
        function currentGarden() { return gardens().find(cell => id(cell) === progress().gardenId) || null; } // NEW
        function progress() { // NEW
            const key = documentId() + ':' + pageId() + ':' + (preferences.journey || 'creator');
            let value = preferences.contexts[key];
            if (!value || typeof value !== 'object' || Array.isArray(value)) value = preferences.contexts[key] = {};
            value.gardenId = String(value.gardenId || '');
            value.year = Number.isInteger(Number(value.year)) && Number(value.year) >= 1900 && Number(value.year) <= 3000 ? Number(value.year) : new Date().getFullYear();
            value.stage ||= preferences.journey === 'invitee' ? 'access' : 'settings';
            for (const field of ['positions', 'skipped', 'viewed', 'successes', 'bindings']) if (!value[field] || typeof value[field] !== 'object' || Array.isArray(value[field])) value[field] = {};
            return value; // NEW: malformed local progress cannot break diagram opening.
        }
        /** Keep independent walkthrough positions and optional choices for every garden/year. */ // NEW
        function switchBinding(gardenId, year) {
            finishDrag(true); // NEW: context switches cannot retain a gesture from the previous garden/year.
            const p = progress(), fields = ['positions', 'skipped', 'viewed', 'successes'];
            p.bindings[p.gardenId + ':' + p.year] = Object.fromEntries(fields.map(key => [key, p[key]]));
            p.gardenId = String(gardenId); p.year = Number(year);
            const saved = p.bindings[p.gardenId + ':' + p.year] || {};
            for (const key of fields) p[key] = saved[key] || {};
            generation++; clearHighlight(); stopSpeech(); focusedDemandLines.clear(); lastPromptKey = ''; resumeStage(); persist(); // CHANGE
        }
        function bindGarden() { // NEW
            const p = progress(), list = gardens();
            if (p.gardenId && list.some(g => id(g) === p.gardenId)) return;
            const candidate = gardenOf(selected(), model()) || (list.length === 1 ? list[0] : null);
            const candidateId = id(candidate), candidateYear = root.TrellisPreferences?.gardenView(ui).getYear(candidate); // CHANGE
            if (candidateId !== p.gardenId) switchBinding(candidateId, candidateYear >= 1900 && candidateYear <= 3000 ? candidateYear : p.year); // CHANGE
        }
        /** Captures are checked again after asynchronous sharing operations and identity changes. */ // NEW
        function capture() {
            const succession = progress().stage === 'manual-succession' ? successionContext() : null;
            const guide = teachingGuide(), plan = guide?.section === 'plan' ? guide.saved : contextual ? sectionProgress({}, 'plan') : progress();
            const tasks = Object.fromEntries(['plan-committed','crops-applied','packages-applied','demand-added','invitation-delivered','community-submitted'].map(action => [action, captureTask(action)]));
            return { tasks, generation, identity, diagramId: documentId(), pageId: pageId(), gardenId: progress().gardenId, year: progress().year, guidanceGeneration,
                planGroup: guide?.section === 'plan' || stage()[0] === 'plan' ? planGroup(plan) : null, demandRoute: plan.demand || 'self', planSession: planSurface()?.dataset.quickstartSession,
                sourcePlantingId: id(succession?.source), successorPlantingId: id(succession?.successor) };
        }
        /** Recheck saved state after a native commit. Picker actions leave the current group selected. */ // CHANGE
        function recordPlanAction(action, token) { // CHANGE
            const task = token?.tasks?.[action];
            const picker = action === 'crops-applied' ? 'crop-picker' : action === 'packages-applied' ? 'package-picker' : null;
            // Native Apply closes the portaled dialog before committing its edits. The capture
            // made when opening it must still belong to the same live planner.
            if (picker && task?.section === 'plan') {
                const guide = consumeTask(task);
                if (!guide || task.action !== action) return;
                const steps = catalog.sections[picker].groups;
                const apply = steps.find(item => item.completion.action === action);
                if (!apply || !applicable(guide, apply)) return;
                const saved = sectionProgress(guide.context, picker);
                saved.completed[picker + ':' + apply.id] = true;
                saved.finished = steps.every(item => saved.completed[picker + ':' + item.id]);
                persist();
                const step = teachingSteps(guide).find(item => item.completion.action === action);
                if (step) earnStep(guide, step);
                schedule();
            } else completeTask(task);
            if (action === 'plan-committed' && active && matchesBinding(token)) schedule(); // CHANGE
        }
        function matchesBinding(token) { // NEW
            const p = progress(); // NEW
            return !!token && token.generation === generation && token.identity === identity && token.diagramId === documentId() && token.pageId === pageId() && token.gardenId === p.gardenId && token.year === p.year; // NEW
        }
        const pathKey = value => String(value || '').replace(/\\/g, '/').toLowerCase(); // NEW
        /** Only the native Join workflow may carry an active walkthrough to a particular project. */ // NEW
        function beginProjectJoin(path, requestId, introducesAccess = true) { // CHANGE
            if (path && requestId) managementJoin = { identity: userKey(), path: pathKey(path), requestId, introducesAccess }; // NEW
            if (!active || preferences.journey !== 'invitee' || stage()[0] !== 'access' || !path || !requestId) return null; // NEW
            const target = pathKey(path); // NEW
            if (joinHandoff?.identity === identity && joinHandoff.path === target && joinHandoff.requestId === requestId) return joinHandoff; // NEW
            reviewing = false; joinHandoff = { identity, path: target, requestId }; // NEW
            schedule(); // NEW
            return joinHandoff; // NEW
        }
        function endProjectJoin(token, success, requestId = token?.requestId) { // CHANGE
            if (managementJoin && managementJoin.identity === userKey() && (!requestId || requestId === managementJoin.requestId) && (!success || managementJoin.path === pathKey(file()?.fileObject?.path))) { // CHANGE: a late failed open cannot finish a different request.
                if (success && managementJoin.introducesAccess) confirmedManagementProjects.set('project:' + documentId(), identity);
                managementJoin = null; scheduleAuthority();
            }
            if (!token || token !== joinHandoff || token.identity !== identity) return; // NEW
            if (success && token.path !== pathKey(file()?.fileObject?.path)) return; // NEW
            joinHandoff = null; schedule(); // NEW
        }
        function record(name, token) { // CHANGE
            if (name === 'people' || name === 'community') completeTask(token?.tasks?.[name === 'people' ? 'invitation-delivered' : 'community-submitted']);
            if (!matchesBinding(token)) return; // CHANGE
            if (!['people', 'community', 'layout'].includes(name)) return; // CHANGE
            progress().successes[name] = true; persist(); schedule();
        }
        function savedPlan(garden) { // NEW
            try { return garden && root.USL?.planningCore?.loadPlanForYear(garden, Number(progress().year)); } catch (_) { return null; }
        }
        /** Native footprint and overlap readers define bed membership; tutorial state never invents a planting. */ // NEW
        function successionContext() { // NEW
            const p = progress(), garden = currentGarden(), cells = garden ? descendants(model(), garden) : [], navigator = graph.__trellisBedSuccessionNavigator; // NEW
            let footprints = []; try { footprints = root.USL?.tiler?.listPlantingFootprints?.(garden, { includeUndatedOccupancy: true }) || []; } catch (_) { /* Loading native geometry leaves the lesson incomplete. */ } // NEW
            const byId = new Map(footprints.map(item => [String(item.groupId), item])); // NEW
            const dated = item => item && /^\d{4}-\d{2}-\d{2}$/.test(item.bedEntryISO) && /^\d{4}-\d{2}-\d{2}$/.test(item.harvestEndISO) && item.bedEntryISO <= item.harvestEndISO; // NEW
            const sources = cells.filter(cell => attr(cell, 'tiler_group') === '1' && !attr(cell, 'derived_mode') && attr(cell, 'allocation_source') === 'year_plan' && attr(cell, 'allocation_year') === String(p.year) && attr(cell, 'allocation_plan_crop_id') && attr(cell, 'annual') === '1' && attr(cell, 'perennial') !== '1' && dated(byId.get(id(cell)))); // CHANGE: a turnover cannot become the allocated source through copied metadata.
            const successorsFor = source => cells.filter(cell => { // NEW
                const first = byId.get(id(source)), next = byId.get(id(cell)); // NEW
                return source && attr(cell, 'tiler_group') === '1' && attr(cell, 'derived_mode') === 'turnover' && attr(cell, 'derived_source_group_id') === id(source) && dated(next) && first.bedId && next.bedId === first.bedId && next.bedEntryISO > first.harvestEndISO && navigator?.sharesPlantingFootprint?.(source, cell) === true; // NEW
            }); // NEW
            const source = sources.find(cell => id(cell) === p.viewed.successionSource) || sources.find(cell => cell === selected()) || sources.find(cell => successorsFor(cell).length) || sources[0] || null; // NEW
            const successors = source ? successorsFor(source) : [], successor = successors.find(cell => id(cell) === p.viewed.successionTarget) || successors[0] || null; // NEW
            const pairKey = JSON.stringify([id(source), id(successor)]), savedCredit = objectMap(objectMap(p.viewed.succession)[pairKey]); // CHANGE
            const credit = { views: Array.isArray(savedCredit.views) ? savedCredit.views : [], occupancy: Array.isArray(savedCredit.occupancy) ? savedCredit.occupancy : [] }; // NEW
            const views = [...new Set([source, successor].filter(Boolean).flatMap(cell => graph.__trellisPlantingGroup?.overlay?.getAvailableViews?.(cell) || ['schedule', 'spacing']))]; // NEW
            return { sources, source, successors, successor, pairKey, credit, views }; // NEW
        } // NEW
        /** Credit only native user actions in the active pair, never help review, rendering or guide navigation. */ // NEW
        function recordPlantingAction(action, token, detail = {}) { // NEW
            if (action === 'overlay-view' && contextual && selected() && id(selected()) === String(detail.plantingId) && matchesBinding(token)) {
                const guide = teachingGuide();
                if (guide?.section === 'planting-overlay' && guide.context.objectId === String(detail.plantingId)) earnStep(guide, teachingSteps(guide).find(step => step.id === 'views'));
            }
            if (disposed || !active || contextual || preferences.journey === 'invitee' || progress().stage !== 'manual-succession' || !matchesBinding(token)) return; // NEW
            const context = successionContext(), { source, successor, pairKey } = context, plantingId = String(detail.plantingId || ''); // NEW
            if (!source || !successor || token.sourcePlantingId !== id(source) || token.successorPlantingId !== id(successor) || ![id(source), id(successor)].includes(plantingId) || id(selected()) !== plantingId) return; // NEW
            if (graph.isEnabled?.() === false || users()?.canEditCell?.(source) === false || users()?.canEditCell?.(successor) === false) return; // NEW
            const credit = { views: Array.isArray(context.credit.views) ? [...context.credit.views] : [], occupancy: Array.isArray(context.credit.occupancy) ? [...context.credit.occupancy] : [] }; // NEW
            if (action === 'overlay-view' && context.views.includes(detail.view)) credit.views = [...new Set([...credit.views, detail.view])]; // NEW
            else if (action === 'occupancy-select') credit.occupancy = [...new Set([...credit.occupancy, plantingId])]; // NEW
            else return; // NEW
            progress().viewed.successionSource = id(source); progress().viewed.successionTarget = id(successor); // NEW
            progress().viewed.succession = { ...objectMap(progress().viewed.succession), [pairKey]: credit }; // CHANGE
            if (successionComplete()) {
                const saved = sectionProgress({}, 'manual-succession');
                for (const step of catalog.sections['manual-succession'].groups) saved.completed['manual-succession:' + step.id] = true;
                saved.finished = true;
            }
            persist(); schedule(); // NEW
        } // NEW
        /** The saved pair and its viewing exercise must both still belong to this garden/year binding. */ // NEW
        function successionComplete() { // NEW
            if (!Object.keys(objectMap(progress().viewed.succession)).length) return false; // NEW: ordinary guidance need not scan native footprints until there is viewing credit to validate.
            const { source, successor, views, credit } = successionContext(); // NEW
            return !!source && !!successor && views.every(view => credit.views?.includes(view)) && [id(source), id(successor)].every(plantingId => credit.occupancy?.includes(plantingId)); // NEW
        } // NEW
        /** Completion derives from committed domain state, never explanation buttons or previews. */ // NEW
        function completions() {
            const garden = currentGarden(), cells = garden ? descendants(model(), garden) : [], p = progress();
            const beds = cells.filter(isBed), plan = savedPlan(garden);
            const plantings = cells.filter(cell => attr(cell, 'tiler_group') === '1' && attr(cell, 'allocation_source') === 'year_plan' && attr(cell, 'allocation_year') === String(p.year) && attr(cell, 'allocation_plan_crop_id'));
            let irrigation = false;
            const api = graph.__trellisIrrigationPlanner;
            try { irrigation = !!(garden && api?.hasConnectedBed?.(garden)); } catch (_) { /* An unavailable planner leaves this optional milestone open. */ } // CHANGE
            const joinStep = preferences.journey === 'invitee' && p.stage === 'access' && currentSurface()?.querySelector('[data-quickstart-join]')?.dataset.quickstartJoin; // NEW
            const values = {
                settings: settingsReady(garden, ui), layout: !!p.successes.layout && beds.some(bed => Number(bed.geometry?.width || bed.getGeometry?.()?.width) > 0 && Number(bed.geometry?.height || bed.getGeometry?.()?.height) > 0),
                irrigation, plan: planReady(plan), allocation: plantings.length > 0, 'manual-succession': successionComplete(), // CHANGE
                people: !!p.successes.people, // CHANGE: only a recorded success belongs to this garden and year.
                community: !!p.successes.community || !!ui.__trellisGardenHome?.communities?.some(group => group.gardens.some(item => item.diagramId === documentId())), // NEW
                access: !!file() && !joinHandoff && (!joinStep || joinStep === 'start') && !!users()?.isLoggedIn?.(), // CHANGE: opening the file precedes verified access during a join.
                orientation: !!p.viewed.orientation, 'view-plan': !!p.viewed['view-plan'], 'view-plantings': !!p.viewed['view-plantings']
            }; // CHANGE
            for (const key of Object.keys(values)) if (catalog.sections[key]) values[key] = values[key] && sectionProgress({}, key).finished; // CHANGE
            return values; // CHANGE
        }
        function settled(key, values) { // NEW
            return !!(values[key] || stages().some(([stageKey, , optional]) => stageKey === key && optional && progress().skipped[key])); // NEW
        }
        function firstUnfinished(values, after = -1) { // NEW
            const list = stages(); // NEW
            return list.slice(after + 1).find(([key]) => !settled(key, values))?.[0] || list.find(([key]) => !settled(key, values))?.[0] || 'finish'; // NEW
        }
        function completeAll(values = completions()) { return firstUnfinished(values) === 'finish'; } // CHANGE
        function resumeStage() { // NEW
            reviewing = false; pendingExit = null; // NEW
            progress().stage = firstUnfinished(completions()); // NEW
        }
        /** Only capture observations made for the active invitee stage and its bound garden/year. */ // NEW
        function observeInviteeStage(key, container, values) { // NEW
            if (!values.access) return; // NEW
            const garden = currentGarden(), p = progress(); // NEW
            const foundGarden = key === 'orientation' && garden && selected() === garden; // NEW
            const openedPlan = key === 'view-plan' && container?.dataset.quickstartSurface === 'plan' && container === planSurface() && savedPlan(garden); // NEW
            if (foundGarden || openedPlan) { values[key] = p.viewed[key] = true; persist(); } // NEW
        }
        const exitStages = { settings: 'settings', irrigation: 'irrigation', plan: 'plan', 'view-plan': 'plan', allocation: 'allocation', community: 'projects', access: 'projects', people: 'share' }; // NEW
        function workflowMatches(container) { // NEW
            const { quickstartGarden: garden, quickstartYear: year } = container?.dataset || {}; // NEW
            return (!garden || garden === progress().gardenId) && (!year || year === String(progress().year)); // NEW
        }
        /** Advance once per committed stage. A native owner retains control until the user exits it. */ // NEW
        function updateStage(container, values) { // NEW
            const p = progress(), kind = container?.dataset.quickstartSurface, key = p.stage; // NEW
            if (pendingExit && !settled(pendingExit.stage, values)) { // CHANGE
                const interrupted = pendingExit.stage; pendingExit = null; selectStage(interrupted); return; // NEW
            }
            if (pendingExit && ((kind && !workflowMatches(container)) || (!kind && !ui.dialog) || (kind && kind !== pendingExit.kind && !['crop-picker', 'package-picker'].includes(kind)))) pendingExit = null; // CHANGE
            if (reviewing || pendingExit) return; // NEW
            if (p.stage === 'finish') { if (!completeAll(values)) selectStage(firstUnfinished(values)); return; } // NEW
            if (!settled(key, values)) return; // NEW
            if (kind && exitStages[key] === kind && workflowMatches(container)) pendingExit = { kind, stage: key }; // CHANGE
            selectStage(firstUnfinished(values, stages().findIndex(([stageKey]) => stageKey === key))); // NEW
        }

        function element(tag, text, parent) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (parent) parent.appendChild(node); return node; } // NEW
        function setText(node, text) { if (node.textContent !== text) node.textContent = text; } // NEW
        function setAttribute(node, name, value) { if (node.getAttribute(name) !== value) node.setAttribute(name, value); } // NEW
        function createButton(parent) { // CHANGE: the mounted control always reads its latest action.
            const node = element('button', null, parent); node.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(node, 'open', { compact: true }); // CHANGE: guide steps navigate existing workflows. // CHANGE
            node.addEventListener('mousedown', event => event.preventDefault()); // NEW: pointer navigation must not trigger a native field's blur-save.
            node.addEventListener('click', () => { // CHANGE
                if (!node.isConnected) return; // NEW
                notice = ''; // CHANGE
                try { // CHANGE
                    const result = buttonActions.get(node)(); // CHANGE
                    if (result?.catch) result.catch(error => { notice = error.message; schedule(); }); // CHANGE
                } catch (error) { notice = error.message; } // CHANGE
                schedule(); // CHANGE
            }); // CHANGE
            return node;
        }
        function updateButton(node, label, action, disabled = false, focusKey = 'button:' + label) { // NEW
            setText(node, label); // NEW
            setAttribute(node, 'data-quickstart-focus', focusKey); // NEW
            if (node.disabled !== disabled) node.disabled = disabled; // NEW
            buttonActions.set(node, action); // NEW
            return node; // NEW
        } // NEW
        /** Reconcile a guide section by key, leaving surviving controls in place whenever their order is unchanged. */ // NEW
        function updateSection(parent, describe) { // NEW
            const previous = sectionChildren.get(parent) || new Map(), current = new Map(); // NEW
            describe((key, create) => { // NEW
                const node = previous.get(key) || create(); // NEW
                current.set(key, node); // NEW
                return node; // NEW
            }); // NEW
            for (const [key, node] of previous) if (!current.has(key)) node.remove(); // NEW
            let next = parent.firstElementChild; // NEW
            for (const node of current.values()) { // NEW
                if (node !== next) parent.insertBefore(node, next); // NEW
                next = node.nextElementSibling; // NEW
            } // NEW
            sectionChildren.set(parent, current); // NEW
        } // NEW
        function guideButton(use, key, label, action, disabled) { // NEW
            return updateButton(use(key, createButton), label, action, disabled); // NEW
        } // NEW
        function guideText(use, key, tag, text, status = false) { // NEW
            const node = use(key, () => { // NEW
                const node = element(tag); // NEW
                if (status) node.setAttribute('role', 'status'); // NEW
                return node; // NEW
            }); // NEW
            setText(node, text); // NEW
            return node; // NEW
        } // NEW
        /** Native disclosures retain session state without blurring fields that save on blur. */ // NEW
        function disclosure(use, key, title) { // NEW
            const node = use(key, () => { // NEW
                const details = element('details'), summary = element('summary', title, details); // NEW
                details.dataset.quickstartDisclosure = key; details.open = disclosures.get(key) === true; // NEW
                summary.dataset.quickstartFocus = key; summary.addEventListener('mousedown', event => event.preventDefault()); // NEW
                details.addEventListener('toggle', () => { if (details.isConnected) disclosures.set(key, details.open); }); // NEW
                element('div', null, details); return details; // NEW
            }); // NEW
            return node.lastElementChild; // NEW
        } // NEW
        /** Pointer help never takes focus away from an edited native draft. Keyboard navigation receives a useful destination. */ // NEW
        function focusGuide(node) { // NEW
            if (!node || !card) return; // NEW
            const focus = document.activeElement, editing = !card.contains(focus) && focus?.matches('input,textarea,select,[contenteditable="true"]'); // NEW
            if (editing) return; // CHANGE
            if (!node.matches('button,summary,input,select,textarea,[tabindex]')) node.tabIndex = -1; // NEW
            node.focus({ preventScroll: true }); // NEW
        } // NEW
        /** Reconciled nodes must be connected before the browser can focus them. */ // NEW
        function restoreGuideFocus() { const node = pendingFocus; pendingFocus = null; focusGuide(node); } // NEW
        /** Browsing borrows the card while the original contextual/journey state continues to track native changes. */ // NEW
        function openBrowser() { // NEW
            const section = contextual ? contextualGuide().section : active && !browserOnly ? progress().stage : null; // NEW
            browser = { section, group: catalog.browserCategories.find(category => category.sections.includes(section))?.key || null, focus: true }; // NEW
            stopSpeech(); clearHighlight(); // CHANGE
        } // NEW
        function returnToTask() { browser = null; focusTask = true; body.scrollTop = 0; } // NEW
        /** One level of categories contains every permitted topic exactly once. Keyed nodes preserve list scroll and keyboard focus. */ // NEW
        function renderBrowser(use) { // NEW
            browser.section = contextual ? contextual.effective?.section || contextual.section : active && !browserOnly ? progress().stage : null; // NEW: current-topic status follows native stage and nested-form changes without moving the browser.
            const back = guideButton(use, 'browser-back', 'Back to current step', returnToTask); back.hidden = browserOnly; // CHANGE
            if (file()) guideButton(use, 'start-full', 'Start / Resume full walkthrough', () => { browserOnly = false; show(); }); // CHANGE // NEW
            guideText(use, 'browser-title', 'strong', 'Browse help'); // NEW
            const list = use('browser-list', () => { const node = element('div'); node.className = 'trellis-quickstart-topics'; node.setAttribute('aria-label', 'Help categories'); return node; }); // NEW
            updateSection(list, useCategory => { // NEW
                for (const category of catalog.browserCategories) { // NEW
                    const entries = category.sections.filter(key => sectionAllowed(key, {})); if (!entries.length) continue; // NEW
                    const group = useCategory(category.key, () => { // NEW
                        const details = element('details'), summary = element('summary', category.title, details); // NEW
                        details.dataset.quickstartCategory = category.key; summary.dataset.quickstartFocus = 'category:' + category.key; // NEW
                        summary.addEventListener('mousedown', event => event.preventDefault()); // NEW
                        summary.addEventListener('click', event => { event.preventDefault(); if (!browser) return; browser.group = browser.group === category.key ? null : category.key; schedule(); }); // NEW
                        element('div', null, details); return details; // NEW
                    }); // NEW
                    group.open = browser.group === category.key; setAttribute(group.firstElementChild, 'aria-expanded', String(group.open)); // NEW
                    updateSection(group.lastElementChild, useTopic => { // NEW
                        for (const key of entries) { // NEW
                            const topic = guideButton(useTopic, key, catalog.sections[key].title, () => { // NEW
                                if (!sectionAllowed(key, {})) return; // NEW
                                const current = browser?.section === key && contextual; returnToTask(); // NEW
                                if (!current) navigateSection(key); // NEW
                            }); // NEW
                            topic.dataset.quickstartTopic = key; setAttribute(topic, 'aria-current', String(browser.section === key)); // NEW
                        } // NEW
                    }); // NEW
                } // NEW
            }); // NEW
            if (browser.focus) { body.scrollTop = 0; pendingFocus = back; browser.focus = false; } // NEW
        } // NEW
        /** Browser layout suppresses field guidance and keeps its return control outside the scrolling topic list. */ // NEW
        function renderBrowserView() { // NEW
            card.classList.toggle('trellis-quickstart-browsing', !!browser); // NEW
            if (!browser) return false; // NEW
            clearHighlight(); stopSpeech(); updateSection(body, renderBrowser); restoreGuideFocus(); // NEW
            if (surface) placeCompanion([]); else clampCard(); return true; // NEW
        } // NEW
        function target(name, parent = document) { return [...parent.querySelectorAll('[' + TARGET + '="' + name + '"]')].find(visible); } // NEW
        function clearHighlight() { // NEW
            for (const node of highlighted) node.classList.remove('trellis-quickstart-target'); highlighted = []; // CHANGE
            cellHighlight?.destroy(); cellHighlight = null; highlightedCell = null;
        }
        function highlight(node, cell) { // NEW
            const nodes = [...new Set((Array.isArray(node) ? node : [node]).filter(item => item && visible(item)))]; // NEW
            if (nodes.length === highlighted.length && nodes.every((item, index) => item === highlighted[index]) && (!cell || cell === highlightedCell && cellHighlight)) return; // CHANGE
            clearHighlight();
            if (nodes.length) { highlighted = nodes; for (const item of nodes) item.classList.add('trellis-quickstart-target'); } // CHANGE
            else if (cell && typeof mxCellHighlight !== 'undefined') {
                const state = graph.view?.getState(cell); highlightedCell = cell;
                if (state) { cellHighlight = new mxCellHighlight(graph, '#2563eb', 4); graph.__trellisOverlayViewport?.highlight(cellHighlight); cellHighlight.highlight(state); }
            }
        }
        function clampCard(position = dragging?.position || (!surface && canvasPlacement) || preferences.position || { x: 16, y: 100 }) { // CHANGE
            if (!card) return; // CHANGE: companion gestures use the same viewport bounds as canvas gestures.
            const width = card.getBoundingClientRect().width || 310, height = card.getBoundingClientRect().height || 180;
            const bounded = { x: Math.max(8, Math.min(position.x, root.innerWidth - width - 8)), y: Math.max(8, Math.min(position.y, root.innerHeight - height - 8)) }; // NEW
            const left = bounded.x + 'px', top = bounded.y + 'px'; // CHANGE
            if (card.style.left !== left) card.style.left = left; // NEW
            if (card.style.top !== top) card.style.top = top; // CHANGE: the shared popup follows direct card movement as well as viewport changes.
            return bounded; // NEW: save viewport coordinates rather than an out-of-bounds pointer position.
        }
        /** Save preferred offsets only for deliberate movement, never for automatic avoidance or resizing. */ // CHANGE
        function savePosition(position) { // CHANGE
            if (surface && ownerFrame) { // CHANGE
                const box = ownerFrame.getBoundingClientRect(); // CHANGE
                preferences.workflowPositions[surface.dataset.quickstartSurface || 'dialog'] = { x: position.x - box.left, y: position.y - box.top }; // CHANGE
            } else { preferences.position = position; canvasPlacement = null; } // CHANGE
            persist(); // CHANGE
        } // CHANGE
        /** End once on every exit path; cancelled gestures restore their starting position without saving. */ // NEW
        function finishDrag(cancelled = false) { // NEW
            if (!dragging) return; // NEW
            const gesture = dragging; dragging = null; gesture.cleanup(); // NEW
            card?.classList.remove('trellis-quickstart-dragging'); // NEW
            if (card) { // CHANGE
                const position = clampCard(cancelled ? gesture.origin : gesture.position); // NEW
                if (!cancelled) savePosition(position); // CHANGE
            } // NEW
            schedule(); // NEW: render any workflow changes deferred during the gesture.
        }
        /** Match native window gestures: start on the handle, then follow the pointer on the document. */ // NEW
        function beginDrag(event) { // NEW
            if (dragging || event.button != null && event.button !== 0 || event.isPrimary === false || event.touches?.length > 1) return; // CHANGE
            const box = card.getBoundingClientRect(), origin = { x: box.left, y: box.top }; // NEW
            const matches = next => event.pointerId == null || next.pointerId === event.pointerId; // NEW
            const move = next => { // NEW
                if (!dragging || !matches(next)) return; // NEW
                dragging.position = clampCard({ x: origin.x + mxEvent.getClientX(next) - dragging.x, y: origin.y + mxEvent.getClientY(next) - dragging.y }); mxEvent.consume(next); // NEW
            }; // NEW
            const end = next => { if (matches(next)) { move(next); finishDrag(); mxEvent.consume(next); } }; // NEW
            const cancel = () => finishDrag(true); // NEW
            dragging = { x: mxEvent.getClientX(event), y: mxEvent.getClientY(event), origin, position: origin, cleanup() { // NEW
                mxEvent.removeGestureListeners(document, null, move, end); // NEW
                root.removeEventListener('blur', cancel); // CHANGE: Escape is handled before workflow window-capture listeners.
                document.removeEventListener('pointercancel', cancel, true); document.removeEventListener('touchcancel', cancel, true); // NEW
            } }; // NEW
            mxEvent.addGestureListeners(document, null, move, end); // NEW
            root.addEventListener('blur', cancel); // CHANGE
            document.addEventListener('pointercancel', cancel, true); document.addEventListener('touchcancel', cancel, true); // NEW
            card.classList.add('trellis-quickstart-dragging'); dragHandle.focus({ preventScroll: true }); mxEvent.consume(event); // NEW
        }
        /** Same 18px move button and icon as module handles, with no graph-cell movement semantics. */ // NEW
        function createDragHandle(header) { // NEW
            const handle = element('button', null, header);
            handle.dataset.trellisButtonException = 'drag-handle'; // CHANGE: preserve the documented drag-handle control geometry.
            handle.type = 'button'; handle.dataset.trellisQuickstartDragHandle = '1'; // CHANGE
            handle.setAttribute('aria-label', 'Move Quickstart'); handle.title = 'Drag to move Quickstart; use arrow keys to move the card'; // NEW
            if (typeof Editor !== 'undefined' && Editor.moveImage) { // NEW
                const icon = element('img', null, handle); icon.src = Editor.moveImage; icon.alt = ''; icon.setAttribute('aria-hidden', 'true'); // NEW
            } else handle.textContent = '+'; // NEW: match the module handle fallback.
            mxEvent.addGestureListeners(handle, beginDrag); // NEW
            handle.addEventListener('keydown', event => { // NEW
                if (dragging || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return; // CHANGE
                const box = card.getBoundingClientRect(); // NEW
                savePosition(clampCard({ x: box.left + (event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0), y: box.top + (event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0) })); // CHANGE
                mxEvent.consume(event); schedule(); // CHANGE
            }); // NEW
            return handle; // NEW
        }
        /** Compare stacking contexts, rather than treating a high local picker layer as a global modal. */ // CHANGE
        function stackingPath(node) { // CHANGE
            const path = []; // CHANGE
            for (let item = node; item && item !== document.body; item = item.parentElement) { // CHANGE
                const style = root.getComputedStyle(item), z = Number.parseInt(style.zIndex, 10); // CHANGE
                if (Number.isFinite(z) || style.transform && style.transform !== 'none' || style.isolation === 'isolate') path.unshift({ node: item, z: Number.isFinite(z) ? z : 0 }); // CHANGE
            } // CHANGE
            return path; // CHANGE
        } // CHANGE
        function compareSurfaces(a, b) { // CHANGE
            if (a.contains(b)) return -1; if (b.contains(a)) return 1; // CHANGE
            const left = stackingPath(a), right = stackingPath(b); let index = 0; // CHANGE
            while (left[index] && right[index] && left[index].node === right[index].node) index++; // CHANGE
            const x = left[index], y = right[index]; // CHANGE
            if ((x?.z || 0) !== (y?.z || 0)) return (x?.z || 0) - (y?.z || 0); // CHANGE
            return ((x?.node || a).compareDocumentPosition(y?.node || b) & 4) ? -1 : 1; // CHANGE
        } // CHANGE
        /** The highest visible tagged workflow or native modal owns both guidance and companion interaction. */ // CHANGE
        function activeOwner(surfaces = document.querySelectorAll(SURFACES)) {
            // A dynamic dashboard without a current topic is transparent to the active workflow.
            const candidates = [...surfaces].filter(node =>
                !node.matches('button[data-quickstart-surface="irrigation"]') &&
                node.dataset.quickstartInline !== '1' && visible(node) &&
                (node.dataset.quickstartSurface || node.dataset.quickstartSection || node.dataset.quickstartForm ||
                    node.dataset.quickstartRegistered && catalog.resolveRegistration(node)?.section));
            const explicit = contextual?.context.ownerElement; if (visible(explicit) && !candidates.includes(explicit)) candidates.push(explicit); // NEW: explicit header integrations also own their companion without requiring a marker.
            const modal = ui.dialog?.container; if (visible(modal) && !candidates.includes(modal)) candidates.push(modal); // CHANGE
            const nativeModal = [...document.querySelectorAll('dialog[open]')].filter(visible).at(-1);
            const eligible = nativeModal ? candidates.filter(owner => nativeModal.contains(owner)) : candidates;
            return eligible.sort(compareSurfaces).pop() || null;
        } // CHANGE
        function frameFor(owner) { // CHANGE
            const modal = ui.dialog?.container, nested = owner?.closest('dialog[open],[role="dialog"]'); // CHANGE
            return nested || (modal?.contains(owner) ? modal : owner); // CHANGE
        } // CHANGE
        /** A portal escapes transformed/clipped dialog content without changing the dialog's layout. */ // CHANGE
        function moveCard(owner) { // CHANGE
            const frame = frameFor(owner); // CHANGE
            if (surface !== owner || ownerFrame !== frame) { // CHANGE
                finishDrag(true); surface = owner; ownerFrame = frame; canvasPlacement = null; placementTarget = null; placementKey = ''; // CHANGE
                if (card.style.maxHeight) card.style.maxHeight = '';
                sizeObserver?.disconnect(); sizeObserver?.observe(card); if (frame) sizeObserver?.observe(frame); // CHANGE
            } // CHANGE
            const layer = owner && stackingPath(owner)[0]; // CHANGE
            const zIndex = layer ? String(Math.max(GRAPH_OVERLAY_Z.CONTROL, layer.z)) : ''; // CHANGE
            if (card.style.zIndex !== zIndex) card.style.zIndex = zIndex; // NEW
            const modal = owner?.closest('dialog[open]');
            if (modal) {
                if (card.parentElement !== modal) modal.append(card);
                cardAnchor = null;
            } else {
                if (card.parentElement !== document.body) document.body.append(card);
                let anchor = layer?.node; while (anchor?.parentElement && anchor.parentElement !== document.body) anchor = anchor.parentElement; // CHANGE
                if (anchor && (anchor !== cardAnchor || !(anchor.compareDocumentPosition(card) & root.Node.DOCUMENT_POSITION_FOLLOWING))) anchor.after(card); // CHANGE: keep the owner below the companion without detaching it on incidental sibling changes.
                cardAnchor = anchor; // NEW
            }
            if (!owner) clampCard(); // CHANGE
        } // CHANGE
        /** Focus traps may include only the companion owned by their workflow or enclosing dialog. */ // CHANGE
        function getCompanion(owner) { // CHANGE
            const top = activeOwner(); // NEW
            return card?.isConnected && surface && (top === surface || contextual && top?.contains(surface)) && owner && (owner === surface || owner.contains(surface)) ? card : null; // CHANGE
        } // CHANGE
        /** Relative preferred positions survive recentering; avoidance is temporary and never persisted. */ // CHANGE
        function placeCompanion(nodes) { // CHANGE
            if (!surface || !ownerFrame || dragging) return; // CHANGE
            const frame = ownerFrame.getBoundingClientRect(), box = card.getBoundingClientRect();
            const account = surface.matches('.trellis-account-panel') && surface.getBoundingClientRect();
            const width = box.width || Math.min(310, root.innerWidth - 16);
            let height = box.height || 180;
            if (account) {
                // Home and the library use a fixed menu inside a larger dialog. If neither side
                // fits, scroll the help body in the taller gap while keeping its header accessible.
                const beside = Math.max(account.left, root.innerWidth - account.right);
                const available = Math.floor(Math.max(account.top, root.innerHeight - account.bottom) - 16);
                const fixedHeight = card.offsetHeight - body.offsetHeight;
                const limit = beside < width + 16 && available > fixedHeight ? available + 'px' : '';
                if (card.style.maxHeight !== limit) {
                    card.style.maxHeight = limit;
                    height = card.getBoundingClientRect().height || height;
                }
            }
            const bound = point => ({ x: Math.max(8, Math.min(point.x, root.innerWidth - width - 8)), y: Math.max(8, Math.min(point.y, root.innerHeight - height - 8)) }); // CHANGE
            const saved = preferences.workflowPositions[surface.dataset.quickstartSurface || 'dialog']; // CHANGE
            const valid = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y); // CHANGE
            const right = { x: frame.right + 12, y: frame.top }, left = { x: frame.left - width - 12, y: frame.top }; // CHANGE
            const fits = point => point.x >= 8 && point.x + width <= root.innerWidth - 8; // CHANGE
            const sides = [right, left].filter(fits); // CHANGE
            const corners = [{ x: root.innerWidth - width - 8, y: 8 }, { x: 8, y: 8 }, { x: root.innerWidth - width - 8, y: root.innerHeight - height - 8 }, { x: 8, y: root.innerHeight - height - 8 }]; // CHANGE
            const planner = surface.dataset.quickstartSurface === 'plan'; // NEW
            const candidates = [...sides, ...corners].map(bound), preferred = valid ? bound({ x: frame.left + saved.x, y: frame.top + saved.y }) : planner ? bound({ x: 16, y: root.innerHeight - height - 16 }) : candidates[0]; // CHANGE
            const targetBoxes = account ? [account] : (Array.isArray(nodes) ? nodes : [nodes]).filter(Boolean).map(node => node.getBoundingClientRect());
            // Settings can open on Garden while the next control is on Project.
            // Keep navigation and dialog actions reachable during both steps.
            if (surface.dataset.quickstartSurface === 'settings') {
                for (const control of surface.querySelectorAll('[role="tablist"], .trellis-settings-footer button')) {
                    targetBoxes.push(control.getBoundingClientRect());
                }
            }
            if (surface.dataset.quickstartSurface === 'irrigation') {
                const bar = document.querySelector('.trellis-garden-dashboard-toolbar-panel');
                if (visible(bar)) targetBoxes.push(bar.getBoundingClientRect());
            }
            const area = (point, rect, gap = 0) => rect ? Math.max(0, Math.min(point.x + width, rect.right + gap) - Math.max(point.x, rect.left - gap)) * Math.max(0, Math.min(point.y + height, rect.bottom + gap) - Math.max(point.y, rect.top - gap)) : 0; // CHANGE
            const targetArea = point => targetBoxes.reduce((sum, rect) => sum + (rect.width > 0 && rect.height > 0 ? area(point, rect, 8) : 0), 0); // CHANGE
            if ((valid || planner || sides.length) && !targetArea(preferred)) { clampCard(preferred); return; } // CHANGE
            candidates.unshift(preferred); candidates.sort((a, b) => targetArea(a) - targetArea(b) || area(a, frame) - area(b, frame)); // CHANGE
            clampCard(candidates[0]); // CHANGE
        } // CHANGE
        /** Prefer a free viewport corner when the floating card would cover its target control. */ // NEW
        function avoidTarget(node, key) { // NEW
            if (surface || !card || dragging) return; // NEW
            if (node === placementTarget && key === placementKey) return; // NEW: ordinary refreshes respect a manual drop.
            placementTarget = node; placementKey = key; canvasPlacement = null; clampCard(); if (!node) return; // CHANGE: a new target starts from the saved preference rather than a previous temporary avoidance.
            const box = card.getBoundingClientRect(), targetBox = node.getBoundingClientRect();
            const overlaps = (x, y) => x < targetBox.right + 8 && x + box.width > targetBox.left - 8 && y < targetBox.bottom + 8 && y + box.height > targetBox.top - 8;
            if (!overlaps(box.left, box.top)) return;
            const right = Math.max(8, root.innerWidth - box.width - 16), bottom = Math.max(8, root.innerHeight - box.height - 16);
            for (const [x, y] of [[right, 100], [16, bottom], [right, bottom], [16, 100]]) {
                if (y + box.height <= root.innerHeight && !overlaps(x, y)) { canvasPlacement = clampCard({ x, y }); return; } // CHANGE: automatic avoidance must not overwrite preferred canvas coordinates.
            }
        }
        function ensureCard() { // NEW
            if (card?.isConnected) return;
            finishDrag(true); // NEW: external removal must not leave document listeners pointing at a detached card.
            surface = cardAnchor = null; card = element('section'); card.className = 'trellis-quickstart-card'; card.style.position = 'fixed'; card.style.width = '310px'; card.setAttribute('aria-label', 'Trellis Quickstart'); // CHANGE
            card.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
            for (const event of ['mousedown', 'click', 'dblclick']) card.addEventListener(event, event => event.stopPropagation()); // NEW
            const header = element('header', null, card); dragHandle = createDragHandle(header); element('strong', 'Quickstart', header); // NEW
            header.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
            collapseButton = updateButton(createButton(header), 'Collapse', () => { preferences.collapsed = !preferences.collapsed; clearHighlight(); stopSpeech(); persist(); }); // CHANGE
            collapseButton.setAttribute('aria-controls', 'trellis-quickstart-body'); // NEW
            const closeButton = updateButton(createButton(header), 'Close', dismissGuide); root.Trellis?.ui?.applyButtonStyle?.(closeButton, 'close', { compact: true }); // CHANGE: closing guidance uses a red outline. // CHANGE
            body = element('div', null, card); body.id = 'trellis-quickstart-body'; body.className = 'trellis-quickstart-body'; document.body.appendChild(card); sizeObserver?.observe(card); // CHANGE
            body.dataset.trellisSurface = 'entry'; // NEW: shared surface hierarchy.
            clampCard();
        }
        /** Cancel this guide's shared playback and invalidate late completion/error callbacks. */ // CHANGE
        function stopSpeech() { // NEW
            utterance = null; speechKey = ''; root.TrellisNarration.stop(tip?.root || card); // CHANGE
        } // NEW
        /** Render and play the same complete sentences. Introductions and recovery use reusable clips. */ // CHANGE
        function makePrompt(...parts) { // NEW
            const sentences = parts.filter(Boolean).map(part => part.trim()); // NEW
            return { text: sentences.join(' '), sentences }; // NEW
        }
        /** One playback request owns the whole prompt, including any introduction or recovery sentence. */ // CHANGE
        function narrate(detail, key) { // CHANGE
            if (!preferences.readAloud || (tip ? !tip.state.expanded : preferences.collapsed) || paused || browser || document.hidden || !(active || offering) || key === speechKey) return;
            stopSpeech(); speechKey = key; // CHANGE
            const sentences = detail.sentences || [detail.text]; // NEW
            const request = {}; utterance = request; let index = 0; // CHANGE
            function fail() { // NEW
                if (utterance !== request) return; // NEW
                utterance = null; speechWarning = 'Read aloud is unavailable on this device. You can continue with the written instructions.'; schedule(); // CHANGE
            }
            function playNext() { // NEW
                if (utterance !== request) return; // NEW
                if (index === sentences.length) { utterance = null; return; }
                try { root.TrellisNarration.play({ owner: tip?.root || card, text: sentences[index++], onEnd: playNext, onError: fail }); } // CHANGE
                catch (_) { fail(); } // CHANGE
            }
            playNext(); // NEW
        } // CHANGE
        function selectStage(key, review = false) { // CHANGE
            finishDrag(true); clearHighlight(); stopSpeech(); guidanceGeneration++; // CHANGE
            reviewing = review; progress().stage = key; lastPromptKey = ''; notice = ''; persist(); schedule(); // CHANGE
        }
        function advanceField(delta, key = stage()[0], container = currentSurface(), p = progress()) { // CHANGE
            clearHighlight(); stopSpeech(); guidanceGeneration++; // NEW
            if (key === 'plan') p.positions.planGroup = PLAN_GROUPS[Math.max(0, Math.min(PLAN_GROUPS.length - 1, PLAN_GROUPS.indexOf(planGroup(p)) + delta))]; // NEW
            else { // CHANGE
                const scope = guidedForm(key, container) || container; // NEW
                const steps = workflowGroups(key, scope); // CHANGE
                if (steps.length) { // NEW
                    const index = Math.max(0, Math.min(steps.length - 1, fieldIndex(key, scope, steps, p) + delta)); // NEW
                    p.positions[(scope?.dataset.quickstartForm || key) + 'Group'] = steps[index][0]; // CHANGE
                }
            }
            persist(); // NEW
        } // CHANGE
        /** Keep stable native selects and option nodes so Chromium can retain an open menu. */ // NEW
        function choose(use, label, values, value, change) { // CHANGE
            const key = 'select:' + label; // NEW
            const wrapper = use(key, () => { // NEW
                const wrapper = element('label', label + ' '), input = element('select', null, wrapper); // CHANGE
                input.setAttribute('aria-label', label); input.dataset.quickstartFocus = key; // CHANGE
                input.addEventListener('change', () => { // CHANGE
                    if (!input.isConnected) return; // NEW
                    finishDrag(true); selectActions.get(input)(input.value); persist(); schedule(); // CHANGE
                }); // CHANGE
                return wrapper; // NEW
            }); // NEW
            const input = wrapper.querySelector('select');
            selectActions.set(input, change); // NEW
            const options = input.options; // NEW
            const changed = options.length !== values.length || values.some(([key, text], index) => options[index].value !== key || options[index].textContent !== text);
            if (changed) {
                input.replaceChildren(...values.map(([key, text]) => { // NEW
                    const option = element('option', text); option.value = key; return option; // CHANGE
                })); // NEW
            } // NEW
            const rebound = input.value !== String(value);
            if (rebound) input.value = String(value);
            if (label === 'Garden' && (changed || rebound)) root.TrellisGardenPicker?.enhance(input, { label });
        } // CHANGE
        async function openProjects(highlightName) { // NEW
            if (!root.TrellisGardenHome) { notice = 'Garden Projects is still loading. Use Open, or retry this step after the garden tools finish loading.'; return; }
            if (highlightName === 'community-sharing' && root.Trellis?.sharing?.ensureManaged) { // NEW: preparing transport does not require inviting a user or pairing a device.
                const token = capture(), managed = await root.Trellis.sharing.ensureManaged();
                if (token.generation !== generation || token.identity !== identity || token.diagramId !== documentId()) return;
                if (!managed || managed.ok === false) { notice = managed?.reason || 'Sharing preparation was cancelled. Retry when ready, or skip community sharing for now.'; schedule(); return; }
            }
            root.TrellisGardenHome.showProjects(ui, { highlight: highlightName, diagramId: documentId() });
        }
        function invoke(actionName) { // NEW
            const action = ui.actions?.get(actionName);
            if (!action || action.isEnabled && !action.isEnabled()) { notice = 'This command is unavailable. Check your project access and finish any open workflow, then retry.'; return; }
            return action.funct();
        }
        function currentSurface() { // NEW
            const owner = activeOwner(); return owner?.closest('[data-quickstart-surface]') || null; // CHANGE: nested Settings topics and native forms retain their enclosing workflow.
        }
        /** Return an explicit prerequisite rather than waiting for an absent contextual toolbar. */ // NEW
        function prerequisite(key) {
            const garden = currentGarden(), list = gardens();
            if (!garden) return { text: list.length ? narration.text("chooseTheGardenYouWantToUse") : narration.text("createAGardenFirstUseTheHighlighted"), node: target('create-garden'), action: () => openProjects('create-project'), label: 'Open Garden Projects' }; // CHANGE: shared narration catalog.
            if (selected() !== garden && ['settings', 'layout', 'irrigation'].includes(key)) return { text: narration.text("selectYourGardenToShowItsLayout"), cell: garden, action: () => { graph.__trellisModules?.clusters?.revealCell(garden); graph.scrollCellToVisible?.(garden); }, label: 'Show garden' }; // CHANGE: shared narration catalog.
            if (key !== 'settings' && !settingsReady(garden, ui)) return { text: narration.text("finishGardenSettingsFirstThenReturnTo"), node: target('settings'), action: () => selectStage('settings'), label: 'Guide Garden Settings' }; // CHANGE: shared narration catalog.
            if (graph.isCellCollapsed?.(garden) || garden.isCollapsed?.()) return { text: narration.text("expandThisGardenModuleToRevealIts"), cell: garden, action: () => graph.foldCells?.(false, false, [garden]), label: 'Expand garden' }; // CHANGE: shared narration catalog.
            const mode = root.Trellis?.interactionModes?.getActive?.();
            if (mode && (key === 'layout' || key === 'settings')) return { text: narration.text("closeTheActiveModeToShowThe"), node: target('mode-close'), action: () => root.Trellis.interactionModes.closeActive('quickstart'), label: 'Close active mode' }; // CHANGE: shared narration catalog.
            if (graph.isEnabled && !graph.isEnabled()) return { text: narration.text("thisDiagramIsReadOnlyAskIts"), action: () => { preferences.journey = 'invitee'; bindGarden(); persist(); }, label: 'Use invitee guide' }; // CHANGE: shared narration catalog.
            if (users()?.canEditCell && !users().canEditCell(garden)) return { text: narration.text("youDoNotHavePermissionToEdit"), action: () => { preferences.journey = 'invitee'; bindGarden(); persist(); }, label: 'Use invitee guide' }; // CHANGE: shared narration catalog.
            return null;
        }
        const fields = { // NEW: these sequences describe existing controls, without writing their values.
            plan: [ // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-year'], ['plan-add-crops'], // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-variety'], ['plan-method'], ['plan-harvest-source'], // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-harvest-start'], ['plan-harvest-end'], // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-demand'], ['plan-demand-add'], // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-demand-crop'], ['plan-demand-qty'], ['plan-demand-unit'], // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-demand-frequency'], ['plan-demand-from'], ['plan-demand-to'], // CHANGE: preserve only legacy field IDs for position migration.
                ['plan-review'], ['plan-save'] // CHANGE: preserve only legacy field IDs for position migration.
            ], // CHANGE: preserve only legacy field IDs for position migration.
            irrigation: [ // CHANGE
                ['irrigation-source', 'irrigation-source'], ['irrigation-bed', 'irrigation-bed'], ['irrigation-connect', 'irrigation-connect'] // CHANGE
            ]
        };
        /** A native form owns its field groups while its enclosing workflow keeps the companion. */ // NEW
        function guidedForm(key, container) { // NEW
            if (!container) return null; // NEW
            const allowed = { irrigation: ['source-create', 'source-edit', 'bed-setup'], people: ['share-invite'], community: ['community-create', 'community-admit'], access: ['join-request', 'join-waiting'] }; // NEW
            return [container, ...container.querySelectorAll('[data-quickstart-form]')].find(node => visible(node) && allowed[key]?.includes(node.dataset.quickstartForm)) || null; // NEW
        }
        /** Semantic groups keep related controls together and survive changes in optional fields. */ // NEW
        function workflowGroups(key, container) { // CHANGE: one catalog serves journeys and contextual forms.
            const form = container?.dataset.quickstartForm, groups = (catalog.workflows[form] || catalog.workflows[key] || []).filter(([id]) => id !== 'settings-source' || container?.querySelector('[data-trellis-quickstart="settings-source"]')); // CHANGE
            const corrections = form === 'bed-setup' ? container.__trellisQuickstartView?.getRequiredFields() || [] : []; // CHANGE
            return corrections.length ? [...groups, ['bed-repairs', ...corrections]] : groups; // CHANGE
        } // CHANGE
        /** Translate old field positions once and retain a stable group for each native form. */ // CHANGE
        function fieldIndex(key, container, steps, p = progress()) { // CHANGE
            const positions = p.positions, positionKey = (container?.dataset.quickstartForm || key) + 'Group'; // CHANGE
            const saved = steps.findIndex(([group]) => group === positions[positionKey]); // CHANGE
            if (saved >= 0) return saved; // CHANGE
            let migrated = positions[positionKey] ? steps.length - 1 : 0; // NEW
            if (!positions[positionKey] && !container?.dataset.quickstartForm) { // NEW
                const index = Math.max(0, Number(positions[key]) || 0); // CHANGE
                const legacyControls = { settings: ['settings-source', 'settings-name', 'settings-city', 'settings-units', 'settings-bed-width', 'settings-bed-length', 'settings-save'], allocation: ['allocation-week', 'allocation-crop', 'allocation-bed', 'allocation-defaults', 'allocation-preview', 'allocation-create'], irrigation: ['irrigation-source', 'irrigation-bed', 'irrigation-connect'] }[key] || []; // CHANGE
                if (key === 'settings' && !container?.querySelector('[' + TARGET + '="settings-source"]')) legacyControls.shift(); // CHANGE
                migrated = Math.max(0, steps.findIndex(([, ...controls]) => controls.includes(legacyControls[Math.min(index, legacyControls.length - 1)]))); // CHANGE
            }
            positions[positionKey] = steps[migrated][0]; persist(); return migrated; // CHANGE
        }
        /** Prefer workflow-owned semantic targets, then the Year Planner's existing field identities. */ // NEW
        function fieldTarget(name, container) {
            const direct = target(name, container);
            if (direct) return name === 'plan-demand-self' || name === 'plan-demand-sales' ? direct.querySelector('.yp-strip-header') || direct : direct;
            const basics = { 'plan-variety': 'varietyId', 'plan-method': 'method', 'plan-harvest-source': 'harvestWindowSource', 'plan-harvest-start': 'harvestStart', 'plan-harvest-end': 'harvestEnd', 'plan-sales-name': 'label', 'plan-sales-type': 'type' };
            let selector = basics[name] ? '[data-year-plan-field="' + basics[name] + '"]' : '';
            const match = /^plan-demand-(crop|qty|unit|frequency|from|to)-(self|sales)$/.exec(name);
            if (match) selector = '[data-year-plan-field="' + (match[1] === 'crop' ? 'cropId' : match[1]) + '"][' + (match[2] === 'self' ? 'data-year-plan-self-line-id' : 'data-year-plan-demand-line-id') + ']';
            return selector ? [...container.querySelectorAll(selector)].find(visible) : null;
        }
        /** Repeated native fields may share a semantic group; the owning scope bounds every lookup. */ // NEW
        function groupTargets(names, container, reveal = false) { // NEW
            if (!container) return []; // NEW
            if (reveal) container.__trellisQuickstartView?.revealTargets?.(names); // NEW: native tab owners reveal retained controls without committing drafts.
            const settingsField = container.matches('.trellis-settings-dialog') ? names.map(name => container.querySelector('[' + TARGET + '="' + name + '"]')).find(node => node?.closest('[role=tabpanel]')) : null; // CHANGE
            if (reveal && settingsField?.closest('[role=tabpanel]').hidden) container.dispatchEvent(new root.CustomEvent('trellisSettingsReveal', { detail: { target: settingsField } })); // NEW: reveal the owning tab without remounting its draft.
            return [...new Set(names.flatMap(name => { // NEW
                const direct = fieldTarget(name, container), selector = '[data-quickstart-controls~="' + name + '"]', aliases = [...(container.matches?.(selector) ? [container] : []), ...container.querySelectorAll(selector)]; // CHANGE
                return [direct, ...aliases].filter(node => node && visible(node) && !node.matches(':disabled') && node.getAttribute('aria-disabled') !== 'true'); // CHANGE
            }))]; // NEW
        } // NEW
        /** One instruction body handles native groups from either entrance into Quickstart. */ // NEW
        function renderInstruction(use, detail, unavailable = false) { // CHANGE
            const prompt = guideText(use, 'prompt', 'p', detail.text, true); prompt.setAttribute('aria-live', 'polite'); // NEW
            if (detail.action && !unavailable) guideButton(use, 'instruction:' + detail.label, detail.label, detail.action); // NEW
            return prompt; // CHANGE: navigation is rendered last so it remains reachable below supplementary controls.
        } // NEW
        /** A sticky footer keeps step navigation in view when supplementary guidance scrolls. */ // NEW
        function renderInstructionNavigation(use, detail, advance, unavailable = false) { // NEW
            if (detail.sequence) { // NEW
                const footer = use('instruction-navigation', () => { const node = element('nav'); node.className = 'trellis-quickstart-navigation'; node.setAttribute('aria-label', 'Instruction steps'); return node; }); // NEW
                updateSection(footer, navigation => { // NEW
                    guideText(navigation, 'step-count', 'div', (detail.grouped ? 'Step ' : 'Field ') + (detail.index + 1) + ' of ' + detail.total); // CHANGE
                    guideButton(navigation, 'back-field', 'Back', () => advance(-1), detail.index === 0 || unavailable); // CHANGE
                    const explanation = lesson?.step.completion.kind === 'explanation' && lesson.detail === detail;
                    const last = detail.index === detail.total - 1;
                    guideButton(navigation, 'next-field', last && explanation ? 'Done' : 'Next', () => {
                        if (explanation) {
                            earnStep(lesson.guide, lesson.step, false);
                            const saved = learningProgress(lesson.guide);
                            if (teachingSteps(lesson.guide).filter(step => applicable(lesson.guide, step)).every(step => saved.completed[stepKey(lesson.guide, step)])) {
                                finishLesson(lesson.guide, saved); persist();
                            }
                        }
                        if (!last) advance(1);
                    }, unavailable || last && !explanation);
                }); // NEW
            } // NEW
        } // NEW
        /** Highlighting, scrolling and placement always see the complete related-field group. */ // NEW
        function presentInstruction(detail, key) { // NEW
            highlight(detail.nodes || detail.node, detail.cell); // NEW
            if (detail.node && key !== lastPromptKey) { detail.node.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); lastPromptKey = key; } // NEW
            if (surface) placeCompanion(detail.nodes || detail.node); else { clampCard(); avoidTarget(detail.node, key); } // NEW
        } // NEW
        function renderNarration(use, detail, key, unavailable = false) { // NEW
            const speech = use('speech-toggle', createSpeechToggle); speech.firstElementChild.checked = !!preferences.readAloud; // NEW
            if (unavailable) { stopSpeech(); return; } // NEW
            if (preferences.readAloud) guideButton(use, 'read-again', 'Read again', () => { speechWarning = ''; stopSpeech(); narrate(detail, key); }); // NEW
            narrate(detail, key); // NEW
            if (speechWarning) guideText(use, 'speech-warning', 'p', speechWarning, true); // NEW
        } // NEW

        /** Locate the main planner even while its nested picker owns the companion. */ // NEW
        function planSurface(binding = guidanceBinding()) { // NEW
            return [...document.querySelectorAll('[data-quickstart-surface="plan"]')].find(node => node.dataset.quickstartGarden === binding.gardenId && node.dataset.quickstartYear === String(binding.year)); // NEW
        } // NEW
        /** Translate legacy field positions once; subsequent progress uses stable group identifiers. */ // NEW
        function planGroup(p = progress()) { // NEW
            if (PLAN_GROUPS.includes(p.positions.planGroup)) return p.positions.planGroup; // NEW
            let legacy = fields.plan; // NEW
            if (p.demand === 'sales') { const at = legacy.findIndex(step => step[0] === 'plan-demand-add'); legacy = [...legacy.slice(0, at), ['plan-sales-channel'], ['plan-sales-name'], ['plan-sales-type'], ...legacy.slice(at)]; } // NEW
            const field = legacy[Math.max(0, Math.min(legacy.length - 1, Number(p.positions.plan) || 0))]?.[0] || 'plan-year'; // NEW
            p.positions.planGroup = ['plan-year', 'plan-add-crops'].includes(field) ? 'year-crops' : ['plan-variety', 'plan-method'].includes(field) ? 'growing' : field.startsWith('plan-harvest') ? 'harvest' : field === 'plan-review' ? 'review' : field === 'plan-save' ? 'save' : field.startsWith('plan-sales') || ['plan-demand', 'plan-demand-add'].includes(field) ? 'demand-setup' : 'demand-values'; // NEW
            persist(); return p.positions.planGroup; // NEW
        } // NEW
        function demandFocusKey(container, route, cropId, binding = guidanceBinding()) { return [binding.projectId, binding.pageId, binding.gardenId, binding.year, container.dataset.quickstartSession, route, cropId].join(':'); } // NEW
        /** Resolve a single matching line using IDs, including lines whose fields have not been rendered yet. */ // NEW
        function planningLine(container, route, cropId, binding) { // NEW
            const attribute = route === 'sales' ? 'yearPlanDemandLineId' : 'yearPlanSelfLineId'; // NEW
            const controls = [...container.querySelectorAll('[data-year-plan-field]')]; // NEW
            const lines = container.__trellisQuickstartView?.getDemandLines(route) || controls.filter(node => node.dataset[attribute] && node.dataset.yearPlanField === 'cropId').map(node => ({ id: node.dataset[attribute], cropId: node.value })); // NEW
            const matching = lines.filter(line => String(line.cropId) === cropId); // NEW
            const focused = focusedDemandLines.get(demandFocusKey(container, route, cropId, binding)); // NEW
            return matching.find(line => String(line.id) === focused) || matching[0] || null; // NEW
        } // NEW
        /** Group targets stay scoped to the selected crop, route and one demand line. */ // NEW
        function planInstruction(container, p = progress(), binding = guidanceBinding(), required = false) { // NEW
            const group = planGroup(p), route = p.demand || 'self', cropId = container.dataset.quickstartCrop || ''; // NEW
            const line = planningLine(container, route, cropId, binding), lineKey = route === 'sales' ? 'yearPlanDemandLineId' : 'yearPlanSelfLineId'; // NEW
            const controls = [...container.querySelectorAll('[data-year-plan-field]')]; // NEW
            const cropFields = names => controls.filter(node => node.dataset.cropId === cropId && cropId && names.includes(node.dataset.yearPlanField)); // NEW
            const area = target('plan-demand-' + route, container); // NEW
            const routeArea = container.querySelector('[' + TARGET + '="plan-demand-' + route + '"]'); // NEW
            let nodes = [], text = '', fallback = null; // NEW
            if (group === 'year-crops') { text = narration.text("confirmThePlanningYearThenUseAdd"); nodes = [target('plan-year', container), target('plan-add-crops', container)]; } // CHANGE: shared narration catalog.
            if (group === 'growing') { text = narration.text("forTheSelectedCropChooseAVariety"); nodes = cropFields(['varietyId', 'method']); fallback = target('plan-basics', container) || target('plan-add-crops', container); } // CHANGE: shared narration catalog.
            if (group === 'harvest') { text = narration.text("chooseTheSelectedCropSHarvestWindow"); nodes = cropFields(['harvestWindowSource', 'harvestStart', 'harvestEnd']); fallback = target('plan-basics', container) || target('plan-add-crops', container); } // CHANGE: shared narration catalog.
            if (group === 'crop-packages') { // NEW
                const rows = [...container.querySelectorAll('[data-year-plan-packages-section] [data-package-index]')].filter(row => row.dataset.cropId === cropId); // NEW
                const row = rows.find(item => item.contains(document.activeElement)) || rows.at(-1); // NEW
                text = narration.text(cropId ? 'plan-crop-packages' : 'plan-packages-no-crop'); // NEW
                nodes = [target('plan-add-package', container), ...cropFields(['unit', 'baseQty', 'baseType', 'price']).filter(node => row?.contains(node))]; // NEW
                fallback = target('plan-packages-tab', container) || target('plan-add-crops', container); // NEW
            }
            if (group === 'demand-setup') { // NEW
                text = route === 'sales' ? narration.text("openSalesDemandAddASalesChannel") : narration.text("openSelfSufficiencyThenUseManagePackages"); // CHANGE: shared narration catalog.
                nodes = [target('plan-demand-add-' + route, routeArea || container)]; // NEW
                if (route === 'sales') { // NEW
                    const channelFields = [...(routeArea || container).querySelectorAll('[data-year-plan-field]')].filter(node => ['label', 'type'].includes(node.dataset.yearPlanField)); // NEW
                    const channelId = line?.channelId || channelFields[0]?.dataset.yearPlanDemandChannelId; // NEW
                    const channel = [...(routeArea || container).querySelectorAll('[data-demand-channel-id]')].find(node => node.dataset.demandChannelId === channelId); // NEW
                    nodes = [target('plan-demand-add-sales', channel || routeArea || container)]; // NEW
                    nodes.push(target('plan-sales-channel', container), ...channelFields.filter(node => node.dataset.yearPlanDemandChannelId === channelId)); // NEW
                } // NEW
                fallback = routeArea?.querySelector('.yp-strip-header') || area; // NEW
            } // NEW
            if (group === 'demand-values') { // NEW
                text = narration.text("forTheSelectedCropSDemandLine"); // CHANGE: shared narration catalog.
                nodes = line ? controls.filter(node => node.dataset[lineKey] === String(line.id) && ['cropId', 'qty', 'unit', 'frequency', 'from', 'to'].includes(node.dataset.yearPlanField)) : []; // NEW
                if (!line) text = narration.text('plan-demand-no-line'); // CHANGE: shared narration catalog.
                fallback = routeArea?.querySelector('.yp-strip-header') || area; // NEW
            } // NEW
            if (group === 'review') { text = narration.text("reviewPlanCheckReadTheWarningsAnd"); nodes = [target('plan-review', container)]; fallback = container.querySelector('[data-year-plan-strip="plan-check"] .yp-strip-header'); } // CHANGE: shared narration catalog.
            if (group === 'save') { text = narration.text("saveThePlanWhenPlanCheckAllows"); nodes = [target('plan-save', container)]; } // CHANGE: shared narration catalog.
            if (required) return { nodes: nodes.filter(Boolean) };
            nodes = nodes.filter(node => node && visible(node) && !node.disabled); // NEW
            if (!nodes.length && !fallback && ['growing', 'harvest', 'year-crops'].includes(group)) fallback = container.querySelector('[data-year-plan-strip="crop-plan"] .yp-strip-header'); // NEW
            if (!nodes.length && fallback && visible(fallback)) nodes = [fallback]; // NEW
            const recovery = !nodes.length && container.__trellisQuickstartView ? narration.text('useShowFieldsToRevealThisGroup') : ''; // CHANGE
            return { ...makePrompt(text, recovery), nodes, node: nodes[0], mode: 'plan', reveal: nodes[0] === fallback, index: PLAN_GROUPS.indexOf(group), total: PLAN_GROUPS.length, sequence: true, grouped: true, speechContext: [group, cropId, route, line?.id || ''].join(':'), action: container.__trellisQuickstartView ? () => { container.__trellisQuickstartView.showFields(group, route, line?.id); lastPromptKey = ''; schedule(); } : null, label: 'Show fields' }; // NEW
        } // NEW
        function fieldInstruction(key, container, p = progress(), binding = guidanceBinding()) { // CHANGE
            if (key === 'plan') return planInstruction(container, p, binding); // CHANGE
            if (key === 'irrigation' && target('irrigation-analysis', container)?.getAttribute('aria-pressed') === 'true') { // NEW
                return { text: narration.text('irrigation-analysis-build'), node: target('irrigation-build', container) }; // NEW
            }
            const scope = guidedForm(key, container) || container; // NEW
            const steps = workflowGroups(key, scope); // CHANGE
            if (!steps.length) return null; // NEW
            const index = fieldIndex(key, scope, steps, p); // CHANGE
            const [group, ...targets] = steps[index]; // CHANGE
            const nodes = groupTargets(targets, scope).filter(node => { // CHANGE
                if (node.matches('[data-trellis-quickstart$="-status"]') && !node.textContent.trim()) return false; // NEW
                return true; // NEW
            });
            let message = group; // NEW
            if (group === 'source-edit-details' && target('source-connector', scope)?.disabled) message = 'source-edit-locked'; // NEW
            if (group === 'share-access' && window.Trellis?.users?.isProjectOwner?.()) message = 'share-access-project';
            else if (group === 'share-access' && target('share-coordination', scope) && !target('share-coordination', scope).disabled) message = 'share-access-coordination'; // NEW
            if (group === 'join-person' && !target('join-name', scope) && !scope.matches('dialog')) message = 'join-device-details'; // NEW
            if (group === 'community-project' && target('community-newName', scope)) message = 'community-new-project'; // NEW
            const project = target('community-garden', scope); // NEW
            const wrongProject = project && project.value !== binding.projectId; // NEW
            if (wrongProject) nodes.unshift(project); // NEW
            let cell = null; // CHANGE
            if (key === 'irrigation' && !nodes.length) { // CHANGE
                const cells = descendants(model(), model().getCell?.(binding.gardenId)); // CHANGE
                if (group === 'irrigation-bed') cell = cells.find(isBed); // CHANGE
                if (group === 'irrigation-source') cell = cells.find(item => attr(item, 'irrigation_assembly_type') === 'source' || attr(item, 'irrigation_endpoint_type') === 'source'); // CHANGE
                if (group === 'irrigation-connect') { // CHANGE
                    const action = [...document.querySelectorAll('[data-quickstart-controls~="irrigation-connect"]')].find(node => visible(node) && node.dataset.quickstartGarden === binding.gardenId && (!binding.projectId || binding.projectId === documentId()) && (!binding.pageId || binding.pageId === pageId())); // CHANGE
                    if (action) nodes.push(action); // CHANGE
                }
            }
            const suffix = message === 'source-edit-locked' ? '' : !nodes.length && !cell ? 'theControlIsNotVisibleYetComplete' : nodes.every(node => node.disabled) && nodes.length ? 'thisControlIsDisabledResolveTheWorkflow' : ''; // CHANGE
            return { ...(!nodes.length ? { action: () => { groupTargets(targets, scope, true); schedule(); }, label: 'Show fields' } : {}), mode: (container?.closest('[data-quickstart-surface]') || container)?.dataset.quickstartSurface, ...makePrompt(narration.text(message), wrongProject ? narration.text('community-bound-project') : '', suffix ? narration.text(suffix) : ''), nodes, node: nodes.find(node => !node.matches('[role="status"], [data-trellis-quickstart$="-summary"]')) || nodes[0], cell, index, total: steps.length, sequence: true, grouped: true, speechContext: (scope.dataset.quickstartForm || key) + ':' + group }; // CHANGE
        }
        /** Recreated surfaces keep their introduction. Returning from a child picker restores just the instruction. */ // NEW
        function introduceMode(container, detail) { // NEW
            const kind = container?.dataset.quickstartSurface; // NEW
            if (!kind) { if (!ui.dialog) modeVisit = null; return detail; } // NEW
            const key = [kind, container.dataset.quickstartSession, container.dataset.quickstartGarden, container.dataset.quickstartYear].join(':'); // NEW
            if (modeVisit?.key !== key) { // NEW
                const returning = kind === 'plan' && ['crop-picker', 'package-picker'].includes(modeVisit?.kind); // NEW
                modeVisit = { key, kind, introduced: returning, prompt: '' }; // NEW
            }
            if (detail.mode !== kind) return detail; // NEW
            const prompt = detail.text + (detail.speechContext || ''); // NEW
            if (!modeVisit.introduced) { modeVisit.introduced = true; modeVisit.prompt = prompt; } // NEW
            if (modeVisit.prompt !== prompt) { modeVisit.prompt = ''; return detail; } // NEW
            return { ...detail, ...makePrompt(narration.introduction(kind), ...(detail.sentences || [detail.text])) }; // NEW
        }
        function exitInstruction(container, values) { // CHANGE
            if (!container && ui.dialog) return { text: narration.text('finishOrCloseTheOpenDialogThen') }; // NEW
            const irrigation = pendingExit.kind === 'irrigation' && values.irrigation; // CHANGE
            const closeControl = container && target('mode-close', container); // NEW
            const analysis = irrigation && container && target('irrigation-analysis', container); // NEW
            let prompt = values[pendingExit.stage] ? 'exit-workflow' : 'exit-skipped'; // CHANGE
            if (irrigation) prompt = analysis?.getAttribute('aria-pressed') === 'true' ? 'exit-irrigation-analysis' : 'exit-irrigation'; // CHANGE
            if (pendingExit.stage === 'view-plan') prompt = 'exit-invitee-plan'; // NEW
            if (pendingExit.stage === 'people' && container?.dataset.quickstartSession === 'delivery') prompt = 'share-delivery'; // NEW
            if (pendingExit.stage === 'people' && target('share-device-email', container || document)) prompt = 'share-device-delivery'; // NEW
            return { text: narration.text(prompt), node: closeControl || analysis, nodes: [closeControl, analysis].filter(Boolean) }; // CHANGE
        }
        function inviteeInstruction(key, container, values) { // NEW
            const garden = currentGarden(), kind = container?.dataset.quickstartSurface; // NEW
            if (key === 'access') { // NEW
                if (kind === 'projects') { // NEW
                    if (guidedForm(key, container)) return fieldInstruction(key, container); // NEW
                    const status = container.querySelector('[data-quickstart-join]')?.dataset.quickstartJoin; // NEW
                    const targets = { invitation: ['join-invitation', 'join-text'], review: ['join-review', 'join-continue'], identity: ['join-identity', 'join-sign-in'], request: ['join-request', 'join-request'], waiting: ['join-waiting', 'join-progress'], downloading: ['join-downloading', 'join-progress'], ready: ['join-ready', 'join-open'], retry: ['join-retry', 'join-retry'], expired: ['join-expired', 'join-text'], revoked: ['join-revoked', 'join-text'] }; // NEW
                    if (joinHandoff && ['start', 'invitation'].includes(status)) return { mode: 'projects', text: narration.text('join-verifying') }; // NEW
                    const [prompt, control] = targets[status] || ['join-start', 'join-start']; // NEW
                    return { mode: 'projects', text: narration.text(prompt), node: target(control, container) }; // NEW
                }
                return { text: narration.text(joinHandoff ? 'join-verifying' : 'joinSharedCanvasUsingYourInvitationFinish'), action: () => invoke('trellisJoinSharedCanvas'), label: 'Join a garden project' }; // CHANGE
            }
            if (key === 'orientation') { // CHANGE
                if (garden) return { text: narration.text('selectYourGardenModuleToRevealIts'), cell: garden }; // CHANGE
                if (gardens().length) return { text: narration.text('chooseTheGardenYouWantToUse') }; // NEW
                return { text: narration.text('missingGarden'), acknowledge: 'Continue without a garden' }; // CHANGE
            }
            if (key === 'view-plan') { // NEW
                const plan = savedPlan(garden), node = target('plan'); // NEW
                if (!plan) return { text: narration.text('missingYearPlan'), acknowledge: 'Continue without a year plan' }; // CHANGE
                if (!node || node.disabled || graph.isEnabled?.() === false || users()?.canEditCell?.(garden) === false) return { text: narration.text('invitee-plan-unavailable'), cell: garden, node: node?.disabled ? null : node, acknowledge: 'Continue without opening the plan' }; // NEW
                return { text: narration.text('usePlanYearOrTheGardenDashboard'), node }; // CHANGE
            }
            return { text: narration.text(values.allocation ? 'locateTheAllocatedPlantingsInsideTheGarden' : 'noAllocatedPlantingsArePresentForThis'), cell: garden, acknowledge: values.allocation ? 'I found the plantings' : 'Continue without plantings' }; // CHANGE
        }
        function sharingEntryInstruction() {
            const hub = target('member-hub'), share = target('share');
            const route = hub ? 'invite-from-hub' : 'invite-from-menu';
            const disabled = share?.disabled || share?.getAttribute('aria-disabled') === 'true';
            return {
                ...makePrompt(narration.text(route), disabled ? narration.text('thisControlIsDisabledCheckItsTooltip') : ''),
                node: share || hub, action: () => invoke('trellisCanvasSync'), label: 'Add another device'
            };
        }

        function instruction(values) {
            const key = progress().stage, container = currentSurface(), kind = container?.dataset.quickstartSurface; // CHANGE
            if (pendingExit) return exitInstruction(container, values); // NEW
            if (key === 'finish') return { text: narration.text('walkthrough-finish') }; // NEW
            if (key === 'manual-succession' && preferences.journey !== 'invitee') return successionInstruction(container); // NEW
            const owner = activeOwner(); // NEW
            if (['people', 'community'].includes(key) && ['planting-overlay', 'succession'].includes(owner?.dataset.quickstartSection)) return { text: narration.text('succession-return-garden'), cell: currentGarden() }; // NEW
            if (key === 'people' && owner?.classList.contains('trellis-member-hub') && target('share', owner)) return sharingEntryInstruction();
            if (owner?.dataset.quickstartSection && !container) { // CHANGE: retired topics retain ownership without offering a dead guide action.
                const section = owner.dataset.quickstartSection, detail = { text: narration.text('finishOrCloseTheOpenWorkflowBefore') }; // NEW
                if (catalog.sections[section]?.standalone) Object.assign(detail, { action: () => show({ section, context: helpContext(owner) }), label: 'Guide this workflow' }); // NEW
                return detail; // NEW
            } // NEW
            if (container && !workflowMatches(container)) return { text: narration.text('thisWorkflowIsForAnotherGardenOr'), action: () => switchBinding(container.dataset.quickstartGarden || progress().gardenId, container.dataset.quickstartYear || progress().year), label: 'Use this workflow’s garden and year' }; // CHANGE
            if (ui.dialog && !container) return { text: narration.text('finishOrCloseTheOpenDialogThen') }; // CHANGE
            if (preferences.journey === 'invitee') return inviteeInstruction(key, container, values); // CHANGE
            if (kind === 'scheduler') return { text: narration.text('finishOrCloseTheOpenWorkflowBefore'), action: () => show({ section: 'scheduler', context: helpContext(container) }), label: 'Guide this workflow' }; // NEW
            if (key === 'allocation' && !values.plan && (!container || kind === 'allocation')) return { text: narration.text('saveAYearPlanWithPositiveDemand'), action: () => selectStage('plan'), label: 'Guide year planning', node: target(container ? 'mode-close' : 'plan', container || document) }; // CHANGE
            if (key === 'allocation' && !values.layout && (!container || kind === 'allocation')) return { text: narration.text('allocation-needs-bed'), action: () => selectStage('layout'), label: 'Guide layout', node: container ? target('mode-close', container) : target('add-bed') }; // NEW
            if (container && (['settings', 'plan', 'allocation', 'irrigation'].includes(kind) && kind !== key)) return { text: narration.text('finishOrCloseTheOpenWorkflowBefore'), node: target('mode-close', container), action: () => selectStage(kind, settled(kind, values)), label: 'Guide this workflow' }; // CHANGE
            if (container && (kind === key || key === 'plan' && ['crop-picker', 'package-picker'].includes(kind))) { // CHANGE
                if (kind === 'package-picker') { // CHANGE
                    const apply = target('plan-package-apply', container), add = target('plan-package-add', container); // NEW
                    const message = apply && !apply.disabled ? 'package-picker-apply' : add ? 'chooseOneAvailableCropPackageUsingIts' : 'package-picker-unavailable'; // NEW
                    return { mode: kind, text: narration.text(message), node: apply && !apply.disabled ? apply : add }; // NEW
                }

                if (kind === 'crop-picker') return { mode: kind, text: narration.text('selectTheCropYouWantToGrow'), node: target('plan-crop-add', container) || target('plan-crop-apply', container) }; // CHANGE
                return fieldInstruction(key, container); // CHANGE
            }
            if (container && kind === 'projects' && container.dataset.quickstartIntent === 'create-project') return { mode: kind, text: narration.text('createGardenProject'), node: target('create-project', container) }; // CHANGE
            if (container && key === 'community' && guidedForm(key, container)) return fieldInstruction(key, container); // NEW
            if (container && kind === 'projects' && key === 'community') return { mode: kind, community: true, text: narration.text('chooseAddGardenInAnExistingCommunity'), node: target('community-sharing', container) }; // CHANGE
            if (container && kind === 'share' && key === 'people') { // NEW
                const session = container.dataset.quickstartSession; // CHANGE
                if (session === 'delivery') return { mode: kind, text: narration.text('share-delivery'), node: target('share-delivery', container) }; // NEW
                if (session === 'device') return { mode: kind, text: narration.text('share-device-create'), node: target('share-create', container) }; // NEW
                if (session === 'sync') { // NEW
                    const add = target('share-add-device', container), manage = target('share-manage-sync', container); // NEW
                    return { mode: kind, text: narration.text(add ? 'share-add-device' : manage ? 'share-manage-sync' : 'share-sync-unavailable'), node: add || manage || target('mode-close', container) }; // NEW
                }
                if (guidedForm(key, container)) return fieldInstruction(key, container); // NEW
                return { mode: kind, text: narration.text('share-create'), node: target('share-create', container) }; // CHANGE
            }
            const pre = prerequisite(key); if (pre) return pre;
            if (key === 'people') return sharingEntryInstruction();
            const entries = {
                settings: ['settings', narration.text('openGardenSettingsToConfigureThisGarden')],
                layout: ['add-bed', narration.text('chooseAddGardenBedTheBedUses')],
                irrigation: ['irrigation', narration.text('enter-irrigation-design')],
                plan: ['plan', narration.text(progress().demand === 'sales' ? 'openPlanYearToCreateASmall' : 'openPlanYearToCreateASmall2')],
                allocation: ['allocation', narration.text('openAllocateAfterSavingTheYearPlan')],
                community: ['projects', narration.text('openGardenProjectsThenChooseAnExisting')]
            };
            const entry = entries[key], node = target(entry[0]);
            const recovery = !node && key !== 'community' ? narration.text('ifTheControlIsHiddenSelectThe') : node?.disabled ? narration.text('thisControlIsDisabledCheckItsTooltip') : ''; // CHANGE
            return { ...makePrompt(entry[1], recovery), node, action: key === 'community' ? () => openProjects('community-sharing') : null, label: 'Open Garden Projects' }; // CHANGE: shared narration catalog.
        }
        /** Orchestrate the existing turnover scheduler and read-only controls; no tutorial action edits the garden. */ // NEW
        function successionInstruction(container) { // NEW
            const pre = prerequisite('manual-succession'); if (pre) return pre; // NEW
            const context = successionContext(), { source, successor, views, credit } = context; // NEW
            if (ui.dialog && container?.dataset.quickstartSurface !== 'scheduler') return { text: narration.text('finishOrCloseTheOpenDialogThen') }; // NEW
            if (!source) return { text: narration.text('succession-needs-source'), action: () => selectStage('allocation'), label: 'Guide allocation', node: target('allocation') }; // NEW
            const p = progress(); if (p.viewed.successionSource !== id(source)) { p.viewed.successionSource = id(source); persist(); } // CHANGE
            if (users()?.canEditCell?.(source) === false) return { text: narration.text('youDoNotHavePermissionToEdit'), cell: source }; // NEW
            if (container?.dataset.quickstartSurface === 'scheduler') { // NEW
                if (successor) return { text: narration.text('succession-close-scheduler'), node: target('mode-close', container) }; // NEW
                if (container.dataset.quickstartObject !== id(source) || container.dataset.quickstartSchedulerMode !== 'turnover') return { text: narration.text('succession-wrong-scheduler'), node: target('mode-close', container) }; // NEW
                return fieldInstruction('scheduler', container); // NEW
            } // NEW
            if (container) return { text: narration.text('finishOrCloseTheOpenWorkflowBefore'), node: target('mode-close', container) }; // NEW
            const owners = [...document.querySelectorAll('[data-quickstart-section="planting-overlay"]')], overlay = owners.filter(node => visible(node) && node.dataset.quickstartObject === id(selected()) && [id(source), id(successor)].includes(node.dataset.quickstartObject)).sort(compareSurfaces).pop(); // CHANGE: highlights follow the selected planting's highest visible owner, never an older panel for its pair.
            if (!successor) { // NEW
                if (selected() !== source) return { text: narration.text('succession-select-source'), cell: source }; // NEW
                const row = [...document.querySelectorAll('.trellis-scheduling-row[data-planting-id]')]
                    .find(item => visible(item) && item.dataset.plantingId === id(source));
                const node = (overlay && target('planting-add-turnover', overlay)) || (row && target('planting-add-turnover', row));
                return { text: narration.text(node && !node.disabled ? 'succession-add-turnover' : 'succession-unavailable'), node, cell: node ? null : source }; // NEW
            } // NEW
            if (![source, successor].includes(selected())) return { text: narration.text('succession-select-pair'), cell: source }; // NEW
            const view = views.find(name => !credit.views?.includes(name)); // NEW
            if (view) { // NEW
                const node = overlay?.querySelector('[data-planting-view="' + view + '"]'); // NEW
                const viewOwner = [source, successor].find(cell => graph.__trellisPlantingGroup?.overlay?.getAvailableViews?.(cell)?.includes(view)) || source; // NEW
                if (!node) return { ...makePrompt(narration.text('succession-select-view'), selected() === viewOwner ? narration.text('succession-controls-loading') : ''), cell: viewOwner }; // NEW: a successor without Cards must return to the source's linked-task view.
                return { text: narration.text('succession-view-' + view), node }; // CHANGE
            } // NEW
            const planting = !credit.occupancy?.includes(id(source)) ? source : successor; // NEW
            const node = [...document.querySelectorAll('[data-occupancy-navigator-row]')].find(row => visible(row) && row.dataset.occupancyNavigatorRow === id(planting)); // NEW
            return { ...makePrompt(narration.text(planting === source ? 'succession-occupancy-source' : 'succession-occupancy-successor'), !node ? narration.text('succession-controls-loading') : ''), node, cell: node ? null : source }; // NEW
        } // NEW
        function offerFirstBed() {
            if (disposed || !file() || preferences.automatic === false || preferences.walkthroughFinished) return;
            dashboardDismissed = false; dashboardProgress = null;
            scheduleDiscovery(); schedule();
        }
        const dashboardSteps = [
            { id: 'add-bed', summary: 'Add your first garden bed.', message: 'chooseAddGardenBedTheBedUses' },
            { id: 'plan', summary: 'Choose what to grow this year.', message: 'openPlanYearToCreateASmall2' },
            { id: 'allocation', summary: 'Allocate a planting to a bed.', message: 'openAllocateAfterSavingTheYearPlan' }
        ];
        /** The dashboard reflects committed work for its own garden and year, independent of lesson credit. */
        function dashboardStep(garden, year) {
            if (dashboardProgress?.garden === garden && dashboardProgress.year === year) return dashboardProgress.index;
            const cells = descendants(model(), garden);
            let index = 0;
            if (cells.some(isBed)) {
                index = 1;
                let plan;
                try { plan = root.USL?.planningCore?.loadPlanForYear(garden, year); } catch (_) { /* Plan unavailable. */ }
                if (planReady(plan)) {
                    index = cells.some(cell => attr(cell, 'tiler_group') === '1' && attr(cell, 'allocation_source') === 'year_plan' &&
                        attr(cell, 'allocation_year') === String(year) && attr(cell, 'allocation_plan_crop_id')) ? -1 : 2;
                }
            }
            dashboardProgress = { garden, year, index };
            return index;
        }
        function renderDashboardTip() {
            const controls = document.querySelector('.trellis-garden-dashboard-toolbar-controls');
            const left = controls?.querySelector('.trellis-garden-dashboard-toolbar-left');
            if (!visible(controls) || left && !visible(left) || ui.dialog || activeOwner() || !file() || preferences.walkthroughFinished) { removeTip(); return; }
            const binding = catalog.resolveRegistration(controls)?.context;
            const garden = binding ? binding.gardenId && model().getCell?.(binding.gardenId) : currentGarden();
            if (!garden || !root.TrellisSpatial.garden(garden) || users()?.canEditCell?.(garden) === false || graph.isEnabled?.() === false) { removeTip(); return; }
            const year = Number(binding?.year) || progress().year;
            const current = dashboardStep(garden, year);
            if (current < 0) { removeTip(); return; }
            const state = tipVisit(controls, id(garden) + ':' + year);
            if (state.current !== current) { state.current = current; state.review = null; }
            const index = state.review ? dashboardSteps.findIndex(item => item.id === state.review) : current;
            const step = dashboardSteps[index], node = target(step.id);
            displayTip(controls, state, dashboardSteps, index, step.summary,
                { ...makePrompt(narration.text(step.message)), node, cell: !node && index === 0 ? garden : null });
        }
        function dismissAutomatic() {
            tipVisits = new WeakMap();
            if (contextual?.automatic) closeContext(true, false);
            else if (offering) close();
        }
        function removeTip() {
            if (!tip) return;
            stopSpeech(); clearHighlight();
            tip.root.remove();
            tip = lesson = null;
        }
        function tipIcon(parent, path, size = 16) {
            const ns = 'http://www.w3.org/2000/svg', icon = document.createElementNS(ns, 'svg');
            icon.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
            icon.setAttribute('aria-hidden', 'true');
            const stroke = document.createElementNS(ns, 'path');
            stroke.setAttribute('d', path);
            icon.appendChild(stroke); parent.appendChild(icon);
        }
        /** Insert alongside the native heading. Never move a field, a draft or a dialog into the guide. */
        function tipLocation(owner) {
            // Compact canvas toolbars have no room for a text row. Use the workspace controls above them.
            if (owner.matches('.trellis-team-role-overlay,.trellis-task-board-header-controls')) {
                const toolbar = document.querySelector('.trellis-garden-dashboard-toolbar-controls');
                if (visible(toolbar)) owner = toolbar;
            }
            if (owner.matches('.trellis-garden-dashboard-toolbar-controls')) return { host: owner.parentElement, header: owner, dashboard: true };
            if (owner.matches('button,input,select,textarea,a')) return null;
            const host = owner.closest('[data-quickstart-surface="irrigation"]') || owner;
            const header = host.querySelector([
                '[data-quickstart-header]', '[data-trellis-surface="header"]', '.yp-header-main',
                '.yp-picker-head', '.trellis-irrigation-hud-header', 'header', 'h2', 'h3'
            ].map(selector => ':scope > ' + selector).join(',')) ||
                host.querySelector('[data-quickstart-header], .trellis-eq-header') ||
                (host.dataset.quickstartForm === 'share-invite' ? host.firstElementChild : null);
            return { host: header?.parentElement || host, header };
        }
        function createTip(owner, state) {
            const row = element('section');
            row.className = 'trellis-quickstart-inline';
            row.setAttribute('aria-label', 'Quickstart');
            row.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
            for (const type of ['click', 'dblclick', 'pointerdown']) row.addEventListener(type, event => event.stopPropagation());
            function part(parent, name, tag = 'div') {
                const node = element(tag, null, parent);
                node.className = 'tq-' + name;
                return node;
            }
            function button(parent, name, label, action) {
                const node = part(parent, name, 'button');
                node.type = 'button';
                node.textContent = label;
                node.addEventListener('click', () => {
                    if (row === tip?.root && visible(owner) && userKey() === identity) action();
                });
                return node;
            }
            const line = part(row, 'line'), lead = part(line, 'lead');
            tipIcon(lead, 'M12 20v-6C12 7.9 15 4.5 22 4c-.2 6.9-3.9 10-10 10ZM12 16C6.3 16 2.8 13.4 2 7.8 8.4 7.7 11.5 10.3 12 16ZM7.5 20h9', 24);
            element('strong', 'Next up', lead);
            const summary = part(line, 'summary', 'span'), end = part(line, 'end');
            summary.setAttribute('aria-live', 'polite');
            const toggle = button(end, 'toggle', 'Details', () => {
                state.expanded = !state.expanded;
                if (!state.expanded) { clearHighlight(); stopSpeech(); }
                render();
            });
            tipIcon(toggle, 'm4 6 4 4 4-4');
            const hide = button(end, 'hide', 'Hide tips', () => setPreferences({ automatic: false }));
            hide.title = 'Hide tips in all projects. Restore them in User Preferences under Help.';
            hide.setAttribute('aria-label', 'Hide tips in all projects');
            const extra = part(row, 'extra'), copy = part(extra, 'copy', 'p'), actions = part(extra, 'actions');
            const show = button(actions, 'show', 'Show fields', showTipFields);
            tipIcon(show, 'M2 6V3a1 1 0 0 1 1-1h3m4 0h3a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1-1 1h-3m-4 0H3a1 1 0 0 1-1-1v-3M6 8h4');
            const nav = part(actions, 'progress');
            const back = button(nav, 'back', 'Back', () => navigateTip(-1));
            tipIcon(back, 'm10 4-4 4 4 4');
            const count = part(nav, 'step', 'span'), next = button(nav, 'next', '', () => navigateTip(1));
            const nextText = element('span', null, next);
            tipIcon(next, 'm6 4 4 4-4 4');
            return { root: row, owner, state, summary, toggle, extra, copy, show, nav, back, count, next, nextText };
        }
        function showTipFields() {
            const { guide, detail } = tip;
            if (detail.action && (!detail.node || detail.reveal)) detail.action();
            const current = guide ? contextualInstruction(guide) : detail;
            highlight(current.nodes || current.node, current.cell);
            current.node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            if (current.cell && !current.node) graph.scrollCellToVisible?.(current.cell);
        }
        function navigateTip(delta) {
            const { guide, steps, index, state } = tip;
            const step = steps[index], next = steps[index + delta];
            if (!guide) state.review = next.id;
            else {
                if (delta > 0 && step.completion.kind === 'explanation') earnStep(guide, step, false);
                if (next && !guide.saved.finished) selectTeachingStep(guide, next);
            }
            render();
        }
        function displayTip(owner, state, steps, index, summary, detail, guide = null) {
            const location = tipLocation(owner);
            if (!location?.host) { removeTip(); return; }
            if (tip?.owner !== owner || tip.state !== state) { removeTip(); tip = createTip(owner, state); }
            const { host, header, dashboard } = location;
            if (header ? header.nextElementSibling !== tip.root : host.firstElementChild !== tip.root) {
                if (header) header.after(tip.root); else host.prepend(tip.root);
            }
            const step = steps[index], key = (guide?.section || 'dashboard') + ':' + step.id;
            if (tip.key !== key) { clearHighlight(); stopSpeech(); }
            Object.assign(tip, { key, guide, steps, index, detail });
            lesson = guide && detail.sequence ? { guide, step, detail } : null;
            tip.root.classList.toggle('tq-dashboard', !!dashboard);
            setText(tip.summary, summary);
            setAttribute(tip.toggle, 'aria-expanded', String(!!state.expanded));
            tip.extra.hidden = !state.expanded;
            if (!state.expanded) return;
            setText(tip.copy, detail.text);
            tip.show.hidden = !(detail.node || detail.cell || detail.action);
            tip.nav.hidden = !!guide && !detail.sequence;
            const done = index === steps.length - 1 && step.completion?.kind === 'explanation';
            tip.back.disabled = index === 0;
            tip.next.disabled = !done && index === steps.length - 1;
            setText(tip.nextText, done ? 'Done' : 'Next');
            setText(tip.count, 'Step ' + (index + 1) + ' of ' + steps.length);
            narrate(detail, key + ':' + detail.text);
        }
        /** Keep a parent's disclosure and review position while a child owns the one visible row. */
        function tipVisit(owner, key) {
            const visit = owner.__trellisQuickstartVisit || owner;
            let states = tipVisits.get(visit);
            if (!states) { states = new Map(); tipVisits.set(visit, states); }
            if (!states.has(key)) states.set(key, {});
            return states.get(key);
        }
        function tipSummary(guide, step, detail) {
            const { section, owner } = guide;
            if (!detail.sequence) return 'Build the irrigation network for analysis.';
            if (section === 'plan' && owner.dataset.quickstartCrop) {
                if (step.id === 'year-crops') return 'Review the crops in this year’s plan.';
                if (step.id === 'growing') {
                    const name = owner.querySelector('.yp-crop-card[data-selected="true"] .yp-crop-card-name')?.textContent.trim();
                    if (name && name.length <= 40) return 'Choose a growing method for ' + name + '.';
                }
            }
            return catalog.hintFor(section, step.id, owner.dataset.quickstartForm) || detail.text;
        }
        function renderSectionTip(guide, top) {
            const { owner, section, context } = guide;
            if (!owner || top && owner !== top && !top.contains(owner) || !sectionAllowed(section, context)) { removeTip(); return; }
            const saved = learningProgress(guide), steps = teachingSteps(guide).filter(step => applicable(guide, step));
            const first = steps.find(step => !saved.completed[stepKey(guide, step)]);
            if (saved.finished || !first) {
                if (!saved.finished && steps.length) { finishLesson(guide, saved); persist(); }
                removeTip(); return;
            }
            if (section === 'plan') {
                // Follow an explicitly selected demand tab without opening another tab or moving focus.
                if (owner.dataset.quickstartTab === 'sales-planning') saved.demand = 'sales';
                if (owner.dataset.quickstartTab === 'self-sufficiency') saved.demand = 'self';
            }
            const state = tipVisit(owner, section + ':' + taskSignature(owner));
            let step = steps.find(item => item.id === saved.groupId);
            if (!step || tip?.state !== state && saved.completed[stepKey(guide, step)]) step = first;
            setTeachingPosition(guide, step);
            const detail = contextualInstruction(guide);
            displayTip(owner, state, steps, steps.indexOf(step), tipSummary(guide, step, detail), detail, guide);
        }
        /** Canvas-only controls share the walkthrough body without replacing the dialog's guidance controls. */ // NEW
        function renderChecklist(use, p, values, stageKey) { // NEW
            if ([...managementRows.values()].some(rows => rows.length)) guideButton(use, 'management', 'Management', () => show({ section: 'management' })); // NEW
            choose(use, 'Journey', [['creator', 'Create a garden'], ['invitee', 'Join a project']], preferences.journey || 'creator', value => { preferences.journey = value; generation++; joinHandoff = null; bindGarden(); resumeStage(); }); // CHANGE
            if (currentGarden()) choose(use, 'Garden', [['', 'Choose a garden'], ...gardens().map((g, index) => [id(g), attr(g, 'garden_name') || attr(g, 'label') || 'Garden ' + (index + 1)])], p.gardenId, value => switchBinding(value, p.year)); // CHANGE: missing garden selection is kept in the main task view instead.
            choose(use, 'Year', Array.from({ length: 11 }, (_, n) => [String(Number(p.year) - 5 + n), String(Number(p.year) - 5 + n)]), p.year, value => switchBinding(p.gardenId, value)); // CHANGE
            const list = use('checklist', () => element('ol')); // CHANGE
            updateSection(list, useRow => { // NEW
                for (const [key, label, optional] of stages()) {
                    const row = useRow(key, () => element('li')), done = values[key], skipped = optional && p.skipped[key]; // CHANGE
                    const control = row.firstElementChild || createButton(row); // CHANGE
                    control.dataset.trellisButtonException = 'picker'; control.style.cssText += ';border:0;text-align:left;white-space:normal;margin:1px;padding:3px;'; // CHANGE: checklist navigation retains its compact list-row shape and shared blue semantics.
                    updateButton(control, (done ? '✓ ' : skipped ? 'Skipped · ' : '') + label + (optional ? ' (optional)' : ''), () => { pendingExit = null; selectStage(key, settled(key, completions())); }, false, key); // CHANGE
                    setAttribute(control, 'aria-current', String(stageKey === key)); // CHANGE
                }
            }); // NEW
        } // NEW
        function renderGuide(use, container, detail, promptKey, values) { // CHANGE
            const p = progress(), garden = currentGarden(), stageKey = p.stage; // CHANGE
            const optional = stages().find(([key]) => key === stageKey)?.[2]; // CHANGE
            const stageIndex = stages().findIndex(([key]) => key === stageKey); // NEW
            guideText(use, 'stage-title', 'strong', stageIndex < 0 ? 'Walkthrough complete' : stage()[1] + ' · Stage ' + (stageIndex + 1) + ' of ' + stages().length); // NEW
            guideText(use, 'context', 'div', (file()?.getTitle?.() || 'Current project') + ' · ' + (attr(garden, 'garden_name') || attr(garden, 'label') || (garden ? 'Unnamed garden' : 'Choose a garden')) + ' · ' + p.year); // CHANGE
            if (!garden && !container && !ui.dialog) choose(use, 'Garden', [['', 'Choose a garden'], ...gardens().map((g, index) => [id(g), attr(g, 'garden_name') || attr(g, 'label') || 'Garden ' + (index + 1)])], p.gardenId, value => switchBinding(value, p.year)); // NEW
            if (stageKey === 'plan') choose(use, 'Planning for', [['self', 'Self-use'], ['sales', 'Sales']], p.demand || 'self', value => { p.demand = value; p.positions.planGroup = 'year-crops'; guidanceGeneration++; stopSpeech(); clearHighlight(); }); // CHANGE
            if (stageKey === 'manual-succession') { // NEW
                const context = successionContext(), label = cell => attr(cell, 'plant_name') || attr(cell, 'label') || id(cell); // NEW
                if (context.sources.length > 1) choose(use, 'Source planting', context.sources.map(cell => [id(cell), label(cell)]), id(context.source), value => { p.viewed.successionSource = value; delete p.viewed.successionTarget; generation++; }); // NEW
                if (context.successors.length > 1) choose(use, 'Successor planting', context.successors.map(cell => [id(cell), label(cell)]), id(context.successor), value => { p.viewed.successionTarget = value; generation++; }); // NEW
            } // NEW
            const annualHint = ['plan', 'allocation'].includes(stageKey) && !reviewing && (!detail.sequence || detail.index === 0) ? narration.text('annual-example') : ''; // CHANGE
            const prompt = renderInstruction(use, detail); // CHANGE: contextual and journey instructions share controls and recovery actions.
            if (annualHint) guideText(use, 'annual-example', 'p', annualHint); // NEW
            if (focusTask) { pendingFocus = prompt; focusTask = false; } // NEW
            if (notice || storageWarning) guideText(use, 'notice', 'p', [notice, storageWarning].filter(Boolean).join(' '), true); // CHANGE
            if (preferences.journey === 'invitee' && stageKey === 'access') guideButton(use, 'access-people', 'People & Access', () => invoke('trellisUsers')); // CHANGE
            if (detail.community) { // CHANGE
                guideButton(use, 'existing-community', 'Existing community', () => root.TrellisGardenHome.showProjects(ui, { highlight: 'community-sharing', diagramId: documentId(), communityPath: 'existing' })); // CHANGE
                guideButton(use, 'create-community', 'Create a community', () => root.TrellisGardenHome.showProjects(ui, { highlight: 'community-sharing', diagramId: documentId(), communityPath: 'create' })); // CHANGE
            } // CHANGE
            if (!detail.sequence && detail.acknowledge) guideButton(use, 'next-orientation', detail.acknowledge, () => { p.viewed[stageKey] = true; persist(); }); // CHANGE
            if (optional && !pendingExit && !values[stageKey]) guideButton(use, 'skip', p.skipped[stageKey] ? 'Resume this step' : 'Skip for now', () => { // CHANGE
                p.skipped[stageKey] = !p.skipped[stageKey]; reviewing = false; persist(); // CHANGE
            });
            if (reviewing) guideButton(use, 'continue', 'Resume walkthrough', () => selectStage(firstUnfinished(completions()))); // CHANGE
            const retry = !pendingExit && stageKey !== 'finish', recoveryRetry = retry && (!!notice || /retry/i.test(detail.text)); // NEW
            if (recoveryRetry) guideButton(use, 'retry', 'Retry', () => { lastPromptKey = ''; }); // NEW
            if (stageKey === 'finish' && !pendingExit) guideButton(use, 'finish', 'Finish', () => { // CHANGE
                if (!completeAll()) return; preferences.walkthroughFinished = true; if (persist()) close(); // CHANGE
            }); // CHANGE
            const narrationKey = [identity, documentId(), pageId(), p.gardenId, p.year, stageKey, container?.dataset.quickstartSurface || 'canvas', container?.dataset.quickstartSession || '', detail.speechContext || promptKey].join(':'); // CHANGE
            guideButton(use, 'browse-sections', 'Browse help', openBrowser); // NEW
            if (!container && !ui.dialog) { const checklist = disclosure(use, 'walkthrough-details', 'Walkthrough details'); updateSection(checklist, check => renderChecklist(check, p, values, stageKey)); } // NEW
            const teaching = teachingGuide(); if (teaching) renderLearning(use, teaching, detail, false); else renderAutomaticControl(use); // CHANGE: the canvas guide also retains its opt-out control.
            const options = disclosure(use, 'more-options', 'More options'); // NEW
            updateSection(options, option => { // NEW
                if (retry && !recoveryRetry) guideButton(option, 'retry', 'Retry', () => { lastPromptKey = ''; }); // CHANGE
                renderNarration(option, annualHint ? { ...detail, sentences: [...(detail.sentences || [detail.text]), annualHint] } : detail, narrationKey); // CHANGE: speak the annual example in its displayed order.
            }); // NEW
            renderInstructionNavigation(use, detail, delta => advanceField(delta, stageKey === 'manual-succession' ? 'scheduler' : stageKey, container)); // CHANGE
        } // CHANGE
        function createSpeechToggle() { // NEW
            const label = element('label'), input = element('input', null, label); // CHANGE
            input.type = 'checkbox'; input.dataset.quickstartFocus = 'read-aloud'; // CHANGE
            label.appendChild(document.createTextNode(' Read instructions aloud')); // CHANGE
            input.addEventListener('change', () => { preferences.readAloud = input.checked; speechWarning = ''; stopSpeech(); persist(); schedule(); root.dispatchEvent(new root.CustomEvent('trellisQuickstartPreferencesChanged')); }); // CHANGE
            return label; // NEW
        } // NEW
        /** Refresh guidance without interrupting native interactions on controls that still apply. */ // CHANGE
        function render() { // CHANGE
            scheduled = null;
            if (file()?.__trellisStarterSetup) { card?.remove(); removeTip(); return; }
            if (disposed || !active && !offering) return;
            if (userKey() !== identity) { resetIdentity(); return; }
            if ((offering || contextual?.automatic) && preferences.automatic === false) { dismissAutomatic(); return; }
            if (offering) { renderDashboardTip(); return; }
            if (contextual) { // NEW: direct help is independent of garden/year prerequisites and journey completion.
                const { guide, top } = resolveContextualView(), owner = guide.owner; // CHANGE
                if (owner && !visible(owner)) { closeContext(true, false); scheduleDiscovery(); renderManagementNotice(); return; }
                if (contextual.automatic) { renderSectionTip(guide, top); return; }
                ensureCard(); moveCard(owner && (!top || top === owner || top.contains(owner)) ? owner : top); if (dragging) return; // CHANGE
                body.hidden = !!preferences.collapsed; setText(collapseButton, preferences.collapsed ? 'Expand' : 'Collapse'); setAttribute(collapseButton, 'aria-expanded', String(!preferences.collapsed));
                if (!preferences.collapsed) { if (!renderBrowserView()) { updateSection(body, use => renderContext(use, guide, top)); restoreGuideFocus(); if (renderedContextDetail) presentInstruction(renderedContextDetail, 'section:' + guide.section + ':' + renderedContextDetail.speechContext + ':' + renderedContextDetail.index); } } else { clearHighlight(); stopSpeech(); } // CHANGE
                renderManagementNotice(); return; // CHANGE
            }
            if (browserOnly) { ensureCard(); renderBrowserView(); return; } // CHANGE
            bindGarden(); ensureCard();
            const container = currentSurface();
            moveCard(activeOwner()); // CHANGE: keep one body-level card associated with the active workflow.
            if (dragging) return; // NEW: retain stable card dimensions until release; changing ownership above still cancels.
            const focus = document.activeElement, focusKey = card.contains(focus) && focus.dataset.quickstartFocus;
            const collapsed = !!preferences.collapsed; // NEW
            if (body.hidden !== collapsed) body.hidden = collapsed; // CHANGE
            setText(collapseButton, collapsed ? 'Expand' : 'Collapse'); // CHANGE
            setAttribute(collapseButton, 'aria-expanded', String(!collapsed)); // CHANGE
            const values = active ? completions() : null; // CHANGE
            if (active) {
                if (!reviewing && preferences.journey === 'invitee') observeInviteeStage(progress().stage, container, values); // NEW
                updateStage(container, values); // NEW
            }
            if (collapsed) { clearHighlight(); stopSpeech(); if (surface) placeCompanion([]); else clampCard(); return; } // CHANGE
            if (renderBrowserView()) return; // NEW
            const detail = introduceMode(container, instruction(values) || { text: narration.text('reopenTheCurrentWorkflowThenChooseRetry') }); // CHANGE
            const promptKey = progress().stage + ':' + (detail.index || 0) + ':' + detail.text; // CHANGE
            const targetKey = promptKey + ':' + (detail.speechContext || ''); // CHANGE
            updateSection(body, use => renderGuide(use, container, detail, promptKey, values)); // NEW
            restoreGuideFocus(); // NEW
            presentInstruction(detail, targetKey); // CHANGE
            const teaching = teachingGuide(); if (teaching) startLesson(teaching, detail, false); // CHANGE // CHANGE
            if (focusKey && !focus.isConnected) [...card.querySelectorAll('[data-quickstart-focus]')].find(node => node.dataset.quickstartFocus === focusKey)?.focus({ preventScroll: true }); // CHANGE
        }
        function schedule() { if (!disposed && (active || offering) && scheduled == null) scheduled = root.setTimeout(render, 30); } // CHANGE
        /** Observe native owner/ancestor classes, excluding highlight-only changes that would feed back into rendering. */ // NEW
        function ownerClassChanged(event) { // NEW
            const owners = [contextual?.context.ownerElement, ...(contextual?.parents || []).map(parent => parent.context.ownerElement), ...(contextual?.effective?.owners || [])].filter(Boolean); // NEW
            if (!owners.some(owner => event.target.contains(owner)) && !event.target.matches(SURFACES) && !event.target.querySelector(SURFACES)) return false;
            const nativeClasses = value => (value || '').split(/\s+/).filter(name => name && name !== 'trellis-quickstart-target').sort().join(' '); // NEW
            return nativeClasses(event.oldValue) !== nativeClasses(event.target.getAttribute('class')); // NEW
        } // NEW
        /** Observe active guidance only; ignore our own DOM and highlight class mutations. */ // CHANGE
        function observe() {
            observer?.disconnect();
            observer = new MutationObserver(records => { if (records.some(event => !tip?.root.contains(event.target) && !card?.contains(event.target) && event.target !== card && (event.attributeName === 'class' ? ownerClassChanged(event) : event.type === 'attributes' || ![...event.addedNodes, ...event.removedNodes].every(node => node === card)))) schedule(); }); // CHANGE
            observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['style', 'hidden', 'class', 'aria-hidden', 'disabled', 'open', TARGET, 'data-quickstart-crop', 'data-quickstart-year', 'data-quickstart-join', 'data-quickstart-form', 'data-quickstart-tab', 'aria-pressed', 'aria-disabled'] }); // CHANGE
        }
        function close() { paused = false; removeTip(); pendingAdvance.clear(); visitGeneration++; visitedFields = new WeakMap(); browserOnly = false; lesson = renderedContextDetail = null; browser = pendingFocus = null; focusTask = false; disclosures.clear(); pendingExit = null; reviewing = false; modeVisit = null; joinHandoff = null; finishDrag(true); stopSpeech(); focusedDemandLines.clear(); guidanceGeneration++; speechWarning = ''; active = false; offering = false; observer?.disconnect(); observer = null; sizeObserver?.disconnect(); clearHighlight(); root.clearTimeout(scheduled); scheduled = null; card?.remove(); card = body = cardAnchor = null; dragHandle = null; collapseButton = null; surface = null; ownerFrame = null; canvasPlacement = null; placementTarget = null; placementKey = ''; } // CHANGE: retire owned hint presentation without counting internal lifecycle closes.
        function show(options) { // CHANGE: a named section suspends rather than rewrites the full walkthrough.
            if (disposed) return; // NEW
            if (options?.section != null && !catalog.sections[options.section]?.standalone) return; // NEW: rejected requests must not restart or replace the active guide.
            if (!options?.section && !file()) return; // NEW: no-project entry points are absent; a stale unnamed request preserves the current interaction.
            browser = null; focusTask = false; // NEW: explicit help launchers always open task guidance.
            if (options?.section && catalog.sections[options.section]) {
                if (catalog.sections[options.section].group === 'Management') { authorityNeedsServices = true; scheduleAuthority(); } // NEW: explicit help opening retries previously unavailable services.
                if (!!contextual?.automatic === !!options.automatic && contextual?.context.ownerElement?.contains(options.context?.ownerElement) && contextual.context.ownerElement !== options.context.ownerElement) {
                    const { automatic, signature, section, context, parents = [] } = contextual;
                    contextual = { section: options.section, context: { ...options.context }, automatic: !!options.automatic, signature: options.signature, parents: [...parents, { section, context, automatic, signature }] };
                    returnFocus = options.launcher || returnFocus; stopSpeech(); clearHighlight(); render(); return; // NEW: keep the shared companion and parent state through native child forms.
                } // NEW
                const saved = contextual || suspended?.active ? suspended : { active, reviewing, pendingExit, paused }; // CHANGE
                close(); suspended = saved; returnFocus = options.launcher || (options.automatic ? null : document.activeElement !== document.body && document.activeElement); // CHANGE
                contextual = { section: options.section, context: { ...(options.context || {}), ownerElement: options.context?.ownerElement || null }, automatic: !!options.automatic, signature: options.signature };
                if (!options.automatic) preferences.collapsed = false;
                active = true;
                observe(); render(); return;
            }
            const saved = suspended; browserOnly = false; close(); contextual = suspended = returnFocus = null; preferences.collapsed = false; active = true; bindGarden(); if (saved?.active) { paused = !!saved.paused; reviewing = saved.reviewing; pendingExit = saved.pendingExit; } else resumeStage(); observe(); render(); // CHANGE
        }
        function resetIdentity() { // CHANGE
            dashboardDismissed = false; dashboardProgress = null; tipVisits = new WeakMap(); visits.clear();
            if (disposed) return; // NEW
            const authenticating = active && preferences.journey === 'invitee' && progress().stage === 'access' && !joinHandoff && currentSurface()?.querySelector('[data-quickstart-join="identity"], [data-quickstart-join="request"]'); // NEW
            close(); generation++; identity = userKey(); preferences = readPreferences(); contextKey = ''; notice = ''; scheduleDiscovery(); // CHANGE
            contextual = suspended = returnFocus = null; authorityGeneration++; authorityNeedsServices = true; managementRows.clear(); managementNotice?.remove(); managementNotice = null; root.dispatchEvent(new root.CustomEvent('trellisQuickstartHelpChanged'));  scheduleAuthority(); // CHANGE
            if (managementJoin?.identity !== identity) managementJoin = null; // NEW
            if (authenticating) { active = true; preferences.journey = 'invitee'; bindGarden(); progress().stage = 'access'; observe(); schedule(); } // NEW
        }
        function watchModel() { // NEW: files can replace the mxGraph model.
            if (observedModel === model()) return;
            observedModel?.removeListener?.(contextChanged); observedModel = model(); observedModel.addListener?.('change', contextChanged);
        }
        function opened() { // CHANGE
            dashboardDismissed = false; dashboardProgress = null; tipVisits = new WeakMap(); visits.clear();
            if (disposed) return; // NEW
            const handoff = joinHandoff; // CHANGE
            close(); generation++; watchModel(); identity = userKey(); preferences = readPreferences(); bindGarden(); // CHANGE
            contextual = suspended = returnFocus = null; authorityGeneration++; authorityNeedsServices = true; managementRows.clear(); root.dispatchEvent(new root.CustomEvent('trellisQuickstartHelpChanged'));  scheduleAuthority(); // CHANGE
            if (managementJoin && managementJoin.path !== pathKey(file()?.fileObject?.path)) managementJoin = null; // NEW
            contextKey = documentId() + ':' + pageId();
            if (handoff?.identity === identity && handoff.path === pathKey(file()?.fileObject?.path)) { // NEW
                joinHandoff = handoff; preferences.journey = 'invitee'; active = true; resumeStage(); observe(); schedule(); return; // NEW
            }
            if (file() && preferences.automatic !== false && !preferences.walkthroughFinished) { offering = true; observe(); schedule(); } // CHANGE: offers participate in the same session dismissal streak as contextual guides.
            scheduleDiscovery();
        }
        function contextChanged() { // NEW
            if (disposed) return; // NEW
            dashboardProgress = null;
            const next = documentId() + ':' + pageId();
            if (contextKey && next !== contextKey) { // CHANGE
                const handoff = joinHandoff; close(); contextual = suspended = null; visits.clear(); joinHandoff = handoff; generation++; contextKey = next; // CHANGE: fileLoaded validates the pending destination.
                dashboardDismissed = false; tipVisits = new WeakMap(); scheduleDiscovery();
            }
            schedule(); scheduleAuthority(); // CHANGE: accepted authority can change while the guide is closed.
        }

        const style = element('style'); style.textContent = '.trellis-quickstart-card{box-sizing:border-box;z-index:' + GRAPH_OVERLAY_Z.CONTROL + ';max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);display:flex;flex-direction:column;overflow:hidden;padding:10px;border:1px solid var(--trellis-control-border,#94a3b8);border-radius:8px;background:var(--trellis-surface-base,#F5F0E6);color:var(--trellis-surface-ink,#172033);box-shadow:0 4px 18px #0003;font:12px/1.45 Arial,sans-serif}.trellis-quickstart-card header{display:flex;align-items:center;gap:4px;flex:0 0 auto}.trellis-quickstart-body{min-height:0;overflow:auto;overflow-wrap:anywhere}.trellis-quickstart-card header strong{flex:1}.trellis-quickstart-card [data-trellis-quickstart-drag-handle]{flex:0 0 auto;width:18px;height:18px;padding:0;border:1px solid rgba(60,64,67,.35);border-radius:4px;background:color-mix(in srgb,var(--trellis-surface-base,#fff) 96%,transparent);box-shadow:0 1px 4px rgba(0,0,0,.20);cursor:move;color:var(--trellis-surface-ink,#3c4043);font:13px Arial,sans-serif;line-height:18px;text-align:center;pointer-events:auto;display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none}.trellis-quickstart-card [data-trellis-quickstart-drag-handle][hidden]{display:none}.trellis-quickstart-card [data-trellis-quickstart-drag-handle] img{width:16px;height:16px;display:block;pointer-events:none}.trellis-quickstart-dragging,.trellis-quickstart-dragging [data-trellis-quickstart-drag-handle]{cursor:grabbing;user-select:none}.trellis-quickstart-card label{display:block;margin:5px 0}.trellis-quickstart-card select{max-width:100%}.trellis-quickstart-card ol{padding-left:20px}.trellis-quickstart-card li .geBtn{border:0;text-align:left;white-space:normal;margin:1px;padding:3px}.trellis-quickstart-card [aria-current=true]{font-weight:bold;text-decoration:underline}.trellis-quickstart-target{outline:3px solid var(--trellis-blue-border,#2563eb)!important;outline-offset:3px;scroll-margin:12px}'; document.head.appendChild(style); // CHANGE: use beige with dark text in every theme; floating cards share the Trellis control layer.
        style.textContent += '.trellis-quickstart-card summary{cursor:pointer;padding:7px 2px}.trellis-quickstart-card details>div{padding:2px 0 6px}.trellis-quickstart-navigation{position:sticky;bottom:0;padding:8px 0 2px;background:var(--trellis-surface-base,#F5F0E6);border-top:1px solid var(--trellis-control-border,#94a3b8);margin-top:8px}.trellis-quickstart-navigation>div{margin-bottom:4px}.trellis-quickstart-browsing .trellis-quickstart-body{display:flex;flex-direction:column;gap:8px;overflow:hidden;max-height:min(560px,calc(100vh - 70px))}.trellis-quickstart-body[hidden]{display:none}.trellis-quickstart-topics{min-height:0;overflow:auto}.trellis-quickstart-topics details{border-top:1px solid var(--trellis-control-border,#94a3b8)}.trellis-quickstart-topics summary{font-weight:bold}.trellis-quickstart-topics [data-quickstart-topic]{display:block;box-sizing:border-box;width:100%;text-align:left;white-space:normal;margin:3px 0}'; // NEW: browse scrolls independently; task navigation retains a solid, visible footer.
        style.textContent += `
            .trellis-quickstart-inline {
                --tq-divider: var(--trellis-surface-border, #e2d9cc);
                --tq-muted: var(--trellis-surface-muted, #675f54);
                --tq-brand: color-mix(in srgb, var(--trellis-green-border, #308659) 70%, var(--trellis-surface-ink, #403c34));
                --tq-link: color-mix(in srgb, var(--trellis-blue-border, #2563eb) 75%, var(--trellis-surface-ink, #403c34));
                container: quickstart / inline-size;
                grid-column: 1/-1;
                flex: 0 0 auto;
                align-self: stretch;
                min-width: 0;
                box-sizing: border-box;
                font: 13px/1.4 Arial,sans-serif;
                color: var(--trellis-surface-ink, #403c34);
                background: var(--trellis-surface-base, #fffdfa);
                border-bottom: 1px solid var(--tq-divider);
                padding: 0 13px;
                overflow-wrap: anywhere;
                white-space: normal;
                text-align: left;
            }
            .trellis-quickstart-inline.tq-dashboard {border-top:1px solid var(--tq-divider);border-bottom:0;padding:5px 2px 0;background:none}
            .trellis-quickstart-inline * {box-sizing:border-box}
            .trellis-quickstart-inline [hidden] {display:none!important}
            .trellis-quickstart-inline :is(.tq-line,.tq-lead,.tq-end,.tq-progress,.tq-actions) {display:flex;align-items:center}
            .trellis-quickstart-inline .tq-line {min-height:38px;gap:10px;padding:3px 0}
            .trellis-quickstart-inline.tq-dashboard .tq-line {min-height:26px;padding:0}
            .trellis-quickstart-inline .tq-lead {color:var(--tq-brand);gap:6px;flex:none;white-space:nowrap}
            .trellis-quickstart-inline .tq-end {margin-left:auto;gap:18px;flex:none}
            .trellis-quickstart-inline .tq-summary {min-width:0}
            .trellis-quickstart-inline svg {width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;flex:none}
            .trellis-quickstart-inline .tq-lead svg {width:18px;height:18px;stroke-width:1.85}
            .trellis-quickstart-inline button[type=button] {
                display:inline-flex;align-items:center;justify-content:center;gap:3px;
                width:auto;height:auto;min-width:0;min-height:24px;margin:0;padding:3px 1px;
                background:transparent;color:var(--tq-link);border:0;box-shadow:none;
                font:12px/1.35 Arial,sans-serif;white-space:nowrap;cursor:pointer
            }
            .trellis-quickstart-inline button.tq-toggle {font-weight:600}
            .trellis-quickstart-inline button.tq-hide {color:var(--tq-muted)}
            .trellis-quickstart-inline button.tq-toggle[aria-expanded=true] svg {transform:rotate(180deg)}
            .trellis-quickstart-inline button:is(.tq-show,.tq-back) svg {order:-1}
            .trellis-quickstart-inline button[type=button]:hover:not(:disabled) {text-decoration:underline;text-underline-offset:3px}
            .trellis-quickstart-inline button:disabled {opacity:.45;cursor:default}
            .trellis-quickstart-inline .tq-extra {margin:0 0 7px 24px;max-height:30vh;overflow:auto}
            .trellis-quickstart-inline .tq-copy {max-width:83ch;color:var(--tq-muted);margin:0 0 6px;line-height:1.5;font-size:13px}
            .trellis-quickstart-inline .tq-actions {gap:8px 24px;flex-wrap:wrap;justify-content:space-between}
            .trellis-quickstart-inline .tq-progress {gap:14px;margin-left:auto}
            .trellis-quickstart-inline .tq-step {color:var(--tq-muted);font-size:12px;font-variant-numeric:tabular-nums}
            @container quickstart (max-width:620px) {
                .trellis-quickstart-inline .tq-line {display:grid;grid-template-columns:auto 1fr;gap:0 8px;padding:7px 0 8px}
                .trellis-quickstart-inline .tq-end {grid-column:2;grid-row:1;gap:13px}
                .trellis-quickstart-inline .tq-summary {grid-column:1/-1;grid-row:2;margin-left:24px}
                .trellis-quickstart-inline .tq-progress {gap:10px}
                .trellis-quickstart-inline .tq-actions {gap:3px 12px}
            }
            @container quickstart (max-width:330px) {
                .trellis-quickstart-inline :is(.tq-extra,.tq-summary) {margin-left:0}
                .trellis-quickstart-inline .tq-end {gap:8px}
                .trellis-quickstart-inline .tq-progress {justify-content:space-between;width:100%}
            }
            @container quickstart (max-width:235px) {
                .trellis-quickstart-inline .tq-line {display:flex;flex-wrap:wrap;gap:2px 8px}
                .trellis-quickstart-inline .tq-summary {width:100%;order:1}
                .trellis-quickstart-inline .tq-progress {gap:4px;flex-wrap:wrap}
            }
        `;
        /** Release background observers, subscriptions and pending reads when the owning graph is destroyed. */ // NEW
        const domRemovers = []; // CHANGE
        function listenQuickstart(target, name, handler, capture) { target.addEventListener(name, handler, capture); domRemovers.push(() => target.removeEventListener(name, handler, capture)); } // CHANGE
        function dispose() { // CHANGE
            root.clearTimeout(discoveryTimer); visits.clear(); // CHANGE
            if (disposed) return; disposed = true; authorityGeneration++; close(); helpObserver?.disconnect(); root.clearTimeout(authorityTimer); authorityTimer = null;
            observedModel?.removeListener?.(contextChanged); for (const unsubscribe of subscriptions) if (typeof unsubscribe === 'function') unsubscribe();
            domRemovers.splice(0).reverse().forEach(remove => remove()); graph.getSelectionModel?.().removeListener?.(selectionChanged); graph.view?.removeListener?.(schedule); ui.editor.removeListener?.(opened); ui.removeListener?.(contextChanged); // CHANGE
            managementNotice?.remove(); managementNotice = null; style.remove(); helpStyle.remove();
        }
        const api = { scriptUrl, show, open: openQuickstart, close: dismissGuide, dispose, registerSurface, captureTask, completeTask, getPreferences: () => ({ readAloud: !!preferences.readAloud, automatic: preferences.automatic !== false }), setPreferences, capture, record, recordPlanAction, recordPlantingAction, beginProjectJoin, endProjectJoin, getCompanion, refresh: schedule, getState: () => ({ active, offering, identity, preferences, section: contextual?.section || null, management: [...managementRows.values()].flat(), progress: progress(), completion: completions() }) }; // CHANGE
        if (root.__TRELLIS_QUICKSTART_TEST__) Object.assign(root.__trellisQuickstartTest, { followField }); // CHANGE
        api.offerFirstBed = offerFirstBed;
        graph.__trellisQuickstart = api; root.Trellis = root.Trellis || {}; root.Trellis.quickstart = api;
        ui.actions.addAction('trellisQuickstart', openQuickstart).label = 'Quickstart';
        const help = ui.menus?.get('help') || ui.menus?.get('extras');
        if (help) { const original = help.funct; help.funct = function (menu, parent) { original.apply(this, arguments); ui.menus.addMenuItems(menu, ['-', 'trellisQuickstart'], parent); }; } // CHANGE: re-evaluate Quickstart availability on every Help/Extras menu opening.
        graph.getSelectionModel?.().addListener('change', selectionChanged);
        watchModel(); graph.view?.addListener('scaleAndTranslate', schedule);
        ui.editor.addListener?.('fileLoaded', opened); ui.addListener?.('pageSelected', contextChanged);
        for (const event of ['trellisUsersSessionChanged', 'trellisUsersStoreChanged']) listenQuickstart(root, event, () => { if (identity !== userKey()) resetIdentity(); else { schedule(); scheduleAuthority(); scheduleDiscovery(); } }); // CHANGE
        subscriptions.push(personalPreferences.subscribe(reason => { if (reason.identity) { if (identity!==userKey()) resetIdentity(); } })); // NEW
        subscriptions.push(root.trellisIdentity?.onStatus(value => { if (disposed) return; identityStatusGeneration++; portableIdentity = value.session?.identityId || null; if (identity !== userKey()) resetIdentity(); })); // CHANGE
        for (const event of ['yearFilterChanged', 'trellisIrrigationModeChanged', 'trellisSharingStatusChanged']) listenQuickstart(root, event, schedule); // CHANGE
        listenQuickstart(root, 'trellisSharingStatusChanged', scheduleAuthority); // NEW
        listenQuickstart(root, 'trellisManagementChanged', event => { if (event.detail?.confirmedInvitation) confirmedManagementProjects.set('project:' + documentId(), event.detail.identityId ? 'identity:' + event.detail.identityId : userKey()); authorityNeedsServices = true; scheduleAuthority(); }); // CHANGE
        listenQuickstart(root, 'storage', event => { // NEW: matching windows share local choices without touching the mounted host.
            if (disposed) return; // NEW
            if (event.key !== null && !event.key.startsWith(personalPreferences.bucket('quickstart-v2',[],{global:true}).key('').slice(0,-2))) return; // CHANGE
            unsavedPreferences.delete(identity); preferences = readPreferences(); root.dispatchEvent(new root.CustomEvent('trellisQuickstartHelpChanged'));  schedule(); scheduleDiscovery(); renderManagementNotice(); // CHANGE: a confirmed write from another window replaces the local display snapshot.
        });
        if (root.ResizeObserver) sizeObserver = new root.ResizeObserver(schedule); // CHANGE: owner and card dimensions may change without style mutations.
        listenQuickstart(root, 'resize', schedule);
        for (const type of ['input', 'change']) listenQuickstart(document, type, event => { if (active && event.target.closest?.('[data-quickstart-surface],[data-quickstart-section],[data-quickstart-form]') && !tip?.root.contains(event.target) && !card?.contains(event.target)) schedule(); }, true); // NEW
        listenQuickstart(document, 'pointerdown', event => { if (event.isTrusted) { inputIntent = event.target; followField(event.target, true, false); root.setTimeout(() => { inputIntent = null; }, 0); } }, true); // CHANGE
        listenQuickstart(document, 'keydown', event => { if (event.isTrusted && event.key === 'Tab') { inputIntent = 'tab'; root.setTimeout(() => { inputIntent = null; }, 0); } }, true); // CHANGE
        listenQuickstart(document, 'focusin', event => { const deliberate = inputIntent === 'tab' || inputIntent && (inputIntent === event.target || inputIntent.contains?.(event.target)); inputIntent = null; if (deliberate) followField(event.target, true, false); }, true); // CHANGE
        for (const type of ['input', 'change']) listenQuickstart(document, type, event => { // CHANGE
            if (!event.isTrusted) return; const node = event.target, visit = visitGeneration; // NEW
            root.setTimeout(() => { if (!disposed && visit === visitGeneration && node.isConnected) followField(node, true, type === 'change'); }, 0); // NEW: native handlers must update their model before group validation reads it.
        }, true); // CHANGE
        listenQuickstart(document, 'click', event => { // CHANGE
            if (!event.isTrusted || tip?.root.contains(event.target) || card?.contains(event.target)) return; const guide = teachingGuide(); if (!guide) return; // CHANGE
            const step = teachingSteps(guide).find(item => item.completion.kind === 'inspect' && teachingNodes(guide, item).some(node => node.contains(event.target))); // CHANGE
            if (!step) return; const owner = guide.owner, before = owner.dataset.quickstartTab; // CHANGE
            const token = captureTask('inspect:' + step.id, owner);
            const selection = '[aria-selected="true"],[aria-pressed="true"],[aria-expanded="true"],details[open]';
            const alreadySelected = !!event.target.closest?.(selection);
            root.setTimeout(() => { // CHANGE
                if (!active || teachingGuide()?.owner !== owner || !visible(owner)) return; // CHANGE
                if (owner.dataset.quickstartTab !== before || !alreadySelected && event.target.closest?.(selection)) completeTask(token);
            }, 0); // CHANGE
        }, true); // CHANGE
        listenQuickstart(document, 'visibilitychange', () => { if (document.hidden) stopSpeech(); schedule(); }); // CHANGE
        listenQuickstart(document, 'focusin', event => { // NEW: remember native demand-line focus without retaining replaced DOM controls.
            if (tip?.root.contains(event.target)) return;
            if (contextual && event.target.closest?.('[data-quickstart-section],[data-quickstart-surface],[data-quickstart-form]') && !card?.contains(event.target)) schedule(); // NEW
            if (!active) return; const node = event.target, owner = node.closest?.('[data-quickstart-surface="plan"]'); // NEW
            if (!owner || owner !== planSurface()) return; // NEW
            const route = node.dataset.yearPlanDemandLineId ? 'sales' : 'self', lineId = node.dataset.yearPlanDemandLineId || node.dataset.yearPlanSelfLineId; // NEW
            if (!lineId) return; const cropId = owner.dataset.quickstartCrop || '', line = owner.__trellisQuickstartView?.getDemandLines(route).find(item => String(item.id) === lineId); // NEW
            if (line && String(line.cropId) !== cropId) return; // NEW
            focusedDemandLines.set(demandFocusKey(owner, route, cropId), lineId); schedule(); // NEW
        }); // NEW
        listenQuickstart(root, 'scroll', event => { if (!card?.contains(event.target)) schedule(); }, true); // CHANGE
        listenQuickstart(root, 'keydown', event => { // CHANGE: installed before workflow handlers, including nested picker window-capture handlers.
            if (dragging && event.key === 'Escape') { event.stopImmediatePropagation(); mxEvent.consume(event); finishDrag(true); } // CHANGE
        }, true); // CHANGE
        listenQuickstart(root, 'beforeunload', dispose); const destroyQuickstartGraph = graph.destroy; graph.destroy = function () { dispose(); return destroyQuickstartGraph.apply(this, arguments); }; // CHANGE // CHANGE
        const helpStyle = element('style'); helpStyle.textContent = '.trellis-management-notice{position:fixed;bottom:16px;right:16px;max-width:min(360px,calc(100vw - 32px));padding:12px;background:var(--trellis-surface-base,#fffdf5);color:var(--trellis-surface-ink,#172033);border:1px solid #94a3b8;border-radius:8px;box-shadow:0 4px 18px #0003;z-index:10020;font:12px/1.45 Arial,sans-serif}'; document.head.appendChild(helpStyle); // CHANGE: contextual launchers share the standard rounded rectangle radius.
        identity = userKey(); preferences = readPreferences(); root.dispatchEvent(new root.CustomEvent('trellisQuickstartHelpChanged'));  if (file()) opened(); // CHANGE
        helpObserver = new MutationObserver(records => { // NEW: registrations remain discoverable while onboarding is closed or suppressed.
            if (disposed) return; // NEW
            const relevant = records.some(record => !tip?.root.contains(record.target) && !card?.contains(record.target) && !managementNotice?.contains(record.target)
                && (record.attributeName !== 'class' || ownerClassChanged(record)));
            if (!relevant) return;
            // Attach a new row before the first paint. A delayed insert can move a field between
            // pointer down and release. Keep ordinary draft edits on the batched refresh path.
            const mounted = preferences.automatic !== false && (!active || contextual?.automatic) && records.some(record =>
                ['data-quickstart-section', 'data-quickstart-surface', 'data-quickstart-form', 'data-quickstart-registered', 'data-settings-tab'].includes(record.attributeName) ||
                [...record.addedNodes].some(node => node.nodeType === 1 && (node.matches(SURFACES) || node.querySelector(SURFACES))));
            if (mounted) {
                root.clearTimeout(discoveryTimer);
                discoverSections();
                if (offering || contextual?.automatic) { root.clearTimeout(scheduled); render(); }
            } else { scheduleDiscovery(); schedule(); }
            renderManagementNotice();
        });
        helpObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'data-quickstart-crop', 'data-quickstart-object', 'data-quickstart-section', 'data-quickstart-surface', 'data-quickstart-form', 'data-quickstart-tab', 'data-quickstart-registered', 'data-settings-tab', 'style', 'hidden', 'aria-hidden', 'open'] }); scheduleDiscovery(); scheduleAuthority(); // CHANGE
        const serviceAuthorityChanged = () => { authorityNeedsServices = true; scheduleAuthority(); }; // NEW
        subscriptions.push(root.trellisGardenCommunities?.onStatus?.(serviceAuthorityChanged), root.trellisExchange?.onStatus?.(serviceAuthorityChanged)); // CHANGE
        const discoveryGeneration = identityStatusGeneration; // NEW
        root.trellisIdentity?.getSession?.().then(session => { if (disposed || discoveryGeneration !== identityStatusGeneration) return; portableIdentity = session?.identityId || null; if (identity !== userKey()) opened(); }).catch(() => {}); // CHANGE
    });
})(window);
