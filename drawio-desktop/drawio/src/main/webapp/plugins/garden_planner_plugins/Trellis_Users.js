/**
 * Trellis plugin: Users
 *
 * Identity-bound project membership, permissions, and attribution for Trellis.
 * Managed authority is verified against native accepted project policy. // CHANGE
 */
Draw.loadPlugin(function (ui) {
    const graph = ui && ui.editor && ui.editor.graph;
    if (!graph || graph.__trellisUsersInstalled) return;
    graph.__trellisUsersInstalled = true;

    const model = graph.getModel();
    const usersDisposers = []; // CHANGE
    const destroyUsersGraph = graph.destroy; // CHANGE
    graph.destroy = function () { usersDisposers.splice(0).reverse().forEach(dispose => dispose()); return destroyUsersGraph.apply(this, arguments); }; // CHANGE
    const editContext = window.TrellisEditContext?.install(ui); // NEW: capture provenance before model observers and generators run.

    const ATTR_STORE = "trellis_users_json";
    const ATTR_OWNER = "trellis_owner_user_id";
    const ATTR_ACCESS_USERS = "trellis_access_user_ids_json";
    const ATTR_ACCESS_GRANTS = "trellis_access_grants_json";
    const ATTR_ACCESS_OPEN = "trellis_access_open";
    const ATTR_ROLE_USER = "trellis_role_user_id";
    const ATTR_ROLE_GARDEN_MODULE = "trellis_role_garden_module_id";
    const ATTR_ROLE_TEAM_MODULE = "trellis_role_team_module_id";
    const ATTR_ROLE_ARCHIVED_USER = "trellis_role_archived_user_id";
    const ATTR_ROLE_INACTIVE = "trellis_role_inactive";
    const ATTR_GARDEN_TEAM_MODULE = "trellis_team_module_id";
    const ATTR_TEAM_GARDEN_MODULE = "trellis_garden_module_id";
    const ATTR_GARDEN_TASK_MODULE = "trellis_task_module_id";
    const ATTR_TASK_GARDEN_MODULE = "trellis_garden_module_id";
    const ATTR_TEAM_ROLE_ARCHIVE = "trellis_team_role_archive_json";
    const ATTR_TEAM_SECTION = "trellis_team_section"; // NEW
    const ATTR_TEAM_ID = "trellis_team_id"; // NEW
    const ATTR_TEAM_ARCHIVED = "trellis_team_archived"; // NEW
    const ATTR_TEAM_UNASSIGNED = "trellis_team_unassigned"; // NEW
    const ATTR_CREATED_BY = "createdByUserId";
    const ATTR_EDITED_BY = "lastEditedByUserId";
    const ATTR_ACTOR_NAME = "trellis_actor_name";
    const ATTR_ACTOR_ROLE = "trellis_actor_role";
    const ATTR_REMEMBER_DIAGRAM_ID = "trellis_users_diagram_id";
    const ATTR_HISTORY_ID = "trellis_history_id";
    const TEAM_PERMISSION_MODE_CHANGED_EVENT = "trellisTeamPermissionModeChanged"; // NEW

    const PROTECTED_ATTRS = new Set([ATTR_STORE, ATTR_OWNER, ATTR_ACCESS_USERS, ATTR_ACCESS_GRANTS, ATTR_ACCESS_OPEN, ATTR_ROLE_USER, ATTR_ROLE_GARDEN_MODULE, ATTR_ROLE_TEAM_MODULE, ATTR_ROLE_ARCHIVED_USER, ATTR_ROLE_INACTIVE, ATTR_GARDEN_TEAM_MODULE, ATTR_TEAM_GARDEN_MODULE, ATTR_TEAM_ROLE_ARCHIVE, ATTR_TEAM_SECTION, ATTR_TEAM_ID, ATTR_TEAM_ARCHIVED, ATTR_TEAM_UNASSIGNED]); // CHANGE
    const ACCESS_PRESETS = ["visitor", "gardener", "coordinator"];
    const CAP_CREATE_PLANTINGS = "create_plantings";
    const CAP_MANAGE_OWN_PLANTINGS = "manage_own_plantings";
    const CAP_MOVE_TASKS = "move_tasks";
    const CAP_EDIT_TASK_DETAILS = "edit_task_details";
    const CAP_MANAGE_SCOPE_CONTENT = "manage_scope_content";
    const CAP_MANAGE_ACCESS = "manage_access";
    const TASK_DETAIL_ATTRS = new Set(["label", "title", "notes", "card_note", "task_instruction_override", "trellis_details_html", "trellis_comments_json", "start", "end", "due", "assigned_day", "task_estimated_hours", "task_type_id", "task_equipment_ids", "task_planning_override_json", "task_quantity_basis", "task_quantity_value", "task_equipment_estimate_note", "scheduler_dates_locked"]); // CHANGE: discussion uses the existing task-detail capability, with additional lifecycle authorization.
    const TASK_ASSIGNMENT_ATTRS = new Set(["task_assignee_role_ids_json", "task_assignee_team_ids_json"]);
    const SCOPE_GRANT_ATTRS = new Set([ATTR_ACCESS_USERS, ATTR_ACCESS_GRANTS, ATTR_ACCESS_OPEN]);
    const USER_ID_PREFIX = "user_";
    const DIAGRAM_ID_PREFIX = "diagram_users_";
    const INVITE_ID_PREFIX = "invite_";
    const ACCESS_REQUEST_ID_PREFIX = "access_request_";
    const ACCESS_MESSAGE_ID_PREFIX = "access_message_";
    const INVITE_CODE_SALT_PREFIX = "invite_salt_";
    const INVITE_EXPIRY_MS = 14 * 24 * 60 * 60 * 1000;
    const USERS_UI_LAYER_Z = 2000000000;
    const AUTH_OVERLAY_Z = 2147483000;
    const REJECTED_EDIT_POPOVER_MS = 2500;
    const INTERNAL_FLAG = "__trellisUsersInternalChange";
    const REJECT_FLAG = "__trellisUsersRejecting";

    function applyUsersButtonStyle(button, variant, options) {
        if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === "function") {
            window.Trellis.ui.applyButtonStyle(button, variant, options);
        } else if (button) {
            const normalized = variant || "neutral"; // CHANGE: local fallback needs the normalized variant for active styling
            const activeOpen = normalized === "open" && options && options.active === true; // CHANGE: support the shared active-open state even before Trellis UI loads
            const style = { open: ["#2563eb", activeOpen ? "#1e3a8a" : "#1d4ed8", activeOpen ? "#eff6ff" : "#fff"], add: ["#188038", "#166534", "#fff"], close: ["#b91c1c", "#b91c1c", "#fff"], danger: ["#b91c1c", "#fff", "#b91c1c"], neutral: ["#6b7280", "#111827", "#fff"] }[normalized] || ["#6b7280", "#111827", "#fff"]; // NEW
            button.setAttribute("data-trellis-button-variant", normalized);
            button.style.border = "1px solid " + style[0]; // CHANGE
            button.style.background = style[2]; // CHANGE
            button.style.color = style[1]; // CHANGE
            if (activeOpen) button.style.fontWeight = "700"; // CHANGE: fallback active emphasis
        }
        return button;
    }

    let currentUserId = "";
    let membershipSession = null, membershipRequest = 0; // CHANGE: native identity and document generation own membership.
    let projectAccessState = 'idle', projectAccessError = '', accessAttempt = null; // NEW: pending verification is neither denial nor a transport failure.
    let accessDocument = null, accessGeneration = 0, graphOpenedDocument = null; // NEW: file identity and model replacement fence asynchronous membership replies.
    let loginRestoration = Promise.resolve({ ok: false }); // CHANGE: readiness classifies access; it does not imply authentication.
    let pendingIdentityJoin = null; // NEW: retain proven invitation authentication while its atomic account save awaits the native policy update.
    let identityJoinProof = null; // CHANGE: background membership reads may coalesce without replacing the guide's identity proof.
    let panel = null;
    let statusNode = null;
    let inviteRevocationStatus = null; // NEW: track the revoke message through save, undo, and discard.
    const inviteRevocationChanges = new WeakMap(); // NEW: identify revokes in the existing native edit journal.
    let panelRefreshQueued = false; // NEW: coalesce model and policy notifications.
    let peopleFilterNode = null;
    let peopleSearchInput = null;
    let rosterNode = null;
    let accessNode = null;
    let peopleSearchText = "";
    let openGardenAccessUserId = "";
    let gardenAccessSearchText = "";
    let gardenAccessOutsideHandler = null;
    let gardenAccessKeyHandler = null;
    let teamPermissionMode = null; // NEW
    let teamPermissionOverlay = null; // NEW
    let teamPermissionBadgeHost = null; // NEW
    let teamPermissionCollapsed = new Set(); // NEW
    let syncingTeamDerivedGrants = false; // NEW
    let authOverlay = null;
    let authOverlayCleanup = null; // NEW: modal keyboard ownership ends with its access surface.
    let toolbarButton = null;
    let graphAuthBlocked = false;
    let graphXmlLoading = 0;
    let selectionListenerInstalled = false;
    let lastGraphPointerPoint = null;
    let rejectedEditPopover = null;
    let rejectedEditDismissTimer = 0;
    let rejectedEditDismissPaused = false;
    let rejectedEditKeyHandler = null;
    let rejectedEditOutsideHandler = null;

    function nowMs() {
        return Date.now();
    }

    function metadataCell() {
        return (graph.getDefaultParent && graph.getDefaultParent()) || model.getRoot();
    }

    function ensureXmlValue(cell) {
        if (!cell) return null;
        const value = cell.value;
        if (value && typeof value === "object" && value.nodeType === 1) return value;
        const doc = mxUtils.createXmlDocument();
        const obj = doc.createElement("object");
        if (value != null && value !== "") obj.setAttribute("label", String(value));
        model.setValue(cell, obj);
        return obj;
    }

    function ensureXmlValueDirect(cell) {
        if (!cell) return null;
        const value = cell.value;
        if (value && typeof value === "object" && value.nodeType === 1) return value;
        const doc = mxUtils.createXmlDocument();
        const obj = doc.createElement("object");
        if (value != null && value !== "") obj.setAttribute("label", String(value));
        cell.value = obj;
        return obj;
    }

    function cloneCellValueForUndo(value) {
        return value && typeof value === "object" && typeof value.cloneNode === "function" ? value.cloneNode(true) : value;
    }

    function TrellisUsersValueChange(cell, previous, value) {
        this.cell = cell;
        this.previous = previous;
        this.value = value;
        this.__trellisUsersActorStamp = true;
    }

    TrellisUsersValueChange.prototype.execute = function () {
        if (!this.cell) return;
        const next = this.previous;
        this.previous = this.cell.value;
        this.cell.value = next;
    };

    function diagramSharedPolicy() { // NEW: match policy to this document even while composing a draft write.
        if (window.trellisFieldWorker) return graph.__trellisSharedPolicy || null; // NEW: the native job fixes the accepted project policy across its existing pages.
        const cell = metadataCell(), id = cell?.getAttribute?.(ATTR_HISTORY_ID) || cell?.getAttribute?.(ATTR_REMEMBER_DIAGRAM_ID);
        return id && graph.__trellisSharedPolicy?.diagramId === id ? graph.__trellisSharedPolicy : null; // CHANGE
    }

    function sharedPolicy() { // CHANGE: internal reads still use the native model.
        return graph[INTERNAL_FLAG] ? null : diagramSharedPolicy(); // CHANGE
    }
    function getAttr(cell, key) {
        if (PROTECTED_ATTRS.has(key) && key !== ATTR_STORE && sharedPolicy()) { // CHANGE
            const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
            const cells = sharedPolicy().cells, live = cells.get(JSON.stringify([page, String(cell?.id)])) || cells.get(JSON.stringify(['', String(cell?.id)])); // CHANGE
            if (live) return live.attributes[key] ?? null;
        } // NEW
        return cell && typeof cell.getAttribute === "function" ? cell.getAttribute(key) : null;
    }

    function setAttr(cell, key, value) {
        if (!cell || !key) return;
        const source = ensureXmlValue(cell), node = source && source.cloneNode(true); // CHANGE: retain the real prior XML value for policy validation and native undo.
        if (!node) return;
        if (value == null || value === "") node.removeAttribute(key);
        else node.setAttribute(key, String(value));
        if (model && typeof model.setValue === "function") model.setValue(cell, node);
    }

    function parseJson(text, fallback) {
        try { return JSON.parse(text); } catch (e) { return fallback; }
    }

    function normalizeUser(user) {
        const source = user || {};
        const id = String(source.id || "").trim();
        const name = String(source.name || "").trim();
        if (!id || !name) return null;
        return {
            id,
            name,
            email: normalizeEmail(source.email || ""),
            ...(source.projectProfile === undefined ? {} : { projectProfile: window.TrellisPersonalProfile.snapshot(source.projectProfile) }),
            ...(source.projectProfileRevision === undefined ? {} : { projectProfileRevision: window.TrellisPersonalProfile.revision(source.projectProfileRevision) }), // NEW // NEW: preserve reviewed project details through normalization.
            portableIdentityId: String(source.portableIdentityId || ""), // NEW: explicit proven account linkage survives normalization.
            admin: !!source.admin,
            disabled: !!source.disabled,
            ...(source.reactivationReview === undefined ? {} : { reactivationReview: JSON.parse(JSON.stringify(source.reactivationReview)) }), // NEW: retain the accepted review through later roster normalization.
            createdAt: Number(source.createdAt) || nowMs()
        };
    }

    function normalizePendingUser(user) {
        const source = user || {};
        const id = String(source.id || "").trim();
        const email = normalizeEmail(source.email || "");
        if (!id || !email) return null;
        return {
            id,
            email,
            invitedBy: String(source.invitedBy || ""),
            invitedAt: Number(source.invitedAt) || nowMs(),
            disabled: !!source.disabled
        };
    }

    function normalizeInvite(invite) {
        const source = invite || {};
        const id = String(source.id || "").trim();
        const pendingUserId = String(source.pendingUserId || "").trim();
        const email = normalizeEmail(source.email || "");
        if (!id || !pendingUserId || !email) return null;
        return {
            id,
            pendingUserId,
            email,
            codeSalt: String(source.codeSalt || ""),
            codeHash: String(source.codeHash || ""),
            scopeCellIds: Array.isArray(source.scopeCellIds) ? Array.from(new Set(source.scopeCellIds.map(String).filter(Boolean))).sort() : [],
            scopeLabels: Array.isArray(source.scopeLabels) ? source.scopeLabels.map(String).filter(Boolean) : [],
            preset: normalizePreset(source.preset),
            capabilities: normalizeCapabilities(source.capabilities, source.preset),
            createdBy: String(source.createdBy || ""),
            createdAt: Number(source.createdAt) || nowMs(),
            expiresAt: Number(source.expiresAt) || (nowMs() + INVITE_EXPIRY_MS),
            status: String(source.status || "pending")
        };
    }

    function normalizeAccessRequest(request) {
        const source = request || {};
        const id = String(source.id || "").trim();
        const requesterUserId = String(source.requesterUserId || "").trim();
        const scopeCellId = String(source.scopeCellId || "").trim();
        if (!id || !requesterUserId || !scopeCellId) return null;
        const status = String(source.status || "pending").toLowerCase() === "denied" ? "denied" : "pending";
        return {
            id,
            requesterUserId,
            scopeCellId,
            scopeType: String(source.scopeType || "scope"),
            scopeLabel: String(source.scopeLabel || source.scopeCellId || "Scope"),
            requestedPreset: normalizePreset(source.requestedPreset || source.preset),
            note: String(source.note || ""),
            status,
            createdAt: Number(source.createdAt) || nowMs(),
            updatedAt: Number(source.updatedAt) || Number(source.createdAt) || nowMs(),
            decidedBy: String(source.decidedBy || ""),
            decidedAt: Number(source.decidedAt) || 0,
            decisionNote: String(source.decisionNote || "")
        };
    }

    function normalizeAccessMessage(message) {
        const source = message || {};
        const id = String(source.id || "").trim();
        const requesterUserId = String(source.requesterUserId || "").trim();
        const scopeCellId = String(source.scopeCellId || "").trim();
        const decision = String(source.decision || "").toLowerCase() === "denied" ? "denied" : "approved";
        if (!id || !requesterUserId || !scopeCellId) return null;
        return {
            id,
            requestId: String(source.requestId || ""),
            requesterUserId,
            reviewerUserId: String(source.reviewerUserId || source.decidedBy || ""),
            reviewerName: String(source.reviewerName || ""),
            scopeCellId,
            scopeAncestorCellIds: Array.isArray(source.scopeAncestorCellIds) ? Array.from(new Set(source.scopeAncestorCellIds.map(String).filter(Boolean))).sort() : [],
            scopeType: String(source.scopeType || "scope"),
            scopeLabel: String(source.scopeLabel || source.scopeCellId || "Scope"),
            decision,
            preset: normalizePreset(source.preset || source.grantedPreset || source.requestedPreset),
            note: String(source.note || source.decisionNote || ""),
            createdAt: Number(source.createdAt) || nowMs(),
            readAt: Number(source.readAt) || 0,
            dismissedAt: Number(source.dismissedAt) || 0
        };
    }

    function normalizeStore(raw) {
        const source = raw && typeof raw === "object" ? raw : {};
        const users = Array.isArray(source.users) ? source.users.map(normalizeUser).filter(Boolean) : [];
        const pendingUsers = Array.isArray(source.pendingUsers) ? source.pendingUsers.map(normalizePendingUser).filter(Boolean) : [];
        const invites = Array.isArray(source.invites) ? source.invites.map(normalizeInvite).filter(Boolean) : [];
        const accessRequests = Array.isArray(source.accessRequests) ? source.accessRequests.map(normalizeAccessRequest).filter(Boolean) : [];
        const accessMessages = Array.isArray(source.accessMessages) ? source.accessMessages.map(normalizeAccessMessage).filter(Boolean) : [];
        return { schemaVersion: 1, ...(source.projectOwnership === 1 ? { projectOwnership: 1 } : {}), usersEnabled: source.usersEnabled === true || source.usersEnabled === "1", users, pendingUsers, invites, accessRequests, accessMessages };
    }

    function readLocalStore() { // NEW: inspect the actual contents of the native draft.
        return normalizeStore(parseJson(getAttr(metadataCell(), ATTR_STORE), null)); // CHANGE
    }

    function readStore() {
        if (window.trellisFieldWorker && graph.__trellisSharedPolicy) return normalizeStore(graph.__trellisSharedPolicy.store); // NEW
        const policy = sharedPolicy(); // CHANGE
        return policy ? normalizeStore(policy.store) : readLocalStore(); // CHANGE
    }

    function invitationVersion(invite) { // NEW: ignore status when comparing the exact version submitted for revocation.
        return JSON.stringify({ ...invite, status: "pending" }); // NEW
    }

    function applyDraftRevocations(store) { // NEW: preserve the active native revokes over the accepted snapshot.
        const policy = diagramSharedPolicy(); // NEW
        if (!policy) return store; // NEW
        const revocations = pendingPermissionChanges().map(change => inviteRevocationChanges.get(change))
            .filter(revocation => revocation?.diagramId === policy.diagramId); // NEW
        if (!revocations.length) return store; // NEW
        const accepted = normalizeStore(policy.store), draft = readLocalStore(); // NEW
        const removedUsers = new Set(); // NEW
        for (const { id, version } of revocations) { // NEW
            const original = accepted.invites.find(invite => invite.id === id); // NEW
            const local = draft.invites.find(invite => invite.id === id); // NEW
            if (original?.status !== "pending" || local?.status !== "revoked" ||
                invitationVersion(original) !== version || invitationVersion(local) !== version) continue; // NEW: ignore stale journal entries and concurrent invitation changes.
            const invite = store.invites.find(entry => entry.id === id); // NEW
            if (invite?.status !== "pending" || invitationVersion(invite) !== version) continue; // NEW
            invite.status = "revoked"; // NEW
            removedUsers.add(invite.pendingUserId); // NEW
        }
        if (removedUsers.size) store.pendingUsers = store.pendingUsers.filter(user => !removedUsers.has(user.id)); // NEW
        return store; // NEW
    }

    function readInvitationStore() { // NEW: invitation commands and the pending list see the draft revocations.
        return applyDraftRevocations(readStore()); // NEW
    }

    function writeStoreAttribute(store) { // NEW: preserve draft revokes when any command rewrites the users attribute.
        setAttr(metadataCell(), ATTR_STORE, JSON.stringify(applyDraftRevocations(normalizeStore(store)))); // NEW
    }

    function writeStore(store) {
        const previousInternal = graph[INTERNAL_FLAG]; // NEW: preserve an enclosing permission command transaction.
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try {
            writeStoreAttribute(store); // CHANGE
        } finally {
            model.endUpdate();
            graph[INTERNAL_FLAG] = previousInternal; // CHANGE
        }
        updateToolbarButton();
        refreshPanel();
        dispatchUsersStoreChanged();
    }

    function dispatchUsersStoreChanged() {
        try {
            if (window && typeof window.dispatchEvent === "function" && typeof window.CustomEvent === "function") window.dispatchEvent(new window.CustomEvent("trellisUsersStoreChanged"));
        } catch (_) { }
    }

    function stableHash(text) {
        let h = 2166136261;
        const s = String(text == null ? "" : text);
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
        }
        return (h >>> 0).toString(16);
    }

    function makeId(prefix) {
        return prefix + nowMs().toString(36) + "_" + Math.random().toString(36).slice(2, 9);
    }

    function normalizeEmail(email) {
        return String(email || "").trim().toLowerCase();
    }

    function validEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
    }

    function makeInviteCode() {
        return Math.random().toString(36).slice(2, 6).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    }

    function hashInviteCode(code, salt) {
        return stableHash(String(salt || "") + "::invite::" + String(code || "").trim().toUpperCase());
    }

    function userById(id) {
        return readStore().users.find(function (user) { return user.id === id && !user.disabled; }) || null;
    }

    function storedUserById(id) {
        return readStore().users.find(function (user) { return user.id === id; }) || null;
    }

    function publicUser(user) {
        if (!user) return null;
        return { id: user.id, name: user.name, email: user.email || "", admin: !!user.admin, disabled: !!user.disabled, portableIdentityId: user.portableIdentityId || "", ...(user.projectProfile === undefined ? {} : { projectProfile: window.TrellisPersonalProfile.snapshot(user.projectProfile) }), ...(user.projectProfileRevision === undefined ? {} : { projectProfileRevision: window.TrellisPersonalProfile.revision(user.projectProfileRevision) }) }; // CHANGE: expose only the reviewed project profile.
    }

    function listUsers() {
        return readStore().users.map(publicUser);
    }

    function publicInvite(invite, at = nowMs()) { // CHANGE: the host captures time; the policy receives it explicitly.
        if (!invite) return null;
        const expired = window.TrellisPermissionCore.invitationStatus(invite, at) === "expired"; // CHANGE
        return {
            id: invite.id,
            email: invite.email,
            pendingUserId: invite.pendingUserId,
            scopeCellIds: (invite.scopeCellIds || []).slice(),
            scopeLabels: (invite.scopeLabels || []).slice(),
            preset: normalizePreset(invite.preset),
            capabilities: normalizeCapabilities(invite.capabilities, invite.preset),
            createdBy: invite.createdBy || "",
            createdAt: invite.createdAt || 0,
            expiresAt: invite.expiresAt || 0,
            status: expired ? "expired" : invite.status
        };
    }

    function publicAccessRequest(request) {
        const normalized = normalizeAccessRequest(request);
        if (!normalized) return null;
        const requester = storedUserById(normalized.requesterUserId);
        const scopeCell = model.getCell && model.getCell(normalized.scopeCellId);
        return {
            id: normalized.id,
            requesterUserId: normalized.requesterUserId,
            requesterName: requester ? requester.name : normalized.requesterUserId,
            requesterDisabled: requester ? !!requester.disabled : true,
            scopeCellId: normalized.scopeCellId,
            scopeType: scopeCell ? (eligibleScopeType(scopeCell) || normalized.scopeType) : normalized.scopeType,
            scopeLabel: scopeCell ? cellLabel(scopeCell) : normalized.scopeLabel,
            requestedPreset: normalizePreset(normalized.requestedPreset),
            note: normalized.note,
            status: normalized.status,
            createdAt: normalized.createdAt,
            updatedAt: normalized.updatedAt,
            decidedBy: normalized.decidedBy,
            decidedAt: normalized.decidedAt,
            decisionNote: normalized.decisionNote,
            scopeMissing: !accessRequestScopeIsAvailable(scopeCell)
        };
    }

    function publicAccessMessage(message) {
        const normalized = normalizeAccessMessage(message);
        if (!normalized) return null;
        const reviewer = storedUserById(normalized.reviewerUserId);
        const scopeCell = model.getCell && model.getCell(normalized.scopeCellId);
        return {
            id: normalized.id,
            requestId: normalized.requestId,
            requesterUserId: normalized.requesterUserId,
            reviewerUserId: normalized.reviewerUserId,
            reviewerName: reviewer ? reviewer.name : (normalized.reviewerUserId || normalized.reviewerName),
            scopeCellId: normalized.scopeCellId,
            scopeAncestorCellIds: (normalized.scopeAncestorCellIds || []).slice(),
            scopeType: scopeCell ? (eligibleScopeType(scopeCell) || normalized.scopeType) : normalized.scopeType,
            scopeLabel: scopeCell ? cellLabel(scopeCell) : normalized.scopeLabel,
            decision: normalized.decision,
            preset: normalizePreset(normalized.preset),
            note: normalized.note,
            createdAt: normalized.createdAt,
            readAt: normalized.readAt,
            dismissedAt: normalized.dismissedAt,
            unread: !normalized.readAt,
            scopeMissing: !accessRequestScopeIsAvailable(scopeCell)
        };
    }

    function normalizePreset(value) {
        const preset = String(value || "visitor").trim().toLowerCase();
        if (preset === "viewer") return "visitor";
        if (preset === "grower" || preset === "task") return "gardener";
        if (preset === "manager") return "coordinator";
        return ACCESS_PRESETS.indexOf(preset) >= 0 ? preset : "visitor";
    }

    function normalizeCapabilities(capabilities, preset) {
        return window.TrellisPermissionCore.grantCapabilities(preset, capabilities); // CHANGE: the shared policy defines stored role permissions.
    }

    function presetRank(preset) {
        const normalized = normalizePreset(preset); // NEW
        return normalized === "coordinator" ? 3 : (normalized === "gardener" ? 2 : (normalized === "visitor" ? 1 : 0)); // NEW
    }

    function morePermissivePreset(left, right) {
        return presetRank(left) >= presetRank(right) ? normalizePreset(left) : normalizePreset(right); // NEW
    }

    function grantSubjectType(source) {
        if (source && (source.subjectType === "team" || source.teamId)) return "team"; // NEW
        return "user"; // NEW
    }

    function grantSubjectKey(grant) {
        const normalized = normalizeGrant(grant); // NEW
        if (!normalized) return ""; // NEW
        return normalized.subjectType + ":" + (normalized.subjectType === "team" ? normalized.teamId : normalized.userId) + (normalized.derived ? ":derived:" + (normalized.sourceTeamIds || []).join("|") : ":manual"); // NEW
    }

    function normalizeGrant(grant) {
        const source = grant || {};
        const subjectType = grantSubjectType(source); // NEW
        const userId = subjectType === "user" ? String(source.userId || source.id || "").trim() : ""; // CHANGE
        const teamId = subjectType === "team" ? String(source.teamId || source.id || "").trim() : ""; // NEW
        if (subjectType === "user" && !userId) return null; // CHANGE
        if (subjectType === "team" && !teamId) return null; // NEW
        const preset = normalizePreset(source.preset);
        const normalized = { subjectType, preset, capabilities: normalizeCapabilities(source.capabilities, preset) }; // CHANGE
        if (userId) normalized.userId = userId; // NEW
        if (teamId) normalized.teamId = teamId; // NEW
        if (source.derived === true || source.derived === "1") normalized.derived = true; // NEW
        const sourceTeamIds = Array.isArray(source.sourceTeamIds) ? source.sourceTeamIds.map(String).filter(Boolean).sort() : []; // NEW
        if (normalized.derived && sourceTeamIds.length) normalized.sourceTeamIds = Array.from(new Set(sourceTeamIds)); // NEW
        return normalized; // CHANGE
    }

    function grantsFromAttr(cell) {
        const parsed = parseJson(getAttr(cell, ATTR_ACCESS_GRANTS), []);
        if (!Array.isArray(parsed)) return [];
        const bySubject = new Map(); // CHANGE
        parsed.map(normalizeGrant).filter(Boolean).forEach(function (grant) { bySubject.set(grantSubjectKey(grant), grant); }); // CHANGE
        return Array.from(bySubject.values()).sort(function (left, right) { return grantSubjectKey(left).localeCompare(grantSubjectKey(right)); }); // CHANGE
    }

    function setGrantsAttr(cell, grants) {
        const normalized = (grants || []).map(normalizeGrant).filter(Boolean).sort(function (left, right) { return grantSubjectKey(left).localeCompare(grantSubjectKey(right)); }); // CHANGE
        setAttr(cell, ATTR_ACCESS_GRANTS, normalized.length ? JSON.stringify(normalized.map(publicGrant).filter(Boolean)) : ""); // CHANGE
    }

    function publicGrant(grant) {
        const normalized = normalizeGrant(grant);
        if (!normalized) return null; // CHANGE
        const out = { preset: normalized.preset, capabilities: normalized.capabilities.slice() }; // CHANGE
        if (normalized.subjectType === "team" || normalized.derived) out.subjectType = normalized.subjectType; // NEW
        if (normalized.userId) out.userId = normalized.userId; // NEW
        if (normalized.teamId) out.teamId = normalized.teamId; // NEW
        if (normalized.derived) { out.derived = true; out.sourceTeamIds = (normalized.sourceTeamIds || []).slice(); } // NEW
        return out; // CHANGE
    }

    function getScopeGrants(cell) {
        return grantsFromAttr(cell).map(publicGrant).filter(Boolean);
    }

    function storedOrPendingUserById(id) {
        const store = readStore();
        return store.users.find(function (user) { return user.id === id && !user.disabled; }) || store.pendingUsers.find(function (user) { return user.id === id && !user.disabled; }) || null;
    }

    function listPendingInvites(at = nowMs()) { // CHANGE: optional evaluation time preserves the existing API.
        const store = readInvitationStore(); // CHANGE: listing never persists expiry or changes grants.
        return store.invites.filter(function (invite) { return window.TrellisPermissionCore.invitationStatus(invite, at) === "pending" && canManageInvite(invite); }).map(invite => publicInvite(invite, at)); // CHANGE: filtering and projection use the same evaluation time.
    }

    function localStore() {
        try { return window && window.localStorage ? window.localStorage : null; } catch (e) { return null; }
    }

    function usersDebugEnabled() {
        const store = localStore();
        const win = typeof window !== "undefined" ? window : null;
        return !!(win && win.__TRELLIS_USERS_DEBUG__ === true) || !!(store && store.getItem("trellis_users_debug") === "1");
    }

    function consoleGroup(label, payload, body) {
        if (!usersDebugEnabled() || typeof console === "undefined") return;
        try {
            if (console.groupCollapsed) console.groupCollapsed(label, payload || "");
            else if (console.log) console.log(label, payload || "");
            if (body) body();
        } catch (e) {
            try { if (console.log) console.log("[TrellisUsers] debug logging failed", e); } catch (_) { }
        } finally {
            try { if (console.groupEnd) console.groupEnd(); } catch (_) { }
        }
    }

    function debugFlagSnapshot() {
        const store = localStore();
        const win = typeof window !== "undefined" ? window : null;
        return {
            storage: {
                trellis_users_debug: store ? store.getItem("trellis_users_debug") : null,
                trellis_bed_fit_debug: store ? store.getItem("trellis_bed_fit_debug") : null
            },
            windowFlags: {
                users: !!(win && win.__TRELLIS_USERS_DEBUG__ === true),
                bedFit: !!(win && win.__TRELLIS_BED_FIT_DEBUG__ === true)
            }
        };
    }

    function usersDebugStatus() {
        const win = typeof window !== "undefined" ? window : null;
        const user = currentUser();
        const flags = debugFlagSnapshot();
        return {
            plugin: "Trellis_Users.js",
            loaded: true,
            debugEnabled: usersDebugEnabled(),
            url: win && win.location ? String(win.location.href || "") : "",
            origin: win && win.location ? String(win.location.origin || "") : "",
            storage: flags.storage,
            windowFlags: flags.windowFlags,
            usersApiPresent: !!(win && win.Trellis && win.Trellis.users),
            loggedIn: isLoggedIn(),
            currentUser: user ? { id: user.id, name: user.name, email: user.email, admin: !!user.admin } : null
        };
    }

    function debugProbeSnapshot() {
        const win = typeof window !== "undefined" ? window : null;
        const debug = win && win.Trellis && win.Trellis.debug;
        const flags = debugFlagSnapshot();
        return {
            url: win && win.location ? String(win.location.href || "") : "",
            origin: win && win.location ? String(win.location.origin || "") : "",
            usersPluginLoaded: !!(win && win.__TRELLIS_USERS_PLUGIN_LOADED),
            bedFitPluginLoaded: !!(win && win.__TRELLIS_BED_FIT_PLUGIN_LOADED),
            storage: flags.storage,
            windowFlags: flags.windowFlags,
            usersApiPresent: !!(win && win.Trellis && win.Trellis.users),
            tilerFitApiPresent: !!(win && win.USL && win.USL.tiler && typeof win.USL.tiler.retileAndFitToContainingBed === "function"),
            usersStatus: debug && typeof debug.usersStatus === "function" ? debug.usersStatus() : null,
            bedFitStatus: debug && typeof debug.bedFitStatus === "function" ? debug.bedFitStatus() : null
        };
    }

    function debugProbe() {
        const snapshot = debugProbeSnapshot();
        if (typeof console !== "undefined") {
            try {
                if (console.groupCollapsed) console.groupCollapsed("[TrellisDebug] probe");
                else if (console.log) console.log("[TrellisDebug] probe");
                if (console.log) console.log(snapshot);
            } finally {
                try { if (console.groupEnd) console.groupEnd(); } catch (_) { }
            }
        }
        return snapshot;
    }

    function installTrellisDebugSurface() {
        const win = typeof window !== "undefined" ? window : null;
        if (!win) return null;
        win.Trellis = win.Trellis || {};
        const debug = win.Trellis.debug = win.Trellis.debug || {};
        win.__TRELLIS_USERS_PLUGIN_LOADED = true;
        debug.usersStatus = usersDebugStatus;
        debug.enable = function () {
            const store = localStore();
            win.__TRELLIS_USERS_DEBUG__ = true;
            win.__TRELLIS_BED_FIT_DEBUG__ = true;
            if (store) { store.setItem("trellis_users_debug", "1"); store.setItem("trellis_bed_fit_debug", "1"); }
            return debugProbeSnapshot();
        };
        debug.disable = function () {
            const store = localStore();
            win.__TRELLIS_USERS_DEBUG__ = false;
            win.__TRELLIS_BED_FIT_DEBUG__ = false;
            if (store) { store.removeItem("trellis_users_debug"); store.removeItem("trellis_bed_fit_debug"); }
            return debugProbeSnapshot();
        };
        debug.probe = debugProbe;
        return debug;
    }

    function getDiagramLoginKey(create) {
        if (window.trellisFieldWorker) return window.trellisFieldWorker.context.diagramId; // NEW: all pages use the native job's verified project boundary.
        const cell = metadataCell();
        let key = getAttr(cell, ATTR_REMEMBER_DIAGRAM_ID);
        if (!key && !create) key = getAttr(cell, ATTR_HISTORY_ID);
        if (!key && create) {
            key = makeId(DIAGRAM_ID_PREFIX);
            setAttr(cell, ATTR_REMEMBER_DIAGRAM_ID, key);
        }
        return key || "";
    }

    function getDiagramKey(options) {
        const create = typeof options === "boolean" ? options : !!(options && options.create); // NEW: support both object and boolean callers.
        return getDiagramLoginKey(create); // NEW: expose the stable diagram id for local per-diagram Trellis preferences.
    }

    function isEnabled() {
        return !!readStore().usersEnabled;
    }

    function currentUser() { // CHANGE
        const actor = window.trellisFieldWorker?.context; // NEW: a native isolated renderer supplies one verified actor and has no personal identity keys.
        if (actor) return readStore().users.find(user => user.id === actor.workerId && user.portableIdentityId === actor.identityId && !user.disabled) || null; // NEW
        if (!membershipSession || membershipSession.diagramKey !== getDiagramLoginKey(false)) return null; // CHANGE
        const users = readStore().users, matches = users.filter(user => user.portableIdentityId === membershipSession.identityId); // CHANGE
        if (matches.length === 1 && !matches[0].disabled && matches[0].id === currentUserId) return matches[0]; // CHANGE
        const pending = pendingIdentityJoin, store = readStore(); // CHANGE
        if (!pending || pending.identityId !== membershipSession.identityId || pending.generation !== membershipSession.generation || currentUserId !== pending.user.id || pending.diagramKey !== membershipSession.diagramKey || matches.length || users.some(user => user.id === currentUserId)) return null; // CHANGE
        const invite = store.invites.find(entry => entry.id === pending.inviteId && entry.pendingUserId === currentUserId); // CHANGE
        return invite?.status === 'pending' && invite.expiresAt > nowMs() ? pending.user : null; // CHANGE
    } // CHANGE

    function isLoggedIn() {
        return !!currentUser();
    }

    function usesProjectOwnership() { return readStore().projectOwnership === 1; }
    function isProjectOwner() { return usesProjectOwnership() && isAdmin(); }
    function managesGarden(garden) {
        const actor = currentUser();
        return !!actor && isGardenModule(garden) && (usesProjectOwnership() ? !!actor.admin : getAttr(garden, ATTR_OWNER) === actor.id);
    }
    function isProjectModule(cell) {
        return (isGardenModule(cell) || !!getAttr(cell, 'trellis_garden_module_id', '') || !!getAttr(cell, 'roadmap_garden_module_id', '')) && usesProjectOwnership();
    }

    function isAdmin() {
        const user = currentUser();
        return !!(user && user.admin);
    }

    function activeAdmins(store) {
        return (store || readStore()).users.filter(function (user) { return user.admin && !user.disabled; });
    }

    /** Persistent expiry cleanup belongs to authorized invitation commands, never listing or permission queries. */ // NEW
    function expireInvites(store) { // CHANGE
        const source = normalizeStore(store), at = nowMs(); // CHANGE
        const expired = source.invites.filter(invite => window.TrellisPermissionCore.invitationStatus(invite, at) === 'expired' && invite.status === 'pending' && canManageInvite(invite)); // CHANGE
        if (!expired.length) return source; // CHANGE
        const previousInternal = graph[INTERNAL_FLAG]; graph[INTERNAL_FLAG] = true; model.beginUpdate(); // NEW
        try { for (const invite of expired) { invite.status = 'expired'; source.pendingUsers = source.pendingUsers.filter(entry => entry.id !== invite.pendingUserId); removeGrantsForUser(invite.pendingUserId, invite.scopeCellIds); } writeStore(source); } finally { model.endUpdate(); graph[INTERNAL_FLAG] = previousInternal; } // CHANGE
        return source; // CHANGE
    } // CHANGE

    function emailExists(store, email) {
        const clean = normalizeEmail(email);
        return store.users.some(function (user) { return normalizeEmail(user.email) === clean; }) ||
            store.pendingUsers.some(function (user) { return normalizeEmail(user.email) === clean; }) ||
            store.invites.some(function (invite) { return invite.status === "pending" && normalizeEmail(invite.email) === clean; });
    }

    function finalizePublicAuthMutation(message, hadAuthGate) {
        if (hadAuthGate || graphAuthBlocked && isLoggedIn()) closeAuthOverlay(true); // CHANGE: successful guided authentication also restores a gate whose overlay the guide replaced.
        refreshPanel();
        updateToolbarButton();
        if (!hadAuthGate && message) showStatus(message);
        if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent("trellisUsersSessionChanged")); // NEW
    }

    function setUserAdmin(userId, admin) {
        if (!isAdmin()) return { ok: false, reason: usesProjectOwnership() ? "Only Project Owners can change ownership." : "Only admins can change admin status." };
        const store = readStore();
        const user = store.users.find(function (entry) { return entry.id === userId; });
        if (!user) return { ok: false, reason: "Unknown user." };
        if (user.admin && !user.disabled && !admin && activeAdmins(store).length <= 1) return { ok: false, reason: usesProjectOwnership() ? "At least one active Project Owner is required." : "At least one active admin is required." };
        user.admin = !!admin;
        writeStore(store);
        return { ok: true };
    }

    /** Review tokens bind the account's retained authority to this document and authenticated session. */ // NEW
    function getReactivationReview(userId) { // NEW
        const snapshot = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)); // NEW
        const proof = window.TrellisPermissionCore.reactivationReview(snapshot, currentUser()?.id || '', userId, nowMs()); // NEW
        return proof ? { proof, diagramKey: getDiagramLoginKey(false), identityId: membershipSession?.identityId, generation: membershipSession?.generation } : null; // NEW
    } // NEW

    function setUserDisabled(userId, disabled, review) { // CHANGE
        if (!isAdmin()) return { ok: false, reason: usesProjectOwnership() ? "Only Project Owners can disable users." : "Only admins can disable users." };
        const store = readStore();
        const user = store.users.find(function (entry) { return entry.id === userId; });
        if (!user) return { ok: false, reason: "Unknown user." };
        if (user.admin && disabled && activeAdmins(store).length <= 1) return { ok: false, reason: usesProjectOwnership() ? "At least one active Project Owner is required." : "At least one active admin is required." };
        if (user.disabled && !disabled) { // NEW
            if (!review || JSON.stringify(review) !== JSON.stringify(getReactivationReview(userId))) return { ok: false, reason: 'Review the current retained access before reactivating this member.' }; // NEW
            user.reactivationReview = review.proof; // NEW
        } // NEW
        user.disabled = !!disabled;
        if (user.id === currentUserId && user.disabled) { currentUserId = ""; pendingIdentityJoin = null; } // CHANGE: suspension clears membership without a separate project login.
        writeStore(store);
        return { ok: true };
    }

    /** Display the same immutable facts that native publication will revalidate. */ // NEW
    function accessSourceText(source) {
        return [source.label, source.preset ? presetLabel(source.preset) : '', source.kind === 'team' ? 'team' : ''].filter(Boolean).join(' · ') || source.kind;
    }
    function workActionLabel(action) {
        return ({manageScopeGrants:'manage access',createPlanting:'create plantings',manage_inventory:'manage inventory'})[action] || action;
    }
    function showReactivationReview(userId) { // NEW
        const review = getReactivationReview(userId); if (!review) return { ok: false, reason: usesProjectOwnership() ? 'Only a Project Owner can review a suspended member.' : 'Only a project administrator can review a suspended member.' }; // NEW
        const authority = JSON.parse(review.proof.authority), shell = makeAccessDialogShell('Review restored access', 580); if (!shell) return { ok: false }; // NEW
        shell.box.setAttribute('role', 'dialog'); shell.box.setAttribute('aria-label', 'Review restored access'); shell.overlay.dataset.trellisReactivationReview = userId; // NEW
        const intro = document.createElement('p'); intro.textContent = 'Reactivating ' + authority.member.name + ' restores the retained access below. Their account, ownership and history are preserved.'; shell.box.appendChild(intro); // NEW
        const privileges = document.createElement('p'); privileges.textContent = usesProjectOwnership() ? (authority.member.admin ? 'Project Owner privileges will resume.' : 'This member has no project ownership.') : authority.member.admin ? 'Project administrator: yes. Administrator privileges will resume.' : 'Project administrator: no.'; shell.box.appendChild(privileges); // NEW
        const list = document.createElement('div'); list.style.cssText = 'max-height:45vh;overflow:auto;line-height:1.5;'; // NEW
        for (const scope of authority.scopes) { const line = document.createElement('p'); line.textContent = scope.label + ': ' + scope.sources.map(accessSourceText).join('; ') + '. ' + (scope.canWork ? 'Permitted work: ' + scope.actions.map(workActionLabel).join(', ') + '.' : 'View only.'); list.appendChild(line); } // NEW
        if (!authority.scopes.length) list.textContent = 'No retained scope grants or ownership were found.'; // NEW
        shell.box.appendChild(list); // NEW
        const note = document.createElement('p'); note.textContent = 'Approved collaborators can view the complete shared canvas. Device approval remains a separate step.'; shell.box.appendChild(note); // NEW
        const error = document.createElement('p'); error.setAttribute('role', 'status'); shell.box.appendChild(error); // NEW
        shell.box.appendChild(makeButton('Cancel', () => closeAccessDialog(shell.overlay), 'close')); // NEW
        shell.box.appendChild(makeButton('Reactivate with this access', () => { // NEW
            const result = setUserDisabled(userId, false, review); if (!result.ok) { error.textContent = result.reason + ' Close this review and review again.'; return; } // NEW
            closeAccessDialog(shell.overlay); saveAccessEdit({ state: 'waiting', file: ui.getCurrentFile?.(), context: accessEditContext() }); // NEW
        }, 'open')); // NEW
        document.body.appendChild(shell.overlay); return { ok: true }; // NEW
    } // NEW

    function userIdsFromAttr(cell) {
        const parsed = parseJson(getAttr(cell, ATTR_ACCESS_USERS), []);
        return Array.isArray(parsed) ? Array.from(new Set(parsed.map(String).filter(Boolean))).sort() : [];
    }

    function setUserIdsAttr(cell, ids) {
        const next = Array.from(new Set((ids || []).map(String).filter(Boolean))).sort();
        setAttr(cell, ATTR_ACCESS_USERS, next.length ? JSON.stringify(next) : "");
    }

    function traverseCells(cell, visit) {
        if (!cell || !visit) return;
        visit(cell);
        const count = model.getChildCount ? model.getChildCount(cell) : ((cell.children || []).length);
        for (let i = 0; i < count; i++) traverseCells(model.getChildAt ? model.getChildAt(cell, i) : cell.children[i], visit);
    }

    function getStyle(cell) {
        return cell && typeof cell.getStyle === "function" ? (cell.getStyle() || "") : ((cell && cell.style) || "");
    }

    function styleFlag(cell, key) {
        return new RegExp("(?:^|;)" + key + "=1(?:;|$)").test(getStyle(cell));
    }

    function isModuleCell(cell) {
        return !!cell && (styleFlag(cell, "module") || getAttr(cell, "garden_module") === "1" || getAttr(cell, "team_module") === "1" || getAttr(cell, "task_module") === "1");
    }

    function isGardenModule(cell) {
        return !!cell && (getAttr(cell, "garden_module") === "1" || getAttr(cell, "trellis_garden_module") === "1");
    }

    function isTeamModule(cell) {
        return !!cell && getAttr(cell, "team_module") === "1";
    }

    function isGardenBed(cell) {
        return !!cell && (getAttr(cell, "garden_bed") === "1" || getAttr(cell, "gardenBed") === "1" || getAttr(cell, "is_garden_bed") === "1");
    }

    function isTilerGroup(cell) {
        return !!cell && (getAttr(cell, "tiler_group") === "1" || styleFlag(cell, "tiler_group"));
    }

    function isGeneratedPlantTile(cell) {
        if (!cell || getAttr(cell, "plant_tiler") !== "1") return false;
        return getAttr(cell, "auto") === "1" || !!getAttr(cell, "tile_r") || !!getAttr(cell, "tile_c");
    }

    /** Summaries are generated presentation children, distinct from individual plant tiles. */ // NEW
    function isPlantingSummary(cell) { // NEW
        return !!cell && getAttr(cell, "lod_summary") === "1"; // NEW
    } // NEW

    function isTaskBoard(cell) {
        const key = String(getAttr(cell, "board_key") || "");
        return key === "KANBAN_BOARD" || key === "MAIN_KANBAN_BOARD" || getAttr(cell, "roadmap_type") === "board"; // CHANGE: board membership/access policies also apply to project roadmaps.
    }

    function isTaskCard(cell) {
        return !!cell && (getAttr(cell, "kanban_card") === "1" || styleFlag(cell, "kanban_card"));
    }

    function isRoleCard(cell) {
        return !!cell && styleFlag(cell, "role_card");
    }

    function modulesApi() {
        return graph && graph.__trellisModules || null; // NEW
    }

    function isTeamSection(cell) {
        const modules = modulesApi(); // NEW
        if (modules && typeof modules.isTeamSection === "function") return modules.isTeamSection(cell); // NEW
        return !!cell && (getAttr(cell, ATTR_TEAM_SECTION) === "1" || styleFlag(cell, ATTR_TEAM_SECTION)); // NEW
    }

    function isActiveTeamSection(cell) {
        const modules = modulesApi(); // NEW
        if (modules && typeof modules.isActiveTeamSection === "function") return modules.isActiveTeamSection(cell); // NEW
        return isTeamSection(cell) && getAttr(cell, ATTR_TEAM_ARCHIVED) !== "1"; // NEW
    }

    function isUnassignedTeamSection(cell) {
        const modules = modulesApi(); // NEW
        if (modules && typeof modules.isUnassignedTeamSection === "function") return modules.isUnassignedTeamSection(cell); // NEW
        return isTeamSection(cell) && getAttr(cell, ATTR_TEAM_UNASSIGNED) === "1"; // NEW
    }

    function teamSectionId(cell) {
        if (!isTeamSection(cell)) return ""; // NEW
        const modules = modulesApi(); // NEW
        if (modules && typeof modules.teamSectionId === "function") return modules.teamSectionId(cell); // NEW
        let id = String(getAttr(cell, ATTR_TEAM_ID) || "").trim(); // NEW
        if (id) return id; // NEW
        id = "team_" + (cellId(cell) || Math.random().toString(36).slice(2)); // NEW
        setAttr(cell, ATTR_TEAM_ID, id); // NEW
        return id; // NEW
    }

    function teamSectionIdForRead(cell) {
        return isTeamSection(cell) ? String(getAttr(cell, ATTR_TEAM_ID) || cellId(cell) || "").trim() : ""; // NEW
    }

    function teamSectionForId(teamId) {
        const target = String(teamId || "").trim(); // NEW
        if (!target) return null; // NEW
        return allCellsMatching(function (cell) { return isTeamSection(cell) && teamSectionIdForRead(cell) === target; })[0] || null; // NEW
    }

    function activeAccessTeamIdsForRoleCard(roleCard) {
        if (!isRoleCard(roleCard)) return []; // NEW
        const teams = []; // NEW
        const parent = parentOf(roleCard); // NEW
        if (isActiveTeamSection(parent) && !isUnassignedTeamSection(parent)) teams.push(parent); // NEW
        allCellsMatching(function (cell) { return isActiveTeamSection(cell) && !isUnassignedTeamSection(cell) && hasLink(roleCard, cellId(cell)) && hasLink(cell, cellId(roleCard)); }).forEach(function (team) { // NEW
            if (teams.indexOf(team) < 0) teams.push(team); // NEW
        }); // NEW
        return Array.from(new Set(teams.map(teamSectionIdForRead).filter(Boolean))); // NEW
    }

    function activeAccessTeamIdsForUser(userId) { // CHANGE
        if (sharedPolicy()) return new Set(sharedPolicy().teams[userId] || []); // CHANGE
        return new Set(window.TrellisPermissionCore.activeTeams(permissionQuerySnapshot(null), userId)); // CHANGE
    } // CHANGE

    function hasLink(cell, id) {
        const target = String(id || "");
        if (!cell || !target) return false;
        return String(getAttr(cell, "linkedTo") || "").split(",").map(function (part) { return part.trim(); }).filter(Boolean).indexOf(target) >= 0;
    }

    function cellId(cell) {
        return cell && (cell.id || (cell.getId && cell.getId())) || "";
    }

    function linkSet(cell) {
        return new Set(String(getAttr(cell, "linkedTo") || "").split(",").map(function (part) { return part.trim(); }).filter(Boolean));
    }

    function setLinkSet(cell, ids) {
        setAttr(cell, "linkedTo", Array.from(ids || []).filter(Boolean).join(","));
    }

    function addReciprocalLink(left, right) {
        const modules = graph && graph.__trellisModules;
        if (modules && typeof modules.addReciprocalLink === "function") return modules.addReciprocalLink(left, right);
        const leftId = cellId(left);
        const rightId = cellId(right);
        if (!left || !right || !leftId || !rightId || left === right) return false;
        const leftLinks = linkSet(left);
        const rightLinks = linkSet(right);
        let changed = false;
        if (!leftLinks.has(rightId)) { leftLinks.add(rightId); setLinkSet(left, leftLinks); changed = true; }
        if (!rightLinks.has(leftId)) { rightLinks.add(leftId); setLinkSet(right, rightLinks); changed = true; }
        return changed;
    }

    function removeReciprocalLink(left, right) {
        const leftId = cellId(left); // NEW
        const rightId = cellId(right); // NEW
        if (!left || !right || !leftId || !rightId || left === right) return false; // NEW
        const leftLinks = linkSet(left); // NEW
        const rightLinks = linkSet(right); // NEW
        let changed = false; // NEW
        if (leftLinks.delete(rightId)) { setLinkSet(left, leftLinks); changed = true; } // NEW
        if (rightLinks.delete(leftId)) { setLinkSet(right, rightLinks); changed = true; } // NEW
        return changed; // NEW
    }

    function cellDisplayLabel(cell, fallback) {
        const raw = getAttr(cell, "label") || (typeof (cell && cell.value) === "string" ? cell.value : "");
        if (document && document.createElement) {
            const holder = document.createElement("template"); // CHANGE: parse in an inert template.
            holder.innerHTML = raw; // CHANGE
            const text = String(window.TrellisContentPolicy ? window.TrellisContentPolicy.plainText(raw) : holder.content.textContent || "").replace(/\s+/g, " ").trim();
            if (text) return text;
        }
        const text = String(raw || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        return text || fallback || "";
    }

    function allCellsMatching(predicate) {
        const matches = [];
        traverseCells(model.getRoot && model.getRoot(), function (cell) { if (predicate(cell)) matches.push(cell); });
        return matches;
    }

    function allGardenModules() {
        return allCellsMatching(isGardenModule).sort(function (left, right) { return cellDisplayLabel(left, "Garden").localeCompare(cellDisplayLabel(right, "Garden"), undefined, { sensitivity: "base" }) || cellId(left).localeCompare(cellId(right)); });
    }

    function findGardenModuleAncestor(cell) {
        const direct = nearestAncestorMatching(cell, isGardenModule); // CHANGE
        if (direct) return direct; // NEW
        const companion = nearestAncestorMatching(cell, function (candidate) { return !!getAttr(candidate, "roadmap_garden_module_id"); }); // NEW
        const garden = companion && model.getCell(getAttr(companion, "roadmap_garden_module_id")); // NEW
        return isGardenModule(garden) ? garden : null; // NEW
    }

    function linkedPlantingGroupsForTask(cell) {
        if (!isTaskCard(cell)) return [];
        const id = cellId(cell);
        const linkedIds = String(getAttr(cell, "linkedTo") || "").split(",").map(function (part) { return part.trim(); }).filter(Boolean);
        return linkedIds.map(function (linkedId) { return model.getCell && model.getCell(linkedId); }).filter(function (linked) { return isTilerGroup(linked) && (!id || hasLink(linked, id)); });
    }

    function userOwnsLinkedPlantingTask(cell, userId) {
        return linkedPlantingGroupsForTask(cell).some(function (planting) { return getAttr(planting, ATTR_OWNER) === userId; });
    }

    function userCreatedManualTask(cell, userId) {
        return isTaskCard(cell) && linkedPlantingGroupsForTask(cell).length === 0 && getAttr(cell, ATTR_CREATED_BY) === userId;
    }

    function userCanWorkOwnTask(cell, userId) {
        return !!(userId && isTaskCard(cell) && (userOwnsLinkedPlantingTask(cell, userId) || userCreatedManualTask(cell, userId)));
    }

    function nearestAncestorMatching(cell, predicate) {
        let cursor = cell;
        while (cursor) {
            if (predicate(cursor)) return cursor;
            cursor = parentOf(cursor);
        }
        return null;
    }

    function nearestPlanting(cell) { return nearestAncestorMatching(cell, isTilerGroup); }

    function nearestGardenBed(cell) { return nearestAncestorMatching(cell, isGardenBed); }

    function nearestTaskBoard(cell) { return nearestAncestorMatching(cell, isTaskBoard); }

    function nearestUnownedModuleAncestor(cell) { return nearestAncestorMatching(cell, isUnownedModuleCell); }

    function bestGrantForUserAtCell(cell, userId) {
        const teamIds = activeAccessTeamIdsForUser(userId); // NEW
        let best = null; // NEW
        grantsFromAttr(cell).forEach(function (grant) { // NEW
            const userMatch = grant.subjectType === "user" && grant.userId === userId && !grant.derived; // CHANGE: mirrors do not grant access. // NEW
            const teamMatch = grant.subjectType === "team" && teamIds.has(grant.teamId) && (sharedPolicy() || isActiveTeamSection(teamSectionForId(grant.teamId))); // CHANGE
            if (!userMatch && !teamMatch) return; // NEW
            if (!best || presetRank(grant.preset) > presetRank(best.preset)) best = grant; // NEW
        }); // NEW
        return best; // NEW
    }

    function directCapabilitiesForCell(cell, userId) { // CHANGE
        try { const snapshot = permissionOperation || acceptedPermissionSnapshot(() => permissionQuerySnapshot(cell)); return new Set(window.TrellisPermissionCore.directCapabilities(snapshot, userId, permissionCellKey(cell))); } catch (_) { return new Set(); } // CHANGE
    } // CHANGE

    function roleCardsForUser(userId) {
        const matches = [];
        const root = model.getRoot && model.getRoot();
        traverseCells(root, function (cell) { if (isRoleCard(cell) && getAttr(cell, ATTR_ROLE_USER) === userId) matches.push(cell); });
        return matches;
    }

    function roleCardsForGardenUser(gardenCell, userId) {
        const gardenId = cellId(gardenCell);
        const cleanUserId = String(userId || "").trim();
        if (!gardenId || !cleanUserId) return [];
        return roleCardsForUser(cleanUserId).filter(function (roleCard) { return getAttr(roleCard, ATTR_ROLE_GARDEN_MODULE) === gardenId; });
    }

    function readOnlyTeamForGarden(gardenCell) {
        const gardenId = cellId(gardenCell);
        if (!gardenId) return null;
        const typedId = getAttr(gardenCell, ATTR_GARDEN_TEAM_MODULE);
        const typed = typedId && model.getCell ? model.getCell(typedId) : null;
        if (typed && isTeamModule(typed) && getAttr(typed, ATTR_TEAM_GARDEN_MODULE) === gardenId) return typed;
        return allCellsMatching(function (cell) { return isTeamModule(cell) && getAttr(cell, ATTR_TEAM_GARDEN_MODULE) === gardenId; })[0] || null;
    }

    function findTeamForGarden(gardenCell) {
        const existing = readOnlyTeamForGarden(gardenCell);
        if (existing) return existing;
        const modules = graph && graph.__trellisModules;
        if (modules && typeof modules.ensureGardenTeamModule === "function") return modules.ensureGardenTeamModule(gardenCell);
        return null;
    }

    function childCells(cell) {
        if (!cell) return [];
        if (model.getChildren) return model.getChildren(cell) || [];
        const count = model.getChildCount ? model.getChildCount(cell) : ((cell.children || []).length);
        const out = [];
        for (let i = 0; i < count; i++) out.push(model.getChildAt ? model.getChildAt(cell, i) : cell.children[i]);
        return out.filter(Boolean);
    }

    function roleField(roleCard, flag) {
        return childCells(roleCard).find(function (child) { return styleFlag(child, flag); }) || null;
    }

    function roleFieldTextValue(field) {
        if (!field) return "";
        if (field.value && field.value.nodeType === 1) return String(getAttr(field, "label") || "");
        return String(field.value || "");
    }

    function setRoleFieldText(roleCard, flag, text) {
        const field = roleField(roleCard, flag);
        if (!field) return false;
        if (field.value && field.value.nodeType === 1) setAttr(field, "label", text || "");
        else if (model.setValue) model.setValue(field, text || "");
        else field.value = text || "";
        return true;
    }

    function setRoleFieldDefault(roleCard, flag, text) {
        const field = roleField(roleCard, flag);
        if (!field || roleFieldTextValue(field).trim()) return false;
        return setRoleFieldText(roleCard, flag, text);
    }

    function roleTitleForGrant(grant) {
        return presetLabel((grant && grant.preset) || "visitor");
    }

    /** Only the active member may add their first explicitly reviewed project snapshot. */ // NEW
    function approveProjectProfile(profile) { // NEW
        const actor = currentUser(); if (!actor || actor.disabled) throw new Error('Log in to share your project profile.'); // NEW
        const store = readStore(), user = store.users.find(entry => entry.id === actor.id); // NEW
        if (!user) throw new Error('Your project membership changed. Reopen the card.'); // NEW
        if (user.projectProfile !== undefined) return user.projectProfile; // NEW
        user.projectProfile = window.TrellisPersonalProfile.snapshot(profile); writeStore(store); return user.projectProfile; // NEW
    } // NEW

    /** Only the authenticated owner may publish the complete canonical personal snapshot. */ // NEW
    function updateProjectProfile(input, inputRevision, expected) { // NEW
        const actor = currentUser(), core = window.TrellisPersonalProfile; // NEW
        if (!actor || actor.disabled || !membershipSession || expected?.identityId !== membershipSession.identityId || expected?.generation !== membershipSession.generation || actor.portableIdentityId !== expected.identityId) return { ok: false, reason: 'The identity or membership changed. Retry profile synchronization.' }; // NEW
        if (getAttr(metadataCell(), 'trellis_managed_project_json')) return { ok: true, changed: false }; // NEW: the native worker negotiates peer support and owns accepted managed publication.
        const store = readStore(), user = store.users.find(entry => entry.id === actor.id); if (!user) return { ok: false, reason: 'The project membership is unavailable.' }; // NEW
        const profile = core.snapshot(input), revision = core.revision(inputRevision); // NEW
        if (core.compareRevisions(revision, user.projectProfileRevision) < 0) return { ok: false, reason: 'A newer profile is already published. Retry synchronization.' }; // NEW
        if (JSON.stringify(user.projectProfile) === JSON.stringify(profile) && user.projectProfileRevision !== undefined && core.compareRevisions(revision, user.projectProfileRevision) === 0) return { ok: true, changed: false }; // NEW
        if (user.projectProfileRevision !== undefined && core.compareRevisions(revision, user.projectProfileRevision) === 0 && JSON.stringify(user.projectProfile) !== JSON.stringify(profile)) return { ok: false, reason: 'This profile revision changed. Reload the verified profile.' }; // NEW
        user.projectProfile = profile; user.projectProfileRevision = revision; // NEW
        model.beginUpdate(); try { writeStore(store); } finally { model.endUpdate(); } // NEW
        const saved = userById(actor.id); return JSON.stringify(saved?.projectProfile) === JSON.stringify(profile) ? { ok: true, changed: true } : { ok: false, reason: 'Profile publication is pending. Retry when the current edit finishes.' }; // NEW
    } // NEW

    /** Publish a verified identity thumbnail to this active membership; the caller never selects another user. */ // NEW
    function updateProjectAvatar(avatar, expected) { // NEW
        const actor = currentUser(); // NEW
        if (!actor || actor.disabled || !membershipSession || expected?.identityId !== membershipSession.identityId || expected?.generation !== membershipSession.generation || actor.portableIdentityId !== expected.identityId) return { ok: false, reason: 'The identity or project membership changed. Retry photo synchronization.' }; // NEW
        const store = readStore(), user = store.users.find(entry => entry.id === actor.id), core = window.TrellisPersonalProfile; // NEW
        if (!user) return { ok: false, reason: 'The project membership is unavailable.' }; // NEW
        const next = core.snapshot({ avatar }).avatar, previous = user.projectProfile?.avatar || null; // NEW
        if (core.avatarKey(previous) === core.avatarKey(next)) return { ok: true, changed: false }; // NEW
        user.projectProfile = { ...(user.projectProfile || core.snapshot({})), avatar: next }; // NEW
        model.beginUpdate(); try { writeStore(store); } finally { model.endUpdate(); } // NEW
        const saved = userById(actor.id); // NEW
        return core.avatarKey(saved?.projectProfile?.avatar || null) === core.avatarKey(next) ? { ok: true, changed: true } : { ok: false, reason: 'The project photo could not be updated. Retry after the current edit finishes.' }; // NEW
    } // NEW

    function makeRoleStatusCell(id, text) {
        const style = "rounded=1;arcSize=8;whiteSpace=wrap;html=1;fillColor=#FEF3C7;strokeColor=#D97706;fontColor=#92400E;fontSize=10;align=center;verticalAlign=middle;spacing=2;role_status=1;";
        if (typeof mxCell !== "undefined" && typeof mxGeometry !== "undefined") {
            const cell = new mxCell(text, new mxGeometry(10, 10, 96, 18), style);
            cell.vertex = true;
            if (typeof cell.setConnectable === "function") cell.setConnectable(false);
            return cell;
        }
        return {
            id, value: text, style, vertex: true, children: [],
            getId: function () { return this.id; },
            getAttribute: function (key) { return this.value && this.value.nodeType === 1 ? this.value.getAttribute(key) : null; },
            setAttribute: function (key, value) { if (this.value && this.value.nodeType === 1) this.value.setAttribute(key, value); },
            removeAttribute: function (key) { if (this.value && this.value.nodeType === 1) this.value.removeAttribute(key); }
        };
    }

    function addChildCell(parent, child) {
        if (!parent || !child) return;
        if (!child.id) child.id = cellId(parent) + "-role-status";
        if (model.add) model.add(parent, child);
        else { child.parent = parent; parent.children = parent.children || []; parent.children.push(child); if (model.index) model.index(child); }
    }

    function removeChildCell(child) {
        if (!child) return;
        if (model.remove) { model.remove(child); return; }
        const parent = parentOf(child);
        if (parent && parent.children) parent.children = parent.children.filter(function (candidate) { return candidate !== child; });
        child.parent = null;
    }

    function markRoleCardInactive(roleCard) {
        if (!roleCard) return;
        let status = roleField(roleCard, "role_status");
        if (!status) { status = makeRoleStatusCell(cellId(roleCard) + "-role-status", "Inactive - restorable"); addChildCell(roleCard, status); }
        setRoleFieldText(roleCard, "role_status", "Inactive - restorable");
    }

    function clearRoleCardInactiveMarker(roleCard) {
        const status = roleField(roleCard, "role_status");
        if (status) removeChildCell(status);
    }

    function normalizeTeamRoleArchive(raw) {
        const source = raw && typeof raw === "object" ? raw : {};
        const roles = source.roles && typeof source.roles === "object" ? source.roles : {};
        const normalizedRoles = {};
        Object.keys(roles).forEach(function (userId) {
            const entry = roles[userId] || {};
            const cleanUserId = String(userId || "").trim();
            const roleCardId = String(entry.roleCardId || "").trim();
            if (!cleanUserId || !roleCardId) return;
            normalizedRoles[cleanUserId] = {
                roleCardId,
                preset: normalizePreset(entry.preset || "visitor"),
                archivedAt: Number(entry.archivedAt) || 0,
                archivedBy: String(entry.archivedBy || "")
            };
        });
        return { schemaVersion: 1, roles: normalizedRoles };
    }

    function readTeamRoleArchive(teamCell) {
        return normalizeTeamRoleArchive(parseJson(getAttr(teamCell, ATTR_TEAM_ROLE_ARCHIVE), null));
    }

    function writeTeamRoleArchive(teamCell, archive) {
        const normalized = normalizeTeamRoleArchive(archive);
        setAttr(teamCell, ATTR_TEAM_ROLE_ARCHIVE, Object.keys(normalized.roles).length ? JSON.stringify(normalized) : "");
    }

    function archivedRoleEntry(teamCell, userId) {
        const archive = readTeamRoleArchive(teamCell);
        return archive.roles[String(userId || "").trim()] || null;
    }

    function archiveGardenRoleCard(teamCell, userId, roleCard, grant) {
        const cleanUserId = String(userId || "").trim();
        const roleCardId = cellId(roleCard);
        if (!teamCell || !cleanUserId || !roleCardId) return;
        const archive = readTeamRoleArchive(teamCell);
        const actor = currentUser();
        archive.roles[cleanUserId] = {
            roleCardId,
            preset: normalizePreset((grant && grant.preset) || (archive.roles[cleanUserId] && archive.roles[cleanUserId].preset) || "visitor"),
            archivedAt: nowMs(),
            archivedBy: actor && actor.id || ""
        };
        writeTeamRoleArchive(teamCell, archive);
    }

    function archivedRoleCardForUser(gardenCell, teamCell, userId) {
        const entry = archivedRoleEntry(teamCell, userId);
        const roleCard = entry && model.getCell ? model.getCell(entry.roleCardId) : null;
        if (!roleCard || !isRoleCard(roleCard)) return null;
        if (getAttr(roleCard, ATTR_ROLE_GARDEN_MODULE) !== cellId(gardenCell)) return null;
        if (getAttr(roleCard, ATTR_ROLE_TEAM_MODULE) !== cellId(teamCell)) return null;
        return roleCard;
    }

    function inactiveGardenRoleCardsForArchivedUser(gardenCell, userId) {
        const gardenId = cellId(gardenCell);
        const cleanUserId = String(userId || "").trim();
        if (!gardenId || !cleanUserId) return [];
        return allCellsMatching(function (cell) {
            return isRoleCard(cell) && getAttr(cell, ATTR_ROLE_GARDEN_MODULE) === gardenId && getAttr(cell, ATTR_ROLE_ARCHIVED_USER) === cleanUserId;
        });
    }

    function fillGardenRoleCard(roleCard, user, gardenCell, teamCell, title, seedProfile) { // CHANGE
        if (!roleCard || !user) return;
        setAttr(roleCard, ATTR_ROLE_USER, user.id);
        setAttr(roleCard, ATTR_ROLE_ARCHIVED_USER, "");
        setAttr(roleCard, ATTR_ROLE_INACTIVE, "");
        setAttr(roleCard, ATTR_ROLE_GARDEN_MODULE, cellId(gardenCell));
        setAttr(roleCard, ATTR_ROLE_TEAM_MODULE, cellId(teamCell));
        clearRoleCardInactiveMarker(roleCard);
        if (!user.projectProfile) setRoleFieldDefault(roleCard, "role_name", user.name || ""); // CHANGE
        else if (seedProfile) { const label = document.createElement('div'); label.textContent = user.projectProfile.displayName || ''; setRoleFieldDefault(roleCard, 'role_name', label.innerHTML); } // NEW: personal names are plain text in HTML-enabled card fields.
        setRoleFieldDefault(roleCard, "role_title", title); // CHANGE
        if (!user.projectProfile) setRoleFieldDefault(roleCard, "role_contact", user.email || ""); // CHANGE: invitation email is not an implicit public contact choice.
        if (seedProfile && user.projectProfile) graph.__trellisModules?.applyRoleProfile?.(roleCard, user.projectProfile, true); // NEW
    }

    /** Bind the new project's first card within the caller's garden creation transaction. */ // NEW
    function seedStarterAdminRole(roleCard, gardenCell, teamCell, adminId) { // NEW
        if (editContext && editContext.current()?.kind !== 'generated-content') return editContext.scope('generated-content', () => seedStarterAdminRole(roleCard, gardenCell, teamCell, adminId)); // CHANGE: automatic creator binding retains normal authorization without requesting manual review.
        const admin = currentUser(); // NEW
        if (!isRoleCard(roleCard) || !admin?.admin || admin.id !== adminId) { // NEW
            throw new Error(usesProjectOwnership() ? 'The Project Owner role card could not be initialized. Retry garden setup.' : 'The project admin’s role card could not be initialized. Retry garden setup.'); // NEW
        } // NEW
        fillGardenRoleCard(roleCard, admin, gardenCell, teamCell, usesProjectOwnership() ? "Project Owner" : "Project Admin", true); // CHANGE
    } // NEW

    function taskBoardsInGarden(gardenCell) {
        const boards = [];
        traverseCells(gardenCell, function (cell) { if (cell !== gardenCell && isTaskBoard(cell)) boards.push(cell); });
        const roadmap = model.getCell(getAttr(gardenCell, "roadmap_module_id")); // NEW
        if (roadmap) traverseCells(roadmap, function (cell) { if (isTaskBoard(cell)) boards.push(cell); }); // NEW
        return boards;
    }

    function linkRoleCardToGardenBoards(roleCard, gardenCell) {
        if (!roleCard || !gardenCell) return;
        taskBoardsInGarden(gardenCell).forEach(function (board) { addReciprocalLink(roleCard, board); });
    }

    function nextRoleCardPoint(teamCell) {
        const geo = graph.getCellGeometry ? graph.getCellGeometry(teamCell) : (teamCell && teamCell.geometry);
        const count = childCells(teamCell).filter(isRoleCard).length;
        return { x: (geo && Number(geo.x) || 0) + 20 + ((count % 2) * 200), y: (geo && Number(geo.y) || 0) + 50 + (Math.floor(count / 2) * 84) };
    }

    function createGardenRoleCard(gardenCell, teamCell) {
        const modules = graph && graph.__trellisModules;
        if (!modules || typeof modules.createRoleCard !== "function") return null;
        const pt = nextRoleCardPoint(teamCell);
        return modules.createRoleCard(teamCell, pt.x, pt.y);
    }

    function resizeTeamModuleForGardenRole(teamCell) {
        const modules = graph && graph.__trellisModules;
        if (teamCell && modules && typeof modules.applyModuleMargins === "function") modules.applyModuleMargins(teamCell, { allowShrink: false });
    }

    function ensureGardenRoleCardForUser(gardenCell, userId, grant, accepting = false) {
        if (editContext && editContext.current()?.kind !== 'generated-content') return editContext.scope('generated-content', () => ensureGardenRoleCardForUser(gardenCell, userId, grant, accepting)); // CHANGE: reconciling a granted user's card is an automatic consequence of the grant.
        const user = userById(userId);
        if (!gardenCell || !isGardenModule(gardenCell) || !user) return null;
        const team = findTeamForGarden(gardenCell);
        if (!team) return null;
        let roleCard = roleCardsForGardenUser(gardenCell, user.id)[0] || null;
        if (!roleCard) roleCard = archivedRoleCardForUser(gardenCell, team, user.id);
        if (!roleCard) roleCard = inactiveGardenRoleCardsForArchivedUser(gardenCell, user.id)[0] || null;
        let seedProfile = false; // NEW: restored and reconciled cards keep intentional omissions and edits.
        if (!roleCard) { roleCard = createGardenRoleCard(gardenCell, team); seedProfile = true; } // CHANGE
        if (!roleCard) return null;
        fillGardenRoleCard(roleCard, user, gardenCell, team, roleTitleForGrant(grant), seedProfile); // CHANGE
        addReciprocalLink(gardenCell, team);
        linkRoleCardToGardenBoards(roleCard, gardenCell);
        // A new member may create their own role, but cannot move the team's container.
        if (!accepting) resizeTeamModuleForGardenRole(team);
        return roleCard;
    }

    function clearGardenRoleCardUser(gardenCell, userId, grant) {
        if (editContext && editContext.current()?.kind !== 'generated-content') return editContext.scope('generated-content', () => clearGardenRoleCardUser(gardenCell, userId, grant)); // CHANGE: grant reconciliation archives cards without creating a second manual confirmation.
        const team = findTeamForGarden(gardenCell);
        roleCardsForGardenUser(gardenCell, userId).forEach(function (roleCard) {
            if (team) archiveGardenRoleCard(team, userId, roleCard, grant);
            setAttr(roleCard, ATTR_ROLE_ARCHIVED_USER, userId);
            setAttr(roleCard, ATTR_ROLE_INACTIVE, "1");
            setAttr(roleCard, ATTR_ROLE_USER, "");
            markRoleCardInactive(roleCard);
        });
    }

    function ensureGardenRoleCardsForUser(userId) {
        const cleanUserId = String(userId || "").trim();
        if (!cleanUserId || !userById(cleanUserId)) return;
        allGardenModules().forEach(function (garden) {
            const grant = grantsFromAttr(garden).find(function (entry) { return entry.userId === cleanUserId; });
            if (grant) ensureGardenRoleCardForUser(garden, cleanUserId, grant, true);
        });
    }

    function syncGardenRoleCardsForGrantChange(gardenCell, previousGrants, nextGrants) {
        if (!isGardenModule(gardenCell)) return;
        const before = new Map((previousGrants || []).filter(function (grant) { return grant && grant.subjectType === "user" && grant.userId && !grant.derived; }).map(function (grant) { return [grant.userId, grant]; })); // CHANGE
        const after = new Map((nextGrants || []).filter(function (grant) { return grant && grant.subjectType === "user" && grant.userId && !grant.derived; }).map(function (grant) { return [grant.userId, grant]; })); // CHANGE
        before.forEach(function (grant, userId) { if (!after.has(userId)) clearGardenRoleCardUser(gardenCell, userId, grant); });
        after.forEach(function (grant, userId) { if (userById(userId)) ensureGardenRoleCardForUser(gardenCell, userId, grant); });
    }

    function autoLinkGardenBoardMemberships(board) {
        const garden = findGardenModuleAncestor(board);
        if (!garden || !isTaskBoard(board)) return;
        const gardenId = cellId(garden);
        allCellsMatching(function (cell) { return isRoleCard(cell) && getAttr(cell, ATTR_ROLE_GARDEN_MODULE) === gardenId && !!getAttr(cell, ATTR_ROLE_USER); }).forEach(function (roleCard) { addReciprocalLink(roleCard, board); });
    }

    function roleLinkedBoardGrantsForUser(userId, targetCell) {
        const roleCards = roleCardsForUser(userId);
        const boards = [];
        const root = model.getRoot && model.getRoot();
        traverseCells(root, function (cell) {
            if (!isTaskBoard(cell)) return;
            if (roleCards.some(function (roleCard) { return hasLink(cell, cellId(roleCard)) && hasLink(roleCard, cellId(cell)); })) boards.push(cell);
        });
        if (!targetCell) return boards;
        return boards.filter(function (board) {
            let cursor = targetCell;
            while (cursor) { if (cursor === board) return true; cursor = parentOf(cursor); }
            return false;
        });
    }

    /** Preserve XML value children so attribute-identical replacements cannot escape validation. */ // NEW
    function permissionValueContent(value) { // NEW
        function content(node) { // NEW
            if (node.nodeType !== 1) return node.nodeValue; // NEW
            return { // NEW
                name: node.nodeName, // NEW
                attributes: Object.fromEntries(Array.from(node.attributes).map(attribute => [attribute.name, attribute.value])), // NEW
                children: Array.from(node.childNodes).filter(child => child.nodeType === 1 || child.nodeType === 3 && child.nodeValue.trim()).map(content) // NEW
            }; // NEW
        } // NEW
        return Array.from(value?.childNodes || []).filter(node => node.nodeType === 1 || node.nodeType === 3 && node.nodeValue.trim()).map(content); // NEW
    } // NEW

    /** Bare graph models gain an editor page on opening; retain their accepted logical page until the first save. */ // NEW
    function permissionPageId() { // NEW
        if (window.trellisFieldWorker) return window.TrellisFieldWorkerRuntime.currentPageId(); // NEW
        const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '', metadata = metadataCell(), policy = graph.__trellisSharedPolicy; // NEW
        const diagram = metadata?.getAttribute?.(ATTR_HISTORY_ID) || metadata?.getAttribute?.(ATTR_REMEMBER_DIAGRAM_ID), id = String(cellStableId(metadata)); // NEW
        return policy && policy.diagramId === diagram && policy.cells.has(JSON.stringify(['', id])) && !policy.cells.has(JSON.stringify([page, id])) ? '' : page; // CHANGE
    } // NEW
    /** Capture plain graph facts; native changes are reversed only in private copies. */ // NEW
    function permissionCellKey(cell) { return JSON.stringify([permissionPageId(), String(cellStableId(cell))]); } // NEW: identity queries must never serialize object content or reference catalogs.
    let operationFacts = null; // CHANGE: transaction-local memoization cannot outlive a direct model mutation.
    function permissionFacts(cell, sourceModel = model, pageId = permissionPageId()) { // CHANGE
        if (sourceModel === model && operationFacts?.has(cell)) return operationFacts.get(cell); // CHANGE
        const id = String(cellStableId(cell)), keyFor = value => value ? JSON.stringify([pageId, String(cellStableId(value))]) : null; // NEW
        const attributes = cell?.value?.nodeType === 1 ? Object.fromEntries(Array.from(cell.value.attributes).map(attribute => [attribute.name, attribute.value])) : { label: typeof cell?.value === 'string' ? cell.value : '' }; // NEW
        const parent = sourceModel.getParent ? sourceModel.getParent(cell) : cell.parent; // CHANGE
        const geometry = cell.geometry || cell.getGeometry?.(); // NEW
        const fact = { key: keyFor(cell), id, pageId, parent: keyFor(parent), root: cell === sourceModel.getRoot(), layer: sourceModel === model ? cell === graph.getDefaultParent() : parent === sourceModel.getRoot(), attributes: Object.freeze(attributes), valueContent: permissionValueContent(cell?.value), style: getStyle(cell), vertex: !!(cell.isVertex ? cell.isVertex() : cell.vertex), edge: !!(cell.isEdge ? cell.isEdge() : cell.edge), geometry: geometry ? JSON.stringify(geometry) : '', source: String(cellStableId(cell.source) || ''), target: String(cellStableId(cell.target) || ''), collapsed: cell.collapsed ? '1' : '', visible: cell.visible === false ? '0' : '' }; // CHANGE
        const freeze = value => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }; freeze(fact); if (sourceModel === model) operationFacts?.set(cell, fact); return fact; // CHANGE
    } // NEW

    /** The accepted policy is independent of the represented canvas; no internal flag selects its authority. */ // NEW
    function permissionSnapshotFor(changes, previous, includeDetached = false) { // CHANGE // NEW
        const core = window.TrellisPermissionCore, cells = new Map(), extras = new Map(), absent = new Set(); // CHANGE: ancestor reconstruction must not resurrect children absent before this transaction. // NEW
        traverseCells(model.getRoot(), cell => { const fact = permissionFacts(cell); if (fact.root || fact.parent) cells.set(fact.key, fact); }); // CHANGE
        for (const change of changes || []) { const cell = cellFromChange(change); if (cell) traverseCells(cell, item => { const fact = permissionFacts(item); extras.set(fact.key, fact); }); } // NEW
        if (includeDetached) for (const [key, fact] of extras) if (!cells.has(key)) cells.set(key, fact); // NEW
        if (previous) for (const change of [...(changes || [])].reverse()) { // NEW
            if (change.constructor?.name === 'mxRootChange' && change.previous) { // CHANGE
                const sourceModel = { getRoot: () => change.previous, getParent: cell => cell.parent }; cells.clear(); absent.clear(); // CHANGE
                traverseCells(change.previous, cell => { const fact = permissionFacts(cell, sourceModel); cells.set(fact.key, fact); }); continue; // CHANGE: direct root replacement must retain the real prior memberships and identities.
            } // CHANGE
            const cell = cellFromChange(change); if (!cell) continue; // NEW
            const key = permissionCellKey(cell), fact = cells.get(key) || extras.get(key), name = change.constructor?.name; if (!fact) continue; // NEW
            if (absent.has(key) && name !== 'mxChildChange') continue; // CHANGE: earlier detached initialization cannot resurrect an object before its insertion.
            const old = { ...fact, attributes: { ...fact.attributes } }; // NEW
            if (name === 'mxChildChange') { // NEW
                if (!change.previous) { cells.delete(key); absent.add(key); continue; } // CHANGE
                absent.delete(key); // CHANGE: reversing an earlier removal restores a genuinely pre-existing object. // NEW
                old.parent = permissionCellKey(change.previous); // NEW
                traverseCells(cell, item => { const child = permissionFacts(item); if (!cells.has(child.key) && !absent.has(child.key)) cells.set(child.key, child); }); // NEW
            } else if (name === 'mxValueChange') { old.attributes = change.previous?.nodeType === 1 ? Object.fromEntries(Array.from(change.previous.attributes).map(attribute => [attribute.name, attribute.value])) : { label: typeof change.previous === 'string' ? change.previous : '' }; old.valueContent = permissionValueContent(change.previous); } // CHANGE: reverse every part of the XML value.
            else if (name === 'mxCellAttributeChange') { const attribute = change.attribute || change.key; if (change.previous == null) delete old.attributes[attribute]; else old.attributes[attribute] = String(change.previous); } // NEW
            else if (name === 'mxStyleChange') old.style = change.previous || ''; // NEW
            else if (name === 'mxGeometryChange') old.geometry = change.previous ? JSON.stringify(change.previous) : ''; // NEW
            else if (name === 'mxTerminalChange') old[change.source ? 'source' : 'target'] = String(cellStableId(change.previous) || ''); // NEW
            else if (name === 'mxCollapseChange') old.collapsed = change.previous ? '1' : ''; // NEW
            else if (name === 'mxVisibleChange') old.visible = change.previous === false ? '0' : ''; // NEW
            cells.set(key, old); // NEW
        } // NEW
        if (previous) { // NEW: cloned subtrees may have one native insertion change for the complete root.
            const children = new Map(), reachable = new Set(), pending = [...cells.values()].filter(cell => cell.root); // NEW
            for (const fact of cells.values()) { if (!children.has(fact.parent)) children.set(fact.parent, []); children.get(fact.parent).push(fact); } // NEW
            while (pending.length) { const fact = pending.pop(); if (reachable.has(fact.key)) continue; reachable.add(fact.key); pending.push(...(children.get(fact.key) || [])); } // NEW
            for (const key of cells.keys()) if (!reachable.has(key)) cells.delete(key); // NEW: descendants of a newly inserted clone were absent before that insertion.
        } // NEW
        const metadata = [...cells.values()].find(cell => cell.attributes[ATTR_STORE]); // NEW
        const store = metadata ? parseJson(metadata.attributes[ATTR_STORE], {}) : { usersEnabled: false, users: [] }; // NEW
        for (const cell of cells.values()) { const attributes = { ...cell.attributes }; delete attributes[ATTR_STORE]; cells.set(cell.key, { ...cell, attributes }); } // NEW
        const provisional = pendingIdentityJoin && currentUser()?.id === pendingIdentityJoin.user.id ? [pendingIdentityJoin.user] : []; // NEW
        return core.snapshot({ store, cells: [...cells.values()], provisionalUsers: provisional }); // NEW
    } // NEW

    /** Ordinary queries project only the target ancestry, task sources and team membership facts. */ // NEW
    function permissionQuerySnapshot(cell) { // NEW
        const cells = new Map(), add = target => { const seen = new Set(); for (let current = target; current && !seen.has(current); current = model.getParent(current)) { seen.add(current); const fact = permissionFacts(current); cells.set(fact.key, fact); } }; // NEW
        add(cell); // NEW
        for (const id of String(cell?.getAttribute?.('linkedTo') || '').split(',').filter(Boolean)) add(model.getCell(id)); // NEW
        if (isTaskCard(cell) || nearestPlanting(cell)) {
            // Only these source groups need crop facts. Keep sibling beds for
            // overlap detection without projecting every tile in the garden.
            for (const fact of [...cells.values()]) {
                const group = model.getCell(fact.id);
                if (!group || !isTilerGroup(group)) continue;
                for (const child of group.children || []) if (isGeneratedPlantTile(child)) add(child);
                for (const sibling of model.getParent(group)?.children || []) if (isGardenBed(sibling)) add(sibling);
            }
        }
        for (const member of allCellsMatching(candidate => isRoleCard(candidate) || getAttr(candidate, 'role_card') === '1' || isTeamSection(candidate))) add(member); // CHANGE
        for (const fact of [...cells.values()]) if (fact.attributes[ATTR_TEAM_GARDEN_MODULE]) add(model.getCell(fact.attributes[ATTR_TEAM_GARDEN_MODULE])); // CHANGE: companion gardens are siblings, not ancestors of role cards.
        return window.TrellisPermissionCore.snapshot({ store: readStore(), cells: [...cells.values()], provisionalUsers: pendingIdentityJoin && currentUser()?.id === pendingIdentityJoin.user.id ? [pendingIdentityJoin.user] : [] }); // NEW
    } // NEW

    let acceptedPolicySource = null, acceptedPolicySnapshot = null, acceptedProvisional = null; // NEW
    function acceptedPermissionSnapshot(fallback) { // NEW
        const metadata = metadataCell(), id = metadata?.getAttribute?.(ATTR_HISTORY_ID) || metadata?.getAttribute?.(ATTR_REMEMBER_DIAGRAM_ID), policy = graph.__trellisSharedPolicy; // NEW
        if (!policy || policy.diagramId !== id) return typeof fallback === 'function' ? fallback() : fallback; // CHANGE
        if (acceptedPolicySource === policy && acceptedProvisional === pendingIdentityJoin) return acceptedPolicySnapshot; // NEW // NEW
        const cells = [...policy.cells.values()].filter(cell => cell.key && cell.attributes); // NEW
        const snapshot = window.TrellisPermissionCore.snapshot({ store: policy.store, cells, plotAccess: policy.plotPolicy === 1, memberships: policy.teams, provisionalUsers: pendingIdentityJoin && currentUser()?.id === pendingIdentityJoin.user.id ? [pendingIdentityJoin.user] : [] });
        acceptedPolicySource = policy; acceptedProvisional = pendingIdentityJoin; acceptedPolicySnapshot = snapshot; return snapshot; // NEW // NEW
    } // NEW

    let permissionTransaction = null; // NEW: actual native facts remain available while final guards inspect an uncommitted creation.
    let permissionOperation = null; // NEW: reuse one captured policy throughout a native transaction.
    function pendingPermissionChanges(changes = []) { // NEW: existing unsaved native edits prove creation across commands until publication finishes.
        return [...new Set([...(graph.__trellisSharing?.permissionChanges?.() || []), ...changes])]; // NEW
    } // NEW
    let pendingPermissionRevision = 0, pendingPermissionCache = null; // NEW
    model.addListener(mxEvent.CHANGE, () => { pendingPermissionRevision++; pendingPermissionCache = null; }); // NEW: root replacement, rollback, undo, and content edits invalidate derived creation evidence.
    function pendingCreationSnapshots(changes) { // NEW
        const pageId = permissionPageId(), cached = pendingPermissionCache; // NEW
        if (!model.updateLevel && cached?.revision === pendingPermissionRevision && cached.pageId === pageId && cached.changes.length === changes.length && changes.every((change, index) => cached.changes[index] === change)) return cached; // NEW
        const previousFacts = operationFacts; operationFacts = previousFacts || new WeakMap(); // NEW
        let result; try { result = { before: permissionSnapshotFor(changes, true), after: permissionSnapshotFor(changes, false) }; } finally { operationFacts = previousFacts; } // NEW
        if (!model.updateLevel) pendingPermissionCache = { ...result, revision: pendingPermissionRevision, pageId, changes: changes.slice() }; // NEW: in-flight transactions always capture fresh facts.
        return result; // NEW
    } // NEW
    function permissionDecision(action, cell) { // NEW
        try { // NEW
            for (let ancestor = cell; ancestor; ancestor = parentOf(ancestor)) { const unavailable = graph.__trellisReferenceUnavailable?.[permissionCellKey(ancestor)]; if (unavailable) return { allowed: false, reason: unavailable.reason }; } // CHANGE: missing definitions disable controls only on their accepted logical page.
            const snapshot = permissionOperation || acceptedPermissionSnapshot(() => permissionQuerySnapshot(cell)), actor = currentUser(); // NEW
            const core = window.TrellisPermissionCore, key = cell ? permissionCellKey(cell) : null, at = nowMs(); // CHANGE
            const result = core.authorize(snapshot, actor?.id || '', action, key, at); // CHANGE
            if (!result.allowed && cell && !snapshot.cells[key] && permissionTransaction) return core.authorizePendingCreation(permissionTransaction.before, permissionTransaction.after, actor?.id || '', action, key, at, { policy: snapshot }); // NEW
            if (result.allowed || !cell || snapshot.cells[key]) return result; // CHANGE
            const changes = pendingPermissionChanges(model.updateLevel ? model.currentEdit?.changes || [] : []); if (!changes.length) return result; // CHANGE
            const { before, after } = pendingCreationSnapshots(changes); // CHANGE: redraw queries reuse immutable evidence until actual model content changes.
            return core.authorizePendingCreation(before, after, actor?.id || '', action, key, at, { policy: snapshot }); // NEW: actual pending native creation, never an internal flag or proposed grant.
        } catch (_) { return { allowed: false, reason: 'Invalid permission data.' }; } // NEW
    } // NEW

    function effectiveCapabilitiesForCell(cell, userId) { // CHANGE
        try { const snapshot = permissionOperation || acceptedPermissionSnapshot(() => permissionQuerySnapshot(cell)); return window.TrellisPermissionCore.effectiveCapabilities(snapshot, userId || currentUser()?.id || '', permissionCellKey(cell), nowMs()); } catch (_) { return []; } // CHANGE
    } // CHANGE

    function hasCapability(cell, capability) { // CHANGE
        if (!isEnabled()) return true; // CHANGE
        return !!cell && effectiveCapabilitiesForCell(cell).includes(capability); // CHANGE: ownership and grants share one policy implementation.
    } // CHANGE

    function grantUserToScopes(userId, scopeCellIds, grantOptions) {
        const source = grantOptions || {};
        (scopeCellIds || []).forEach(function (cellId) {
            const cell = model.getCell && model.getCell(cellId);
            if (!cell) return;
            const capabilities = (source.capabilities || []).filter(cap => cap !== window.TrellisPermissionCore.COORDINATE || getAttr(cell, 'garden_module') === '1'); // CHANGE: opt-in is never attached to a bed or board.
            setScopeGrantInternal(cell, { userId, preset: source.preset || "visitor", capabilities }); // CHANGE
        });
    }

    function removeGrantsForUser(userId, scopeCellIds) {
        const previousInternal = graph[INTERNAL_FLAG]; // CHANGE
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try {
            (scopeCellIds || []).forEach(function (cellId) {
                const cell = model.getCell && model.getCell(cellId);
                if (!cell) return;
                setGrantsAttr(cell, grantsFromAttr(cell).filter(function (grant) { return !(grant.subjectType === "user" && grant.userId === userId); })); // CHANGE
            });
        } finally {
            model.endUpdate();
            graph[INTERNAL_FLAG] = previousInternal; // CHANGE
        }
    }

    function writeStoreAndGrant(store, userId, scopeCellIds, grantOptions) {
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try {
            grantUserToScopes(userId, scopeCellIds, grantOptions);
            writeStoreAttribute(store); // CHANGE
        } finally {
            model.endUpdate();
            graph[INTERNAL_FLAG] = false;
        }
        refreshPanel();
    }

    function setScopeGrantInternal(cell, grant) {
        const normalized = normalizeGrant(grant);
        if (!cell || !normalized) return false;
        const grants = grantsFromAttr(cell).filter(function (entry) { // CHANGE
            if (normalized.subjectType === "team") return !(entry.subjectType === "team" && entry.teamId === normalized.teamId); // NEW
            if (normalized.derived) return !(entry.subjectType === "user" && entry.userId === normalized.userId && entry.derived); // NEW
            return !(entry.subjectType === "user" && entry.userId === normalized.userId); // CHANGE
        });
        grants.push(normalized);
        setGrantsAttr(cell, grants);
        return true;
    }

    function syncCompanionAccessIfGarden(cell) {
        if (!isGardenModule(cell)) return;
        const modules = graph && graph.__trellisModules;
        if (!modules) return;
        const team = typeof modules.findExistingCompanionTeam === "function" ? modules.findExistingCompanionTeam(cell) : null;
        const task = typeof modules.findExistingCompanionTask === "function" ? modules.findExistingCompanionTask(cell) : null;
        if (team && typeof modules.syncCompanionModuleAccess === "function") modules.syncCompanionModuleAccess(cell, team);
        if (task && typeof modules.syncCompanionModuleAccess === "function") modules.syncCompanionModuleAccess(cell, task);
        const roadmap = model.getCell(getAttr(cell, "roadmap_module_id")); // NEW
        if (roadmap && getAttr(roadmap, "roadmap_garden_module_id") === cellId(cell) && typeof modules.syncCompanionModuleAccess === "function") modules.syncCompanionModuleAccess(cell, roadmap); // NEW
    }

    function setScopeGrant(cell, grant) {
        if (!cell || !canManageScopeGrants(cell)) return { ok: false, reason: "Select a module, garden bed, or task board to manage access." };
        const normalized = normalizeGrant(grant);
        if (!normalized || !storedOrPendingUserById(normalized.userId)) return { ok: false, reason: "Unknown user." };
        const previousGrants = grantsFromAttr(cell);
        const prior = previousGrants.find(entry => entry.subjectType === 'user' && entry.userId === normalized.userId && !entry.derived); // CHANGE
        const coordination = coordinationGrantDecision(cell, prior, normalized); // CHANGE
        if (!coordination.ok) return coordination; // CHANGE
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try { setScopeGrantInternal(cell, normalized); syncGardenRoleCardsForGrantChange(cell, previousGrants, grantsFromAttr(cell)); syncCompanionAccessIfGarden(cell); syncTeamDerivedGrants(); } finally { model.endUpdate(); graph[INTERNAL_FLAG] = false; } // CHANGE
        refreshPanel();
        return { ok: true, grant: publicGrant(normalized) };
    }

    function removeScopeGrant(cell, userId) {
        if (!cell || !canManageScopeGrants(cell)) return { ok: false, reason: "Select a module, garden bed, or task board to manage access." };
        const previousGrants = grantsFromAttr(cell);
        const coordination = coordinationGrantDecision(cell, previousGrants.find(entry => entry.subjectType === 'user' && entry.userId === userId && !entry.derived)); // CHANGE
        if (!coordination.ok) return coordination; // CHANGE
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try { setGrantsAttr(cell, grantsFromAttr(cell).filter(function (grant) { return !(grant.subjectType === "user" && grant.userId === userId); })); syncGardenRoleCardsForGrantChange(cell, previousGrants, grantsFromAttr(cell)); syncCompanionAccessIfGarden(cell); syncTeamDerivedGrants(); } finally { model.endUpdate(); graph[INTERNAL_FLAG] = false; } // CHANGE
        refreshPanel();
        return { ok: true };
    }

    function setTeamScopeGrant(cell, teamCell, preset) {
        if (!cell || !canManageScopeGrants(cell)) return { ok: false, reason: "Select a module, garden bed, or task board to manage access." }; // NEW
        if (!teamCell || !isActiveTeamSection(teamCell) || isUnassignedTeamSection(teamCell)) return { ok: false, reason: "Select an active named team." }; // NEW
        const teamId = teamSectionId(teamCell); // NEW
        const normalizedPreset = String(preset || "").trim().toLowerCase(); // NEW
        graph[INTERNAL_FLAG] = true; // NEW
        model.beginUpdate(); // NEW
        try { // NEW
            if (!normalizedPreset || normalizedPreset === "none") setGrantsAttr(cell, grantsFromAttr(cell).filter(function (grant) { return !(grant.subjectType === "team" && grant.teamId === teamId); })); // NEW
            else setScopeGrantInternal(cell, { subjectType: "team", teamId, preset: normalizedPreset }); // NEW
            syncTeamDerivedGrants(); // NEW
        } finally { // NEW
            model.endUpdate(); // NEW
            graph[INTERNAL_FLAG] = false; // NEW
        } // NEW
        refreshPanel(); // NEW
        refreshTeamPermissionMode(); // NEW
        return { ok: true }; // NEW
    }

    function removeTeamScopeGrant(cell, teamCell) {
        return setTeamScopeGrant(cell, teamCell, "none"); // NEW
    }

    function allPermissionScopes() {
        return allCellsMatching(function (cell) { return !!eligibleScopeType(cell); }); // NEW
    }

    function manualUserGrantForScope(cell, userId) {
        return grantsFromAttr(cell).find(function (grant) { return grant.subjectType === "user" && grant.userId === userId && !grant.derived; }) || null; // NEW
    }

    function userIdsForActiveTeamId(teamId) {
        const out = new Set(); // NEW
        const team = teamSectionForId(teamId); // NEW
        if (!isActiveTeamSection(team) || isUnassignedTeamSection(team)) return out; // NEW
        allCellsMatching(function (cell) { return isRoleCard(cell) && !!getAttr(cell, ATTR_ROLE_USER); }).forEach(function (roleCard) { // NEW
            if (activeAccessTeamIdsForRoleCard(roleCard).indexOf(teamId) >= 0) out.add(getAttr(roleCard, ATTR_ROLE_USER)); // NEW
        }); // NEW
        return out; // NEW
    }

    function syncDerivedGrantsForScope(scopeCell) {
        const existing = grantsFromAttr(scopeCell); // NEW
        const manualOrTeam = existing.filter(function (grant) { return !(grant.subjectType === "user" && grant.derived); }); // NEW
        const next = manualOrTeam.slice(); // NEW
        existing.filter(function (grant) { return grant.subjectType === "team"; }).forEach(function (teamGrant) { // NEW
            if (!isActiveTeamSection(teamSectionForId(teamGrant.teamId))) return; // NEW
            userIdsForActiveTeamId(teamGrant.teamId).forEach(function (userId) { // NEW
                if (manualUserGrantForScope(scopeCell, userId)) return; // NEW
                next.push({ subjectType: "user", userId, preset: teamGrant.preset, capabilities: teamGrant.capabilities, derived: true, sourceTeamIds: [teamGrant.teamId] }); // NEW
            }); // NEW
        }); // NEW
        const before = JSON.stringify(existing.map(publicGrant)); // NEW
        const after = JSON.stringify(next.map(normalizeGrant).filter(Boolean).map(publicGrant)); // NEW
        if (before !== after) setGrantsAttr(scopeCell, next); // NEW
    }

    function syncTeamDerivedGrants() {
        if (syncingTeamDerivedGrants || ui.__trellisDocumentResetDepth > 0) return; // CHANGE: document disposal must not reconcile or author grants.
        if (editContext && editContext.current()?.kind !== 'generated-content') return editContext.scope('generated-content', () => syncTeamDerivedGrants()); // CHANGE: derived mirrors must not make an automatic membership transaction look manual.
        const ownUpdate = !graph[INTERNAL_FLAG]; // NEW
        syncingTeamDerivedGrants = true; // NEW
        if (ownUpdate) { graph[INTERNAL_FLAG] = true; model.beginUpdate(); } // NEW
        try { allPermissionScopes().forEach(syncDerivedGrantsForScope); } finally { if (ownUpdate) { model.endUpdate(); graph[INTERNAL_FLAG] = false; } syncingTeamDerivedGrants = false; } // CHANGE
    }

    function parentOf(cell) {
        if (cell && sharedPolicy()) { // CHANGE
            const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
            const cells = sharedPolicy().cells, live = cells.get(JSON.stringify([page, String(cell.id)])) || cells.get(JSON.stringify(['', String(cell.id)])); // CHANGE
            if (live && 'parent' in live) return model.getCell(live.parent);
        } // NEW
        return cell && model.getParent ? model.getParent(cell) : null;
    }

    function nearestOwnedAncestor(cell) {
        let cursor = cell;
        while (cursor) {
            const owner = getAttr(cursor, ATTR_OWNER);
            if (owner) return { cell: cursor, ownerUserId: owner };
            cursor = parentOf(cursor);
        }
        return null;
    }

    function nearestAccessGrant(cell, userId) {
        let cursor = cell;
        while (cursor) {
            const grant = userId ? bestGrantForUserAtCell(cursor, userId) : null; // CHANGE
            if (grant) return { cell: cursor, grant };
            cursor = parentOf(cursor);
        }
        return null;
    }

    function nearestInheritedAccessGrant(cell, userId) {
        return nearestAccessGrant(parentOf(cell), userId);
    }

    function isOwnerOfNearestScope(cell, userId) {
        const owner = nearestOwnedAncestor(cell);
        return !!(owner && owner.ownerUserId === userId);
    }

    function isOwnerOfNearestAccessScope(cell, userId) {
        const owner = nearestOwnedAncestor(cell);
        return !!(owner && owner.ownerUserId === userId && !isTilerGroup(owner.cell));
    }

    function isUnownedModuleCell(cell) {
        return isModuleCell(cell) && !getAttr(cell, ATTR_OWNER) && !isProjectModule(cell);
    }

    function canClaimUnownedModule(cell, userId) {
        return !!(userId && isUnownedModuleCell(cell));
    }

    function canDeleteModuleBoundary(cell, user) {
        return !!(cell && isModuleCell(cell) && user && (user.admin || getAttr(cell, ATTR_OWNER) === user.id));
    }

    function canReportObservation(cell) { return !graph.__trellisSharing?.isPendingCell?.(cell) && permissionDecision('reportObservation', cell).allowed; } // NEW

    function canEditCell(cell) { // CHANGE
        if (graph.__trellisSharing?.isPendingCell?.(cell)) return false; // CHANGE: freshness is operational eligibility, outside the pure permission policy.
        return permissionDecision('edit', cell).allowed; // CHANGE
    } // CHANGE

    function canConfigurePlantCircleLimits(cell) { // CHANGE
        return permissionDecision('configureCircleLimits', cell).allowed; // CHANGE
    } // CHANGE

    function canAddCell(cell) { // CHANGE
        return permissionDecision('add', cell).allowed; // CHANGE
    } // CHANGE

    function canDeleteCell(cell) { // CHANGE
        return permissionDecision('delete', cell).allowed; // CHANGE
    } // CHANGE

    function canDeleteFromPreviousParent(cell, previousParent) {
        if (!isEnabled()) return true;
        const user = currentUser();
        if (!user || !cell || cell === model.getRoot() || cell === graph.getDefaultParent()) return false;
        if (isModuleCell(cell)) return canDeleteModuleBoundary(cell, user);
        if (user.admin) return true;
        if (canClaimUnownedModule(previousParent, user.id)) return true;
        if (isOwnerOfNearestScope(cell, user.id)) return true;
        if (canManagePlanting(cell)) return true;
        return !!(previousParent && (isOwnerOfNearestScope(previousParent, user.id) || hasCapability(previousParent, CAP_MANAGE_SCOPE_CONTENT)));
    }

    function canMoveCell(cell) { // CHANGE
        return permissionDecision('move', cell).allowed; // CHANGE
    } // CHANGE

    function canCreatePlanting(cell) { // CHANGE
        return permissionDecision('createPlanting', cell).allowed; // CHANGE
    } // CHANGE

    function canWorkPlot(cell, board) {
        if (!cell || !isEnabled() || !currentUser()) return false;
        const core = window.TrellisPermissionCore, state = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false));
        const fact = state.cells[permissionCellKey(cell)], actor = currentUser().id;
        if (!fact || board && core.boardGarden(state, state.cells[permissionCellKey(board)])?.key !== fact.parent) return false;
        return isGardenBed(cell) ? core.bedGrant(state, actor, fact) : core.plotAccess(state, actor, state, fact);
    }
    /** Keep garden parenting while checking the selected bed's accepted assignment. */
    function getBedSchedulingDecision(bedCell) { // NEW
        if (!isGardenBed(bedCell) || model.getCell(bedCell.id) !== bedCell) return { allowed: false, reason: 'This garden bed is no longer available.' }; // NEW
        let garden = bedCell; // NEW: follow the same physical containment as the tiler. Policy parent keys can be page-qualified.
        do { // NEW
            const unavailable = graph.__trellisReferenceUnavailable?.[permissionCellKey(garden)]; // CHANGE: scheduling shares the page-qualified dependency boundary.
            if (unavailable) return { allowed: false, reason: unavailable.reason }; // NEW
            garden = model.getParent(garden); // NEW
        } while (garden && !isGardenModule(garden)); // NEW
        if (!garden || model.getCell(garden.id) !== garden) return { allowed: false, reason: 'Select a bed inside a garden.' }; // NEW
        if (graph.isEnabled?.() === false || graph.isCellLocked?.(bedCell) || graph.isCellLocked?.(garden)) return { allowed: false, reason: 'This garden or bed is read-only.' }; // NEW
        if (graph.__trellisSharing?.isPendingCell?.(bedCell) || graph.__trellisSharing?.isPendingCell?.(garden)) return { allowed: false, reason: 'Refresh the garden and bed before scheduling.' }; // NEW
        const decision = permissionDecision('createPlanting', garden); // NEW
        if (!decision.allowed && decision.reason === 'This action is not permitted.' && canWorkPlot(bedCell)) return { allowed: true, reason: '' };
        if (decision.allowed || decision.reason && decision.reason !== 'This action is not permitted.') return decision; // NEW
        return { allowed: false, reason: 'You do not have permission to create plantings in this garden.' }; // NEW
    } // NEW

    function canManagePlanting(cell) { // CHANGE
        return permissionDecision('managePlanting', cell).allowed; // CHANGE
    } // CHANGE

    function canMoveTask(cell) { // CHANGE
        return permissionDecision('moveTask', cell).allowed; // CHANGE
    } // CHANGE

    function canEditTaskDetails(cell) { // CHANGE
        return permissionDecision('editTaskDetails', cell).allowed; // CHANGE
    } // CHANGE

    function canManageAccess(cell) { // CHANGE
        return permissionDecision('manageAccess', cell).allowed; // CHANGE
    } // CHANGE

    function canManageScopeGrants(cell) { // CHANGE
        return permissionDecision('manageScopeGrants', cell).allowed; // CHANGE
    } // CHANGE

    function canTransferOwnership(cell) { // CHANGE
        return permissionDecision('transferOwnership', cell).allowed; // CHANGE
    } // CHANGE
    /** Garden membership authority does not confer ownership-transfer authority on a role card. */ // CHANGE
    function canManageTeamMembership(cell) { return permissionDecision('manageTeamMembership', cell).allowed; } // CHANGE

    /** Read accepted authority once for contextual guidance; native commands still perform their own authorization. */ // NEW
    function getManagementSummary() {
        try {
            const snapshot = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)), actor = currentUser();
            const metadata = metadataCell(), diagram = metadata?.getAttribute?.(ATTR_HISTORY_ID) || metadata?.getAttribute?.(ATTR_REMEMBER_DIAGRAM_ID), summaryPageId = graph.__trellisSharedPolicy?.diagramId === diagram ? null : permissionPageId(); // NEW: standalone pages must not replace one another's authority baseline.
            if (!actor || !snapshot.store.usersEnabled) return { complete: true, summaryPageId, admin: false, scopes: [], ownedGardens: [] }; // CHANGE
            const core = window.TrellisPermissionCore, at = nowMs(), facts = Object.values(snapshot.cells);
            const account = snapshot.store.users.find(user => user.id === actor.id && !user.disabled), admin = !!account?.admin;
            if (!account) return { complete: false, admin: false, scopes: [], ownedGardens: [] }; // NEW: invitation proof is not an accepted management grant.
            const allowed = (action, fact) => core.authorize(snapshot, actor.id, action, fact.key, at).allowed;
            const managed = new Set(facts.filter(fact => allowed('manageScopeGrants', fact)).map(fact => fact.key));
            function describe(fact) {
                const ancestors = [], seen = new Set(); let parent = snapshot.cells[fact.parent];
                while (parent && !seen.has(parent.key)) { seen.add(parent.key); ancestors.push(parent.key); parent = snapshot.cells[parent.parent]; }
                return { key: fact.key, id: fact.id, pageId: fact.pageId, label: fact.attributes.garden_name || fact.attributes.label || fact.id, ancestors, selfCreated: fact.attributes.createdByUserId === actor.id && (snapshot.store.projectOwnership === 1 || fact.attributes[ATTR_OWNER] === actor.id) };
            }
            const scopes = admin ? [] : facts.filter(fact => managed.has(fact.key)).map(describe).filter(item => !item.ancestors.some(key => managed.has(key)));
            const ownedGardens = facts.filter(fact => allowed('manage_inventory', fact)).map(describe);
            return { complete: true, summaryPageId, admin, ...(snapshot.store.projectOwnership === 1 ? { projectOwner: admin } : {}), scopes, ownedGardens }; // CHANGE
        } catch (_) { return { complete: false, admin: false, scopes: [], ownedGardens: [] }; }
    }

    function eligibleScopeType(cell) {
        if (!cell || cell === model.getRoot() || cell === graph.getDefaultParent()) return "";
        if (isModuleCell(cell)) return "module";
        if (getAttr(cell, "roadmap_type") === "board") return "roadmap board"; // NEW
        if (isTaskBoard(cell)) return "task board";
        if (isGardenBed(cell)) return "garden bed";
        return "";
    }

    function cellLabel(cell) {
        const label = getAttr(cell, "label");
        if (label) return String(label);
        if (typeof cell.value === "string" && cell.value) return cell.value;
        return (eligibleScopeType(cell) || "scope") + " " + (cell && (cell.id || (cell.getId && cell.getId())) || "");
    }

    function selectedCells() {
        return graph.getSelectionCells ? (graph.getSelectionCells() || []) : [selectedCell()].filter(Boolean);
    }

    function normalizeScopeCells(input) {
        const raw = Array.isArray(input) ? input : [];
        return raw.map(function (entry) {
            if (!entry) return null;
            if (typeof entry === "string") return model.getCell && model.getCell(entry);
            return entry;
        }).filter(Boolean);
    }

    function getEligibleShareScopes(cells) {
        const requested = cells || selectedCells(), resolved = normalizeScopeCells(requested); // CHANGE
        if (resolved.length !== requested.length) return { ok: false, reason: 'One or more selected areas are no longer available.', scopes: [] }; // CHANGE
        const seen = new Set();
        const scopes = [];
        for (let i = 0; i < resolved.length; i++) {
            const cell = resolved[i];
            const id = cell && (cell.id || (cell.getId && cell.getId()));
            const type = eligibleScopeType(cell);
            if (!id || !type) return { ok: false, reason: "Select only module(s), task board(s), or garden bed(s).", scopes: [] };
            if (seen.has(id)) continue;
            seen.add(id);
            scopes.push({ id, type, label: cellLabel(cell), cell });
        }
        if (!scopes.length) return { ok: false, reason: "Select at least one module, task board, or garden bed to share.", scopes: [] };
        return { ok: true, scopes, cells: scopes.map(function (scope) { return scope.cell; }) };
    }

    /** Invitation UI and commands use accepted authority across the complete selection. */ // CHANGE
    function canInviteScopes(cells, { firstShare = false } = {}) { // CHANGE
        if (!isEnabled()) return { ok: false, reason: "Create or open a managed project before sharing." }; // CHANGE: project terminology.
        if (!isLoggedIn()) return { ok: false, reason: "Your Trellis identity needs active project membership before sharing." }; // CHANGE: project terminology.
        const eligible = getEligibleShareScopes(cells);
        if (!eligible.ok) return eligible;
        if (eligible.cells.some(cell => { for (let parent = cell; parent; parent = parentOf(parent)) if (graph.__trellisReferenceUnavailable?.[permissionCellKey(parent)]) return true; return false; })) return { ...eligible, ok: false, reason: 'One or more selected areas are no longer available.' }; // CHANGE: another page's missing definitions cannot disable an invitation.
        if (firstShare && !eligible.cells.every(canManageAccess)) return { ...eligible, ok: false, reason: 'Only someone who manages access to all selected areas can set up sharing.' }; // CHANGE
        const snapshot = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)); // CHANGE
        const choices = window.TrellisPermissionCore.invitationOptions(snapshot, currentUser().id, eligible.cells.map(permissionCellKey), nowMs()); // CHANGE
        return { ...eligible, ...choices, ok: choices.roles.length > 0 }; // CHANGE
    }

    function canManageGardenCoordination(cell) { // CHANGE
        if (getAttr(cell, 'garden_module') !== '1') return false; // CHANGE
        const snapshot = acceptedPermissionSnapshot(() => permissionQuerySnapshot(cell)); // CHANGE
        return window.TrellisPermissionCore.canManageCoordination(snapshot, currentUser()?.id, permissionCellKey(cell), nowMs()); // CHANGE
    } // CHANGE

    /** Check changes to personal device eligibility before mutating a garden grant. */ // CHANGE
    function coordinationGrantDecision(cell, prior, next) { // CHANGE
        const core = window.TrellisPermissionCore; // CHANGE
        if (getAttr(cell, 'garden_module') !== '1') return next?.capabilities?.includes(core.COORDINATE) ? { ok: false, reason: 'Collaboration coordination requires a whole garden.' } : { ok: true }; // CHANGE
        if (core.coordinatingGrant(prior) !== core.coordinatingGrant(next) && !canManageGardenCoordination(cell)) return { ok: false, reason: usesProjectOwnership() ? 'Only Project Owners can change collaboration coordination.' : 'Only the garden owner or a project admin may change collaboration coordination.' }; // CHANGE
        return { ok: true }; // CHANGE
    } // CHANGE

    function nearestAccessRequestScope(cell) {
        return nearestAncestorMatching(cell, function (candidate) { return !!eligibleScopeType(candidate); });
    }

    function accessRequestScopeSummary(cell) {
        const scopeCell = nearestAccessRequestScope(cell);
        if (!scopeCell) return null;
        return { id: cellId(scopeCell), type: eligibleScopeType(scopeCell), label: cellLabel(scopeCell), cell: scopeCell };
    }

    function accessRequestMatches(request, userId, scopeCellId) {
        return request && request.requesterUserId === userId && request.scopeCellId === scopeCellId && (request.status === "pending" || request.status === "denied");
    }

    function getAccessRequestForCurrentUser(cell) {
        const user = currentUser();
        if (!isEnabled() || !user) return null;
        const scope = accessRequestScopeSummary(cell);
        if (!scope) return null;
        const request = readStore().accessRequests.find(function (entry) { return accessRequestMatches(entry, user.id, scope.id); });
        return publicAccessRequest(request);
    }

    function requestAccess(cell, options) {
        const source = options || {};
        if (!isEnabled()) return { ok: false, reason: "Users are not enabled for this diagram." };
        const user = currentUser();
        if (!user) return { ok: false, reason: "Log in before requesting access." };
        if (!cell) return { ok: false, reason: "Select a cell before requesting access." };
        if (canEditCell(cell)) return { ok: false, reason: "You already have edit access to this cell." };
        const scope = accessRequestScopeSummary(cell);
        if (!scope || !scope.id) return { ok: false, reason: "Select a module, garden bed, or task board to request access." };
        const store = readStore();
        const existing = store.accessRequests.find(function (entry) { return accessRequestMatches(entry, user.id, scope.id); });
        const timestamp = nowMs();
        if (existing) {
            existing.scopeType = scope.type;
            existing.scopeLabel = scope.label;
            existing.requestedPreset = normalizePreset(source.requestedPreset || source.preset || existing.requestedPreset);
            existing.note = String(source.note || "");
            existing.status = "pending";
            existing.updatedAt = timestamp;
            existing.decidedBy = "";
            existing.decidedAt = 0;
            existing.decisionNote = "";
        } else {
            store.accessRequests.push({
                id: makeId(ACCESS_REQUEST_ID_PREFIX),
                requesterUserId: user.id,
                scopeCellId: scope.id,
                scopeType: scope.type,
                scopeLabel: scope.label,
                requestedPreset: normalizePreset(source.requestedPreset || source.preset),
                note: String(source.note || ""),
                status: "pending",
                createdAt: timestamp,
                updatedAt: timestamp,
                decidedBy: "",
                decidedAt: 0,
                decisionNote: ""
            });
        }
        writeStore(store);
        showStatus("Access request sent for " + scope.label + ".");
        return { ok: true, request: getAccessRequestForCurrentUser(cell) };
    }

    function cellContainsCell(rootCell, targetCell) {
        if (!rootCell || !targetCell) return false;
        let cursor = targetCell;
        while (cursor) {
            if (cursor === rootCell) return true;
            cursor = parentOf(cursor);
        }
        return false;
    }

    function scopeFilterCell(options) {
        const source = options || {};
        if (source.scopeCell) return source.scopeCell;
        if (source.moduleCell) return source.moduleCell;
        const id = String(source.scopeCellId || source.moduleCellId || "").trim();
        return id && model.getCell ? model.getCell(id) : null;
    }

    function accessRequestScopeIsAvailable(cell) {
        return !!(cell && cell !== model.getRoot() && cell !== graph.getDefaultParent() && parentOf(cell));
    }

    function accessRequestInScope(request, filterCell) {
        if (!filterCell) return true;
        const scopeCell = model.getCell && model.getCell(request.scopeCellId);
        return accessRequestScopeIsAvailable(scopeCell) && cellContainsCell(filterCell, scopeCell);
    }

    function canReviewAccessRequest(request) {
        const user = currentUser();
        if (!isEnabled() || !user || !request || request.status !== "pending") return false;
        const scopeCell = model.getCell && model.getCell(request.scopeCellId);
        if (!accessRequestScopeIsAvailable(scopeCell)) return false;
        if (user.admin) return true;
        return accessRequestScopeIsAvailable(scopeCell) && isOwnerOfNearestAccessScope(scopeCell, user.id);
    }

    function listIncomingAccessRequests(options) {
        if (!isEnabled() || !isLoggedIn()) return [];
        const filterCell = scopeFilterCell(options);
        return readStore().accessRequests.filter(function (request) {
            return request.status === "pending" && accessRequestInScope(request, filterCell) && canReviewAccessRequest(request);
        }).map(publicAccessRequest).filter(Boolean);
    }

    function incomingAccessRequestCount(options) {
        return listIncomingAccessRequests(options).length + (graph.__trellisReferences?.pendingCount(options) || 0); // CHANGE: typed reference requests share Messages and its notification count.
    }

    function cellAncestorIds(cell) {
        const ids = [];
        let cursor = cell;
        while (cursor) {
            const id = cellId(cursor);
            if (id) ids.push(id);
            cursor = parentOf(cursor);
        }
        return ids;
    }

    function accessMessageInScope(message, filterCell) {
        if (!filterCell) return true;
        const filterId = cellId(filterCell);
        const scopeCell = model.getCell && model.getCell(message.scopeCellId);
        if (accessRequestScopeIsAvailable(scopeCell)) return cellContainsCell(filterCell, scopeCell);
        return !!(filterId && (message.scopeCellId === filterId || (message.scopeAncestorCellIds || []).indexOf(filterId) >= 0));
    }

    function addAccessDecisionMessage(store, request, decision, preset, note, actor) {
        const scopeCell = model.getCell && model.getCell(request.scopeCellId);
        const reviewer = actor || currentUser();
        store.accessMessages = store.accessMessages || [];
        store.accessMessages.push({
            id: makeId(ACCESS_MESSAGE_ID_PREFIX),
            requestId: request.id,
            requesterUserId: request.requesterUserId,
            reviewerUserId: reviewer ? reviewer.id : "",
            reviewerName: reviewer ? reviewer.name : "",
            scopeCellId: request.scopeCellId,
            scopeAncestorCellIds: cellAncestorIds(scopeCell),
            scopeType: scopeCell ? (eligibleScopeType(scopeCell) || request.scopeType) : request.scopeType,
            scopeLabel: scopeCell ? cellLabel(scopeCell) : request.scopeLabel,
            decision: decision === "denied" ? "denied" : "approved",
            preset: normalizePreset(preset || request.requestedPreset),
            note: String(note || ""),
            createdAt: nowMs(),
            readAt: 0,
            dismissedAt: 0
        });
    }

    function listAccessMessages(options) {
        const user = currentUser();
        if (!isEnabled() || !user) return [];
        const filterCell = scopeFilterCell(options);
        return readStore().accessMessages.filter(function (message) {
            return message.requesterUserId === user.id && !message.dismissedAt && accessMessageInScope(message, filterCell);
        }).map(publicAccessMessage).filter(Boolean);
    }

    function unreadAccessMessageCount(options) {
        return listAccessMessages(options).filter(function (message) { return !message.readAt; }).length;
    }

    function updateCurrentUserAccessMessage(messageId, updater) {
        const user = currentUser();
        if (!isEnabled() || !user) return { ok: false, reason: "Log in before updating messages." };
        const store = readStore();
        const message = (store.accessMessages || []).find(function (entry) { return entry.id === messageId && entry.requesterUserId === user.id; });
        if (!message) return { ok: false, reason: "Access message was not found." };
        updater(message, nowMs());
        writeStore(store);
        return { ok: true, message: publicAccessMessage(message) };
    }

    function markAccessMessageRead(messageId) {
        return updateCurrentUserAccessMessage(messageId, function (message, timestamp) { if (!message.readAt) message.readAt = timestamp; });
    }

    function dismissAccessMessage(messageId) {
        return updateCurrentUserAccessMessage(messageId, function (message, timestamp) { message.dismissedAt = timestamp; if (!message.readAt) message.readAt = timestamp; });
    }

    function requesterAlreadyHasRequestedAccess(scopeCell, requester, requestedPreset) {
        if (!scopeCell || !requester) return false;
        if (requester.admin || isOwnerOfNearestAccessScope(scopeCell, requester.id)) return true;
        const grant = nearestAccessGrant(scopeCell, requester.id);
        const caps = effectiveCapabilitiesForCell(scopeCell, requester.id);
        const preset = normalizePreset(requestedPreset);
        if (preset === "visitor") return !!grant;
        if (preset === "gardener") return caps.indexOf(CAP_CREATE_PLANTINGS) >= 0 || caps.indexOf(CAP_MOVE_TASKS) >= 0 || caps.indexOf(CAP_EDIT_TASK_DETAILS) >= 0 || caps.indexOf(CAP_MANAGE_SCOPE_CONTENT) >= 0;
        return caps.indexOf(CAP_MANAGE_SCOPE_CONTENT) >= 0 || caps.indexOf(CAP_MANAGE_ACCESS) >= 0;
    }

    function removeAccessRequestFromStore(store, requestId) {
        store.accessRequests = (store.accessRequests || []).filter(function (entry) { return entry.id !== requestId; });
    }

    function approveAccessRequest(requestId, options) {
        const source = options || {};
        const store = readStore();
        const request = store.accessRequests.find(function (entry) { return entry.id === requestId && entry.status === "pending"; });
        if (!request) return { ok: false, reason: "No pending access request was found." };
        const scopeCell = model.getCell && model.getCell(request.scopeCellId);
        if (!accessRequestScopeIsAvailable(scopeCell)) return { ok: false, reason: "The requested scope is no longer available." };
        if (!canReviewAccessRequest(request)) return { ok: false, reason: "You cannot approve this access request." };
        const requester = userById(request.requesterUserId);
        if (!requester) return { ok: false, reason: "The requester is disabled or unavailable." };
        const preset = normalizePreset(source.requestedPreset || source.preset || request.requestedPreset);
        const actor = currentUser();
        if (requesterAlreadyHasRequestedAccess(scopeCell, requester, preset)) {
            addAccessDecisionMessage(store, request, "approved", preset, source.decisionNote, actor);
            removeAccessRequestFromStore(store, request.id);
            writeStore(store);
            return { ok: true, alreadyGranted: true };
        }
        const previousGrants = grantsFromAttr(scopeCell);
        const prior = previousGrants.find(entry => entry.subjectType === 'user' && entry.userId === requester.id && !entry.derived); // CHANGE
        const coordination = coordinationGrantDecision(scopeCell, prior, { userId: requester.id, preset }); // CHANGE
        if (!coordination.ok) return coordination; // CHANGE
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try {
            setScopeGrantInternal(scopeCell, { userId: requester.id, preset });
            syncGardenRoleCardsForGrantChange(scopeCell, previousGrants, grantsFromAttr(scopeCell));
            addAccessDecisionMessage(store, request, "approved", preset, source.decisionNote, actor);
            removeAccessRequestFromStore(store, request.id);
            writeStoreAttribute(store); // CHANGE
        } finally {
            model.endUpdate();
            graph[INTERNAL_FLAG] = false;
        }
        refreshPanel();
        updateToolbarButton();
        dispatchUsersStoreChanged();
        showStatus("Access approved for " + requester.name + ".");
        return { ok: true, request: publicAccessRequest(request), preset };
    }

    function denyAccessRequest(requestId, decisionNote) {
        const store = readStore();
        const request = store.accessRequests.find(function (entry) { return entry.id === requestId && entry.status === "pending"; });
        if (!request) return { ok: false, reason: "No pending access request was found." };
        if (!canReviewAccessRequest(request)) return { ok: false, reason: "You cannot deny this access request." };
        const actor = currentUser();
        request.status = "denied";
        request.decidedBy = actor ? actor.id : "";
        request.decidedAt = nowMs();
        request.decisionNote = String(decisionNote || "");
        request.updatedAt = request.decidedAt;
        addAccessDecisionMessage(store, request, "denied", request.requestedPreset, request.decisionNote, actor);
        writeStore(store);
        showStatus("Access request denied.");
        return { ok: true, request: publicAccessRequest(request) };
    }

    function getAccessSummary(cell) {
        const owner = nearestOwnedAncestor(cell);
        const grants = getScopeGrants(cell);
        const userGrants = grants.filter(function (grant) { return (grant.subjectType || "user") === "user" && !grant.derived; }); // CHANGE
        const derivedUserGrants = grants.filter(function (grant) { return (grant.subjectType || "user") === "user" && grant.derived; }); // CHANGE
        const teamGrants = grants.filter(function (grant) { return grant.subjectType === "team"; }); // NEW
        const current = currentUser();
        const currentInheritedGrant = current ? nearestInheritedAccessGrant(cell, current.id) : null;
        return {
            ownerUserId: owner && owner.ownerUserId || "",
            ownerCellId: owner && owner.cell && owner.cell.id || "",
            directOpen: getAttr(cell, ATTR_ACCESS_OPEN) === "1",
            directUserIds: userGrants.map(function (grant) { return grant.userId; }), // CHANGE
            directGrants: userGrants, // CHANGE
            directDerivedGrants: derivedUserGrants, // NEW
            directTeamGrants: teamGrants, // NEW
            effectiveCapabilities: current ? effectiveCapabilitiesForCell(cell, current.id) : [],
            inheritedAccessGrant: currentInheritedGrant ? publicGrant(currentInheritedGrant.grant) : null,
            inheritedAccessSource: currentInheritedGrant ? scopeSummaryForCell(currentInheritedGrant.cell) : null,
            effectiveOpen: !!nearestAccessGrant(cell, null),
            canEdit: canEditCell(cell),
            canAdd: canAddCell(cell),
            canDelete: canDeleteCell(cell),
            canManageAccess: canManageAccess(cell),
            canManageScopeGrants: canManageScopeGrants(cell),
            canTransferOwnership: canTransferOwnership(cell), // CHANGE
            canManageTeamMembership: isRoleCard(cell) && canManageTeamMembership(cell) // CHANGE
        };
    }

    function withActorMetadata(metadata) {
        const user = currentUser();
        const base = Object.assign({}, metadata || {});
        if (!user) return base;
        base.actorUserId = user.id;
        base.actorName = user.name;
        base.actorRole = user.admin ? "admin" : "regular";
        return base;
    }

    function writeActorAttribute(node, key, value) {
        if (!node || !key) return false;
        const next = value == null || value === "" ? "" : String(value);
        const current = node.getAttribute(key) || "";
        if (current === next) return false;
        if (next) node.setAttribute(key, next);
        else node.removeAttribute(key);
        return true;
    }

    function applyActorStamp(node, user, kind, options) {
        if (!node || !user) return false;
        const opts = options || {};
        let changed = false;
        if (opts.owner === true && !node.getAttribute(ATTR_OWNER)) changed = writeActorAttribute(node, ATTR_OWNER, user.id) || changed;
        if (kind === "created" && !node.getAttribute(ATTR_CREATED_BY)) changed = writeActorAttribute(node, ATTR_CREATED_BY, user.id) || changed;
        if (kind === "edited") changed = writeActorAttribute(node, ATTR_EDITED_BY, user.id) || changed;
        changed = writeActorAttribute(node, ATTR_ACTOR_NAME, user.name) || changed;
        changed = writeActorAttribute(node, ATTR_ACTOR_ROLE, user.admin ? "admin" : "regular") || changed;
        return changed;
    }

    function addChangeToEdit(edit, change) {
        if (!edit || !change) return false;
        if (typeof edit.add === "function") edit.add(change);
        else if (Array.isArray(edit.changes)) edit.changes.push(change);
        else return false;
        return true;
    }

    function stampActorDirect(cell, kind, options) {
        const user = currentUser();
        if (!cell || !user) return false;
        const node = ensureXmlValueDirect(cell);
        const changed = applyActorStamp(node, user, kind, options);
        if (!changed) return false;
        refreshPanel();
        return true;
    }

    function stampActorIntoEdit(edit, cell, kind, options) {
        const user = currentUser();
        if (!cell || !user) return false;
        if (!edit || !Array.isArray(edit.changes)) return stampActorDirect(cell, kind, options);
        const previous = cloneCellValueForUndo(cell.value);
        const node = ensureXmlValueDirect(cell);
        if (!applyActorStamp(node, user, kind, options)) return false;
        const value = cloneCellValueForUndo(cell.value);
        return addChangeToEdit(edit, new TrellisUsersValueChange(cell, previous, value));
    }

    function activeModelEdit() {
        return model && model.currentEdit && Array.isArray(model.currentEdit.changes) ? model.currentEdit : null;
    }

    function stampCreatedOwner(cell, edit) {
        const targetEdit = edit || activeModelEdit();
        const options = { owner: !isProjectModule(cell) };
        const stamped = targetEdit ? stampActorIntoEdit(targetEdit, cell, "created", options) : stampActorDirect(cell, "created", options);
        if (stamped && graph.refresh) graph.refresh(cell);
        return stamped;
    }

    function stampActorOnCell(cell, kind, edit) {
        const targetEdit = edit || activeModelEdit();
        const stamped = targetEdit ? stampActorIntoEdit(targetEdit, cell, kind) : stampActorDirect(cell, kind);
        if (stamped && graph.refresh) graph.refresh(cell);
        return stamped;
    }

    function setAccess(cell, options) {
        if (!cell || !canManageScopeGrants(cell)) return { ok: false, reason: "Select a module, garden bed, or task board to manage access." };
        const source = options || {};
        const previousGrants = grantsFromAttr(cell);
        const grants = (source.userIds || []).filter(id => !!userById(id)).map(userId => normalizeGrant({ userId, preset: source.preset || 'visitor', capabilities: source.capabilities })); // CHANGE: pending access belongs to its invitation.
        const invited = new Set(readStore().invites.filter(invite => invite.status === 'pending').map(invite => invite.pendingUserId)); // CHANGE
        grants.push(...previousGrants.filter(grant => grant.subjectType === 'user' && !grant.derived && invited.has(grant.userId))); // CHANGE: bulk access changes leave pending invitations intact.
        const personIds = new Set([...previousGrants, ...grants].filter(grant => grant.subjectType === 'user' && !grant.derived).map(grant => grant.userId)); // CHANGE
        for (const id of personIds) { // CHANGE
            const direct = grant => grant.subjectType === 'user' && !grant.derived && grant.userId === id; // CHANGE
            const coordination = coordinationGrantDecision(cell, previousGrants.find(direct), grants.find(direct)); // CHANGE
            if (!coordination.ok) return coordination; // CHANGE
        } // CHANGE
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try {
            setAttr(cell, ATTR_ACCESS_OPEN, "");
            setGrantsAttr(cell, grants);
            syncGardenRoleCardsForGrantChange(cell, previousGrants, grantsFromAttr(cell));
            syncCompanionAccessIfGarden(cell);
        } finally {
            model.endUpdate();
            graph[INTERNAL_FLAG] = false;
        }
        refreshPanel();
        return { ok: true };
    }

    function setOwner(cell, userId) {
        if (!cell || !canTransferOwnership(cell)) return { ok: false, reason: "You cannot change ownership for this cell." };
        if (!userById(userId)) return { ok: false, reason: "Unknown owner." };
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try { setAttr(cell, ATTR_OWNER, userId); syncCompanionAccessIfGarden(cell); } finally { model.endUpdate(); graph[INTERNAL_FLAG] = false; }
        refreshPanel();
        return { ok: true };
    }

    function getUserRoleCard(userId) {
        const matches = roleCardsForUser(String(userId || ""));
        if (matches.length !== 1) return null;
        const cell = matches[0];
        return { id: cell.id || (cell.getId && cell.getId()) || "", cell, label: cellLabel(cell) };
    }

    function getUserGardenRoleCard(userId, gardenCell) {
        const matches = roleCardsForGardenUser(gardenCell, String(userId || ""));
        if (matches.length !== 1) return null;
        const cell = matches[0];
        return { id: cellId(cell), cell, label: cellLabel(cell), gardenId: cellId(gardenCell) };
    }

    function listRoleCards() {
        const cards = [];
        traverseCells(model.getRoot && model.getRoot(), function (cell) {
            if (isRoleCard(cell)) cards.push({ id: cell.id || (cell.getId && cell.getId()) || "", cell, label: cellLabel(cell), userId: getAttr(cell, ATTR_ROLE_USER) || "" });
        });
        return cards.sort(function (left, right) { return left.label.localeCompare(right.label, undefined, { sensitivity: "base" }) || left.id.localeCompare(right.id); });
    }

    function listGardenRoleCards(gardenCell) {
        const gardenId = cellId(gardenCell);
        return listRoleCards().filter(function (role) { return getAttr(role.cell, ATTR_ROLE_GARDEN_MODULE) === gardenId; });
    }

    /** Preview the proposed association against physical garden membership before touching any existing card. */ // CHANGE
    function setUserRoleCard(userId, roleCard) {
        const cleanUserId = String(userId || "").trim();
        if (!roleCard || !isRoleCard(roleCard) || model.getCell(cellId(roleCard)) !== roleCard) return { ok: false, reason: "Select a role card." }; // CHANGE
        if (!canManageTeamMembership(roleCard)) return { ok: false, reason: usesProjectOwnership() ? 'Only Project Owners and area coordinators may manage this team.' : 'Only project admins and this garden’s owners or managers may link users to role cards.' }; // CHANGE
        if (cleanUserId && !userById(cleanUserId)) return { ok: false, reason: "Unknown user." };
        const state = membershipSnapshots([]), key = permissionCellKey(roleCard), fact = state.after.cells[key], attributes = { ...fact.attributes, [ATTR_ROLE_USER]: cleanUserId }; // CHANGE
        const restoring = !!cleanUserId && attributes[ATTR_ROLE_ARCHIVED_USER] === cleanUserId; // CHANGE
        if (restoring) { delete attributes[ATTR_ROLE_ARCHIVED_USER]; delete attributes[ATTR_ROLE_INACTIVE]; } // CHANGE
        const proposed = window.TrellisPermissionCore.snapshot({ store: state.after.store, provisionalUsers: state.after.provisionalUsers, cells: Object.values(state.after.cells).map(cell => cell.key === key ? { ...cell, attributes } : cell) }); // CHANGE
        const result = window.TrellisPermissionCore.analyzeMembershipTransition(state.after, proposed, currentUserId, nowMs(), { policy: state.policy }); // CHANGE
        if (!result.allowed) return { ok: false, reason: result.reason }; // CHANGE
        graph[INTERNAL_FLAG] = true;
        model.beginUpdate();
        try {
            setAttr(roleCard, ATTR_ROLE_USER, cleanUserId);
            if (restoring) { setAttr(roleCard, ATTR_ROLE_ARCHIVED_USER, ''); setAttr(roleCard, ATTR_ROLE_INACTIVE, ''); clearRoleCardInactiveMarker(roleCard); } // CHANGE
            syncTeamDerivedGrants(); // NEW
        } finally {
            model.endUpdate();
            graph[INTERNAL_FLAG] = false;
        }
        refreshPanel();
        return { ok: true, roleCard: cleanUserId ? getUserRoleCard(cleanUserId) : null };
    }

    function composeInviteEmail(invite, code, shareInfo) {
        const info = shareInfo || {};
        const lines = [
            "You have been invited to collaborate on a Trellis garden project.", // CHANGE: project terminology.
            "",
            "1. On the TrellisOS Home screen, choose Join a garden project and paste this invitation email.", // CHANGE
            "2. Send the prepared device reply to the sender and wait for an admin to approve it.", // CHANGE
            "3. Return to Pending invitations in Garden Projects and choose Open project when ready.", // CHANGE: TrellisOS branding.
            "4. The guide accepts the invitation and adds the project to your Trellis identity.", // CHANGE
            "",
            "Trellis invite code: " + code,
            "Invite expires: " + new Date(invite.expiresAt).toLocaleString(),
            "Recipient email: " + invite.email,
            "Selected areas: " + ((invite.scopeLabels || []).join(", ") || "Selected areas"), // CHANGE
            "",
            "Syncthing device ID: " + (info.deviceId || "(unavailable)"),
            "Syncthing folder ID: " + (info.folderId || "(unavailable)"),
            "Syncthing folder label: " + (info.folderLabel || "(unavailable)"),
            "",
            "This is a low-security local workflow invite. Access can be revoked from the People & Access panel."
        ];
        return { to: invite.email, subject: "Trellis garden project invite", body: lines.join("\n") }; // CHANGE: project terminology.
    }

    function createPendingInvite(options) {
        const source = options || {};
        const email = normalizeEmail(source.email);
        if (!validEmail(email)) return { ok: false, reason: "Enter a complete recipient email address." };
        const store = expireInvites(readInvitationStore()); // CHANGE
        if (!store.usersEnabled) return { ok: false, reason: "Create or open a managed project before sharing." }; // CHANGE: project terminology.
        const actor = currentUser();
        if (!actor) return { ok: false, reason: "Your Trellis identity needs active project membership before sharing." }; // CHANGE: project terminology.
        if (emailExists(store, email)) return { ok: false, reason: "That email is already invited or already belongs to a user." };
        const scopeCheck = canInviteScopes(source.scopeCellIds || source.cells || []);
        if (!scopeCheck.ok) return { ok: false, reason: scopeCheck.reason };
        const preset = normalizePreset(source.preset || "visitor");
        if (!scopeCheck.roles.includes(preset)) return { ok: false, reason: 'You can no longer grant this role to all selected areas.' }; // CHANGE
        if (source.coordinateCollaboration === true && (preset !== 'gardener' || !scopeCheck.allowCoordination)) return { ok: false, reason: usesProjectOwnership() ? 'Only Project Owners can grant collaboration coordination.' : 'Only the garden owner or a project admin may grant collaboration coordination.' }; // CHANGE
        const capabilities = normalizeCapabilities(source.coordinateCollaboration === true ? [window.TrellisPermissionCore.COORDINATE] : [], preset); // CHANGE
        const code = makeInviteCode();
        const codeSalt = makeId(INVITE_CODE_SALT_PREFIX);
        const pendingUser = { id: makeId(USER_ID_PREFIX), email, invitedBy: actor.id, invitedAt: nowMs(), disabled: false };
        const invite = {
            id: makeId(INVITE_ID_PREFIX),
            pendingUserId: pendingUser.id,
            email,
            codeSalt,
            codeHash: hashInviteCode(code, codeSalt),
            scopeCellIds: scopeCheck.scopes.map(function (scope) { return scope.id; }),
            scopeLabels: scopeCheck.scopes.map(function (scope) { return scope.label; }),
            preset,
            capabilities,
            createdBy: actor.id,
            createdAt: nowMs(),
            expiresAt: nowMs() + INVITE_EXPIRY_MS,
            status: "pending"
        };
        store.pendingUsers.push(pendingUser);
        store.invites.push(invite);
        writeStoreAndGrant(store, pendingUser.id, invite.scopeCellIds, { preset, capabilities });
        if (!parseJson(getAttr(metadataCell(), ATTR_STORE), {})?.invites?.some(entry => entry.id === invite.id)) return { ok: false, reason: 'The invitation could not be saved. Check your access to the selected areas and try again.' }; // CHANGE
        const emailDraft = composeInviteEmail(invite, code, source.shareInfo || {});
        showStatus("Invite created for " + email + ". Review and send the email draft.");
        return { ok: true, invite: publicInvite(invite), code, emailDraft };
    }

    function acceptInviteState(options, portableIdentityId) { // CHANGE: identity joins link before the account is first persisted.
        const source = options || {};
        const email = normalizeEmail(source.email);
        const name = String(source.name || "").trim();
        const code = String(source.code || "").trim().toUpperCase();
        if (!portableIdentityId || !validEmail(email) || !code || !name) return { ok: false, reason: "An authenticated identity, invitation, and display name are required." }; // CHANGE
        const store = expireInvites(readInvitationStore()); // CHANGE
        const invite = store.invites.find(function (entry) { return entry.status === "pending" && normalizeEmail(entry.email) === email; });
        if (!invite) return { ok: false, reason: "No active invite matches that email." };
        if (nowMs() >= invite.expiresAt) return { ok: false, reason: "That invite has expired." };
        if (invite.codeHash !== hashInviteCode(code, invite.codeSalt)) return { ok: false, reason: "Invite code is incorrect." };
        const validation = window.TrellisPermissionCore.validatePendingInvitation(acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)), invite, nowMs()); // CHANGE
        if (!validation.allowed) return { ok: false, reason: validation.reason }; // CHANGE
        if (store.users.some(function (user) { return user.name.toLowerCase() === name.toLowerCase(); })) return { ok: false, reason: "A user with that name already exists." };
        const pending = store.pendingUsers.find(function (entry) { return entry.id === invite.pendingUserId; });
        if (!pending) return { ok: false, reason: "Invite user record is missing." };
        const user = { id: pending.id, name, email, portableIdentityId, ...(source.projectProfile === undefined ? {} : { projectProfile: window.TrellisPersonalProfile.snapshot(source.projectProfile) }),
            ...(source.projectProfileRevision === undefined ? {} : { projectProfileRevision: window.TrellisPersonalProfile.revision(source.projectProfileRevision) }), // NEW
            admin: false, disabled: false, createdAt: nowMs() }; // CHANGE: keep record fields outside the preceding end-of-line comment.
        store.users.push(user);
        store.pendingUsers = store.pendingUsers.filter(function (entry) { return entry.id !== pending.id; });
        invite.status = "accepted";
        const previousActor = currentUserId, previousInternal = graph[INTERNAL_FLAG]; // CHANGE // NEW
        const edit = model.currentEdit, firstChange = edit?.changes.length || 0;
        currentUserId = user.id; // CHANGE: capture the proven invite actor before publishing its atomic setup.
        graph[INTERNAL_FLAG] = true; model.beginUpdate(); // CHANGE
        try {
            writeStore(store);
            ensureGardenRoleCardsForUser(user.id);
            // The Home join guide can run over a read-only map. Only this verified
            // invitation's roster and generated role changes belong to the guide.
            if (edit) graph.__trellisInvitationChanges = new Set(edit.changes.slice(firstChange));
        } catch (error) {
            currentUserId = previousActor;
            throw error;
        } finally {
            try { model.endUpdate(); }
            finally { delete graph.__trellisInvitationChanges; graph[INTERNAL_FLAG] = previousInternal; }
        }
        if (edit?.__trellisUsersRejected || !readLocalStore().users.some(entry => entry.id === user.id && entry.portableIdentityId === portableIdentityId)) {
            currentUserId = previousActor;
            return { ok: false, reason: edit?.__trellisUsersRejectedReason || 'The invitation could not be applied to this project.' };
        }
        return { ok: true, user: publicUser(user) };
    }

    /** Complete only the invitation's account under the current proven portable login. */ // NEW
    async function finishIdentityJoin(options) { // CHANGE
        settleAccessAttempt(accessAttempt, { ok: false, reason: 'The join guide is verifying this identity.' }); // NEW: invitation proof supersedes a pending startup read.
        const source = options || {}, diagramKey = getDiagramLoginKey(false), proof = { identityId: source.identityId, generation: source.generation, file: ui.getCurrentFile?.(), root: model.getRoot() }; membershipRequest++; identityJoinProof = proof; // CHANGE
        let session; // CHANGE
        try { session = await window.trellisIdentity?.getSession(); } catch (error) { if (identityJoinProof === proof) identityJoinProof = null; throw error; } // CHANGE
        const currentProof = identityJoinProof === proof; if (currentProof) identityJoinProof = null; // CHANGE: a superseded proof cannot clear its replacement.
        if (!currentProof || !session || session.identityId !== source.identityId || session.generation !== source.generation || proof.file !== ui.getCurrentFile?.() || proof.root !== model.getRoot() || diagramKey !== getDiagramLoginKey(false)) return { ok: false, reason: 'The identity or project changed. Reopen the join guide.' }; // CHANGE
        applyIdentitySession(session); // CHANGE
        const store = readStore(), existing = store.users.find(user => user.id === source.userId); // CHANGE
        if (existing) { // CHANGE
            if (existing.disabled || existing.portableIdentityId !== session.identityId) return { ok: false, reason: 'This project account is not an active member of your Trellis identity.' }; // CHANGE
            return currentUser()?.id === existing.id ? { ok: true, user: publicUser(existing) } : { ok: false, reason: 'This identity has conflicting project memberships.' }; // CHANGE
        } // CHANGE
        if (currentUser()?.id === source.userId && pendingIdentityJoin) { // CHANGE: provisional authentication cannot substitute for a draft removed by native rollback.
            const draft = readLocalStore(); // CHANGE
            if (draft.users.some(user => user.id === source.userId && user.portableIdentityId === session.identityId && !user.disabled) && draft.invites.some(invite => invite.id === pendingIdentityJoin.inviteId && invite.status === 'accepted')) return { ok: true, user: publicUser(currentUser()) }; // CHANGE: preserve an intact transition; otherwise rebuild it through the validated invitation below.
        } // CHANGE
        if (store.users.some(user => user.portableIdentityId === session.identityId)) return { ok: false, reason: 'This identity already has a project membership.' }; // CHANGE
        if (!store.invites.some(invite => invite.pendingUserId === source.userId && normalizeEmail(invite.email) === normalizeEmail(source.email) && invite.status === 'pending')) return { ok: false, reason: 'No active invitation matches this project account. Ask the sender for a new invitation.' }; // CHANGE
        closeAuthOverlay(false); // CHANGE
        const projectProfile = source.projectProfile === undefined ? undefined : window.TrellisPersonalProfile.snapshot(source.projectProfile), displayName = String(source.displayName || projectProfile?.displayName || session.username || '').trim(); // NEW
        // CHANGE: the project account name never rewrites the shared personal display name.
        const result = acceptInviteState({ email: source.email, code: source.code, name: displayName, ...(projectProfile === undefined ? {} : { projectProfile }) }, session.identityId); // CHANGE
        if (result.ok) pendingIdentityJoin = { user: result.user, identityId: session.identityId, generation: session.generation, diagramKey, inviteId: store.invites.find(invite => invite.pendingUserId === source.userId)?.id }; // CHANGE
        if (result.ok && window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisManagementChanged', { detail: { confirmedInvitation: true, identityId: session.identityId } })); // CHANGE
        if (result.ok) finalizePublicAuthMutation('Invitation accepted.', true); // CHANGE
        return result; // CHANGE
    } // CHANGE
    function canManageInvite(invite) {
        const actor = currentUser();
        if (!actor || !invite) return false; // CHANGE
        if (actor.admin || invite.createdBy === actor.id) return true; // CHANGE: the sender can clean up an invitation after losing grant authority.
        const snapshot = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)); // CHANGE
        return window.TrellisPermissionCore.canManageInvitation(snapshot, actor.id, invite, nowMs()); // CHANGE
    }

    function saveInviteRevocation(file, revocation) { // NEW: submit through the current file's normal explicit save queue.
        if (!file?.fileObject?.path || typeof file.save !== "function" ||
            file.isEditable?.() === false || ui.getCurrentFile?.() !== file) return; // NEW
        function reportFailure(error) { // NEW
            if (ui.getCurrentFile?.() !== file || inviteRevocationStatus !== revocation) return; // NEW: ignore feedback from a superseded action or file.
            const reason = typeof error === "string" ? error : error?.message; // NEW
            const message = reason ? "Save failed. " + reason : "Could not save the invite revocation."; // NEW
            if (revocation.diagramId && statusNode) { // NEW: preserve the editor's shared conflict and recovery controls.
                revocation.saveError = message; // NEW
                refreshInviteRevocationStatus(); // NEW
            } else ui.editor?.setStatus?.(message); // NEW
        }
        try { // NEW
            file.save(false, null, reportFailure, undefined, undefined, () => reportFailure("Save was cancelled.")); // NEW
        } catch (error) { // NEW
            reportFailure(error); // NEW
        }
    }

    function revokeInvite(inviteId) {
        const file = ui.getCurrentFile?.(); // NEW: keep the save bound to the document where the action began.
        const store = expireInvites(readInvitationStore()); // CHANGE
        const invite = store.invites.find(function (entry) { return entry.id === inviteId; });
        if (!invite || invite.status !== "pending") return { ok: false, reason: "No pending invite was found." };
        if (!canManageInvite(invite)) return { ok: false, reason: "You cannot revoke this invite." };
        const revocation = { id: invite.id, email: invite.email, version: invitationVersion(invite), diagramId: diagramSharedPolicy()?.diagramId }; // NEW
        const previousInternal = graph[INTERNAL_FLAG]; // CHANGE
        graph[INTERNAL_FLAG] = true; // CHANGE
        model.beginUpdate(); // CHANGE
        const edit = activeModelEdit(); // NEW
        try { // CHANGE
            invite.status = 'revoked'; // CHANGE
            store.pendingUsers = store.pendingUsers.filter(entry => entry.id !== invite.pendingUserId); // CHANGE
            removeGrantsForUser(invite.pendingUserId, invite.scopeCellIds); // CHANGE
            writeStoreAttribute(store); // CHANGE: publish after the outer edit has passed validation.
            const change = edit?.changes.at(-1); // NEW: the store attribute is the final native value change.
            if (change?.cell === metadataCell()) inviteRevocationChanges.set(change, revocation); // NEW
        } finally { model.endUpdate(); graph[INTERNAL_FLAG] = previousInternal; } // CHANGE
        const saved = readLocalStore().invites.find(entry => entry.id === inviteId); // NEW
        if (edit?.__trellisUsersRejected || saved?.status !== "revoked" || invitationVersion(saved) !== revocation.version) { // NEW
            refreshPanel(); // NEW
            return { ok: false, reason: edit?.__trellisUsersRejectedReason || "The invitation could not be revoked." }; // NEW
        }
        showStatus(revocation.diagramId ? "Invite revoked locally. Awaiting save." : "Invite revoked for " + invite.email + "."); // CHANGE
        inviteRevocationStatus = revocation; // NEW
        updateToolbarButton(); // CHANGE
        refreshPanel(); // CHANGE
        dispatchUsersStoreChanged(); // CHANGE
        saveInviteRevocation(file, revocation); // NEW: only a validated edit may trigger persistence.
        return { ok: true };
    }

    function resendInvite(inviteId, shareInfo) {
        const store = expireInvites(readInvitationStore()); // CHANGE
        const invite = store.invites.find(function (entry) { return entry.id === inviteId; });
        if (!invite || invite.status !== "pending") return { ok: false, reason: "No pending invite was found." };
        if (!canManageInvite(invite)) return { ok: false, reason: "You cannot resend this invite." };
        const validation = window.TrellisPermissionCore.validatePendingInvitation(acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)), invite, nowMs()); // CHANGE
        if (!validation.allowed) return { ok: false, reason: validation.reason }; // CHANGE
        const code = makeInviteCode();
        invite.codeSalt = makeId(INVITE_CODE_SALT_PREFIX);
        invite.codeHash = hashInviteCode(code, invite.codeSalt);
        invite.expiresAt = nowMs() + INVITE_EXPIRY_MS;
        writeStore(store);
        return { ok: true, invite: publicInvite(invite), code, emailDraft: composeInviteEmail(invite, code, shareInfo || {}) };
    }

    function valueAttrSnapshot(value) {
        const out = {};
        if (!value || typeof value !== "object" || value.nodeType !== 1 || !value.attributes) return out;
        for (let i = 0; i < value.attributes.length; i++) {
            const attr = value.attributes[i];
            if (attr && PROTECTED_ATTRS.has(attr.name)) out[attr.name] = attr.value;
        }
        return out;
    }

    function protectedAttrsChanged(change) {
        if (!change) return false;
        const directKey = String(change.key || change.attribute || change.name || "");
        if (PROTECTED_ATTRS.has(directKey)) return true;
        // An attribute removal has a scalar previous value and a null next value.
        // Comparing it with the entire object would report its unchanged owner as new.
        if (directKey && change.constructor?.name === 'mxCellAttributeChange') return false;
        const before = valueAttrSnapshot(change.previous);
        const after = valueAttrSnapshot(change.value || (change.cell && change.cell.value));
        for (const key of PROTECTED_ATTRS) if ((before[key] || "") !== (after[key] || "")) return true;
        return false;
    }

    function roleUserLinkChanged(change) {
        if (!change) return false;
        const directKey = String(change.key || change.attribute || change.name || "");
        if (directKey === ATTR_ROLE_USER) return true;
        const before = allValueAttrSnapshot(change.previous);
        const after = allValueAttrSnapshot(change.value || (change.cell && change.cell.value));
        return (before[ATTR_ROLE_USER] || "") !== (after[ATTR_ROLE_USER] || "");
    }

    function allValueAttrSnapshot(value) {
        const out = {};
        if (!value || typeof value !== "object" || value.nodeType !== 1 || !value.attributes) return out;
        for (let i = 0; i < value.attributes.length; i++) {
            const attr = value.attributes[i];
            if (attr) out[attr.name] = attr.value;
        }
        return out;
    }

    function changedAttributeNames(change) {
        const direct = String(change && (change.key || change.attribute || change.name || "") || "");
        if (direct) return [direct];
        const names = new Set();
        const before = allValueAttrSnapshot(change && change.previous);
        const after = allValueAttrSnapshot(change && (change.value || (change.cell && change.cell.value)));
        Object.keys(before).forEach(function (key) { if ((before[key] || "") !== (after[key] || "")) names.add(key); });
        Object.keys(after).forEach(function (key) { if ((before[key] || "") !== (after[key] || "")) names.add(key); });
        return Array.from(names);
    }

    function isTaskDetailOnlyChange(change) {
        const names = changedAttributeNames(change);
        if (!names.length) return true;
        return names.every(function (name) { return TASK_DETAIL_ATTRS.has(name) && !TASK_ASSIGNMENT_ATTRS.has(name); });
    }

    function cellFromChange(change) {
        return change && (change.cell || change.child || change.terminal || null);
    }

    function currentParentOfChange(change) {
        const child = cellFromChange(change);
        return child ? parentOf(child) : null;
    }

    function previousParentOfChange(change) {
        return change && change.constructor && change.constructor.name === "mxChildChange" ? change.previous || null : null; // CHANGE: values, styles, and geometries are not parent cells.
    }

    function debugCellId(cell) {
        return cell && (cell.id || (typeof cell.getId === "function" && cell.getId())) || null;
    }

    function debugGeometry(cell) {
        const g = cell && typeof cell.getGeometry === "function" ? cell.getGeometry() : null;
        return g ? { x: g.x, y: g.y, width: g.width, height: g.height } : null;
    }

    function debugCellRef(cell) {
        return cell ? { id: debugCellId(cell), label: getAttr(cell, "label") || "", valueName: cell.value && cell.value.nodeName || "", style: getStyle(cell) || "" } : null;
    }

    function debugCellSnapshot(cell) {
        if (!cell) return null;
        return {
            id: debugCellId(cell),
            label: getAttr(cell, "label") || "",
            valueName: cell.value && cell.value.nodeName || "",
            style: getStyle(cell) || "",
            geometry: debugGeometry(cell),
            attrs: {
                tiler_group: getAttr(cell, "tiler_group"),
                garden_bed: getAttr(cell, "garden_bed") || getAttr(cell, "gardenBed") || getAttr(cell, "is_garden_bed"),
                garden_module: getAttr(cell, "garden_module") || getAttr(cell, "team_module"),
                board_key: getAttr(cell, "board_key"),
                kanban_card: getAttr(cell, "kanban_card"),
                lane_key: getAttr(cell, "lane_key"),
                owner: getAttr(cell, ATTR_OWNER),
                roleUser: getAttr(cell, ATTR_ROLE_USER)
            },
            classification: {
                module: isModuleCell(cell),
                gardenBed: isGardenBed(cell),
                tilerGroup: isTilerGroup(cell),
                taskBoard: isTaskBoard(cell),
                taskCard: isTaskCard(cell),
                roleCard: isRoleCard(cell),
                nearestPlanting: debugCellId(nearestPlanting(cell)),
                nearestGardenBed: debugCellId(nearestGardenBed(cell)),
                nearestTaskBoard: debugCellId(nearestTaskBoard(cell))
            }
        };
    }

    function debugOwnedScope(cell) {
        const owner = nearestOwnedAncestor(cell);
        return owner ? { cellId: debugCellId(owner.cell), ownerUserId: owner.ownerUserId, accessScope: !isTilerGroup(owner.cell) } : null;
    }

    function debugPermissionSnapshot(change) {
        const cell = cellFromChange(change);
        const currentParent = currentParentOfChange(change);
        const previousParent = previousParentOfChange(change);
        const user = currentUser();
        return {
            enabled: isEnabled(),
            loggedIn: isLoggedIn(),
            currentUser: user ? { id: user.id, name: user.name, email: user.email, admin: !!user.admin } : null,
            change: {
                type: change && change.constructor && change.constructor.name || "",
                key: String(change && (change.key || change.attribute || change.name || "") || ""),
                changedAttrs: changedAttributeNames(change),
                previousParentId: debugCellId(previousParent),
                currentParentId: debugCellId(currentParent)
            },
            cell: debugCellSnapshot(cell),
            currentParent: debugCellRef(currentParent),
            previousParent: debugCellRef(previousParent),
            nearestOwnedScope: debugOwnedScope(cell),
            effectiveCapabilities: cell && user ? effectiveCapabilitiesForCell(cell, user.id) : [],
            pendingCreation: { decision: permissionDecision('edit', cell), pending: graph.__trellisSharing?.isPendingCell?.(cell), before: !!permissionTransaction?.before.cells[permissionCellKey(cell)], after: !!permissionTransaction?.after.cells[permissionCellKey(cell)], page: permissionPageId() }, // NEW: distinguish prior-authority rejection from operational freshness in existing opt-in diagnostics.
            decisions: {
                canCreatePlantingAtCurrentParent: canCreatePlanting(currentParent),
                canManagePlanting: canManagePlanting(cell),
                canMoveCell: canMoveCell(cell),
                canEditCell: canEditCell(cell),
                canManageAccess: canManageAccess(cell),
                canTransferOwnership: canTransferOwnership(cell)
            }
        };
    }

    function debugChangeSummary(change, index) {
        const cell = cellFromChange(change);
        return {
            index,
            type: change && change.constructor && change.constructor.name || "",
            cellId: debugCellId(cell),
            key: String(change && (change.key || change.attribute || change.name || "") || ""),
            changedAttrs: changedAttributeNames(change),
            currentParentId: debugCellId(currentParentOfChange(change)),
            previousParentId: debugCellId(previousParentOfChange(change)),
            classification: cell ? { module: isModuleCell(cell), gardenBed: isGardenBed(cell), tilerGroup: isTilerGroup(cell), taskBoard: isTaskBoard(cell), taskCard: isTaskCard(cell), roleCard: isRoleCard(cell), nearestPlanting: debugCellId(nearestPlanting(cell)) } : null
        };
    }

    function logDeniedChange(change, index) {
        consoleGroup("[TrellisUsers] denied change", debugChangeSummary(change, index), function () {
            const detail = debugPermissionSnapshot(change);
            if (console.log) console.log(detail);
        });
    }

    function logRejectedEdit(edit, reason) {
        const changes = edit && edit.changes || [];
        consoleGroup("[TrellisUsers] rejected edit", { reason: reason || "", changeCount: changes.length }, function () {
            const rows = changes.map(function (change, index) { return debugChangeSummary(change, index); });
            if (console.table) console.table(rows);
            else if (console.log) console.log(rows);
        });
    }

    function isActorStampableEditChange(change) {
        const name = change && change.constructor && change.constructor.name;
        return name === "mxStyleChange" || name === "mxValueChange" || name === "mxTerminalChange" || name === "mxGeometryChange" || name === "mxCollapseChange" || name === "mxVisibleChange" || name === "mxCellAttributeChange";
    }

    // Record the relationship in the same native edit as the authored placement.
    function recordPlotMembership(edit, changes, after) {
        const core = window.TrellisPermissionCore;
        const groups = new Set(changes.map(change => nearestPlanting(cellFromChange(change))).filter(Boolean));
        for (const group of groups) {
            const fact = after.cells[permissionCellKey(group)];
            if (!fact || !isGardenModule(model.getParent(group))) continue;
            const bed = core.plantingBed(after, fact, true);
            const key = bed?.key || null;
            if ((fact.attributes[core.PLOT] || null) === key) continue;
            const change = new mxCellAttributeChange(group, core.PLOT, key);
            change.execute();
            addChangeToEdit(edit, change);
        }
    }
    function stampAcceptedActorMetadata(edit, changes) {
        if (graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring) return; // NEW: permission validation still runs, but replay preserves historical attribution.
        const sourceChanges = (changes || []).slice();
        const initialized = new Set(sourceChanges.filter(change => change.constructor?.name === 'mxChildChange' && currentParentOfChange(change) && !previousParentOfChange(change)).map(cellFromChange)); // NEW
        const stamped = new Set();
        sourceChanges.forEach(function (change) {
            if (!change || change.__trellisUsersActorStamp) return;
            if (editContext && !editContext.isContentChange(change)) return; // NEW: presentation maintenance and unchanged writes cannot claim authorship.
            const name = change && change.constructor && change.constructor.name;
            const cell = cellFromChange(change);
            if (!cell) return;
            const keyBase = String(cell.id || (cell.getId && cell.getId()) || "");
            [cell, currentParentOfChange(change), previousParentOfChange(change)].forEach(function (moduleCell) {
                if (!isUnownedModuleCell(moduleCell)) return;
                const moduleKey = cellStableId(moduleCell) + ":createdOwner";
                if (!stamped.has(moduleKey)) { // CHANGE: claiming an older unowned module cannot establish its unknown historical creator.
                    if (initialized.has(moduleCell)) stampCreatedOwner(moduleCell, edit); // NEW
                    else stampActorIntoEdit(edit, moduleCell, 'owner', { owner: true }); // NEW
                    stamped.add(moduleKey); // NEW
                } // NEW
            });
            if (name === "mxChildChange" && currentParentOfChange(change) && !previousParentOfChange(change) && isTilerGroup(cell)) {
                const key = keyBase + ":createdOwner";
                if (!stamped.has(key)) { stampCreatedOwner(cell, edit); stamped.add(key); }
                return;
            }
            if (isActorStampableEditChange(change)) {
                if (initialized.has(cell) && editContext?.kindOf(change) === 'generated-content') return; // NEW: generated initialization retains creation/replacement attribution instead of masquerading as a later edit.
                const key = keyBase + ":edited";
                if (!stamped.has(key)) { stampActorIntoEdit(edit, cell, "edited"); stamped.add(key); }
            }
        });
    }

    function isOrphanGeneratedPlantTileChildChange(change) {
        const name = change && change.constructor && change.constructor.name;
        if (name !== "mxChildChange") return false;
        if (currentParentOfChange(change) || previousParentOfChange(change)) return false;
        return isGeneratedPlantTile(cellFromChange(change));
    }

    function cellStableId(cell) {
        return cell && (cell.id || (typeof cell.getId === "function" && cell.getId())) || "";
    }

    function collectAllowedCreatedPlantingIds(changes) {
        const ids = new Set();
        (Array.isArray(changes) ? changes : []).forEach(function (change) {
            const name = change && change.constructor && change.constructor.name;
            const cell = cellFromChange(change);
            if (name !== "mxChildChange" || !cell || !isTilerGroup(cell)) return;
            const currentParent = currentParentOfChange(change);
            const previousParent = previousParentOfChange(change);
            if (currentParent && !previousParent && canCreatePlanting(currentParent)) ids.add(cellStableId(cell));
        });
        return ids;
    }

    function isCreatedPlantingInContext(cell, context) {
        const ids = context && context.createdPlantingIds;
        return !!(cell && isTilerGroup(cell) && ids && ids.has(cellStableId(cell)));
    }

    function isCreatedPlantingInitializationChange(change, context) {
        const name = change && change.constructor && change.constructor.name;
        if (name !== "mxCellAttributeChange" && name !== "mxValueChange" && name !== "mxStyleChange" && name !== "mxGeometryChange" && name !== "mxCollapseChange" && name !== "mxVisibleChange") return false;
        return isCreatedPlantingInContext(cellFromChange(change), context);
    }

    function nearestCreatedPlantingForGeneratedTile(cell, context) {
        if (!isGeneratedPlantTile(cell)) return null;
        const planting = nearestPlanting(cell);
        return isCreatedPlantingInContext(planting, context) ? planting : null;
    }

    function isGeneratedPlantTileInitializationChange(change, context) {
        const name = change && change.constructor && change.constructor.name;
        if (name !== "mxValueChange" && name !== "mxStyleChange" && name !== "mxGeometryChange" && name !== "mxCollapseChange" && name !== "mxVisibleChange") return false;
        return !!nearestCreatedPlantingForGeneratedTile(cellFromChange(change), context);
    }

    /** Recover each summary's complete parent history before rejection or undo mutates the changes. */ // NEW
    function collectAuthorizedSummaryGroups(changes, createdPlantingIds) { // NEW
        const summaryGroups = new Map(); // NEW: object identity isolates unrelated or reused cell IDs.
        changes.forEach(function (change) { // NEW
            const cell = cellFromChange(change); // NEW
            if (!isPlantingSummary(cell)) return; // NEW
            let parents = summaryGroups.get(cell); // NEW
            if (!parents) { parents = new Set(); summaryGroups.set(cell, parents); } // NEW
            const references = [parentOf(cell)]; // NEW
            if (change.constructor && change.constructor.name === "mxChildChange") { // NEW
                // Executed mxChildChange.parent is that change's destination; previous is its source. // NEW
                references.push(change.parent, change.previous); // NEW
            } // NEW
            references.forEach(function (parent) { if (parent) parents.add(parent); }); // NEW
        }); // NEW
        summaryGroups.forEach(function (parents, summary) { // NEW
            const allowed = parents.size > 0 && Array.from(parents).every(function (parent) { // NEW
                return isTilerGroup(parent) && (canManagePlanting(parent) || createdPlantingIds.has(cellStableId(parent))); // NEW
            }); // NEW
            if (!allowed) summaryGroups.delete(summary); // NEW: one unauthorized or non-planting parent invalidates the association.
        }); // NEW
        return summaryGroups; // NEW
    } // NEW

    /** Limit the association exception to child churn and ordinary summary initialization. */ // NEW
    function isPlantingSummaryLifecycleChange(change) { // NEW
        const name = change && change.constructor && change.constructor.name; // NEW
        return isPlantingSummary(cellFromChange(change)) && (name === "mxChildChange" || name === "mxCellAttributeChange" || name === "mxValueChange" || name === "mxStyleChange" || name === "mxGeometryChange" || name === "mxCollapseChange" || name === "mxVisibleChange"); // NEW
    } // NEW

    function plantingContextAllowsGeneratedTileChurn(change) {
        const name = change && change.constructor && change.constructor.name;
        const cell = cellFromChange(change);
        if (!name || !cell) return false;
        if (change && change.__trellisUsersActorStamp) return false;
        if (isOrphanGeneratedPlantTileChildChange(change)) return false;
        if (name === "mxChildChange") {
            const currentParent = currentParentOfChange(change);
            const previousParent = previousParentOfChange(change);
            if (currentParent && !previousParent && isTilerGroup(cell)) return canCreatePlanting(currentParent);
            if (nearestPlanting(cell)) return canManagePlanting(cell);
            return false;
        }
        return nearestPlanting(cell) ? canManagePlanting(cell) : false;
    }

    /** Build deletion context from authorized child removals, including their retained descendants. */ // NEW
    function editPermissionContext(changes) {
        const source = Array.isArray(changes) ? changes : [];
        const createdPlantingIds = collectAllowedCreatedPlantingIds(source);
        const createdGardens = new Set(source.filter(change => change.constructor && change.constructor.name === 'mxChildChange' && isGardenModule(cellFromChange(change)) && currentParentOfChange(change) && !previousParentOfChange(change) && canAddCell(currentParentOfChange(change))).map(cellFromChange)); // NEW: creators initialize defaults before accepted-edit ownership stamping.
        const summaryGroups = collectAuthorizedSummaryGroups(source, createdPlantingIds); // NEW
        const roadmapDeletedIds = new Set(), roadmapTransfers = new Map(); // CHANGE
        function roadmapBoard(cell) { for (let cur = cell; cur; cur = model.getParent(cur)) if (getAttr(cur, 'roadmap_type') === 'board') return cur; return null; } // NEW
        source.forEach(function (change) { // NEW
            const cell = cellFromChange(change), previousParent = previousParentOfChange(change); // NEW
            const destination = currentParentOfChange(change); // NEW
            if (previousParent && destination && canDeleteFromPreviousParent(cell, previousParent) && canAddCell(destination)) { // NEW
                const before = roadmapBoard(previousParent), after = roadmapBoard(destination); // NEW
                if (before && after && before !== after && model.getParent(before) === model.getParent(after)) traverseCells(cell, object => { if (getAttr(object, 'roadmap_type') === 'object') roadmapTransfers.set(String(cellStableId(object)), { before: String(cellStableId(before)), after: String(cellStableId(after)) }); }); // NEW
            } // NEW
            if (!previousParent || destination || !canDeleteFromPreviousParent(cell, previousParent)) return; // CHANGE
            traverseCells(cell, function (removed) { if (getAttr(removed, 'roadmap_type') || isTaskCard(removed)) roadmapDeletedIds.add(String(cellStableId(removed))); }); // NEW
        }); // NEW
        return { createdPlantingIds, createdGardens, summaryGroups, roadmapDeletedIds, roadmapTransfers, allowGeneratedPlantTileChurn: createdPlantingIds.size > 0 || source.some(plantingContextAllowsGeneratedTileChurn) }; // CHANGE: summary authorization is per cell; existing tile churn semantics remain intact.
    }

    /** Permit only the source-board navigation repair caused by an authorized object transfer. */ // NEW
    function roadmapTransferAllowed(change, context) { // NEW
        if (!change || change.constructor.name !== 'mxValueChange' || !isTaskCard(change.cell) || !context || !context.roadmapTransfers) return false; // NEW
        const before = allValueAttrSnapshot(change.previous), after = allValueAttrSnapshot(change.value || change.cell.value), move = context.roadmapTransfers.get(before.roadmap_source_object_id); // NEW
        return !!move && changedAttributeNames(change).every(key => key === 'roadmap_source_board_id') && before.roadmap_source_board_id === move.before && after.roadmap_source_board_id === move.after; // NEW
    } // NEW

    /** Navigation cleanup permits only removal of IDs deleted by this same authorized edit. */ // NEW
    function roadmapCleanupAllowed(change, context) { // NEW
        if (!change || !change.constructor || change.constructor.name !== 'mxValueChange' || !context || !context.roadmapDeletedIds || !context.roadmapDeletedIds.size) return false; // NEW
        const before = allValueAttrSnapshot(change.previous), after = allValueAttrSnapshot(change.value || change.cell.value); // NEW
        const removed = context.roadmapDeletedIds; // NEW
        function onlyDeletedIds(oldIds, newIds) { return Array.isArray(oldIds) && Array.isArray(newIds) && newIds.every(id => oldIds.includes(id)) && oldIds.every(id => newIds.includes(id) || removed.has(String(id)) || removed.has(String(cellStableId(change.cell)))); } // CHANGE: the deleted endpoint can also drop its own reciprocal links.
        return changedAttributeNames(change).every(function (key) { // NEW
            if (key === 'linkedTo') return onlyDeletedIds((before[key] || '').split(',').filter(Boolean), (after[key] || '').split(',').filter(Boolean)); // NEW
            if (key === 'roadmap_task_ids_json') return onlyDeletedIds(parseJson(before[key], []), parseJson(after[key], [])); // NEW
            if (key === 'roadmap_source_object_id' || key === 'roadmap_source_board_id') return !after[key] && removed.has(before.roadmap_source_object_id); // NEW
            return false; // NEW
        }); // NEW
    } // NEW

    /** A membership manager may add a reciprocal board link to a role, without editing its profile. */ // NEW
    function roadmapMembershipLinkAllowed(change) { // NEW
        if (!change || !change.constructor || change.constructor.name !== 'mxValueChange' || !isRoleCard(change.cell)) return false; // NEW
        if (!changedAttributeNames(change).every(key => key === 'linkedTo')) return false; // NEW
        const before = allValueAttrSnapshot(change.previous), after = allValueAttrSnapshot(change.value || change.cell.value); // NEW
        const oldIds = (before.linkedTo || '').split(',').filter(Boolean), newIds = (after.linkedTo || '').split(',').filter(Boolean); // NEW
        if (!oldIds.every(id => newIds.includes(id))) return false; // NEW
        return newIds.filter(id => !oldIds.includes(id)).every(function (id) { // NEW
            const board = model.getCell(id); // NEW
            return isTaskBoard(board) && canManageAccess(board) && hasLink(board, String(cellStableId(change.cell))); // NEW
        }); // NEW
    } // NEW

    /** Authorize only exact controller-generated presentation changes from a permitted garden-budget operation. */ // NEW
    function plantCircleBudgetChangeAllowed(change, context) { // NEW
        const limits = graph.__trellisPlantingGroup && graph.__trellisPlantingGroup.circleLimits; // NEW
        const record = limits && limits.getDerivedChange(change); // NEW
        if (!record || !record.garden || !record.group || !record.triggers.length) return false; // NEW
        const sourceAllowed = record.triggers.some(trigger => { // NEW
            if (limits.getDerivedChange(trigger)) return false; // NEW: derived changes never authorize each other.
            const cell = cellFromChange(trigger), name = trigger.constructor && trigger.constructor.name; // NEW
            if (!cell) return false; // NEW
            if (cell === record.garden && changedAttributeNames(trigger).some(key => key === 'plant_circle_max_per_planting' || key === 'plant_circle_max_total')) return canConfigurePlantCircleLimits(cell) && changeAllowed(trigger, context); // NEW
            const planting = nearestPlanting(cell) || (isTilerGroup(previousParentOfChange(trigger)) ? previousParentOfChange(trigger) : null); // NEW
            if (!planting || nearestGardenModule(planting) !== record.garden) return false; // NEW
            const changesLayout = name === 'mxGeometryChange' || name === 'mxChildChange' || changedAttributeNames(trigger).some(key => /^(spacing_|plant_count|plant_circle_detail_mode$|disabled_|layout_)/.test(key)); // NEW
            return changesLayout && changeAllowed(trigger, context); // NEW
        }); // NEW
        if (!sourceAllowed) return false; // NEW
        const cell = cellFromChange(change), name = change.constructor && change.constructor.name; // NEW
        if (cell === record.group) { // NEW
            const allowed = new Set(['lod_collapsed', 'lod_layout_snapshot_v1', 'lod_layout_snapshot_at', 'plant_count', 'plant_count_capacity', 'plant_count_actual', 'planting_expected_yield_kg']); // NEW
            return (name === 'mxValueChange' || name === 'mxCellAttributeChange') && changedAttributeNames(change).every(key => allowed.has(key)); // NEW
        } // NEW
        if (!isGeneratedPlantTile(cell) && !isPlantingSummary(cell)) return false; // NEW
        const parents = [parentOf(cell), name === 'mxChildChange' ? change.parent : null, name === 'mxChildChange' ? change.previous : null].filter(Boolean); // NEW
        return parents.length > 0 && parents.every(parent => parent === record.group) && ['mxChildChange', 'mxValueChange', 'mxStyleChange', 'mxGeometryChange'].includes(name); // NEW
    } // NEW

    /** Resolve garden identity from the model, independently of planting-controller permission claims. */ // NEW
    function nearestGardenModule(cell) { // NEW
        for (let current = cell; current; current = parentOf(current)) if (isGardenModule(current)) return current; // NEW
        return null; // NEW
    } // NEW

    /** Inspect both native attribute edits and whole-value replacements before broad owner/admin exceptions. */ // CHANGE
    function commentChangeAllowed(change) { // CHANGE
        const key = 'trellis_comments_json', name = change && change.constructor && change.constructor.name; // CHANGE
        if (!['mxValueChange', 'mxCellAttributeChange'].includes(name) || !changedAttributeNames(change).includes(key)) return true; // CHANGE
        const cell = cellFromChange(change), core = window.TrellisDetailsCore, user = publicUser(currentUser()); // CHANGE
        const before = name === 'mxCellAttributeChange' ? change.previous || '' : change.previous && change.previous.getAttribute ? change.previous.getAttribute(key) || '' : ''; // CHANGE
        const after = cell && cell.value && cell.value.getAttribute ? cell.value.getAttribute(key) || '' : ''; // CHANGE
        if (before === after) return true; // CHANGE: native metadata commands may include unchanged attributes.
        const owner = nearestOwnedAncestor(cell); // CHANGE
        return !!(core && core.commentsChangeAllowed(before, after, { enabled: isEnabled(), user, canReport: canReportObservation(cell), editable: canEditCell(cell) && (!graph.isEnabled || graph.isEnabled()) && (!graph.isCellLocked || !graph.isCellLocked(cell)), ownerUserId: owner && owner.ownerUserId || '' }, nowMs())); // CHANGE
    } // CHANGE

    function changeAllowed(change, context) {
        for (let cell = cellFromChange(change); cell; cell = parentOf(cell)) if (graph.__trellisReferenceUnavailable?.[permissionCellKey(cell)]) return false; // CHANGE: enforce the same page-qualified boundary before any permission shortcut.
        const referencePermission = graph.__trellisReferences?.changeAllowed(change, context); // NEW
        if (referencePermission === false) return false; // NEW: apply before administrator shortcuts.
        const namingAttrs = changedAttributeNames(change);
        if (['mxValueChange', 'mxCellAttributeChange'].includes(change?.constructor?.name) && namingAttrs.length === 1 && namingAttrs[0] === 'trellis_comments_json' && canReportObservation(cellFromChange(change)) && commentChangeAllowed(change)) return true; // NEW: permit only validated single observation posts without general edit authority.
        const licenseRemoval = change?.constructor?.name === 'mxChildChange' && change.child?.getAttribute?.('trellis_project_license_json') != null && !currentParentOfChange(change); // NEW
        if ((namingAttrs.includes('trellis_project_license_json') || licenseRemoval) && !isAdmin()) return false; // NEW: general ownership exceptions cannot change project use.
        const catalogRemoval = change?.constructor?.name === 'mxChildChange' && change.child?.getAttribute?.('trellis_project_city_catalog_json') != null && !currentParentOfChange(change); // NEW
        if ((namingAttrs.includes('trellis_project_city_catalog_json') || catalogRemoval) && !isAdmin()) return false; // NEW: garden ownership cannot authorize shared city catalog changes.
        const locationRemoval = change?.constructor?.name === 'mxChildChange' && change.child?.getAttribute?.('trellis_project_location_json') != null && !currentParentOfChange(change); // NEW
        if ((changedAttributeNames(change).includes('trellis_project_location_json') || locationRemoval) && !isAdmin()) return false; // NEW // NEW
        const namedRemoval = change?.constructor?.name === 'mxChildChange' && change.child?.getAttribute?.('trellis_project_name') != null && !currentParentOfChange(change); // NEW
        if ((namingAttrs.includes('trellis_project_name') || namedRemoval) && !isAdmin()) return false; // NEW: ownership and field exceptions cannot rename the project.
        if (!commentChangeAllowed(change)) return false; // CHANGE: authorship and retention apply even to admins and combined metadata edits.
        if (change && change.__trellisUsersActorStamp) return true;
        if (graph.__trellisFieldMetadataChange && change?.constructor?.name === 'mxValueChange') { // NEW: validated field commands may update only their protocol metadata and existing task fields.
            const allowed = new Set(['trellis_field_object_id', 'trellis_field_versions_json', 'trellis_field_acknowledgments_json', 'workflow_state', 'completed', 'card_note', 'trellis_material_usage_json']); // CHANGE: mobile updates use the established Task Manager workflow field.
            const current = change.cell?.value, previous = change.previous; // NEW
            if (current?.nodeType === 1 && previous?.nodeType === 1) { // NEW
                const names = new Set([...Array.from(current.attributes).map(a => a.name), ...Array.from(previous.attributes).map(a => a.name)]); // NEW
                if ([...names].every(name => current.getAttribute(name) === previous.getAttribute(name) || allowed.has(name))) return true; // NEW
            } // NEW
        } // NEW
        const name = change && change.constructor && change.constructor.name;
        const cell = cellFromChange(change);
        if (!name || !cell) return true;
        if (roadmapTransferAllowed(change, context) || roadmapCleanupAllowed(change, context) || roadmapMembershipLinkAllowed(change)) return true; // NEW: exact metadata-only exceptions.
        if (roleUserLinkChanged(change)) return canManageTeamMembership(cell); // CHANGE
        const changedAttrs = (name === "mxCellAttributeChange" || name === "mxValueChange") ? changedAttributeNames(change) : [];
        const circlePolicyAttrs = changedAttrs.filter(attr => attr === 'plant_circle_max_per_planting' || attr === 'plant_circle_max_total'); // NEW
        const initializesCircleDefaults = context && context.createdGardens.has(cell) && circlePolicyAttrs.every(attr => getAttr(cell, attr) === (attr === 'plant_circle_max_per_planting' ? '200' : '1000')); // NEW: only factory defaults in the authorized creation edit qualify.
        if (circlePolicyAttrs.length && !canConfigurePlantCircleLimits(cell) && !initializesCircleDefaults) return false; // NEW: policy changes are protected at the model boundary.
        if (changedAttrs.indexOf(ATTR_OWNER) >= 0) { // CHANGE: first creator binding is validated again against the original shared policy.
            const prior = permissionTransaction?.before.cells[permissionFacts(cell).key]; // CHANGE
            return (!isProjectModule(cell) && !prior?.attributes[ATTR_OWNER] && getAttr(cell, ATTR_OWNER) === currentUserId) || canTransferOwnership(cell); // CHANGE
        } // CHANGE
        if (changedAttrs.some(function (attr) { return SCOPE_GRANT_ATTRS.has(attr); })) return canManageScopeGrants(cell);
        if ((name === "mxCellAttributeChange" || name === "mxValueChange") && PROTECTED_ATTRS.has(String(change.key || "")) && !canManageAccess(cell)) return false;
        if ((name === "mxCellAttributeChange" || name === "mxValueChange") && protectedAttrsChanged(change) && !canManageAccess(cell)) return false;
        if (plantCircleBudgetChangeAllowed(change, context)) return true; // NEW: unrelated changes still pass all ordinary permission checks.
        if (referencePermission === true) return true; // NEW: eligible gardeners may submit typed proposals without general module-edit access.
        // Native parent checks cannot see sibling plots. The complete transition
        // below still validates both placements, every link and protected fields.
        if (permissionTransaction && (isTaskCard(cell) || nearestPlanting(cell) || isGeneratedPlantTile(cell))) {
            const core = window.TrellisPermissionCore, key = permissionCellKey(cell), actor = currentUser()?.id;
            const { before, after } = permissionTransaction, policy = acceptedPermissionSnapshot(before);
            if (core.plotAccess(policy, actor, before, before.cells[key]) ||
                core.plotAccess(policy, actor, after, after.cells[key])) return true;
        }
        if ((name === "mxCellAttributeChange" || name === "mxValueChange") && isModuleCell(cell)) return canEditCell(cell);
        if (isPlantingSummaryLifecycleChange(change)) return !!(context && context.summaryGroups && context.summaryGroups.has(cell)); // NEW: fail closed, after all protected metadata checks.
        if (name === "mxChildChange") {
            const currentParent = currentParentOfChange(change);
            const previousParent = previousParentOfChange(change);
            if (!currentParent && !previousParent && isGeneratedPlantTile(cell)) return !!(context && context.allowGeneratedPlantTileChurn);
            if (currentParent && !previousParent && isTilerGroup(cell)) return canCreatePlanting(currentParent);
            if (currentParent && !previousParent && isGeneratedPlantTile(cell) && isCreatedPlantingInContext(currentParent, context)) return true;
            if (currentParent && previousParent && currentParent !== previousParent && isTaskCard(cell)) return canMoveTask(cell);
            if (currentParent && previousParent && currentParent === previousParent && isTaskCard(cell)) return canMoveTask(cell);
            if (currentParent && !canAddCell(currentParent)) return false;
            if (!currentParent && previousParent) return canDeleteFromPreviousParent(cell, previousParent);
            if (currentParent && previousParent && currentParent !== previousParent && !canDeleteFromPreviousParent(cell, previousParent)) return false;
            return !!currentParent;
        }
        if (name === "mxValueChange" && protectedAttrsChanged(change)) return canManageAccess(cell);
        if ((name === "mxCellAttributeChange" || name === "mxValueChange") && isTaskCard(cell)) {
            if (changedAttributeNames(change).some(function (attr) { return TASK_ASSIGNMENT_ATTRS.has(attr); })) return hasCapability(cell, CAP_MANAGE_SCOPE_CONTENT);
            if (changedAttributeNames(change).includes('trellis_material_plan_json')) return isProjectOwner();
            if (changedAttributeNames(change).includes('trellis_material_usage_json') &&
                changedAttributeNames(change).every(key => ['workflow_state','completed','trellis_material_usage_json','status','assigned_day','incomplete_day','manual_staged','scheduler_dates_locked'].includes(key))) return canMoveTask(cell);
            return isTaskDetailOnlyChange(change) ? canEditTaskDetails(cell) : hasCapability(cell, CAP_MANAGE_SCOPE_CONTENT);
        }
        if (isCreatedPlantingInitializationChange(change, context)) return true;
        if (isGeneratedPlantTileInitializationChange(change, context)) return true;
        if (name === "mxCellAttributeChange") {
            if (nearestPlanting(cell)) return canManagePlanting(cell);
            return hasCapability(cell, CAP_MANAGE_SCOPE_CONTENT);
        }
        if (name === "mxGeometryChange") return canMoveCell(cell);
        if (name === "mxStyleChange" || name === "mxValueChange" || name === "mxTerminalChange" || name === "mxCollapseChange" || name === "mxVisibleChange") {
            if (nearestPlanting(cell)) return canManagePlanting(cell);
            return canEditCell(cell);
        }
        return true;
    }

    function rejectEdit(edit, reason, context) {
        if (usersDebugEnabled()) { // CHANGE: bounded structural evidence excludes values, catalogs, credentials and user names.
            const traces = window.__trellisRejectedEdits || (window.__trellisRejectedEdits = []); // CHANGE
            traces.push({ at: Date.now(), reason, changes: (edit?.changes || []).slice(0, 16).map(change => ({ type: change.constructor?.name, id: String(cellStableId(cellFromChange(change))), fields: changedAttributeNames(change), kind: editContext?.kindOf(change) || 'manual', stack: change.__trellisOriginStack || '' })) }); if (traces.length > 32) traces.shift(); // CHANGE
        } // CHANGE
        logRejectedEdit(edit, reason);
        if (edit) { edit.__trellisUsersRejected = true; edit.__trellisUsersRejectedReason = reason || 'Change rejected by user permissions.'; edit.ignoreEdit = true; } // CHANGE: retain the failure for the factory; native file listeners must not dirty or autosave the rejected edit or its rollback notification.
        graph[REJECT_FLAG] = true;
        graph[INTERNAL_FLAG] = true;
        try {
            if (edit && typeof edit.undo === "function") edit.undo();
        } finally {
            graph[INTERNAL_FLAG] = false;
            graph[REJECT_FLAG] = false;
        }
        showRejectedEditPopover(reason || "Change rejected.", context);
        if (graph.refresh) graph.refresh();
    }

    /** Delegate only actual reference-field changes already accepted by the existing domain guard. */ // NEW
    function referencePermissionEffects(changes) { // NEW
        const reference = window.TrellisReferenceCore, guard = graph.__trellisReferences; if (!reference || !guard) return new Set(); // NEW
        const fields = new Set([reference.ATTR, reference.PROPOSALS, ...reference.CATALOGS, ...reference.GARDEN_DEFAULT_ATTRIBUTES]); // CHANGE
        return new Set(changes.filter(change => { const names = changedAttributeNames(change); return names.length && names.every(name => fields.has(name)) && guard.changeAllowed(change, {}) === true; }).map(change => permissionFacts(cellFromChange(change)).key)); // NEW
    } // NEW

    /** Native seed effects join this undo edit; accepted saves independently derive and validate them again. */ // NEW
    function prepareSeedEffects(edit, changes) { // NEW
        const core = window.TrellisSeedsCore; if (!core || graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring) return new Set(); // NEW
        if (!changes.some(change => { const cell = cellFromChange(change); return ['direct_sowing', 'seedling_starting'].includes(getAttr(cell, 'task_type_id')) || changedAttributeNames(change).includes(core.ATTR); })) return new Set(); // NEW: ordinary edits never scan task accounting.
        if (window.TrellisOwnerWorkspace) { window.TrellisOwnerWorkspace.deriveLocal(ui, edit); return new Set(); } // CHANGE: standalone effects join native undo; managed effects are derived privately by accepted coordination.
        const before = permissionSnapshotFor(changes, true), after = permissionSnapshotFor(changes, false), result = core.transition(before, after); // NEW
        for (const update of result.updates) { // NEW
            const cell = model.getCell(JSON.parse(update.key)[1]); // NEW
            if (!cell || !cell.value?.cloneNode) throw new Error('The seed garden is unavailable.'); // NEW
            const node = cell.value.cloneNode(true); node.setAttribute(core.ATTR, JSON.stringify(update.value)); // NEW
            const change = new mxValueChange(model, cell, node); change.execute(); edit.add(change); // NEW
        } // NEW
        return result.automatic; // NEW
    } // NEW

    /** Validate one native transaction against captured prior authority, then retain the existing stamping/undo mechanics. */ // NEW
    function inspectModelChange(_sender, evt) { // CHANGE
        if (graph[REJECT_FLAG] || (ui && (ui.openingFile || ui.__trellisDocumentResetDepth > 0)) || graphXmlLoading > 0) return; // CHANGE: native disposal clears identities without proposing a roster edit.
        const edit = evt?.getProperty?.('edit'); if (edit && (edit.undone || edit.redone)) return; // CHANGE
        const changes = edit?.changes || []; if (!changes.length) return; // CHANGE
        try { // CHANGE
            const seedEffects = prepareSeedEffects(edit, changes); // NEW
            operationFacts = new WeakMap(); // CHANGE: seed effects finish mutating before current facts become immutable.
            const pending = pendingPermissionChanges(changes), before = permissionSnapshotFor(pending, true); let after = permissionSnapshotFor(pending, false); // CHANGE
            if (!graph[INTERNAL_FLAG] && isEnabled() && !graph.__trellisSharingApplying && !graph.__trellisLocalViewChanging && !graph.__ccHistoryRestoring) {
                const count = changes.length;
                recordPlotMembership(edit, changes, after);
                if (changes.length !== count) { operationFacts = new WeakMap(); after = permissionSnapshotFor(pendingPermissionChanges(changes), false); }
            }
            permissionOperation = acceptedPermissionSnapshot(window.TrellisPermissionCore.snapshot({ store: after.store, cells: Object.values({ ...before.cells, ...after.cells }), provisionalUsers: after.provisionalUsers })); // CHANGE: native heuristics can inspect newly created and just-removed objects.
            const priorPolicy = acceptedPermissionSnapshot(before); permissionTransaction = { before, after }; // CHANGE
            if (!graph[INTERNAL_FLAG] && isEnabled()) { // CHANGE: internal commands skip native heuristics, never the shared validator.
                if (!isLoggedIn()) { rejectEdit(edit, 'Your Trellis identity needs project membership before editing.', { action: 'access' }); return; } // CHANGE
                const context = editPermissionContext(changes); // CHANGE
                for (let i = 0; i < changes.length; i++) if (!(seedEffects.size && cellFromChange(changes[i]) && seedEffects.has(permissionFacts(cellFromChange(changes[i])).key) && changedAttributeNames(changes[i]).length === 1 && changedAttributeNames(changes[i])[0] === 'trellis_seeds_json') && !changeAllowed(changes[i], context)) { logDeniedChange(changes[i], i); rejectEdit(edit, 'Change rejected by Trellis user permissions.', { cell: cellFromChange(changes[i]) }); return; } // CHANGE
            } // CHANGE
            if (!graph[INTERNAL_FLAG]) stampAcceptedActorMetadata(edit, changes); // CHANGE: include creator binding in the same validated, reversible transaction.
            operationFacts = new WeakMap(); after = permissionSnapshotFor(pendingPermissionChanges(changes), false); // CHANGE: stamping mutates values; retain original authority.
            const referenceEffects = referencePermissionEffects(pending); // CHANGE
            const result = window.TrellisPermissionCore.validateTransition(before, after, currentUser()?.id || '', nowMs(), { policy: priorPolicy, seedChangeAllowed: (old, next, names) => names.length === 1 && names[0] === 'trellis_seeds_json' && window.TrellisSeedsCore?.validate(window.TrellisSeedsCore.normalize(old.attributes.trellis_seeds_json), window.TrellisSeedsCore.normalize(next.attributes.trellis_seeds_json), window.TrellisSeedsCore.sowings(after.cells, next.key)), referenceChangeAllowed: (old, next, names) => { const core = window.TrellisReferenceCore; return referenceEffects.has(old.key) && names.every(name => [...core.GARDEN_DEFAULT_ATTRIBUTES, core.ATTR, core.PROPOSALS, ...core.CATALOGS].includes(name)); }, commentsChangeAllowed: (a, b, actor, at) => window.TrellisDetailsCore?.commentsChangeAllowed(a, b, actor, at) || false }); // CHANGE: validate the actual authenticated interactive or isolated worker actor.
            if (!result.allowed) { rejectEdit(edit, result.reason, { cell: cellFromChange(changes[0]) }); return; } // NEW
        } catch (_) { rejectEdit(edit, 'Invalid permission data.', { cell: cellFromChange(changes[0]) }); } finally { permissionOperation = null; permissionTransaction = null; operationFacts = null; } // CHANGE
    } // CHANGE

    function makeButton(label, onClick, variant, tooltip) { // CHANGE: explicit help describes permission and account consequences.
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (tooltip) button.title = tooltip; // CHANGE
        button.style.cssText = "padding:4px 8px;border:1px solid var(--trellis-control-border,#9CA3AF);border-radius:4px;background:var(--trellis-surface-base,#fff);cursor:pointer;font:12px Arial,sans-serif;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        applyUsersButtonStyle(button, variant || "neutral", { compact: true });
        button.addEventListener("click", function (evt) { if (evt) evt.stopPropagation(); onClick(evt); });
        return button;
    }

    function makeInput(type, placeholder) {
        const input = document.createElement("input");
        input.type = type;
        input.placeholder = placeholder || "";
        input.style.cssText = "box-sizing:border-box;width:100%;padding:4px 6px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:3px;font:12px Arial,sans-serif;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        return input;
    }

    function selectedCell() {
        return graph.getSelectionCell ? graph.getSelectionCell() : ((graph.getSelectionCells && graph.getSelectionCells()[0]) || null);
    }

    function activePeopleSearch() {
        return String(peopleSearchText || "").trim().toLowerCase();
    }

    function userMatchesPeopleSearch(user) {
        const query = activePeopleSearch();
        if (!query) return true;
        return String(user && user.name || "").toLowerCase().indexOf(query) >= 0 || normalizeEmail(user && user.email).indexOf(query) >= 0;
    }

    function inviteMatchesPeopleSearch(invite) { // CHANGE: search invitations by email.
        const query = activePeopleSearch();
        return !query || normalizeEmail(invite && invite.email).indexOf(query) >= 0;
    }

    function titleCaseScopeType(type) {
        return String(type || "cell").replace(/\b\w/g, function (letter) { return letter.toUpperCase(); });
    }

    function scopeSummaryForCell(cell) {
        if (!cell || cell === model.getRoot()) return null;
        const type = eligibleScopeType(cell) || "cell";
        return { id: cell.id || (cell.getId && cell.getId()) || "", type, label: cellLabel(cell) };
    }

    function selectedScopeSummaries() {
        const seen = new Set();
        const summaries = [];
        (selectedCells() || []).forEach(function (cell) {
            const summary = scopeSummaryForCell(cell);
            if (!summary || !summary.id || seen.has(summary.id)) return;
            seen.add(summary.id);
            summaries.push(summary);
        });
        return summaries;
    }

    function viewportSize() {
        const doc = document && document.documentElement;
        return {
            width: Math.max(320, Number(window && window.innerWidth) || (doc && doc.clientWidth) || 1024),
            height: Math.max(240, Number(window && window.innerHeight) || (doc && doc.clientHeight) || 768)
        };
    }

    function fixedPositionNearButton(width, height, gap) {
        const size = viewportSize();
        const rect = toolbarButton && typeof toolbarButton.getBoundingClientRect === "function" ? toolbarButton.getBoundingClientRect() : null;
        const margin = 8;
        const x = rect ? rect.right - width : size.width - width - margin;
        const y = rect ? rect.bottom + (gap || 4) : 36;
        return {
            left: Math.max(margin, Math.min(x, size.width - width - margin)),
            top: Math.max(margin, Math.min(y, size.height - Math.min(height, size.height - margin * 2) - margin))
        };
    }

    function positionPanelNearButton() {
        if (!panel) return;
        const width = 400;
        const height = Math.min(420, viewportSize().height - 16);
        const pos = fixedPositionNearButton(width, height, 4);
        panel.style.left = pos.left + "px";
        panel.style.top = pos.top + "px";
        panel.style.right = "auto";
        panel.style.width = width + "px";
        panel.style.maxHeight = "calc(100vh - " + Math.max(16, pos.top + 8) + "px)";
    }

    function showStatus(message) {
        inviteRevocationStatus = null; // NEW: other messages supersede the tracked revoke notice.
        if (statusNode) statusNode.textContent = String(message || "");
        else if (ui && typeof ui.alert === "function") ui.alert(String(message || ""));
    }

    function refreshInviteRevocationStatus() { // NEW: distinguish a saved revoke from one still in the draft.
        if (!inviteRevocationStatus || !statusNode) return; // NEW
        const { id, email, version, diagramId, saveError } = inviteRevocationStatus; // CHANGE
        const policy = diagramSharedPolicy(); // NEW
        const store = policy ? normalizeStore(policy.store) : readLocalStore(); // NEW
        const invite = store.invites.find(entry => entry.id === id); // NEW
        if (diagramId === policy?.diagramId && invite?.status === "revoked" && invitationVersion(invite) === version) { // NEW
            statusNode.textContent = "Invite revoked for " + email + "."; // NEW
        } else if (diagramId && diagramId === policy?.diagramId && invite?.status === "pending" &&
            invitationVersion(invite) === version && applyDraftRevocations(store).invites.find(entry => entry.id === id)?.status === "revoked") { // NEW
            statusNode.textContent = "Invite revoked locally. Awaiting save." + (saveError ? " " + saveError : ""); // CHANGE
        } else { // NEW
            statusNode.textContent = saveError || ""; // CHANGE: a failed save can roll back the local revoke.
        }
    }

    function clientPointFromEvent(evt) {
        const event = evt && typeof evt.getEvent === "function" ? evt.getEvent() : evt;
        const x = Number(event && event.clientX);
        const y = Number(event && event.clientY);
        return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    }

    function rememberGraphPointerPoint(evt) {
        const point = clientPointFromEvent(evt);
        if (point) lastGraphPointerPoint = point;
    }

    function fallbackRejectedEditPoint() {
        const size = viewportSize();
        return { x: Math.round(size.width / 2), y: Math.round(size.height / 2) };
    }

    function fixedPositionNearPoint(point, width, height, gap) {
        const size = viewportSize();
        const margin = 8;
        const anchor = point || fallbackRejectedEditPoint();
        const offset = gap || 12;
        let left = anchor.x + offset;
        let top = anchor.y + offset;
        if (left + width > size.width - margin) left = anchor.x - width - offset;
        if (top + height > size.height - margin) top = anchor.y - height - offset;
        return {
            left: Math.max(margin, Math.min(left, size.width - width - margin)),
            top: Math.max(margin, Math.min(top, size.height - height - margin))
        };
    }

    function clearRejectedEditDismissTimer() {
        if (rejectedEditDismissTimer && typeof clearTimeout === "function") clearTimeout(rejectedEditDismissTimer);
        rejectedEditDismissTimer = 0;
    }

    function closeRejectedEditPopover() {
        clearRejectedEditDismissTimer();
        if (typeof document !== "undefined" && rejectedEditKeyHandler && document.removeEventListener) document.removeEventListener("keydown", rejectedEditKeyHandler, true);
        if (typeof document !== "undefined" && rejectedEditOutsideHandler && document.removeEventListener) document.removeEventListener("mousedown", rejectedEditOutsideHandler, true);
        rejectedEditKeyHandler = null;
        rejectedEditOutsideHandler = null;
        rejectedEditDismissPaused = false;
        if (rejectedEditPopover && rejectedEditPopover.parentNode) rejectedEditPopover.parentNode.removeChild(rejectedEditPopover);
        rejectedEditPopover = null;
    }

    function scheduleRejectedEditDismiss() {
        clearRejectedEditDismissTimer();
        if (!rejectedEditPopover || rejectedEditDismissPaused || typeof setTimeout !== "function") return;
        rejectedEditDismissTimer = setTimeout(closeRejectedEditPopover, REJECTED_EDIT_POPOVER_MS);
    }

    function rejectedEditPopoverAction(context) {
        const source = context || {};
        if (!isLoggedIn()) return { label: "Project access", run: function () { showAccessUnavailable(); } }; // CHANGE
        const cell = source.cell || selectedCell();
        return cell && accessRequestScopeSummary(cell) ? { label: "Request Access", run: function () { openAccessRequestDialog(cell); } } : null;
    }

    function showRejectedEditPopover(reason, context) {
        const message = String(reason || "Change rejected.");
        if (typeof document === "undefined") { showStatus(message); return false; }
        const host = document.body || graph.container;
        if (!host || !host.appendChild) { showStatus(message); return false; }
        closeRejectedEditPopover();
        const width = 320;
        const height = 126;
        const pos = fixedPositionNearPoint(lastGraphPointerPoint, width, height, 12);
        const root = document.createElement("div");
        root.className = "trellis-users-rejected-edit-popover";
        root.setAttribute("role", "status");
        root.style.cssText = "position:fixed;left:" + pos.left + "px;top:" + pos.top + "px;z-index:" + USERS_UI_LAYER_Z + ";width:" + width + "px;max-width:calc(100vw - 16px);background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-red-border,#B91C1C);border-radius:4px;box-shadow:0 8px 24px rgba(0,0,0,.24);padding:10px 12px;box-sizing:border-box;font:12px Arial,sans-serif;color:var(--trellis-surface-ink,#1F2937);line-height:16px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        const title = document.createElement("div");
        title.textContent = "Change rejected";
        title.style.cssText = "font-weight:700;color:var(--trellis-red,#991B1B);margin-bottom:4px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        const detail = document.createElement("div");
        detail.textContent = message;
        detail.style.cssText = "color:var(--trellis-surface-ink,#374151);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        root.appendChild(title);
        root.appendChild(detail);
        const action = rejectedEditPopoverAction(context);
        if (action) {
            const actions = document.createElement("div");
            actions.style.cssText = "display:flex;justify-content:flex-end;margin-top:8px;";
            const button = makeButton(action.label, function () { closeRejectedEditPopover(); action.run(); }, "open", 'Resolve the rejected edit: ' + action.label); // CHANGE: explicit action tooltip.
            button.className = (button.className || "") + (action.label === "Request Access" ? " trellis-users-rejected-edit-request-access-button" : " trellis-users-rejected-edit-login-button");
            actions.appendChild(button);
            root.appendChild(actions);
        }
        root.addEventListener("mouseenter", function () { rejectedEditDismissPaused = true; clearRejectedEditDismissTimer(); });
        root.addEventListener("mouseleave", function () { rejectedEditDismissPaused = false; scheduleRejectedEditDismiss(); });
        root.addEventListener("focusin", function () { rejectedEditDismissPaused = true; clearRejectedEditDismissTimer(); });
        root.addEventListener("focusout", function () {
            setTimeout(function () {
                if (rejectedEditPopover === root && (!document.activeElement || !root.contains(document.activeElement))) {
                    rejectedEditDismissPaused = false;
                    scheduleRejectedEditDismiss();
                }
            }, 0);
        });
        root.addEventListener("mousedown", function (evt) { if (evt) evt.stopPropagation(); });
        rejectedEditKeyHandler = function (evt) { if (evt && evt.key === "Escape") closeRejectedEditPopover(); };
        rejectedEditOutsideHandler = function (evt) { if (rejectedEditPopover && evt && !rejectedEditPopover.contains(evt.target)) closeRejectedEditPopover(); };
        document.addEventListener("keydown", rejectedEditKeyHandler, true);
        document.addEventListener("mousedown", rejectedEditOutsideHandler, true);
        host.appendChild(root);
        rejectedEditPopover = root;
        scheduleRejectedEditDismiss();
        return true;
    }

    /** CHANGE: save once and share the same invitation through the common delivery panel. */
    function openInviteDelivery(result) { // NEW
        if (!result || !result.ok || !result.invite) return { ok: false, reason: "Create or renew an invitation before delivering it." }; // NEW
        const shell = makeAccessDialogShell("Deliver garden invitation", 560); // NEW
        if (!shell || !document.body) return { ok: false, reason: "Invitation saved. Delivery UI is unavailable; use Resend in People & Access to try again." }; // NEW
        shell.box.dataset.quickstartSurface = "share"; shell.box.dataset.quickstartSession = "delivery"; // NEW
        shell.overlay.classList.add("trellis-invite-delivery-dialog"); // NEW
        shell.box.style.maxHeight = "calc(100vh - 96px)"; // NEW
        shell.box.style.overflow = "auto"; // NEW
        ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "click", "dblclick", "keypress", "keyup"].forEach(function (type) { // NEW
            shell.overlay.addEventListener(type, function (evt) { evt.stopPropagation(); }); // NEW: preserve native controls and text selection.
        }); // NEW
        shell.overlay.addEventListener("keydown", function (evt) { // NEW
            evt.stopPropagation(); // NEW: copy shortcuts must not reach the editor.
            if (evt.key === "Escape") closeAccessDialog(shell.overlay); // NEW
        }); // NEW
        const note = document.createElement("p"); // NEW
        note.textContent = "Closing this dialog keeps the invitation pending."; // CHANGE
        shell.box.appendChild(note); // NEW
        const host = document.createElement('section'), status = document.createElement('p');
        const retry = makeButton('Retry preparation', prepare, 'open');
        const done = makeButton('Done', () => closeAccessDialog(shell.overlay), 'close', 'Keep the invitation pending and close this view.');
        done.setAttribute('data-trellis-quickstart', 'mode-close');
        shell.box.append(host, status, retry, done);
        document.body.appendChild(shell.overlay);
        const scope = window.TrellisConnections?.watchIdentity(shell.overlay, () => closeAccessDialog(shell.overlay));
        shell.overlay.__trellisOnClose = () => scope?.dispose();
        setTimeout(() => { if (shell.overlay.isConnected && !shell.box.contains(document.activeElement)) done.focus(); }, 0);
        void prepare();
        return { ok: true };

        async function prepare() {
            const sharing = window.Trellis?.sharing;
            retry.hidden = true;
            status.setAttribute('role', 'status');
            status.textContent = 'Preparing invitation…';
            try {
                if (!sharing?.prepareInvite || sharing.getInfo?.()?.capabilities?.peerProposals === false)
                    throw Error('Project sharing is unavailable. The invitation has not been sent.');
                const value = await sharing.prepareInvite(result, { onProgress: stage => { status.textContent = stage + '…'; } });
                if (!shell.overlay.isConnected) return;
                if (!value?.link) throw Error('The invitation link could not be prepared.');
                status.textContent = '';
                status.removeAttribute('role');
                window.TrellisInvitations.showLink(value, host, () => sharing.validateInvite?.(result));
            } catch (error) {
                status.textContent = error.message;
                retry.hidden = false;
            }
        }
    }

    function currentFileEditable() {
        const file = ui && typeof ui.getCurrentFile === "function" ? ui.getCurrentFile() : null;
        return !file || typeof file.isEditable !== "function" || file.isEditable();
    }

    /** Native load/index callbacks may request editing again while identity verification is pending. */ // CHANGE
    function installGraphAuthGuard() { // CHANGE
        if (typeof graph.setEnabled !== 'function') return; // CHANGE
        const setEnabled = graph.setEnabled; // CHANGE
        graph.setEnabled = function (enabled) { return setEnabled.call(this, enabled && !graphAuthBlocked); }; // CHANGE: only the access gate can release its block.
    } // CHANGE

    function setGraphAuthBlocked(blocked) {
        graphAuthBlocked = !!blocked;
        const enabled = !graphAuthBlocked && currentFileEditable();
        if (graph && typeof graph.setEnabled === "function") graph.setEnabled(enabled);
        else if (ui && typeof ui.setGraphEnabled === "function") ui.setGraphEnabled(enabled);
    }

    function closeAuthOverlay(restoreGraph) {
        const hadOverlay = !!authOverlay;
        authOverlayCleanup?.(); authOverlayCleanup = null; // NEW
        if (authOverlay && authOverlay.parentNode) authOverlay.parentNode.removeChild(authOverlay);
        authOverlay = null;
        if (restoreGraph !== false && (hadOverlay || graphAuthBlocked)) setGraphAuthBlocked(false);
    }

    function closeCurrentDiagramFromAuth() { // CHANGE
        closeAuthOverlay(true); clearSession(); closeAuthOverlay(true); // CHANGE
        if (ui && typeof ui.fileLoaded === 'function') ui.fileLoaded(null); // CHANGE
        window.TrellisGardenHome?.showProjects(ui); // CHANGE
    } // CHANGE

    /** Present the classified access state without mistaking an unfinished check for denial. */ // NEW
    function showAccessUnavailable(options) { // CHANGE
        if (!isEnabled() || isLoggedIn() || typeof document === 'undefined') return { ok: false }; // CHANGE
        const checking = projectAccessState === 'checking', failed = projectAccessState === 'error'; // NEW
        if (checking && ui.__trellisOpenOperation && !ui.__trellisOpenOperation.handedOff) { closeAuthOverlay(false); return { ok: true }; } // NEW: the garden loader owns pending presentation.
        const state = checking ? 'checking' : failed ? 'error' : 'unavailable'; // NEW
        if (authOverlay?.parentNode && authOverlay.dataset.accessState === state && !options?.message) return { ok: true }; // CHANGE
        closeAuthOverlay(false); // NEW: replace a previous classification without enabling the editor.
        const host = document.body; if (!host) return { ok: false }; // CHANGE
        authOverlay = document.createElement('div'); authOverlay.className = 'trellis-users-access-overlay trellis-users-access-' + state + ' trellis-surfaces'; authOverlay.dataset.accessState = state; // CHANGE
        authOverlay.style.cssText = 'position:fixed;inset:0;z-index:' + AUTH_OVERLAY_Z + ';background:var(--trellis-surface-base,#fff);display:flex;align-items:center;justify-content:center;padding:24px;'; // CHANGE
        const card = document.createElement('div'), title = document.createElement('h2'), message = document.createElement('p'); // CHANGE
        card.tabIndex = -1; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); title.id = 'trellis-project-access-heading'; card.setAttribute('aria-labelledby', title.id); // NEW
        title.textContent = checking ? 'Checking project access…' : failed ? 'Couldn’t verify project access' : 'Project access unavailable'; // CHANGE
        message.textContent = options?.message || (checking ? 'Please wait while Trellis checks your project membership.' : failed ? projectAccessError : 'This Trellis identity does not have active membership in this project.'); message.setAttribute('role', 'status'); // CHANGE
        card.append(title, message); // CHANGE
        if (failed) card.appendChild(makeButton('Retry', () => { void restorePortableLogin(); }, 'open')); // NEW: retries share the active attempt and retain this loaded file.
        if (!checking && !failed) { // NEW
            card.appendChild(makeButton('Return Home', closeCurrentDiagramFromAuth, 'close')); // CHANGE
            card.appendChild(makeButton('Join a garden project', function () { closeAuthOverlay(false); window.TrellisGardenHome?.showProjects(ui, { focus: 'join' }); }, 'open')); // CHANGE: the join guide replaces the notice while editing stays blocked.
        } // NEW
        if (!checking) card.appendChild(makeButton('Return to login', () => { void returnToLoginFromAccess(card, message); }, 'close')); // NEW
        authOverlay.appendChild(card); host.appendChild(authOverlay); setGraphAuthBlocked(true); // CHANGE
        if (!checking) window.TrellisLoading?.requireInput(authOverlay, 'project-access'); // NEW
        const surface = authOverlay, focus = () => (card.querySelector('button:not(:disabled)') || card).focus({ preventScroll: true }); // NEW
        const keydown = event => { // NEW: editor shortcuts and tab navigation cannot escape the visible access screen.
            if (authOverlay !== surface) return; // NEW
            if (event.key === 'Tab') { // NEW
                const controls = Array.from(card.querySelectorAll('button:not(:disabled)')), index = controls.indexOf(document.activeElement); // NEW
                const next = index < 0 ? event.shiftKey ? controls.length - 1 : 0 : (index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length; // NEW
                event.preventDefault(); (controls[next] || card).focus(); // NEW
            } else if (!surface.contains(event.target) || event.key === 'Escape') event.preventDefault(); // NEW
            event.stopImmediatePropagation(); // NEW
        }; // NEW
        const focusin = event => { if (authOverlay === surface && !surface.contains(event.target)) focus(); }; // NEW
        document.addEventListener('keydown', keydown, true); document.addEventListener('focusin', focusin, true); // NEW
        authOverlayCleanup = () => { document.removeEventListener('keydown', keydown, true); document.removeEventListener('focusin', focusin, true); }; focus(); // NEW
        return { ok: true }; // CHANGE
    } // CHANGE

    /** Voluntary logout retains the native multi-window Save / Discard / Cancel handshake. */ // NEW
    async function returnToLoginFromAccess(card, message) { // NEW
        const surface = authOverlay; if (!surface || card.dataset.loggingOut === 'true') return; // NEW
        card.dataset.loggingOut = 'true'; card.querySelectorAll('button').forEach(button => { button.disabled = true; }); // NEW
        try { // NEW
            if (!window.trellisIdentity?.lock) throw new Error('The login service is unavailable. Try again.'); // NEW
            const result = await window.trellisIdentity.lock(); // NEW
            if (authOverlay === surface && result?.ok === true) closeAuthOverlay(false); // NEW: native status events own document closure and the login screen.
        } catch (error) { if (authOverlay === surface) message.textContent = error?.message || 'Could not return to login. Try again.'; } // NEW
        finally { if (authOverlay === surface) { delete card.dataset.loggingOut; card.querySelectorAll('button').forEach(button => { button.disabled = false; }); card.querySelector('button')?.focus(); } } // NEW
    } // NEW

    function toolbarHost() {
        return ui && (ui.toolbarContainer || ui.menubarContainer || ui.container) || (graph.container && (graph.container.parentNode || graph.container));
    }

    function toolbarLabel() {
        const user = currentUser();
        if (user) return user.name; // CHANGE
        return "Account"; // CHANGE
    }

    function updateToolbarButton() {
        if (!toolbarButton) return;
        const panelActive = !!(panel && panel.style.display !== "none"); // CHANGE: user button is active only while the main People & Access panel is visible
        toolbarButton.textContent = toolbarLabel(); window.TrellisMemberHub?.bindAccount(ui, toolbarButton); // CHANGE
        toolbarButton.title = window.trellisMemberHub ? "Open Member hub" : currentUser() ? "People & Access account" : "Project access unavailable"; // CHANGE
        applyUsersButtonStyle(toolbarButton, "open", { compact: true, active: panelActive }); // CHANGE: reuse the shared light-blue active open-button style
        toolbarButton.setAttribute("aria-pressed", panelActive ? "true" : "false"); // CHANGE: expose the active panel state to assistive tech
    }

    function installToolbarButton() {
        if (toolbarButton || typeof document === "undefined") return;
        const host = toolbarHost();
        if (!host) return;
        toolbarButton = document.createElement("button");
        toolbarButton.type = "button";
        toolbarButton.className = "geButton trellis-users-login-button";
        toolbarButton.style.cssText = "margin:2px 4px;padding:3px 8px;cursor:pointer;";
        applyUsersButtonStyle(toolbarButton, "open", { compact: true });
        toolbarButton.addEventListener("click", function (evt) {
            if (evt) evt.stopPropagation();
            if (window.trellisMemberHub && window.TrellisMemberHub) { window.TrellisMemberHub.open(ui, { anchor: toolbarButton }); return; } // NEW
            if (isLoggedIn()) togglePanel();
            else showAccessUnavailable(); // CHANGE
        });
        const historyButton = host.querySelector && host.querySelector(".trellis-changemap-history-button");
        if (historyButton && historyButton.parentNode === host) host.insertBefore(toolbarButton, historyButton);
        else host.appendChild(toolbarButton);
        // CHANGE: the storage readout owns its menu-row placement independently of account/plugin load order.
        updateToolbarButton();
    }

    function applyAuthGateIfNeeded(message) { // CHANGE
        if (!isEnabled() || isLoggedIn() || !ui.getCurrentFile?.()) { closeAuthOverlay(true); return false; } // CHANGE
        setGraphAuthBlocked(true); showAccessUnavailable({ message }); // CHANGE
        return true; // CHANGE
    } // CHANGE

    /** A repeated diagram ID in a different file or model is a different document lifecycle. */ // NEW
    function matchesAccessDocument(value) { // NEW
        return !!value && value.file === ui.getCurrentFile?.() && value.root === model.getRoot() && value.diagramKey === getDiagramLoginKey(false); // NEW
    } // NEW

    /** Settle captured waiters before a replacement attempt can take ownership. */ // NEW
    function settleAccessAttempt(attempt, result) { // NEW
        if (!attempt || accessAttempt !== attempt) return; // NEW
        void attempt.loading?.finish(); // NEW
        if (graphOpenedDocument === attempt.document) graphOpenedDocument = null; // NEW: a completed direct XML load cannot consume a future independent fileLoaded event.
        accessAttempt = null; clearTimeout(attempt.timer); attempt.resolve(result); // NEW
    } // NEW

    /** Retire the old document's proof without publishing a false denial. */ // NEW
    function resetAccessDocument() { // NEW
        window.traceAccess?.('reset',{root:accessDocument?.root===model.getRoot(),file:accessDocument?.file===ui.getCurrentFile?.(),key:accessDocument?.diagramKey===getDiagramLoginKey(false),calls:new Error().stack.split('\n').slice(1,9).map(line=>line.match(/at ([\w.]+) /)?.[1]||'-')}); // NEW
        identityJoinProof = null; // CHANGE: a proof cannot cross a native document lifecycle, even with the same diagram ID.
        membershipRequest++; settleAccessAttempt(accessAttempt, { ok: false, reason: 'The identity or project changed.' }); // NEW
        membershipSession = null; pendingIdentityJoin = null; currentUserId = ''; // NEW
        accessDocument = { file: ui.getCurrentFile?.(), root: model.getRoot(), diagramKey: getDiagramLoginKey(false), generation: ++accessGeneration }; // NEW
        projectAccessState = 'idle'; projectAccessError = ''; // NEW
    } // NEW

    /** Only the current attempt may publish failure; timeouts also invalidate late IPC replies. */ // NEW
    function failAccessAttempt(attempt, reason) { // NEW
        if (accessAttempt !== attempt) return; // NEW
        if (attempt.request !== membershipRequest || accessDocument !== attempt.document || !matchesAccessDocument(attempt.document)) { settleAccessAttempt(attempt, { ok: false, reason: 'The identity or project changed.' }); return; } // NEW
        membershipRequest++; membershipSession = null; pendingIdentityJoin = null; currentUserId = ''; // NEW
        projectAccessState = 'error'; projectAccessError = reason; // NEW
        refreshPanel(); updateToolbarButton(); applyAuthGateIfNeeded(); // NEW
        settleAccessAttempt(attempt, { ok: false, reason }); // NEW
        // A transport failure blocks editing but is not an account switch: synchronization must retain unsaved work for Retry or voluntary logout. // NEW
    } // NEW

    /** Share only in-flight reads; subsequent explicit calls still verify current accepted membership. */ // CHANGE
    function restorePortableLogin() { // CHANGE
        if (!matchesAccessDocument(accessDocument)) resetAccessDocument(); // NEW
        if (accessAttempt && accessAttempt.document === accessDocument && accessAttempt.request === membershipRequest) return accessAttempt.promise; // NEW
        settleAccessAttempt(accessAttempt, { ok: false, reason: 'The identity or project changed.' }); // NEW
        if (!isEnabled() || !ui.getCurrentFile?.()) { projectAccessState = 'idle'; applyAuthGateIfNeeded(); loginRestoration = Promise.resolve({ ok: false }); return loginRestoration; } // CHANGE
        const attempt = { request: ++membershipRequest, document: accessDocument, timer: null, resolve: null, promise: null }; // NEW
        attempt.loading = window.TrellisLoading?.begin('project-access'); // NEW
        attempt.promise = new Promise(resolve => { attempt.resolve = resolve; }); accessAttempt = attempt; loginRestoration = attempt.promise; // NEW
        projectAccessState = 'checking'; projectAccessError = ''; applyAuthGateIfNeeded(); // NEW: preserve an already verified actor during an explicit synchronization recheck.
        attempt.timer = setTimeout(() => failAccessAttempt(attempt, 'The project access check did not respond within 15 seconds. Retry or return to login.'), 15000); // NEW
        const receive = session => { // NEW
            if (accessAttempt !== attempt) return; // NEW
            if (attempt.request !== membershipRequest || accessDocument !== attempt.document || !matchesAccessDocument(attempt.document)) { settleAccessAttempt(attempt, { ok: false, reason: 'The identity or project changed.' }); return; } // NEW
            applyIdentitySession(session); // CHANGE
        }; // NEW
        try { // NEW: synchronous bridge failures use the same recovery as rejected IPC requests.
            if (!window.trellisIdentity?.getSession) throw new Error('The identity service is unavailable.'); // NEW
            const read = () => { // NEW
                if (accessAttempt !== attempt) return; // NEW
                return Promise.resolve(window.trellisIdentity.getSession()).then(receive, () => failAccessAttempt(attempt, 'Trellis could not read your authenticated identity. Retry or return to login.')).catch(() => failAccessAttempt(attempt, 'Trellis could not verify project membership. Retry or return to login.')); // CHANGE
            }; // NEW
            if (attempt.loading) attempt.loading.ready.then(read).catch(() => failAccessAttempt(attempt, 'The identity service is unavailable. Retry or return to login.')); else read(); // NEW
        } catch (_) { failAccessAttempt(attempt, 'The identity service is unavailable. Retry or return to login.'); } // NEW
        return attempt.promise; // NEW
    } // CHANGE

    /** Resolve membership only from a native identity event or authenticated session read. */ // CHANGE
    function applyIdentitySession(session) { // CHANGE
        if (identityJoinProof && (!session || identityJoinProof.identityId !== session.identityId || identityJoinProof.generation !== session.generation)) identityJoinProof = null; // CHANGE: matching native updates preserve proof; identity changes cancel it permanently.
        membershipRequest++; // CHANGE
        const attempt = accessAttempt; // NEW: a native identity event supersedes the outstanding IPC read.
        const previous = membershipSession; // CHANGE
        window.traceAccess?.('resolve',{previous:previous?.generation,generation:session?.generation,same:previous?.identityId===session?.identityId}); // NEW
        if (!session || previous && (previous.identityId !== session.identityId || previous.generation !== session.generation)) pendingIdentityJoin = null; // CHANGE
        membershipSession = session ? { identityId: session.identityId, generation: session.generation, diagramKey: getDiagramLoginKey(false) } : null; // CHANGE
        const matches = session ? readStore().users.filter(user => user.portableIdentityId === session.identityId) : []; // CHANGE
        currentUserId = matches.length === 1 && !matches[0].disabled ? matches[0].id : pendingIdentityJoin && session && pendingIdentityJoin.identityId === session.identityId && pendingIdentityJoin.generation === session.generation ? pendingIdentityJoin.user.id : ''; // CHANGE
        projectAccessState = currentUser() ? 'granted' : session ? 'denied' : 'error'; projectAccessError = session ? '' : 'No authenticated Trellis session is available. Retry or return to login.'; // NEW
        const result = currentUser() ? { ok: true, user: publicUser(currentUser()) } : { ok: false, reason: projectAccessError || 'This Trellis identity does not have active project membership.' }; // CHANGE
        finalizePublicAuthMutation('', !!authOverlay && isLoggedIn()); applyAuthGateIfNeeded(); // CHANGE
        settleAccessAttempt(attempt, result); return result; // NEW: publish the access surface before readiness resolves.
    } // CHANGE

    /** Clear document membership; the application identity owns login and logout. */ // CHANGE
    function clearSession() { // CHANGE
        identityJoinProof = null; // CHANGE: later matching native events cannot revive an explicitly canceled guide operation.
        membershipRequest++; membershipSession = null; pendingIdentityJoin = null; currentUserId = ''; // CHANGE
        settleAccessAttempt(accessAttempt, { ok: false, reason: 'The identity or project changed.' }); projectAccessState = 'denied'; projectAccessError = ''; // NEW
        loginRestoration = Promise.resolve({ ok: false, reason: 'The identity or project changed.' }); // NEW: later readiness callers cannot observe the previous successful classification.
        refreshPanel(); updateToolbarButton(); applyAuthGateIfNeeded(); // CHANGE
        if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisUsersSessionChanged')); // CHANGE
    } // CHANGE

    function handleDiagramOpened(source = 'file') { // CHANGE
        if (inviteRevocationStatus) showStatus(''); // CHANGE
        if (matchesAccessDocument(accessDocument) && (source === 'startup' || source !== 'file' && accessAttempt || source === 'file' && graphOpenedDocument === accessDocument)) { // NEW: only the matching graph callback can consume fileLoaded; a new file event otherwise starts a new lifecycle.
            if (source === 'file') { // NEW
                graphOpenedDocument = null; const opened = accessDocument; // NEW
                Promise.resolve().then(() => { if (accessDocument === opened && matchesAccessDocument(opened) && !currentUser() && window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisUsersSessionChanged')); }); // NEW: native file listeners retire the old shared view before publishing its pending actor.
            } // NEW
            applyAuthGateIfNeeded(); // NEW: native fileLoaded enables the graph after decoding; a shared pending check must block it again.
            return loginRestoration; // NEW
        } // NEW
        resetAccessDocument(); graphOpenedDocument = source === 'graph' ? accessDocument : null; // CHANGE
        const restoration = restorePortableLogin(); refreshPanel(); updateToolbarButton(); // CHANGE
        if (!ui.openingFile && window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisUsersSessionChanged')); // NEW
        return restoration; // NEW
    } // CHANGE

    function installFileLoadedGate() {
        if (!ui || !ui.editor || ui.__trellisUsersFileGateInstalled) return;
        ui.__trellisUsersFileGateInstalled = true;
        if (typeof ui.editor.addListener === "function") {
            ui.editor.addListener("fileLoaded", function () { handleDiagramOpened(); });
        }
    }

    function installGraphXmlLoadGuard() {
        if (!ui || !ui.editor || ui.__trellisUsersGraphXmlGuardInstalled || typeof ui.editor.setGraphXml !== "function") return;
        ui.__trellisUsersGraphXmlGuardInstalled = true;
        const originalSetGraphXml = ui.editor.setGraphXml;
        ui.editor.setGraphXml = function () {
            const wasLoggedIn = isLoggedIn(); // CHANGE
            graphXmlLoading += 1;
            try {
                return originalSetGraphXml.apply(this, arguments);
            } finally {
                graphXmlLoading = Math.max(0, graphXmlLoading - 1);
                if (!wasLoggedIn || !isLoggedIn()) handleDiagramOpened('graph'); // CHANGE: claim restoration after decoding, before fileLoaded can create a duplicate request.
            }
        };
    }

    function createPanel() {
        if (panel || typeof document === "undefined") return;
        const host = document.body;
        if (!host) return;
        panel = document.createElement("div");
        panel.style.cssText = "position:fixed;top:36px;right:12px;z-index:" + USERS_UI_LAYER_Z + ";background:var(--trellis-surface-canvas,#fff);border:1px solid var(--trellis-surface-ink,#111);border-radius:4px;box-shadow:0 6px 18px rgba(0,0,0,.22);width:400px;max-height:calc(100vh - 72px);overflow:auto;padding:10px;font:12px Arial,sans-serif;display:none;box-sizing:border-box;"; // CHANGE: shared roles own surface colors and borders.
        panel.dataset.trellisSurface = 'canvas'; // NEW: expose the neutral background between section surfaces.
        panel.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        panel.addEventListener("mousedown", function (evt) { evt.stopPropagation(); });
        const header = document.createElement("div");
        header.style.cssText = "display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:8px;";
        const title = document.createElement("div");
        title.textContent = window.trellisMemberHub ? "Manage access" : "People & Access"; // CHANGE
        window.TrellisQuickstartCatalog?.bindSurface(panel, 'people', {}, header); // NEW
        title.style.cssText = "font-weight:700;font-size:14px;";
        header.appendChild(title);
        header.appendChild(makeButton("Close", function () { if (panel) panel.style.display = "none"; updateToolbarButton(); }, "close")); // CHANGE: closing the panel clears the user button active state
        panel.appendChild(header);
        statusNode = document.createElement("div");
        statusNode.style.cssText = "min-height:16px;color:var(--trellis-surface-muted,#4B5563);margin-bottom:8px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        panel.appendChild(statusNode);
        peopleFilterNode = document.createElement("div");
        peopleFilterNode.style.cssText = "display:none;margin-bottom:8px;";
        panel.appendChild(peopleFilterNode);
        rosterNode = document.createElement("div");
        accessNode = document.createElement("div");
        panel.appendChild(rosterNode);
        panel.appendChild(accessNode);
        window.TrellisQuickstartCatalog?.bindControls({ 'share-create': rosterNode, 'share-role': accessNode, 'share-status': statusNode, 'access-area': peopleFilterNode, 'access-grants': accessNode, 'access-requests': statusNode, 'access-accounts': rosterNode }); // NEW: semantic guide targets retain native behavior.
        host.appendChild(panel);
        installGardenAccessDismissHandlers();
        installSelectionListener();
        refreshPanel();
    }

    function togglePanel() {
        if (window.trellisShare && graph.__trellisSharing?.getInfo?.()?.managed !== true) { alert('People & Access is available for managed projects. Create or open a project in Garden Projects.'); return; } // CHANGE: menu actions cannot bypass the standalone Users gate.

        createPanel();
        if (!panel) return;
        const opening = panel.style.display === "none";
        panel.style.display = opening ? "" : "none";
        if (opening) positionPanelNearButton();
        refreshPanel();
        updateToolbarButton(); // CHANGE: keep the toolbar button active state synchronized with the panel visibility
    }

    function installSelectionListener() {
        if (selectionListenerInstalled) return;
        selectionListenerInstalled = true;
        const selectionModel = graph.getSelectionModel && graph.getSelectionModel();
        if (selectionModel && selectionModel.addListener) selectionModel.addListener(mxEvent.CHANGE, refreshPanel);
        if (model && model.addListener) model.addListener(mxEvent.CHANGE, queuePanelRefresh); // CHANGE
    }

    function queuePanelRefresh() { // NEW: wait until the native edit or shared patch has settled.
        if (!panel || panelRefreshQueued) return; // NEW
        panelRefreshQueued = true; // NEW
        setTimeout(function () { // NEW
            panelRefreshQueued = false; // NEW
            refreshPanel(); // NEW
        }, 0); // NEW
    }

    function clearNode(node) {
        while (node && node.firstChild) node.removeChild(node.firstChild);
    }

    function ensurePeopleFilterControls() {
        if (!peopleFilterNode || peopleSearchInput) return;
        peopleSearchInput = makeInput("search", "Search name or email");
        peopleSearchInput.value = peopleSearchText;
        peopleSearchInput.addEventListener("input", function () {
            peopleSearchText = peopleSearchInput.value || "";
            refreshPanel();
        });
        peopleFilterNode.appendChild(peopleSearchInput); // CHANGE: search is the sole roster filter.
    }

    function refreshPeopleFilterControls() {
        if (!peopleFilterNode) return;
        ensurePeopleFilterControls();
        peopleFilterNode.style.display = isEnabled() && isLoggedIn() ? "" : "none";
        if (peopleSearchInput && peopleSearchInput.value !== peopleSearchText) peopleSearchInput.value = peopleSearchText;
    }

    function appendPendingInvites(parent) {
        if (!isEnabled() || !isLoggedIn()) return;
        const invites = listPendingInvites().filter(inviteMatchesPeopleSearch); // CHANGE
        if (!invites.length) return;
        const box = document.createElement("div");
        box.style.cssText = "border-top:1px solid var(--trellis-surface-border,#E5E7EB);padding-top:8px;margin-top:8px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        box.dataset.trellisSurface = 'section'; box.style.borderTop = ''; // NEW: shared surface hierarchy.
        const title = document.createElement("div");
        title.textContent = "Pending invites";
        title.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
        title.style.fontWeight = "700";
        box.appendChild(title);
        invites.forEach(function (invite) {
            const row = document.createElement("div");
            row.style.cssText = "display:grid;grid-template-columns:minmax(80px,1fr) auto auto;gap:6px;align-items:center;padding:3px 0;";
            const label = document.createElement("div");
            label.textContent = invite.email + " - expires " + new Date(invite.expiresAt).toLocaleDateString();
            label.title = (invite.scopeLabels || []).join(", ");
            row.appendChild(label);
            row.appendChild(makeButton("Resend", function () {
                const result = resendInvite(invite.id, {});
                if (!result.ok) { showStatus(result.reason); return; }
                const delivery = openInviteDelivery(result); // CHANGE: resends share the retained preview, copy fallback, and preparation retry.
                if (!delivery.ok) showStatus(delivery.reason); // NEW
            }, "open", 'Renew this invitation and open an email draft for ' + invite.email + '.')); // CHANGE: explicit action tooltip.
            row.appendChild(makeButton("Revoke", function () {
                const result = revokeInvite(invite.id);
                if (!result.ok) showStatus(result.reason);
            }, "danger", 'Revoke the pending invitation for ' + invite.email + '.')); // CHANGE: explicit action tooltip.
            box.appendChild(row);
        });
        parent.appendChild(box);
    }

    function appendSessionSection(parent) { // CHANGE
        const text = document.createElement('div'), user = currentUser(); // CHANGE
        text.textContent = user ? user.name + ' (' + (user.admin ? usesProjectOwnership() ? 'Project Owner' : 'admin' : 'regular') + ')' : 'No active project membership'; // CHANGE
        parent.appendChild(text); // CHANGE
    } // CHANGE

    function confirmProjectOwnership(user) {
        const snapshot = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false));
        const review = window.TrellisPermissionCore.ownershipReview(snapshot,user.id,nowMs());
        if (!review) { showStatus('Review the current project membership before changing ownership.'); return false; }
        if (user.admin && !review.remainingOwners.length) { showStatus('Make another active member a Project Owner first.'); return false; }
        const title = user.admin ? 'Remove ownership from ' + user.name + '?' : 'Make ' + user.name + ' a Project Owner?';
        const note = user.admin ? 'They will lose owner access to inventory, orders, the Year Plan and Exchange. Separate grants remain in effect.' :
            'They will have full access to members, every garden, inventory, orders, the Year Plan and Exchange. Other projects remain private.';
        const rows = review.scopes.map(scope => scope.name + ' · ' + scope.role + ' (' +
            [...new Set(scope.sources.map(source => source.preset || source.kind))].join(', ') + ')');
        const owners = [...review.remainingOwners,...(user.admin ? [] : [user.name])].join(', ');
        return window.confirm([title,note,'Project Owners after this change · ' + owners,
            rows.length ? 'Separate access retained' : 'No separate area grants.', ...rows].join('\n'));
    }

    function appendAdminUserRow(parent, user) {
        const row = document.createElement("div");
        row.style.cssText = "display:grid;grid-template-columns:minmax(80px,1fr) auto auto;gap:6px;align-items:center;padding:3px 0;";
        row.appendChild(document.createTextNode(user.name + (user.admin ? usesProjectOwnership() ? " - Project Owner" : " - admin" : "") + (user.disabled ? " - disabled" : "")));
        const shared = usesProjectOwnership();
        const adminToggle = makeButton(shared ? user.admin ? 'Remove ownership' : 'Make Project Owner' : user.admin ? "Regular" : "Admin", function () {
            if (shared && !confirmProjectOwnership(user)) return;
            const result = setUserAdmin(user.id, !user.admin);
            if (!result.ok) showStatus(result.reason);
        }, "neutral", (shared ? user.admin ? 'Remove project ownership from ' : 'Give full project ownership to ' : user.admin ? 'Remove administrator privileges from ' : 'Grant administrator privileges to ') + user.name + '.'); // CHANGE: explicit action tooltip.
        const disableToggle = makeButton(user.disabled ? "Review & reactivate" : "Suspend", function () { // CHANGE
            const result = user.disabled ? showReactivationReview(user.id) : setUserDisabled(user.id, true); // CHANGE
            if (!result.ok) showStatus(result.reason);
        }, user.disabled ? "neutral" : "danger", (user.disabled ? 'Review the access restored to ' : 'Suspend project access for ') + user.name + '.'); // CHANGE
        row.appendChild(adminToggle);
        row.appendChild(disableToggle);
        parent.appendChild(row);
        appendGardenAccessDropdown(parent, user);
    }

    function gardenGrantForUser(garden, userId) {
        return grantsFromAttr(garden).find(function (entry) { return entry.userId === userId; }) || null;
    }

    function archivedGardenRoleCardForUi(garden, userId) {
        const team = readOnlyTeamForGarden(garden);
        return (team && archivedRoleCardForUser(garden, team, userId)) || inactiveGardenRoleCardsForArchivedUser(garden, userId)[0] || null;
    }

    function archivedGardenPresetForUi(garden, userId) {
        const team = readOnlyTeamForGarden(garden);
        const entry = team && archivedRoleEntry(team, userId);
        return normalizePreset(entry && entry.preset);
    }

    function gardenAccessStatusLabel(garden, userId, grant) {
        if (grant) return getUserGardenRoleCard(userId, garden) ? "Active" : "Missing role";
        return archivedGardenRoleCardForUi(garden, userId) ? "Inactive/restorable" : "Missing";
    }

    /** Inventory, Exchange and CSA management follow garden ownership; legacy grants confer no authority. */ // CHANGE
    function appendExchangeGrants(host, garden, userId) { // CHANGE
        if (!isGardenModule(garden) || usesProjectOwnership() || getAttr(garden, 'trellis_owner_user_id', '') !== userId) return; // CHANGE
        const note = document.createElement('div'); note.textContent = 'Garden owner · manages inventories, Exchange and CSA'; note.style.fontSize = '12px'; host.appendChild(note); // CHANGE
    } // CHANGE

    /** Keep the opt-in on a personal Gardener grant and preserve its other explicit permissions. */ // CHANGE
    function appendCoordinationGrant(host, garden, userId, grant) { // CHANGE
        if (usesProjectOwnership() || !grant || grant.derived || grant.preset !== 'gardener' || !canManageGardenCoordination(garden)) return; // CHANGE
        const capability = window.TrellisPermissionCore.COORDINATE; // CHANGE
        const label = document.createElement('label'), input = document.createElement('input'); // CHANGE
        label.style.cssText = 'display:block;padding:4px 0;font-size:12px;'; // CHANGE
        label.title = 'An approved computer can coordinate the whole project during handoff or takeover.'; // CHANGE
        input.type = 'checkbox'; input.checked = grant.capabilities.includes(capability); // CHANGE
        input.addEventListener('change', () => { // CHANGE
            const current = gardenGrantForUser(garden, userId); // CHANGE
            if (current?.preset !== 'gardener') { refreshPanel(); return; } // CHANGE
            const capabilities = current.capabilities.filter(cap => cap !== capability); // CHANGE
            if (input.checked) capabilities.push(capability); // CHANGE
            const result = setScopeGrant(garden, { userId, preset: current.preset, capabilities }); // CHANGE
            if (!result.ok) { input.checked = current.capabilities.includes(capability); showStatus(result.reason); } // CHANGE
        }); // CHANGE
        label.append(input, document.createTextNode('Allow this person’s computer to coordinate collaboration')); // CHANGE
        host.appendChild(label); // CHANGE
    } // CHANGE

    function gardenAccessMatchesSearch(garden) {
        const query = String(gardenAccessSearchText || "").trim().toLowerCase();
        if (!query) return true;
        return cellDisplayLabel(garden, "Garden").toLowerCase().indexOf(query) >= 0;
    }

    function closeGardenAccessPopover() {
        if (!openGardenAccessUserId) return;
        openGardenAccessUserId = "";
        refreshPanel();
    }

    let gardenAccessPopup; // NEW
    function installGardenAccessDismissHandlers() {
        if (window.TrellisPopup) return; // NEW: shared capture handling dismisses only the innermost popup.
        if (!document || gardenAccessOutsideHandler) return;
        gardenAccessOutsideHandler = function (evt) {
            if (!openGardenAccessUserId) return;
            const target = evt && evt.target;
            if (target && target.closest && target.closest(".trellis-users-garden-access-dropdown")) return;
            closeGardenAccessPopover();
        };
        gardenAccessKeyHandler = function (evt) {
            if (!openGardenAccessUserId || !evt || evt.key !== "Escape") return;
            openGardenAccessUserId = "";
            refreshPanel();
        };
        document.addEventListener("mousedown", gardenAccessOutsideHandler, true);
        document.addEventListener("keydown", gardenAccessKeyHandler, true);
    }

    function appendGardenAccessDropdown(parent, user) {
        const gardens = allGardenModules();
        if (!gardens.length) return;
        const activeCount = gardens.filter(function (garden) { return !!gardenGrantForUser(garden, user.id); }).length;
        const isOpen = openGardenAccessUserId === user.id;
        const dropdown = document.createElement("div");
        dropdown.className = "trellis-users-garden-access-dropdown";
        dropdown.setAttribute("data-trellis-users-user-id", user.id);
        dropdown.style.cssText = "position:relative;margin-left:12px;padding:2px 0 4px 0;color:var(--trellis-surface-ink,#374151);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        const button = makeButton("Garden access (" + activeCount + ")", function () {
            openGardenAccessUserId = isOpen ? "" : user.id;
            refreshPanel();
        }, "open", 'Review or change garden access for ' + user.name + '.'); // CHANGE: explicit action tooltip.
        button.className = (button.className || "") + " trellis-users-garden-access-button";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-expanded", isOpen ? "true" : "false");
        dropdown.appendChild(button);
        if (!isOpen) { parent.appendChild(dropdown); return; }
        const popover = document.createElement("div");
        popover.className = "trellis-users-garden-access-popover";
        popover.setAttribute("role", "dialog");
        popover.setAttribute("aria-label", "Garden access");
        popover.style.cssText = "position:absolute;left:0;top:28px;z-index:" + (USERS_UI_LAYER_Z + 2) + ";width:360px;max-width:calc(100vw - 32px);max-height:360px;overflow:auto;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);border-radius:4px;box-shadow:0 4px 16px rgba(0,0,0,.22);padding:6px;box-sizing:border-box;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        const search = makeInput("search", "Search gardens");
        search.className = (search.className || "") + " trellis-users-garden-access-search";
        search.setAttribute("aria-label", "Search gardens");
        search.value = gardenAccessSearchText;
        search.style.cssText = "box-sizing:border-box;width:100%;margin-bottom:5px;padding:4px 6px;font:12px Arial,sans-serif;";
        search.addEventListener("input", function () { gardenAccessSearchText = search.value || ""; refreshPanel(); });
        popover.appendChild(search);
        const visibleGardens = gardens.filter(gardenAccessMatchesSearch);
        visibleGardens.forEach(function (garden) {
            const grant = gardenGrantForUser(garden, user.id);
            const accessRow = document.createElement("div");
            accessRow.className = "trellis-users-garden-access-row";
            accessRow.setAttribute("data-trellis-users-garden-id", cellId(garden));
            accessRow.setAttribute("data-trellis-users-user-id", user.id);
            accessRow.style.cssText = "display:grid;grid-template-columns:18px minmax(90px,1fr) minmax(104px,128px) minmax(104px,130px);gap:6px;align-items:center;padding:2px 0;";
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = !!grant;
            checkbox.setAttribute("aria-label", "Garden access for " + cellDisplayLabel(garden, "Garden"));
            accessRow.appendChild(checkbox);
            const gardenName = document.createElement("div");
            gardenName.textContent = cellDisplayLabel(garden, "Garden");
            accessRow.appendChild(gardenName);
            const presetSelect = makePresetSelect((grant && grant.preset) || archivedGardenPresetForUi(garden, user.id), function (preset) {
                if (!checkbox.checked) return;
                const result = setScopeGrant(garden, { userId: user.id, preset, capabilities: gardenGrantForUser(garden, user.id)?.capabilities }); // CHANGE
                if (!result.ok) showStatus(result.reason);
            });
            accessRow.appendChild(presetSelect);
            const status = document.createElement("div");
            status.textContent = gardenAccessStatusLabel(garden, user.id, grant);
            status.style.cssText = "font-size:11px;color:" + (grant ? "var(--trellis-green,#047857)" : (archivedGardenRoleCardForUi(garden, user.id) ? "var(--trellis-warning,#92400E)" : "var(--trellis-surface-muted,#6B7280)")) + ";"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            accessRow.appendChild(status);
            checkbox.addEventListener("change", function () {
                openGardenAccessUserId = user.id;
                const result = checkbox.checked ? setScopeGrant(garden, { userId: user.id, preset: presetSelect.value }) : removeScopeGrant(garden, user.id);
                if (!result.ok) showStatus(result.reason);
            });
            popover.appendChild(accessRow);
            if (grant) appendExchangeGrants(popover, garden, user.id, grant); // NEW
            appendCoordinationGrant(popover, garden, user.id, grant); // CHANGE
        });
        if (!visibleGardens.length) {
            const empty = document.createElement("div");
            empty.className = "trellis-users-garden-access-empty";
            empty.textContent = "No matching gardens";
            empty.style.cssText = "color:var(--trellis-surface-muted,#6B7280);padding:4px 2px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            popover.appendChild(empty);
        }
        dropdown.appendChild(popover); // CHANGE
        gardenAccessPopup?.dispose(); const controller = window.TrellisPopup?.create({ element: popover, owner: dropdown, anchor: button, boundary: panel, requestClose(reason) { controller.hide(); closeGardenAccessPopover(); if (reason === 'escape') panel.querySelector('.trellis-users-garden-access-button')?.focus(); } }); gardenAccessPopup = controller; // NEW
        if (controller) document.defaultView.queueMicrotask(() => controller.open()); // NEW
        parent.appendChild(dropdown);
        setTimeout(function () { if (search && typeof search.focus === "function") search.focus(); }, 0);
    }

    function appendAdminRoster(parent) {
        if (!isEnabled() || !isAdmin()) return;
        const box = document.createElement("div");
        box.style.cssText = "border-top:1px solid var(--trellis-surface-border,#E5E7EB);padding-top:8px;margin-top:8px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        box.dataset.trellisSurface = 'section'; box.style.borderTop = ''; // NEW: shared surface hierarchy.
        const title = document.createElement("div");
        title.textContent = "Users";
        title.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
        title.style.fontWeight = "700";
        box.appendChild(title);
        const users = listUsers().filter(userMatchesPeopleSearch); // CHANGE: render all existing accounts in store order.
        if (users.length) users.forEach(function (user) { appendAdminUserRow(box, user); }); // CHANGE
        else { // CHANGE
            const empty = document.createElement("div"); // CHANGE
            empty.style.cssText = "color:var(--trellis-surface-muted,#6B7280);padding:3px 0;"; // CHANGE
            empty.textContent = activePeopleSearch() ? "No users match the current filter." : "None"; // CHANGE
            box.appendChild(empty); // CHANGE
        }
        parent.appendChild(box);
    }

    function presetLabel(preset) {
        const normalized = normalizePreset(preset);
        return normalized.charAt(0).toUpperCase() + normalized.slice(1);
    }

    function makePresetSelect(value, onChange) {
        const select = document.createElement("select");
        select.style.cssText = "box-sizing:border-box;width:100%;padding:4px 6px;font:12px Arial,sans-serif;";
        ACCESS_PRESETS.forEach(function (preset) {
            const option = document.createElement("option");
            option.value = preset;
            option.textContent = presetLabel(preset);
            select.appendChild(option);
        });
        select.value = normalizePreset(value);
        select.addEventListener("change", function () { onChange(select.value); });
        return select;
    }

    function grantForUser(summary, userId) {
        return (summary.directGrants || []).find(function (grant) { return (grant.subjectType || "user") === "user" && grant.userId === userId; }) || { userId, preset: "visitor", capabilities: [] }; // CHANGE
    }

    function derivedGrantForUser(summary, userId) {
        return (summary.directDerivedGrants || []).find(function (grant) { return (grant.subjectType || "user") === "user" && grant.userId === userId; }) || null; // CHANGE
    }

    function effectiveAccessLabel(capabilities) {
        const caps = new Set(capabilities || []);
        if (caps.has(CAP_MANAGE_SCOPE_CONTENT) || caps.has(CAP_MANAGE_ACCESS)) return presetLabel("coordinator");
        if (caps.has(CAP_CREATE_PLANTINGS) || caps.has(CAP_MANAGE_OWN_PLANTINGS) || caps.has(CAP_MOVE_TASKS) || caps.has(CAP_EDIT_TASK_DETAILS)) return presetLabel("gardener");
        return presetLabel("visitor");
    }

    function currentAccessGrantForSummary(summary) {
        const user = currentUser();
        if (!user || !summary) return null;
        return (summary.directGrants || []).find(function (grant) { return grant.userId === user.id; }) || summary.inheritedAccessGrant || null;
    }

    function hasEffectiveAccessForSummary(summary) {
        return !!(currentAccessGrantForSummary(summary) || (summary && summary.effectiveCapabilities && summary.effectiveCapabilities.length));
    }

    function effectiveAccessDisplayLabel(summary) {
        const grant = currentAccessGrantForSummary(summary);
        return grant ? presetLabel(grant.preset) : effectiveAccessLabel(summary && summary.effectiveCapabilities);
    }

    function selectedAccessDetailText(summary) {
        if (summary.canManageAccess) return "Select a module, garden bed, or task board to manage grants.";
        if (summary.canEdit) return "You can edit this cell.";
        if (hasEffectiveAccessForSummary(summary)) return "You have " + effectiveAccessDisplayLabel(summary) + " access here, but this selected cell is not directly editable.";
        return "You do not have access to this cell.";
    }

    function accessDisplayForUser(cell, summary, user) {
        const directGrant = grantForUser(summary, user.id);
        const derivedGrant = derivedGrantForUser(summary, user.id); // NEW
        const directlyGranted = summary.directUserIds.indexOf(user.id) >= 0;
        const inherited = nearestInheritedAccessGrant(cell, user.id);
        const effectiveCapabilities = effectiveCapabilitiesForCell(cell, user.id);
        return {
            userId: user.id,
            directGrant,
            derivedGrant, // NEW
            directlyGranted,
            inheritedGrant: inherited ? publicGrant(inherited.grant) : null,
            inheritedSource: inherited ? scopeSummaryForCell(inherited.cell) : null,
            preset: directlyGranted ? directGrant.preset : (derivedGrant ? normalizePreset(derivedGrant.preset) : (inherited && inherited.grant ? normalizePreset(inherited.grant.preset) : directGrant.preset)), // CHANGE
            capabilities: effectiveCapabilities
        };
    }

    function inheritedLabel(source, grant) {
        if (!source) return "";
        const access = grant ? effectiveAccessLabel(grant.capabilities || normalizeCapabilities(null, grant.preset)) : "Inherited";
        return access + " in " + source.label;
    }

    function appendScopeSummary(parent, summaries) {
        const list = Array.isArray(summaries) ? summaries : [];
        if (!list.length) return;
        const wrap = document.createElement("div");
        wrap.className = "trellis-users-selected-scopes";
        wrap.style.cssText = "color:var(--trellis-surface-ink,#374151);margin:4px 0 6px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        list.forEach(function (scope) {
            const line = document.createElement("div");
            line.textContent = titleCaseScopeType(scope.type) + ": " + scope.label;
            wrap.appendChild(line);
        });
        parent.appendChild(wrap);
    }

    function appendGrantedBadge(parent) {
        const badge = document.createElement("span");
        badge.textContent = "Granted";
        badge.style.cssText = "display:inline-block;margin-left:6px;padding:1px 5px;border:1px solid var(--trellis-control-border,#9CA3AF);border-radius:3px;color:var(--trellis-surface-ink,#374151);font-size:10px;line-height:14px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        parent.appendChild(badge);
    }

    function appendInheritedBadge(parent, source, grant) {
        const label = inheritedLabel(source, grant);
        if (!label) return;
        const badge = document.createElement("span");
        badge.textContent = label;
        badge.style.cssText = "display:inline-block;margin-left:6px;padding:1px 5px;border:1px solid #BFDBFE;border-radius:3px;color:var(--trellis-blue,#1D4ED8);background:var(--trellis-blue-soft,#EFF6FF);font-size:10px;line-height:14px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        parent.appendChild(badge);
    }

    function appendTeamDerivedBadge(parent, grant) {
        const badge = document.createElement("span"); // NEW
        badge.textContent = "Team-derived"; // NEW
        badge.style.cssText = "display:inline-block;margin-left:6px;padding:1px 5px;border:1px solid #93C5FD;border-radius:3px;color:var(--trellis-blue,#1D4ED8);background:var(--trellis-blue-soft,#EFF6FF);font-size:10px;line-height:14px;"; // NEW
        const names = (grant && grant.sourceTeamIds || []).map(function (teamId) { const team = teamSectionForId(teamId); return team ? cellDisplayLabel(team, "Team") : teamId; }).filter(Boolean); // NEW
        if (names.length) badge.title = "From " + names.join(", "); // NEW
        parent.appendChild(badge); // NEW
    }

    function teamSectionsForRoleCard(roleCard) {
        const moduleCell = roleTeamModule(roleCard);
        return moduleCell ? teamSectionsForModule(moduleCell) : [];
    }

    function setRoleCardSecondaryTeam(roleCard, teamCell, checked) {
        if (!isRoleCard(roleCard) || !isActiveTeamSection(teamCell) || isUnassignedTeamSection(teamCell)) return { ok: false, reason: "Select an active named team." }; // NEW
        if (!canManageTeamMembership(roleCard)) return { ok: false, reason: usesProjectOwnership() ? 'Only Project Owners and area coordinators may manage this team.' : 'Only project admins and this garden’s owners or managers may change team membership.' }; // CHANGE
        graph[INTERNAL_FLAG] = true; // NEW
        model.beginUpdate(); // NEW
        try { // NEW
            if (checked) addReciprocalLink(roleCard, teamCell); // NEW
            else removeReciprocalLink(roleCard, teamCell); // NEW
            syncTeamDerivedGrants(); // NEW
        } finally { // NEW
            model.endUpdate(); // NEW
            graph[INTERNAL_FLAG] = false; // NEW
        } // NEW
        refreshPanel(); // NEW
        refreshTeamPermissionMode(); // NEW
        return { ok: true }; // NEW
    }

    function makeAccessDialogShell(titleText, width) {
        if (typeof document === "undefined") return null;
        const overlay = document.createElement("div");
        overlay.className = "trellis-users-access-dialog";
        overlay.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        overlay.style.cssText = "position:fixed;inset:0;z-index:" + USERS_UI_LAYER_Z + ";background:rgba(0,0,0,.24);display:flex;align-items:flex-start;justify-content:center;padding-top:72px;box-sizing:border-box;font:12px Arial,sans-serif;";
        overlay.addEventListener("mousedown", function (evt) { if (evt.target === overlay) closeAccessDialog(overlay); });
        const box = document.createElement("div");
        box.style.cssText = "width:" + (width || 420) + "px;max-width:calc(100vw - 32px);background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);border-radius:4px;box-shadow:0 12px 32px rgba(0,0,0,.24);padding:14px;box-sizing:border-box;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        const header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;";
        const title = document.createElement("div");
        title.textContent = titleText;
        window.TrellisQuickstartCatalog?.bindSurface(box, 'people', {}, header); // CHANGE: delivery and request dialogs are available to ordinary users.
        title.style.cssText = "font-weight:700;font-size:15px;";
        header.appendChild(title);
        header.appendChild(makeButton("Close", function () { closeAccessDialog(overlay); }, "close")); // CHANGE
        box.appendChild(header);
        overlay.appendChild(box);
        return { overlay, box };
    }

    function closeAccessDialog(dialog) {
        dialog?.__trellisOnClose?.(); // NEW: dispose the identity owner before removing its view.
        if (dialog && dialog.parentNode) dialog.parentNode.removeChild(dialog);
    }

    function makeTextArea(placeholder) {
        const text = document.createElement("textarea");
        text.placeholder = placeholder || "";
        text.rows = 3;
        text.style.cssText = "box-sizing:border-box;width:100%;padding:5px 6px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:3px;font:12px Arial,sans-serif;resize:vertical;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        return text;
    }

    function openAccessRequestDialog(cell) {
        const scope = accessRequestScopeSummary(cell);
        if (!scope) { showStatus("Select a module, garden bed, or task board to request access."); return; }
        const shell = makeAccessDialogShell("Request access", 420);
        if (!shell) return;
        const currentRequest = getAccessRequestForCurrentUser(cell);
        const scopeText = document.createElement("div");
        scopeText.style.cssText = "color:var(--trellis-surface-ink,#374151);margin-bottom:8px;line-height:18px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        scopeText.textContent = titleCaseScopeType(scope.type) + ": " + scope.label;
        const preset = makePresetSelect(currentRequest && currentRequest.requestedPreset || "gardener", function () { });
        preset.style.marginBottom = "8px";
        const note = makeTextArea("Optional note");
        note.value = currentRequest && currentRequest.status === "pending" ? currentRequest.note : "";
        const status = document.createElement("div");
        status.style.cssText = "min-height:18px;color:var(--trellis-red,#b91c1c);margin:8px 0;"; // CHANGE: this status only reports access errors.
        const actions = document.createElement("div");
        actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px;";
        actions.appendChild(makeButton("Cancel", function () { closeAccessDialog(shell.overlay); }, "close")); // CHANGE: access-request cancellation uses the red outline.
        actions.appendChild(makeButton("Send Request", function () {
            const result = requestAccess(cell, { requestedPreset: preset.value, note: note.value });
            if (!result.ok) { status.textContent = result.reason; return; }
            closeAccessDialog(shell.overlay);
        }, "add", "Submit the chosen access request and note for this scope.")); // CHANGE: explicit action tooltip.
        window.TrellisQuickstartCatalog?.bindSurface(shell.box, 'access-request', { objectId: cell.id }); window.TrellisQuickstartCatalog?.bindControls({ 'request-area': scopeText, 'request-fields': [preset, note], 'request-send': [actions, status] }); // NEW
        shell.box.appendChild(scopeText);
        shell.box.appendChild(preset);
        const approvalNote = document.createElement('p'); approvalNote.textContent = 'Sending a request does not grant access. Wait for an approved response for this area and preset.'; shell.box.appendChild(approvalNote); // NEW: keep the approval boundary beside the request fields.
        shell.box.appendChild(note);
        shell.box.appendChild(status);
        shell.box.appendChild(actions);
        (document.body || graph.container).appendChild(shell.overlay);
        note.focus();
    }

    function appendRequesterAccessRequestStatus(parent, cell, decisionStatusVisible) {
        const request = getAccessRequestForCurrentUser(cell);
        if (!request) return;
        if (decisionStatusVisible && request.status === "denied") return;
        const status = document.createElement("div");
        status.className = "trellis-users-access-request-status";
        status.style.cssText = "border:1px solid " + (request.status === "denied" ? "#FCA5A5" : "#FDE68A") + ";background:" + (request.status === "denied" ? "var(--trellis-red-soft,#FEF2F2)" : "var(--trellis-warning-soft,#FFFBEB)") + ";color:var(--trellis-surface-ink,#374151);border-radius:3px;padding:5px 6px;margin:6px 0;line-height:16px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        status.textContent = request.status === "denied" ? "Access request denied" : "Access request pending";
        status.textContent += " (" + presetLabel(request.requestedPreset) + ").";
        if (request.status === "denied" && request.decisionNote) status.textContent += " " + request.decisionNote;
        parent.appendChild(status);
    }

    function latestAccessMessageForCell(cell) {
        const scope = accessRequestScopeSummary(cell);
        const messages = listAccessMessages({ scopeCell: scope ? scope.cell : cell });
        if (!messages.length) return null;
        const unread = messages.filter(function (message) { return message.unread; });
        const candidates = unread.length ? unread : messages;
        candidates.sort(function (left, right) { return Number(right.createdAt || 0) - Number(left.createdAt || 0); });
        return candidates[0] || null;
    }

    function appendRequesterAccessDecisionStatus(parent, cell) {
        const message = latestAccessMessageForCell(cell);
        if (!message) return false;
        const approved = message.decision !== "denied";
        const status = document.createElement("div");
        status.className = "trellis-users-access-decision-status";
        status.style.cssText = "border:1px solid " + (approved ? "#86EFAC" : "#FCA5A5") + ";background:" + (approved ? "var(--trellis-green-soft,#F0FDF4)" : "var(--trellis-red-soft,#FEF2F2)") + ";color:var(--trellis-surface-ink,#374151);border-radius:3px;padding:5px 6px;margin:6px 0;line-height:16px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        status.textContent = "Access " + (approved ? "approved" : "denied") + " (" + presetLabel(message.preset) + ").";
        if (message.note) status.textContent += " " + message.note;
        parent.appendChild(status);
        return true;
    }

    function openMessagesDialog(options) { // CHANGE: existing callers enter the identity-wide inbox.
        if (window.trellisMemberHub && window.TrellisMemberHub) return window.TrellisMemberHub.open(ui, { view: 'inbox' });
        return openWorkflowMessagesDialog(options);
    }
    function openWorkflowMessagesDialog(options) {
        if (!isEnabled() || !isLoggedIn()) {
            showAccessUnavailable(); // CHANGE
            return { ok: false, reason: "Login required." };
        }
        const shell = makeAccessDialogShell("Messages", 560);
        window.TrellisQuickstartCatalog?.bindSurface(shell?.box, 'messages'); // NEW
        if (!shell) return { ok: false, reason: "Document UI is unavailable." };
        const list = document.createElement("div");
        window.TrellisQuickstartCatalog?.bindControls({ 'message-list': list }); // NEW
        list.className = "trellis-users-messages-list";
        const render = function () {
            clearNode(list);
            const references = graph.__trellisReferences, referenceHost = document.createElement('div'); list.appendChild(referenceHost); // CHANGE: reference drafts and reviews stay within this Messages host.
            const referenceCount = references?.renderChanges ? 0 : references?.renderMessages?.(referenceHost, options || {}) || 0; // CHANGE: tolerate an older late-loaded contributor.
            if (references?.renderChanges) references.renderChanges(referenceHost, options || {}).catch(error => { if (referenceHost.isConnected) referenceHost.textContent = error.message; }); // CHANGE
            const requests = listIncomingAccessRequests(options);
            const responses = listAccessMessages(options);
            if (!requests.length && !responses.length && !referenceCount && !references?.renderChanges) { // CHANGE
                const empty = document.createElement("div");
                empty.style.cssText = "color:var(--trellis-surface-muted,#6B7280);padding:8px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                empty.textContent = "No messages.";
                list.appendChild(empty);
                return;
            }
            if (requests.length) {
                const requestTitle = document.createElement("div");
                requestTitle.className = "trellis-users-messages-section-title";
                requestTitle.style.cssText = "font-weight:700;margin:4px 0 6px;";
                requestTitle.textContent = "Access requests";
                list.appendChild(requestTitle);
                requests.forEach(function (request) {
                    const row = document.createElement("div");
                    row.className = "trellis-users-message-row";
                    row.setAttribute("data-trellis-users-request-id", request.id);
                    row.style.cssText = "border-top:1px solid var(--trellis-surface-border,#E5E7EB);padding:10px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    const head = document.createElement("div");
                    head.style.cssText = "font-weight:700;margin-bottom:4px;";
                    head.textContent = request.requesterName + " requested " + presetLabel(request.requestedPreset) + " access";
                    const scope = document.createElement("div");
                    scope.style.cssText = "color:var(--trellis-surface-ink,#374151);margin-bottom:4px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    scope.textContent = titleCaseScopeType(request.scopeType) + ": " + request.scopeLabel;
                    const note = document.createElement("div");
                    note.style.cssText = "color:var(--trellis-surface-muted,#6B7280);margin-bottom:6px;white-space:pre-wrap;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    note.textContent = request.note || "No note.";
                    const preset = makePresetSelect(request.requestedPreset, function () { });
                    const decisionNote = makeTextArea("Optional response note");
                    const status = document.createElement("div");
                    status.style.cssText = "min-height:16px;color:var(--trellis-red,#b91c1c);margin-top:6px;"; // CHANGE: this status only reports access errors.
                    const actions = document.createElement("div");
                    actions.style.cssText = "display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:start;";
                    actions.appendChild(preset);
                    actions.appendChild(makeButton("Approve", function () {
                        const result = approveAccessRequest(request.id, { preset: preset.value, decisionNote: decisionNote.value });
                        if (!result.ok) { status.textContent = result.reason; return; }
                        render();
                    }, "add", "Approve this access request with the selected permission preset.")); // CHANGE: explicit action tooltip.
                    actions.appendChild(makeButton("Deny", function () {
                        const result = denyAccessRequest(request.id, decisionNote.value);
                        if (!result.ok) { status.textContent = result.reason; return; }
                        render();
                    }, "danger", "Deny this access request and record the response note.")); // CHANGE: explicit action tooltip.
                    row.appendChild(head);
                    row.appendChild(scope);
                    row.appendChild(note);
                    row.appendChild(decisionNote);
                    row.appendChild(actions);
                    row.appendChild(status);
                    list.appendChild(row);
                });
            }
            if (responses.length) {
                const responseTitle = document.createElement("div");
                responseTitle.className = "trellis-users-responses-section-title";
                responseTitle.style.cssText = "font-weight:700;margin:12px 0 6px;";
                responseTitle.textContent = "Responses";
                list.appendChild(responseTitle);
                responses.forEach(function (message) {
                    const row = document.createElement("div");
                    row.className = "trellis-users-response-message-row";
                    row.setAttribute("data-trellis-users-message-id", message.id);
                    row.style.cssText = "border-top:1px solid var(--trellis-surface-border,#E5E7EB);padding:10px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    const head = document.createElement("div");
                    head.style.cssText = "font-weight:700;margin-bottom:4px;";
                    head.textContent = "Access " + (message.decision === "denied" ? "denied" : "approved") + " for " + presetLabel(message.preset);
                    const scope = document.createElement("div");
                    scope.style.cssText = "color:var(--trellis-surface-ink,#374151);margin-bottom:4px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    scope.textContent = titleCaseScopeType(message.scopeType) + ": " + message.scopeLabel + (message.scopeMissing ? " (unavailable)" : "");
                    const reviewer = document.createElement("div");
                    reviewer.style.cssText = "color:var(--trellis-surface-muted,#6B7280);margin-bottom:4px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    reviewer.textContent = message.reviewerName ? "Reviewed by " + message.reviewerName + "." : "Reviewer unavailable.";
                    const note = document.createElement("div");
                    note.style.cssText = "color:var(--trellis-surface-muted,#6B7280);margin-bottom:6px;white-space:pre-wrap;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    note.textContent = message.note || "No response note.";
                    const actions = document.createElement("div");
                    actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px;";
                    if (message.unread) {
                        actions.appendChild(makeButton("Mark read", function () {
                            const result = markAccessMessageRead(message.id);
                            if (!result.ok) { showStatus(result.reason); return; }
                            render();
                        }, "neutral", "Mark this access response as read.")); // CHANGE: explicit action tooltip.
                    }
                    actions.appendChild(makeButton("Dismiss", function () {
                        const result = dismissAccessMessage(message.id);
                        if (!result.ok) { showStatus(result.reason); return; }
                        render();
                    }, "neutral", "Dismiss this access response from the message list.")); // CHANGE: explicit action tooltip.
                    row.appendChild(head);
                    row.appendChild(scope);
                    row.appendChild(reviewer);
                    row.appendChild(note);
                    row.appendChild(actions);
                    list.appendChild(row);
                });
            }
        };
        render();
        shell.box.appendChild(list);
        (document.body || graph.container).appendChild(shell.overlay);
        return { ok: true };
    }

    function appendAccessSection(parent) {
        if (!isEnabled()) return;
        const cell = selectedCell();
        if (!cell || cell === model.getRoot()) {
            const empty = document.createElement("div");
            empty.style.cssText = "border-top:1px solid var(--trellis-surface-border,#E5E7EB);padding-top:8px;color:var(--trellis-surface-muted,#6B7280);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            empty.textContent = "Select a module, garden bed, or task board to manage access.";
            parent.appendChild(empty);
            return;
        }
        const summary = getAccessSummary(cell);
        const box = document.createElement("div");
        box.style.cssText = "border-top:1px solid var(--trellis-surface-border,#E5E7EB);padding-top:8px;margin-top:8px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        box.dataset.trellisSurface = 'section'; box.style.borderTop = ''; // NEW: shared surface hierarchy.
        const title = document.createElement("div");
        title.textContent = "Selected access";
        title.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
        title.style.fontWeight = "700";
        box.appendChild(title);
        const summaries = selectedScopeSummaries();
        appendScopeSummary(box, summaries);
        if (summaries.length > 1) {
            const multi = document.createElement("div");
            multi.style.cssText = "color:var(--trellis-surface-muted,#6B7280);margin:4px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            multi.textContent = "Access editor is hidden while multiple scopes are selected.";
            box.appendChild(multi);
            parent.appendChild(box);
            return;
        }
        const owner = userById(summary.ownerUserId);
        const ownerText = document.createElement("div");
        ownerText.style.cssText = "color:var(--trellis-surface-muted,#4B5563);margin:4px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        ownerText.textContent = isProjectModule(cell) ? "Managed by Project Owners" : "Owner: " + (owner ? owner.name : (summary.ownerUserId || "none"));
        box.appendChild(ownerText);
        if (!summary.canManageScopeGrants && !(isRoleCard(cell) && summary.canManageTeamMembership)) { // CHANGE
            const caps = document.createElement("div");
            caps.style.cssText = "color:var(--trellis-surface-muted,#4B5563);margin:4px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            caps.textContent = "Your effective access: " + (hasEffectiveAccessForSummary(summary) ? effectiveAccessDisplayLabel(summary) : "None");
            box.appendChild(caps);
            if (summary.inheritedAccessSource) {
                const inherited = document.createElement("div");
                inherited.style.cssText = "color:var(--trellis-blue,#2563EB);margin:4px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                inherited.textContent = inheritedLabel(summary.inheritedAccessSource, summary.inheritedAccessGrant);
                box.appendChild(inherited);
            }
            const decisionStatusVisible = appendRequesterAccessDecisionStatus(box, cell);
            const denied = document.createElement("div");
            denied.style.color = "var(--trellis-surface-muted,#6B7280)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            denied.textContent = selectedAccessDetailText(summary);
            box.appendChild(denied);
            if (!summary.canEdit) {
                appendRequesterAccessRequestStatus(box, cell, decisionStatusVisible);
                const requestButton = makeButton(hasEffectiveAccessForSummary(summary) ? "Request More Access" : "Request Access", function () { openAccessRequestDialog(cell); }, "open", "Request additional permissions for this scope."); // CHANGE: explicit action tooltip.
                requestButton.className = (requestButton.className || "") + " trellis-users-request-access-button";
                box.appendChild(requestButton);
            }
            parent.appendChild(box);
            return;
        }
        if (summary.canTransferOwnership) {
            const ownerSelect = document.createElement("select");
            ownerSelect.style.cssText = "box-sizing:border-box;width:100%;margin:4px 0 6px 0;padding:4px 6px;font:12px Arial,sans-serif;";
            listUsers().filter(function (user) { return !user.disabled; }).forEach(function (user) {
                const option = document.createElement("option");
                option.value = user.id;
                option.textContent = user.name + (user.admin ? usesProjectOwnership() ? " (Project Owner)" : " (admin)" : "");
                ownerSelect.appendChild(option);
            });
            ownerSelect.value = summary.ownerUserId || "";
            ownerSelect.addEventListener("change", function () {
                const result = setOwner(cell, ownerSelect.value);
                if (!result.ok) showStatus(result.reason);
            });
            box.appendChild(ownerSelect);
        }
        if (isRoleCard(cell)) {
            const roleLink = document.createElement("div");
            roleLink.style.cssText = "border:1px solid var(--trellis-surface-border,#E5E7EB);border-radius:4px;padding:6px;margin:6px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const label = document.createElement("div");
            label.textContent = "Linked Trellis user";
            label.style.cssText = "font-weight:700;margin-bottom:4px;";
            roleLink.appendChild(label);
            const select = document.createElement("select");
            select.style.cssText = "box-sizing:border-box;width:100%;padding:4px 6px;font:12px Arial,sans-serif;";
            const none = document.createElement("option");
            none.value = "";
            none.textContent = "No linked user";
            select.appendChild(none);
            listUsers().filter(function (user) { return !user.disabled; }).forEach(function (user) {
                const option = document.createElement("option");
                option.value = user.id;
                option.textContent = user.name + (user.admin ? usesProjectOwnership() ? " (Project Owner)" : " (admin)" : "");
                select.appendChild(option);
            });
            select.value = getAttr(cell, ATTR_ROLE_USER) || "";
            select.disabled = !summary.canManageTeamMembership; // CHANGE
            select.addEventListener("change", function () {
                const result = setUserRoleCard(select.value, cell);
                if (!result.ok) showStatus(result.reason);
            });
            roleLink.appendChild(select);
            const teams = teamSectionsForRoleCard(cell); // NEW
            if (teams.length) { // NEW
                const secondaryTitle = document.createElement("div"); // NEW
                secondaryTitle.textContent = "Secondary teams"; // NEW
                secondaryTitle.style.cssText = "font-weight:700;margin:8px 0 4px;"; // NEW
                roleLink.appendChild(secondaryTitle); // NEW
                const primary = parentOf(cell); // NEW
                teams.forEach(function (teamCell) { // NEW
                    const label = document.createElement("label"); // NEW
                    label.style.cssText = "display:flex;align-items:center;gap:6px;padding:2px 0;color:" + (teamCell === primary ? "var(--trellis-surface-muted,#6B7280)" : "var(--trellis-surface-ink,#111827)") + ";"; // NEW
                    const input = document.createElement("input"); // NEW
                    input.type = "checkbox"; // NEW
                    input.checked = teamCell === primary || (hasLink(cell, cellId(teamCell)) && hasLink(teamCell, cellId(cell))); // NEW
                    input.disabled = teamCell === primary || !summary.canManageTeamMembership; // CHANGE
                    input.addEventListener("change", function () { const result = setRoleCardSecondaryTeam(cell, teamCell, input.checked); if (!result.ok) showStatus(result.reason); }); // NEW
                    label.appendChild(input); // NEW
                    label.appendChild(document.createTextNode(cellDisplayLabel(teamCell, "Team") + (teamCell === primary ? " (primary)" : ""))); // NEW
                    roleLink.appendChild(label); // NEW
                }); // NEW
            } // NEW
            box.appendChild(roleLink);
            parent.appendChild(box); return; // CHANGE: role membership controls do not expose grant editors for unsupported role-card scopes.
        }
        const caps = document.createElement("div");
        caps.style.cssText = "color:var(--trellis-surface-muted,#4B5563);margin:4px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        caps.textContent = "Your effective access: " + effectiveAccessLabel(summary.effectiveCapabilities);
        box.appendChild(caps);
        if (summary.inheritedAccessSource) {
            const inherited = document.createElement("div");
            inherited.style.cssText = "color:var(--trellis-blue,#2563EB);margin:4px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            inherited.textContent = inheritedLabel(summary.inheritedAccessSource, summary.inheritedAccessGrant);
            box.appendChild(inherited);
        }
        const plotScope = isGardenBed(cell) ? model.getParent(cell) : cell;
        const plotState = isGardenModule(plotScope) ? acceptedPermissionSnapshot(() => permissionSnapshotFor([], false)) : null;
        const plots = plotState ? allCellsMatching(item => isGardenBed(item) && model.getParent(item) === plotScope) : [];
        if (isGardenBed(cell)) {
            const hint = document.createElement('p');
            hint.textContent = 'Gardeners can manage all plantings and related tasks in this bed. They cannot change the bed’s boundaries or manage access.';
            box.appendChild(hint);
        }
        const grantUsers = listUsers().filter(function (user) { return !user.admin && !user.disabled; });
        const visibleGrantUsers = grantUsers.filter(userMatchesPeopleSearch); // CHANGE
        const hiddenGrantCount = grantUsers.filter(function (user) { return summary.directUserIds.indexOf(user.id) >= 0 && !userMatchesPeopleSearch(user); }).length; // CHANGE
        if (hiddenGrantCount) {
            const hidden = document.createElement("div");
            hidden.style.cssText = "color:var(--trellis-warning,#92400E);background:var(--trellis-warning-soft,#FFFBEB);border:1px solid #FDE68A;border-radius:3px;padding:4px 6px;margin:6px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            hidden.textContent = hiddenGrantCount + " granted " + (hiddenGrantCount === 1 ? "user is" : "users are") + " hidden by the current filter.";
            box.appendChild(hidden);
        }
        if (!visibleGrantUsers.length) {
            const empty = document.createElement("div");
            empty.style.cssText = "color:var(--trellis-surface-muted,#6B7280);padding:6px 0;border-top:1px solid var(--trellis-surface-border,#F3F4F6);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            empty.textContent = "No access rows match the current filter.";
            box.appendChild(empty);
        }
        visibleGrantUsers.forEach(function (user) {
            const access = accessDisplayForUser(cell, summary, user);
            const grant = { userId: user.id, preset: access.preset, capabilities: access.capabilities };
            const directlyGranted = access.directlyGranted;
            const teamDerived = !!access.derivedGrant && !directlyGranted; // NEW
            const row = document.createElement("div");
            row.className = "trellis-users-access-row";
            row.setAttribute("data-trellis-users-user-id", user.id);
            row.style.cssText = "border-top:1px solid var(--trellis-surface-border,#F3F4F6);padding:6px 0;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const head = document.createElement("div");
            head.style.cssText = "display:grid;grid-template-columns:minmax(70px,1fr) 130px auto;gap:6px;align-items:center;";
            const name = document.createElement("div");
            name.textContent = user.name;
            if (directlyGranted) appendGrantedBadge(name);
            if (teamDerived) appendTeamDerivedBadge(name, access.derivedGrant); // NEW
            if (access.inheritedSource) appendInheritedBadge(name, access.inheritedSource, access.inheritedGrant);
            if (plots.length) {
                const core = window.TrellisPermissionCore;
                const gardenKey = permissionCellKey(plotScope), at = nowMs();
                const managesGarden = core.authorize(plotState, user.id, 'manageContent', gardenKey, at).allowed;
                const growsHere = core.authorize(plotState, user.id, 'createPlanting', gardenKey, at).allowed;
                const full = [], own = [];
                for (const bed of plots) {
                    const key = permissionCellKey(bed), fact = plotState.cells[key];
                    const label = cellDisplayLabel(bed, 'Bed ' + bed.id);
                    if (managesGarden || core.bedGrant(plotState, user.id, fact)) full.push(label);
                    else if (growsHere) own.push(label);
                }
                for (const [caption, labels] of [['All plantings in ',full],['Own plantings in ',own]]) if (labels.length) {
                    const line = document.createElement('div');
                    line.textContent = caption + labels.join(', ');
                    name.appendChild(line);
                }
            }
            head.appendChild(name);
            const presetSelect = makePresetSelect(grant.preset, function (preset) { // CHANGE
                const result = setScopeGrant(cell, { userId: user.id, preset, capabilities: getAccessSummary(cell).directGrants?.find(grant => grant.userId === user.id)?.capabilities }); // CHANGE
                if (!result.ok) showStatus(result.reason);
            }); // CHANGE
            presetSelect.disabled = teamDerived; // NEW
            presetSelect.title = teamDerived ? "Team-derived access is edited from team permission mode." : ""; // NEW
            head.appendChild(presetSelect); // CHANGE
            if (directlyGranted) { // CHANGE
                const grant = getScopeGrants(cell).find(grant => grant.userId === user.id && !grant.derived); // CHANGE
                appendExchangeGrants(row, cell, user.id, grant); // CHANGE
                appendCoordinationGrant(row, cell, user.id, grant); // CHANGE
            } // CHANGE
            const actionButton = makeButton(directlyGranted ? "Remove" : (teamDerived ? "Team" : "Apply"), function () { // CHANGE
                if (teamDerived) { showStatus("Team-derived access is edited from team permission mode."); return; } // NEW
                const result = directlyGranted ? removeScopeGrant(cell, user.id) : setScopeGrant(cell, { userId: user.id, preset: grant.preset || "visitor" });
                if (!result.ok) showStatus(result.reason);
                else if (directlyGranted && derivedGrantForUser(getAccessSummary(cell), user.id)) showStatus("Removed individual access. Team-derived access still applies."); // NEW
            }, directlyGranted ? "danger" : "neutral"); // CHANGE
            actionButton.disabled = teamDerived; // NEW
            actionButton.title = teamDerived ? "Team-derived access is edited from team permission mode." : directlyGranted ? "Remove this user\'s individual access grant; inherited access may still apply." : "Apply this user\'s selected access preset to this scope."; // CHANGE
            head.appendChild(actionButton); // CHANGE
            row.appendChild(head);
            box.appendChild(row);
        });
        parent.appendChild(box);
    }

    // Team views are projections of live cells. No positions, labels or derived counts are saved.
    function roleName(role) {
        const user = userById(getAttr(role, ATTR_ROLE_USER) || getAttr(role, ATTR_ROLE_ARCHIVED_USER));
        return user?.projectProfile?.displayName || user?.name || roleFieldTextValue(roleField(role, 'role_name')) || cellDisplayLabel(role, 'Role');
    }

    function teamRoster(moduleCell, targets) {
        const teams = teamSectionsForModule(moduleCell);
        const roles = [];
        traverseCells(moduleCell, role => { if (isRoleCard(role) && roleTeamModule(role) === moduleCell) roles.push(role); });
        const belongs = (role, section) => parentOf(role) === section ||
            (hasLink(role, cellId(section)) && hasLink(section, cellId(role)));
        const active = roles.filter(role => getAttr(role, ATTR_ROLE_INACTIVE) !== '1' &&
            (!isTeamSection(parentOf(role)) || isActiveTeamSection(parentOf(role))));
        const selected = !targets?.length || targets.includes(moduleCell) ? active :
            active.filter(role => targets.includes(role) || targets.some(section => isTeamSection(section) && belongs(role, section)));
        const selectedTeams = !targets?.length || targets.includes(moduleCell) ? teams : teams.filter(team => targets.includes(team));
        return { teams, roles, selected, selectedTeams, belongs };
    }

    function teamSectionsForModule(moduleCell) {
        return (modulesApi()?.teamSectionsInModule?.(moduleCell) ||
            allCellsMatching(cell => isTeamSection(cell) && parentTeamModuleForTeamSection(cell) === moduleCell))
            .filter(section => isActiveTeamSection(section) && !isUnassignedTeamSection(section));
    }

    /** Board companion teams remain assignable even before their first member joins. */
    function assignmentTeams(roster, companion) {
        const teams = new Map(), sections = new Map();
        function include(team) {
            if (!teams.has(team)) teams.set(team, {
                id: teamSectionIdForRead(team), cellId: cellId(team), name: cellDisplayLabel(team, 'Team'), ids: []
            });
            return teams.get(team);
        }
        if (companion) {
            sections.set(companion, teamSectionsForModule(companion));
            sections.get(companion).forEach(include);
        }
        for (const profile of roster) {
            const role = profile.cell;
            if (!profile.eligible || !isRoleCard(role) || getAttr(role, ATTR_ROLE_INACTIVE) === '1') continue;
            const moduleCell = roleTeamModule(role);
            if (!moduleCell || (isTeamSection(parentOf(role)) && !isActiveTeamSection(parentOf(role)))) continue;
            if (!sections.has(moduleCell)) sections.set(moduleCell, teamSectionsForModule(moduleCell));
            for (const team of sections.get(moduleCell)) {
                if (parentOf(role) === team || (hasLink(role, cellId(team)) && hasLink(team, cellId(role)))) include(team).ids.push(profile.id);
            }
        }
        return [...teams.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    }

    function taskAccessWarnings(assignments) {
        if (!isEnabled() || !assignments.some(entry => entry.roles.length)) return [];
        const warnings = new Set(), at = nowMs();
        try {
            const policy = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false));
            for (const { card, roles } of assignments) for (const role of roles) {
                const user = getAttr(role, ATTR_ROLE_USER);
                if (!user) warnings.add(roleName(role) + ' has no linked user');
                else if (!window.TrellisPermissionCore.authorize(policy, user, 'moveTask', permissionCellKey(card), at).allowed)
                    warnings.add(roleName(role) + ' lacks access to complete ' + cellDisplayLabel(card, 'this task'));
            }
        } catch (_) { warnings.add('Task access could not be verified.'); }
        return [...warnings];
    }

    function teamText(parent, text, style = '') {
        const node = document.createElement('div');
        node.style.cssText = 'overflow-wrap:anywhere;line-height:1.45;' + style;
        node.textContent = text;
        parent.appendChild(node);
        return node;
    }

    // Keep annotations outside the model, so turning them on never changes saved geometry.
    let showTeamCounts = true;
    function appendTeamSummary(parent, moduleCell, targets) {
        const { selected, teams, roles, selectedTeams, belongs } = teamRoster(moduleCell, targets);
        const tasks = graph.__trellisTaskManager?.teamWorkload?.(roles, teams.map(teamSectionIdForRead)) || [];
        const counts = (items, sections = []) => {
            const ids = new Set(items.map(cellId)), teamIds = new Set(sections.map(teamSectionIdForRead));
            // An overlapping member sees all their work, but one team's work does not belong to another.
            const work = tasks.filter(task => (teamIds.size ? task.direct : task.assignees).some(id => ids.has(id)) ||
                task.teams.some(team => teamIds.has(team.id)));
            const overdue = work.filter(task => task.overdue).length;
            return work.length + ' open' + (overdue ? ' · ' + overdue + ' overdue' : '');
        };
        const role = targets.length === 1 && isRoleCard(targets[0]) ? targets[0] : null;
        const linked = items => new Set(items.map(item => getAttr(item, ATTR_ROLE_USER)).filter(Boolean)).size;
        const roleStatus = item => {
            if (getAttr(item, ATTR_ROLE_INACTIVE) === '1') return 'Archived';
            const extra = teams.filter(team => team !== parentOf(item) && belongs(item, team));
            return [getAttr(item, ATTR_ROLE_USER) ? 'Linked' : 'Vacant', ...extra.map(team => cellDisplayLabel(team, 'Team'))].join(' · ');
        };
        const text = role ? roleStatus(role) : linked(selected) + ' linked · ' + selected.length + ' roles';
        teamText(parent, text + ' · ' + counts(selected, selectedTeams), 'max-width:220px;font-size:11px');
        const layer = document.createElement('div');
        layer.className = 'trellis-team-summaries';
        layer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:10000';
        graph.container?.appendChild(layer);
        graph.__trellisOverlayVisibility?.mark(layer);
        const entries = [];
        for (const team of teams) {
            const members = roles.filter(item => belongs(item, team) && getAttr(item, ATTR_ROLE_INACTIVE) !== '1');
            entries.push([team, linked(members) + ' linked · ' + counts(members, [team]), true]);
        }
        for (const item of roles) entries.push([item, roleStatus(item) + ' · ' + counts([item]), false]);
        function position() {
            clearNode(layer);
            if (!showTeamCounts) return;
            const view = graph.getView?.() || graph.view;
            for (const [item, label, section] of entries) {
                const state = view?.getState?.(item);
                if (!state || state.width < (section ? 215 : 115)) continue;
                const right = state.x + state.width - 4;
                const top = section ? state.y + 3 : state.y + state.height - 7;
                const badge = teamText(layer, label, 'position:absolute;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;padding:1px 5px;border:1px solid var(--trellis-surface-border,#c3c8cd);border-radius:4px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#333);font:11px Arial;transform:translateX(-100%)');
                badge.style.left = right + 'px';
                badge.style.top = top + 'px';
                badge.style.maxWidth = Math.floor(state.width * (section ? 0.53 : 0.94)) + 'px';
                const baseWidth = state.width;
                graph.__trellisOverlayViewport?.track(badge, (project, ratio) => {
                    const width = baseWidth * ratio, point = project(right + 4, top - (section ? 3 : -7));
                    badge.style.visibility = width < (section ? 215 : 115) ? 'hidden' : '';
                    badge.style.maxWidth = Math.floor(width * (section ? .53 : .94)) + 'px';
                    graph.__trellisOverlayViewport.move(badge, point.x - 4, point.y + (section ? 3 : -7));
                });
            }
        }
        const label = document.createElement('label'), toggle = document.createElement('input');
        label.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:11px';
        toggle.type = 'checkbox';
        toggle.checked = showTeamCounts;
        toggle.addEventListener('change', () => { showTeamCounts = toggle.checked; position(); });
        label.append(toggle, document.createTextNode('Show team summaries'));
        parent.appendChild(label);
        position();
        return { position, remove: () => layer.remove() };
    }

    let teamWorkspace = null;
    function openTeamWorkspace(moduleCell, targets, action) {
        if (!isTeamModule(moduleCell)) return;
        if (teamWorkspace) closeAccessDialog(teamWorkspace);
        const tasks = action === 'tasks', role = targets?.length === 1 && isRoleCard(targets[0]) ? targets[0] : null;
        const section = targets?.length === 1 && isTeamSection(targets[0]) ? targets[0] : null;
        const shell = makeAccessDialogShell(tasks ? 'Team workload' : role ? 'Manage teams' : 'Manage members', 500);
        if (!shell) return;
        const { box, overlay } = shell, actor = currentUserId, file = ui.getCurrentFile?.();
        overlay.setAttribute('role','dialog');
        overlay.setAttribute('aria-modal','true');
        overlay.setAttribute('aria-label', tasks ? 'Team workload' : role ? 'Manage teams' : 'Manage members');
        teamWorkspace = overlay;
        overlay.classList.add('trellis-team-workspace');
        box.style.maxHeight = 'calc(100vh - 90px)';
        box.style.overflow = 'auto';
        const valid = () => actor === currentUserId && file === ui.getCurrentFile?.() &&
            model.getCell(cellId(moduleCell)) === moduleCell && (targets || []).every(item =>
                model.getCell(cellId(item)) === item && (isRoleCard(item) ? roleTeamModule(item) : parentTeamModuleForTeamSection(item)) === moduleCell);
        const close = () => closeAccessDialog(overlay);
        const run = fn => {
            if (!valid()) { close(); return; }
            feedback.textContent = '';
            const result = fn();
            if (result?.ok === false) { feedback.textContent = result.reason; return; }
            if (teamWorkspace === overlay) render();
        };
        teamText(box, (targets?.length ? targets : [moduleCell]).map(item =>
            isRoleCard(item) ? roleName(item) : cellDisplayLabel(item, 'Team')).join(', '), 'font-weight:bold;margin-bottom:8px');
        const search = makeInput('search', tasks ? 'Search tasks, boards or people' : 'Search members, teams or roles');
        search.setAttribute('aria-label', search.placeholder);
        box.appendChild(search);
        const feedback = teamText(box, '', 'color:var(--trellis-warning,#a04714)');
        feedback.setAttribute('role', 'status');
        const list = teamText(box, '');
        const footer = teamText(box, '', 'display:flex;flex-wrap:wrap;gap:6px;margin-top:10px');
        const garden = model.getCell(getAttr(moduleCell, ATTR_TEAM_GARDEN_MODULE));
        const invite = ui.actions?.get?.('trellisShareGardenProject');
        if (!tasks && invite && garden) footer.appendChild(makeButton('Invite to garden', () => run(() => {
            close(); graph.setSelectionCell(garden); invite.funct();
        }), 'add', 'Invite through Share. Assign team membership after acceptance.'));
        footer.appendChild(makeButton('Set Permissions', () => run(() => {
            close(); openTeamPermissionMode(moduleCell, targets);
        }), 'open'));
        footer.appendChild(makeButton(tasks ? 'Manage members' : 'View Tasks', () => run(() => {
            close(); openTeamWorkspace(moduleCell, targets, tasks ? 'members' : 'tasks');
        }), 'open'));
        if (window.TrellisMemberHub) footer.appendChild(makeButton('Member Hub', () => { close(); window.TrellisMemberHub.open(ui); }, 'open'));
        const row = (title, detail) => {
            const line = teamText(list, '', 'display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--trellis-surface-border,#ccc);padding:9px 0');
            const text = teamText(line, '', 'flex:1;min-width:0');
            teamText(text, title, 'font-weight:bold');
            teamText(text, detail, 'color:var(--trellis-surface-muted,#666)');
            return line;
        };
        const membership = (line, member, team, belongs) => {
            if (parentOf(member) === team) { teamText(line, 'Primary'); return; }
            const has = belongs(member, team);
            const button = makeButton(has ? 'Remove' : 'Add', () => run(() => setRoleCardSecondaryTeam(member, team, !has)),
                has ? 'danger' : 'add', 'Change secondary membership only');
            button.disabled = !canManageTeamMembership(member);
            line.appendChild(button);
        };
        function render() {
            if (!valid()) { close(); return; }
            const top = box.scrollTop;
            clearNode(list);
            const query = search.value.toLowerCase().trim();
            const matches = (...values) => values.join(' ').toLowerCase().includes(query);
            const { roles, selected, teams, selectedTeams, belongs } = teamRoster(moduleCell, targets);
            if (tasks) {
                const manager = graph.__trellisTaskManager, workload = manager?.teamWorkload?.(selected, selectedTeams.map(teamSectionIdForRead)) || [];
                const byId = new Map(selected.map(item => [cellId(item), item]));
                const counts = new Map();
                for (const task of workload) for (const id of task.assignees) counts.set(id, (counts.get(id) || 0) + 1);
                teamText(list, workload.length + ' open · ' + workload.filter(task => task.overdue).length + ' overdue', 'font-weight:bold;margin-top:6px');
                teamText(list, selected.map(item => roleName(item) + ' (' + (counts.get(cellId(item)) || 0) + ')').join(' · '));
                const warnings = taskAccessWarnings(workload.map(task => ({ card: task.card, roles: task.assignees.map(id => byId.get(id)) })));
                if (warnings.length) teamText(list, warnings.join(' · '), 'color:var(--trellis-warning,#a04714)');
                let found = 0;
                for (const task of workload) {
                    const names = [...task.teams.filter(team => selectedTeams.some(item => teamSectionIdForRead(item) === team.id)).map(team => team.name),
                        ...task.assignees.map(id => roleName(byId.get(id)))].join(', ');
                    if (!matches(task.title, task.board, names)) continue;
                    found++;
                    const line = row(task.title, task.board + ' · ' + names);
                    teamText(line, (task.overdue ? 'Overdue · ' : '') + (task.date || 'Unscheduled'), task.overdue ? 'color:var(--trellis-warning,#a04714)' : '');
                    line.appendChild(makeButton('Open', () => run(() => { close(); manager.openTaskCard(task.card); }), 'open'));
                }
                if (!found) teamText(list, query ? 'No matching tasks.' : 'No open tasks assigned.');
            } else {
                if (role && getAttr(role, ATTR_ROLE_INACTIVE) !== '1') {
                    const line = row(roleName(role), 'Linked Trellis user');
                    const select = document.createElement('select');
                    select.setAttribute('aria-label', 'Linked Trellis user');
                    select.style.maxWidth = '55%';
                    for (const user of [{ id: '', name: 'No linked user' }, ...listUsers().filter(user => !user.disabled)]) {
                        const option = document.createElement('option');
                        option.value = user.id; option.textContent = user.name; select.appendChild(option);
                    }
                    select.value = getAttr(role, ATTR_ROLE_USER) || '';
                    select.disabled = !canManageTeamMembership(role);
                    line.appendChild(select);
                    const link = makeButton(select.value ? 'Update link' : 'Link User', () => run(() => setUserRoleCard(select.value, role)), 'open');
                    link.disabled = select.disabled; line.appendChild(link);
                    for (const team of teams) {
                        const name = cellDisplayLabel(team, 'Team');
                        if (matches(name)) membership(row(name, belongs(role, team) ? 'Member' : 'Available'), role, team, belongs);
                    }
                } else for (const member of role ? [role] : roles) {
                    const name = roleName(member), title = roleFieldTextValue(roleField(member, 'role_title'));
                    const groups = teams.filter(team => belongs(member, team)).map(team => cellDisplayLabel(team, 'Team'));
                    if (!matches(name, title, ...groups)) continue;
                    const archived = getAttr(member, ATTR_ROLE_INACTIVE) === '1';
                    const state = archived ? 'Archived' : getAttr(member, ATTR_ROLE_USER) ? 'Linked' : 'Vacant';
                    const line = row(name, [state, title, ...groups].filter(Boolean).join(' · '));
                    if (archived) {
                        const id = getAttr(member, ATTR_ROLE_ARCHIVED_USER);
                        if (garden && id && canManageScopeGrants(garden) && userById(id)) {
                            const preset = archivedGardenPresetForUi(garden, id);
                            line.appendChild(makeButton('Restore as ' + presetLabel(preset), () => run(() => {
                                close(); reviewTeamGrants([garden], [{ type: 'role', cell: member, id: cellId(member), label: name, userId: id, restore: true }], preset);
                            }), 'open'));
                        }
                    } else {
                        if (teams.includes(section)) membership(line, member, section, belongs);
                        line.appendChild(makeButton(getAttr(member, ATTR_ROLE_USER) ? 'Teams' : 'Link User', () => run(() => {
                            close(); openTeamWorkspace(moduleCell, [member], 'members');
                        }), 'open'));
                    }
                }
                if (!list.childNodes.length) teamText(list, query ? 'No matches.' : 'Add a role to get started.');
            }
            box.scrollTop = top;
        }
        search.addEventListener('input', render);
        const changed = () => { if (teamWorkspace === overlay) render(); };
        const escape = event => { if (event.key === 'Escape' && !membershipPreview) close(); };
        document.addEventListener('keydown', escape);
        model.addListener(mxEvent.CHANGE, changed);
        window.addEventListener?.('trellisUsersSessionChanged', changed);
        overlay.__trellisOnClose = () => {
            document.removeEventListener('keydown', escape);
            model.removeListener?.(changed);
            window.removeEventListener?.('trellisUsersSessionChanged', changed);
            if (teamWorkspace === overlay) teamWorkspace = null;
        };
        document.body.appendChild(overlay);
        render();
        search.focus();
    }

    usersDisposers.push(() => { if (teamWorkspace) closeAccessDialog(teamWorkspace); });

    function selectedTeamPermissionSubjects(teamModule) {
        const selections = selectedCells(); // NEW
        return selections.filter(function (cell) { // NEW
            if (isTeamSection(cell)) return parentTeamModuleForTeamSection(cell) === teamModule && isActiveTeamSection(cell) && !isUnassignedTeamSection(cell); // NEW
            if (!isRoleCard(cell)) return false; // NEW
            return roleTeamModule(cell) === teamModule; // NEW
        }).map(subjectForCell).filter(Boolean); // NEW
    }

    function parentTeamModuleForTeamSection(section) {
        const modules = modulesApi(); // NEW
        if (modules && typeof modules.parentTeamModuleForSection === "function") return modules.parentTeamModuleForSection(section); // NEW
        let cursor = parentOf(section); // NEW
        while (cursor) { if (isTeamModule(cursor)) return cursor; cursor = parentOf(cursor); } // NEW
        return null; // NEW
    }

    function roleTeamModule(roleCard) {
        let cursor = parentOf(roleCard); // NEW
        while (cursor) { if (isTeamModule(cursor)) return cursor; cursor = parentOf(cursor); } // NEW
        return null; // NEW
    }

    function subjectForCell(cell) {
        if (isTeamSection(cell)) return { type: "team", id: teamSectionIdForRead(cell), cell, label: cellDisplayLabel(cell, "Team") }; // NEW
        if (isRoleCard(cell)) return { type: "role", id: cellId(cell), cell, userId: getAttr(cell, ATTR_ROLE_USER) || "", label: cellDisplayLabel(cell, roleName(cell)) }; // NEW
        return null; // NEW
    }

    function allTeamPermissionSubjects(teamModule) {
        const { teams, selected } = teamRoster(teamModule, null);
        return [...teams, ...selected].map(subjectForCell).filter(Boolean);
    }

    function linkedNeighborModulesForTeam(teamModule) {
        const modules = []; // NEW
        const seen = new Set(); // NEW
        function add(cell) { if (cell && isModuleCell(cell) && !seen.has(cellId(cell))) { seen.add(cellId(cell)); modules.push(cell); } } // NEW
        const gardenId = getAttr(teamModule, ATTR_TEAM_GARDEN_MODULE); // NEW
        const garden = gardenId && model.getCell ? model.getCell(gardenId) : null; // NEW
        if (garden) { // NEW
            add(garden); // NEW
            add(teamModule); // NEW
            add(model.getCell && model.getCell(getAttr(garden, ATTR_GARDEN_TASK_MODULE))); // NEW
            add(model.getCell && model.getCell(getAttr(garden, "roadmap_module_id"))); // NEW
        } // NEW
        String(getAttr(teamModule, "linkedTo") || "").split(",").map(function (part) { return part.trim(); }).filter(Boolean).forEach(function (id) { // NEW
            const linked = model.getCell && model.getCell(id); // NEW
            if (linked && isModuleCell(linked) && hasLink(linked, cellId(teamModule))) add(linked); // NEW
        }); // NEW
        return modules; // NEW
    }

    function scopeChildrenForModule(moduleCell) {
        const out = []; // NEW
        traverseCells(moduleCell, function (cell) { // NEW
            if (cell !== moduleCell && eligibleScopeType(cell)) out.push(cell); // NEW
        }); // NEW
        return out; // NEW
    }

    function linkedPermissionScopeGroups(teamModule) {
        return linkedNeighborModulesForTeam(teamModule).map(function (moduleCell) { // NEW
            return { moduleCell, scopes: [moduleCell].concat(scopeChildrenForModule(moduleCell)) }; // NEW
        }); // NEW
    }

    function permissionScopeForSelection(cell) {
        return nearestAncestorMatching(cell, function (candidate) { return !!eligibleScopeType(candidate); }); // NEW
    }

    function selectedPermissionScopes() {
        const seen = new Set(); // NEW
        return selectedCells().map(permissionScopeForSelection).filter(Boolean).filter(function (scope) { // NEW
            const id = cellId(scope); // NEW
            if (!id || seen.has(id)) return false; // NEW
            seen.add(id); // NEW
            return true; // NEW
        }); // NEW
    }

    function selectedTeamPermissionScopes(teamModule) {
        const allowed = new Set(); // NEW
        linkedPermissionScopeGroups(teamModule).forEach(function (group) { group.scopes.forEach(function (scope) { allowed.add(cellId(scope)); }); }); // NEW
        return selectedPermissionScopes().filter(function (scope) { return allowed.has(cellId(scope)); }); // NEW
    }

    function subjectMatchesGrant(subject, grant) {
        if (!subject || !grant || grant.derived) return false; // NEW
        if (subject.type === "team") return grant.subjectType === "team" && grant.teamId === subject.id; // NEW
        return subject.type === "role" && !!subject.userId && grant.subjectType === "user" && grant.userId === subject.userId; // NEW
    }

    function subjectsGrantedOnScopes(teamModule, scopes) {
        const available = allTeamPermissionSubjects(teamModule); // NEW
        const keys = new Set(); // NEW
        const out = []; // NEW
        available.forEach(function (subject) { // NEW
            const matched = (scopes || []).some(function (scope) { return grantsFromAttr(scope).some(function (grant) { return subjectMatchesGrant(subject, grant); }); }); // NEW
            const key = subject.type + ":" + subject.id; // NEW
            if (matched && !keys.has(key)) { keys.add(key); out.push(subject); } // NEW
        }); // NEW
        return out; // NEW
    }

    function defaultTeamPermissionSubjects(teamModule) {
        const selectedSubjects = selectedTeamPermissionSubjects(teamModule); // NEW
        if (selectedSubjects.length) return selectedSubjects; // NEW
        return subjectsGrantedOnScopes(teamModule, selectedTeamPermissionScopes(teamModule)); // NEW
    }

    function resetTeamPermissionSubjectsFromSelection() {
        if (!teamPermissionMode || teamPermissionMode.subjectTouched) return; // NEW
        teamPermissionMode.subjectKeys = new Set(defaultTeamPermissionSubjects(teamPermissionMode.teamModule).map(function (subject) { return subject.type + ":" + subject.id; })); // NEW
    }

    function resetTeamPermissionScopesFromSelection() {
        if (!teamPermissionMode || teamPermissionMode.scopeTouched) return; // NEW
        teamPermissionMode.scopeIds = new Set(selectedTeamPermissionScopes(teamPermissionMode.teamModule).map(cellId)); // NEW
    }

    function scopeHasManualGrant(scope) {
        return grantsFromAttr(scope).some(function (grant) { return !grant.derived; }); // NEW
    }

    function subjectHasGrantInGroups(teamModule, subjects) {
        const active = subjects || []; // NEW
        if (!active.length) return false; // NEW
        return linkedPermissionScopeGroups(teamModule).some(function (group) { // NEW
            return group.scopes.some(function (scope) { return grantsFromAttr(scope).some(function (grant) { return active.some(function (subject) { return subjectMatchesGrant(subject, grant); }); }); }); // NEW
        }); // NEW
    }

    function teamPermissionActionLabel(teamModule) {
        const selections = selectedCells(); // NEW
        if (selections.length > 1) return "Add/Change Permissions (Selection)"; // NEW
        const scopes = selectedTeamPermissionScopes(teamModule); // NEW
        if (scopes.length) return scopes.some(scopeHasManualGrant) ? "Change Permissions" : "Add Permissions"; // NEW
        return subjectHasGrantInGroups(teamModule, selectedTeamPermissionSubjects(teamModule)) ? "Change Permissions" : "Add Permissions"; // NEW
    }

    function explainTeamAccess(state, userId, key, at) {
        const core = window.TrellisPermissionCore;
        const access = core.membershipAccess(state, userId, key, at);
        const sources = core.accessSources(state, userId, key, at).map(source => {
            if (source.kind === 'team') {
                const team = teamSectionForId(source.teamId);
                return (team ? cellDisplayLabel(team, 'Team') : source.teamId) +
                    (source.key !== key ? ' via ' + source.label : '');
            }
            if (source.kind === 'inherited') return 'Inherited from ' + source.label;
            return { administrator: usesProjectOwnership() ? 'Project Owner' : 'Project administrator', ownership: 'Owner', open: 'Open access', individual: 'Individual' }[source.kind];
        });
        return access.label + (sources.length ? ' · ' + [...new Set(sources)].join(', ') : '');
    }

    function appendEffectiveAccess(parent, scope, subjects, state) {
        if (!state || !subjects.length) return;
        const key = permissionCellKey(scope);
        const details = teamText(parent, '', 'grid-column:2/-1;font-size:11px;color:var(--trellis-surface-muted,#666)');
        if (!state.cells[key]) { details.textContent = 'Access pending confirmation'; return; }
        for (const subject of subjects) {
            if (subject.type === 'team') {
                const count = Object.values(state.memberships).filter(ids => ids.includes(subject.id)).length;
                teamText(details, subject.label + ' · ' + count + ' linked');
            } else if (subject.userId) {
                teamText(details, subject.label + ' · Effective access · ' + explainTeamAccess(state, subject.userId, key, nowMs()));
            } else teamText(details, 'Link a user before assigning individual access.');
        }
    }

    // Plan each grant against the same prior authority. Nothing is written while reviewing.
    function teamGrantPlan(scopes, subjects, preset) {
        const represented = permissionSnapshotFor([], false), policy = acceptedPermissionSnapshot(represented);
        // A shared window may display old XML. Base the review on the same accepted facts as authorization.
        const before = policy === represented ? represented : window.TrellisPermissionCore.snapshot({
            store: policy.store, provisionalUsers: policy.provisionalUsers, plotAccess: policy.plotAccess,
            cells: [...Object.values(policy.cells), ...Object.values(represented.cells).filter(cell => !policy.cells[cell.key])]
        });
        const core = window.TrellisPermissionCore, updates = new Map(), archives = [], actor = currentUserId;
        const direct = new Set(), teamIds = new Set(), touched = new Map();
        const synchronized = new Set();
        const stale = 'Team membership or permissions changed. Reopen the selection and try again.';
        function project(cell, attributes) {
            const key = permissionCellKey(cell);
            if (!before.cells[key]) throw new Error(stale);
            touched.set(key, { ...before.cells[key], attributes: { ...before.cells[key].attributes, ...attributes } });
        }
        for (const subject of subjects) {
            const cell = subject.cell;
            if (model.getCell(cellId(cell)) !== cell) throw new Error(stale);
            if (subject.type === 'team') {
                if (!isActiveTeamSection(cell) || isUnassignedTeamSection(cell) || teamSectionIdForRead(cell) !== subject.id) throw new Error(stale);
                teamIds.add(subject.id);
            } else {
                if (!subject.userId || !userById(subject.userId) ||
                    getAttr(cell, subject.restore ? ATTR_ROLE_ARCHIVED_USER : ATTR_ROLE_USER) !== subject.userId) throw new Error(stale);
                direct.add(subject.userId);
            }
        }
        for (const scope of scopes) {
            if (model.getCell(cellId(scope)) !== scope || !canManageScopeGrants(scope)) throw new Error('You cannot manage access to this area.');
            const previous = grantsFromAttr(scope);
            let next = previous.slice(), changed = false, individual = false;
            for (const subject of subjects) {
                const prior = previous.find(grant => subjectMatchesGrant(subject, grant));
                if ((prior?.preset || 'none') === preset) continue;
                const grant = preset === 'none' ? null : normalizeGrant({
                    preset, capabilities: prior?.capabilities,
                    ...(subject.type === 'team' ? { subjectType: 'team', teamId: subject.id } : { userId: subject.userId })
                });
                if (subject.type === 'role') {
                    const decision = coordinationGrantDecision(scope, prior, grant);
                    if (!decision.ok) throw new Error(decision.reason);
                    individual = true;
                    if (isGardenModule(scope)) {
                        if (!grant) {
                            for (const role of roleCardsForGardenUser(scope, subject.userId)) {
                                project(role, { [ATTR_ROLE_USER]: '', [ATTR_ROLE_INACTIVE]: '1' });
                                archives.push(roleName(role) + ' will be archived and unlinked.');
                            }
                        } else {
                            const role = archivedGardenRoleCardForUi(scope, subject.userId);
                            if (role && getAttr(role, ATTR_ROLE_INACTIVE) === '1') {
                                project(role, { [ATTR_ROLE_USER]: subject.userId, [ATTR_ROLE_INACTIVE]: '' });
                                archives.push(roleName(role) + ' will be restored.');
                            }
                        }
                    }
                }
                next = next.filter(item => !subjectMatchesGrant(subject, item) && !(item.derived && item.userId === subject.userId));
                if (grant) next.push(grant);
                changed = true;
            }
            if (!changed) continue;
            const raw = next.length ? JSON.stringify(next.map(publicGrant)) : '';
            updates.set(scope, { previous, next, individual });
            project(scope, { [ATTR_ACCESS_GRANTS]: raw });
        }
        for (const [scope, change] of updates) if (change.individual && isGardenModule(scope)) {
            const modules = modulesApi(), roadmap = model.getCell(getAttr(scope, 'roadmap_module_id'));
            const companions = [modules?.findExistingCompanionTeam?.(scope), modules?.findExistingCompanionTask?.(scope),
                roadmap && getAttr(roadmap, 'roadmap_garden_module_id') === cellId(scope) ? roadmap : null];
            for (const companion of companions.filter(Boolean)) {
                // Companion synchronization applies the same subjects and preset to the whole module.
                // Do not write a second copy derived from its previous grants.
                synchronized.add(companion);
                const raw = touched.get(permissionCellKey(scope)).attributes[ATTR_ACCESS_GRANTS];
                project(companion, { [ATTR_ACCESS_GRANTS]: core.companionGrants(raw) });
            }
        }
        const after = core.snapshot({ store: before.store, provisionalUsers: before.provisionalUsers, plotAccess: before.plotAccess,
            cells: Object.values(before.cells).map(cell => touched.get(cell.key) || cell) });
        const affected = before.store.users.filter(user => !user.disabled && (direct.has(user.id) ||
            before.memberships[user.id]?.some(id => teamIds.has(id))));
        return { before, after, affected, synchronized, updates, archives, actor, version: [membershipVersion(represented), policy === represented ? null : membershipVersion(policy)] };
    }

    let grantReview = null;
    function reviewTeamGrants(scopes, subjects, preset) {
        if (!subjects.length || !scopes.length || grantReview) return;
        const file = ui.getCurrentFile?.(), root = model.getRoot(), mode = teamPermissionMode;
        const shell = makeAccessDialogShell('Review permission changes', 520);
        const { overlay, box } = shell;
        grantReview = overlay;
        overlay.classList.add('trellis-team-grant-review');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Review permission changes');
        box.style.maxHeight = 'calc(100vh - 90px)';
        box.style.overflow = 'auto';
        overlay.__trellisOnClose = () => {
            grantReview = null;
            if (mode && teamPermissionMode === mode) refreshTeamPermissionMode();
        };
        document.body.appendChild(overlay);
        const error = teamText(box, '', 'color:var(--trellis-warning,#a04714)');
        error.setAttribute('role', 'alert');
        let plan;
        try { plan = teamGrantPlan(scopes, subjects, preset); }
        catch (e) { error.textContent = e.message; return; }
        if (!plan.updates.size) { teamText(box, 'No grant changes.'); return; }
        const at = nowMs();
        if (plan.synchronized.size) teamText(box, 'Garden access will also synchronize with ' +
            [...plan.synchronized].map(cell => cellDisplayLabel(cell, 'Companion module')).join(', ') + '.');
        teamText(box, subjects.map(subject => subject.label).join(', ') + ' · ' +
            (preset === 'none' ? 'Remove direct grants' : presetLabel(preset)), 'font-weight:bold');
        for (const warning of plan.archives) teamText(box, warning, 'color:var(--trellis-warning,#a04714)');
        const candidates = plan.synchronized.size ? plan.before.store.users.filter(user => !user.disabled) : plan.affected;
        for (const scope of allPermissionScopes()) {
            const key = permissionCellKey(scope), primary = plan.updates.has(scope);
            const lines = [];
            for (const user of candidates) {
                const from = explainTeamAccess(plan.before, user.id, key, at);
                const to = explainTeamAccess(plan.after, user.id, key, at);
                const unchanged = JSON.stringify(window.TrellisPermissionCore.membershipAccess(plan.before, user.id, key, at)) ===
                    JSON.stringify(window.TrellisPermissionCore.membershipAccess(plan.after, user.id, key, at));
                if ((primary && plan.affected.includes(user)) || from !== to || !unchanged) lines.push(user.name + ' · ' + (unchanged ? 'Unchanged · ' + to : from + ' → ' + to));
            }
            if (primary || lines.length) {
                teamText(box, cellDisplayLabel(scope, eligibleScopeType(scope)), 'margin-top:10px;font-weight:bold');
                for (const line of lines) teamText(box, line, 'padding:5px 0;border-bottom:1px solid var(--trellis-surface-border,#ddd)');
            }
        }
        if (!plan.affected.length) teamText(box, 'No linked members. The team grant will apply to future members.');
        const footer = teamText(box, '', 'display:flex;gap:8px;justify-content:flex-end;margin-top:12px');
        footer.appendChild(makeButton('Cancel', () => closeAccessDialog(overlay), 'close'));
        const apply = makeButton('Apply changes', () => {
            try {
                const fresh = teamGrantPlan(scopes, subjects, preset);
                if (grantReview !== overlay || ui.getCurrentFile?.() !== file || model.getRoot() !== root || currentUserId !== plan.actor ||
                    mode !== teamPermissionMode || fresh.version.some((value, i) => value !== plan.version[i]))
                    throw new Error('The project changed. Close this review and try again.');
                const internal = graph[INTERNAL_FLAG];
                graph[INTERNAL_FLAG] = true;
                model.beginUpdate();
                const edit = model.currentEdit, start = edit?.changes?.length;
                try {
                    for (const [cell, change] of fresh.updates) {
                        if (fresh.synchronized.has(cell)) continue;
                        setGrantsAttr(cell, change.next);
                        if (change.individual) {
                            syncGardenRoleCardsForGrantChange(cell, change.previous, change.next);
                            syncCompanionAccessIfGarden(cell);
                        }
                    }
                    syncTeamDerivedGrants();
                } catch (failure) {
                    // Reverse only this batch before the model records an undo.
                    if (edit && Number.isInteger(start)) {
                        for (const change of edit.changes.splice(start).reverse()) change.execute();
                    }
                    throw failure;
                } finally {
                    try { model.endUpdate(); } finally { graph[INTERNAL_FLAG] = internal; }
                }
                if (edit?.__trellisUsersRejected) throw new Error(edit.__trellisUsersRejectedReason || 'The change was rejected.');
                closeAccessDialog(overlay);
                refreshPanel();
            } catch (e) { error.textContent = e.message; apply.disabled = true; }
        }, 'add');
        footer.appendChild(apply);
        footer.querySelector('button')?.focus();
    }

    function subjectCurrentPreset(scope, subject) {
        if (!scope || !subject) return "none"; // NEW
        if (subject.type === "team") { // NEW
            const grant = grantsFromAttr(scope).find(function (entry) { return entry.subjectType === "team" && entry.teamId === subject.id; }); // NEW
            return grant ? normalizePreset(grant.preset) : "none"; // NEW
        } // NEW
        if (!subject.userId) return "none"; // NEW
        const best = manualUserGrantForScope(scope, subject.userId); // NEW
        return best ? normalizePreset(best.preset) : "none"; // NEW
    }

    function subjectPresetDisplay(scope, subjects) {
        const list = subjects || []; // NEW
        if (!list.length) return "No subject"; // NEW
        const presets = Array.from(new Set(list.map(function (subject) { return subjectCurrentPreset(scope, subject); }))); // NEW
        if (presets.length > 1) return "Mixed"; // NEW
        return presets[0] === "none" ? "None" : presetLabel(presets[0]); // NEW
    }

    function setPermissionSubject(subject, checked) {
        if (!teamPermissionMode || !subject) return; // NEW
        const key = subject.type + ":" + subject.id; // NEW
        teamPermissionMode.pickedManually = true;
        teamPermissionMode.subjectTouched = true; // NEW
        if (checked) teamPermissionMode.subjectKeys.add(key); else teamPermissionMode.subjectKeys.delete(key); // NEW
        refreshTeamPermissionMode(); // NEW
    }

    function setPermissionScope(scope, checked) {
        if (!teamPermissionMode || !scope) return; // NEW
        const id = cellId(scope); // NEW
        if (!id) return; // NEW
        teamPermissionMode.scopeTouched = true; // NEW
        if (checked) teamPermissionMode.scopeIds.add(id); else teamPermissionMode.scopeIds.delete(id); // NEW
        refreshTeamPermissionMode(); // NEW
    }

    function selectPermissionScope(scope) {
        if (!scope) return; // NEW
        if (teamPermissionMode) teamPermissionMode.scopeIds.add(cellId(scope)); // NEW
        if (graph && typeof graph.setSelectionCell === "function") graph.setSelectionCell(scope); // NEW
        refreshTeamPermissionMode(); // NEW
    }

    function eventInPermissionBadgeControls(evt) {
        const target = evt && evt.target; // NEW
        return !!(target && target.closest && target.closest(".trellis-team-permission-badge-radios")); // NEW
    }

    function isTeamPermissionModeActive() {
        return !!teamPermissionMode; // NEW
    }

    function dispatchTeamPermissionModeChanged(active, teamModule) {
        if (!window || typeof window.dispatchEvent !== "function") return; // NEW
        const EventCtor = window.CustomEvent || window.Event; // NEW
        const teamModuleId = teamModule ? cellId(teamModule) : ""; // NEW
        try { window.dispatchEvent(new EventCtor(TEAM_PERMISSION_MODE_CHANGED_EVENT, { detail: { active: !!active, teamModuleId } })); } catch (_) { } // NEW
    }

    function closeTeamPermissionMode() {
        const closingTeamModule = teamPermissionMode && teamPermissionMode.teamModule; // NEW
        const wasActive = !!teamPermissionMode; // NEW
        teamPermissionMode = null; // NEW
        if (grantReview) closeAccessDialog(grantReview);
        if (teamPermissionOverlay && teamPermissionOverlay.parentNode) teamPermissionOverlay.parentNode.removeChild(teamPermissionOverlay); // NEW
        teamPermissionOverlay = null; // NEW
        if (teamPermissionBadgeHost && teamPermissionBadgeHost.parentNode) teamPermissionBadgeHost.parentNode.removeChild(teamPermissionBadgeHost); // NEW
        teamPermissionBadgeHost = null; // NEW
        if (wasActive) dispatchTeamPermissionModeChanged(false, closingTeamModule); // NEW
    }

    function makeAccessRadios(scope, subjects, compact) {
        const wrap = document.createElement("div"); // NEW
        wrap.className = compact ? "trellis-team-permission-badge-radios" : "trellis-team-permission-tree-radios"; // NEW
        wrap.style.cssText = "display:flex;gap:6px;align-items:center;flex-wrap:wrap;"; // NEW
        const allowed = canManageScopeGrants(scope);
        const disabled = !subjects.length || !allowed || subjects.some(subject => subject.type === 'role' && !subject.userId);
        const values = subjects.map(subject => subjectCurrentPreset(scope, subject));
        const groupName = (compact ? "trellis-badge-" : "trellis-perm-") + cellId(scope) + "-" + subjects.map(function (subject) { return subject.type + "-" + subject.id; }).join("_"); // NEW
        ["none", "visitor", "gardener", "coordinator"].forEach(function (preset) { // NEW
            const label = document.createElement("label"); // NEW
            label.style.cssText = "display:inline-flex;align-items:center;gap:2px;font-size:11px;white-space:nowrap;"; // NEW
            const input = document.createElement("input"); // NEW
            input.type = "radio"; // NEW
            input.name = groupName; // CHANGE
            input.value = preset; // NEW
            input.disabled = disabled;
            input.checked = values.length > 0 && values.every(function (value) { return value === preset; }); // NEW
            input.addEventListener("change", function () { // NEW
                if (!input.checked) return; // NEW
                reviewTeamGrants([scope], subjects, preset);
            }); // NEW
            label.appendChild(input); // NEW
            label.appendChild(document.createTextNode(preset === "none" ? "None" : presetLabel(preset))); // NEW
            wrap.appendChild(label); // NEW
        }); // NEW
        if (!compact && !allowed && isEnabled() && isLoggedIn()) {
            wrap.appendChild(makeButton('Request Access', () => openAccessRequestDialog(scope), 'open', 'Request access for yourself'));
        }
        return wrap;
    }

    function renderPermissionSubjectPicker(parent, subjects, active) {
        const box = document.createElement("div"); // NEW
        box.className = "trellis-team-permission-subject-picker"; // NEW
        box.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
        box.style.cssText = "border-bottom:1px solid var(--trellis-surface-border,#E5E7EB);padding-bottom:8px;margin-bottom:8px;"; // NEW
        const title = document.createElement("div"); // NEW
        title.textContent = 'Subjects · ' + active.length + ' selected'; // NEW
        title.style.cssText = "font-weight:700;margin-bottom:4px;"; // NEW
        box.appendChild(title); // NEW
        if (!subjects.length) { const empty = document.createElement("div"); empty.textContent = "No teams or role cards in this team module."; empty.style.color = "var(--trellis-surface-muted,#6B7280)"; box.appendChild(empty); } // NEW
        subjects.forEach(function (subject) { // NEW
            const label = document.createElement("label"); // NEW
            label.style.cssText = "display:flex;align-items:center;gap:6px;padding:2px 0;"; // NEW
            const input = document.createElement("input"); // NEW
            input.type = "checkbox"; // NEW
            input.checked = active.some(function (entry) { return entry.type === subject.type && entry.id === subject.id; }); // NEW
            input.addEventListener("change", function () { setPermissionSubject(subject, input.checked); }); // NEW
            label.appendChild(input); // NEW
            label.appendChild(document.createTextNode((subject.type === "team" ? "Team: " : "Role: ") + subject.label + (subject.type === "role" && !subject.userId ? " (unlinked)" : ""))); // NEW
            if (subject.type === 'role' && !subject.userId) {
                label.appendChild(makeButton('Link User', () => {
                    const moduleCell = teamPermissionMode.teamModule;
                    closeTeamPermissionMode();
                    openTeamWorkspace(moduleCell, [subject.cell], 'members');
                }, 'open'));
            }
            box.appendChild(label);
        });
        parent.appendChild(box);
    }

    function makeAccessRadiosForSelection(scopes, subjects) {
        const buttons = document.createElement('div');
        const disabled = scopes.some(scope => !canManageScopeGrants(scope)) || subjects.some(item => item.type === 'role' && !item.userId);
        for (const preset of ['none', 'visitor', 'gardener', 'coordinator']) {
            const button = makeButton(preset === 'none' ? 'None' : presetLabel(preset), () => reviewTeamGrants(scopes, subjects, preset), 'open');
            button.disabled = disabled;
            buttons.appendChild(button);
        }
        return buttons;
    }

    function renderPermissionTree(parent, groups, subjects) {
        const chosen = groups.flatMap(group => group.scopes).filter(scope => teamPermissionMode.scopeIds.has(cellId(scope)));
        if (chosen.length > 1 && subjects.length) {
            const bulk = teamText(parent, chosen.length + ' checked areas', 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0');
            bulk.appendChild(makeAccessRadiosForSelection(chosen, subjects));
        }
        const trigger = makeButton("Access scopes", function () { // NEW
            const popover = parent.querySelector(".trellis-team-permission-tree-popover"); // NEW
            if (popover) {
                teamPermissionMode.treeHidden = popover.style.display !== 'none';
                popover.style.display = teamPermissionMode.treeHidden ? 'none' : 'block';
            } // NEW
        }, "open", "Show or hide the tree of scopes whose permissions can be edited."); // NEW // CHANGE: explicit action tooltip.
        trigger.className = (trigger.className || "") + " trellis-team-permission-combobox"; // NEW
        parent.appendChild(trigger); // NEW
        const popover = document.createElement("div"); // NEW
        popover.className = "trellis-team-permission-tree-popover"; // NEW
        popover.setAttribute("role", "dialog"); // NEW
        popover.style.cssText = "display:block;margin-top:6px;max-height:320px;overflow:auto;border:1px solid var(--trellis-surface-border,#CBD5E1);border-radius:4px;background:var(--trellis-surface-base,#fff);padding:6px;"; // NEW
        if (teamPermissionMode.treeHidden) popover.style.display = 'none';
        const search = makeInput("search", "Search scopes");
        search.value = teamPermissionMode.query || ''; // NEW
        search.className = "trellis-team-permission-search"; // NEW
        search.style.cssText = "box-sizing:border-box;width:100%;margin-bottom:6px;padding:4px 6px;font:12px Arial,sans-serif;"; // NEW
        popover.appendChild(search); // NEW
        const list = document.createElement("div"); // NEW
        popover.appendChild(list); // NEW
        function draw() { // NEW
            clearNode(list); // NEW
            const query = String(search.value || "").trim().toLowerCase(); // NEW
            if (!groups.length) { const empty = document.createElement("div"); empty.textContent = "No linked neighbor modules. Link this team module to garden, task, or roadmap modules first."; empty.style.color = "var(--trellis-surface-muted,#6B7280)"; list.appendChild(empty); return; } // NEW
            groups.forEach(function (group) { // NEW
                const key = cellId(group.moduleCell); // NEW
                const visibleScopes = group.scopes.filter(function (scope) { return !query || cellDisplayLabel(scope, eligibleScopeType(scope)).toLowerCase().indexOf(query) >= 0; }); // NEW
                if (!visibleScopes.length) return; // NEW
                const header = document.createElement("button");
                header.dataset.trellisButtonException = 'disclosure'; // CHANGE: preserve the documented disclosure control geometry. // NEW
                header.type = "button"; // NEW
                header.textContent = (teamPermissionCollapsed.has(key) ? "> " : "v ") + cellDisplayLabel(group.moduleCell, "Module") + " (" + visibleScopes.length + ")"; // NEW
                header.setAttribute("aria-expanded", teamPermissionCollapsed.has(key) ? "false" : "true"); // NEW
                header.title = (teamPermissionCollapsed.has(key) ? "Expand permission scopes for " : "Collapse permission scopes for ") + cellDisplayLabel(group.moduleCell, "Module"); // CHANGE
                header.style.cssText = "display:block;width:100%;text-align:left;border:0;background:var(--trellis-surface-inset,#F8FAFC);color:var(--trellis-surface-ink,#111827);font-weight:700;padding:4px 6px;margin-top:4px;"; // NEW
                header.addEventListener("click", function () { if (teamPermissionCollapsed.has(key)) teamPermissionCollapsed.delete(key); else teamPermissionCollapsed.add(key); draw(); }); // NEW
                list.appendChild(header); // NEW
                if (teamPermissionCollapsed.has(key) && !query) return; // NEW
                visibleScopes.forEach(function (scope) { // NEW
                    const row = document.createElement("div"); // NEW
                    row.className = "trellis-team-permission-scope-row"; // NEW
                    row.setAttribute("data-scope-id", cellId(scope)); // NEW
                    row.style.cssText = "display:grid;grid-template-columns:auto minmax(120px,1fr) auto;gap:8px;align-items:center;border-top:1px solid var(--trellis-surface-border,#F3F4F6);padding:5px 2px 5px " + (scope === group.moduleCell ? "6px" : "18px") + ";"; // CHANGE
                    const check = document.createElement("input"); // NEW
                    check.type = "checkbox"; // NEW
                    check.checked = !!(teamPermissionMode && teamPermissionMode.scopeIds && teamPermissionMode.scopeIds.has(cellId(scope))); // NEW
                    check.addEventListener("change", function () { setPermissionScope(scope, check.checked); }); // NEW
                    row.appendChild(check); // NEW
                    const name = document.createElement("div"); // NEW
                    name.textContent = (scope === group.moduleCell ? "Module: " : titleCaseScopeType(eligibleScopeType(scope)) + ": ") + cellDisplayLabel(scope, eligibleScopeType(scope)); // NEW
                    name.style.fontWeight = '600';
                    check.setAttribute('aria-label', 'Include ' + name.textContent);
                    row.appendChild(name);
                    const radios = makeAccessRadios(scope, subjects, false);
                    radios.style.gridColumn = '2/-1';
                    radios.setAttribute('role', 'group');
                    radios.setAttribute('aria-label', 'Direct grant for ' + name.textContent);
                    row.appendChild(radios);
                    appendEffectiveAccess(row, scope, subjects, teamPermissionMode.policy); // NEW
                    list.appendChild(row); // NEW
                }); // NEW
            }); // NEW
        } // NEW
        search.addEventListener("input", () => { teamPermissionMode.query = search.value; draw(); });
        draw();
        parent.appendChild(popover); // NEW
    }

    function cellScreenRect(cell) {
        const view = graph.getView ? graph.getView() : graph.view; // NEW
        const state = view && typeof view.getState === "function" ? view.getState(cell) : null; // NEW
        if (state) return { left: state.x, top: state.y, width: state.width, height: state.height }; // NEW
        const g = cell && cell.getGeometry ? cell.getGeometry() : (model.getGeometry ? model.getGeometry(cell) : null); // NEW
        const scale = view && view.scale ? view.scale : 1; // NEW
        const translate = view && view.translate ? view.translate : { x: 0, y: 0 }; // NEW
        return g ? { left: ((Number(g.x) || 0) + (translate.x || 0)) * scale, top: ((Number(g.y) || 0) + (translate.y || 0)) * scale, width: (Number(g.width) || 0) * scale, height: (Number(g.height) || 0) * scale } : null; // NEW
    }

    function ensurePermissionBadgeHost() {
        const host = graph.container || document.body; // NEW
        if (!teamPermissionBadgeHost) { // NEW
            teamPermissionBadgeHost = document.createElement("div"); // NEW
            teamPermissionBadgeHost.className = "trellis-team-permission-badge-host"; // NEW
            teamPermissionBadgeHost.style.cssText = "position:absolute;left:0;top:0;z-index:" + (USERS_UI_LAYER_Z - 10) + ";pointer-events:none;"; // NEW
            host.appendChild(teamPermissionBadgeHost); // NEW
            graph.__trellisOverlayVisibility?.mark(teamPermissionBadgeHost); // NEW: informational overlays must not obstruct manipulation.
        } // NEW
        return teamPermissionBadgeHost; // NEW
    }

    function renderPermissionBadges(groups, subjects) {
        const host = ensurePermissionBadgeHost(); // NEW
        clearNode(host); // NEW
        const selectedIds = new Set(selectedPermissionScopes().map(cellId)); // NEW
        groups.forEach(function (group) { // NEW
            group.scopes.forEach(function (scope) { // NEW
                const rect = cellScreenRect(scope); // NEW
                if (!rect) return; // NEW
                const badge = document.createElement("div"); // NEW
                badge.className = "trellis-team-permission-badge"; // NEW
                badge.setAttribute("data-scope-id", cellId(scope)); // NEW
                badge.style.cssText = "position:absolute;left:" + Math.round(rect.left + 6) + "px;top:" + Math.round(rect.top + 6) + "px;pointer-events:auto;background:var(--trellis-surface-base,#FFFFFF);border:1px solid var(--trellis-blue-border,#2563EB);color:var(--trellis-blue,#1D4ED8);border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,.16);padding:3px 5px;font:11px Arial,sans-serif;"; // NEW
                badge.title = titleCaseScopeType(eligibleScopeType(scope)) + " - Access: " + subjectPresetDisplay(scope, subjects); // CHANGE
                badge.addEventListener("click", function (evt) { if (evt) evt.stopPropagation(); if (!eventInPermissionBadgeControls(evt)) selectPermissionScope(scope); }); // CHANGE
                const typeLabel = document.createElement("div"); // NEW
                typeLabel.textContent = titleCaseScopeType(eligibleScopeType(scope)); // NEW
                typeLabel.style.cssText = "font-weight:700;color:var(--trellis-surface-ink,#111827);"; // NEW
                badge.appendChild(typeLabel); // NEW
                const label = document.createElement("div"); // NEW
                label.textContent = "Direct grant: " + subjectPresetDisplay(scope, subjects); // CHANGE
                badge.appendChild(label); // NEW
                if (selectedIds.has(cellId(scope))) badge.appendChild(makeAccessRadios(scope, subjects, true)); // NEW
                host.appendChild(badge); // NEW
                graph.__trellisOverlayViewport?.pin(badge, rect.left, rect.top);
                graph.__trellisOverlayVisibility?.mark(badge); // NEW: informational overlays must not obstruct manipulation.
            }); // NEW
        }); // NEW
    }

    function refreshTeamPermissionMode() {
        if (!teamPermissionMode) return; // NEW
        if (!document || !graph) return; // NEW
        const teamModule = teamPermissionMode.teamModule;
        if (model.getCell(cellId(teamModule)) !== teamModule || teamPermissionMode.actor !== currentUserId) { closeTeamPermissionMode(); return; }
        resetTeamPermissionSubjectsFromSelection(); // NEW
        resetTeamPermissionScopesFromSelection(); // NEW
        const available = allTeamPermissionSubjects(teamModule);
        const active = available.filter(subject => teamPermissionMode.subjectKeys.has(subject.type + ':' + subject.id)); // NEW
        if (!teamPermissionOverlay) { // NEW
            teamPermissionOverlay = document.createElement("div"); // NEW
            teamPermissionOverlay.className = "trellis-team-permission-overlay"; // NEW
            teamPermissionOverlay.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
            teamPermissionOverlay.style.cssText = "position:fixed;right:16px;top:72px;z-index:" + USERS_UI_LAYER_Z + ";width:440px;max-width:calc(100vw - 32px);max-height:calc(100vh - 96px);overflow:auto;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);border-radius:4px;box-shadow:0 12px 32px rgba(0,0,0,.22);padding:10px;box-sizing:border-box;font:12px Arial,sans-serif;"; // NEW
            (document.body || graph.container).appendChild(teamPermissionOverlay); // NEW
        } // NEW
        const scroll = teamPermissionOverlay.scrollTop;
        const treeScroll = teamPermissionOverlay.querySelector('.trellis-team-permission-tree-popover')?.scrollTop || 0;
        const searchFocused = document.activeElement?.classList?.contains('trellis-team-permission-search');
        const cursor = searchFocused && document.activeElement.selectionStart;
        teamPermissionMode.policy = acceptedPermissionSnapshot(() => permissionSnapshotFor([], false));
        clearNode(teamPermissionOverlay); // NEW
        const header = document.createElement("div"); // NEW
        header.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;"; // NEW
        const title = document.createElement("div");
        title.style.overflowWrap = 'anywhere';
        title.textContent = active.length === 1 ? (active[0].type === 'team' ? 'Team permissions · ' : 'Role permissions · ') + active[0].label : 'Team permissions'; // NEW
        title.style.fontWeight = "700"; // NEW
        header.appendChild(title); // NEW
        header.appendChild(makeButton("Close", closeTeamPermissionMode, "close")); // NEW
        teamPermissionOverlay.appendChild(header); // NEW
        const linked = linkedPermissionScopeGroups(teamModule); // NEW
        renderPermissionSubjectPicker(teamPermissionOverlay, available, active); // NEW
        teamText(teamPermissionOverlay, 'Edit direct grants. None removes a direct grant here. Team and inherited access may remain.', 'margin:7px 0');
        renderPermissionTree(teamPermissionOverlay, linked, active);
        if (searchFocused) {
            const input = teamPermissionOverlay.querySelector('.trellis-team-permission-search');
            input.focus({ preventScroll: true }); input.setSelectionRange(cursor, cursor);
        }
        teamPermissionOverlay.querySelector('.trellis-team-permission-tree-popover').scrollTop = treeScroll;
        teamPermissionOverlay.scrollTop = scroll; // NEW
        renderPermissionBadges(linked, active); // NEW
    }

    function openTeamPermissionMode(teamModule, targets) {
        if (!teamModule || !isTeamModule(teamModule)) return { ok: false, reason: "Select a team module." }; // NEW
        const selectedSubjects = targets?.length ? allTeamPermissionSubjects(teamModule).filter(subject => targets.includes(subject.cell)) : defaultTeamPermissionSubjects(teamModule);
        if (targets?.length && targets.length !== selectedSubjects.length) {
            showRejectedEditPopover('Choose active named teams or active roles. Unassigned and archived teams cannot receive grants.', {});
            return { ok: false, reason: 'Select active named teams or roles.' };
        } // CHANGE
        const selectedScopes = selectedTeamPermissionScopes(teamModule); // NEW
        teamPermissionMode = { teamModule, actor: currentUserId, subjectKeys: new Set(selectedSubjects.map(function (subject) { return subject.type + ":" + subject.id; })), scopeIds: new Set(selectedScopes.map(cellId)), subjectTouched: !!targets?.length, scopeTouched: false }; // CHANGE
        dispatchTeamPermissionModeChanged(true, teamModule); // NEW
        refreshTeamPermissionMode(); // NEW
        return { ok: true }; // NEW
    }

    function refreshPanel() {
        if (!panel || !rosterNode || !accessNode) return;
        refreshInviteRevocationStatus(); // NEW
        refreshPeopleFilterControls();
        clearNode(rosterNode);
        clearNode(accessNode);
        appendSessionSection(rosterNode); // CHANGE: access management has no project authentication form.
        appendAdminRoster(rosterNode);
        appendPendingInvites(rosterNode);
        if (isEnabled() && isLoggedIn()) appendAccessSection(accessNode);
    }

    function refreshTeamPermissionModeSoon() {
        const mode = teamPermissionMode;
        if (!mode || mode.refreshQueued) return;
        mode.refreshQueued = true;
        setTimeout(() => {
            mode.refreshQueued = false;
            if (teamPermissionMode === mode) refreshTeamPermissionMode();
        }, 0);
    }

    function selectedPermissionTeamModule() {
        const cell = selectedCell(); // NEW
        if (isTeamModule(cell)) return cell; // NEW
        if (isTeamSection(cell)) return parentTeamModuleForTeamSection(cell); // NEW
        if (isRoleCard(cell)) return roleTeamModule(cell); // NEW
        return null; // NEW
    }

    function handleTeamPermissionSelectionChange() {
        if (!teamPermissionMode) return; // NEW
        const selectedTeam = selectedPermissionTeamModule(); // NEW
        if (selectedTeam && selectedTeam !== teamPermissionMode.teamModule) { closeTeamPermissionMode(); return; }
        if (selectedTeam && teamPermissionMode.subjectTouched && !teamPermissionMode.pickedManually) {
            const subjects = selectedTeamPermissionSubjects(selectedTeam);
            if (subjects.length) teamPermissionMode.subjectKeys = new Set(subjects.map(subject => subject.type + ':' + subject.id));
        }
        resetTeamPermissionSubjectsFromSelection(); // NEW
        resetTeamPermissionScopesFromSelection(); // NEW
        refreshTeamPermissionModeSoon(); // NEW
    }

    function installTeamPermissionModeShortcuts() {
        if (!document) return; // CHANGE: the plugin's graph install guard owns repeated initialization.
        const escapePermissionMode = evt => { if (evt?.key !== 'Escape') return; if (grantReview) closeAccessDialog(grantReview); else if (teamPermissionMode) closeTeamPermissionMode(); }; // CHANGE
        window.addEventListener?.('trellisUsersSessionChanged', refreshTeamPermissionModeSoon);
        usersDisposers.push(() => window.removeEventListener?.('trellisUsersSessionChanged', refreshTeamPermissionModeSoon));
        document.addEventListener('keydown', escapePermissionMode, true); // CHANGE
        usersDisposers.push(() => { document.removeEventListener('keydown', escapePermissionMode, true); closeTeamPermissionMode(); closeRejectedEditPopover(); closeGardenAccessPopover(); }); // CHANGE
    }

    function installAction() {
        if (!ui || !ui.actions || ui.__trellisUsersActionInstalled) return;
        ui.__trellisUsersActionInstalled = true;
        const action = ui.actions.addAction("trellisUsers", function () { if (window.trellisMemberHub && window.TrellisMemberHub) window.TrellisMemberHub.open(ui); else togglePanel(); }); // CHANGE
        if (action) action.label = "Member Hub"; // CHANGE: the cleanup catalog owns placement; preserve the action identifier and fallback behavior.
    }

    function restoreProjectMembership() {
        setTimeout(function () {
            handleDiagramOpened('startup'); // CHANGE: delayed plugin startup must not restart a document already handled by fileLoaded.
        }, 0);
    }

    function installRejectedEditPointerTracking() {
        const container = graph && graph.container;
        if (!container || !container.addEventListener) return;
        container.addEventListener("pointermove", rememberGraphPointerPoint, true);
        container.addEventListener("mousemove", rememberGraphPointerPoint, true);
        container.addEventListener("mousedown", rememberGraphPointerPoint, true);
    }

    /** Inspect a complete selection, including nested cards, without changing graph or clipboard state. */ // CHANGE
    function containsRoleCards(cells) { // CHANGE
        const pending = Array.from(cells || []), seen = new Set(); // CHANGE
        while (pending.length) { const cell = pending.pop(); if (!cell || seen.has(cell)) continue; seen.add(cell); if (isRoleCard(cell) || getAttr(cell, 'role_card') === '1') return true; pending.push(...(cell.children || [])); } // CHANGE
        return false; // CHANGE
    } // CHANGE
    const placement = window.TrellisContentPolicy; // NEW
    /** Check only the arriving subtree. A normal resize must never enumerate the diagram. */ // NEW
    function checkDrawingCells(cells, index, page, descendants = true) { // NEW
        if (!placement?.workspaceKind || index <= 0) return; // NEW
        const pending = [...cells], seen = new Set(); // NEW
        while (pending.length) { // NEW
            const cell = pending.pop(); // NEW
            if (!cell || seen.has(cell)) continue; // NEW
            seen.add(cell); // NEW
            placement.validatePlacement(placement.workspaceKind(cell.value, cell.style), index, page?.getName?.(), ui.pages[0].getName?.()); // NEW
            if (descendants && cell.children) for (const child of cell.children) pending.push(child); // NEW
        } // NEW
    } // NEW

    /** mxGraph can add pages without calling insertPage. Check the final page order and all new roots. */ // NEW
    function validateWorkspaceEdit(edit) { // NEW
        if (!placement?.isWorkspace || !ui.pages?.length || !edit?.changes?.length || ui.openingFile || ui.__trellisDocumentResetDepth || graph[REJECT_FLAG]) return; // NEW
        const index = ui.pages.indexOf(ui.currentPage); // NEW
        // Native replaceFileData temporarily inserts every new page at zero before removing the old set.
        // Compare the first page before and after the batch, allowing replacement with the same stable ID.
        const structure = edit.changes.filter(change => change.relatedPage || change.ui === ui && change.oldIndex != null); // NEW
        if (structure.length) { // NEW
            const prior = ui.pages.slice(); // NEW
            for (const change of structure.reverse()) { // NEW
                if (!change.relatedPage) prior.splice(change.newIndex, 0, prior.splice(change.oldIndex, 1)[0]); // NEW
                else if (change.index != null) prior.splice(change.index, 0, change.relatedPage); // NEW
                else prior.splice(change.previousIndex, 1); // NEW
            } // NEW
            placement.validateWorkspaceIdentity(prior[0]?.getId(), ui.pages[0]?.getId()); // NEW
        } // NEW
        for (const change of edit.changes) { // NEW
            if (change.relatedPage) { // NEW
                const page = change.relatedPage, destination = ui.pages.indexOf(page); // NEW
                if (destination > 0) checkDrawingCells([ui.updatePageRoot(page).root], destination, page); // NEW
            } else if (index > 0) { // NEW
                const cell = change.child || change.cell || change.root; // NEW
                if (cell && model.contains(cell)) checkDrawingCells([cell], index, ui.currentPage, !!(change.child || change.root)); // NEW
            } // NEW
        } // NEW
    } // NEW

    /** Match the native import mapping, including the empty first-page merge, before any rename or insertion. */ // NEW
    function validateWorkspaceImport(xml, addNewPage) { // NEW
        if (!ui.pages?.length || !xml || !ui.editor.extractGraphModel) return; // NEW
        const node = ui.editor.extractGraphModel(mxUtils.parseXml(xml).documentElement, true); // NEW
        if (!node) return; // NEW
        const first = ui.pages[0], index = ui.pages.indexOf(ui.currentPage); // NEW
        const pages = node.nodeName === 'mxfile' ? Array.from(node.getElementsByTagName('diagram')) : []; // NEW
        if (!pages.length || pages.length === 1 && !addNewPage) { // NEW
            if (index > 0) placement.validateModel(pages.length ? Editor.parseDiagramNode(pages[0]) : node, index, ui.currentPage.getName(), first.getName()); // NEW
            return; // NEW
        } // NEW
        const merge = ui.pages.length === 1 && ui.isDiagramEmpty(); // NEW
        for (const [offset, page] of pages.entries()) { // NEW
            const destination = merge ? offset : ui.pages.length + offset; // NEW
            placement.validateModel(Editor.parseDiagramNode(page), destination, page.getAttribute('name'), first.getName()); // NEW
        } // NEW
    } // NEW

    /** Guard the live EditorUi instance, including the desktop's compiled draw.io commands. */ // NEW
    function installWorkspaceGuard() { // NEW
        if (!placement?.isWorkspace) return; // NEW
        ui.editor.addListener?.('pageSelected', closeTeamPermissionMode); // NEW
        usersDisposers.push(() => ui.editor.removeListener?.(closeTeamPermissionMode)); // NEW
        const updateTabs = ui.updateTabContainer; // NEW
        if (updateTabs) ui.updateTabContainer = function () { // NEW
            const result = updateTabs.apply(this, arguments); // NEW
            this.tabContainer?.querySelector?.('.gePageTab')?.setAttribute('draggable', 'false'); // NEW
            return result; // NEW
        }; // NEW
        const blocked = error => showRejectedEditPopover(error.message, {}); // NEW
        const restrictions = { // NEW
            removePage: page => page === ui.pages[0], // NEW
            duplicatePage: page => page === ui.pages[0], // NEW
            movePage: (from, to) => !(from > 0 && to > 0 && from < ui.pages.length && to < ui.pages.length), // NEW
            insertPage: (page, index) => index != null && index < 1 // NEW
        }; // NEW
        for (const [name, forbidden] of Object.entries(restrictions)) { // NEW
            const command = ui[name]; // NEW
            if (!command) continue; // NEW
            ui[name] = function (...args) { // NEW
                if (ui.pages?.length && forbidden(...args)) { blocked(new Error('The first page is pinned. You can rename it or add a drawing page.')); return null; } // NEW
                // Native duplication clones the active graph even when the menu was opened on a different tab.
                if (name === 'duplicatePage' && args[0] !== ui.currentPage) { // NEW
                    if (!ui.pages?.includes(args[0]) || !graph.isEnabled()) return null; // NEW
                    ui.selectPage(args[0]); // NEW
                    if (ui.currentPage !== args[0]) return null; // NEW
                } // NEW
                return command.apply(this, args); // NEW
            }; // NEW
        } // NEW
        const importXml = ui.importXml; // NEW
        if (importXml) ui.importXml = function (xml, dx, dy, crop, noErrorHandling, addNewPage) { // NEW
            try { validateWorkspaceImport(xml, addNewPage); } // NEW
            catch (error) { if (noErrorHandling) throw error; blocked(error); return []; } // NEW
            return importXml.apply(this, arguments); // NEW
        }; // NEW
        const pageMenu = ui.createPageMenu; // NEW
        const renameOnly = (page, label) => (menu, parent) => { // NEW
            if (graph.isEnabled()) menu.addItem(mxResources.get('rename') + '...', null, () => ui.renamePage(page, label), parent); // NEW
        }; // NEW
        if (pageMenu) ui.createPageMenu = function (page, label) { // NEW
            return page === this.pages?.[0] ? renameOnly(page, label) : pageMenu.apply(this, arguments); // NEW
        }; // NEW
        const current = ui.menus?.get?.('currentPage'), move = ui.menus?.get?.('movePage'); // NEW
        if (current?.funct) { // NEW
            const original = current.funct; // NEW
            current.funct = function (menu, parent) { // NEW
                if (ui.currentPage && placement.isWorkspace(ui)) return renameOnly(ui.currentPage, ui.currentPage.getName())(menu, parent); // NEW
                return original.apply(this, arguments); // NEW
            }; // NEW
        } // NEW
        if (move) move.funct = function (menu, parent) { // NEW
            const page = ui.currentPage; // NEW
            if (placement.isWorkspace(ui)) return; // NEW
            for (const target of ui.pages.slice(1)) if (target !== page) { // NEW
                menu.addItem(ui.getShortPageName(target), null, () => { // NEW
                    ui.movePage(ui.pages.indexOf(page), ui.pages.indexOf(target)); // NEW
                    ui.scrollToPage(page, true); // NEW
                }, parent); // NEW
            } // NEW
        }; // NEW
    } // NEW

    /** Clipboard checks run before any clipboard, counter, selection or model write. */ // CHANGE
    function installRoleClipboardGuard() { // CHANGE
        function allowed(cells) { // CHANGE
            if (ui.pages?.length && !placement?.isWorkspace?.(ui)) { // NEW
                try { checkDrawingCells(cells || [], ui.pages.indexOf(ui.currentPage), ui.currentPage); } // NEW
                catch (error) { showRejectedEditPopover(error.message, {}); return false; } // NEW
            } // NEW
            if (!containsRoleCards(cells)) return true; // CHANGE
            showRejectedEditPopover('Role cards cannot be copied, cut, pasted or duplicated. This operation contains a role card. Move the existing card between teams instead.', {}); return false; // CHANGE
        } // CHANGE
        graph.__trellisRoleClipboardAllowed = allowed; // CHANGE
        if (typeof mxClipboard !== 'undefined' && !mxClipboard.__trellisRoleGuard) { // CHANGE
            mxClipboard.__trellisRoleGuard = true; // CHANGE
            for (const name of ['copy', 'cut', 'paste']) { // CHANGE
                const original = mxClipboard[name]; // CHANGE
                mxClipboard[name] = function (targetGraph, cells) { // CHANGE
                    const incoming = name === 'paste' ? mxClipboard.getCells() : cells || targetGraph.getSelectionCells(); // CHANGE
                    if (targetGraph.__trellisRoleClipboardAllowed?.(incoming) === false) return []; // CHANGE
                    return original.apply(this, arguments); // CHANGE
                }; // CHANGE
            } // CHANGE
        } // CHANGE
        for (const name of ['copyCells', 'copyXml']) if (typeof ui[name] === 'function') { // CHANGE
            const original = ui[name]; // CHANGE
            ui[name] = function () { if (!allowed(graph.getSelectionCells())) return []; return original.apply(this, arguments); }; // CHANGE
        } // CHANGE
        for (const name of ['copy', 'cut', 'duplicate']) { // CHANGE
            const action = ui.actions?.get?.(name), original = action?.funct; // CHANGE
            if (original) action.funct = function () { if (!allowed(graph.getSelectionCells())) return; return original.apply(this, arguments); }; // CHANGE
        } // CHANGE
        if (typeof ui.pasteXml === 'function') { // CHANGE
            const original = ui.pasteXml; // CHANGE
            ui.pasteXml = function (xml) { // CHANGE
                if (typeof xml === 'string' && (arguments[2] || this.isCompatibleString?.(xml))) { // CHANGE
                    if (placement?.isWorkspace?.(ui) === false) { // NEW
                        try { validateWorkspaceImport(xml, false); } // NEW
                        catch (error) { showRejectedEditPopover(error.message, {}); return []; } // NEW
                    } // NEW
                    const document = new window.DOMParser().parseFromString(xml, 'text/xml'), nodes = Array.from(document.getElementsByTagName('*')); // CHANGE
                    if (typeof Editor !== 'undefined' && Editor.parseDiagramNode) for (const diagram of Array.from(document.getElementsByTagName('diagram'))) { const root = Editor.parseDiagramNode(diagram); if (root) nodes.push(root, ...Array.from(root.getElementsByTagName('*'))); } // CHANGE: inspect compressed pages before native paste changes counters or page state.
                    if (nodes.some(node => node.getAttribute('role_card') === '1' || /(?:^|;)role_card=1(?:;|$)/.test(node.getAttribute('style') || ''))) { allowed([{ style: 'role_card=1;' }]); return []; } // CHANGE
                } // CHANGE
                return original.apply(this, arguments); // CHANGE
            }; // CHANGE
        } // CHANGE
        for (const name of ['duplicateCells', 'importCells', 'moveCells']) if (typeof graph[name] === 'function') { // CHANGE
            const original = graph[name]; // CHANGE
            graph[name] = function (cells) { // CHANGE
                const dragSelection = name === 'moveCells' && arguments[3] && graph.graphHandler?.cells; // CHANGE: native clone filtering can omit an uncloneable role before reaching moveCells.
                if ((name !== 'moveCells' || arguments[3]) && !allowed(dragSelection || cells || graph.getSelectionCells())) return name === 'moveCells' ? dragSelection || cells : []; // CHANGE: reject the original drag as a whole and preserve its selection.
                return original.apply(this, arguments); // CHANGE
            }; // CHANGE
        } // CHANGE
        const onClipboardEvent = event => { // CHANGE
            const target = event.target, nativeProxy = target?.isContentEditable && target.parentNode === graph.container && target.style.zIndex === '-1'; // CHANGE: the editor routes native graph clipboard shortcuts through an invisible contenteditable div.
            const editingText = !nativeProxy && (graph.isEditing?.() || target?.isContentEditable || target?.matches?.('input,textarea') || target?.closest?.('[contenteditable="true"]')); // CHANGE
            if (!editingText && !allowed(graph.getSelectionCells())) { event.preventDefault(); event.stopImmediatePropagation(); } // CHANGE
        }; // CHANGE
        for (const type of ['copy', 'cut']) document.addEventListener(type, onClipboardEvent, true); // CHANGE
        usersDisposers.push(() => { for (const type of ['copy', 'cut']) document.removeEventListener(type, onClipboardEvent, true); }); // CHANGE
    } // CHANGE

    let membershipPreview = null, membershipApproval = null, membershipHistoryApplying = false; // CHANGE
    const membershipFields = new Set([ATTR_ROLE_USER, ATTR_ROLE_ARCHIVED_USER, ATTR_ROLE_INACTIVE, ATTR_ROLE_GARDEN_MODULE, ATTR_ROLE_TEAM_MODULE, ATTR_TEAM_GARDEN_MODULE, ATTR_GARDEN_TEAM_MODULE, ATTR_TEAM_SECTION, ATTR_TEAM_ID, ATTR_TEAM_ARCHIVED, ATTR_TEAM_UNASSIGNED, ATTR_ACCESS_GRANTS, 'role_card', 'team_module', 'garden_module', 'trellis_garden_module']); // CHANGE: share the membership scan's fields without rebuilding them for each native change.
    /** Include undisplayed pages, so a local team cannot silently grant access on another page. */ // CHANGE
    function membershipSnapshots(changes) { // CHANGE
        const core = window.TrellisPermissionCore, previous = permissionSnapshotFor(changes, true), current = permissionSnapshotFor(changes, false), policy = acceptedPermissionSnapshot(previous); // CHANGE
        const merge = state => core.snapshot({ store: state.store, provisionalUsers: state.provisionalUsers, cells: [...Object.values(policy.cells).filter(cell => cell.pageId !== permissionPageId()), ...Object.values(state.cells)] }); // CHANGE
        return { before: merge(previous), after: merge(current), policy }; // CHANGE
    } // CHANGE
    /** A stable version binds consent to the entire represented content and current accepted authority. */ // CHANGE
    function membershipVersion(state) { return JSON.stringify([state.store, Object.values(state.cells).sort((a, b) => a.key.localeCompare(b.key)), state.memberships]); } // CHANGE
    function membershipFingerprint(analysis) { return JSON.stringify([analysis.memberships, analysis.accessChanges]); } // CHANGE
    /** Decode historical XML privately; reading a revision must never replace the live graph to inspect its permissions. */ // CHANGE
    function membershipRestoreSnapshot(xml, before) { // CHANGE
        const document = mxUtils.parseXml(xml), root = document.documentElement, pages = root.nodeName === 'mxfile' ? Array.from(root.getElementsByTagName('diagram')) : [root]; // CHANGE
        const cells = root.nodeName === 'mxfile' ? [] : Object.values(before.cells).filter(cell => cell.pageId !== permissionPageId()); let store = before.store; // CHANGE
        for (const page of pages) { // CHANGE
            const node = page.nodeName === 'diagram' ? Editor.parseDiagramNode(page) : page, decoded = new mxGraphModel(), pageId = page.nodeName === 'diagram' ? page.getAttribute('id') || '' : permissionPageId(); // CHANGE
            if (!node || node.nodeName !== 'mxGraphModel') throw new Error('Invalid historical diagram.'); // CHANGE
            new mxCodec(node.ownerDocument).decode(node, decoded); // CHANGE
            traverseCells(decoded.getRoot(), cell => { // CHANGE
                const fact = permissionFacts(cell, decoded, pageId), attributes = { ...fact.attributes }; // CHANGE
                if (attributes[ATTR_STORE]) { store = JSON.parse(attributes[ATTR_STORE]); delete attributes[ATTR_STORE]; } // CHANGE
                cells.push({ ...fact, attributes }); // CHANGE
            }); // CHANGE
        } // CHANGE
        return window.TrellisPermissionCore.snapshot({ store, cells, provisionalUsers: before.provisionalUsers }); // CHANGE
    } // CHANGE
    /** History calls this before capture/restoration, then checks the returned fence immediately before applying. */ // CHANGE
    async function reviewTeamMembershipRestore(xml) { // CHANGE
        try { // CHANGE
            const state = membershipSnapshots([]), after = membershipRestoreSnapshot(xml, state.after), actor = currentUserId, file = ui.getCurrentFile?.(), root = model.getRoot(), page = permissionPageId(); // CHANGE
            const analysis = window.TrellisPermissionCore.analyzeMembershipTransition(state.after, after, actor, nowMs(), { policy: state.policy }); // CHANGE
            if (!analysis.allowed) { showStatus(analysis.reason); return { allowed: false }; } // CHANGE
            const version = membershipVersion(state.after), policyVersion = membershipVersion(state.policy); // CHANGE
            const isCurrent = () => { // CHANGE
                const latest = membershipSnapshots([]); // CHANGE
                return actor === currentUserId && file === ui.getCurrentFile?.() && root === model.getRoot() && page === permissionPageId() && membershipVersion(latest.after) === version && membershipVersion(latest.policy) === policyVersion && window.TrellisPermissionCore.analyzeMembershipTransition(state.after, after, actor, nowMs(), { policy: latest.policy }).allowed; // CHANGE
            }; // CHANGE
            if (!analysis.accessChanges.length || analysis.automatic || !state.policy.store.usersEnabled) return { allowed: true, isCurrent }; // CHANGE
            const allowed = await new Promise(resolve => reviewMembership({ before: state.after, after, policy: state.policy, analysis, version, policyVersion, isCurrent, apply: () => resolve(true), onCancel: () => resolve(false) })); // CHANGE
            return { allowed, isCurrent }; // CHANGE
        } catch (error) { showStatus(error.message); return { allowed: false }; } // CHANGE
    } // CHANGE
    /** The model is already restored while this modal is open; only a current, reauthorized proposal may commit. */ // CHANGE
    function reviewMembership(proposal) { // CHANGE
        if (membershipPreview) { showStatus('Finish reviewing the current team membership change first.'); proposal.onCancel?.(); return; } // CHANGE
        const shell = makeAccessDialogShell('Review team access changes', 620); if (!shell) { proposal.onCancel?.(); return; } // CHANGE
        const token = { ...proposal, file: ui.getCurrentFile?.(), root: model.getRoot(), page: permissionPageId(), actor: currentUserId }; membershipPreview = token; // CHANGE
        shell.overlay.dataset.trellisMembershipPreview = ''; shell.overlay.setAttribute('role', 'dialog'); shell.overlay.setAttribute('aria-modal', 'true'); // CHANGE
        shell.overlay.__trellisOnClose = () => { if (membershipPreview === token) membershipPreview = null; if (!token.accepted) proposal.onCancel?.(); }; // CHANGE
        shell.overlay.setAttribute('aria-label', 'Review team access changes'); // CHANGE
        shell.overlay.addEventListener('keydown', event => { // CHANGE
            event.stopPropagation(); // CHANGE
            if (event.key === 'Escape') { event.preventDefault(); closeAccessDialog(shell.overlay); } // CHANGE
            if (event.key === 'Tab') { const buttons = [...shell.overlay.querySelectorAll('button:not(:disabled)')], first = buttons[0], last = buttons[buttons.length - 1]; if (event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); } } // CHANGE
        }); // CHANGE
        const body = document.createElement('div'); body.style.cssText = 'max-height:55vh;overflow:auto;line-height:1.5;'; shell.box.appendChild(body); // CHANGE
        const line = text => { const element = document.createElement('div'); element.textContent = text; body.appendChild(element); return element; }; // CHANGE
        line('Review the team memberships and resulting permissions before applying this change.'); // CHANGE
        for (const change of proposal.analysis.memberships) { // CHANGE
            const subject = change.after?.userId || change.before?.userId, account = proposal.after.store.users?.find(entry => entry.id === subject) || proposal.before.store.users?.find(entry => entry.id === subject); // CHANGE
            const names = role => role?.teams.map(team => team.label).join(', ') || 'No team'; // CHANGE
            line((account?.name || 'Unlinked role') + ': ' + names(change.before) + ' → ' + names(change.after)); // CHANGE
        } // CHANGE
        const scopes = new Map(); for (const change of proposal.analysis.accessChanges) { if (!scopes.has(change.key)) scopes.set(change.key, []); scopes.get(change.key).push(change); } // CHANGE
        for (const changes of scopes.values()) { // CHANGE
            line(changes[0].label).style.fontWeight = '700'; // CHANGE
            for (const change of changes) { // CHANGE
                line(change.userName + ': ' + change.before.label + ' → ' + change.after.label); // CHANGE
                const gained = change.after.capabilities.filter(cap => !change.before.capabilities.includes(cap)), lost = change.before.capabilities.filter(cap => !change.after.capabilities.includes(cap)); // CHANGE
                if (gained.length) line('Gains: ' + gained.map(cap => cap.replace(/_/g, ' ')).join(', ')); // CHANGE
                if (lost.length) line('Loses: ' + lost.map(cap => cap.replace(/_/g, ' ')).join(', ')); // CHANGE
            } // CHANGE
        } // CHANGE
        const status = document.createElement('div'); status.setAttribute('role', 'status'); shell.box.appendChild(status); // CHANGE
        const controls = document.createElement('div'); controls.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px;'; shell.box.appendChild(controls); // CHANGE
        controls.appendChild(makeButton('Cancel', () => closeAccessDialog(shell.overlay), 'neutral')); // CHANGE
        const apply = makeButton('Apply change', () => { // CHANGE
            if (membershipPreview !== token) return; // CHANGE
            try { // CHANGE
                // History approval only returns a fingerprint to the guard. It
                // rebuilds the proposal from live XML, revalidates access and
                // compares the fingerprint before acquiring any editing hold.
                if (proposal.historyReview) {
                    token.accepted = true;
                    closeAccessDialog(shell.overlay);
                    proposal.apply();
                    return;
                }
                const state = membershipSnapshots([]), analysis = window.TrellisPermissionCore.analyzeMembershipTransition(proposal.before, proposal.after, currentUserId, nowMs(), { policy: state.policy }); // CHANGE
                if (token.file !== ui.getCurrentFile?.() || token.root !== model.getRoot() || token.page !== permissionPageId() || token.actor !== currentUserId || membershipVersion(state.after) !== proposal.version || membershipVersion(state.policy) !== proposal.policyVersion || proposal.isCurrent?.() === false) throw new Error('Permissions, membership or the document changed. Cancel and retry to review the current changes.'); // CHANGE
                if (!analysis.allowed) throw new Error(analysis.reason); // CHANGE
                if (membershipFingerprint(analysis) !== membershipFingerprint(proposal.analysis)) throw new Error('The access changes are no longer current. Cancel and retry.'); // CHANGE
                token.accepted = true; closeAccessDialog(shell.overlay); membershipApproval = membershipFingerprint(analysis); // CHANGE
                try { proposal.apply(); } finally { membershipApproval = null; } // CHANGE
                graph.refresh?.(); refreshPanel(); refreshTeamPermissionMode(); // CHANGE
            } catch (error) { if (shell.overlay.isConnected) { status.textContent = error.message; apply.disabled = true; } else showStatus(error.message); } // CHANGE
        }, 'add'); controls.appendChild(apply); document.body.appendChild(shell.overlay); apply.focus(); // CHANGE
    } // CHANGE
    /** Grant edits need validation, but only direct team edits initiate the membership confirmation. */ // CHANGE
    function affectsTeamMembership(change, includeGrants) { // CHANGE
        const cell = cellFromChange(change), name = change.constructor?.name; // CHANGE
        if (name === 'mxRootChange') return true; // CHANGE
        if (name === 'mxChildChange') return isTeamSection(cell) || containsRoleCards([cell]); // CHANGE: an empty section can still confer access through secondary links.
        if (name === 'mxStyleChange') return /(?:^|;)(role_card|trellis_team_section|team_module|garden_module|trellis_garden_module)=1(?:;|$)/.test(String(change.previous || '') + ';' + getStyle(cell)); // CHANGE
        return changedAttributeNames(change).some(field => (includeGrants || field !== ATTR_ACCESS_GRANTS) && (membershipFields.has(field) || field === 'linkedTo' && (isRoleCard(cell) || isTeamSection(cell)))); // CHANGE
    } // CHANGE
    /** Suspend an unnotified native edit, preserving its exact reversible changes and previous Undo/Redo history. */ // CHANGE
    function gateMembershipEdit(edit) { // CHANGE
        if (!edit?.changes?.length || graph[REJECT_FLAG] || ui.openingFile || ui.__trellisDocumentResetDepth > 0 || graphXmlLoading || graph.__trellisSharingApplying || graph.__ccHistoryRestoring || graph.__trellisLocalViewChanging || membershipHistoryApplying) return; // CHANGE: disposing a document cannot initiate membership review.
        const membershipChanges = edit.changes.filter(change => affectsTeamMembership(change, true)); // CHANGE: retain provenance before appending generated grant mirrors.
        if (!membershipChanges.length) return; // CHANGE: geometry, profile text and ordinary garden edits do not need a project-wide membership scan.
        syncTeamDerivedGrants(); // CHANGE: mirrors join the originating edit before review, rather than becoming a later pending native write.
        const changes = edit.changes.slice(), state = membershipSnapshots(changes), core = window.TrellisPermissionCore; // CHANGE
        const analysis = core.analyzeMembershipTransition(state.before, state.after, currentUserId, nowMs(), { policy: state.policy }); // CHANGE
        const manualMembership = membershipChanges.some(change => (editContext?.kindOf(change) || 'manual') === 'manual' && affectsTeamMembership(change, false)); // CHANGE: unrelated text and grant workflows cannot turn automatic reconciliation into a manual team action.
        const needsReview = manualMembership && analysis.allowed && !analysis.automatic && analysis.accessChanges.length && state.policy.store.usersEnabled; // CHANGE: provenance affects confirmation only; authorization still examines every transition.
        if (analysis.allowed && (!needsReview || membershipApproval === membershipFingerprint(analysis))) return; // CHANGE
        const selection = graph.getSelectionCells?.().slice() || [], internal = graph[INTERNAL_FLAG]; // CHANGE
        for (const change of changes.slice().reverse()) change.execute(); // CHANGE
        edit.changes.length = 0; edit.ignoreEdit = true; edit.__trellisMembershipStaged = true; // CHANGE
        graph.setSelectionCells?.(selection.filter(cell => model.getCell(cell.id) === cell)); // CHANGE
        if (!analysis.allowed || membershipApproval || membershipPreview) { // CHANGE
            edit.__trellisUsersRejected = true; edit.__trellisUsersRejectedReason = analysis.reason || 'The access preview changed. Retry the membership operation.'; // CHANGE
            Promise.resolve().then(() => showRejectedEditPopover(edit.__trellisUsersRejectedReason, {})); return; // CHANGE
        } // CHANGE
        const baseline = membershipSnapshots([]); // CHANGE
        const proposal = { ...state, analysis, version: membershipVersion(baseline.after), policyVersion: membershipVersion(baseline.policy), apply: () => { // CHANGE
            const commit = () => { // CHANGE
                const previousInternal = graph[INTERNAL_FLAG]; graph[INTERNAL_FLAG] = internal; model.beginUpdate(); // CHANGE
                try { for (const change of changes) model.execute(change); } finally { try { model.endUpdate(); } finally { graph[INTERNAL_FLAG] = previousInternal; } } // CHANGE
            }; // CHANGE
            if (editContext) editContext.apply({ cells: () => changes.map(cellFromChange).filter(cell => cell && model.getCell(cell.id) === cell) }, commit); else commit(); // CHANGE
            graph.setSelectionCells?.(selection.filter(cell => model.getCell(cell.id) === cell)); // CHANGE
        } }; // CHANGE
        Promise.resolve().then(() => reviewMembership(proposal)); // CHANGE
    } // CHANGE
    /** Review after all BEFORE_UNDO generators, before notify can dirty, publish or record the native edit. */ // CHANGE
    function installMembershipGuard() { // CHANGE
        if (typeof model.fireEvent === 'function' && mxEvent.BEFORE_UNDO) { // CHANGE
            const fire = model.fireEvent; // CHANGE
            model.fireEvent = function (event) { // CHANGE
                const result = fire.apply(this, arguments); // CHANGE
                if (event?.getName?.() === mxEvent.BEFORE_UNDO) { // CHANGE
                    const edit = event.getProperty('edit'); // NEW
                    try { validateWorkspaceEdit(edit); gateMembershipEdit(edit); } // NEW
                    catch (error) { // NEW
                        if (error.code !== 'WORKSPACE_PAGE') rejectEdit(edit, error.message || 'Invalid team membership.', {}); // NEW
                        else { // NEW
                            // Reverse the entire transaction before native notify, as for staged membership edits.
                            for (const change of edit.changes.slice().reverse()) change.execute(); // NEW
                            edit.changes.length = 0; edit.ignoreEdit = true; // NEW
                            edit.__trellisUsersRejected = true; edit.__trellisUsersRejectedReason = error.message; // NEW
                            showRejectedEditPopover(error.message, {}); // NEW
                        } // NEW
                    } // NEW
                } // NEW
                return result; // CHANGE
            }; // CHANGE
        } // CHANGE
        const undo = ui.editor?.undoManager; if (!undo?.history) return; // CHANGE
        for (const name of ['undo', 'redo']) { // CHANGE
            const original = undo[name]; // CHANGE
            undo[name] = function () { // CHANGE
                if (membershipHistoryApplying || graph[REJECT_FLAG] || graph.__trellisSharingApplying || graph.__ccHistoryRestoring) return original.apply(this, arguments); // CHANGE
                const direction = name === 'undo' ? -1 : 1, edits = []; let index = undo.indexOfNextAdd + (direction < 0 ? -1 : 0); // CHANGE
                while (index >= 0 && index < undo.history.length) { const edit = undo.history[index]; edits.push(edit); if (edit.isSignificant()) break; index += direction; } // CHANGE
                const changes = edits.filter(edit => edit.source === model).flatMap(edit => direction < 0 ? edit.changes.slice().reverse() : edit.changes); // CHANGE
                if (!changes.length) return original.apply(this, arguments); // CHANGE
                const before = membershipSnapshots([]), executed = []; let after; // CHANGE
                try { // CHANGE: preflight page placement in the same reversible preview as membership changes.
                    for (const change of changes) { change.execute(); executed.push(change); } // NEW
                    validateWorkspaceEdit({ changes }); // NEW
                    after = membershipSnapshots([]).after; // NEW
                } catch (error) { // NEW
                    if (error.code !== 'WORKSPACE_PAGE') throw error; // NEW
                    showRejectedEditPopover(error.message, {}); // NEW
                    return; // NEW
                } finally { for (const change of executed.reverse()) change.execute(); } // NEW
                const analysis = window.TrellisPermissionCore.analyzeMembershipTransition(before.after, after, currentUserId, nowMs(), { policy: before.policy }); // CHANGE
                if (!analysis.allowed) { showRejectedEditPopover(analysis.reason, {}); return; } // CHANGE
                const perform = () => { membershipHistoryApplying = true; try { return original.apply(undo, arguments); } finally { membershipHistoryApplying = false; } }; // CHANGE: preserve events on fallback hosts.
                if (!analysis.accessChanges.length || analysis.automatic || !before.policy.store.usersEnabled) return perform(); // CHANGE
                const position = undo.indexOfNextAdd, history = undo.history.slice(); // CHANGE
                reviewMembership({ before: before.after, after, analysis, version: membershipVersion(before.after), policyVersion: membershipVersion(before.policy), isCurrent: () => position === undo.indexOfNextAdd && history.length === undo.history.length && history.every((edit, i) => edit === undo.history[i]), apply: perform }); // CHANGE
            }; // CHANGE
        } // CHANGE
    } // CHANGE

    model.addListener(mxEvent.CHANGE, inspectModelChange);
    const undoManager = ui.editor?.undoManager; // CHANGE
    if (typeof undoManager?.undoableEditHappened === 'function') { // CHANGE: native UNDO notification follows CHANGE inspection, even when that edit has already been rolled back.
        const record = undoManager.undoableEditHappened; // CHANGE
        undoManager.undoableEditHappened = function (edit) { if (!edit?.__trellisUsersRejected && !edit?.__trellisMembershipStaged) return record.apply(this, arguments); }; // CHANGE: suspended membership previews must not trim Redo or enter Undo history.
    } // CHANGE
    if (graph.addListener && mxEvent && mxEvent.ADD_CELLS) graph.addListener(mxEvent.ADD_CELLS, function (_sender, evt) {
        const cells = evt && evt.getProperty ? (evt.getProperty("cells") || []) : [];
        cells.forEach(autoLinkGardenBoardMemberships);
    });
    if (graph.addListener && mxEvent && mxEvent.CELLS_ADDED) graph.addListener(mxEvent.CELLS_ADDED, function (_sender, evt) {
        const cells = evt && evt.getProperty ? (evt.getProperty("cells") || []) : [];
        cells.forEach(autoLinkGardenBoardMemberships);
    });
    installAction();
    installToolbarButton();
    installGraphAuthGuard(); installFileLoadedGate(); // CHANGE: preserve access blocking through later native load callbacks.
    installWorkspaceGuard(); installRoleClipboardGuard(); installMembershipGuard(); // CHANGE
    installGraphXmlLoadGuard();
    installRejectedEditPointerTracking();
    installTeamPermissionModeShortcuts(); // NEW
    restoreProjectMembership();
    if (graph.addListener) graph.addListener("trellis:openTeamPermissions", function (_sender, evt) { openTeamPermissionMode(evt?.getProperty?.("teamModule"), evt?.getProperty?.("targets")); }); // NEW
    if (graph.getSelectionModel && graph.getSelectionModel() && graph.getSelectionModel().addListener) graph.getSelectionModel().addListener(mxEvent.CHANGE, handleTeamPermissionSelectionChange); // CHANGE
    if (model && model.addListener) model.addListener(mxEvent.CHANGE, function () { if (!graph[INTERNAL_FLAG]) syncTeamDerivedGrants(); refreshTeamPermissionModeSoon(); }); // NEW

    window.Trellis = window.Trellis || {};
    window.Trellis.users = {
        isEnabled,
        getCurrentUser: function () { return publicUser(currentUser()); },
        revalidateCurrentSession: function () { // NEW: preserve a valid session across trusted remote reloads.
            if (currentUserId && !currentUser()) { currentUserId = ""; pendingIdentityJoin = null; } // CHANGE // CHANGE: an invitation proven in this window remains authenticated until its saved account reaches shared policy.
            if (isLoggedIn()) projectAccessState = 'granted'; else if (projectAccessState !== 'checking' && projectAccessState !== 'error') projectAccessState = 'denied'; // NEW: accepted policy changes preserve pending/error classification.
            updateToolbarButton();
            applyAuthGateIfNeeded();
            queuePanelRefresh(); // NEW: adopted policy can change invites without a model notification.
            if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent("trellisUsersSessionChanged"));
        },
        isLoggedIn,
        isAdmin, usesProjectOwnership, isProjectOwner, managesGarden,
        canEditCell, canReportObservation, // CHANGE
        canAddCell,
        canDeleteCell,
        canManageAccess,
        canCreatePlanting, getBedSchedulingDecision, canWorkPlot,
        canManagePlanting,
        getPermissionDecision: permissionDecision, // CHANGE: scheduling feedback reuses the authoritative read-only decision without changing boolean callers.
        canMoveTask,
        canEditTaskDetails,
        effectiveCapabilitiesForCell,
        directCapabilitiesForCell, // CHANGE: default saves require a grant independent of administrator rank.
        getAccessSummary,
        getManagementSummary, // NEW: read-only section eligibility and access-expansion baselines.
        withActorMetadata,
        listUsers,
        approveProjectProfile, // NEW: sharing a first snapshot is a narrow self-only roster transition.
        updateProjectAvatar, updateProjectProfile, // CHANGE
        avatarRosterKey: () => getAttr(metadataCell(), ATTR_STORE), // NEW: rendering caches refresh only when membership data changes.
        getDiagramKey, // NEW: public non-test access to the diagram-scoped local preference key.
        membershipState: () => ({ state: projectAccessState, document: accessGeneration, login: membershipSession?.generation }), // NEW
        whenLoginRestored: () => loginRestoration, // NEW
        restorePortableLogin, clearSession, finishIdentityJoin, // CHANGE // CHANGE: guided joins reuse Users validation and authentication proof.
        showAccessUnavailable, // CHANGE
        openAccessRequestDialog, // CHANGE: blocked editor notices reuse the existing scoped request dialog.
        setUserAdmin,
        setUserDisabled,
        getReactivationReview, showReactivationReview, // NEW
        createPendingInvite,
        openInviteDelivery, // NEW: shared invitation delivery for the garden toolbar and People & Access.
        revokeInvite,
        resendInvite,
        listPendingInvites,
        canInviteScopes,
        getEligibleShareScopes,
        requestAccess,
        getAccessRequestForCurrentUser,
        listIncomingAccessRequests,
        approveAccessRequest,
        denyAccessRequest,
        openMessagesDialog, openWorkflowMessagesDialog, openManageAccess: function () { createPanel(); if (panel) { panel.style.display = ""; positionPanelNearButton(); refreshPanel(); updateToolbarButton(); } }, hideManageAccess: function () { if (panel) panel.style.display = "none"; updateToolbarButton(); }, // CHANGE
        incomingAccessRequestCount,
        listAccessMessages,
        unreadAccessMessageCount,
        markAccessMessageRead,
        dismissAccessMessage,
        getScopeGrants,
        setScopeGrant,
        removeScopeGrant,
        setTeamScopeGrant, // NEW
        removeTeamScopeGrant, // NEW
        setRoleCardSecondaryTeam, // NEW
        canManageTeamMembership, // CHANGE
        reviewTeamMembershipRestore, // CHANGE
        syncTeamDerivedGrants, // NEW
        openTeamPermissionMode, openTeamWorkspace, appendTeamSummary, assignmentTeams, teamSectionForId, taskAccessWarnings,
        teamPermissionActionLabel, // NEW
        closeTeamPermissionMode, // NEW
        isTeamPermissionModeActive, // NEW
        refreshTeamPermissionMode, // NEW
        listRoleCards,
        getUserRoleCard,
        setUserRoleCard,
        seedStarterAdminRole, // NEW
        setAccess,
        setOwner,
        stampCreatedOwner,
        stampActorOnCell,
        stampActorDirect,
        stampActorIntoEdit,
        attrs: {
            owner: ATTR_OWNER,
            accessUsers: ATTR_ACCESS_USERS,
            accessGrants: ATTR_ACCESS_GRANTS,
            accessOpen: ATTR_ACCESS_OPEN,
            roleUser: ATTR_ROLE_USER,
            roleArchivedUser: ATTR_ROLE_ARCHIVED_USER,
            roleInactive: ATTR_ROLE_INACTIVE,
            roleGardenModule: ATTR_ROLE_GARDEN_MODULE,
            roleTeamModule: ATTR_ROLE_TEAM_MODULE,
            gardenTeamModule: ATTR_GARDEN_TEAM_MODULE,
            teamGardenModule: ATTR_TEAM_GARDEN_MODULE,
            gardenTaskModule: ATTR_GARDEN_TASK_MODULE,
            taskGardenModule: ATTR_TASK_GARDEN_MODULE,
            teamRoleArchive: ATTR_TEAM_ROLE_ARCHIVE,
            teamSection: ATTR_TEAM_SECTION, // NEW
            teamId: ATTR_TEAM_ID, // NEW
            teamArchived: ATTR_TEAM_ARCHIVED, // NEW
            teamUnassigned: ATTR_TEAM_UNASSIGNED, // NEW
            createdBy: ATTR_CREATED_BY,
            editedBy: ATTR_EDITED_BY
        },
        capabilities: {
            createPlantings: CAP_CREATE_PLANTINGS,
            manageOwnPlantings: CAP_MANAGE_OWN_PLANTINGS,
            moveTasks: CAP_MOVE_TASKS,
            editTaskDetails: CAP_EDIT_TASK_DETAILS,
            manageScopeContent: CAP_MANAGE_SCOPE_CONTENT,
            manageAccess: CAP_MANAGE_ACCESS, // CHANGE
            seedTrading: "manage_seed_exchange", csaManagement: "manage_csa" // NEW
        },
        _test: {
            applyIdentitySession, // CHANGE: native identity events are injectable in isolated permission fixtures.
            readStore,
            writeStore,
            hashInviteCode,
            nearestOwnedAncestor,
            nearestAccessGrant,
            roleLinkedBoardGrantsForUser,
            ensureGardenRoleCardForUser,
            ensureGardenRoleCardsForUser,
            getUserGardenRoleCard,
            readTeamRoleArchive,
            archivedRoleEntry,
            allGardenModules,
            nearestAccessRequestScope,
            accessRequestScopeSummary,
            publicAccessMessage,
            normalizeAccessMessage,
            autoLinkGardenBoardMemberships,
            activeAccessTeamIdsForRoleCard, // NEW
            activeAccessTeamIdsForUser, // NEW
            bestGrantForUserAtCell, // NEW
            setTeamScopeGrant, // NEW
            removeTeamScopeGrant, // NEW
            setRoleCardSecondaryTeam, // NEW
            syncTeamDerivedGrants, // NEW
            openTeamPermissionMode, // NEW
            closeTeamPermissionMode, // NEW
            isTeamPermissionModeActive, // NEW
            linkedPermissionScopeGroups, // NEW
            normalizeCapabilities,
            changeAllowed,
            composeInviteEmail,
            getDiagramLoginKey,
            applyAuthGateIfNeeded,
            stampActorDirect,
            stampActorIntoEdit,
            refreshPanel,
            closeRejectedEditPopover,
            showRejectedEditPopover
        }
    };
    graph.__trellisUsers = window.Trellis.users;
    window.TrellisRoleAvatars?.install(ui, window.Trellis.users); // NEW: project-scoped projection follows verified identity and membership changes.
    /** Match a pending insertion to this verified native edit, never to a creator badge. */ // NEW
    function pendingHistoryInsertions(before, after, policy, commands) { // NEW
        const missing = Object.keys(before.cells).filter(key => !after.cells[key] && !policy.cells[key]); // NEW
        if (!missing.length) return null; // NEW
        const pending = pendingPermissionChanges(); // NEW
        if (!pending.length || !commands.some(change => pending.includes(change))) return null; // NEW
        const evidence = pendingCreationSnapshots(pending); // NEW
        // A separate earlier command may have inserted the parent. Require the
        // actual pending insertion for every unpublished link, including it.
        const verified = new Set();
        for (let key of missing) {
            while (key && !verified.has(key) && !policy.cells[key] && !evidence.before.cells[key] && evidence.after.cells[key]) {
                verified.add(key);
                key = before.cells[key]?.parent;
            }
        }
        return verified;
    } // NEW

    /** Review detached proposals. Capture the live membership version separately from the XML projection. */ // NEW
    function validateHistory(before, after, commands) { // NEW
        const policy = acceptedPermissionSnapshot(before), actor = currentUser()?.id || '', at = nowMs(); // NEW
        const core = window.TrellisPermissionCore; // NEW
        let analysis; // NEW
        const decision = core.validateTransition(before, after, actor, at, { // NEW
            onMembershipReview: proposal => { analysis = proposal; }, // NEW
            policy, pendingHistoryKeys: pendingHistoryInsertions(before, after, policy, commands), // NEW
            commentsChangeAllowed: (a, b, actor, at) => window.TrellisDetailsCore?.commentsChangeAllowed(a, b, actor, at) || false, // NEW
            seedChangeAllowed: (old, next, names) => names.length === 1 && names[0] === 'trellis_seeds_json' && window.TrellisSeedsCore?.validate(window.TrellisSeedsCore.normalize(old.attributes.trellis_seeds_json), window.TrellisSeedsCore.normalize(next.attributes.trellis_seeds_json), window.TrellisSeedsCore.sowings(after.cells, next.key)) // NEW
        }); // NEW
        if (!decision.allowed || !policy.store.usersEnabled || !analysis) return decision; // NEW
        return { ...decision, fingerprint: membershipFingerprint(analysis), review: () => new Promise(resolve => {
            reviewMembership({ before, after, analysis, historyReview: true, apply: () => resolve(true), onCancel: () => resolve(false) });
        }) };
    }
    const sessionHistory = window.TrellisSessionHistory?.install(ui, {
        user: currentUser, enabled: isEnabled, // NEW
        notice: message => {
            const host = ui.statusContainer;
            if (host && (ui.editor.statusFunction || host.querySelector('.geStatusAlert, [data-action]'))) {
                // A pending sync or recovery action must retain its own callback.
                host.querySelector('.trellis-history-notice')?.remove();
                const notice = document.createElement('span');
                notice.className = 'trellis-history-notice';
                notice.setAttribute('role', 'status');
                notice.textContent = message;
                host.appendChild(notice);
            } else {
                ui.editor.setStatus?.(mxUtils.htmlEntities(message));
                host?.querySelector('.geStatusDiv')?.classList.add('trellis-history-notice');
            }
        },
        validate: validateHistory // CHANGE
    }); // NEW
    if (sessionHistory) usersDisposers.push(() => sessionHistory.dispose());
    const unsubscribeIdentity = window.trellisIdentity?.onStatus?.(value => { // CHANGE: lock and identity changes invalidate membership immediately.
        const session = value?.session; // CHANGE
        if (session !== undefined && (!session || !membershipSession || session.identityId !== membershipSession.identityId || session.generation !== membershipSession.generation)) applyIdentitySession(session); // CHANGE: unchanged transport heartbeats preserve open access forms.
    }); // CHANGE
    if (unsubscribeIdentity) usersDisposers.push(unsubscribeIdentity); // CHANGE
    installTrellisDebugSurface();
    consoleGroup("[TrellisUsers] loaded", usersDebugStatus());
    if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisGardenToolsReady')); // NEW: notify document startup after installing this tool's API.
});
