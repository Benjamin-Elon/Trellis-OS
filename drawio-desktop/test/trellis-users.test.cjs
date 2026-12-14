const identityFixture = require('./helpers/project-identity-fixture.cjs'); // CHANGE: select authenticated identities in permission fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const projectRoot = path.resolve(__dirname, "..");
const pluginPath = path.join(projectRoot, "drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js");

/** Exercise comment model authorization with the production sanitizer and lifecycle policy from a real mxGraph. */ // CHANGE
function commentPolicyHarness(t) { // CHANGE
    const harness = loadUsersPlugin(), details = require('./helpers/object-details-harness.cjs')(t); // CHANGE
    harness.context.window.TrellisDetailsCore = details.core; // CHANGE
    return { ...harness, core: details.core, users: harness.context.window.Trellis.users }; // CHANGE
} // CHANGE

function commentRecord(user, time, extra = {}) { // CHANGE
    return { id: 'comment-1', authorUserId: user.id, authorName: user.name, html: '<p>Question</p>', createdAt: time, updatedAt: time, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, ...extra }; // CHANGE
} // CHANGE
function nativeCommentEdit(harness, raw, attribute = false) { // CHANGE
    const previous = harness.card.value.cloneNode(true), oldRaw = previous.getAttribute('trellis_comments_json') || ''; // CHANGE
    if (raw) harness.card.setAttribute('trellis_comments_json', raw); else harness.card.removeAttribute('trellis_comments_json'); // CHANGE
    return attribute ? { constructor: { name: 'mxCellAttributeChange' }, cell: harness.card, attribute: 'trellis_comments_json', previous: oldRaw, value: raw } : { constructor: { name: 'mxValueChange' }, cell: harness.card, previous, value: harness.card.value }; // CHANGE
} // CHANGE

test('comment model guard rejects spoofed authors and admin rewrites through both native change forms', t => { // CHANGE
    const h = commentPolicyHarness(t); identityFixture.seedProject(h.users, 'Alice'); h.users.stampCreatedOwner(h.module); const alice = h.users.getCurrentUser(), bob = identityFixture.addMember(h.users, 'Bob', false).user; // CHANGE
    const encode = item => JSON.stringify({ version: 1, comments: [item] }); // CHANGE
    for (const attribute of [false, true]) { // CHANGE
        h.card.removeAttribute('trellis_comments_json'); // CHANGE
        const own = commentRecord(alice, Date.now()); assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode(own), attribute)), true); // CHANGE
        h.card.removeAttribute('trellis_comments_json'); // CHANGE
        assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode(commentRecord(bob, Date.now())), attribute)), false, 'admin cannot impersonate another author'); // CHANGE
        const before = commentRecord(bob, Date.now() - 2000); h.card.setAttribute('trellis_comments_json', encode(before)); // CHANGE
        assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode({ ...before, html: '<p>Admin rewrite</p>', updatedAt: Date.now() }), attribute)), false); // CHANGE
        h.card.setAttribute('trellis_comments_json', encode(before)); // CHANGE
        assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode({ ...before, resolvedAt: Date.now(), resolvedByUserId: alice.id, resolvedByName: alice.name }), attribute)), true); // CHANGE
    } // CHANGE
}); // CHANGE

test('comment model guard enforces retention and rejects malformed data and combined ownership bypasses', t => { // CHANGE
    const h = commentPolicyHarness(t); identityFixture.seedProject(h.users, 'Alice'); const alice = h.users.getCurrentUser(), now = Date.now(), old = commentRecord(alice, now - h.core.COMMENT_RETENTION_MS - 10000); // CHANGE
    const encode = item => JSON.stringify({ version: 1, comments: [item] }); // CHANGE
    const recent = { ...old, resolvedAt: now - 1000, resolvedByUserId: alice.id, resolvedByName: alice.name }; h.card.setAttribute('trellis_comments_json', encode(recent)); // CHANGE
    assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, '')), false); // CHANGE
    const retained = { ...recent, resolvedAt: now - h.core.COMMENT_RETENTION_MS }; h.card.setAttribute('trellis_comments_json', encode(retained)); // CHANGE
    assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, '')), true); // CHANGE
    h.card.setAttribute('trellis_comments_json', '{"version":9,"comments":[]}'); assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, '')), false); // CHANGE
    const bob = identityFixture.addMember(h.users, 'Bob', false).user, other = commentRecord(bob, now - 1000); h.card.setAttribute('trellis_comments_json', encode(other)); // CHANGE
    const previous = h.card.value.cloneNode(true); h.card.setAttribute(h.users.attrs.owner, alice.id); h.card.setAttribute('trellis_comments_json', encode({ ...other, html: '<p>Changed by owner transfer</p>', updatedAt: Date.now() })); // CHANGE
    assert.equal(h.users._test.changeAllowed({ constructor: { name: 'mxValueChange' }, cell: h.card, previous, value: h.card.value }), false); // CHANGE
}); // CHANGE

test('disabled Users reject comment mutations at the model boundary while ordinary edits and history replay retain host behavior', t => { // CHANGE
    const h = commentPolicyHarness(t); let rejected = 0; // CHANGE
    const actor = { id: 'anonymous', name: 'Anonymous' }, raw = JSON.stringify({ version: 1, comments: [commentRecord(actor, Date.now())] }); // CHANGE
    const change = nativeCommentEdit(h, raw); h.model.fireChange({ changes: [change], undo() { rejected++; } }); assert.equal(rejected, 1); // CHANGE
    h.model.fireChange({ changes: [{ constructor: { name: 'mxGeometryChange' }, cell: h.card }], undo() { rejected++; } }); assert.equal(rejected, 1); // CHANGE
    h.model.fireChange({ undone: true, changes: [change], undo() { rejected++; } }); assert.equal(rejected, 1); // CHANGE
}); // CHANGE

test('task comments reuse task-detail grants while retaining their own author guard', t => { // CHANGE
    const h = commentPolicyHarness(t); identityFixture.seedProject(h.users, 'Alice'); h.module.style = 'module=1'; h.users.stampCreatedOwner(h.module); // CHANGE
    const bob = identityFixture.addMember(h.users, 'Bob', false).user; h.card.setAttribute('kanban_card', '1'); // CHANGE
    const board = appendChild(h.module, makeXmlCell(h.document, 'comment-board', { board_key: 'KANBAN_BOARD' })), lane = appendChild(board, makeXmlCell(h.document, 'comment-lane', { lane_key: 'TODO' })); // CHANGE
    h.module.children.splice(h.module.children.indexOf(h.card), 1); appendChild(lane, h.card); // CHANGE
    const planting = appendChild(h.module, makeXmlCell(h.document, 'comment-planting', { tiler_group: '1', [h.users.attrs.owner]: bob.id })); linkCells(planting, h.card); // CHANGE
    assert.equal(h.users.setScopeGrant(h.module, { userId: bob.id, preset: 'gardener' }).ok, true); h.users.clearSession(); identityFixture.signIn(h.users, 'Bob'); // CHANGE
    assert.equal(h.users.canEditTaskDetails(h.card), true); assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, JSON.stringify({ version: 1, comments: [commentRecord(bob, Date.now())] }))), true); // CHANGE
}); // CHANGE

test('native alert flags use comment moderation and reject disguised rewrites, combined actions and schema downgrade', t => { // CHANGE
    const h = commentPolicyHarness(t); identityFixture.seedProject(h.users, 'Alice'); h.users.stampCreatedOwner(h.module); // CHANGE
    const bob = identityFixture.addMember(h.users, 'Bob', false).user, item = commentRecord(bob, Date.now() - 2000, { isAlert: false }), encode = records => JSON.stringify({ version: 2, comments: records }); // CHANGE
    for (const attribute of [false, true]) { // CHANGE
        const before = encode([item]); h.card.setAttribute('trellis_comments_json', before); // CHANGE
        assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode([{ ...item, isAlert: true }]), attribute)), true, 'admins may flag another author without changing text'); // CHANGE
        for (const extra of [{ html: '<p>Rewritten by admin</p>', updatedAt: Date.now() }, { updatedAt: Date.now() }, { resolvedAt: Date.now(), resolvedByUserId: h.users.getCurrentUser().id, resolvedByName: 'Alice' }, { isAlert: 'true' }]) { // CHANGE
            h.card.setAttribute('trellis_comments_json', before); assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode([{ ...item, isAlert: true, ...extra }]), attribute)), false); // CHANGE
        } // CHANGE
        const second = { ...item, id: 'comment-2' }; h.card.setAttribute('trellis_comments_json', encode([item, second])); // CHANGE
        assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode([{ ...item, isAlert: true }, { ...second, isAlert: true }]), attribute)), false); // CHANGE
        const { isAlert, ...legacy } = item; h.card.setAttribute('trellis_comments_json', before); // CHANGE
        assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, JSON.stringify({ version: 1, comments: [legacy] }), attribute)), false); // CHANGE
    } // CHANGE
}); // CHANGE

test('task-detail grants permit authored alerts but object access and other authors remain protected', t => { // CHANGE
    const h = commentPolicyHarness(t); identityFixture.seedProject(h.users, 'Alice'); h.module.style = 'module=1'; h.users.stampCreatedOwner(h.module); // CHANGE
    const alice = h.users.getCurrentUser(), bob = identityFixture.addMember(h.users, 'Bob', false).user; h.card.setAttribute('kanban_card', '1'); // CHANGE
    const board = appendChild(h.module, makeXmlCell(h.document, 'alerts-board', { board_key: 'KANBAN_BOARD' })), lane = appendChild(board, makeXmlCell(h.document, 'alerts-lane', { lane_key: 'TODO' })); // CHANGE
    h.module.children.splice(h.module.children.indexOf(h.card), 1); appendChild(lane, h.card); // CHANGE
    const planting = appendChild(h.module, makeXmlCell(h.document, 'alerts-planting', { tiler_group: '1', [h.users.attrs.owner]: bob.id })); linkCells(planting, h.card); // CHANGE
    assert.equal(h.users.setScopeGrant(h.module, { userId: bob.id, preset: 'gardener' }).ok, true); h.users.clearSession(); identityFixture.signIn(h.users, 'Bob'); // CHANGE
    const encode = item => JSON.stringify({ version: 2, comments: [item] }), own = commentRecord(bob, Date.now(), { isAlert: true }); // CHANGE
    assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode(own))), true); // CHANGE
    h.card.setAttribute('trellis_comments_json', encode(own)); assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode({ ...own, isAlert: false }), true)), true); // CHANGE
    const other = commentRecord(alice, Date.now() - 1000, { isAlert: false }); h.card.setAttribute('trellis_comments_json', encode(other)); // CHANGE
    assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode({ ...other, isAlert: true }))), false, 'a task editor cannot flag another author without ownership or admin rights'); // CHANGE
    h.card.setAttribute('trellis_comments_json', encode(own)); h.users.clearSession(); assert.equal(h.users._test.changeAllowed(nativeCommentEdit(h, encode({ ...own, isAlert: false }))), false); // CHANGE
}); // CHANGE

class TestCell {
    constructor(id, value = null, style = "") {
        this.id = id;
        this.value = value;
        this.style = style;
        this.children = [];
        this.vertex = true;
    }
    getId() { return this.id; }
    getAttribute(key) { return this.value && this.value.nodeType === 1 ? this.value.getAttribute(key) : null; }
    setAttribute(key, value) { if (this.value && this.value.nodeType === 1) this.value.setAttribute(key, value); }
    removeAttribute(key) { if (this.value && this.value.nodeType === 1) this.value.removeAttribute(key); }
}

class TestModel {
    constructor(root) {
        this.root = root;
        this.listeners = new Map();
        this.cells = new Map();
        this.index(root);
    }
    index(cell) { cell.model = this; this.cells.set(cell.id, cell); (cell.children || []).forEach(child => this.index(child)); }
    getRoot() { return this.root; }
    getParent(cell) { return cell && cell.parent ? cell.parent : null; }
    getChildCount(cell) { return cell && cell.children ? cell.children.length : 0; }
    getChildAt(cell, index) { return cell.children[index]; }
    getCell(id) { return this.cells.get(id) || null; }
    beginUpdate() {}
    endUpdate() {}
    setValue(cell, value) { this.setValueCalls = (this.setValueCalls || 0) + 1; cell.value = value; }
    addListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(fn); }
    fireChange(edit) { (this.listeners.get("change") || []).forEach(fn => fn(this, { getProperty: key => key === "edit" ? edit : null })); }
}

function appendChild(parent, child) {
    child.parent = parent;
    parent.children.push(child);
    if (parent.model) parent.model.index(child);
    return child;
}

function linkCells(left, right) {
    [
        [left, right],
        [right, left]
    ].forEach(([source, target]) => {
        const ids = new Set(String(source.getAttribute("linkedTo") || "").split(",").map(part => part.trim()).filter(Boolean));
        ids.add(target.id);
        source.setAttribute("linkedTo", Array.from(ids).join(","));
    });
}

function installGardenRoleModuleApi(harness) {
    harness.graph.__trellisModules = {
        ensureGardenTeamModule(garden) {
            const existingId = garden.getAttribute("trellis_team_module_id");
            const existing = existingId && harness.model.getCell(existingId);
            if (existing) return existing;
            const team = appendChild(harness.layer, makeXmlCell(harness.document, "team-" + garden.id, { label: (garden.getAttribute("label") || "Garden") + " Team", team_module: "1", trellis_garden_module_id: garden.id }));
            team.style = "module=1";
            garden.setAttribute("trellis_team_module_id", team.id);
            linkCells(garden, team);
            return team;
        },
        createRoleCard(team, x, y) {
            const role = appendChild(team, new TestCell("role-" + team.id + "-" + (team.children.length + 1), makeXmlCell(harness.document, "role-value", { label: "Role" }).value, "shape=swimlane;role_card=1;role_card_version=2;"));
            appendChild(role, new TestCell(role.id + "-name", "", "shape=rectangle;role_name=1;"));
            appendChild(role, new TestCell(role.id + "-title", "", "shape=rectangle;role_title=1;"));
            appendChild(role, new TestCell(role.id + "-contact", "", "shape=rectangle;role_contact=1;"));
            role.createdAt = { x, y };
            return role;
        },
        addReciprocalLink: linkCells,
        applyModuleMargins(moduleCell, opts) {
            harness.moduleMarginCalls = harness.moduleMarginCalls || [];
            harness.moduleMarginCalls.push({ moduleCell, opts });
        }
    };
}

function roleFieldText(roleCard, flag) {
    const field = (roleCard.children || []).find(child => String(child.style || "").includes(flag + "=1"));
    return field && field.value && field.value.nodeType === 1 ? field.value.getAttribute("label") : (field ? field.value : "");
}

function makeXmlCell(document, id, attrs = {}) {
    const node = document.implementation.createDocument("", "", null).createElement("object");
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    return new TestCell(id, node);
}

function makeTeamSectionCell(harness, users, id, label, attrs = {}) {
    const section = makeXmlCell(harness.document, id, Object.assign({ label, [users.attrs.teamSection]: "1", [users.attrs.teamId]: id }, attrs)); // NEW
    section.style = "swimlane;trellis_team_section=1;"; // NEW
    return section; // NEW
} // NEW

function loadUsersPlugin(options = {}) {
    const dom = new JSDOM("<!doctype html><body><div id='host'><div id='graph'></div></div></body>", { url: "https://app.test/" });
    const document = dom.window.document;
    Object.defineProperty(dom.window, "innerWidth", { configurable: true, value: 1024 });
    Object.defineProperty(dom.window, "innerHeight", { configurable: true, value: 768 });
    const root = new TestCell("root");
    const layer = appendChild(root, makeXmlCell(document, "layer", { label: "Layer" }));
    const module = appendChild(layer, makeXmlCell(document, "module", { label: "Module" }));
    const card = appendChild(module, makeXmlCell(document, "card", { label: "Card" }));
    const outside = appendChild(layer, makeXmlCell(document, "outside", { label: "Outside" }));
    const model = new TestModel(root);
    const graphListeners = new Map();
    const editorListeners = new Map();
    const timers = [];
    let nextTimerId = 1, timerTime = 0; // CHANGE: opt-in controlled time preserves existing fixture timing by default.
    function setTestTimeout(fn, delay) {
        const ms = Number(delay) || 0;
        if (ms <= 0 && !options.controlledTimers) { fn(); return 0; } // CHANGE
        const timer = { id: nextTimerId++, fn, delay: ms, due: timerTime + ms, cleared: false }; // CHANGE
        timers.push(timer);
        return timer.id;
    }
    function clearTestTimeout(id) {
        const timer = timers.find(entry => entry.id === id);
        if (timer) timer.cleared = true;
    }
    function flushTimers() {
        const pending = timers.splice(0, timers.length);
        pending.forEach(timer => { if (!timer.cleared) timer.fn(); });
    }
    function pendingTimers() { return timers.filter(timer => !timer.cleared); }
    function advanceTimers(ms) { // NEW: run elapsed callbacks in browser order without consuming later deadlines.
        const target = timerTime + ms; // NEW
        for (;;) { // NEW
            const timer = timers.filter(entry => !entry.cleared && entry.due <= target).sort((a, b) => a.due - b.due || a.id - b.id)[0]; // NEW
            if (!timer) break; timerTime = timer.due; timer.cleared = true; timer.fn(); // NEW
        } // NEW
        timerTime = target; // NEW
    } // NEW
    const graph = {
        container: document.getElementById("graph"),
        getModel() { return model; },
        getDefaultParent() { return layer; },
        getSelectionCell() { return graph.selectedCells && graph.selectedCells.length ? graph.selectedCells[0] : (graph.selected || null); },
        getSelectionCells() { return graph.selectedCells || (graph.selected ? [graph.selected] : []); },
        setSelectionCell(cell) { graph.selected = cell; graph.selectedCells = cell ? [cell] : []; },
        setSelectionCells(cells) { graph.selectedCells = (cells || []).filter(Boolean); graph.selected = graph.selectedCells[0] || null; },
        getSelectionModel() { return { addListener() {} }; },
        addListener(name, fn) { if (!graphListeners.has(name)) graphListeners.set(name, []); graphListeners.get(name).push(fn); },
        setEnabled(value) { graph.enabled = value; },
        refresh() { graph.refreshed = true; }
    };
    const actions = {};
    const toolbarContainer = document.createElement("div");
    document.body.insertBefore(toolbarContainer, document.body.firstChild);
    if (options.historyButton) {
        const history = document.createElement("button");
        history.className = "geButton trellis-changemap-history-button";
        history.textContent = "History";
        toolbarContainer.appendChild(history);
    }
    const ui = {
        editor: {
            graph,
            addListener(name, fn) { if (!editorListeners.has(name)) editorListeners.set(name, []); editorListeners.get(name).push(fn); },
            setGraphXml(node) {
                ui.setGraphXmlCalls = (ui.setGraphXmlCalls || 0) + 1;
                const edit = ui.setGraphXmlEdit || { changes: [{ constructor: { name: "mxChildChange" }, child: module, parent: layer }], undo() { ui.setGraphXmlUndone = true; } };
                model.fireChange(edit);
                ui.setGraphXmlNode = node;
            }
        },
        actions: { addAction(id, fn) { actions[id] = { funct: fn }; } },
        menus: { get() { return null; }, addMenuItems() {} },
        toolbarContainer,
        alerts: [],
        lastDialog: null,
        lastDialogArgs: null,
        alert(message) { ui.alerts.push(String(message || "")); },
        hideDialog() {
            if (ui.dialog && ui.dialog.bg && ui.dialog.bg.parentNode) ui.dialog.bg.parentNode.removeChild(ui.dialog.bg);
            if (ui.dialog && ui.dialog.container && ui.dialog.container.parentNode) ui.dialog.container.parentNode.removeChild(ui.dialog.container);
            ui.dialog = null;
            ui.lastDialog = null;
        },
        showDialog(node, width, height, modal, closable) {
            const bg = document.createElement("div");
            const container = document.createElement("div");
            container.appendChild(node);
            document.body.appendChild(bg);
            document.body.appendChild(container);
            ui.dialog = { bg, container };
            ui.lastDialog = node;
            ui.lastDialogArgs = { node, width, height, modal, closable };
        },
        fileLoaded(file) { ui.loadedFile = file; (editorListeners.get("fileLoaded") || []).forEach(fn => fn()); },
        getCurrentFile() { return ui.currentFile === null ? null : ui.currentFile || ui.fixtureFile; } // CHANGE
    };
    ui.fixtureFile = {}; // CHANGE: authentication gates exercise an opened document.
    const testConsole = Object.prototype.hasOwnProperty.call(options, "console") ? options.console : console;
    const context = {
        window: dom.window, document, console: testConsole, Promise, Error, String, Number, Math, Date, Set, Map, JSON,
        setTimeout: setTestTimeout,
        clearTimeout: clearTestTimeout,
        Draw: { loadPlugin(callback) { callback(ui); } },
        mxEvent: { CHANGE: "change" },
        mxUtils: { createXmlDocument() { return document.implementation.createDocument("", "", null); } }
    };
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js/trellis-popup.js'), 'utf8'), context); // NEW: Garden access exercises the production popup path.
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js/trellis-personal-profile.js'), 'utf8'), context); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, "drawio/src/main/webapp/js/trellis-permission-core.js"), "utf8"), context); // NEW
    if (options.identityBridge) context.window.trellisIdentity = options.identityBridge; // CHANGE: exercise real native status subscriptions.
    vm.runInNewContext(fs.readFileSync(pluginPath, "utf8"), context, { filename: pluginPath });
    identityFixture.register(context.window.Trellis.users, context.window, graph); // CHANGE
    const loginButton = document.querySelector(".trellis-users-login-button");
    if (loginButton) loginButton.getBoundingClientRect = () => ({ left: 850, right: 910, top: 10, bottom: 34, width: 60, height: 24 });
    return { context, document, graph, model, layer, module, card, outside, actions, ui, toolbarContainer, editorListeners, flushTimers, pendingTimers, advanceTimers, get lastDialog() { return ui.lastDialog; } }; // CHANGE
}

function buttonByText(document, text) {
    return Array.from(document.querySelectorAll("button")).find(button => button.textContent === text);
}

function buttonByTextIn(root, text) {
    return Array.from(root.querySelectorAll("button")).find(button => button.textContent === text);
}

function inputByPlaceholder(document, text) {
    return Array.from(document.querySelectorAll("input")).find(input => input.placeholder === text);
}

function authOverlays(document) {
    return Array.from(document.querySelectorAll(".trellis-users-access-unavailable"));
}

function resetUiNotifications(harness) {
    harness.ui.alerts = [];
    if (harness.ui.dialog) harness.ui.hideDialog();
    harness.ui.dialog = null;
    harness.ui.lastDialog = null;
    harness.ui.lastDialogArgs = null;
    const users = harness.context.window.Trellis && harness.context.window.Trellis.users;
    if (users && users._test && users._test.closeRejectedEditPopover) users._test.closeRejectedEditPopover();
}

function rejectedPopover(document) {
    return document.querySelector(".trellis-users-rejected-edit-popover");
}
test('project-name edits require an admin even when a regular user owns the metadata cell', () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); identityFixture.addMember(users, 'Bob', false); users.clearSession(); identityFixture.signIn(users, 'Bob'); // NEW
    h.layer.value.setAttribute('trellis_owner_user_id', users.getCurrentUser().id); // NEW
    const previous = h.layer.value.cloneNode(true); h.layer.value.setAttribute('trellis_project_name', 'Forged name'); let undone = false; // NEW
    h.model.fireChange({ changes: [{ constructor: { name: 'mxValueChange' }, cell: h.layer, previous, value: h.layer.value }], undo() { undone = true; } }); // NEW
    assert.equal(undone, true); // NEW
}); // NEW

function fireGraphPointer(harness, x, y, type = "mousemove") {
    const evt = new harness.context.window.MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
    harness.graph.container.dispatchEvent(evt);
}

function peopleSection(document, title) { // CHANGE: identify the section by its visible heading.
    return Array.from(document.querySelectorAll('[data-trellis-surface="header"]')).find(heading => heading.textContent === title)?.parentNode; // CHANGE
}

function selectByOptionText(document, text) {
    return Array.from(document.querySelectorAll("select")).find(select => Array.from(select.options || []).some(option => option.textContent === text));
}

function checkboxByLabel(document, text) {
    return labelByText(document, text)?.querySelector("input[type='checkbox']") || null;
}

function accessRowByUserId(document, userId) {
    return document.querySelector('.trellis-users-access-row[data-trellis-users-user-id="' + userId + '"]');
}

function openGardenAccessPopover(document, userId) {
    const dropdown = document.querySelector('.trellis-users-garden-access-dropdown[data-trellis-users-user-id="' + userId + '"]');
    assert.ok(dropdown);
    const button = dropdown.querySelector(".trellis-users-garden-access-button");
    assert.ok(button);
    if (button.getAttribute("aria-expanded") !== "true") button.click();
    const reopened = document.querySelector('.trellis-users-garden-access-dropdown[data-trellis-users-user-id="' + userId + '"]');
    assert.ok(reopened);
    return reopened;
}

function gardenAccessRow(document, userId, gardenId) {
    const selector = '.trellis-users-garden-access-row[data-trellis-users-user-id="' + userId + '"]' + (gardenId ? '[data-trellis-users-garden-id="' + gardenId + '"]' : '');
    return document.querySelector(selector);
}

function labelByText(root, text) {
    return Array.from(root.querySelectorAll("label")).find(label => label.textContent.trim() === text) || null;
}

function checkboxByLabelIn(root, text) {
    return labelByText(root, text)?.querySelector("input[type='checkbox']") || null;
}

test("disabled diagrams do not prompt or block edits", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    assert.equal(users.isEnabled(), false);
    assert.equal(harness.document.querySelector(".trellis-users-access-unavailable"), null);
    assert.ok(harness.document.querySelector(".trellis-users-login-button"));
    assert.equal(users.canEditCell(harness.card), true);
    assert.equal(identityFixture.signIn(users, "Unknown").ok, false); // CHANGE
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.card }], undo() { undone = true; } });
    assert.equal(undone, false);
    assert.ok(harness.actions.trellisUsers);
});

test('project authentication APIs are removed and identity memberships contain no credentials', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; // CHANGE
    for (const name of ['login', 'logout', 'enableUsers', 'createUser', 'resetUserPin', 'rememberLogin', 'restoreRememberedLogin', 'forgetRememberedLogin', 'linkPortableIdentity', 'acceptInvite', 'showAuthDialog']) assert.equal(users[name], undefined, name); // CHANGE
    const result = identityFixture.seedProject(users, 'Alice'); assert.equal(result.ok, true); // CHANGE
    assert.equal(users.getCurrentUser().portableIdentityId, 'identity-Alice'); // CHANGE
    const member = users._test.readStore().users[0]; assert.equal(Object.hasOwn(member, 'pinHash'), false); assert.equal(Object.hasOwn(member, 'pinSalt'), false); // CHANGE
}); // CHANGE

test("public diagram key API preserves stable document identity", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    assert.equal(typeof users.getDiagramKey, "function");
    assert.equal(users.getDiagramKey({ create: false }), "");
    const created = users.getDiagramKey({ create: true });
    assert.match(created, /^diagram_users_/);
    assert.equal(users.getDiagramKey({ create: false }), created);
    assert.equal(users.getDiagramKey(false), created);
    assert.equal(users._test.getDiagramLoginKey(false), created); // NEW: public API remains backed by the established login-memory key.
    assert.equal(harness.model.setValueCalls, 1);
});

test("users toolbar button is inserted beside an existing ChangeMap History button", () => {
    const harness = loadUsersPlugin({ historyButton: true });
    const buttons = Array.from(harness.toolbarContainer.querySelectorAll("button"));
    assert.equal(buttons[0].className.includes("trellis-users-login-button"), true);
    assert.equal(buttons[1].className.includes("trellis-changemap-history-button"), true);
});

test("enable users creates the first admin and persists usersEnabled", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    const result = identityFixture.seedProject(users, "Alice");
    assert.equal(result.ok, true);
    assert.equal(users.isEnabled(), true);
    assert.equal(users.isLoggedIn(), true);
    assert.equal(users.isAdmin(), true);
    assert.equal(users.getCurrentUser().name, "Alice");
    assert.equal(users.listUsers().length, 1);
    assert.equal(users._test.readStore().usersEnabled, true);
    assert.match(harness.layer.getAttribute("trellis_users_json"), /Alice/);
});

test('management summaries use current permissions, collapse inherited scopes and keep administrator and owner authority distinct', () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users;
    h.module.style = 'module=1'; h.module.value.setAttribute('garden_module', '1');
    assert.equal(identityFixture.seedProject(users, 'Alice').ok, true); users.stampCreatedOwner(h.module);
    const alice = users.getCurrentUser(), bob = identityFixture.addMember(users, 'Bob', true).user;
    const owner = users.getManagementSummary(); assert.equal(owner.complete, true); assert.equal(owner.admin, true); assert.equal(owner.ownedGardens.length, 1); assert.equal(owner.ownedGardens[0].selfCreated, true);
    assert.equal(users.setScopeGrant(h.module, { userId: bob.id, preset: 'coordinator' }).ok, true);
    assert.equal(users.setUserAdmin(bob.id, false).ok, true); users.clearSession(); assert.equal(identityFixture.signIn(users, 'Bob').ok, true);
    const before = h.layer.value.outerHTML + h.module.value.outerHTML;
    const manager = users.getManagementSummary(); assert.equal(manager.complete, true); assert.equal(manager.admin, false); assert.equal(manager.scopes.length, 1); assert.equal(manager.scopes[0].id, h.module.id); assert.equal(manager.ownedGardens.length, 0);
    assert.equal(h.layer.value.outerHTML + h.module.value.outerHTML, before);
    users.clearSession(); assert.equal(identityFixture.signIn(users, 'Alice').ok, true); assert.equal(users.getCurrentUser().id, alice.id);
    assert.equal(users.removeScopeGrant(h.module, bob.id).ok, true); users.clearSession(); assert.equal(identityFixture.signIn(users, 'Bob').ok, true);
    assert.equal(users.getManagementSummary().scopes.length, 0);
});

test("accepted visible edits merge actor metadata into the same undoable edit", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const edit = { changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.card }] };
    harness.model.fireChange(edit);
    assert.equal(edit.changes.length, 2);
    assert.equal(harness.card.getAttribute(users.attrs.editedBy), users.getCurrentUser().id);
    const actorChange = edit.changes.find(change => change.__trellisUsersActorStamp);
    assert.ok(actorChange);
    actorChange.execute();
    assert.equal(harness.card.getAttribute(users.attrs.editedBy), null);
    actorChange.execute();
    assert.equal(harness.card.getAttribute(users.attrs.editedBy), users.getCurrentUser().id);
});

test("created planting ownership metadata is included in the creation undo edit", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const planting = makeXmlCell(harness.document, "planting", { label: "Planting", tiler_group: "1" });
    appendChild(harness.module, planting);
    const edit = { changes: [{ constructor: { name: "mxChildChange" }, child: planting, parent: harness.module }] };
    harness.model.fireChange(edit);
    assert.equal(edit.changes.length, 2);
    assert.equal(planting.getAttribute(users.attrs.owner), users.getCurrentUser().id);
    assert.equal(planting.getAttribute(users.attrs.createdBy), users.getCurrentUser().id);
    const actorChange = edit.changes.find(change => change.__trellisUsersActorStamp);
    actorChange.execute();
    assert.equal(planting.getAttribute(users.attrs.owner), null);
    assert.equal(planting.getAttribute(users.attrs.createdBy), null);
    actorChange.execute();
    assert.equal(planting.getAttribute(users.attrs.owner), users.getCurrentUser().id);
});

test("direct actor stamping mutates XML without model setValue calls", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const preInsert = new TestCell("pre-insert", "Pre Insert");
    harness.model.setValueCalls = 0;
    assert.equal(users.stampActorDirect(preInsert, "created"), true);
    assert.equal(harness.model.setValueCalls, 0);
    assert.equal(preInsert.getAttribute(users.attrs.createdBy), users.getCurrentUser().id);
});

test("logged-out enabled diagrams reject edits", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.clearSession();
    fireGraphPointer(harness, 100, 120);
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.card }], undo() { undone = true; } });
    assert.equal(undone, true);
    const popover = rejectedPopover(harness.document);
    assert.ok(popover);
    assert.match(popover.textContent, /identity needs project membership/);
    assert.ok(buttonByTextIn(popover, "Project access"));
    assert.equal(harness.lastDialog, null);
    assert.equal(popover.style.zIndex, "2000000000");
});

test("permission rejected edits show a cursor popover with request access", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    fireGraphPointer(harness, 200, 210);
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.card }], undo() { undone = true; } });
    assert.equal(undone, true);
    const popover = rejectedPopover(harness.document);
    assert.ok(popover);
    assert.match(popover.textContent, /Change rejected by Trellis user permissions\./);
    assert.ok(buttonByTextIn(popover, "Request Access"));
    assert.equal(harness.lastDialog, null);
    assert.equal(harness.ui.lastDialogArgs, null);
    buttonByTextIn(popover, "Request Access").click();
    assert.equal(rejectedPopover(harness.document), null);
    assert.ok(harness.document.querySelector(".trellis-users-access-dialog"));
});

test("rejected edit popover clamps to the viewport and replaces prior notices", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.clearSession();
    fireGraphPointer(harness, 1015, 760);
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.card }], undo() {} });
    let popover = rejectedPopover(harness.document);
    assert.ok(popover);
    assert.ok(parseInt(popover.style.left, 10) <= 696);
    assert.ok(parseInt(popover.style.top, 10) <= 634);
    fireGraphPointer(harness, 20, 30);
    harness.model.fireChange({ changes: [{ constructor: { name: "mxStyleChange" }, cell: harness.card }], undo() {} });
    const popovers = harness.document.querySelectorAll(".trellis-users-rejected-edit-popover");
    assert.equal(popovers.length, 1);
    popover = popovers[0];
    assert.equal(parseInt(popover.style.left, 10), 32);
    assert.equal(parseInt(popover.style.top, 10), 42);
});

test("rejected edit popover auto-dismiss pauses while hovered or focused", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.clearSession();
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.card }], undo() {} });
    let popover = rejectedPopover(harness.document);
    assert.ok(popover);
    assert.equal(harness.pendingTimers().length, 1);
    popover.dispatchEvent(new harness.context.window.MouseEvent("mouseenter", { bubbles: false }));
    harness.flushTimers();
    assert.ok(rejectedPopover(harness.document));
    popover.dispatchEvent(new harness.context.window.MouseEvent("mouseleave", { bubbles: false }));
    assert.equal(harness.pendingTimers().length, 1);
    popover.dispatchEvent(new harness.context.window.FocusEvent("focusin", { bubbles: true }));
    harness.flushTimers();
    assert.ok(rejectedPopover(harness.document));
    popover.dispatchEvent(new harness.context.window.FocusEvent("focusout", { bubbles: true }));
    assert.equal(harness.pendingTimers().length, 1);
    harness.flushTimers();
    assert.equal(rejectedPopover(harness.document), null);
});

test("rejected edit popover opens project access guidance", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.clearSession();
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.card }], undo() {} });
    const popover = rejectedPopover(harness.document);
    assert.ok(popover);
    buttonByTextIn(popover, "Project access").click();
    assert.equal(rejectedPopover(harness.document), null);
    assert.ok(harness.document.querySelector(".trellis-users-access-unavailable"));
});

test("rejected edit popover falls back to status when no host is available", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    const body = harness.document.body;
    if (body && body.parentNode) body.parentNode.removeChild(body);
    harness.graph.container = null;
    users._test.showRejectedEditPopover("Fallback rejection.");
    assert.deepEqual(harness.ui.alerts, ["Fallback rejection."]);
});

test("enabled diagram load changes are allowed while logged out but later edits are rejected", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.clearSession();
    let loadUndone = false;
    harness.ui.openingFile = true;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: harness.module, parent: harness.layer }], undo() { loadUndone = true; } });
    harness.ui.openingFile = false;
    harness.ui.fileLoaded({});
    assert.equal(loadUndone, false);
    assert.ok(harness.document.querySelector(".trellis-users-access-checking")); // CHANGE: pending identity proof cannot establish missing membership.
    let editUndone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.card }], undo() { editUndone = true; } });
    assert.equal(editUndone, true);
});

test('native closing clears both roots without treating lifecycle disposal as membership or roster edits', async t => { // NEW
    const h = require('./helpers/document-reset-harness.cjs')(t), { ui, graph, users, w } = h; // NEW
    const root = graph.model.getRoot(), metadata = graph.getDefaultParent(), before = metadata.value.outerHTML; // NEW
    let reconciliations = 0; graph.__trellisEditContext.scope = () => { reconciliations++; throw new Error('Reset must not reconcile grants.'); }; // NEW
    assert.equal(ui.fileLoaded(null, true), false); await Promise.resolve(); // NEW
    assert.notEqual(graph.model.getRoot(), root); assert.equal(graph.model.getCell(metadata.id)?.getAttribute('trellis_users_json') ?? null, null); // NEW
    assert.equal(metadata.value.outerHTML, before, 'disposing a model must not stamp the retired roster'); // NEW
    assert.equal(h.edits.length, 2); assert.ok(h.edits.every(edit => edit.changes.length === 1 && edit.changes[0] instanceof w.mxRootChange && !edit.__trellisUsersRejected && !edit.__trellisMembershipStaged)); // NEW
    assert.equal(reconciliations, 0); assert.equal(graph.model.currentEdit.changes.length, 0); assert.equal(ui.editor.undoManager.history.length, 0); // NEW
    assert.equal(users.getCurrentUser(), null); assert.equal(ui.__trellisDocumentResetDepth, undefined); // NEW
    assert.equal(w.document.querySelector('.trellis-users-rejected-edit-popover, [data-trellis-membership-preview]'), null); // NEW
}); // NEW

test('native reopening and project replacement preserve rosters while unguarded root and roster deletion still fail', async t => { // NEW
    const h = require('./helpers/document-reset-harness.cjs')(t), { ui, graph, users, w } = h; // NEW
    const original = users.getCurrentUser().id; // NEW
    for (let cycle = 0; cycle < 2; cycle++) { // NEW
        ui.fileLoaded(null, true); assert.equal(ui.fileLoaded(h.file(h.saved), true), true); await users.whenLoginRestored(); // NEW
        assert.equal(users.getCurrentUser().id, original); assert.equal(users.listUsers().length, 1); // NEW
        assert.equal(ui.editor.undoManager.history.length, 0); assert.equal(ui.__trellisDocumentResetDepth, undefined); // NEW
    } // NEW
    identityFixture.seedProject(users, 'Other'); const otherXml = ui.getFileData(), other = users.getCurrentUser().id; // NEW
    for (const [xml, expected] of [[h.saved, original], [otherXml, other]]) { // NEW
        assert.equal(ui.fileLoaded(h.file(xml), true), true); // NEW
        identityFixture.signIn(users, expected === original ? 'Owner' : 'Other'); await users.whenLoginRestored(); // NEW
        assert.equal(users.getCurrentUser().id, expected); // NEW
    } // NEW
    assert.ok(h.edits.every(edit => !edit.__trellisUsersRejected && !edit.__trellisMembershipStaged)); // NEW
    const root = graph.model.getRoot(); graph.model.clear(); assert.equal(graph.model.getRoot(), root, 'an unguarded root replacement remains unauthorized'); // NEW
    assert.ok(h.edits.some(edit => edit.__trellisUsersRejected)); users._test.closeRejectedEditPopover(); // NEW
    const metadata = graph.getDefaultParent(), value = metadata.value.cloneNode(true); value.removeAttribute('trellis_users_json'); graph.model.setValue(metadata, value); // NEW
    assert.ok(metadata.getAttribute('trellis_users_json'), 'an authored roster deletion must roll back'); users._test.closeRejectedEditPopover(); // NEW
    const cell = graph.insertVertex(metadata, 'allowed-after-reset', 'Allowed edit', 10, 10, 80, 30); // NEW
    assert.equal(graph.model.getCell(cell.id), cell); assert.equal(w.document.querySelector('.trellis-users-rejected-edit-popover'), null); // NEW
}); // NEW

test('native reset depth survives nesting and exceptions without exempting the next authored transaction', t => { // NEW
    const h = require('./helpers/document-reset-harness.cjs')(t), { ui, graph } = h, clear = graph.model.clear; // NEW
    const depths = []; let nested = false; // NEW
    graph.model.clear = function () { // NEW
        depths.push(ui.__trellisDocumentResetDepth); // NEW
        if (!nested) { nested = true; ui.fileLoaded(null, true); assert.equal(ui.__trellisDocumentResetDepth, 1); } // NEW
        return clear.apply(this, arguments); // NEW
    }; // NEW
    ui.fileLoaded(null, true); assert.deepEqual(depths, [1, 2, 2, 1]); assert.equal(ui.__trellisDocumentResetDepth, undefined); // NEW
    graph.model.clear = clear; ui.fileLoaded(h.file(h.saved), true); identityFixture.signIn(h.users, 'Owner'); // NEW
    graph.model.clear = () => { throw new Error('Native reset failed'); }; // NEW
    assert.throws(() => ui.fileLoaded(null, true), /Native reset failed/); assert.equal(ui.__trellisDocumentResetDepth, undefined); // NEW
    graph.model.clear = clear; const root = graph.model.getRoot(); graph.model.clear(); assert.equal(graph.model.getRoot(), root); // NEW
}); // NEW

test('failed opening guards deferred no-file cleanup without leaving the lifecycle exception active', t => { // NEW
    const h = require('./helpers/document-reset-harness.cjs')(t), { ui, graph } = h; // NEW
    ui.fileLoaded(null, true); const file = h.file(h.saved); file.open = () => { throw new Error('Invalid fixture document'); }; // NEW
    let recover; ui.handleError = (_error, _title, retry) => { recover = retry; }; // NEW
    assert.equal(ui.fileLoaded(file), false); assert.match(ui.fileLoadedError.message, /Invalid fixture/); // NEW
    assert.equal(ui.__trellisDocumentResetDepth, undefined); assert.equal(typeof recover, 'function'); // NEW
    recover(); assert.equal(ui.getCurrentFile(), null); assert.equal(graph.getDefaultParent().getAttribute('trellis_users_json') ?? null, null); // NEW
    assert.equal(ui.__trellisDocumentResetDepth, undefined); assert.ok(h.edits.every(edit => !edit.__trellisUsersRejected && !edit.__trellisMembershipStaged)); // NEW
}); // NEW

test("direct setGraphXml load changes are allowed and then check project access", () => { // CHANGE
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.clearSession();
    harness.ui.setGraphXmlUndone = false;
    harness.ui.editor.setGraphXml(harness.document.createElement("mxGraphModel"));
    assert.equal(harness.ui.setGraphXmlCalls, 1);
    assert.equal(harness.ui.setGraphXmlUndone, false);
    assert.ok(harness.document.querySelector(".trellis-users-access-checking")); // CHANGE
});

test('missing membership shows access guidance without credential fields or editor alerts', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    identityFixture.signIn(users, 'Unknown'); resetUiNotifications(h); users.showAccessUnavailable(); // CHANGE
    const overlay = h.document.querySelector('.trellis-users-access-unavailable'); assert.ok(overlay); assert.equal(h.graph.enabled, false); // CHANGE
    assert.equal(overlay.querySelector('input'), null); assert.ok(buttonByTextIn(overlay, 'Return Home')); assert.ok(buttonByTextIn(overlay, 'Join a garden project')); // CHANGE
    assert.deepEqual(h.ui.alerts, []); // CHANGE
}); // CHANGE

test('authenticated identity membership closes access guidance and restores editing', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); users.clearSession(); // CHANGE
    identityFixture.signIn(users, 'Alice'); assert.equal(h.graph.enabled, true); assert.equal(h.document.querySelector('.trellis-users-access-unavailable'), null); // CHANGE
    assert.equal(h.document.querySelector('.trellis-users-login-button').textContent, 'Alice'); // CHANGE
}); // CHANGE

test('repeated missing-membership notices reuse one access surface', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); users.clearSession(); // CHANGE
    users._test.applyAuthGateIfNeeded(); users.showAccessUnavailable(); assert.equal(h.document.querySelectorAll('.trellis-users-access-unavailable').length, 1); // CHANGE
}); // CHANGE

/** Hold authenticated IPC independently of browser timers to observe every startup boundary. */ // NEW
async function accessRestorationHarness(t) { // NEW
    const h = loadUsersPlugin({ controlledTimers: true }), users = h.context.window.Trellis.users; // NEW
    t.after(() => h.document.defaultView.close()); identityFixture.seedProject(users, 'Alice'); // NEW
    h.advanceTimers(0); await users.whenLoginRestored(); // NEW
    const session = await h.context.window.trellisIdentity.getSession(), requests = []; // NEW
    h.context.window.trellisIdentity.getSession = () => new Promise((resolve, reject) => { requests.push({ resolve, reject }); }); // NEW
    return { ...h, users, session, requests }; // NEW
} // NEW

test('delayed opening verification never displays denial and keeps editing blocked across event-loop turns', async t => { // NEW
    const h = await accessRestorationHarness(t); h.ui.fileLoaded({}); const ready = h.users.whenLoginRestored(); // NEW
    assert.equal(h.users.getCurrentUser(), null); assert.equal(h.graph.enabled, false); // NEW
    assert.match(h.document.querySelector('.trellis-users-access-checking').textContent, /Checking project access/); // NEW
    assert.equal(h.document.querySelector('.trellis-users-access-unavailable'), null); // NEW
    await new Promise(setImmediate); h.advanceTimers(1000); // NEW
    assert.equal(h.document.querySelector('.trellis-users-access-unavailable'), null); assert.equal(h.graph.enabled, false); // NEW
    let rejected = false; h.model.fireChange({ changes: [{ constructor: { name: 'mxValueChange' }, cell: h.card }], undo() { rejected = true; } }); assert.equal(rejected, true); // NEW
    h.requests[0].resolve(h.session); assert.equal((await ready).ok, true); // NEW
    assert.equal(h.users.getCurrentUser().name, 'Alice'); assert.equal(h.graph.enabled, true); assert.equal(h.document.querySelector('.trellis-users-access-overlay'), null); // NEW
}); // NEW

test('pending access reuses the garden loader and direct openings provide a modal fallback', async t => { // NEW
    const h = await accessRestorationHarness(t); h.ui.__trellisOpenOperation = { handedOff: false }; h.ui.fileLoaded({}); // NEW
    assert.equal(h.graph.enabled, false); assert.equal(h.document.querySelector('.trellis-users-access-overlay'), null); // NEW
    h.graph.setEnabled(true); assert.equal(h.graph.enabled, false, 'Late native callbacks cannot enable an unverified project.'); // CHANGE
    h.requests[0].resolve(h.session); await h.users.whenLoginRestored(); delete h.ui.__trellisOpenOperation; // NEW
    h.ui.fileLoaded({}); const surface = h.document.querySelector('.trellis-users-access-checking'); // NEW
    assert.ok(surface.contains(h.document.activeElement)); h.document.querySelector('.trellis-users-login-button').focus(); assert.ok(surface.contains(h.document.activeElement)); // NEW
    h.document.activeElement.dispatchEvent(new h.context.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.ok(surface.contains(h.document.activeElement)); // NEW
    h.requests[1].resolve(h.session); await h.users.whenLoginRestored(); // NEW
}); // NEW

test('verified membership preserves a read-only file and logout retires its successful readiness result', async t => { // NEW
    const h = await accessRestorationHarness(t); h.ui.fixtureFile.isEditable = () => false; h.ui.fileLoaded({}); // NEW
    h.requests[0].resolve(h.session); assert.equal((await h.users.whenLoginRestored()).ok, true); assert.equal(h.users.getCurrentUser().name, 'Alice'); assert.equal(h.graph.enabled, false); // NEW
    h.users.clearSession(); assert.equal((await h.users.whenLoginRestored()).ok, false); assert.equal(h.users.getCurrentUser(), null); // NEW
}); // NEW

test('graph XML and fileLoaded share one startup request in either callback order', async t => { // NEW
    for (const graphFirst of [true, false]) { // NEW
        const h = await accessRestorationHarness(t); h.users.clearSession(); // NEW
        const graphLoad = () => h.ui.editor.setGraphXml(h.document.createElement('mxGraphModel')); // NEW
        if (graphFirst) graphLoad(); else h.ui.fileLoaded({}); // NEW
        const ready = h.users.whenLoginRestored(); if (graphFirst) { h.graph.setEnabled(true); h.ui.fileLoaded({}); } else graphLoad(); // CHANGE: native file opening enables the graph between XML decoding and fileLoaded.
        assert.equal(h.requests.length, 1); assert.equal(h.users.whenLoginRestored(), ready); // NEW
        assert.equal(h.graph.enabled, false); // NEW
        assert.equal(h.users.restorePortableLogin(), ready); h.advanceTimers(0); assert.equal(h.requests.length, 1); // NEW
        let settled = false; ready.then(() => { settled = true; }); await new Promise(setImmediate); assert.equal(settled, false); // NEW
        h.requests[0].resolve(h.session); assert.equal((await ready).ok, true); assert.equal(h.graph.enabled, true); // NEW
    } // NEW
}); // NEW

test('a shared native opening notifies synchronization after file listeners retire the previous document', async t => { // NEW
    const h = await accessRestorationHarness(t); h.users.clearSession(); const actors = []; // NEW
    h.context.window.addEventListener('trellisUsersSessionChanged', () => { actors.push(h.users.getCurrentUser()?.name || null); }); // NEW
    h.ui.openingFile = true; h.ui.editor.setGraphXml(h.document.createElement('mxGraphModel')); h.ui.openingFile = false; h.ui.fileLoaded({}); // NEW
    assert.deepEqual(actors, []); await new Promise(setImmediate); assert.deepEqual(actors, [null]); assert.equal(h.requests.length, 1); // NEW
    h.requests[0].resolve(h.session); await h.users.whenLoginRestored(); assert.deepEqual(actors, [null, 'Alice']); // NEW
}); // NEW

test('deferred plugin startup cannot replace a fileLoaded verification already in progress', async t => { // NEW
    const h = loadUsersPlugin({ controlledTimers: true }), users = h.context.window.Trellis.users; t.after(() => h.document.defaultView.close()); // NEW
    identityFixture.seedProject(users, 'Alice'); const session = await h.context.window.trellisIdentity.getSession(); let release, reads = 0; // NEW
    h.context.window.trellisIdentity.getSession = () => { reads++; return new Promise(resolve => { release = resolve; }); }; // NEW
    h.ui.fileLoaded({}); const ready = users.whenLoginRestored(); h.advanceTimers(0); // NEW
    assert.equal(reads, 1); assert.equal(users.whenLoginRestored(), ready); release(session); assert.equal((await ready).ok, true); // NEW
}); // NEW

test('a completed direct XML check cannot suppress a later independent fileLoaded check', async t => { // NEW
    const h = await accessRestorationHarness(t); h.users.clearSession(); h.ui.editor.setGraphXml(h.document.createElement('mxGraphModel')); // NEW
    h.requests[0].resolve(h.session); await h.users.whenLoginRestored(); h.ui.fileLoaded({}); // NEW
    assert.equal(h.requests.length, 2); assert.equal(h.users.getCurrentUser(), null); assert.equal(h.graph.enabled, false); // NEW
    h.requests[1].resolve(h.session); assert.equal((await h.users.whenLoginRestored()).ok, true); // NEW
}); // NEW

test('missing and synchronously failing identity bridges settle into retryable recovery', async t => { // NEW
    for (const bridge of [null, { getSession() { throw new Error('Bridge failed'); } }]) { // NEW
        const h = await accessRestorationHarness(t); h.context.window.trellisIdentity = bridge; h.ui.fileLoaded({}); // NEW
        assert.equal((await h.users.whenLoginRestored()).ok, false); assert.equal(h.graph.enabled, false); assert.equal(h.pendingTimers().length, 0); // NEW
        assert.ok(h.document.querySelector('.trellis-users-access-error')); assert.ok(buttonByText(h.document, 'Retry')); // NEW
    } // NEW
}); // NEW

test('accepted shared policy revocation overrides the local draft during access verification', async t => { // NEW
    const h = await accessRestorationHarness(t), store = h.users._test.readStore(); h.ui.fileLoaded({}); store.users[0].disabled = true; // NEW
    h.graph.__trellisSharedPolicy = { diagramId: h.users.getDiagramKey(), store, cells: new Map() }; h.users.revalidateCurrentSession(); // NEW
    h.requests[0].resolve(h.session); assert.equal((await h.users.whenLoginRestored()).ok, false); assert.equal(h.graph.enabled, false); // NEW
    assert.ok(h.document.querySelector('.trellis-users-access-unavailable')); // NEW
}); // NEW

test('a completed check distinguishes denied memberships from an unavailable authenticated session', async t => { // NEW
    for (const kind of ['foreign', 'disabled', 'conflicting', 'no-session']) { // NEW
        const h = await accessRestorationHarness(t); // NEW
        if (kind === 'disabled' || kind === 'conflicting') { const store = h.users._test.readStore(); if (kind === 'disabled') store.users[0].disabled = true; else store.users.push({ ...store.users[0], id: 'duplicate' }); h.users._test.writeStore(store); } // NEW
        h.ui.fileLoaded({}); h.requests[0].resolve(kind === 'no-session' ? null : kind === 'foreign' ? { identityId: 'foreign', generation: 99 } : h.session); // NEW
        assert.equal((await h.users.whenLoginRestored()).ok, false); assert.equal(h.graph.enabled, false); // NEW
        const surface = h.document.querySelector(kind === 'no-session' ? '.trellis-users-access-error' : '.trellis-users-access-unavailable'); assert.ok(surface); // NEW
        assert.ok(buttonByTextIn(surface, 'Return to login')); // NEW
        if (kind === 'no-session') { assert.match(surface.textContent, /No authenticated Trellis session/); assert.ok(buttonByTextIn(surface, 'Retry')); assert.doesNotMatch(surface.textContent, /does not have active membership/); } // NEW
        else { assert.ok(buttonByTextIn(surface, 'Return Home')); assert.ok(buttonByTextIn(surface, 'Join a garden project')); } // NEW
    } // NEW
}); // NEW

test('failed and timed-out identity requests offer one retry and ignore late successful replies', async t => { // NEW
    for (const failure of ['reject', 'timeout']) { // NEW
        const h = await accessRestorationHarness(t); h.ui.fileLoaded({}); const first = h.users.whenLoginRestored(); // NEW
        if (failure === 'reject') h.requests[0].reject(new Error('IPC unavailable')); // NEW
        else { h.advanceTimers(14999); assert.equal(h.document.querySelector('.trellis-users-access-error'), null); h.advanceTimers(1); } // NEW
        assert.equal((await first).ok, false); const error = h.document.querySelector('.trellis-users-access-error'); // NEW
        assert.match(error.textContent, /Couldn’t verify project access/); assert.equal(h.graph.enabled, false); // NEW
        if (failure === 'timeout') { h.requests[0].resolve(h.session); await new Promise(setImmediate); assert.equal(h.users.getCurrentUser(), null); assert.equal(h.document.querySelector('.trellis-users-access-error'), error); } // NEW
        let reloads = 0; const loaded = h.ui.fileLoaded; h.ui.fileLoaded = (...args) => { reloads++; return loaded(...args); }; // NEW
        const retry = buttonByTextIn(error, 'Retry'); retry.click(); retry.click(); const second = h.users.whenLoginRestored(); // NEW
        assert.equal(h.requests.length, 2); assert.equal(h.users.restorePortableLogin(), second); assert.equal(h.document.querySelector('.trellis-users-access-checking button'), null); // CHANGE
        h.requests[1].resolve(h.session); assert.equal((await second).ok, true); assert.equal(h.graph.enabled, true); assert.equal(h.pendingTimers().length, 0); // NEW
        assert.equal(reloads, 0); // CHANGE: retry did not close or reload the file.
    } // NEW
}); // NEW

test('document replacement settles obsolete waiters even when the files have the same diagram ID', async t => { // NEW
    const h = await accessRestorationHarness(t); h.ui.fileLoaded({}); const obsolete = h.users.whenLoginRestored(); // NEW
    h.ui.currentFile = {}; h.ui.fileLoaded(h.ui.currentFile); assert.equal((await obsolete).ok, false); // NEW
    const latest = h.users.whenLoginRestored(); h.requests[0].resolve(h.session); await new Promise(setImmediate); assert.equal(h.users.getCurrentUser(), null); // NEW
    h.requests[1].resolve(h.session); assert.equal((await latest).ok, true); // NEW
}); // NEW

test('native identity events settle pending reads and old replies cannot restore a different actor', async t => { // NEW
    const h = await accessRestorationHarness(t); h.ui.fileLoaded({}); const ready = h.users.whenLoginRestored(); // NEW
    h.users._test.applyIdentitySession({ identityId: 'foreign', generation: 99 }); assert.equal((await ready).ok, false); // NEW
    h.requests[0].resolve(h.session); await new Promise(setImmediate); assert.equal(h.users.getCurrentUser(), null); assert.equal(h.graph.enabled, false); // NEW
    assert.equal(h.pendingTimers().length, 0); // NEW
}); // NEW

test('explicit rechecks preserve the verified actor while reading and use current accepted membership', async t => { // NEW
    const h = await accessRestorationHarness(t), initial = h.users.getCurrentUser(); const checking = h.users.restorePortableLogin(); // NEW
    assert.equal(h.users.getCurrentUser().id, initial.id); assert.equal(h.document.querySelector('.trellis-users-access-overlay'), null); // NEW
    const store = h.users._test.readStore(); store.users[0].disabled = true; h.users._test.writeStore(store); h.users.revalidateCurrentSession(); // NEW
    assert.equal(h.users.getCurrentUser(), null); assert.equal(h.graph.enabled, false); assert.equal(h.document.querySelector('.trellis-users-access-unavailable'), null); // NEW
    h.requests[0].resolve(h.session); assert.equal((await checking).ok, false); assert.ok(h.document.querySelector('.trellis-users-access-unavailable')); // NEW
    store.users[0].disabled = false; h.users._test.writeStore(store); const fresh = h.users.restorePortableLogin(); assert.equal(h.requests.length, 2); // NEW
    h.requests[1].resolve(h.session); assert.equal((await fresh).ok, true); // NEW
}); // NEW

test('a failed explicit recheck blocks editing without publishing an account switch or discarding the file', async t => { // NEW
    const h = await accessRestorationHarness(t); let changes = 0; h.context.window.addEventListener('trellisUsersSessionChanged', () => { changes++; }); // NEW
    h.ui.fixtureFile.modified = true; const checking = h.users.restorePortableLogin(); h.requests[0].reject(new Error('IPC unavailable')); // NEW
    assert.equal((await checking).ok, false); assert.equal(h.graph.enabled, false); assert.equal(h.users.getCurrentUser(), null); assert.equal(changes, 0); assert.equal(h.ui.fixtureFile.modified, true); // NEW
    buttonByText(h.document, 'Retry').click(); h.requests[1].resolve(h.session); await h.users.whenLoginRestored(); // NEW
    assert.equal(h.users.getCurrentUser().name, 'Alice'); assert.equal(h.ui.fixtureFile.modified, true); assert.equal(changes, 1); // NEW
}); // NEW

test('access recovery uses voluntary logout and retains its screen on cancel or failure', async t => { // NEW
    const h = await accessRestorationHarness(t); h.ui.fileLoaded({}); h.requests[0].reject(new Error('IPC unavailable')); await h.users.whenLoginRestored(); // NEW
    const surface = h.document.querySelector('.trellis-users-access-error'), login = buttonByTextIn(surface, 'Return to login'); let release, locks = 0; // NEW
    h.context.window.trellisIdentity.lock = () => { locks++; return new Promise(resolve => { release = resolve; }); }; login.click(); login.click(); // NEW
    assert.equal(locks, 1); assert.equal(login.disabled, true); release({ ok: false, canceled: true }); await new Promise(setImmediate); // NEW
    assert.equal(h.document.querySelector('.trellis-users-access-error'), surface); assert.equal(login.disabled, false); assert.equal(h.graph.enabled, false); // NEW
    h.context.window.trellisIdentity.lock = async () => { throw new Error('Save failed'); }; login.click(); await new Promise(setImmediate); // NEW
    assert.match(surface.textContent, /Save failed/); assert.equal(login.disabled, false); assert.equal(h.ui.loadedFile != null, true); // NEW
    h.context.window.trellisIdentity.lock = async () => { h.users.clearSession(); h.ui.currentFile = null; h.ui.fileLoaded(null); return { ok: true }; }; // NEW
    login.click(); await new Promise(setImmediate); assert.equal(h.ui.getCurrentFile(), null); assert.equal(h.document.querySelector('.trellis-users-access-overlay'), null); // NEW
}); // NEW

test('foreign identities remain blocked until an accepted member identity is active', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    assert.equal(identityFixture.signIn(users, 'Unknown').ok, false); assert.equal(h.graph.enabled, false); // CHANGE
    assert.equal(identityFixture.signIn(users, 'Alice').ok, true); assert.equal(h.graph.enabled, true); // CHANGE
}); // CHANGE

test('stale remembered project users cannot authenticate without a Trellis identity', async () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); const alice = users.getCurrentUser(); // CHANGE
    h.context.window.localStorage.setItem('trellis_users_remembered_login_v1:' + users.getDiagramKey(), alice.id); // CHANGE
    h.context.window.trellisIdentity.getSession = async () => null; users.clearSession(); h.ui.fileLoaded({}); await users.whenLoginRestored(); // CHANGE
    assert.equal(users.getCurrentUser(), null); assert.equal(h.graph.enabled, false); // CHANGE
}); // CHANGE

test('disabled members and conflicting identity bindings cannot restore project access', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    const bob = identityFixture.addMember(users, 'Bob', false).user; users.setUserDisabled(bob.id, true); // CHANGE
    assert.equal(identityFixture.signIn(users, 'Bob').ok, false); // CHANGE
    identityFixture.signIn(users, 'Alice'); const store = users._test.readStore(); store.users.push({ ...store.users[0], id: 'conflicting-member' }); users._test.writeStore(store); // CHANGE
    assert.equal(identityFixture.signIn(users, 'Alice').ok, false); assert.equal(users.getCurrentUser(), null); // CHANGE
}); // CHANGE

test("logged-in toolbar button toggles a user panel below the button", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const button = harness.document.querySelector(".trellis-users-login-button");
    assert.equal(button.textContent, "Alice");
    button.click();
    assert.equal(harness.document.querySelector(".trellis-users-account-menu"), null);
    const panel = harness.document.body.querySelector("div[style*='width: 400px'], div[style*='width:400px']");
    assert.ok(panel);
    assert.equal(panel.parentNode, harness.document.body);
    assert.equal(panel.style.position, "fixed");
    assert.equal(panel.style.zIndex, "2000000000");
    assert.equal(panel.style.top, "38px");
    assert.equal(panel.style.left, "510px");
    assert.ok(buttonByText(harness.document, "Close"));
    assert.equal(buttonByText(harness.document, "Close").getAttribute("data-trellis-button-variant"), "close"); // NEW
    assert.match(buttonByText(harness.document, "Close").getAttribute("style") || "", /background:\s*(?:#fff|rgb\(255,\s*255,\s*255\))/); // NEW
    button.click();
    assert.equal(panel.style.display, "none");
    button.click();
    assert.notEqual(panel.style.display, "none");
    buttonByText(harness.document, "Close").click();
    assert.equal(panel.style.display, "none");
    button.click();
    users.clearSession(); // CHANGE: only the identity owns user-facing logout.
    assert.equal(users.isLoggedIn(), false);
    assert.equal(harness.document.querySelector(".trellis-users-account-menu"), null);
    assert.ok(harness.document.querySelector(".trellis-users-access-unavailable"));
});

test('identity-bound administrator controls retain suspension and last-administrator guards', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); const alice = users.getCurrentUser(), bob = identityFixture.addMember(users, 'Bob', false).user; // CHANGE
    assert.equal(users.setUserAdmin(alice.id, false).ok, false); assert.equal(users.setUserDisabled(alice.id, true).ok, false); // CHANGE
    assert.equal(users.setUserDisabled(bob.id, true).ok, true); assert.equal(identityFixture.signIn(users, 'Bob').ok, false); // CHANGE
    identityFixture.signIn(users, 'Alice'); assert.equal(users.setUserDisabled(bob.id, false).ok, false); // CHANGE: retained access must be reviewed before a suspended member can return.
    const review = users.getReactivationReview(bob.id); assert.ok(review); assert.equal(users.setUserDisabled(bob.id, false, review).ok, true); assert.equal(users.setUserAdmin(bob.id, true).ok, true); // CHANGE: exercise the current reviewed reactivation contract while retaining administrator guards.
    assert.equal(users.setUserAdmin(alice.id, false).ok, true); assert.equal(identityFixture.signIn(users, 'Bob').ok, true); // CHANGE
}); // CHANGE

test('access administration exposes membership controls without PIN or project logout controls', () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); identityFixture.addMember(users, 'Bob', false); // CHANGE
    h.actions.trellisUsers.funct(); assert.ok(buttonByText(h.document, 'Suspend')); assert.ok(buttonByText(h.document, 'Admin')); // CHANGE: match the current membership action without weakening the credential-free controls check.
    assert.equal(h.document.querySelector('input[type=password]'), null); assert.equal(buttonByText(h.document, 'PIN'), undefined); assert.equal(buttonByText(h.document, 'Logout'), undefined); // CHANGE
}); // CHANGE

for (const [preset, capabilities] of [ // CHANGE: verify invitation roles against persisted production grants.
    ['visitor', []], // CHANGE
    ['gardener', ['create_plantings', 'edit_task_details', 'manage_own_plantings', 'move_tasks']], // CHANGE
    ['coordinator', ['create_plantings', 'edit_task_details', 'manage_access', 'manage_own_plantings', 'manage_scope_content', 'move_tasks']] // CHANGE
]) test('canonical ' + preset + ' invitation persists exactly its scoped role grant', t => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; t.after(() => h.document.defaultView.close()); // CHANGE
    identityFixture.seedProject(users, 'Alice'); h.module.style = 'module=1'; users.stampCreatedOwner(h.module); // CHANGE
    const result = users.createPendingInvite({ email: 'recipient@example.com', scopeCellIds: [h.module.id], preset }); // CHANGE
    assert.equal(result.ok, true); assert.equal(result.invite.preset, preset); // CHANGE
    const grants = JSON.parse(h.module.getAttribute(users.attrs.accessGrants)); // CHANGE
    assert.deepEqual(grants, [{ userId: result.invite.pendingUserId, preset, capabilities }]); // CHANGE
    assert.equal(users.getScopeGrants(h.outside).length, 0); // CHANGE
    assert.match(result.emailDraft.subject, /garden project/); assert.doesNotMatch(result.emailDraft.body, /garden canvas/); // CHANGE
}); // CHANGE

test("admin panel shows one Users roster and a separate pending invitations section", async () => { // CHANGE
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bobInvite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] });
    assert.equal(bobInvite.ok, true);
    users.clearSession();
    assert.equal((await identityFixture.acceptInvite(users, { email: "bob@example.com", code: bobInvite.code, name: "Bob", pin: "5678" })).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Alice").ok, true);
    assert.equal(users.createPendingInvite({ email: "carol@example.com", scopeCellIds: [harness.module.id] }).ok, true);
    harness.actions.trellisUsers.funct();
    const roster = peopleSection(harness.document, "Users"); // CHANGE
    assert.match(roster.textContent, /Alice[\s\S]*Bob/); // CHANGE: both existing accounts appear in store order.
    assert.doesNotMatch(roster.textContent, /carol@example\.com|Networked users|Local users/); // CHANGE
    assert.match(peopleSection(harness.document, "Pending invites").textContent, /carol@example\.com/); // CHANGE
    assert.equal(inputByPlaceholder(harness.document, "Local user"), undefined); // CHANGE: local-account creation is absent from People & Access.
    assert.equal(roster.querySelector("input[placeholder='PIN']"), null); // CHANGE: existing accounts have no creation PIN field.
    assert.equal(roster.querySelectorAll("button").length > 0, true); // NEW: existing accounts are still manageable.
    assert.equal(buttonByText(harness.document, "Add local user"), undefined); // CHANGE: new collaborators use invitations.
});

test("people access panel title and filters search roster invites and access rows by name or email", async () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bobInvite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] });
    users.clearSession();
    const accepted = (await identityFixture.acceptInvite(users, { email: "bob@example.com", code: bobInvite.code, name: "Bob", pin: "5678" }));
    assert.equal(accepted.ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Alice").ok, true);
    const dana = identityFixture.addMember(users, "Dana", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: accepted.user.id, preset: "visitor" }).ok, true);
    assert.equal(users.setScopeGrant(harness.module, { userId: dana.id, preset: "visitor" }).ok, true);
    assert.equal(users.createPendingInvite({ email: "carol@example.com", scopeCellIds: [harness.module.id] }).ok, true);
    harness.graph.setSelectionCell(harness.module);
    harness.actions.trellisUsers.funct();
    assert.match(harness.document.body.textContent, /People & Access/);
    assert.match(harness.document.body.textContent, /Module: Module/);
    assert.match(harness.document.body.textContent, /Bob/);
    assert.match(harness.document.body.textContent, /Dana/);
    const search = inputByPlaceholder(harness.document, "Search name or email");
    search.value = "bob@example";
    search.dispatchEvent(new harness.context.window.Event("input", { bubbles: true }));
    assert.match(peopleSection(harness.document, "Users").textContent, /Bob/); // CHANGE
    assert.doesNotMatch(harness.document.body.textContent, /carol@example\.com/);
    assert.doesNotMatch(harness.document.body.textContent, /Dana\s*Visitor/);
    assert.match(harness.document.body.textContent, /Granted/);
    assert.match(harness.document.body.textContent, /1 granted user is hidden by the current filter/);
    assert.equal(selectByOptionText(harness.document, "Networked"), undefined); // CHANGE
    search.value = "Dana"; // CHANGE
    search.dispatchEvent(new harness.context.window.Event("input", { bubbles: true })); // CHANGE
    assert.match(peopleSection(harness.document, "Users").textContent, /Dana/); // CHANGE
    assert.doesNotMatch(peopleSection(harness.document, "Users").textContent, /Bob/); // CHANGE
    assert.match(peopleSection(harness.document, "Selected access").textContent, /DanaGrantedVisitor/); // CHANGE
    search.value = "carol@example"; // CHANGE
    search.dispatchEvent(new harness.context.window.Event("input", { bubbles: true })); // CHANGE
    assert.match(peopleSection(harness.document, "Pending invites").textContent, /carol@example\.com/); // CHANGE
    assert.match(peopleSection(harness.document, "Users").textContent, /No users match/); // CHANGE
});

test("selected access summarizes scope labels and hides editor for multiple selections", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "bed", { garden_bed: "1", label: "North Bed" }));
    const board = appendChild(harness.module, makeXmlCell(harness.document, "board", { board_key: "KANBAN_BOARD", label: "Harvest Board" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(board, { userId: bob.id, preset: "gardener" }).ok, true);
    harness.graph.setSelectionCell(bed);
    harness.actions.trellisUsers.funct();
    assert.match(harness.document.body.textContent, /Garden Bed: North Bed/);
    harness.graph.setSelectionCell(board);
    users._test.refreshPanel();
    assert.match(harness.document.body.textContent, /Task Board: Harvest Board/);
    assert.match(harness.document.body.textContent, /Granted/);
    harness.graph.setSelectionCells([harness.module, bed, board]);
    users._test.refreshPanel();
    assert.match(harness.document.body.textContent, /Module: Module/);
    assert.match(harness.document.body.textContent, /Garden Bed: North Bed/);
    assert.match(harness.document.body.textContent, /Task Board: Harvest Board/);
    assert.match(harness.document.body.textContent, /Access editor is hidden while multiple scopes are selected/);
    assert.doesNotMatch(harness.document.body.textContent, /Your effective access/);
});

test("visitor grant keeps regular users view-only", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "visitor" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    assert.equal(users.canEditCell(harness.card), false);
    assert.equal(users.canAddCell(harness.module), false);
    assert.equal(users.canDeleteCell(harness.card), false);
    assert.equal(users.canManageAccess(harness.module), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: harness.card, attribute: "label" }), false);
    const planting = appendChild(harness.module, makeXmlCell(harness.document, "viewer-planting", { tiler_group: "1" }));
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: planting, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "viewer-bed", { garden_bed: "1" }));
    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: bed, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);
    bed.parent = null;
    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: bed, previous: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);
});

test("team grants create derived mirrors and merge more permissively than individual grants", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    const bob = identityFixture.addMember(users, "Bob", false).user;
    const teamModule = appendChild(harness.layer, makeXmlCell(harness.document, "team-module", { label: "Team Module", team_module: "1" }));
    const team = appendChild(teamModule, makeTeamSectionCell(harness, users, "team-alpha", "Alpha"));
    const role = appendChild(team, new TestCell("role-bob", makeXmlCell(harness.document, "role-value", { label: "Bob Role", [users.attrs.roleUser]: bob.id }).value, "shape=swimlane;role_card=1;"));

    assert.equal(users.setTeamScopeGrant(harness.module, team, "gardener").ok, true);
    let stored = JSON.parse(harness.module.getAttribute(users.attrs.accessGrants));
    assert.equal(stored.some(grant => grant.subjectType === "team" && grant.teamId === "team-alpha" && grant.preset === "gardener"), true);
    assert.equal(stored.some(grant => grant.subjectType === "user" && grant.userId === bob.id && grant.derived && grant.preset === "gardener"), true);
    assert.equal(users.effectiveCapabilitiesForCell(harness.card, bob.id).includes(users.capabilities.createPlantings), true);

    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "visitor" }).ok, true);
    stored = JSON.parse(harness.module.getAttribute(users.attrs.accessGrants));
    assert.equal(stored.some(grant => grant.userId === bob.id && grant.derived), false);
    assert.equal(stored.some(grant => grant.userId === bob.id && !grant.subjectType && grant.preset === "visitor"), true);
    assert.equal(users.effectiveCapabilitiesForCell(harness.card, bob.id).includes(users.capabilities.createPlantings), true);
    assert.equal(users._test.activeAccessTeamIdsForRoleCard(role).includes("team-alpha"), true);
});

test("archived team sections keep grants but do not grant effective access", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    const bob = identityFixture.addMember(users, "Bob", false).user;
    const teamModule = appendChild(harness.layer, makeXmlCell(harness.document, "archive-team-module", { label: "Team Module", team_module: "1" }));
    const team = appendChild(teamModule, makeTeamSectionCell(harness, users, "team-archive", "Archive Team"));
    appendChild(team, new TestCell("role-archive-bob", makeXmlCell(harness.document, "role-archive-value", { label: "Bob Role", [users.attrs.roleUser]: bob.id }).value, "shape=swimlane;role_card=1;"));

    assert.equal(users.setTeamScopeGrant(harness.module, team, "coordinator").ok, true);
    team.setAttribute(users.attrs.teamArchived, "1");
    users.syncTeamDerivedGrants();
    const stored = JSON.parse(harness.module.getAttribute(users.attrs.accessGrants));
    assert.equal(stored.some(grant => grant.subjectType === "team" && grant.teamId === "team-archive"), true);
    assert.equal(stored.some(grant => grant.userId === bob.id && grant.derived), false);
    assert.equal(users.effectiveCapabilitiesForCell(harness.card, bob.id).includes(users.capabilities.manageAccess), false);
});

test("team permission mode renders linked scopes and applies team radio grants", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("linkedTo", "permission-team-module");
    const teamModule = appendChild(harness.layer, makeXmlCell(harness.document, "permission-team-module", { label: "Team Module", team_module: "1", linkedTo: "module" }));
    const team = appendChild(teamModule, makeTeamSectionCell(harness, users, "team-permission", "Permission Team"));
    harness.graph.setSelectionCell(team);

    assert.equal(users.openTeamPermissionMode(teamModule).ok, true);
    const overlay = harness.document.querySelector(".trellis-team-permission-overlay");
    assert.ok(overlay);
    assert.match(overlay.textContent, /Subjects/);
    assert.match(overlay.textContent, /Team: Permission Team/);
    assert.match(overlay.textContent, /Module: Module/);
    const row = overlay.querySelector(".trellis-team-permission-scope-row[data-scope-id='module']");
    assert.ok(row);
    const radios = Array.from(row.querySelectorAll("input[type='radio']")).map(input => input.value);
    assert.deepEqual(radios, ["none", "visitor", "gardener", "coordinator"]);
    row.querySelector("input[value='coordinator']").click();
    const stored = JSON.parse(harness.module.getAttribute(users.attrs.accessGrants));
    assert.equal(stored.some(grant => grant.subjectType === "team" && grant.teamId === "team-permission" && grant.preset === "coordinator"), true);
    users.closeTeamPermissionMode();
    assert.equal(harness.document.querySelector(".trellis-team-permission-overlay"), null);
});

test("team permission mode exposes active state and dispatches lifecycle events", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("linkedTo", "permission-team-module");
    const teamModule = appendChild(harness.layer, makeXmlCell(harness.document, "permission-team-module", { label: "Team Module", team_module: "1", linkedTo: "module" }));
    appendChild(teamModule, makeTeamSectionCell(harness, users, "team-permission", "Permission Team"));
    const events = [];
    harness.context.window.addEventListener("trellisTeamPermissionModeChanged", evt => events.push(evt.detail));

    assert.equal(users.isTeamPermissionModeActive(), false);
    assert.equal(users.openTeamPermissionMode(teamModule).ok, true);
    assert.equal(users.isTeamPermissionModeActive(), true);
    users.closeTeamPermissionMode();
    assert.equal(users.isTeamPermissionModeActive(), false);

    assert.deepEqual(JSON.parse(JSON.stringify(events)), [
        { active: true, teamModuleId: "permission-team-module" },
        { active: false, teamModuleId: "permission-team-module" }
    ]);
}); // NEW

test("team permission mode seeds subjects from selected scope grants and expands badge clicks", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.graph.getView = () => ({ getState: cell => cell === harness.module ? { x: 20, y: 30, width: 180, height: 120 } : null });
    harness.module.setAttribute("linkedTo", "permission-team-module");
    const teamModule = appendChild(harness.layer, makeXmlCell(harness.document, "permission-team-module", { label: "Team Module", team_module: "1", linkedTo: "module" }));
    const team = appendChild(teamModule, makeTeamSectionCell(harness, users, "team-permission", "Permission Team"));
    assert.equal(users.setTeamScopeGrant(harness.module, team, "gardener").ok, true);
    harness.graph.setSelectionCell(team);

    assert.equal(users.openTeamPermissionMode(teamModule).ok, true);
    const overlay = harness.document.querySelector(".trellis-team-permission-overlay");
    assert.equal(checkboxByLabelIn(overlay, "Team: Permission Team").checked, true);
    const badge = harness.document.querySelector(".trellis-team-permission-badge[data-scope-id='module']");
    assert.ok(badge);
    assert.match(badge.textContent, /Module/);
    assert.match(badge.textContent, /Access: Gardener/);
    assert.equal(badge.querySelector("input[type='radio']"), null);

    badge.click();
    const expanded = harness.document.querySelector(".trellis-team-permission-badge[data-scope-id='module']");
    assert.equal(harness.graph.getSelectionCell(), harness.module);
    assert.ok(expanded.querySelector("input[type='radio'][value='gardener']"));
});

test("team permission action labels and scope-derived role checks follow the current selection", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("linkedTo", "permission-team-module");
    const bob = identityFixture.addMember(users, "Bob", false).user;
    const teamModule = appendChild(harness.layer, makeXmlCell(harness.document, "permission-team-module", { label: "Team Module", team_module: "1", linkedTo: "module" }));
    appendChild(teamModule, makeTeamSectionCell(harness, users, "team-permission", "Permission Team"));
    const role = appendChild(teamModule, new TestCell("role-bob", makeXmlCell(harness.document, "role-value", { label: "Bob Role", [users.attrs.roleUser]: bob.id }).value, "shape=swimlane;role_card=1;"));
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "permission-bed", { garden_bed: "1", label: "North Bed" }));
    const board = appendChild(harness.module, makeXmlCell(harness.document, "permission-board", { board_key: "KANBAN_BOARD", label: "Harvest Board" }));

    harness.graph.setSelectionCell(bed);
    assert.equal(users.teamPermissionActionLabel(teamModule), "Add Permissions");
    assert.equal(users.setScopeGrant(board, { userId: bob.id, preset: "gardener" }).ok, true);
    harness.graph.setSelectionCell(board);
    assert.equal(users.teamPermissionActionLabel(teamModule), "Change Permissions");
    assert.equal(users.openTeamPermissionMode(teamModule).ok, true);
    const overlay = harness.document.querySelector(".trellis-team-permission-overlay");
    assert.equal(checkboxByLabelIn(overlay, "Team: Permission Team").checked, false);
    assert.equal(checkboxByLabelIn(overlay, "Role: Bob Role").checked, true);

    users.closeTeamPermissionMode();
    harness.graph.setSelectionCells([role, board]);
    assert.equal(users.teamPermissionActionLabel(teamModule), "Add/Change Permissions (Selection)");
});

test("access request from inaccessible child resolves to nearest shareable scope", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "request-bed", { garden_bed: "1", label: "North Bed" }));
    const child = appendChild(bed, makeXmlCell(harness.document, "request-child", { label: "Locked Planting" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    assert.equal(users.canEditCell(child), false);
    const result = users.requestAccess(child, { requestedPreset: "gardener", note: "Need to tend this bed." });
    assert.equal(result.ok, true);
    assert.equal(result.request.scopeCellId, bed.id);
    assert.equal(result.request.scopeType, "garden bed");
    assert.equal(result.request.requesterUserId, bob.id);
    assert.equal(result.request.requestedPreset, "gardener");
    assert.equal(users._test.readStore().accessRequests.length, 1);
});

test("duplicate pending access request updates level note and timestamp", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    users.requestAccess(harness.card, { requestedPreset: "visitor", note: "First ask" });
    const first = users._test.readStore().accessRequests[0];
    users.requestAccess(harness.card, { requestedPreset: "coordinator", note: "Updated ask" });
    const store = users._test.readStore();
    assert.equal(store.accessRequests.length, 1);
    assert.equal(store.accessRequests[0].id, first.id);
    assert.equal(store.accessRequests[0].requesterUserId, bob.id);
    assert.equal(store.accessRequests[0].requestedPreset, "coordinator");
    assert.equal(store.accessRequests[0].note, "Updated ask");
    assert.ok(store.accessRequests[0].updatedAt >= first.updatedAt);
});

test("denied access request persists with note and can be reopened", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const requested = users.requestAccess(harness.card, { requestedPreset: "gardener", note: "Need access" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    const denied = users.denyAccessRequest(requested.id, "Not this week.");
    assert.equal(denied.ok, true);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    assert.equal(users.getAccessRequestForCurrentUser(harness.card).status, "denied");
    assert.equal(users.getAccessRequestForCurrentUser(harness.card).decisionNote, "Not this week.");
    const reopened = users.requestAccess(harness.card, { requestedPreset: "coordinator", note: "Updated reason" });
    assert.equal(reopened.ok, true);
    assert.equal(reopened.request.status, "pending");
    assert.equal(reopened.request.decisionNote, "");
    assert.equal(reopened.request.requestedPreset, "coordinator");
});

test("approving access request creates grant and removes request", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(harness.card, { requestedPreset: "gardener" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    const approved = users.approveAccessRequest(request.id, { preset: "gardener" });
    assert.equal(approved.ok, true);
    assert.equal(users._test.readStore().accessRequests.length, 0);
    assert.deepEqual(JSON.parse(harness.module.getAttribute(users.attrs.accessGrants)), [{ userId: bob.id, preset: "gardener", capabilities: ["create_plantings", "edit_task_details", "manage_own_plantings", "move_tasks"] }]);
});

test("approval creates unread requester message and supports read and dismiss lifecycle", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(harness.card, { requestedPreset: "gardener" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    const approved = users.approveAccessRequest(request.id, { preset: "gardener", decisionNote: "Welcome to the bed." });
    assert.equal(approved.ok, true);
    let store = users._test.readStore();
    assert.equal(store.accessRequests.length, 0);
    assert.equal(store.accessMessages.length, 1);
    assert.equal(store.accessMessages[0].decision, "approved");
    assert.equal(store.accessMessages[0].note, "Welcome to the bed.");
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    let messages = users.listAccessMessages({ scopeCell: harness.module });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].decision, "approved");
    assert.equal(messages[0].reviewerName, "Alice");
    assert.equal(messages[0].unread, true);
    assert.equal(users.unreadAccessMessageCount({ scopeCell: harness.module }), 1);
    assert.equal(users.markAccessMessageRead(messages[0].id).ok, true);
    messages = users.listAccessMessages({ scopeCell: harness.module });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].unread, false);
    assert.equal(users.unreadAccessMessageCount({ scopeCell: harness.module }), 0);
    assert.equal(users.dismissAccessMessage(messages[0].id).ok, true);
    assert.equal(users.listAccessMessages({ scopeCell: harness.module }).length, 0);
    store = users._test.readStore();
    assert.equal(store.accessMessages.length, 1);
    assert.ok(store.accessMessages[0].dismissedAt > 0);
});

test("denial creates requester message while denied request remains reopenable", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(harness.card, { requestedPreset: "coordinator", note: "Need full access." }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    const denied = users.denyAccessRequest(request.id, "Not this season.");
    assert.equal(denied.ok, true);
    assert.equal(users._test.readStore().accessRequests.length, 1);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const messages = users.listAccessMessages({ scopeCell: harness.module });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].decision, "denied");
    assert.equal(messages[0].preset, "coordinator");
    assert.equal(messages[0].note, "Not this season.");
    assert.equal(users.getAccessRequestForCurrentUser(harness.card).status, "denied");
});

test("already-granted access request cleanup still creates requester message", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(harness.card, { requestedPreset: "gardener" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    const approved = users.approveAccessRequest(request.id, { preset: "gardener", decisionNote: "Already done." });
    assert.equal(approved.ok, true);
    assert.equal(approved.alreadyGranted, true);
    const store = users._test.readStore();
    assert.equal(store.accessRequests.length, 0);
    assert.equal(store.accessMessages.length, 1);
    assert.equal(store.accessMessages[0].decision, "approved");
    assert.equal(store.accessMessages[0].note, "Already done.");
});

test("selected access panel shows requester approval response without no-access contradiction", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(harness.card, { requestedPreset: "gardener" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    assert.equal(users.approveAccessRequest(request.id, { preset: "gardener", decisionNote: "Welcome to the bed." }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    harness.graph.setSelectionCell(harness.card);
    harness.actions.trellisUsers.funct();
    assert.match(harness.document.body.textContent, /Your effective access: Gardener/);
    assert.match(harness.document.body.textContent, /Access approved \(Gardener\)\. Welcome to the bed\./);
    assert.match(harness.document.body.textContent, /You have Gardener access here, but this selected cell is not directly editable\./);
    assert.match(harness.document.body.textContent, /Request More Access/);
    assert.doesNotMatch(harness.document.body.textContent, /You do not have access to this cell/);
});

test("deleted scope response remains visible as unavailable in requester messages", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "message-deleted-bed", { garden_bed: "1", label: "Old Bed" }));
    const child = appendChild(bed, makeXmlCell(harness.document, "message-deleted-child", { label: "Child" }));
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(child, { requestedPreset: "gardener" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    assert.equal(users.denyAccessRequest(request.id, "Bed is gone.").ok, true);
    bed.parent = null;
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const messages = users.listAccessMessages({ scopeCell: harness.module });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].scopeLabel, "Old Bed");
    assert.equal(messages[0].scopeMissing, true);
});

test("requester access messages are private to the requester", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    identityFixture.addMember(users, "Cara", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const bobRequest = users.requestAccess(harness.card, { requestedPreset: "visitor" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Cara");
    const caraRequest = users.requestAccess(harness.card, { requestedPreset: "gardener" }).request;
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    assert.equal(users.denyAccessRequest(bobRequest.id, "No.").ok, true);
    assert.equal(users.denyAccessRequest(caraRequest.id, "Later.").ok, true);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const bobMessages = users.listAccessMessages({ scopeCell: harness.module });
    assert.equal(bobMessages.length, 1);
    assert.equal(bobMessages[0].preset, "visitor");
    users.clearSession();
    identityFixture.signIn(users, "Cara");
    const caraMessages = users.listAccessMessages({ scopeCell: harness.module });
    assert.equal(caraMessages.length, 1);
    assert.equal(caraMessages[0].preset, "gardener");
});

test("messages dialog renders access request and response sections with response actions", () => {
    const text = fs.readFileSync(pluginPath, "utf8");
    assert.match(text, /requestTitle\.textContent = "Access requests";/);
    assert.match(text, /responseTitle\.textContent = "Responses";/);
    assert.match(text, /approveAccessRequest\(request\.id, \{ preset: preset\.value, decisionNote: decisionNote\.value \}\)/);
    assert.match(text, /const result = markAccessMessageRead\(message\.id\);/);
    assert.match(text, /const result = dismissAccessMessage\(message\.id\);/);
});

test("incoming access request count is visible only to owner or admin", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const owner = identityFixture.addMember(users, "Olive", false).user;
    users.setOwner(harness.module, owner.id);
    identityFixture.addMember(users, "Bob", false);
    identityFixture.addMember(users, "Cara", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const request = users.requestAccess(harness.card, { requestedPreset: "gardener" });
    assert.equal(request.ok, true);
    assert.equal(users.incomingAccessRequestCount({ scopeCell: harness.module }), 0);
    users.clearSession();
    identityFixture.signIn(users, "Cara");
    assert.equal(users.incomingAccessRequestCount({ scopeCell: harness.module }), 0);
    users.clearSession();
    identityFixture.signIn(users, "Olive");
    assert.equal(users.incomingAccessRequestCount({ scopeCell: harness.module }), 1);
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    assert.equal(users.incomingAccessRequestCount({ scopeCell: harness.module }), 1);
});

test("disabled requester and deleted scope access requests cannot be approved", () => {
    const disabledHarness = loadUsersPlugin();
    const disabledUsers = disabledHarness.context.window.Trellis.users;
    identityFixture.seedProject(disabledUsers, "Alice");
    disabledHarness.module.style = "module=1";
    disabledUsers.stampCreatedOwner(disabledHarness.module);
    const bob = identityFixture.addMember(disabledUsers, "Bob", false).user;
    disabledUsers.clearSession();
    identityFixture.signIn(disabledUsers, "Bob");
    const disabledRequest = disabledUsers.requestAccess(disabledHarness.card, { requestedPreset: "gardener" }).request;
    disabledUsers.clearSession();
    identityFixture.signIn(disabledUsers, "Alice");
    assert.equal(disabledUsers.setUserDisabled(bob.id, true).ok, true);
    const disabledApproval = disabledUsers.approveAccessRequest(disabledRequest.id, { preset: "gardener" });
    assert.equal(disabledApproval.ok, false);
    assert.match(disabledApproval.reason, /disabled|unavailable/);

    const deletedHarness = loadUsersPlugin();
    const deletedUsers = deletedHarness.context.window.Trellis.users;
    identityFixture.seedProject(deletedUsers, "Alice");
    deletedHarness.module.style = "module=1";
    deletedUsers.stampCreatedOwner(deletedHarness.module);
    const bed = appendChild(deletedHarness.module, makeXmlCell(deletedHarness.document, "deleted-request-bed", { garden_bed: "1" }));
    const child = appendChild(bed, makeXmlCell(deletedHarness.document, "deleted-request-child", { label: "Child" }));
    identityFixture.addMember(deletedUsers, "Bob", false);
    deletedUsers.clearSession();
    identityFixture.signIn(deletedUsers, "Bob");
    const deletedRequest = deletedUsers.requestAccess(child, { requestedPreset: "gardener" }).request;
    deletedUsers.clearSession();
    identityFixture.signIn(deletedUsers, "Alice");
    bed.parent = null;
    const deletedApproval = deletedUsers.approveAccessRequest(deletedRequest.id, { preset: "gardener" });
    assert.equal(deletedApproval.ok, false);
    assert.match(deletedApproval.reason, /no longer available/);
});

test("selected access panel shows request access action and requester status", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    harness.graph.setSelectionCell(harness.card);
    harness.actions.trellisUsers.funct();
    assert.ok(harness.document.querySelector(".trellis-users-request-access-button"));
    users.requestAccess(harness.card, { requestedPreset: "gardener" });
    users._test.refreshPanel();
    assert.match(harness.document.querySelector(".trellis-users-access-request-status").textContent, /pending/i);
});

test("permission diagnostics stay quiet unless explicitly enabled", () => {
    const calls = [];
    const fakeConsole = { groupCollapsed() { calls.push("group"); }, log() { calls.push("log"); }, table() { calls.push("table"); }, groupEnd() { calls.push("end"); } };
    const harness = loadUsersPlugin({ console: fakeConsole });
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.card }], undo() {} });
    assert.equal(calls.length, 0);
});

test("permission diagnostics do not throw when console is unavailable", () => {
    const harness = loadUsersPlugin({ console: undefined });
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    harness.context.window.localStorage.setItem("trellis_users_debug", "1");
    assert.doesNotThrow(function () {
        harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.card }], undo() {} });
    });
});

test("trellis debug surface reports users status and toggles debug flags", () => {
    const calls = [];
    const fakeConsole = { groupCollapsed(label) { calls.push(["group", label]); }, log(value) { calls.push(["log", value]); }, groupEnd() { calls.push(["end"]); } };
    const harness = loadUsersPlugin({ console: fakeConsole });
    const debug = harness.context.window.Trellis.debug;
    assert.equal(typeof debug.usersStatus, "function");
    assert.equal(typeof debug.enable, "function");
    assert.equal(typeof debug.disable, "function");
    assert.equal(typeof debug.probe, "function");
    assert.equal(debug.usersStatus().loaded, true);
    assert.equal(debug.usersStatus().storage.trellis_users_debug, null);
    const probe = debug.probe();
    assert.equal(probe.usersPluginLoaded, true);
    assert.equal(probe.bedFitPluginLoaded, false);
    assert.ok(calls.some(call => call[0] === "group" && call[1] === "[TrellisDebug] probe"));
    const enabled = debug.enable();
    assert.equal(harness.context.window.localStorage.getItem("trellis_users_debug"), "1");
    assert.equal(harness.context.window.localStorage.getItem("trellis_bed_fit_debug"), "1");
    assert.equal(enabled.windowFlags.users, true);
    assert.equal(enabled.windowFlags.bedFit, true);
    const disabled = debug.disable();
    assert.equal(harness.context.window.localStorage.getItem("trellis_users_debug"), null);
    assert.equal(harness.context.window.localStorage.getItem("trellis_bed_fit_debug"), null);
    assert.equal(disabled.windowFlags.users, false);
    assert.equal(disabled.windowFlags.bedFit, false);
});

test("admin remains allowed for bed-fit relevant child geometry and style changes", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const planting = appendChild(harness.module, makeXmlCell(harness.document, "admin-planting", { tiler_group: "1" }));
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxChildChange" }, child: planting, parent: harness.module }), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxGeometryChange" }, cell: planting }), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxStyleChange" }, cell: planting }), true);
});

test("admin planting creation allows generated plant tile churn in the same edit", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const planting = appendChild(harness.module, makeXmlCell(harness.document, "admin-planting-fit", { tiler_group: "1" }));
    const generatedTile = makeXmlCell(harness.document, "generated-tile", { plant_tiler: "1", auto: "1", tile_r: "0", tile_c: "0" });
    let undone = false;
    harness.model.fireChange({
        changes: [
            { constructor: { name: "mxChildChange" }, child: planting, parent: harness.module },
            { constructor: { name: "mxChildChange" }, child: generatedTile }
        ],
        undo() { undone = true; }
    });
    assert.equal(undone, false);
});

/** Model summary replacements with executed child-change source/destination history. */ // NEW
function summaryLifecycleChanges(summary, planting) { // NEW
    return [ // NEW
        { constructor: { name: "mxChildChange" }, child: summary, parent: planting, previous: null }, // NEW
        { constructor: { name: "mxGeometryChange" }, cell: summary }, // NEW
        { constructor: { name: "mxStyleChange" }, cell: summary }, // NEW
        { constructor: { name: "mxValueChange" }, cell: summary, previous: summary.value.cloneNode(true), value: summary.value }, // NEW
        { constructor: { name: "mxCellAttributeChange" }, cell: summary, attribute: "label" }, // NEW
        { constructor: { name: "mxCollapseChange" }, cell: summary }, // NEW
        { constructor: { name: "mxVisibleChange" }, cell: summary }, // NEW
        { constructor: { name: "mxChildChange" }, child: summary, parent: null, previous: planting } // NEW
    ]; // NEW
} // NEW

/** Execute a complete permission inspection and expose its atomic rejection decision. */ // NEW
function summaryEditWasRejected(harness, changes) { // NEW
    const edit = { changes, undo() { this.wasUndone = true; } }; // NEW
    harness.model.fireChange(edit); // NEW
    return !!edit.wasUndone; // NEW
} // NEW

/** Own the enclosing scope as admin, then optionally switch to a regular grant recipient. */ // NEW
function summaryPermissionFixture(preset, ownPlanting = false) { // NEW
    const harness = loadUsersPlugin(), users = harness.context.window.Trellis.users; // NEW
    identityFixture.seedProject(users, "Alice"); // NEW
    harness.module.style = "module=1"; users.stampCreatedOwner(harness.module); // NEW
    const adminId = users.getCurrentUser().id; // NEW
    const bob = identityFixture.addMember(users, "Bob", false).user; // NEW
    const planting = appendChild(harness.module, makeXmlCell(harness.document, "summary-planting", { tiler_group: "1", [users.attrs.owner]: ownPlanting ? bob.id : adminId })); // NEW
    if (preset) { // NEW
        assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset }).ok, true); // NEW
        users.clearSession(); assert.equal(identityFixture.signIn(users, "Bob").ok, true); // NEW
    } // NEW
    const summary = makeXmlCell(harness.document, "temporary-summary", { lod_summary: "1", label: "× 572" }); // NEW
    return { harness, users, planting, summary, adminId }; // NEW
} // NEW

for (const [preset, ownPlanting, allowed] of [[null, false, true], ["gardener", true, true], ["coordinator", false, true], ["visitor", false, false], ["visitor", true, true], ["gardener", false, false]]) { // NEW: existing planting ownership independently grants management even with a visitor preset.
    test(`${preset || "admin"} summary lifecycle ${ownPlanting ? "owned" : "other-owned"} planting follows existing permissions`, () => { // NEW
        const { harness, planting, summary } = summaryPermissionFixture(preset, ownPlanting); // NEW
        assert.equal(summaryEditWasRejected(harness, summaryLifecycleChanges(summary, planting)), !allowed); // NEW
    }); // NEW
} // NEW

test("gardener can initialize summaries of a planting created in the same edit before ownership stamping", () => { // NEW
    const { harness, users, summary } = summaryPermissionFixture("gardener"); // NEW
    const created = appendChild(harness.module, makeXmlCell(harness.document, "created-summary-planting", { tiler_group: "1" })); // NEW
    const changes = [{ constructor: { name: "mxChildChange" }, child: created, parent: harness.module, previous: null }].concat(summaryLifecycleChanges(summary, created)); // NEW
    assert.equal(summaryEditWasRejected(harness, changes), false); // NEW
    assert.equal(created.getAttribute(users.attrs.owner), users.getCurrentUser().id); // NEW
}); // NEW

test("attached summaries use their current planting even without child-change history", () => { // NEW
    const { harness, planting, summary } = summaryPermissionFixture("gardener", true); // NEW
    appendChild(planting, summary); // NEW
    assert.equal(summaryEditWasRejected(harness, [{ constructor: { name: "mxGeometryChange" }, cell: summary }]), false); // NEW
}); // NEW

test("isolated summaries and unrelated orphan summaries cannot borrow authorized planting context", () => { // NEW
    const { harness, planting, summary } = summaryPermissionFixture(null); // NEW
    assert.equal(summaryEditWasRejected(harness, [{ constructor: { name: "mxChildChange" }, child: summary }]), true); // NEW
    const other = makeXmlCell(harness.document, summary.id, { lod_summary: "1" }); // NEW: duplicate ID must not share authorization across different cell objects.
    const changes = summaryLifecycleChanges(summary, planting).concat({ constructor: { name: "mxGeometryChange" }, cell: other }); // NEW
    assert.equal(summaryEditWasRejected(harness, changes), true); // NEW
}); // NEW

test("every summary parent in a mixed planting edit must be authorized", () => { // NEW
    const { harness, planting, summary, users, adminId } = summaryPermissionFixture("gardener", true); // NEW
    const otherPlanting = appendChild(harness.module, makeXmlCell(harness.document, "unauthorized-summary-planting", { tiler_group: "1", [users.attrs.owner]: adminId })); // NEW
    const changes = summaryLifecycleChanges(summary, planting); // NEW
    changes.push({ constructor: { name: "mxChildChange" }, child: summary, parent: planting, previous: otherPlanting }); // NEW
    assert.equal(summaryEditWasRejected(harness, changes), true); // NEW
    const otherSummary = makeXmlCell(harness.document, "other-summary", { lod_summary: "1" }); // NEW
    assert.equal(summaryEditWasRejected(harness, summaryLifecycleChanges(summary, planting).concat(summaryLifecycleChanges(otherSummary, otherPlanting))), true); // NEW
}); // NEW

test("summary histories referencing a non-planting parent reject even for admins", () => { // NEW
    const { harness, planting, summary } = summaryPermissionFixture(null); // NEW
    const changes = summaryLifecycleChanges(summary, planting); // NEW
    changes.push({ constructor: { name: "mxChildChange" }, child: summary, parent: planting, previous: harness.module }); // NEW
    assert.equal(summaryEditWasRejected(harness, changes), true); // NEW
}); // NEW

for (const attrName of ["owner", "accessGrants", "roleUser"]) { // NEW
    test(`summary lifecycle does not bypass protected ${attrName} attribute permissions`, () => { // NEW
        const { harness, planting, summary, users } = summaryPermissionFixture("gardener", true); // NEW
        const before = summary.value.cloneNode(true), attribute = users.attrs[attrName]; // NEW
        assert.ok(attribute); summary.setAttribute(attribute, "unauthorized"); // NEW
        const changes = summaryLifecycleChanges(summary, planting); // NEW
        changes.push({ constructor: { name: "mxValueChange" }, cell: summary, previous: before, value: summary.value }); // NEW
        assert.equal(summaryEditWasRejected(harness, changes), true); // NEW
        const directChanges = summaryLifecycleChanges(summary, planting); // NEW
        directChanges.push({ constructor: { name: "mxCellAttributeChange" }, cell: summary, attribute }); // NEW
        assert.equal(summaryEditWasRejected(harness, directChanges), true); // NEW
    }); // NEW
} // NEW

test("ordinary detached children remain rejected alongside authorized summary rebuilding", () => { // NEW
    const { harness, planting, summary } = summaryPermissionFixture(null); // NEW
    const ordinary = makeXmlCell(harness.document, "ordinary-summary-neighbor", { label: "Ordinary" }); // NEW
    const changes = summaryLifecycleChanges(summary, planting).concat({ constructor: { name: "mxChildChange" }, child: ordinary }); // NEW
    assert.equal(summaryEditWasRejected(harness, changes), true); // NEW
}); // NEW

test('missing-reference editing guards follow the active page when cell IDs repeat', t => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; t.after(() => h.document.defaultView.close()); // CHANGE
    identityFixture.seedProject(users, 'Owner'); users.stampCreatedOwner(h.module); // CHANGE
    let page = 'available'; h.ui.currentPage = { getId: () => page }; // CHANGE
    h.graph.__trellisReferenceUnavailable = { [JSON.stringify(['missing', h.module.id])]: { reason: 'Missing page definitions' } }; // CHANGE
    const previous = h.card.value.cloneNode(true); h.card.setAttribute('label', 'Changed'); // CHANGE
    const change = { constructor: { name: 'mxValueChange' }, cell: h.card, previous, value: h.card.value }; // CHANGE
    assert.equal(users.canEditCell(h.card), true); assert.equal(users._test.changeAllowed(change), true); // CHANGE
    page = 'missing'; assert.equal(users.canEditCell(h.card), false); assert.equal(users._test.changeAllowed(change), false); // CHANGE
    page = 'available'; assert.equal(users.canEditCell(h.card), true); assert.equal(users._test.changeAllowed(change), true); // CHANGE
}); // CHANGE

test('missing-reference scheduling and invitation guards isolate pages and recover with their definitions', t => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; t.after(() => h.document.defaultView.close()); // CHANGE
    h.module.style = 'module=1'; h.module.setAttribute('garden_module', '1'); // CHANGE
    identityFixture.seedProject(users, 'Owner'); users.stampCreatedOwner(h.module); // CHANGE
    const bed = appendChild(h.module, makeXmlCell(h.document, 'page-schedule-bed', { garden_bed: '1' })); h.model.cells.set(bed.id, bed); // CHANGE
    let page = 'available'; h.ui.currentPage = { getId: () => page }; // CHANGE
    h.graph.__trellisReferenceUnavailable = { [JSON.stringify(['missing', bed.id])]: { reason: 'Missing page definitions' } }; // CHANGE
    assert.equal(users.getBedSchedulingDecision(bed).allowed, true); assert.equal(users.canInviteScopes([bed]).ok, true); // CHANGE
    page = 'missing'; assert.equal(users.getBedSchedulingDecision(bed).reason, 'Missing page definitions'); assert.equal(users.canInviteScopes([bed]).ok, false); // CHANGE
    h.graph.__trellisReferenceUnavailable = {}; assert.equal(users.getBedSchedulingDecision(bed).allowed, true); assert.equal(users.canInviteScopes([bed]).ok, true); // CHANGE
}); // CHANGE

test('bed scheduling respects locks and stale references even without project permissions', () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; // NEW
    h.module.setAttribute('garden_module', '1'); // NEW
    const bed = appendChild(h.module, makeXmlCell(h.document, 'schedule-bed', { garden_bed: '1' })); // NEW
    h.model.cells.set(bed.id, bed); // NEW
    assert.equal(users.isEnabled(), false); assert.equal(users.getBedSchedulingDecision(bed).allowed, true); // NEW
    h.graph.isCellLocked = cell => cell === bed; assert.match(users.getBedSchedulingDecision(bed).reason, /read-only/); // NEW
    h.graph.isCellLocked = () => false; h.graph.__trellisSharing = { isPendingCell: cell => cell === h.module }; // NEW
    assert.match(users.getBedSchedulingDecision(bed).reason, /Refresh/); // NEW
    delete h.graph.__trellisSharing; h.graph.__trellisReferenceUnavailable = { [JSON.stringify(['', bed.id])]: { reason: 'Missing definition' } }; // CHANGE: standalone scheduling receives page-qualified dependency keys.
    assert.equal(users.getBedSchedulingDecision(bed).reason, 'Missing definition'); // NEW
}); // NEW

test("gardener grant creates and manages only owned planting groups", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    assert.deepEqual(Array.from(users._test.normalizeCapabilities(null, "gardener")), ["create_plantings", "edit_task_details", "manage_own_plantings", "move_tasks"]);
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "bed", { garden_bed: "1" }));
    const board = appendChild(harness.module, makeXmlCell(harness.document, "grower-board", { board_key: "KANBAN_BOARD" }));
    const lane = appendChild(board, makeXmlCell(harness.document, "grower-lane", { lane_key: "TODO" }));
    const taskCard = appendChild(lane, makeXmlCell(harness.document, "gardener-task", { kanban_card: "1", title: "Water" }));
    const alicePlanting = appendChild(bed, makeXmlCell(harness.document, "alice-planting", { tiler_group: "1", [users.attrs.owner]: users.getCurrentUser().id }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    const bobLinkedPlanting = appendChild(bed, makeXmlCell(harness.document, "bob-linked-planting", { tiler_group: "1", [users.attrs.owner]: bob.id }));
    linkCells(bobLinkedPlanting, taskCard);
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    assert.equal(users.canCreatePlanting(bed), true);
    assert.equal(users.canMoveTask(taskCard), true);
    assert.equal(users.canEditTaskDetails(taskCard), true);
    assert.equal(users.canEditCell(bed), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: bed, attribute: "garden_bed" }), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: harness.module, attribute: "label" }), false);
    assert.equal(users.canManagePlanting(alicePlanting), false);
    const bobPlanting = appendChild(bed, makeXmlCell(harness.document, "bob-planting", { tiler_group: "1" }));
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: bobPlanting, parent: bed }], undo() { undone = true; } });
    assert.equal(undone, false);
    assert.equal(bobPlanting.getAttribute(users.attrs.owner), bob.id);
    assert.equal(users.canManagePlanting(bobPlanting), true);
    assert.equal(users.canManageAccess(bobPlanting), false);
    assert.equal(users.setOwner(bed, bob.id).ok, false);
});

test("gardener planting creation allows initialization edits and generated plant tile churn", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    const planting = appendChild(harness.module, makeXmlCell(harness.document, "bob-planting-fit", { tiler_group: "1" }));
    const previousValue = planting.value.cloneNode(true);
    planting.setAttribute("label", "?");
    const generatedTile = appendChild(planting, makeXmlCell(harness.document, "bob-generated-tile", { plant_tiler: "1", auto: "1", tile_r: "0", tile_c: "0" }));
    const previousTileValue = generatedTile.value.cloneNode(true);
    generatedTile.setAttribute("label", "?");
    let undone = false;
    harness.model.fireChange({
        changes: [
            { constructor: { name: "mxChildChange" }, child: planting, parent: harness.module },
            { constructor: { name: "mxValueChange" }, cell: planting, previous: previousValue, value: planting.value },
            { constructor: { name: "mxChildChange" }, child: generatedTile, parent: planting },
            { constructor: { name: "mxGeometryChange" }, cell: generatedTile },
            { constructor: { name: "mxValueChange" }, cell: generatedTile, previous: previousTileValue, value: generatedTile.value },
            { constructor: { name: "mxStyleChange" }, cell: generatedTile }
        ],
        undo() { undone = true; }
    });
    assert.equal(undone, false);
    assert.equal(planting.getAttribute(users.attrs.owner), bob.id);
});

test("gardener cannot create or delete garden beds in a granted module", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    const createdBed = appendChild(harness.module, makeXmlCell(harness.document, "grower-created-bed", { garden_bed: "1" }));
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: createdBed, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);
    const existingBed = appendChild(harness.module, makeXmlCell(harness.document, "grower-existing-bed", { garden_bed: "1" }));
    existingBed.parent = null;
    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: existingBed, previous: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);
});

test("generated plant tile churn still requires a valid planting context", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const generatedTile = makeXmlCell(harness.document, "orphan-generated-tile", { plant_tiler: "1", auto: "1", tile_r: "0", tile_c: "0" });
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: generatedTile }], undo() { undone = true; } });
    assert.equal(undone, true);
});

test("generated plant tile initialization rejects outside the created planting context", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const existingPlanting = appendChild(harness.module, makeXmlCell(harness.document, "existing-planting", { tiler_group: "1" }));
    const generatedTile = appendChild(existingPlanting, makeXmlCell(harness.document, "existing-generated-tile", { plant_tiler: "1", auto: "1", tile_r: "0", tile_c: "0" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: generatedTile }], undo() { undone = true; } });
    assert.equal(undone, true);
});

test("created planting context does not allow manual plant tile initialization", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    const planting = appendChild(harness.module, makeXmlCell(harness.document, "manual-tile-planting", { tiler_group: "1" }));
    const manualTile = appendChild(planting, makeXmlCell(harness.document, "manual-child-tile", { plant_tiler: "1", auto: "0" }));
    let undone = false;
    harness.model.fireChange({
        changes: [
            { constructor: { name: "mxChildChange" }, child: planting, parent: harness.module },
            { constructor: { name: "mxChildChange" }, child: manualTile, parent: planting },
            { constructor: { name: "mxGeometryChange" }, cell: manualTile }
        ],
        undo() { undone = true; }
    });
    assert.equal(undone, true);
});

test("planting context does not allow ordinary or manual orphan child changes", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const ordinary = makeXmlCell(harness.document, "ordinary-orphan", { label: "Ordinary" });
    const manualTile = makeXmlCell(harness.document, "manual-tile", { plant_tiler: "1", auto: "0" });
    let undone = false;
    const plantingA = appendChild(harness.module, makeXmlCell(harness.document, "admin-planting-ordinary", { tiler_group: "1" }));
    harness.model.fireChange({
        changes: [
            { constructor: { name: "mxChildChange" }, child: plantingA, parent: harness.module },
            { constructor: { name: "mxChildChange" }, child: ordinary }
        ],
        undo() { undone = true; }
    });
    assert.equal(undone, true);
    undone = false;
    const plantingB = appendChild(harness.module, makeXmlCell(harness.document, "admin-planting-manual", { tiler_group: "1" }));
    harness.model.fireChange({
        changes: [
            { constructor: { name: "mxChildChange" }, child: plantingB, parent: harness.module },
            { constructor: { name: "mxChildChange" }, child: manualTile }
        ],
        undo() { undone = true; }
    });
    assert.equal(undone, true);
});

test("owner can transfer ownership to an active user", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setOwner(harness.module, bob.id).ok, true);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    assert.equal(users.canManageAccess(harness.module), true);
    assert.equal(users.canAddCell(harness.module), true);
});

test("regular granted users cannot add delete move reparent or change protected access attributes", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.setAccess(harness.module, { open: false, userIds: [bob.id] });
    users.clearSession();
    identityFixture.signIn(users, "Bob");

    let undone = false;
    const added = appendChild(harness.module, makeXmlCell(harness.document, "added", { label: "Added" }));
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: added, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);

    undone = false;
    harness.card.parent = null;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: harness.card, previous: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);
    harness.card.parent = harness.module;

    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.card }], undo() { undone = true; } });
    assert.equal(undone, true);

    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: harness.card, previous: harness.module, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, true);

    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxCellAttributeChange" }, cell: harness.module, attribute: users.attrs.owner }], undo() { undone = true; } });
    assert.equal(undone, true);
});

test("owner and admin can add delete and move within owned scopes", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.stampCreatedOwner(harness.module);
    let undone = false;
    const added = appendChild(harness.module, makeXmlCell(harness.document, "owner-added", { label: "Owner Added" }));
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: added, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, false);

    undone = false;
    added.parent = null;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: added, previous: harness.module }], undo() { undone = true; } });
    assert.equal(undone, false);

    undone = false;
    harness.card.parent = harness.module;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: harness.card, previous: harness.module, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, false);

    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.card }], undo() { undone = true; } });
    assert.equal(undone, false);
});

test("unowned modules are claimed on first allowed edit and only owner or admin can delete modules", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    harness.module.style = "module=1";
    assert.equal(harness.module.getAttribute(users.attrs.owner), null);
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxCellAttributeChange" }, cell: harness.module, key: "label" }], undo() { undone = true; } });
    assert.equal(undone, false);
    assert.equal(harness.module.getAttribute(users.attrs.owner), bob.id);
    assert.equal(users.canDeleteCell(harness.module), true);
    users.clearSession();
    identityFixture.signIn(users, "Alice");
    assert.equal(users.canDeleteCell(harness.module), true);
    const carol = identityFixture.addMember(users, "Carol", false).user;
    users.clearSession();
    identityFixture.signIn(users, "Carol");
    assert.equal(users.canDeleteCell(harness.module), false);
    assert.ok(carol);
});

test("gardener grant allows only owned linked or created manual task edits", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const board = appendChild(harness.module, makeXmlCell(harness.document, "board", { board_key: "KANBAN_BOARD" }));
    const lane = appendChild(board, makeXmlCell(harness.document, "lane", { lane_key: "TODO" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    const bobPlanting = appendChild(harness.module, makeXmlCell(harness.document, "task-bob-planting", { tiler_group: "1", [users.attrs.owner]: bob.id }));
    const alicePlanting = appendChild(harness.module, makeXmlCell(harness.document, "task-alice-planting", { tiler_group: "1", [users.attrs.owner]: users.getCurrentUser().id }));
    const ownedLinked = appendChild(lane, makeXmlCell(harness.document, "owned-linked-task", { kanban_card: "1", title: "Water" }));
    const otherLinked = appendChild(lane, makeXmlCell(harness.document, "other-linked-task", { kanban_card: "1", title: "Weed" }));
    const createdManual = appendChild(lane, makeXmlCell(harness.document, "created-manual-task", { kanban_card: "1", title: "Manual", [users.attrs.createdBy]: bob.id }));
    const unownedManual = appendChild(lane, makeXmlCell(harness.document, "unowned-manual-task", { kanban_card: "1", title: "Manual" }));
    linkCells(bobPlanting, ownedLinked);
    linkCells(alicePlanting, otherLinked);
    assert.equal(users.setScopeGrant(board, { userId: bob.id, preset: "gardener" }).ok, true);
    users.clearSession(); identityFixture.signIn(users, "Bob");
    assert.equal(users.canMoveTask(ownedLinked), true);
    assert.equal(users.canEditTaskDetails(ownedLinked), true);
    assert.equal(users.canMoveTask(otherLinked), false);
    assert.equal(users.canEditTaskDetails(otherLinked), false);
    assert.equal(users.canMoveTask(createdManual), true);
    assert.equal(users.canEditTaskDetails(createdManual), true);
    assert.equal(users.canMoveTask(unownedManual), false);
    assert.equal(users.canEditTaskDetails(unownedManual), false);
    assert.equal(users.canAddCell(board), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: ownedLinked, attribute: "title" }), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: otherLinked, attribute: "title" }), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: createdManual, attribute: "title" }), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: ownedLinked, attribute: "task_instruction_override" }), true); // CHANGE: Guide edits use the task-detail capability.
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: otherLinked, attribute: "task_instruction_override" }), false); // CHANGE
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: ownedLinked, attribute: "trellis_details_html" }), true); // NEW
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: otherLinked, attribute: "trellis_details_html" }), false); // NEW
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: ownedLinked, attribute: "task_assignee_role_ids_json" }), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: board, attribute: "task_view_mode" }), false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: lane, attribute: "lane_key" }), false);
});

test("coordinator grant can manage access but cannot transfer ownership", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    const carol = identityFixture.addMember(users, "Carol", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "coordinator" }).ok, true);
    users.clearSession(); identityFixture.signIn(users, "Bob");
    assert.equal(users.canManageAccess(harness.module), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: harness.card, attribute: "label" }), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: harness.module, attribute: users.attrs.owner }), false);
    assert.equal(users.setScopeGrant(harness.module, { userId: carol.id, preset: "visitor" }).ok, true);
    assert.equal(users.setOwner(harness.module, carol.id).ok, false);
});

test("coordinator preset manages all content and access", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    assert.deepEqual(Array.from(users._test.normalizeCapabilities(null, "coordinator")), [
        users.capabilities.createPlantings,
        users.capabilities.editTaskDetails,
        users.capabilities.manageAccess,
        users.capabilities.manageOwnPlantings,
        users.capabilities.manageScopeContent,
        users.capabilities.moveTasks
    ]);
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const board = appendChild(harness.module, makeXmlCell(harness.document, "coordinator-board", { board_key: "KANBAN_BOARD" }));
    const card = appendChild(board, makeXmlCell(harness.document, "coordinator-card", { kanban_card: "1", title: "Task" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "coordinator" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    assert.equal(users.canCreatePlanting(harness.module), true);
    const alicePlanting = appendChild(harness.module, makeXmlCell(harness.document, "coordinator-alice-planting", { tiler_group: "1", [users.attrs.owner]: users.listUsers().find(user => user.name === "Alice").id }));
    assert.equal(users.canManagePlanting(alicePlanting), true);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxGeometryChange" }, cell: alicePlanting }), true);
    assert.equal(users.canMoveTask(card), true);
    assert.equal(users.canEditTaskDetails(card), true);
    assert.equal(users.canManageAccess(harness.module), true);
});

test("access editor exposes presets without granular capability checkboxes", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "visitor" }).ok, true);
    harness.graph.setSelectionCell(harness.module);
    harness.actions.trellisUsers.funct();
    const select = selectByOptionText(harness.document, "Gardener");
    assert.ok(select);
    assert.deepEqual(Array.from(select.options).map(option => option.textContent), ["Visitor", "Gardener", "Coordinator"]);
    assert.equal(checkboxByLabel(harness.document, "Manage scope content"), null);
    assert.equal(checkboxByLabel(harness.document, "Create plantings"), null);
    assert.equal(checkboxByLabel(harness.document, "Manage access"), null);
});

test("child access view shows inherited coordinator without writing grants", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const child = appendChild(harness.module, makeXmlCell(harness.document, "inherited-child", { label: "Child Cell" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "coordinator" }).ok, true);
    const parentGrantsBefore = harness.module.getAttribute(users.attrs.accessGrants);
    const writesBefore = harness.model.setValueCalls || 0;
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    harness.graph.setSelectionCell(child);
    harness.actions.trellisUsers.funct();
    assert.equal(accessRowByUserId(harness.document, bob.id), null);
    assert.match(harness.document.body.textContent, /Coordinator in Module/);
    assert.match(harness.document.body.textContent, /Your effective access: Coordinator/);
    assert.match(harness.document.body.textContent, /Select a module, garden bed, or task board to manage grants/);
    assert.doesNotMatch(harness.document.body.textContent, /You do not have access to this cell/);
    assert.equal(child.getAttribute(users.attrs.accessGrants), null);
    assert.equal(harness.module.getAttribute(users.attrs.accessGrants), parentGrantsBefore);
    assert.equal(harness.model.setValueCalls || 0, writesBefore);
});

test("ordinary child cells cannot receive direct access grants", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const child = appendChild(harness.module, makeXmlCell(harness.document, "direct-child-denied", { label: "Child Cell" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(child, { userId: bob.id, preset: "coordinator" }).ok, false);
    assert.equal(users._test.changeAllowed({ constructor: { name: "mxCellAttributeChange" }, cell: child, attribute: users.attrs.accessGrants }), false);
    assert.equal(child.getAttribute(users.attrs.accessGrants), null);
});

test("direct named child grants remain distinguishable from inherited parent access", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bed = appendChild(harness.module, makeXmlCell(harness.document, "direct-and-inherited-bed", { garden_bed: "1", label: "North Bed" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "coordinator" }).ok, true);
    assert.equal(users.setScopeGrant(bed, { userId: bob.id, preset: "visitor" }).ok, true);
    const parentGrantsBefore = harness.module.getAttribute(users.attrs.accessGrants);
    harness.graph.setSelectionCell(bed);
    harness.actions.trellisUsers.funct();
    const row = accessRowByUserId(harness.document, bob.id);
    assert.ok(row);
    assert.match(row.textContent, /Granted/);
    assert.match(row.textContent, /Coordinator in Module/);
    assert.equal(harness.module.getAttribute(users.attrs.accessGrants), parentGrantsBefore);
});

test("coordinator can create and delete garden beds in a granted module", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "coordinator" }).ok, true);
    users.clearSession();
    assert.equal(identityFixture.signIn(users, "Bob").ok, true);
    const createdBed = appendChild(harness.module, makeXmlCell(harness.document, "coordinator-created-bed", { garden_bed: "1" }));
    let undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: createdBed, parent: harness.module }], undo() { undone = true; } });
    assert.equal(undone, false);
    const existingBed = appendChild(harness.module, makeXmlCell(harness.document, "coordinator-existing-bed", { garden_bed: "1" }));
    existingBed.parent = null;
    undone = false;
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, child: existingBed, previous: harness.module }], undo() { undone = true; } });
    assert.equal(undone, false);
});

test("linked role cards do not bypass gardener task ownership rules", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    users.stampCreatedOwner(harness.module);
    const board = appendChild(harness.module, makeXmlCell(harness.document, "board", { board_key: "KANBAN_BOARD", linkedTo: "role-bob" }));
    const lane = appendChild(board, makeXmlCell(harness.document, "lane", { lane_key: "TODO" }));
    const card = appendChild(lane, makeXmlCell(harness.document, "task", { kanban_card: "1", title: "Water" }));
    const role = appendChild(harness.module, new TestCell("role-bob", makeXmlCell(harness.document, "role-value", { label: "Bob Role", linkedTo: "board" }).value, "shape=swimlane;role_card=1;"));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setUserRoleCard(bob.id, role).ok, true);
    users.clearSession(); identityFixture.signIn(users, "Bob");
    assert.equal(users.canMoveTask(card), false);
    assert.equal(users.canEditTaskDetails(card), false);
    const duplicate = appendChild(harness.module, new TestCell("role-bob-2", makeXmlCell(harness.document, "role-value-2", { label: "Bob Role 2", linkedTo: "board", [users.attrs.roleUser]: bob.id }).value, "shape=swimlane;role_card=1;"));
    assert.ok(duplicate);
    assert.equal(users.getUserRoleCard(bob.id), null);
    assert.equal(users.canMoveTask(card), false);
});

test("garden grant creates a garden-scoped role card and links it to garden task boards", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    users.stampCreatedOwner(harness.module);
    const board = appendChild(harness.module, makeXmlCell(harness.document, "garden-board", { board_key: "KANBAN_BOARD" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    const team = harness.model.getCell(harness.module.getAttribute(users.attrs.gardenTeamModule));
    const role = team.children.find(child => String(child.style || "").includes("role_card=1"));
    assert.ok(role);
    assert.equal(role.getAttribute(users.attrs.roleUser), bob.id);
    assert.equal(role.getAttribute(users.attrs.roleGardenModule), harness.module.id);
    assert.equal(role.getAttribute(users.attrs.roleTeamModule), team.id);
    assert.equal(roleFieldText(role, "role_name"), "Bob");
    assert.equal(roleFieldText(role, "role_title"), "Gardener");
    assert.match(board.getAttribute("linkedTo") || "", new RegExp(role.id));
    assert.match(role.getAttribute("linkedTo") || "", new RegExp(board.id));
});

test('linking rejects another active or archived card in the physical garden and can restore the existing card', () => { // CHANGE
    const h = loadUsersPlugin(); installGardenRoleModuleApi(h); const users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    h.module.style = 'module=1'; h.module.setAttribute('garden_module', '1'); users.stampCreatedOwner(h.module); // CHANGE
    const bob = identityFixture.addMember(users, 'Bob', false).user; users.setScopeGrant(h.module, { userId: bob.id, preset: 'gardener' }); // CHANGE
    const existing = users._test.getUserGardenRoleCard(bob.id, h.module).cell, team = existing.parent, other = h.graph.__trellisModules.createRoleCard(team, 200, 100); // CHANGE
    assert.equal(users.setUserRoleCard(bob.id, other).ok, false); assert.equal(existing.getAttribute(users.attrs.roleUser), bob.id); // CHANGE
    users.removeScopeGrant(h.module, bob.id); assert.equal(users.setUserRoleCard(bob.id, other).ok, false); // CHANGE
    assert.equal(users.setUserRoleCard(bob.id, existing).ok, true); assert.equal(existing.getAttribute(users.attrs.roleUser), bob.id); assert.equal(existing.getAttribute(users.attrs.roleArchivedUser), null); assert.equal(existing.getAttribute(users.attrs.roleInactive), null); // CHANGE
}); // CHANGE

test('garden managers can edit role memberships without receiving ownership-transfer controls', () => { // CHANGE
    const h = loadUsersPlugin(); installGardenRoleModuleApi(h); const users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    h.module.style = 'module=1'; h.module.setAttribute('garden_module', '1'); users.stampCreatedOwner(h.module); // CHANGE
    const bob = identityFixture.addMember(users, 'Bob', false).user; users.setScopeGrant(h.module, { userId: bob.id, preset: 'coordinator' }); // CHANGE
    const role = users._test.getUserGardenRoleCard(bob.id, h.module).cell; users.clearSession(); identityFixture.signIn(users, 'Bob'); h.graph.setSelectionCell(role); // CHANGE
    const summary = users.getAccessSummary(role); assert.equal(summary.canManageTeamMembership, true); assert.equal(summary.canTransferOwnership, false); // CHANGE
    users.openManageAccess(); const select = [...h.document.querySelectorAll('select')].find(select => [...select.options].some(option => option.textContent === 'No linked user')); // CHANGE
    assert.ok(select); assert.equal(select.disabled, false); // CHANGE
}); // CHANGE

test("user can have separate active role cards in multiple gardens", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    users.stampCreatedOwner(harness.module);
    const secondGarden = appendChild(harness.layer, makeXmlCell(harness.document, "garden-two", { label: "Second Garden", garden_module: "1" }));
    secondGarden.style = "module=1";
    users.stampCreatedOwner(secondGarden);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    assert.equal(users.setScopeGrant(secondGarden, { userId: bob.id, preset: "coordinator" }).ok, true);
    const firstRole = users._test.getUserGardenRoleCard(bob.id, harness.module);
    const secondRole = users._test.getUserGardenRoleCard(bob.id, secondGarden);
    assert.ok(firstRole);
    assert.ok(secondRole);
    assert.notEqual(firstRole.id, secondRole.id);
    assert.equal(users.getUserRoleCard(bob.id), null);
});

test("removing garden access unlinks the user but preserves the role card", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" });
    const role = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    const team = harness.model.getCell(harness.module.getAttribute(users.attrs.gardenTeamModule));
    assert.equal(users.removeScopeGrant(harness.module, bob.id).ok, true);
    assert.equal(role.parent !== null, true);
    assert.equal(role.getAttribute(users.attrs.roleUser), null);
    assert.equal(role.getAttribute(users.attrs.roleArchivedUser), bob.id);
    assert.equal(role.getAttribute(users.attrs.roleInactive), "1");
    assert.equal(roleFieldText(role, "role_status"), "Inactive - restorable");
    assert.equal(role.getAttribute(users.attrs.roleGardenModule), harness.module.id);
    const archive = JSON.parse(team.getAttribute(users.attrs.teamRoleArchive));
    assert.equal(archive.roles[bob.id].roleCardId, role.id);
    assert.equal(archive.roles[bob.id].preset, "gardener");
});

test("rechecking garden access restores the archived role card without duplicating profile data in archive", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    const team = harness.model.getCell(harness.module.getAttribute(users.attrs.gardenTeamModule));
    const role = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    assert.equal(users.removeScopeGrant(harness.module, bob.id).ok, true);
    const archive = JSON.parse(team.getAttribute(users.attrs.teamRoleArchive));
    assert.equal(archive.roles[bob.id].roleCardId, role.id);
    assert.equal(Object.prototype.hasOwnProperty.call(archive.roles[bob.id], "name"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(archive.roles[bob.id], "title"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(archive.roles[bob.id], "contact"), false);
    assert.equal(harness.moduleMarginCalls.filter(call => call.moduleCell === team).length, 1);
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "coordinator" }).ok, true);
    const restored = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    assert.equal(restored.id, role.id);
    assert.equal(restored.getAttribute(users.attrs.roleUser), bob.id);
    assert.equal(restored.getAttribute(users.attrs.roleArchivedUser), null);
    assert.equal(restored.getAttribute(users.attrs.roleInactive), null);
    assert.equal(roleFieldText(restored, "role_status"), "");
    assert.equal(roleFieldText(restored, "role_title"), "Gardener");
    assert.equal(team.children.filter(child => String(child.style || "").includes("role_card=1")).length, 1);
    assert.equal(harness.moduleMarginCalls.filter(call => call.moduleCell === team).length, 2);
});

test("admin roster garden access view does not repair missing companion teams", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    harness.module.setAttribute("label", "North Garden");
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    harness.module.setAttribute(users.attrs.accessGrants, JSON.stringify([{ userId: bob.id, preset: "gardener", capabilities: [] }]));
    harness.actions.trellisUsers.funct();
    openGardenAccessPopover(harness.document, bob.id);
    const row = gardenAccessRow(harness.document, bob.id, harness.module.id);
    assert.ok(row);
    assert.match(row.textContent, /Missing role/);
    assert.equal(harness.module.getAttribute(users.attrs.gardenTeamModule), null);
    assert.equal(harness.model.getCell("team-" + harness.module.id), null);
});

test("admin roster shows one garden access dropdown per user with checkbox rows", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    harness.module.setAttribute("label", "North Garden");
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" });
    harness.actions.trellisUsers.funct();
    const dropdown = harness.document.querySelector('.trellis-users-garden-access-dropdown[data-trellis-users-user-id="' + bob.id + '"]');
    assert.ok(dropdown);
    const button = dropdown.querySelector(".trellis-users-garden-access-button");
    assert.ok(button);
    assert.match(button.textContent, /Garden access \(1\)/);
    assert.equal(button.getAttribute("aria-haspopup"), "dialog");
    assert.equal(button.getAttribute("aria-expanded"), "false");
    const openDropdown = openGardenAccessPopover(harness.document, bob.id);
    assert.equal(openDropdown.querySelector(".trellis-users-garden-access-button").getAttribute("aria-expanded"), "true");
    assert.ok(openDropdown.querySelector(".trellis-users-garden-access-popover"));
    const row = gardenAccessRow(harness.document, bob.id, harness.module.id);
    assert.ok(row);
    assert.match(row.textContent, /North Garden/);
    assert.match(row.textContent, /Active/);
    assert.equal(row.querySelector('input[type="checkbox"]').checked, true);
    assert.equal(row.querySelector("select").value, "gardener");
});

test("garden access dropdown checkbox creates archives and restores role cards", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    harness.module.setAttribute("label", "North Garden");
    users.stampCreatedOwner(harness.module);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    harness.actions.trellisUsers.funct();
    openGardenAccessPopover(harness.document, bob.id);
    let row = gardenAccessRow(harness.document, bob.id, harness.module.id);
    let checkbox = row.querySelector('input[type="checkbox"]');
    const select = row.querySelector("select");
    select.value = "gardener";
    checkbox.checked = true;
    checkbox.dispatchEvent(new harness.context.window.Event("change", { bubbles: true }));
    assert.deepEqual(JSON.parse(harness.module.getAttribute(users.attrs.accessGrants)).map(grant => ({ userId: grant.userId, preset: grant.preset })), [{ userId: bob.id, preset: "gardener" }]);
    const team = harness.model.getCell(harness.module.getAttribute(users.attrs.gardenTeamModule));
    assert.ok(team);
    assert.equal(harness.moduleMarginCalls.filter(call => call.moduleCell === team).length, 1);
    const role = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    assert.ok(role);
    assert.ok(harness.document.querySelector(".trellis-users-garden-access-popover"));
    row = gardenAccessRow(harness.document, bob.id, harness.module.id);
    checkbox = row.querySelector('input[type="checkbox"]');
    checkbox.checked = false;
    checkbox.dispatchEvent(new harness.context.window.Event("change", { bubbles: true }));
    assert.equal(harness.module.getAttribute(users.attrs.accessGrants), null);
    assert.equal(role.getAttribute(users.attrs.roleUser), null);
    assert.equal(role.getAttribute(users.attrs.roleInactive), "1");
    assert.equal(roleFieldText(role, "role_status"), "Inactive - restorable");
    assert.ok(harness.document.querySelector(".trellis-users-garden-access-popover"));
    row = gardenAccessRow(harness.document, bob.id, harness.module.id);
    assert.match(row.textContent, /Inactive\/restorable/);
    checkbox = row.querySelector('input[type="checkbox"]');
    checkbox.checked = true;
    checkbox.dispatchEvent(new harness.context.window.Event("change", { bubbles: true }));
    const restored = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    assert.equal(restored.id, role.id);
    assert.equal(restored.getAttribute(users.attrs.roleUser), bob.id);
    assert.equal(roleFieldText(restored, "role_status"), "");
    assert.ok(harness.document.querySelector(".trellis-users-garden-access-popover"));
    assert.equal(harness.moduleMarginCalls.filter(call => call.moduleCell === team).length, 2);
});

test('People & Access can toggle collaboration without changing a Gardener’s human role', t => { // CHANGE
    const h = loadUsersPlugin(); t.after(() => h.document.defaultView.close()); // CHANGE
    installGardenRoleModuleApi(h); // CHANGE
    const users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    h.module.style = 'module=1'; h.module.setAttribute('garden_module', '1'); users.stampCreatedOwner(h.module); // CHANGE
    const bob = identityFixture.addMember(users, 'Bob', false).user; // CHANGE
    assert.equal(users.setScopeGrant(h.module, { userId: bob.id, preset: 'gardener' }).ok, true); // CHANGE
    h.actions.trellisUsers.funct(); openGardenAccessPopover(h.document, bob.id); // CHANGE
    const checkbox = () => [...h.document.querySelectorAll('label')].find(label => label.textContent.includes('coordinate collaboration')).querySelector('input'); // CHANGE
    const grant = () => users.getScopeGrants(h.module).find(entry => entry.userId === bob.id); // CHANGE
    assert.equal(checkbox().checked, false); // CHANGE
    checkbox().click(); // CHANGE
    assert.equal(grant().preset, 'gardener'); assert.equal(grant().capabilities.includes('coordinate_collaboration'), true); // CHANGE
    assert.equal(checkbox().checked, true); checkbox().click(); // CHANGE
    assert.equal(grant().capabilities.includes('coordinate_collaboration'), false); // CHANGE
}); // CHANGE

test("garden access popover filters by garden name and preserves search after checkbox changes", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    harness.module.setAttribute("label", "North Garden");
    users.stampCreatedOwner(harness.module);
    const southGarden = appendChild(harness.layer, makeXmlCell(harness.document, "south-filter-garden", { label: "South Garden", garden_module: "1" }));
    southGarden.style = "module=1";
    users.stampCreatedOwner(southGarden);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    harness.actions.trellisUsers.funct();
    let dropdown = openGardenAccessPopover(harness.document, bob.id);
    let search = dropdown.querySelector(".trellis-users-garden-access-search");
    search.value = "south";
    search.dispatchEvent(new harness.context.window.Event("input", { bubbles: true }));
    dropdown = harness.document.querySelector('.trellis-users-garden-access-dropdown[data-trellis-users-user-id="' + bob.id + '"]');
    search = dropdown.querySelector(".trellis-users-garden-access-search");
    assert.equal(search.value, "south");
    assert.equal(gardenAccessRow(harness.document, bob.id, harness.module.id), null);
    const southRow = gardenAccessRow(harness.document, bob.id, southGarden.id);
    assert.ok(southRow);
    const checkbox = southRow.querySelector('input[type="checkbox"]');
    checkbox.checked = true;
    checkbox.dispatchEvent(new harness.context.window.Event("change", { bubbles: true }));
    dropdown = harness.document.querySelector('.trellis-users-garden-access-dropdown[data-trellis-users-user-id="' + bob.id + '"]');
    assert.ok(dropdown.querySelector(".trellis-users-garden-access-popover"));
    assert.equal(dropdown.querySelector(".trellis-users-garden-access-search").value, "south");
    assert.ok(gardenAccessRow(harness.document, bob.id, southGarden.id));
    assert.equal(gardenAccessRow(harness.document, bob.id, harness.module.id), null);
});

test("restored garden role keeps task assignment ids and relinks boards", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    users.stampCreatedOwner(harness.module);
    const board = appendChild(harness.module, makeXmlCell(harness.document, "assignment-board", { board_key: "KANBAN_BOARD" }));
    const task = appendChild(board, makeXmlCell(harness.document, "assigned-task", { kanban_card: "1" }));
    const bob = identityFixture.addMember(users, "Bob", false).user;
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    const role = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    task.setAttribute("task_assignee_role_ids_json", JSON.stringify([role.id]));
    assert.equal(users.removeScopeGrant(harness.module, bob.id).ok, true);
    board.setAttribute("linkedTo", "");
    role.setAttribute("linkedTo", "");
    assert.equal(users.setScopeGrant(harness.module, { userId: bob.id, preset: "gardener" }).ok, true);
    const restored = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    assert.equal(restored.id, role.id);
    assert.deepEqual(JSON.parse(task.getAttribute("task_assignee_role_ids_json")), [role.id]);
    assert.match(board.getAttribute("linkedTo") || "", new RegExp(role.id));
    assert.match(role.getAttribute("linkedTo") || "", new RegExp(board.id));
});

test("garden access dropdown checkboxes keep multiple gardens independent for one user", () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    harness.module.setAttribute("label", "North Garden");
    users.stampCreatedOwner(harness.module);
    const southGarden = appendChild(harness.layer, makeXmlCell(harness.document, "south-garden", { label: "South Garden", garden_module: "1" }));
    southGarden.style = "module=1";
    users.stampCreatedOwner(southGarden);
    const bob = identityFixture.addMember(users, "Bob", false).user;
    harness.actions.trellisUsers.funct();
    openGardenAccessPopover(harness.document, bob.id);
    const setGardenChecked = function (garden, checked, preset) {
        const row = gardenAccessRow(harness.document, bob.id, garden.id);
        if (preset) row.querySelector("select").value = preset;
        const checkbox = row.querySelector('input[type="checkbox"]');
        checkbox.checked = checked;
        checkbox.dispatchEvent(new harness.context.window.Event("change", { bubbles: true }));
    };
    setGardenChecked(harness.module, true, "gardener");
    setGardenChecked(southGarden, true, "coordinator");
    const northRole = users._test.getUserGardenRoleCard(bob.id, harness.module).cell;
    const southRole = users._test.getUserGardenRoleCard(bob.id, southGarden).cell;
    assert.notEqual(northRole.id, southRole.id);
    setGardenChecked(harness.module, false);
    assert.equal(users._test.getUserGardenRoleCard(bob.id, harness.module), null);
    assert.equal(northRole.getAttribute(users.attrs.roleInactive), "1");
    assert.equal(users._test.getUserGardenRoleCard(bob.id, southGarden).cell.id, southRole.id);
    assert.equal(southRole.getAttribute(users.attrs.roleUser), bob.id);
});

test("pending invite creates regular pending user grants and email draft", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "swimlane;module=1";
    users.stampCreatedOwner(harness.module);
    const result = users.createPendingInvite({ email: "Bob@Example.com", scopeCellIds: [harness.module.id], shareInfo: { deviceId: "DEV", folderId: "FOL", folderLabel: "Garden", folderPath: "C:/Garden" } });
    assert.equal(result.ok, true);
    assert.equal(result.invite.email, "bob@example.com");
    assert.match(result.emailDraft.body, /Home screen, choose Join a garden project/); // CHANGE: invitations point to the guided Home entry.
    assert.match(result.emailDraft.body, /Pending invitations in Garden Projects.*Open project/); // CHANGE
    assert.doesNotMatch(result.emailDraft.body, /Trellis Studio/); // CHANGE: catch partially renamed sharing instructions.
    assert.match(result.emailDraft.body, /DEV/);
    assert.match(result.emailDraft.body, /FOL/);
    assert.match(result.emailDraft.body, new RegExp(result.code.replace("-", "\\-")));
    const store = users._test.readStore();
    assert.equal(store.pendingUsers.length, 1);
    assert.equal(store.invites.length, 1);
    assert.equal(store.invites[0].status, "pending");
    assert.ok(store.invites[0].expiresAt > Date.now() + 13 * 24 * 60 * 60 * 1000);
    const grants = JSON.parse(harness.module.getAttribute(users.attrs.accessGrants));
    assert.deepEqual(grants, [{ userId: store.pendingUsers[0].id, preset: "visitor", capabilities: [] }]);
});

test("pending garden invite creates no role card until acceptance", async () => {
    const harness = loadUsersPlugin();
    installGardenRoleModuleApi(harness);
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    harness.module.setAttribute("garden_module", "1");
    users.stampCreatedOwner(harness.module);
    const invite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id], preset: "gardener" });
    assert.equal(invite.ok, true);
    assert.equal(harness.model.getCell(harness.module.getAttribute(users.attrs.gardenTeamModule)), null);
    const accepted = (await identityFixture.acceptInvite(users, { email: "bob@example.com", code: invite.code, name: "Bob", pin: "5678" }));
    assert.equal(accepted.ok, true);
    const role = users._test.getUserGardenRoleCard(accepted.user.id, harness.module);
    assert.ok(role);
    assert.equal(roleFieldText(role.cell, "role_title"), "Gardener");
});

test("duplicate invite email is rejected for pending users", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    assert.equal(users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] }).ok, true);
    const duplicate = users.createPendingInvite({ email: "BOB@example.com", scopeCellIds: [harness.module.id] });
    assert.equal(duplicate.ok, false);
    assert.match(duplicate.reason, /already/);
});

test("pending invite stores selected preset capabilities", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const invite = users.createPendingInvite({ email: "gardener@example.com", scopeCellIds: [harness.module.id], preset: "gardener" });
    assert.equal(invite.ok, true);
    assert.equal(invite.invite.preset, "gardener");
    assert.deepEqual(Array.from(invite.invite.capabilities), ["create_plantings", "edit_task_details", "manage_own_plantings", "move_tasks"]);
    assert.deepEqual(JSON.parse(harness.module.getAttribute(users.attrs.accessGrants))[0].capabilities, ["create_plantings", "edit_task_details", "manage_own_plantings", "move_tasks"]);
});

test('a mixed garden and bed invitation applies coordination only to the whole garden', t => { // CHANGE
    const h = loadUsersPlugin(); t.after(() => h.document.defaultView.close()); // CHANGE
    const users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Owner'); // CHANGE
    h.module.style = 'module=1'; h.module.setAttribute('garden_module', '1'); users.stampCreatedOwner(h.module); // CHANGE
    const bed = appendChild(h.module, makeXmlCell(h.document, 'bed', { garden_bed: '1', label: 'North Bed' })); // CHANGE
    const rejected = users.createPendingInvite({ email: 'bed@example.org', scopeCellIds: [bed.id], preset: 'gardener', coordinateCollaboration: true }); // CHANGE
    assert.equal(rejected.ok, false); // CHANGE
    const result = users.createPendingInvite({ email: 'mixed@example.org', scopeCellIds: [h.module.id, bed.id], preset: 'gardener', coordinateCollaboration: true }); // CHANGE
    assert.equal(result.ok, true, result.reason); // CHANGE
    assert.equal(users.getScopeGrants(h.module)[0].capabilities.includes('coordinate_collaboration'), true); // CHANGE
    assert.equal(users.getScopeGrants(bed)[0].capabilities.includes('coordinate_collaboration'), false); // CHANGE
    assert.equal(users.getScopeGrants(bed)[0].preset, 'gardener'); // CHANGE
}); // CHANGE

test("accept invite activates pending regular user and prevents token reuse", async () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const invite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] });
    users.clearSession();
    const accepted = (await identityFixture.acceptInvite(users, { email: "bob@example.com", code: invite.code, name: "Bob", pin: "5678" }));
    assert.equal(accepted.ok, true);
    assert.equal(users.getCurrentUser().email, "bob@example.com");
    assert.equal(users.canEditCell(harness.card), false);
    assert.equal(users.canAddCell(harness.module), false);
    users.clearSession();
    const reuse = (await identityFixture.acceptInvite(users, { email: "bob@example.com", code: invite.code, name: "Bob 2", pin: "9999" }));
    assert.equal(reuse.ok, false);
    assert.match(reuse.reason, /not an active member/);
});

test('guided acceptance links identity before saving, keeps the same account on retry, and restores graph access', async () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Owner'); h.module.style = 'module=1'; users.stampCreatedOwner(h.module); // NEW
    const invite = users.createPendingInvite({ email: 'member@example.org', scopeCellIds: [h.module.id] }); users.clearSession(); // NEW
    h.context.window.trellisIdentity = { getSession: async () => ({ identityId: 'portable', generation: 1 }) }; // NEW
    h.context.window.crypto = require('node:crypto').webcrypto; // NEW
    const input = { identityId: 'portable', generation: 1, userId: invite.invite.pendingUserId, email: 'member@example.org', code: invite.code, displayName: 'Member' }; // NEW
    const result = await users.finishIdentityJoin(input); assert.equal(result.ok, true); assert.equal(result.user.portableIdentityId, 'portable'); // NEW
    const saved = JSON.parse(h.layer.getAttribute('trellis_users_json')).users.find(user => user.id === result.user.id); assert.equal(Object.hasOwn(saved, 'pinHash'), false); assert.equal(Object.hasOwn(saved, 'pinSalt'), false); assert.equal(saved.portableIdentityId, 'portable'); // CHANGE: inspect persisted data rather than a normalization that could hide credentials.
    users.clearSession(); assert.equal((await users.finishIdentityJoin(input)).ok, true); assert.equal(users.getCurrentUser().id, result.user.id); assert.equal(users._test.readStore().users.length, 2); // NEW
    assert.equal(h.graph.enabled, true); assert.equal(h.document.querySelector('.trellis-users-access-unavailable'), null); // CHANGE
}); // NEW

test('existing members require an unchanged identity binding and cannot claim unlinked accounts', async () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Owner'); const member = identityFixture.addMember(users, 'Member', false).user; // CHANGE
    let session = { identityId: 'foreign', generation: 1 }; h.context.window.trellisIdentity = { getSession: async () => session }; // CHANGE
    assert.equal((await users.finishIdentityJoin({ ...session, userId: member.id })).ok, false); // CHANGE
    const store = users._test.readStore(); store.users.find(user => user.id === member.id).portableIdentityId = ''; users._test.writeStore(store); // CHANGE
    assert.equal((await users.finishIdentityJoin({ ...session, userId: member.id })).ok, false); // CHANGE
    store.users.find(user => user.id === member.id).portableIdentityId = member.portableIdentityId; users._test.writeStore(store); // CHANGE
    session = { identityId: member.portableIdentityId, generation: 2 }; assert.equal((await users.finishIdentityJoin({ ...session, userId: member.id })).ok, true); // CHANGE
    assert.equal((await users.finishIdentityJoin({ identityId: session.identityId, generation: 1, userId: member.id })).ok, false); // CHANGE
}); // CHANGE // NEW

test('guided identity proof survives matching session updates and retains cancellation fences', async t => { // CHANGE
    for (const transition of ['same', 'logout', 'identity', 'document', 'logout-then-same']) { // CHANGE
        const h = loadUsersPlugin(), users = h.context.window.Trellis.users; t.after(() => h.document.defaultView.close()); // CHANGE
        identityFixture.seedProject(users, 'Owner'); h.module.style = 'module=1'; users.stampCreatedOwner(h.module); // CHANGE
        const invite = users.createPendingInvite({ email: 'member@example.org', scopeCellIds: [h.module.id] }), session = { identityId: 'portable', generation: 1 }; users.clearSession(); // CHANGE
        let release; h.context.window.trellisIdentity.getSession = () => new Promise(resolve => { release = resolve; }); // CHANGE
        const input = { ...session, userId: invite.invite.pendingUserId, email: 'member@example.org', code: invite.code, displayName: 'Member' }, pending = users.finishIdentityJoin(input); // CHANGE
        if (transition === 'same') users._test.applyIdentitySession(session); // CHANGE: an initial membership read can finish while the guide awaits its own native proof.
        if (transition.startsWith('logout')) users.clearSession(); // CHANGE
        if (transition === 'logout-then-same') users._test.applyIdentitySession(session); // CHANGE: a later matching event must not undo explicit cancellation.
        if (transition === 'identity') { users._test.applyIdentitySession({ identityId: 'foreign', generation: 2 }); users._test.applyIdentitySession(session); } // CHANGE
        if (transition === 'document') { h.context.window.trellisIdentity.getSession = async () => null; h.ui.fileLoaded({}); await users.whenLoginRestored(); } // CHANGE
        release(session); const result = await pending; assert.equal(result.ok, transition === 'same', transition + ': ' + result.reason); // CHANGE
        assert.equal(users._test.readStore().users.length, transition === 'same' ? 2 : 1, transition); // CHANGE
    } // CHANGE
}); // CHANGE

test('a proven guided account survives pending native policy until saved, but revocation ends that provisional login', async () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Owner'); h.module.style = 'module=1'; users.stampCreatedOwner(h.module); // NEW
    const invite = users.createPendingInvite({ email: 'member@example.org', scopeCellIds: [h.module.id] }), policy = JSON.parse(JSON.stringify(users._test.readStore())); users.clearSession(); // NEW
    const key = JSON.stringify(['', h.module.id]); // CHANGE
    const attributes = Object.fromEntries([...h.module.value.attributes].map(attribute => [attribute.name, attribute.value])); // CHANGE
    const approved = { key, id: h.module.id, pageId: '', parent: JSON.stringify(['', h.layer.id]), attributes, style: h.module.style }; // CHANGE
    h.graph.__trellisSharedPolicy = { diagramId: users.getDiagramKey(true), store: policy, cells: new Map([[key, approved]]) }; // CHANGE: accepted join policy carries the invitation's actual scope grant.
    h.context.window.trellisIdentity = { getSession: async () => ({ identityId: 'portable', generation: 1 }) }; h.context.window.crypto = require('node:crypto').webcrypto; // NEW
    const input = { identityId: 'portable', generation: 1, userId: invite.invite.pendingUserId, email: 'member@example.org', code: invite.code, displayName: 'Member' }; // NEW
    assert.equal((await users.finishIdentityJoin(input)).ok, true); users.revalidateCurrentSession(); assert.equal(users.getCurrentUser().id, input.userId); assert.equal(users.isAdmin(), false); // NEW
    const raw = () => JSON.parse(h.layer.getAttribute('trellis_users_json')), credential = JSON.stringify(raw().users.find(user => user.id === input.userId)); // NEW
    assert.equal((await users.finishIdentityJoin(input)).ok, true); assert.equal(JSON.stringify(raw().users.find(user => user.id === input.userId)), credential); // NEW
    h.layer.setAttribute('trellis_users_json', JSON.stringify(policy)); // CHANGE: native rollback can remove the draft while its proven provisional login remains active.
    assert.equal(users.getCurrentUser().id, input.userId); assert.equal(raw().users.some(user => user.id === input.userId), false); // CHANGE
    assert.equal((await users.finishIdentityJoin(input)).ok, true); // CHANGE: retry must reconstruct the actual invitation transition, not only return its cached login.
    assert.equal(raw().users.filter(user => user.id === input.userId && user.portableIdentityId === input.identityId).length, 1); // CHANGE
    assert.equal(raw().invites.find(entry => entry.id === invite.invite.id).status, 'accepted'); // CHANGE
    policy.invites[0].status = 'revoked'; users.revalidateCurrentSession(); assert.equal(users.getCurrentUser(), null); // NEW
}); // NEW

test("revoking a pending invite removes its grants and immediately requests the open garden's save", async t => { // CHANGE
    const harness = loadUsersPlugin();
    t.after(() => harness.document.defaultView.close()); // NEW
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const invite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] });
    const pendingId = invite.invite.pendingUserId;
    assert.match(harness.module.getAttribute(users.attrs.accessGrants), new RegExp(pendingId));
    const saves = [], statuses = []; // NEW
    harness.ui.editor.setStatus = message => statuses.push(message); // NEW
    harness.ui.currentFile = { // NEW
        fileObject: { path: "C:/gardens/Garden.drawio" }, isEditable: () => true, // NEW
        save(revision, _success, error) { // NEW
            const draft = JSON.parse(harness.layer.getAttribute("trellis_users_json")); // NEW
            saves.push({ revision, status: draft.invites[0].status, error }); // NEW
        } // NEW
    }; // NEW
    harness.actions.trellisUsers.funct(); // NEW
    buttonByText(harness.document, "Revoke").click(); // CHANGE: exercise the open panel's normal entry point.
    assert.deepEqual(saves.map(({ revision, status }) => ({ revision, status })), [{ revision: false, status: "revoked" }]); // NEW
    assert.equal(peopleSection(harness.document, "Pending invites"), undefined); // NEW
    assert.match(harness.document.body.textContent, /Invite revoked for bob@example\.com/); // NEW
    assert.equal(buttonByText(harness.document, "Close").parentNode.parentNode.style.display, ""); // NEW
    saves[0].error({ message: "Disk unavailable." }); // NEW
    assert.deepEqual(statuses, ["Save failed. Disk unavailable."]); // NEW
    assert.doesNotMatch(harness.module.getAttribute(users.attrs.accessGrants) || "", new RegExp(pendingId));
    assert.equal((await identityFixture.acceptInvite(users, { email: "bob@example.com", code: invite.code, name: "Bob", pin: "5678" })).ok, false);
});

test("a revoke save callback cannot report into a replacement garden", t => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; // NEW
    t.after(() => h.document.defaultView.close()); // NEW
    identityFixture.seedProject(users, "Alice"); // NEW
    h.module.style = "module=1"; // NEW
    users.stampCreatedOwner(h.module); // NEW
    assert.equal(users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [h.module.id] }).ok, true); // NEW
    let failSave; // NEW
    h.ui.currentFile = { fileObject: { path: "C:/gardens/First.drawio" }, save(_revision, _success, error) { failSave = error; } }; // NEW
    h.actions.trellisUsers.funct(); // NEW
    buttonByText(h.document, "Revoke").click(); // NEW
    assert.equal(typeof failSave, "function"); // NEW
    h.ui.editor.setStatus = () => assert.fail("Save feedback must stay with the originating garden."); // NEW
    h.ui.currentFile = { fileObject: { path: "C:/gardens/Second.drawio" } }; // NEW
    failSave(new Error("The original save failed.")); // NEW
}); // NEW

for (const [title, file] of [ // NEW
    ["untitled", { fileObject: {} }], // NEW
    ["read-only", { fileObject: { path: "C:/gardens/ReadOnly.drawio" }, isEditable: () => false }] // NEW
]) test("revoking an invite keeps the local edit without prompting to save an " + title + " garden", t => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; // NEW
    t.after(() => h.document.defaultView.close()); // NEW
    identityFixture.seedProject(users, "Alice"); // NEW
    h.module.style = "module=1"; // NEW
    users.stampCreatedOwner(h.module); // NEW
    assert.equal(users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [h.module.id] }).ok, true); // NEW
    let saves = 0; // NEW
    h.ui.currentFile = { ...file, save() { saves++; } }; // NEW
    h.actions.trellisUsers.funct(); // NEW
    buttonByText(h.document, "Revoke").click(); // NEW
    assert.equal(saves, 0); // NEW
    assert.equal(peopleSection(h.document, "Pending invites"), undefined); // NEW
}); // NEW

test("resend invite rotates code and expiry", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const invite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] });
    const firstHash = users._test.readStore().invites[0].codeHash;
    const resent = users.resendInvite(invite.invite.id, { deviceId: "NEWDEV" });
    assert.equal(resent.ok, true);
    const next = users._test.readStore().invites[0];
    assert.notEqual(next.codeHash, firstHash);
    assert.notEqual(resent.code, invite.code);
    assert.match(resent.emailDraft.body, /NEWDEV/);
});

test("regular non-owner cannot invite selected scopes", () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    identityFixture.addMember(users, "Bob", false);
    users.clearSession();
    identityFixture.signIn(users, "Bob");
    const result = users.createPendingInvite({ email: "carol@example.com", scopeCellIds: [harness.module.id] });
    assert.equal(result.ok, false);
    assert.match(result.reason, /role below yours/);
});

test("expired invitation queries are pure and an authorized invitation command cleans pending grants", async () => {
    const harness = loadUsersPlugin();
    const users = harness.context.window.Trellis.users;
    identityFixture.seedProject(users, "Alice");
    harness.module.style = "module=1";
    users.stampCreatedOwner(harness.module);
    const invite = users.createPendingInvite({ email: "bob@example.com", scopeCellIds: [harness.module.id] });
    const store = users._test.readStore();
    store.invites[0].expiresAt = Date.now() - 1;
    users._test.writeStore(store);
    const before = harness.module.getAttribute(users.attrs.accessGrants), saved = JSON.stringify(users._test.readStore()); // CHANGE
    assert.equal(users.listPendingInvites(store.invites[0].expiresAt - 1)[0].status, "pending"); // NEW
    assert.deepEqual(users.listPendingInvites(store.invites[0].expiresAt), []); // NEW
    assert.deepEqual(users.listPendingInvites(), []); // CHANGE
    assert.equal(harness.module.getAttribute(users.attrs.accessGrants), before); assert.equal(JSON.stringify(users._test.readStore()), saved); // NEW
    assert.equal((await identityFixture.acceptInvite(users, { email: "bob@example.com", code: invite.code, name: "Bob", pin: "5678" })).ok, false); // CHANGE
    identityFixture.signIn(users, "Alice"); users.createPendingInvite({ email: "next@example.com", scopeCellIds: [harness.module.id] }); // CHANGE: only an authorized invitation command cleans expired grants.
    assert.doesNotMatch(harness.module.getAttribute(users.attrs.accessGrants) || "", new RegExp(invite.invite.pendingUserId)); // CHANGE
});

/** Use real invitation policy and UI with mocked email, sharing, and clipboard boundaries. */ // NEW
function inviteDeliveryFixture(t, options = {}) { // NEW
    const h = loadUsersPlugin(), win = h.context.window, users = win.Trellis.users; // NEW
    h.graph.__trellisSharing = { getInfo: () => ({ managed: true }) }; // NEW: the People & Access action requires a managed-project fixture.
    t.after(() => win.close()); // NEW
    identityFixture.seedProject(users, 'Alice'); // NEW
    h.module.style = 'module=1'; users.stampCreatedOwner(h.module); // NEW
    const result = users.createPendingInvite({ email: 'grower@example.com', scopeCellIds: [h.module.id] }); // NEW
    const prepared = [], launches = [], copies = []; // NEW
    win.Trellis.sharing = { async prepareInvite(invite, progressOptions) { // CHANGE
        prepared.push(invite); // NEW
        if (options.prepare) return options.prepare(invite, progressOptions); // CHANGE
        return { to: invite.emailDraft.to, subject: 'Jalapeño & herbs 🌱', body: 'First line\nSecond line\n\nTRELLIS INVITE\n' + invite.code + '\nEND INVITE' }; // NEW
    } }; // NEW
    win.trellisShare = { async openEmailDraft(draft) { launches.push(draft); return options.launch ? options.launch(draft) : { ok: true }; } }; // NEW
    Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { async writeText(value) { copies.push(value); if (options.copy) return options.copy(value); } } }); // NEW
    return { ...h, win, users, result, prepared, launches, copies, // NEW
        delivery() { return h.document.querySelector('.trellis-invite-delivery-dialog'); }, // NEW
        button(text) { return buttonByText(this.delivery(), text); }, // NEW
        preview() { return this.delivery().querySelector('textarea'); }, // NEW
        status() { return this.delivery().querySelector('[role=status]').textContent; } // NEW
    }; // NEW
} // NEW

test('Gmail delivery reviews the provider message and requires an explicit send after consent or uncertainty', async t => { // NEW
    const h = inviteDeliveryFixture(t), submissions = [], payloads = []; // NEW
    let account = 'disconnected', controlsCleared = 0; // NEW
    const status = () => ({ enabled: true, generation: 1, state: account, email: 'owner@example.org' }); // NEW
    h.win.Trellis.sharing.getInfo = () => ({ shareId: 'saved-share' }); // NEW
    h.win.trellisInviteMail = { // NEW
        status: async () => status(), connect: async () => { account = 'connected'; return status(); }, // NEW
        prepare: async input => { payloads.push(input); return account === 'connected' ? { id: 'review-' + payloads.length, from: 'owner@example.org', to: h.result.emailDraft.to, subject: 'Garden invite', body: 'Complete message', attachment: 'Garden invitation.trellis-invite' } : null; }, // CHANGE
        send: async input => { submissions.push(input); return { state: submissions.length === 1 ? 'unknown' : 'sent' }; }, // NEW
        clear: async () => { controlsCleared++; } // NEW
    }; // NEW
    const wait = () => new Promise(setImmediate); // NEW
    h.users.openInviteDelivery(h.result); await wait(); // NEW
    assert.equal(h.launches.length, 0); assert.ok(h.button('Open email draft')); // NEW
    h.button('Connect Gmail').click(); await wait(); // NEW
    assert.equal(submissions.length, 0); // NEW
    assert.match(h.preview().value, /From: owner@example.org\nTo: grower@example.com\nSubject: Garden invite\nAttachment: Garden invitation.trellis-invite\n\nComplete message/); // NEW
    const send = h.button('Send invitation'); send.click(); send.click(); await wait(); // NEW
    assert.equal(submissions.length, 1); assert.match(h.status(), /unknown.*Check Gmail Sent/); // NEW
    h.button('Review invitation').click(); await wait(); // NEW
    assert.equal(submissions.length, 1); assert.equal(payloads.length, 3); // CHANGE: the first check authorizes the invitation before consent.
    for (const payload of payloads) { assert.equal(payload.shareId, 'saved-share'); assert.equal(payload.code, h.result.code); } // NEW
    h.button('Send invitation').click(); await wait(); // NEW
    assert.equal(submissions.length, 2); assert.match(h.status(), /submitted to Gmail for delivery/); // NEW
    h.button('Done').click(); await wait(); assert.equal(controlsCleared, 1); // NEW
    assert.equal(h.prepared.length, 1); assert.equal(h.launches.length, 0); // NEW
}); // NEW

test('the invitation reuses Garden Projects sign-in and retains its code after an unauthorized identity', async t => { // NEW
    const h = inviteDeliveryFixture(t), checked = [], unlocks = []; // NEW
    const identities = [{ id: 'wrong', username: 'Wrong account' }, { id: 'owner', username: 'Project owner' }]; // NEW
    let session = null, notify, revalidations = 0, consentAttempts = 0, cleared = 0; // NEW
    h.win.trellisIdentity = { // NEW
        list: async () => ({ identities, session }), onStatus(listener) { notify = listener; return () => {}; }, // NEW
        async unlock(input) { // NEW
            unlocks.push(input); session = { identityId: input.identityId, generation: unlocks.length }; // NEW
            void notify({ session }); return { session }; // NEW
        } // NEW
    }; // NEW
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js/trellis-garden-home.js'), 'utf8'), h.context); // NEW
    h.win.Trellis.sharing.getInfo = () => ({ shareId: 'saved-share' }); // NEW
    h.win.Trellis.sharing.validateInvite = async invite => { assert.equal(invite, h.result); revalidations++; }; // NEW
    h.win.trellisInviteMail = { // NEW
        status: async () => session ? { enabled: true, generation: session.generation, state: 'disconnected' } : { enabled: true, state: 'locked' }, // NEW
        prepare: async input => { checked.push(input); if (session.identityId !== 'owner') throw new Error('Log out in Garden Projects and sign in with the identity for this project.'); return null; }, // NEW
        connect: async () => { consentAttempts++; throw new Error('Gmail connection was canceled or denied.'); }, // NEW
        clear: async () => { cleared++; } // NEW
    }; // NEW
    const wait = () => new Promise(setImmediate); // NEW
    h.users.openInviteDelivery(h.result); await wait(); // NEW
    const dialog = h.delivery(), expectedDraft = h.preview().value; // NEW
    async function signIn(id) { // NEW
        const open = h.button('Sign in to use Gmail'); assert.equal(open.hidden, false); open.click(); await wait(); // NEW
        dialog.querySelector('select').value = id; // NEW
        dialog.querySelector('input[type=password]').value = 'test password'; // NEW
        assert.equal(dialog.querySelector('input[type=checkbox]').checked, true); // NEW
        h.button('Log in').click(); await wait(); // NEW
    } // NEW
    await signIn('wrong'); // NEW
    assert.match(h.status(), /Log out in Garden Projects and sign in with the identity for this project/); // NEW
    assert.equal(consentAttempts, 0); assert.equal(h.preview().value, expectedDraft); // NEW
    session = null; await notify({ session }); // NEW
    await signIn('owner'); // NEW
    assert.equal(h.delivery(), dialog); assert.equal(revalidations, 2); // NEW
    assert.deepEqual(unlocks.map(input => input.identityId), ['wrong', 'owner']); // NEW
    assert.deepEqual(checked.map(input => input.code), [h.result.code, h.result.code]); // NEW
    assert.equal(h.button('Connect Gmail').hidden, false); // NEW
    h.button('Connect Gmail').click(); await wait(); // NEW
    assert.match(h.status(), /canceled or denied/); assert.equal(h.preview().value, expectedDraft); // NEW
    h.button('Done').click(); await wait(); // NEW
    assert.equal(cleared, 1); assert.equal(h.prepared.length, 1); assert.equal(h.launches.length, 0); // NEW
}); // NEW

test('retained invite delivery retries and copies one full Unicode message without changing the pending invite', async t => { // NEW
    const h = inviteDeliveryFixture(t); // NEW
    const before = JSON.stringify(h.users._test.readStore()); // NEW
    assert.equal(h.users.openInviteDelivery(h.result).ok, true); // NEW
    await new Promise(setImmediate); // NEW
    assert.ok(h.delivery()); // NEW
    assert.match(h.status(), /Gmail delivery is unavailable in this build/); // CHANGE
    assert.equal(h.prepared.length, 1); // NEW
    assert.equal(h.launches.length, 0); // CHANGE: only an explicit draft click can open a mail handler.
    assert.equal(h.preview().readOnly, true); // NEW
    assert.match(h.delivery().querySelector('details').textContent, /Retry Email.*Copy Invitation/); // CHANGE: offer the existing manual fallback without browser setup mechanics.
    assert.equal(h.delivery().querySelectorAll('details li').length, 3); // CHANGE
    assert.match(h.delivery().querySelector('details').textContent, /send it from your email app/); // CHANGE: sending remains an explicit user action.
    h.button('Open email draft').focus(); h.button('Open email draft').click(); // CHANGE
    assert.equal(h.document.activeElement, h.preview()); // NEW
    await new Promise(setImmediate); // NEW
    assert.match(h.status(), /Email request handed to your mail app/); // NEW
    h.button('Open email draft').click(); await new Promise(setImmediate); // NEW
    assert.equal(h.prepared.length, 1); // NEW
    assert.equal(h.launches.length, 2); // NEW
    assert.equal(h.launches[0], h.launches[1]); // NEW
    h.button('Copy Invitation').focus(); h.button('Copy Invitation').click(); // NEW
    assert.equal(h.document.activeElement, h.preview()); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(h.copies[0], 'To: grower@example.com\nSubject: Jalapeño & herbs 🌱\n\nFirst line\nSecond line\n\nTRELLIS INVITE\n' + h.result.code + '\nEND INVITE'); // NEW
    assert.equal(h.copies[0], h.preview().value); // NEW
    assert.equal(JSON.stringify(h.users._test.readStore()), before); // NEW
    h.button('Done').click(); // NEW
    assert.equal(h.delivery(), null); // NEW
    assert.equal(h.users.listPendingInvites()[0].id, h.result.invite.id); // NEW
}); // NEW

test('email result failures and rejections keep the prepared invitation available for retry', async t => { // NEW
    let count = 0; // NEW
    const h = inviteDeliveryFixture(t, { launch() { // NEW
        count++; // NEW
        if (count === 1) return { ok: false, reason: 'This invitation is too long for a Windows email link. Use Copy Invitation.' }; // CHANGE
        if (count === 2) throw new Error('Launch rejected'); // NEW
        return { ok: true }; // NEW
    } }); // NEW
    h.users.openInviteDelivery(h.result); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(count, 0); h.button('Open email draft').click(); await new Promise(setImmediate); // NEW
    assert.match(h.status(), /too long for a Windows email link/); // CHANGE
    assert.equal(h.button('Copy Invitation').disabled, false); // NEW
    h.button('Open email draft').click(); // CHANGE
    await new Promise(setImmediate); // NEW
    assert.match(h.status(), /Launch rejected/); // NEW
    assert.match(h.preview().value, /END INVITE/); // NEW
    h.button('Open email draft').click(); // CHANGE
    await new Promise(setImmediate); // NEW
    assert.match(h.status(), /Email request handed/); // NEW
    assert.equal(h.prepared.length, 1); // NEW
    assert.equal(h.users.listPendingInvites().length, 1); // NEW
}); // NEW

test('preparation failure never exposes partial invitation text and retry keeps the original code', async t => { // NEW
    let count = 0, finish; // NEW
    const h = inviteDeliveryFixture(t, { prepare(result) { // NEW
        count++; // NEW
        if (count === 1) throw new Error('Save failed'); // NEW
        return new Promise(resolve => { finish = () => resolve({ ...result.emailDraft, body: 'FULL SETUP ' + result.code }); }); // NEW
    } }); // NEW
    h.users.openInviteDelivery(h.result); // NEW
    await new Promise(setImmediate); // NEW
    assert.match(h.status(), /Save failed.*Retry preparation/); // CHANGE
    assert.equal(h.preview().value, ''); // NEW
    assert.equal(h.button('Copy Invitation').disabled, true); // NEW
    assert.equal(h.launches.length, 0); // NEW
    h.button('Retry preparation').click(); h.button('Retry preparation').click(); // CHANGE
    assert.equal(h.button('Retry preparation').disabled, true); // CHANGE
    assert.equal(h.button('Copy Invitation').disabled, true); // NEW
    assert.equal(count, 2); // NEW
    finish(); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(h.prepared[0], h.result); assert.equal(h.prepared[1], h.result); // NEW
    assert.match(h.preview().value, new RegExp('FULL SETUP ' + h.result.code)); // NEW
    assert.equal(h.launches.length, 0); // CHANGE
    assert.equal(h.users.listPendingInvites().length, 1); // NEW
}); // NEW

test('clipboard failure selects complete text and preserves editor isolation and native input defaults', async t => { // NEW
    const h = inviteDeliveryFixture(t, { copy() { throw new Error('Clipboard denied'); } }); // NEW
    h.users.openInviteDelivery(h.result); // NEW
    await new Promise(setImmediate); // NEW
    let editorEvents = 0; // NEW
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'dblclick', 'keydown', 'keypress', 'keyup']) { // NEW
        h.document.addEventListener(type, evt => { editorEvents++; evt.preventDefault(); }); // NEW
        const evt = new h.win.Event(type, { bubbles: true, cancelable: true }); // NEW
        h.preview().dispatchEvent(evt); // NEW
        assert.equal(evt.defaultPrevented, false, type); // NEW
    } // NEW
    h.button('Copy Invitation').click(); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(editorEvents, 0); // NEW
    assert.match(h.status(), /complete invitation is selected.*Ctrl\+C.*Command\+C/); // NEW
    assert.equal(h.document.activeElement, h.preview()); // NEW
    assert.equal(h.preview().selectionStart, 0); // NEW
    assert.equal(h.preview().selectionEnd, h.preview().value.length); // NEW
    assert.equal(h.button('Open email draft').disabled, false); // CHANGE
    assert.equal(h.button('Copy Invitation').disabled, false); // NEW
}); // NEW

test('closing during preparation stops email launch and delayed focus without revoking the invite', async t => { // NEW
    let finish; // NEW
    const h = inviteDeliveryFixture(t, { prepare(result) { return new Promise(resolve => { finish = () => resolve({ ...result.emailDraft, body: 'FULL SETUP' }); }); } }); // NEW
    h.users.openInviteDelivery(h.result); // NEW
    const done = h.button('Done'); // NEW
    done.dispatchEvent(new h.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // NEW
    const outside = h.document.createElement('button'); h.document.body.appendChild(outside); outside.focus(); // NEW
    finish(); h.flushTimers(); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(h.delivery(), null); // NEW
    assert.equal(h.launches.length, 0); // NEW
    assert.equal(h.document.activeElement, outside); // NEW
    assert.equal(h.users.listPendingInvites()[0].id, h.result.invite.id); // NEW
}); // NEW

test('closing during email launch or clipboard copy never reopens the view or steals focus', async t => { // NEW
    let finishLaunch, failCopy; // NEW
    const h = inviteDeliveryFixture(t, { launch() { return new Promise(resolve => { finishLaunch = () => resolve({ ok: true }); }); }, copy() { return new Promise((resolve, reject) => { failCopy = () => reject(new Error('Clipboard denied')); }); } }); // NEW
    h.users.openInviteDelivery(h.result); // NEW
    await new Promise(setImmediate); // NEW
    h.button('Open email draft').click(); await new Promise(setImmediate); // NEW
    assert.equal(h.button('Open email draft').disabled, true); // CHANGE
    assert.equal(h.button('Copy Invitation').disabled, false); // CHANGE: prepared text stays available during a slow external launch. // NEW
    h.button('Done').click(); // NEW
    const outside = h.document.createElement('button'); h.document.body.appendChild(outside); outside.focus(); // NEW
    finishLaunch(); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(h.delivery(), null); assert.equal(h.document.activeElement, outside); // NEW
    h.win.trellisShare.openEmailDraft = async () => ({ ok: true }); // NEW
    h.users.openInviteDelivery(h.result); // NEW
    await new Promise(setImmediate); // NEW
    h.button('Copy Invitation').click(); await new Promise(setImmediate); h.button('Done').click(); outside.focus(); // CHANGE: close after asynchronous validation has entered clipboard copying.
    failCopy(); // NEW
    await new Promise(setImmediate); // NEW
    assert.equal(h.delivery(), null); assert.equal(h.document.activeElement, outside); // NEW
}); // NEW

test('People & Access Resend renews once and uses the same retained delivery and stable retries', async t => { // NEW
    const h = inviteDeliveryFixture(t); // NEW
    const previousHash = h.users._test.readStore().invites[0].codeHash; // NEW
    h.actions.trellisUsers.funct(); // NEW
    buttonByText(h.document, 'Resend').click(); // NEW
    await new Promise(setImmediate); // NEW
    assert.ok(h.delivery()); // NEW
    const renewedHash = h.users._test.readStore().invites[0].codeHash; // NEW
    assert.notEqual(renewedHash, previousHash); // NEW
    assert.equal(h.prepared[0].invite.id, h.result.invite.id); // NEW
    assert.notEqual(h.prepared[0].code, h.result.code); // NEW
    assert.equal(h.launches.length, 0); // NEW
    h.button('Open email draft').click(); // CHANGE
    await new Promise(setImmediate); // NEW
    assert.equal(h.prepared.length, 1); // NEW
    assert.equal(h.launches.length, 1); // CHANGE
    assert.equal(h.users._test.readStore().invites[0].codeHash, renewedHash); // NEW
    h.button('Done').click(); // NEW
    assert.equal(h.users.listPendingInvites().length, 1); // NEW
}); // NEW

test('slow invitation preparation reports its stage without retrying or enabling incomplete copy', async t => { // NEW
    let finish; const h = inviteDeliveryFixture(t, { prepare(invite, options) { // NEW
        options.onProgress('waiting for editing access'); return new Promise(resolve => { finish = () => resolve(invite.emailDraft); }); // NEW
    } }); // NEW
    let tick; h.win.setInterval = callback => { tick = callback; return 1; }; h.win.clearInterval = () => {}; // NEW
    const now = Date.now; let elapsed = 0; t.mock.method(Date, 'now', () => now() + elapsed); // NEW
    h.users.openInviteDelivery(h.result); assert.match(h.status(), /Waiting for editing access/); // NEW
    elapsed = 6000; tick(); assert.match(h.status(), /Taking longer than usual.*6 seconds.*Still working/); // NEW
    assert.equal(h.button('Open email draft').disabled, true); assert.equal(h.button('Copy Invitation').disabled, true); // CHANGE
    assert.equal(h.prepared.length, 1); h.button('Done').click(); finish(); await new Promise(setImmediate); assert.equal(h.launches.length, 0); // NEW
}); // NEW

test('retained delivery rejects rotated or revoked invitations before launch or clipboard copy', async t => { // NEW
    const h = inviteDeliveryFixture(t); h.users.openInviteDelivery(h.result); await new Promise(setImmediate); // NEW
    h.win.Trellis.sharing.validateInvite = async () => { throw new Error('The invitation code has rotated.'); }; // NEW
    h.button('Copy Invitation').click(); await new Promise(setImmediate); // NEW
    assert.equal(h.copies.length, 0); assert.equal(h.preview().value, ''); assert.equal(h.button('Copy Invitation').disabled, true); // NEW
    assert.match(h.status(), /rotated/); // NEW
}); // NEW

/** Seed accounting uses the same native undo edit as the task state. */ // NEW
test('native sowing completion, correction and reopen update the garden balance before save', () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'), 'utf8'), h.context); // NEW
    const S = h.context.window.TrellisSeedsCore, actor = users.getCurrentUser().id; // NEW
    h.context.mxValueChange = class mxValueChange { // NEW
        constructor(model, cell, value) { this.model = model; this.cell = cell; this.value = value; this.previous = value; } // NEW
        execute() { const previous = this.cell.value; this.cell.value = this.previous; this.previous = previous; } // NEW
    }; // NEW
    h.module.setAttribute('garden_module', '1'); h.module.setAttribute('trellis_owner_user_id', actor); // NEW
    const refs = { current: 'manifest', bindings: { tomato: { table: 'Plants', key: { plant_id: 1 } } }, manifests: { manifest: { heads: { tomato: 'revision' } } } }; // NEW
    h.module.setAttribute('trellis_references_json', JSON.stringify(refs)); // NEW
    h.module.setAttribute('plan_year_json', JSON.stringify({ 2026: { crops: [{ plantId: '1', germRate: 0.8 }] } })); // NEW
    h.module.setAttribute(S.ATTR, JSON.stringify(S.normalize({ version: 1, initialized: true, items: [{ cropRef: 'tomato', seeds: 100 }] }))); // NEW
    const planting = appendChild(h.module, makeXmlCell(h.document, 'seed-planting', { plant_id: '1', plant_count: '16', sow_date: '2026-06-01', tiler_group: '1', trellis_owner_user_id: actor })); // NEW
    h.card.setAttribute('kanban_card', '1'); h.card.setAttribute('task_type_id', 'direct_sowing'); h.card.setAttribute('scheduler_task_key', 'sow::0'); h.card.setAttribute('linkedTo', planting.id); // NEW
    function patch(attributes) { // NEW
        const previous = h.card.value.cloneNode(true); // NEW
        for (const [name, value] of Object.entries(attributes)) if (value == null) h.card.removeAttribute(name); else h.card.setAttribute(name, value); // NEW
        const change = { constructor: { name: 'mxValueChange' }, cell: h.card, previous, value: h.card.value }; // NEW
        const edit = { changes: [change], add(value) { this.changes.push(value); }, undo() { this.rejected = true; } }; // NEW
        h.model.fireChange(edit); assert.equal(edit.rejected, undefined, edit.__trellisUsersRejectedReason); return edit; // NEW
    } // NEW
    const completion = patch({ completed: '2026-06-01', workflow_state: 'DONE' }); // NEW
    assert.equal(S.normalize(h.module.getAttribute(S.ATTR)).items[0].seeds, 80); // NEW
    assert.equal(completion.changes.some(change => change.cell === h.module), true); // NEW
    patch({ trellis_seed_quantity: '25' }); assert.equal(S.normalize(h.module.getAttribute(S.ATTR)).items[0].seeds, 75); // NEW
    patch({ completed: null, workflow_state: 'TODO' }); assert.equal(S.normalize(h.module.getAttribute(S.ATTR)).items[0].seeds, 100); // NEW
    patch({ completed: '2026-06-01', workflow_state: 'DONE' }); assert.equal(S.normalize(h.module.getAttribute(S.ATTR)).items[0].seeds, 75); // NEW
}); // NEW

test('delayed membership restoration cannot outlive logout, a native identity change, or document replacement', async () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Alice'); // CHANGE
    const identity = { identityId: 'identity-Alice', generation: 1 }; // CHANGE
    for (const transition of ['logout', 'identity', 'document']) { // CHANGE
        identityFixture.signIn(users, 'Alice'); let release; // CHANGE
        h.context.window.trellisIdentity.getSession = () => new Promise(resolve => { release = resolve; }); // CHANGE
        const restore = users.restorePortableLogin(); // CHANGE
        if (transition === 'logout') users.clearSession(); // CHANGE
        if (transition === 'identity') users._test.applyIdentitySession({ identityId: 'foreign', generation: 99 }); // CHANGE
        if (transition === 'document') { h.context.window.trellisIdentity.getSession = async () => null; h.ui.fileLoaded({}); await users.whenLoginRestored(); } // CHANGE
        release(identity); assert.equal((await restore).ok, false); assert.equal(users.getCurrentUser(), null); // CHANGE
    } // CHANGE
}); // CHANGE

test('native identity changes clear membership while unchanged heartbeats preserve open access controls', () => { // CHANGE
    let notify; // CHANGE
    const h = loadUsersPlugin({ identityBridge: { getSession: async () => null, onStatus: listener => { notify = listener; } } }), users = h.context.window.Trellis.users; // CHANGE
    identityFixture.seedProject(users, 'Alice'); h.actions.trellisUsers.funct(); // CHANGE
    const controls = [...h.document.querySelectorAll('button')].filter(button => button.textContent === 'Regular'); assert.ok(controls.length); // CHANGE
    notify({ session: { identityId: 'identity-Alice', generation: 1 } }); // CHANGE
    assert.ok(controls.every(control => control.isConnected)); assert.equal(users.getCurrentUser().name, 'Alice'); // CHANGE
    notify({ session: null }); assert.equal(users.getCurrentUser(), null); assert.equal(h.graph.enabled, false); // CHANGE
}); // CHANGE


test('approved profiles persist through normalization and seed only newly created garden role cards', () => { // NEW
    const h = loadUsersPlugin(); installGardenRoleModuleApi(h); const users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Owner'); h.module.style = 'module=1'; h.module.setAttribute('garden_module', '1'); users.stampCreatedOwner(h.module); // NEW
    const bob = identityFixture.addMember(users, 'Bob', false).user, store = users._test.readStore(); store.users.find(user => user.id === bob.id).projectProfile = h.context.window.TrellisPersonalProfile.snapshot({ displayName: '<b>Bobby</b>', email: '', phone: '555', aboutMe: 'Volunteer' }); store.users.find(user => user.id === bob.id).email = 'invitation@example.test'; users._test.writeStore(store); // NEW
    const seeds = []; h.graph.__trellisModules.applyRoleProfile = (role, profile) => { seeds.push({ role, profile }); }; // NEW
    assert.equal(users.setScopeGrant(h.module, { userId: bob.id, preset: 'gardener' }).ok, true); const role = users._test.getUserGardenRoleCard(bob.id, h.module).cell; // NEW
    assert.equal(seeds.length, 1); assert.equal(seeds[0].profile.phone, '555'); assert.equal(roleFieldText(role, 'role_name'), '&lt;b&gt;Bobby&lt;/b&gt;'); assert.equal(roleFieldText(role, 'role_contact'), ''); assert.equal(users.listUsers().find(user => user.id === bob.id).projectProfile.email, ''); // NEW
    const name = role.children.find(child => String(child.style).includes('role_name=1')); h.model.setValue(name, ''); // NEW
    assert.equal(users.setScopeGrant(h.module, { userId: bob.id, preset: 'coordinator' }).ok, true); assert.equal(seeds.length, 1); assert.equal(roleFieldText(role, 'role_name'), ''); // NEW
    assert.equal(users._test.readStore().users.find(user => user.id === bob.id).email, 'invitation@example.test'); // NEW
}); // NEW


test('invitation account-name corrections preserve the shared personal display name and separate contact email', async () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users; identityFixture.seedProject(users, 'Owner'); h.module.style = 'module=1'; users.stampCreatedOwner(h.module); // NEW
    const invite = users.createPendingInvite({ email: 'invited@example.test', scopeCellIds: [h.module.id] }), session = { identityId: 'identity-member', generation: 7, username: 'Member' }; assert.equal(invite.ok, true); h.context.window.trellisIdentity.getSession = async () => session; // NEW
    const result = await users.finishIdentityJoin({ ...session, userId: invite.invite.pendingUserId, email: 'invited@example.test', code: invite.code, displayName: 'Corrected project name', projectProfile: h.context.window.TrellisPersonalProfile.snapshot({ displayName: 'Original display name', email: '', phone: '555', aboutMe: 'Volunteer' }) }); // NEW
    assert.equal(result.ok, true); assert.equal(result.user.name, 'Corrected project name'); assert.equal(result.user.projectProfile.displayName, 'Original display name'); assert.equal(result.user.projectProfile.email, ''); assert.equal(result.user.email, 'invited@example.test'); // NEW
}); // NEW


test('avatar publication uses only the current identity membership and preserves project-specific text', async () => { // NEW
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users, core = h.context.window.TrellisPersonalProfile; identityFixture.seedProject(users, 'Owner'); const bob = identityFixture.addMember(users, 'Bob', false).user, store = users._test.readStore(); store.users.find(user => user.id === bob.id).projectProfile = core.snapshot({ displayName: 'Project Bob', email: 'contact@example.test', aboutMe: 'Keep this introduction', phone: '555' }); users._test.writeStore(store); identityFixture.signIn(users, 'Bob'); // NEW
    const expected = await h.context.window.trellisIdentity.getSession(), before = users._test.readStore(), avatar = { version: '1', dataUrl: 'data:image/png;base64,AAAA', editing: { sourceDataUrl: 'data:image/png;base64,BBBB', shape: 'hexagon', zoom: 2, centerX: 0.5, centerY: 0.5 } }; // NEW
    assert.equal(users.updateProjectAvatar(avatar, expected).ok, true); const after = users._test.readStore(), saved = after.users.find(user => user.id === bob.id); assert.equal(saved.projectProfile.avatar.shape, 'hexagon'); assert.equal(saved.projectProfile.avatar.editing, undefined); assert.equal(saved.projectProfile.aboutMe, 'Keep this introduction'); assert.equal(saved.projectProfile.email, 'contact@example.test'); assert.deepEqual(after.users.find(user => user.id !== bob.id), before.users.find(user => user.id !== bob.id)); // NEW
    assert.equal(users.updateProjectAvatar(null, { ...expected, generation: -1 }).ok, false); assert.equal(users.updateProjectAvatar(null, expected).ok, true); assert.equal(users._test.readStore().users.find(user => user.id === bob.id).projectProfile.avatar, null); assert.equal(users.updateProjectAvatar(null, expected).changed, false); users.clearSession(); assert.equal(users.updateProjectAvatar(avatar, expected).ok, false); // NEW
}); // NEW

test('full profile publication changes only the current member and rejects stale revisions and login generations', async () => { // CHANGE
    const h = loadUsersPlugin(), users = h.context.window.Trellis.users, core = h.context.window.TrellisPersonalProfile; identityFixture.seedProject(users, 'Owner'); const bob = identityFixture.addMember(users, 'Bob', false).user; identityFixture.signIn(users, 'Bob'); // CHANGE
    const expected = await h.context.window.trellisIdentity.getSession(), before = users._test.readStore(), profile = core.snapshot({ displayName: 'Shared Bob', aboutMe: 'Canonical introduction', email: 'contact@example.test', phone: '555' }), revision = { time: 2, recordId: 'profile-2' }; // CHANGE
    assert.equal(users.updateProjectProfile(profile, revision, expected).ok, true); const after = users._test.readStore(), saved = after.users.find(user => user.id === bob.id); assert.equal(saved.projectProfile.displayName, 'Shared Bob'); assert.equal(saved.name, 'Bob'); assert.equal(saved.admin, false); // CHANGE
    assert.deepEqual(after.users.find(user => user.id !== bob.id), before.users.find(user => user.id !== bob.id)); assert.equal(users.updateProjectProfile(profile, revision, expected).changed, false); // CHANGE
    assert.equal(users.updateProjectProfile({}, { time: 1, recordId: 'profile-1' }, expected).ok, false); assert.equal(users.updateProjectProfile(profile, revision, { ...expected, generation: -1 }).ok, false); // CHANGE
}); // CHANGE
