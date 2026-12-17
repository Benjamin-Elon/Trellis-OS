/**
 * Trellis plugin: ChangeMap + CreateMap (Scope + Time Slice + Navigate)
 *
 * Features
 * - Right-click menu: Show/Hide ChangeMap, Show/Hide CreateMap
 * - Format / History sidebar tabs (floating History fallback without a docked Format panel): // CHANGE
 *   - Mode: ChangeMap / CreateMap
 *   - Scope: Diagram / Selection / Subtree (single selected root)
 *   - Time slice: last N (minutes/hours/days); out-of-range cells are de-emphasized
 *   - Navigate: Prev/Next + clickable list of top N matches (newest-first or oldest-first)
 *
 * Persistent attributes on each cell:
 * - createdAt      : epoch ms (write-once on insert if missing)
 * - lastEditedAt   : epoch ms (actual content edits; shared with object attribution) // CHANGE
 * Map strokes are a local view; authored styles and diagram XML never contain map decoration.
 */

Draw.loadPlugin(function (ui) {
  const graph = ui && ui.editor && ui.editor.graph;
  if (!graph) return;

  if (graph.__ccMapInstalled) return;
  graph.__ccMapInstalled = true;

  const model = graph.getModel();
  const editContext = window.TrellisEditContext?.install(ui); // NEW: classify individual changes after the existing graph/install guards.
  window.TrellisObjectAttribution?.install(ui); // NEW: standalone diagrams expose the same read-only facts as shared diagrams.

  // -------------------- Config --------------------

  const ATTR_CREATED = 'createdAt';
  const ATTR_EDITED = 'lastEditedAt';
  const ATTR_HISTORY_ID = 'trellis_history_id';
  const ATTR_CREATED_BY = 'createdByUserId';
  const ATTR_EDITED_BY = 'lastEditedByUserId';
  const GRAPH_OVERLAY_Z = Object.freeze({ ANNOTATION: 10000, CONNECTION: 10010, CONTROL: 10020, CONTROL_TOP: 10030 });

  function applyChangeMapButtonStyle(button, variant, options) {
    if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === 'function') {
      window.Trellis.ui.applyButtonStyle(button, variant, options);
    } else if (button) {
      const normalized = variant || 'neutral'; // CHANGE: fallback needs the variant to support active open styling
      const activeOpen = normalized === 'open' && options && options.active === true; // CHANGE: match shared active-open treatment before Trellis UI loads
      const style = { open: ['#2563eb', activeOpen ? '#1e3a8a' : '#1d4ed8', activeOpen ? '#eff6ff' : '#fff'], add: ['#188038', '#166534', '#fff'], close: ['#b91c1c', '#b91c1c', '#fff'], danger: ['#b91c1c', '#fff', '#b91c1c'], neutral: ['#6b7280', '#111827', '#fff'] }[normalized] || ['#6b7280', '#111827', '#fff']; // NEW
      button.setAttribute('data-trellis-button-variant', normalized);
      button.style.border = '1px solid ' + style[0]; // CHANGE
      button.style.background = style[2]; // CHANGE
      button.style.color = style[1]; // CHANGE
      if (activeOpen) button.style.fontWeight = '700'; // CHANGE: fallback active emphasis
    }
    return button;
  }

  const MODE_NONE = 'none';
  const MODE_CHANGE = 'changemap';
  const MODE_CREATE = 'createdmap';

  const SCOPE_DIAGRAM = 'diagram';
  const SCOPE_SELECTION = 'selection';
  const SCOPE_SUBTREE = 'subtree';

  const COLOR_RAMP = [
    '#2509FF', // blue (oldest)
    '#5e5ce6', // purple
    '#ff3b30', // red
    '#ff9f0a', // orange
    '#ffd60a', // yellow
    '#a8e063', // yellow-green
    '#34c759'  // green (newest)
  ];

  const VERTEX_WIDTH_MIN = 2;
  const VERTEX_WIDTH_MAX = 5;
  const EDGE_WIDTH_MIN = 1;
  const EDGE_WIDTH_MAX = 10;

  const UNKNOWN_STYLE = { strokeColor: '#c7c7cc', dashed: 1, strokeOpacity: 60 };
  const OUT_OF_RANGE_STYLE = { strokeColor: '#c7c7cc', dashed: 1, strokeOpacity: 25 };

  const ATTR_LOD_SUMMARY = 'lod_summary';

  function isLodSummaryCell(cell) {
    return getAttrStr(cell, ATTR_LOD_SUMMARY) === '1';
  }

  graph.__ccPasteUntil = 0;
  graph.__ccPasteIds = new Set();
  const PASTE_WINDOW_MS = 250;


  // Input window for "user action" gating

  // List size for click-to-navigate
  const NAV_LIST_MAX = 200;

  const HISTORY_SETTLE_MS = 2500;
  const HISTORY_SCHEMA_VERSION = 2; // CHANGE: persistence and retention are owned by the versioned main-process service.
  const HISTORY_EVENT_BEFORE_RESTORE = 'trellisHistoryBeforeRestore';
  const HISTORY_EVENT_AFTER_RESTORE = 'trellisHistoryAfterRestore';
  const HISTORY_EVENT_COMPARE_CLEARED = 'trellisHistoryCompareCleared';
  const HISTORY_CATEGORIES = [
    'Diagram', 'Content', 'Planning', 'Garden scheduling', 'Assignments',
    'Tasks', 'Conditions', 'Irrigation', 'Resources', 'Data', 'History',
    'System'
  ];


  // -------------------- Responsive apply scheduler --------------------  
  const APPLY_DEBOUNCE_MS = 1000;
  const APPLY_BATCH_SIZE = 300;
  graph.__ccApplyTimer = null;
  graph.__ccApplyToken = 0;
  graph.__ccApplyQueued = false;

  function scheduleRefreshIfEnabled() {
    if (graph.__ccMode === MODE_NONE) return;
    if (graph.__ccApplyTimer) clearTimeout(graph.__ccApplyTimer);
    graph.__ccApplyTimer = setTimeout(() => {
      graph.__ccApplyTimer = null;
      applyMapBatched(graph.__ccMode);
    }, APPLY_DEBOUNCE_MS);
  }


  // -------------------- State --------------------

  graph.__ccMapInternalChange = false;

  graph.__ccMode = MODE_NONE;
  graph.__ccScope = SCOPE_DIAGRAM;

  graph.__ccWindowValue = 7;        // default: last 7 days
  graph.__ccWindowUnit = 'days';    // minutes | hours | days

  graph.__ccSortOrder = 'newest'; // newest | oldest
  graph.__ccUserFilter = 'all';
  graph.__ccFiltered = [];          // current filtered cells (for navigation)
  graph.__ccNavIndex = 0;
  graph.__ccHistoryRevisions = [];
  graph.__ccHistoryOffset = 0; // NEW: browsing is bounded to one page, independently of the lifetime timeline size.
  graph.__ccHistorySelectedId = null;
  graph.__ccHistoryFilter = 'all';
  graph.__ccHistoryPreviewMode = false;
  graph.__ccHistoryCompareOverlays = [];
  graph.__ccHistoryRestoring = false;
  graph.__ccHistoryLastRestoreAudit = null;
  graph.__ccHistoryRestoreStatus = '';


  // -------------------- Zoom-aware stroke width --------------------     
  graph.__ccZoomStrokeMult = 1;
  graph.__ccLastScale = null;

  function getGraphScale() {
    return (graph.view && typeof graph.view.scale === 'number')
      ? graph.view.scale
      : 1;
  }

  function computeZoomStrokeMult(scale) {
    // Scale-aware: when zoomed out (<1), increase stroke widths.           
    // Clamp to prevent absurd widths.                                      
    const s = Math.max(0.2, Number(scale) || 1);
    const mult = 1 / s;
    return Math.max(1, Math.min(4, mult));
  }

  function updateZoomStrokeMult() {
    const s = getGraphScale();
    if (graph.__ccLastScale != null && Math.abs(s - graph.__ccLastScale) < 0.001) return;
    graph.__ccLastScale = s;
    graph.__ccZoomStrokeMult = computeZoomStrokeMult(s);
  }



  // -------------------- Small utilities --------------------

  function nowMs() { return Date.now(); }

  function isCell(obj) {
    return obj != null && typeof obj === 'object' && typeof obj.getId === 'function';
  }

  function isVertex(cell) { return !!(cell && model.isVertex(cell)); }
  function isEdge(cell) { return !!(cell && model.isEdge(cell)); }

  function shouldStyleCell(cell) {
    if (!cell) return false;
    if (cell === model.getRoot()) return false;
    if (isLodSummaryCell(cell)) return false;
    if (shouldIgnoreBecauseInTilerGroup(cell)) return false;
    return isVertex(cell) || isEdge(cell);
  }



  function getAttrStr(cell, key) {
    if (!cell || typeof cell.getAttribute !== 'function') return null;
    const v = cell.getAttribute(key);
    if (v == null || v === '') return null;
    return String(v);
  }

  function getAttrMs(cell, key) {
    const raw = getAttrStr(cell, key);
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 && Number.isFinite(new Date(n).getTime()) ? n : null; // CHANGE: invalid timestamps remain unknown in both the map and badges.
  }

  function ensureXmlValue(cell) {
    if (!cell) return false;
    const v = cell.value;
    const isXml = v && typeof v === 'object' && typeof v.nodeName === 'string';
    if (isXml) return true;

    // Create an XML user object and preserve the visible label if present.                   
    const doc = mxUtils.createXmlDocument();
    const obj = doc.createElement('object');
    const label = (v != null) ? String(v) : '';
    if (label) obj.setAttribute('label', label);

    model.setValue(cell, obj);
    return true;
  }


  function setAttrMs(cell, key, ms) {
    if (!cell) return;
    ensureXmlValue(cell);
    if (typeof cell.setAttribute !== 'function') return;
    cell.setAttribute(key, String(ms));
  }


  function removeAttr(cell, key) {
    if (!cell) return;
    if (typeof cell.removeAttribute === 'function') cell.removeAttribute(key);
    else if (typeof cell.setAttribute === 'function') cell.setAttribute(key, '');
  }

  function clamp01(x) {
    if (x < 0) return 0;
    if (x > 1) return 1;
    return x;
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  function hexToRgb(hex) {
    const h = (hex || '').replace('#', '').trim();
    if (h.length !== 6) return null;
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    return { r, g, b };
  }

  function rgbToHex(rgb) {
    function to2(n) {
      const s = Math.max(0, Math.min(255, Math.round(n))).toString(16);
      return s.length === 1 ? '0' + s : s;
    }
    return '#' + to2(rgb.r) + to2(rgb.g) + to2(rgb.b);
  }

  function lerpColor(aHex, bHex, t) {
    const a = hexToRgb(aHex);
    const b = hexToRgb(bHex);
    if (!a || !b) return aHex;
    return rgbToHex({
      r: lerp(a.r, b.r, t),
      g: lerp(a.g, b.g, t),
      b: lerp(a.b, b.b, t)
    });
  }

  function lerpColorRamp(colors, p) {
    if (!colors || colors.length === 0) return '#000000';
    if (colors.length === 1) return colors[0];

    const n = colors.length - 1;
    const scaled = clamp01(p) * n;
    const i = Math.floor(scaled);
    const t = scaled - i;

    const c0 = colors[Math.max(0, Math.min(n, i))];
    const c1 = colors[Math.max(0, Math.min(n, i + 1))];

    return lerpColor(c0, c1, t);
  }

  function iterAllCells(fn) {
    const root = model.getRoot();
    if (!root) return;
    (function visit(cell) {
      fn(cell);
      const n = model.getChildCount(cell);
      for (let i = 0; i < n; i++) visit(model.getChildAt(cell, i));
    })(root);
  }

  function modeKey(mode) {
    return mode === MODE_CHANGE ? ATTR_EDITED : ATTR_CREATED;
  }

  function actorKey(mode) {
    return mode === MODE_CHANGE ? ATTR_EDITED_BY : ATTR_CREATED_BY;
  }

  function usersApi() {
    return typeof window !== 'undefined' && window.Trellis && window.Trellis.users;
  }

  function actorMetadata(metadata) {
    const users = usersApi();
    if (users && typeof users.withActorMetadata === 'function') return users.withActorMetadata(metadata || {});
    return Object.assign({}, metadata || {});
  }

  function currentActorUserId() {
    const users = usersApi();
    const user = users && typeof users.getCurrentUser === 'function' ? users.getCurrentUser() : null;
    return user && user.id ? String(user.id) : '';
  }

  function stampActor(cell, kind, edit) {
    const users = usersApi();
    if (users && edit && typeof users.stampActorIntoEdit === 'function') users.stampActorIntoEdit(edit, cell, kind);
    else if (users && typeof users.stampActorOnCell === 'function') users.stampActorOnCell(cell, kind);
  }

  function isDirectEditChange(ch) {
    const n = ch && ch.constructor && ch.constructor.name;
    return n === 'mxStyleChange' ||
      n === 'mxValueChange' ||
      n === 'mxTerminalChange' ||
      n === 'mxGeometryChange' ||
      n === 'mxCollapseChange' ||
      n === 'mxVisibleChange';
  }

  // -------------------- History identity + serialization --------------------

  function makeHistoryId(prefix) {
    const rand = Math.random().toString(36).slice(2, 10);
    return prefix + '_' + Date.now().toString(36) + '_' + rand;
  }

  function hashString(text) {
    const s = String(text == null ? '' : text);
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 = Math.imul(h2 ^ c, 0x85ebca6b);
    }
    return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  }

  function uniqueArray(values) {
    const out = [];
    const seen = new Set();
    for (let i = 0; i < (values || []).length; i++) {
      const v = values[i];
      if (v == null || v === '' || seen.has(v)) continue;
      seen.add(v);
      out.push(v);
    }
    return out;
  }

  function finiteNumberOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function normalizeBounds(bounds) {
    if (!bounds) return null;
    const x = finiteNumberOrNull(bounds.x);
    const y = finiteNumberOrNull(bounds.y);
    const width = finiteNumberOrNull(bounds.width != null ? bounds.width : bounds.w);
    const height = finiteNumberOrNull(bounds.height != null ? bounds.height : bounds.h);
    if (x == null || y == null || width == null || height == null) return null;
    return { x, y, width: Math.max(1, width), height: Math.max(1, height) };
  }

  function unionBounds(a, b) {
    const left = normalizeBounds(a);
    const right = normalizeBounds(b);
    if (!left) return right;
    if (!right) return left;
    const x1 = Math.min(left.x, right.x);
    const y1 = Math.min(left.y, right.y);
    const x2 = Math.max(left.x + left.width, right.x + right.width);
    const y2 = Math.max(left.y + left.height, right.y + right.height);
    return { x: x1, y: y1, width: Math.max(1, x2 - x1), height: Math.max(1, y2 - y1) };
  }

  function centerOfBounds(bounds) {
    const b = normalizeBounds(bounds);
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
  }

  function normalizeCenter(center) {
    if (!center) return null;
    const x = finiteNumberOrNull(center.x);
    const y = finiteNumberOrNull(center.y);
    return x == null || y == null ? null : { x, y };
  }

  function normalizeViewport(viewport) {
    if (!viewport) return null;
    const x = finiteNumberOrNull(viewport.x);
    const y = finiteNumberOrNull(viewport.y);
    const scale = finiteNumberOrNull(viewport.scale);
    if (x == null || y == null) return null;
    return scale == null ? { x, y } : { x, y, scale };
  }

  function captureViewportContext() {
    const view = graph.view || {};
    const scale = finiteNumberOrNull(view.scale) || 1;
    const tr = view.translate || { x: 0, y: 0 };
    const container = graph.container || {};
    const scrollLeft = finiteNumberOrNull(container.scrollLeft) || 0;
    const scrollTop = finiteNumberOrNull(container.scrollTop) || 0;
    return { x: scrollLeft / scale - (Number(tr.x) || 0), y: scrollTop / scale - (Number(tr.y) || 0), scale };
  }

  function cellModelBounds(cell) {
    if (!cell || cell === model.getRoot()) return null;
    const geo = cell.getGeometry ? cell.getGeometry() : cell.geometry;
    if (!geo) return null;
    let x = finiteNumberOrNull(geo.x);
    let y = finiteNumberOrNull(geo.y);
    const width = finiteNumberOrNull(geo.width);
    const height = finiteNumberOrNull(geo.height);
    if (x == null || y == null || width == null || height == null) return null;
    let parent = model.getParent && model.getParent(cell);
    while (parent && parent !== model.getRoot()) {
      const pGeo = parent.getGeometry ? parent.getGeometry() : parent.geometry;
      if (pGeo) {
        x += finiteNumberOrNull(pGeo.x) || 0;
        y += finiteNumberOrNull(pGeo.y) || 0;
      }
      parent = model.getParent && model.getParent(parent);
    }
    return normalizeBounds({ x, y, width, height });
  }

  function boundsForCells(cells) {
    let out = null;
    for (let i = 0; i < (cells || []).length; i++) out = unionBounds(out, cellModelBounds(cells[i]));
    return out;
  }

  function boundsForCellIds(ids) {
    const cells = [];
    for (let i = 0; i < (ids || []).length; i++) {
      const cell = model.getCell && model.getCell(ids[i]);
      if (cell) cells.push(cell);
    }
    return boundsForCells(cells);
  }

  function activeDiagramModelBounds() {
    let out = null;
    iterAllCells(function (cell) { out = unionBounds(out, cellModelBounds(cell)); });
    return out;
  }

  function fireHistoryLifecycleEvent(name, detail) {
    const payload = Object.assign({ graph, history: window.Trellis && window.Trellis.history }, detail || {});
    try {
      if (typeof mxEventObject !== 'undefined' && graph.fireEvent) graph.fireEvent(new mxEventObject(name, 'detail', payload));
    } catch (e) { }
    try {
      if (window && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') window.dispatchEvent(new window.CustomEvent(name, { detail: payload }));
    } catch (e) { }
  }

  function cloneRestoreAudit(audit) {
    if (!audit) return null;
    return safeParseJson(JSON.stringify(audit), null);
  }

  function createRestoreAudit(rev, beforeHash) {
    const now = nowMs();
    return {
      restoreId: makeHistoryId('restore'),
      sourceRevisionId: rev && rev.id || null,
      beforeHash: beforeHash || null,
      loadedHash: null,
      afterRehydrateHash: null,
      startedAt: now,
      loadedAt: null,
      rehydratedAt: null,
      completedAt: null,
      warnings: []
    };
  }

  function addRestoreAuditWarning(audit, code, message) {
    if (!audit) return;
    audit.warnings = audit.warnings || [];
    audit.warnings.push({ code: String(code || 'restoreWarning'), message: String(message || 'Restore warning') });
  }

  function waitForHistoryRehydrateTick() {
    if (typeof setTimeout !== 'function') return Promise.resolve();
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  function getHistoryIdentityCell() {
    const firstPage = ui.pages && ui.pages[0]; // NEW
    const pageRoot = firstPage && firstPage.root; // NEW
    const firstLayer = pageRoot && model.getChildCount(pageRoot) ? model.getChildAt(pageRoot, 0) : null; // NEW
    return firstLayer || (graph.getDefaultParent && graph.getDefaultParent()) || model.getRoot(); // CHANGE
  }

  function getDiagramHistoryId() {
    if (graph.__ccDiagramHistoryId) return graph.__ccDiagramHistoryId; // NEW
    const cell = getHistoryIdentityCell();
    let id = ui.fileNode && ui.fileNode.getAttribute(ATTR_HISTORY_ID); // NEW: identity survives selecting/deleting the first page.
    const firstPage = ui.pages && ui.pages[0]; // NEW
    if (!id && firstPage && firstPage.node) try { // NEW: the first page can be compressed and unloaded when another page is selected.
      let page = firstPage.node;
      if (!page.getElementsByTagName('mxGraphModel').length && typeof Graph !== 'undefined' && Graph.decompress) page = mxUtils.parseXml(Graph.decompress(page.textContent));
      const entries = Array.from(page.getElementsByTagName('*'));
      const identity = entries.find(node => node.getAttribute(ATTR_HISTORY_ID)) || entries.find(node => node.getAttribute('trellis_users_diagram_id'));
      if (identity) id = identity.getAttribute(ATTR_HISTORY_ID) || identity.getAttribute('trellis_users_diagram_id');
    } catch (_) { /* The active model still provides a usable identity on an unsaved document. */ }
    if (!id) id = cell && (getAttrStr(cell, ATTR_HISTORY_ID) || getAttrStr(cell, 'trellis_users_diagram_id')); // CHANGE: preserve established sharing identity.
    if (!id) id = makeHistoryId('diagram');
    graph.__ccDiagramHistoryId = id;
    if (ui.fileNode && !ui.fileNode.getAttribute(ATTR_HISTORY_ID)) ui.fileNode.setAttribute(ATTR_HISTORY_ID, id); // NEW: persisted on the next ordinary save.
    if (cell && cell !== model.getRoot() && getAttrStr(cell, ATTR_HISTORY_ID) == null) {
      try { ensureXmlValue(cell); cell.setAttribute(ATTR_HISTORY_ID, id); } catch (e) { }
    }
    return id;
  }

  function serializeActivePageXml() {
    if (typeof graph.__trellisHistoryTestSerialize === 'function') {
      return String(graph.__trellisHistoryTestSerialize());
    }
    if (ui.getXmlFileData && typeof mxUtils !== 'undefined') return mxUtils.getXml(ui.getXmlFileData(true, false, true)); // NEW: all pages, uncompressed.
    if (typeof mxCodec !== 'undefined' && typeof mxUtils !== 'undefined' && mxUtils.getXml) {
      const enc = new mxCodec();
      return mxUtils.getXml(enc.encode(model));
    }
    throw new Error('Diagram XML serialization is unavailable.');
  }

  function decompressSnapshotXml(snapshot) {
    const raw = snapshot && (snapshot.compressed_xml || snapshot.xml || snapshot.compressedXml);
    if (snapshot && snapshot.compressed_kind === 'graph-compress' && typeof Graph !== 'undefined' && Graph && typeof Graph.decompress === 'function') {
      try { return Graph.decompress(raw); } catch (e) { return null; }
    }
    return raw;
  }

  function restoreActivePageXml(xml) {
    if (graph.__trellisLocalView && !graph.__trellisLocalView.isApplying()) return graph.__trellisLocalView.apply(() => restoreActivePageXml(xml)); // NEW: local history restores retain personal folds and replace authored geometry.
    if (typeof graph.__trellisHistoryTestRestore === 'function') {
      graph.__trellisHistoryTestRestore(xml);
      return;
    }
    const doc = mxUtils.parseXml(xml);
    const node = doc.documentElement;
    if (node.nodeName === 'mxfile' && ui.setFileData) { // CHANGE
      window.TrellisContentPolicy?.validateWorkspaceIdentity?.(ui.pages?.[0]?.getId?.(), node.getElementsByTagName('diagram')[0]?.getAttribute('id')); // NEW
      ui.setFileData(xml); return; // NEW
    } // NEW
    if (ui.editor && typeof ui.editor.setGraphXml === 'function') {
      ui.editor.setGraphXml(node);
      return;
    }
    if (typeof mxCodec !== 'undefined' && typeof mxGraphModel !== 'undefined') {
      const nextModel = new mxGraphModel();
      new mxCodec(node.ownerDocument).decode(node, nextModel);
      if (typeof model.setRoot === 'function') model.setRoot(nextModel.getRoot());
    }
  }

  function boundsFromXmlCellMap(map, ids) {
    let out = null;
    const idList = Array.isArray(ids) ? ids : null;
    if (idList) {
      for (let i = 0; i < idList.length; i++) {
        const entry = map && map.get && map.get(idList[i]);
        out = unionBounds(out, entry && entry.bounds);
      }
      return out;
    }
    if (map && typeof map.forEach === 'function') {
      map.forEach(function (entry, id) {
        if (id === '0' || id === '1') return;
        out = unionBounds(out, entry && entry.bounds);
      });
    }
    return out;
  }

  function boundsFromSnapshotDiff(previousXml, currentXml) {
    if (!previousXml || !currentXml) return null;
    const diff = diffSnapshotWithCurrent(previousXml, currentXml);
    const current = parseXmlCellMap(currentXml);
    let out = null;
    for (let i = 0; i < diff.added.length; i++) out = unionBounds(out, current.get(diff.added[i]) && current.get(diff.added[i]).bounds);
    for (let i = 0; i < diff.changed.length; i++) out = unionBounds(out, current.get(diff.changed[i]) && current.get(diff.changed[i]).bounds);
    for (let i = 0; i < diff.deleted.length; i++) out = unionBounds(out, diff.deleted[i] && diff.deleted[i].bounds);
    return out;
  }

  function computeHistoryViewTarget(meta, currentXml, previousXml) {
    const affectedIds = uniqueArray(meta && meta.affectedCellIds || []);
    let bounds = normalizeBounds(meta && meta.bounds);
    if (!bounds) bounds = boundsForCellIds(affectedIds);
    if (!bounds && previousXml && affectedIds.length) bounds = boundsFromXmlCellMap(parseXmlCellMap(previousXml), affectedIds);
    if (!bounds) bounds = boundsFromSnapshotDiff(previousXml, currentXml);
    if (!bounds) bounds = activeDiagramModelBounds();
    if (!bounds) bounds = boundsFromXmlCellMap(parseXmlCellMap(currentXml));
    bounds = normalizeBounds(bounds);
    const center = normalizeCenter(meta && meta.center) || centerOfBounds(bounds);
    const viewport = normalizeViewport(meta && meta.viewport) || captureViewportContext();
    return { bounds, center, viewport };
  }

  function extractAffectedCellIds(edit) {
    const ids = [];
    const changes = (edit && edit.changes) || [];
    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      const cell = ch && (ch.cell || ch.child || ch.previous || ch.terminal || null);
      if (cell && cell.id) ids.push(cell.id);
    }
    return uniqueArray(ids);
  }

  function extractChangeTypes(edit) {
    const out = [];
    const changes = (edit && edit.changes) || [];
    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      const name = ch && ch.constructor && ch.constructor.name;
      if (name) out.push(name);
    }
    return uniqueArray(out);
  }

  // -------------------- HistoryStore --------------------

  /** Document-scoped adapter; verification, SQLite and pruning belong to the main process. */ // NEW
  function createHistoryStore() { // CHANGE
    const bridge = window.trellisHistory; // CHANGE
    const warnings = { initialization: '', recording: '', statistics: '' }; // NEW: success in one subsystem cannot erase a failure in another.
    const store = { ready: false, token: 0, generation: null, get warning() { return Object.values(warnings).filter(Boolean).join('\n'); } }; // CHANGE
    let active = null, initializing = null; // NEW
    const currentFile = () => ui.getCurrentFile ? ui.getCurrentFile() : null; // NEW
    const currentActor = () => (graph.__trellisUsers || window.Trellis?.users)?.getCurrentUser?.()?.id || ''; // NEW
    function matches(context) { // NEW
      return active === context && context.file === currentFile() && context.diagramId === getDiagramHistoryId() && context.actor === currentActor(); // NEW
    } // NEW
    function capture() { // NEW
      if (active && matches(active)) return active; // NEW
      invalidate(); // NEW
      active = Object.freeze({ file: currentFile(), diagramId: getDiagramHistoryId(), actor: currentActor(), token: store.token }); // NEW
      return active; // NEW
    } // NEW
    function request(method, payload, context = active) { // CHANGE
      if (!context || !matches(context)) return Promise.reject(new Error('History document context changed.')); // NEW
      return bridge.request(method, Object.assign({ diagramId: context.diagramId, token: context.token, filePath: context.file?.fileObject?.path || null }, payload || {})); // CHANGE
    } // CHANGE
    function init() { // CHANGE
      const context = capture(); // NEW
      if (store.ready) return Promise.resolve(store); // NEW
      if (initializing) return initializing; // NEW
      if (!bridge || typeof bridge.request !== 'function') { warnings.initialization = 'History storage is unavailable in this environment.'; return Promise.resolve(store); } // CHANGE
      const operation = async () => { // NEW
        try { // CHANGE
          const sharing = graph.__trellisSharing; // CHANGE
          await sharing?.whenDocumentReady?.(); // NEW: accepted XML is requested only after login and managed-view setup.
          if (!matches(context)) return store; // NEW
          const xml = sharing?.isExplicitRefresh?.() ? await sharing.historyXml() : serializeActivePageXml(); // CHANGE
          if (!matches(context)) return store; // NEW
          if (!xml) throw new Error('The accepted shared project is unavailable.'); // CHANGE
          const result = await request('initialize', { xml, metadata: actorMetadata({}) }, context); // CHANGE
          if (!matches(context)) return store; // NEW
          store.generation = result.generation; store.ready = true; warnings.initialization = ''; // CHANGE
          graph.__ccHistoryStorage = result.statistics; await refreshStatistics(); // CHANGE
        } catch (error) { if (matches(context)) warnings.initialization = 'History initialization failed: ' + error.message; } // CHANGE: stale failures cannot overwrite another document's state.
        return store; // CHANGE
      }; // NEW
      initializing = Promise.resolve().then(operation).finally(() => { if (matches(context)) { initializing = null; refreshStorageDisplay(); } }); // NEW
      return initializing; // NEW
    } // CHANGE
    async function listRevisions() { return store.ready ? request('list', { limit: 100, offset: graph.__ccHistoryOffset || 0 }) : []; } // CHANGE
    async function getLatestRevision() { // CHANGE
      const latest = store.ready ? await request('latest') : null; // CHANGE
      return latest ? Object.assign({}, latest, { diagram_hash: latest.diagramHash, snapshot_id: latest.id }) : null; // CHANGE
    } // CHANGE
    async function loadSnapshot(id) { // CHANGE
      const context = active, result = await request('read', { revisionId: id }, context); // CHANGE
      if (!matches(context)) throw new Error('History document context changed.'); // CHANGE
      return { compressed_xml: result.xml, compressed_kind: 'plain' }; // CHANGE
    } // CHANGE
    async function recordRevision(revision, snapshot) { // CHANGE
      if (!store.ready) return false; // CHANGE
      const context = active; // CHANGE
      const xml = snapshot.compressedKind === 'graph-compress' ? Graph.decompress(snapshot.compressedXml) : snapshot.compressedXml; // CHANGE
      try { // NEW
        const saved = await request('record', { xml, metadata: revision, generation: store.generation, forceFull: revision.checkpoint || revision.action === 'restore' || revision.action === 'baseline' }, context); // CHANGE
        if (!matches(context)) return false; // CHANGE
        Object.assign(revision, saved); snapshot.snapshotId = saved.id; // CHANGE
        delete snapshot.compressedXml; delete snapshot.compressedKind; delete snapshot.checksum; snapshot.byteSize = saved.payloadBytes; snapshot.storageKind = saved.storageKind; // CHANGE
        warnings.recording = ''; await refreshStatistics(); return true; // CHANGE
      } catch (error) { if (matches(context)) warnings.recording = 'History recording failed: ' + error.message; throw error; } // NEW
    } // CHANGE
    async function refreshDiagramSize(context) { // NEW
      if (!context?.file?.fileObject?.path) { graph.__ccDiagramStorageBytes = null; return; } // NEW
      try { // NEW
        const stat = await new Promise((resolve, reject) => { // NEW
          if (!window.electron?.request) { resolve(context.file.stat); return; } // NEW
          window.electron.request({ action: 'fileStat', file: context.file.fileObject.path }, resolve, message => reject(new Error(message))); // NEW
        }); // NEW
        if (matches(context)) graph.__ccDiagramStorageBytes = Number.isFinite(stat?.size) ? stat.size : null; // NEW
      } catch (_) { if (matches(context)) graph.__ccDiagramStorageBytes = null; } // NEW
    } // NEW
    async function refreshStatistics() { // CHANGE
      const context = capture(); await refreshDiagramSize(context); // NEW: saved diagram bytes do not depend on SQLite initialization.
      if (!matches(context)) return; // NEW
      if (!store.ready) { if (!initializing) await init(); refreshStorageDisplay(); return; } // CHANGE
      try { // CHANGE
        const result = await request('statistics', null, context); // CHANGE
        if (matches(context)) { graph.__ccHistoryStorage = result; store.generation = result.generation; warnings.statistics = ''; } // CHANGE
      } catch (error) { if (matches(context)) { graph.__ccHistoryStorage = null; warnings.statistics = 'History statistics failed: ' + error.message; } } // CHANGE
      if (matches(context)) refreshStorageDisplay(); // NEW
    } // CHANGE
    function invalidate() { store.token += 1; store.ready = false; for (const name of Object.keys(warnings)) warnings[name] = ''; active = null; initializing = null; graph.__ccHistoryStorage = null; graph.__ccDiagramStorageBytes = null; } // CHANGE
    async function adoptBaseline(xml) { return store.ready ? request('baseline', { xml }) : null; } // CHANGE
    return { init, getLatestRevision, listRevisions, loadSnapshot, recordRevision, refreshStatistics, invalidate, adoptBaseline, get contextToken() { return store.token; }, get ready() { return store.ready; }, get disabled() { return !bridge; }, get warning() { return store.warning; } }; // CHANGE
  } // CHANGE

  function safeParseJson(text, fallback) {
    try { return JSON.parse(text); } catch (e) { return fallback; }
  }

  // -------------------- HistoryRecorder --------------------

  function createHistoryRecorder(store) {
    const txStack = [];
    let pending = null;
    let settleTimer = null;
    let latestHash = null;
    let latestXml = null;
    let latestRevisionId = null;
    let recording = false;
    let latestEntry = null; // NEW: only saved checkpoints are eligible for sharing.
    let generation = 0; // NEW: a remote replacement invalidates pending local recorder state.

    function normalizeMetadata(metadata) {
      const meta = actorMetadata(metadata || {});
      const category = HISTORY_CATEGORIES.indexOf(meta.category) >= 0 ? meta.category : 'Diagram';
      return {
        category,
        action: String(meta.action || 'change'),
        origin: String(meta.origin || 'drawio'),
        title: String(meta.title || category + ' change'),
        tags: uniqueArray(meta.tags || []),
        actorUserId: meta.actorUserId ? String(meta.actorUserId) : '',
        actorName: meta.actorName ? String(meta.actorName) : '',
        actorRole: meta.actorRole ? String(meta.actorRole) : '',
        affectedCellIds: uniqueArray(meta.affectedCellIds || []),
        changeTypes: uniqueArray(meta.changeTypes || []),
        bounds: normalizeBounds(meta.bounds),
        center: normalizeCenter(meta.center),
        viewport: normalizeViewport(meta.viewport),
        checkpoint: !!meta.checkpoint,
        restoredFromRevisionId: meta.restoredFromRevisionId || null,
        restoreAudit: meta.restoreAudit || null
      };
    }

    function mergePending(meta, edit) {
      const normalized = normalizeMetadata(meta);
      if (!pending) pending = normalized;
      else {
        if (pending.category === 'Diagram' && normalized.category !== 'Diagram') pending.category = normalized.category;
        if (pending.action === 'change' && normalized.action !== 'change') pending.action = normalized.action;
        if (!pending.title || pending.title === 'Diagram change') pending.title = normalized.title;
        pending.origin = pending.origin === 'drawio' ? normalized.origin : pending.origin;
        pending.actorUserId = pending.actorUserId || normalized.actorUserId;
        pending.actorName = pending.actorName || normalized.actorName;
        pending.actorRole = pending.actorRole || normalized.actorRole;
        pending.tags = uniqueArray((pending.tags || []).concat(normalized.tags || [], normalized.category));
        pending.bounds = unionBounds(pending.bounds, normalized.bounds);
        pending.center = normalizeCenter(normalized.center) || pending.center;
        pending.viewport = normalizeViewport(normalized.viewport) || pending.viewport;
        pending.checkpoint = pending.checkpoint || normalized.checkpoint;
        pending.restoredFromRevisionId = pending.restoredFromRevisionId || normalized.restoredFromRevisionId;
        pending.restoreAudit = pending.restoreAudit || normalized.restoreAudit;
      }
      pending.affectedCellIds = uniqueArray((pending.affectedCellIds || []).concat(normalized.affectedCellIds || [], extractAffectedCellIds(edit)));
      pending.changeTypes = uniqueArray((pending.changeTypes || []).concat(normalized.changeTypes || [], extractChangeTypes(edit)));
      scheduleStableRecord();
    }

    function recordModelChange(edit, capturedMetadata) {
      if (graph.__ccMapInternalChange || graph.__ccHistoryRestoring || graph.__trellisLocalViewChanging || graph.__trellisSharingApplying) return; // CHANGE
      const active = capturedMetadata || activeTransactionMetadata();
      mergePending(active || { category: 'Diagram', action: 'change', origin: 'drawio', title: inferTitleFromEdit(edit) }, edit);
    }

    function captureActiveTransactionMetadata() {
      return activeTransactionMetadata();
    }

    function activeTransactionMetadata() {
      if (!txStack.length) return null;
      const outer = Object.assign({}, txStack[0]);
      for (let i = 1; i < txStack.length; i++) {
        outer.tags = uniqueArray((outer.tags || []).concat(txStack[i].tags || [], txStack[i].category));
        outer.affectedCellIds = uniqueArray((outer.affectedCellIds || []).concat(txStack[i].affectedCellIds || []));
        outer.changeTypes = uniqueArray((outer.changeTypes || []).concat(txStack[i].changeTypes || []));
        outer.bounds = unionBounds(outer.bounds, txStack[i].bounds);
        outer.center = normalizeCenter(txStack[i].center) || outer.center;
        outer.viewport = normalizeViewport(txStack[i].viewport) || outer.viewport;
      }
      return outer;
    }

    function inferTitleFromEdit(edit) {
      const types = extractChangeTypes(edit);
      if (types.indexOf('mxChildChange') >= 0) return 'Diagram structure changed';
      if (types.indexOf('mxGeometryChange') >= 0) return 'Diagram layout changed';
      if (types.indexOf('mxStyleChange') >= 0) return 'Diagram style changed';
      if (types.indexOf('mxValueChange') >= 0) return 'Content changed';
      return 'Diagram changed';
    }

    function scheduleStableRecord() {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(function () {
        settleTimer = null;
        recordStableRevision(false);
      }, HISTORY_SETTLE_MS);
    }

    async function recordStableRevision(force) {
      if (recording) return;
      const meta = pending || normalizeMetadata({ category: 'System', action: 'baseline', origin: 'history', title: 'Opened diagram baseline' });
      pending = null;
      recording = true;
      const recordGeneration = generation, recordToken = store.contextToken; // CHANGE: XML and recording remain bound to the original document scope.
      try {
        const sharing = graph.__trellisSharing; // NEW
        const xml = sharing?.isExplicitRefresh?.() ? await sharing.historyXml() : serializeActivePageXml(); // CHANGE: shared history never records a mixed stale/current view.
        if (recordGeneration !== generation || recordToken !== store.contextToken) return null; // NEW
        if (!xml) return null; // NEW: never substitute a stale view after an accepted-state read failure.
        const hash = hashString(xml);
        if (!force && latestHash === hash && !meta.checkpoint) return latestEntry; // CHANGE
        const diagramId = getDiagramHistoryId();
        const snapshotId = makeHistoryId('snap');
        const viewTarget = computeHistoryViewTarget(meta, xml, latestXml);
        const revision = {
          id: makeHistoryId('rev'),
          timestamp: nowMs(),
          category: meta.category,
          tags: uniqueArray(meta.tags || []),
          action: meta.action,
          origin: meta.origin,
          title: meta.title,
          actorUserId: meta.actorUserId || '',
          actorName: meta.actorName || '',
          actorRole: meta.actorRole || '',
          affectedCellIds: uniqueArray(meta.affectedCellIds || []),
          changeTypes: uniqueArray(meta.changeTypes || []),
          bounds: viewTarget.bounds,
          center: viewTarget.center,
          viewport: viewTarget.viewport,
          counts: { affectedCells: uniqueArray(meta.affectedCellIds || []).length, changeTypes: uniqueArray(meta.changeTypes || []).length },
          snapshotId,
          parentRevisionId: latestRevisionId,
          restoredFromRevisionId: meta.restoredFromRevisionId || null,
          restoreAudit: meta.restoreAudit || null,
          diagramHistoryId: diagramId,
          diagramHash: hash,
          trellisVersion: '2.3.1',
          pluginVersion: 'history-v2', // CHANGE
          schemaVersion: HISTORY_SCHEMA_VERSION,
          checkpoint: !!meta.checkpoint
        };
        const snapshot = { snapshotId, compressedXml: xml, compressedKind: 'plain' }; // CHANGE: compression and byte accounting happen once, in the history service.
        const saved = await store.recordRevision(revision, snapshot);
        if (saved && recordGeneration === generation) { // CHANGE
          if (graph.__ccHistoryWarning?.startsWith('History recording failed:')) graph.__ccHistoryWarning = ''; // NEW
          latestHash = hash;
          latestXml = xml;
          latestRevisionId = revision.id;
          latestEntry = { revision, snapshot }; // NEW
          if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisHistoryRevisionRecorded', { detail: { revision, snapshot } })); // NEW: sharing publishes after a successful save.
          if (!graph.__ccHistoryOffset) graph.__ccHistoryRevisions = [revision].concat((graph.__ccHistoryRevisions || []).slice(0, 100).filter(item => item.id !== revision.id)).slice(0, 100); // CHANGE: recording never traverses or replaces an older browsed page.
          updateHistoryUI(); // CHANGE
          return latestEntry; // NEW
        }
      } catch (e) {
        if (recordGeneration === generation && recordToken === store.contextToken) { graph.__ccHistoryWarning = 'History recording failed: ' + (e && e.message ? e.message : String(e)); updateHistoryUI(); } // CHANGE: obsolete recording errors cannot replace the current document's status.
      } finally {
        recording = false;
        if (pending) scheduleStableRecord(); // NEW: retry a settled edit whose timer fired during a slow write or vacuum.
      }
    }

    function run(metadata, operation) {
      const normalized = normalizeMetadata(metadata);
      txStack.push(normalized);
      let result;
      try {
        result = typeof operation === 'function' ? operation() : undefined;
      } catch (e) {
        txStack.pop();
        throw e;
      }
      if (result && typeof result.then === 'function') {
        return result.finally(function () { txStack.pop(); });
      }
      txStack.pop();
      return result;
    }

    async function initializeBaseline() { // CHANGE
      const baselineGeneration = generation; await store.init(); // CHANGE
      if (baselineGeneration !== generation) return; // NEW
      if (!store.ready) { updateHistoryUI(); return; }
      const diagramId = getDiagramHistoryId();
      const latest = await store.getLatestRevision(diagramId).catch(error => { if (baselineGeneration !== generation) return null; throw error; }); // CHANGE: an obsolete native failure cannot reach the new document's warning handler.
      if (baselineGeneration !== generation) return; // NEW
      if (latest) {
        latestHash = null; // CHANGE: canonical storage hashes differ from renderer serialization.
        latestRevisionId = latest.id;
        try {
          const snapshot = await store.loadSnapshot(latest.snapshot_id); // CHANGE
          if (baselineGeneration !== generation) return; // NEW
          latestXml = decompressSnapshotXml(snapshot);
          const sharing = graph.__trellisSharing; // NEW
          const current = sharing?.isExplicitRefresh?.() ? await sharing.historyXml() : serializeActivePageXml(); // CHANGE
          if (baselineGeneration !== generation) return; // NEW
          latestHash = current ? hashString(current) : null;
        } catch (e) { if (baselineGeneration === generation) latestXml = null; } // CHANGE
        await refreshHistoryRevisions();
        return;
      }
      pending = normalizeMetadata({ category: 'System', action: 'baseline', origin: 'history', title: 'Opened diagram baseline' });
      await recordStableRevision(true);
    }

    function createCheckpoint(title) {
      pending = normalizeMetadata({ category: 'History', action: 'checkpoint', origin: 'history', title: title || 'Named checkpoint', checkpoint: true });
      return recordStableRevision(true);
    }

    async function recordRestore(restoredFromRevisionId, audit) {
      pending = normalizeMetadata({ category: 'History', action: 'restore', origin: 'history', title: 'Restored historical revision', restoredFromRevisionId, restoreAudit: cloneRestoreAudit(audit) });
      await recordStableRevision(true);
    }

    async function flushForSharing() { // NEW: await any active write, then capture the actual saved checkpoint.
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = null;
      while (recording) await new Promise(resolve => setTimeout(resolve, 10));
      await recordStableRevision(false);
      const sharing = graph.__trellisSharing; // NEW
      const xml = sharing?.isExplicitRefresh?.() ? await sharing.historyXml() : serializeActivePageXml(); // NEW
      return xml && latestHash === hashString(xml) && latestEntry ? { ...latestEntry, xml } : null; // CHANGE: publication binds the checkpoint to exactly the accepted XML it describes.
    }
    async function captureBeforeRestore() { // NEW
      const currentGeneration = generation;
      if (settleTimer) clearTimeout(settleTimer); settleTimer = null;
      while (recording) await new Promise(resolve => setTimeout(resolve, 10));
      if (generation !== currentGeneration) return null;
      return recordStableRevision(true);
    }

    function resetForDocument() { // NEW
      generation++; pending = null; latestHash = null; latestXml = null; latestRevisionId = null; latestEntry = null; // NEW
      if (settleTimer) clearTimeout(settleTimer); settleTimer = null; historyStore.invalidate(); // NEW
      graph.__ccHistoryWarning = ''; // NEW: warnings belong to the retired document or actor.
      graph.__ccSharedHistoryStorage = null; graph.__ccAdoptedHistoryId = null; graph.__ccAdoptedHistoryXml = null; refreshStorageDisplay(); // NEW
    } // NEW

    function applyRemoteBaseline() { // NEW: receiving content must not be attributed to the local actor.
      generation++;
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = null;
      pending = null;
      const sharing = graph.__trellisSharing; // NEW
      if (sharing?.isExplicitRefresh?.()) { // NEW: displayed objects may omit already accepted shared history.
        const currentGeneration = generation;
        latestHash = null; latestXml = null; latestRevisionId = null; latestEntry = null;
        sharing.historyXml().then(async xml => {
          if (!xml || generation !== currentGeneration) return;
          const revision = await historyStore.adoptBaseline(xml);
          if (generation !== currentGeneration) return;
          latestXml = xml; latestHash = hashString(xml); latestRevisionId = revision?.id || null;
          if (revision) { graph.__ccAdoptedHistoryId = revision.id; graph.__ccAdoptedHistoryXml = xml; }
        }).catch(error => { if (generation === currentGeneration) { graph.__ccHistoryWarning = error.message; updateHistoryUI(); } });
        return false;
      }
      latestXml = serializeActivePageXml();
      latestHash = hashString(latestXml);
      const capturedXml = latestXml, currentGeneration = generation; // NEW
      const matching = capturedXml === graph.__ccAdoptedHistoryXml ? (graph.__ccHistoryRevisions || []).find(revision => revision.id === graph.__ccAdoptedHistoryId) : null; // CHANGE
      latestRevisionId = matching ? matching.id : null;
      latestEntry = null;
      historyStore.adoptBaseline(capturedXml).then(revision => { if (revision && generation === currentGeneration) { latestRevisionId = revision.id; graph.__ccAdoptedHistoryId = revision.id; graph.__ccAdoptedHistoryXml = capturedXml; } }).catch(error => { if (generation === currentGeneration) { graph.__ccHistoryWarning = error.message; updateHistoryUI(); } }); // NEW: storage uses SHA-256 over normalized content rather than the renderer's lightweight hash.
      return !!matching; // NEW: sharing can retry parent attribution when history arrives after XML.
    }

    return { initializeBaseline, recordModelChange, captureActiveTransactionMetadata, run, createCheckpoint, recordRestore, recordStableRevision, flushForSharing, captureBeforeRestore, applyRemoteBaseline, resetForDocument }; // CHANGE
  }

  const historyStore = createHistoryStore();
  const historyRecorder = createHistoryRecorder(historyStore);

  // -------------------- Tiler-group ignore --------------------

  const TILER_GROUP_STYLE_KEY = 'tiler_group';
  const TILER_GROUP_STYLE_VAL = '1';

  function getStyle(cell) {
    return (cell && typeof cell.getStyle === 'function') ? (cell.getStyle() || '') : (cell && cell.style ? cell.style : '') || '';
  }

  function getStoredStyle(cell) {
    if (!cell) return '';
    // Prefer the raw property if present (most direct)                                         
    if (typeof cell.style === 'string') return cell.style || '';
    // Fallback to API                                                                          
    if (typeof cell.getStyle === 'function') return cell.getStyle() || '';
    return '';
  }


  function isTilerGroup(cell) {
    if (!cell) return false;
    const st = getStoredStyle(cell);
    const styleHit = /(?:^|;)tiler_group=1(?:;|$)/.test(st);
    const attrHit = getAttrStr(cell, 'tiler_group') === '1';
    return styleHit || attrHit;
  }

  function hasTilerGroupAncestor(cell) {
    if (!cell) return false;
    let p = model.getParent(cell);
    while (p) {
      if (isTilerGroup(p)) return true;
      p = model.getParent(p);
    }
    return false;
  }

  function shouldIgnoreBecauseInTilerGroup(cell) {
    // Ignore descendants, but NOT the tiler group cell itself
    return !!cell && !isTilerGroup(cell) && hasTilerGroupAncestor(cell);
  }


  // -------------------- Timestamp stamping --------------------

  function stampAttributeIntoEdit(cell, key, value, edit) { // CHANGE: attribution metadata undoes together with content and actor stamps.
    const before = cell.value && cell.value.cloneNode ? cell.value.cloneNode(true) : cell.value;
    const node = cell.value && cell.value.cloneNode ? cell.value.cloneNode(true) : mxUtils.createXmlDocument().createElement('object');
    if (!cell.value?.cloneNode && cell.value != null) node.setAttribute('label', String(cell.value));
    if (value == null) node.removeAttribute(key); else node.setAttribute(key, String(value)); // CHANGE: removing starter suppression shares the timestamp undo boundary.
    cell.value = node; // CHANGE
    if (edit && Array.isArray(edit.changes)) {
      const change = { cell, previous: before, __trellisUsersActorStamp: true, execute() { const next = this.cell.value; this.cell.value = this.previous; this.previous = next; } };
      if (typeof edit.add === 'function') edit.add(change); else edit.changes.push(change);
    }
  }

  function stampCreatedIfMissing(cell, tNow, edit) {
    if (!shouldStyleCell(cell) || editContext?.recreated.has(cell)) return; // CHANGE
    if (getAttrMs(cell, ATTR_CREATED) == null) { stampAttributeIntoEdit(cell, ATTR_CREATED, tNow, edit); stampActor(cell, 'created', edit); } // CHANGE
  }

  function stampEdited(cell, tNow, edit) {
    if (!shouldStyleCell(cell)) return;
    stampAttributeIntoEdit(cell, ATTR_EDITED, tNow, edit); // CHANGE
    stampActor(cell, 'edited', edit);
  }

  function stampEditedContent(edit) { // CHANGE: actual content changes count even when no object is selected.
    const changes = (edit && edit.changes) || [];
    const inserted = new Set(changes.filter(change => change.constructor?.name === 'mxChildChange' && change.parent && !change.previous).map(change => change.child || change.cell)); // NEW
    const touched = new Map();
    const manuallyEdited = new Set(); // NEW: generated updates may advance facts without enabling starter badges.
    const tNow = nowMs();
    let did = false;

    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      if (ch.__trellisUsersActorStamp || (editContext ? !editContext.isContentChange(ch) : !isDirectEditChange(ch))) continue; // CHANGE
      const raw = ch.cell || ch.child || null, cell = editContext?.logicalCell(raw) || raw; // CHANGE
      if (!cell || !cell.id) continue;
      if (inserted.has(cell)) continue; // NEW: creation is the initial last-edit fallback, not a separate content edit.
      if (!shouldStyleCell(cell)) continue;
      if (shouldIgnoreBecauseInTilerGroup(cell)) continue;

      touched.set(cell.id, cell);
      if (!editContext || editContext.kindOf(ch) === 'manual') manuallyEdited.add(cell); // NEW
    }

    if (touched.size === 0) return false;

    model.beginUpdate();
    try {
      for (const cell of touched.values()) {
        if (manuallyEdited.has(cell) && getAttrStr(cell, 'trellis_starter_attribution_pending') === '1') stampAttributeIntoEdit(cell, 'trellis_starter_attribution_pending', null, edit); // NEW: Undo/Redo and rejection restore eligibility with the actual edit.
        stampEdited(cell, tNow, edit);
        did = true;
      }
    } finally {
      model.endUpdate();
    }

    return did;
  }

  function stampCreatedOnInsert(edit) {
    if (edit.undone || edit.redone) return false; // NEW: reattachment during Undo/Redo retains original facts.
    const changes = (edit && edit.changes) || [];
    const tNow = nowMs();
    let did = false;

    model.beginUpdate();
    try {
      for (let i = 0; i < changes.length; i++) {
        const ch = changes[i];
        if (ch.__trellisUsersActorStamp || (editContext && ['derived-presentation', 'attribution'].includes(editContext.kindOf(ch)))) continue; // NEW
        const name = ch && ch.constructor && ch.constructor.name;
        if (name !== 'mxChildChange') continue;

        const child = ch.child || ch.cell;
        if (!child || !child.id) continue;
        if (!shouldStyleCell(child)) continue;
        if (shouldIgnoreBecauseInTilerGroup(child)) continue;

        // Insert-like: child is being attached to a parent
        // mxChildChange commonly has ch.parent when attached, and ch.previous when detached
        const isAttach = (ch.parent != null);
        if (!isAttach) continue;

        if (!editContext?.recreated.has(child) && getAttrMs(child, ATTR_CREATED) == null) { // CHANGE
          stampAttributeIntoEdit(child, ATTR_CREATED, tNow, edit); // CHANGE
          stampActor(child, 'created', edit);
          did = true;
        }
      }
    } finally {
      model.endUpdate();
    }

    return did;
  }

  window.addEventListener('resize', function () {
    if (!panel) return;
    if (!isPanelVisible()) return;                                         // NEW (avoid 0x0 rect when hidden)
    readAndStorePanelSize();
  }, true);



  // Map decoration is owned by this graph, independently of authored style and Undo.
  const mapStyles = new Map(); let mapDisposed = false; // CHANGE
  const mapStyleKeys = ['strokeColor', 'strokeWidth', 'dashed', 'strokeOpacity']; // CHANGE
  const getAuthoredStyle = graph.getCellStyle; // CHANGE
  const getMapStyle = function (cell) { // CHANGE
    const base = getAuthoredStyle.apply(this, arguments), override = mapStyles.get(cell); // CHANGE
    const style = override ? Object.assign({}, base, override) : base; // CHANGE
    // Visibility wins regardless of which plugin installed its wrapper first.
    return graph.__trellisSuccessionVisibilityStyle?.(cell, style) || style; // CHANGE
  }; // CHANGE
  graph.getCellStyle = getMapStyle; // CHANGE
  function invalidateMapStyle(cell) { // CHANGE
    const view = graph.getView?.(), state = view?.getState?.(cell); // CHANGE
    if (state) state.invalidStyle = true; // CHANGE
    view?.invalidate?.(cell, false, false); // CHANGE
  } // CHANGE
  function setMapStyle(cell, values) { // CHANGE
    mapStyles.set(cell, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]))); // CHANGE
    invalidateMapStyle(cell); // CHANGE
  } // CHANGE
  const exportMapVariables = graph.getExportVariables; // CHANGE
  const mapExportVariables = function () { // CHANGE
    const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute?.('id') || ''; // CHANGE
    const rows = []; // CHANGE
    for (const [cell] of mapStyles) if (model.getCell(cell.id) === cell) { // CHANGE
      const style = graph.getCellStyle(cell); // CHANGE
      rows.push({ id: String(cell.id), style: Object.fromEntries(mapStyleKeys.map(key => [key, style[key]]).filter(([, value]) => value != null)) }); // CHANGE
    } // CHANGE
    return { ...(exportMapVariables?.apply(this, arguments) || {}), __trellisChangeMapProjection: { [page]: rows } }; // CHANGE
  }; // CHANGE
  graph.getExportVariables = mapExportVariables; // CHANGE
  const destroyMapGraph = graph.destroy; // CHANGE
  graph.destroy = function () { // CHANGE
    mapDisposed = true; clearMap(); // CHANGE
    if (graph.getCellStyle === getMapStyle) graph.getCellStyle = getAuthoredStyle; // CHANGE
    if (graph.getExportVariables === mapExportVariables) graph.getExportVariables = exportMapVariables; // CHANGE
    return destroyMapGraph?.apply(this, arguments); // CHANGE
  }; // CHANGE

  // -------------------- Scope + filtering --------------------

  function collectScopeCells(scope) {
    if (scope === SCOPE_SELECTION) return collectSelectionCellsOnly();
    if (scope === SCOPE_SUBTREE) return collectSubtreeCellsFromSingleSelection();
    return collectDiagramCells();
  }

  function collectDiagramCells() {
    const out = [];
    iterAllCells(function (cell) {
      if (shouldStyleCell(cell)) out.push(cell);
    });
    return out;
  }

  function collectSelectionCellsOnly() {
    const sel = (graph.getSelectionCells && graph.getSelectionCells()) || [];
    const out = [];
    const seen = new Set();
    for (let i = 0; i < sel.length; i++) {
      const c = sel[i];
      if (!c || !c.id) continue;
      if (!shouldStyleCell(c)) continue;
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push(c);
    }
    return out;
  }

  function collectSubtreeCellsFromSingleSelection() {
    const sel = (graph.getSelectionCells && graph.getSelectionCells()) || [];
    if (sel.length !== 1) return collectSelectionCellsOnly();

    const root = sel[0];
    const out = [];
    (function visit(cell) {
      if (shouldStyleCell(cell)) out.push(cell);

      // If this cell is a tiler group, do not include its descendants               
      if (isTilerGroup(cell)) return;

      const n = model.getChildCount(cell);
      for (let i = 0; i < n; i++) visit(model.getChildAt(cell, i));
    })(root);

    return out;
  }

  function windowMsFromSettings() {
    const v = Number(graph.__ccWindowValue);
    if (!Number.isFinite(v) || v <= 0) return null;

    const unit = graph.__ccWindowUnit;
    if (unit === 'minutes') return v * 60 * 1000;
    if (unit === 'hours') return v * 60 * 60 * 1000;
    return v * 24 * 60 * 60 * 1000; // days default
  }

  function getTimestampForMode(cell, mode) {
    if (mode === MODE_CHANGE) {
      const edited = getAttrMs(cell, ATTR_EDITED);
      if (edited != null) return edited;
      return getAttrMs(cell, ATTR_CREATED); // (fallback)
    }
    // MODE_CREATE
    return getAttrMs(cell, ATTR_CREATED);
  }


  function filterCellsByTimeSlice(cells, mode) {
    const ms = windowMsFromSettings();
    if (ms == null) {
      // no slicing: include all timestamped cells for range; still keep non-ts cells for unknown styling
      return { inRange: cells.slice(), tMin: null, tMax: null, windowMs: null };
    }

    const cutoff = nowMs() - ms;
    const inRange = [];
    let tMin = Infinity;
    let tMax = -Infinity;

    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const ts = getTimestampForMode(c, mode);
      if (ts == null) continue;
      if (ts < cutoff) continue;
      inRange.push(c);
      if (ts < tMin) tMin = ts;
      if (ts > tMax) tMax = ts;
    }

    if (inRange.length === 0) return { inRange: [], tMin: null, tMax: null, windowMs: ms };
    return { inRange, tMin, tMax, windowMs: ms };
  }

  function resolveUserFilterId() {
    const filter = graph.__ccUserFilter || 'all';
    if (filter === 'all') return '';
    if (filter === 'current') return currentActorUserId();
    if (filter.indexOf('user:') === 0) return filter.substring(5);
    return '';
  }

  function filterCellsByUser(cells, mode) {
    const userId = resolveUserFilterId();
    if (!userId) return cells;
    const key = actorKey(mode);
    const fallbackKey = mode === MODE_CHANGE ? ATTR_CREATED_BY : '';
    return (cells || []).filter(function (cell) {
      const actor = getAttrStr(cell, key) || (fallbackKey && getAttrStr(cell, fallbackKey)); // CHANGE: creation is a fallback only when last-editor attribution is absent.
      return actor === userId; // NEW
    });
  }

  function recomputeSliceRange(slice, mode) {
    let tMin = Infinity;
    let tMax = -Infinity;
    const inRange = (slice && slice.inRange) || [];
    for (let i = 0; i < inRange.length; i++) {
      const ts = getTimestampForMode(inRange[i], mode);
      if (ts == null) continue;
      if (ts < tMin) tMin = ts;
      if (ts > tMax) tMax = ts;
    }
    slice.tMin = tMin === Infinity ? null : tMin;
    slice.tMax = tMax === -Infinity ? null : tMax;
  }

  function positionForTimestamp(ts, tMin, tMax) {
    const span = (tMax - tMin);
    if (span <= 0) return 1;
    return clamp01((ts - tMin) / span);
  }

  function widthFromP(cell, p) {
    updateZoomStrokeMult();
    const m = graph.__ccZoomStrokeMult || 1;
    if (isVertex(cell)) return lerp(VERTEX_WIDTH_MIN, VERTEX_WIDTH_MAX, p) * m;
    return lerp(EDGE_WIDTH_MIN, EDGE_WIDTH_MAX, p) * m;
  }


  // -------------------- Apply map --------------------

  function applyMapBatched(mode) {
    const token = ++graph.__ccApplyToken;

    const scopeCells = collectScopeCells(graph.__ccScope);
    const currentCells = new Set(scopeCells); // CHANGE
    for (const cell of mapStyles.keys()) if (!currentCells.has(cell) || model.getCell(cell.id) !== cell) { mapStyles.delete(cell); invalidateMapStyle(cell); } // CHANGE
    const userScopedCells = filterCellsByUser(scopeCells, mode);
    const userFilterActive = !!resolveUserFilterId();
    const userScopedSet = new Set(userScopedCells.map(c => c.id));
    const slice = filterCellsByTimeSlice(userScopedCells, mode);
    recomputeSliceRange(slice, mode);

    const inRangeSet = new Set(slice.inRange.map(c => c.id));
    graph.__ccFiltered = buildNavList(slice.inRange, mode);
    graph.__ccNavIndex = 0;
    updateNavUI();

    let i = 0;

    function step() {
      if (mapDisposed || token !== graph.__ccApplyToken || graph.__ccMode !== mode) return; // CHANGE: cancelled frames never own a transaction.

      const end = Math.min(scopeCells.length, i + APPLY_BATCH_SIZE);

      for (; i < end; i++) {
        const cell = scopeCells[i];
        if (model.getCell(cell.id) !== cell || !shouldStyleCell(cell)) continue; // CHANGE: a queued batch cannot mutate removed/replaced cells.


        if (userFilterActive && !userScopedSet.has(cell.id)) {
          const p0 = 0;
          const strokeWidth = widthFromP(cell, p0);
          setMapStyle(cell, { // CHANGE
            strokeColor: OUT_OF_RANGE_STYLE.strokeColor,
            dashed: OUT_OF_RANGE_STYLE.dashed,
            strokeOpacity: OUT_OF_RANGE_STYLE.strokeOpacity,
            strokeWidth: strokeWidth
          });
          continue;
        }

        const ts = getTimestampForMode(cell, mode);

        if (ts == null) {
          const p0 = 0;
          const strokeWidth = widthFromP(cell, p0);
          setMapStyle(cell, { // CHANGE
            strokeColor: UNKNOWN_STYLE.strokeColor,
            dashed: UNKNOWN_STYLE.dashed,
            strokeOpacity: UNKNOWN_STYLE.strokeOpacity,
            strokeWidth: strokeWidth
          });
          continue;
        }


        if (slice.windowMs != null && !inRangeSet.has(cell.id)) {
          const p0 = 0;
          const strokeWidth = widthFromP(cell, p0);
          setMapStyle(cell, { // CHANGE
            strokeColor: OUT_OF_RANGE_STYLE.strokeColor,
            dashed: OUT_OF_RANGE_STYLE.dashed,
            strokeOpacity: OUT_OF_RANGE_STYLE.strokeOpacity,
            strokeWidth: strokeWidth
          });
          continue;
        }


        if (slice.tMin == null || slice.tMax == null) {
          const p0 = 0;
          const strokeWidth = widthFromP(cell, p0);
          setMapStyle(cell, { // CHANGE
            strokeColor: OUT_OF_RANGE_STYLE.strokeColor,
            dashed: OUT_OF_RANGE_STYLE.dashed,
            strokeOpacity: OUT_OF_RANGE_STYLE.strokeOpacity,
            strokeWidth: strokeWidth
          });
          continue;
        }


        const p = positionForTimestamp(ts, slice.tMin, slice.tMax);
        const strokeColor = lerpColorRamp(COLOR_RAMP, p);
        const strokeWidth = widthFromP(cell, p);

        setMapStyle(cell, { strokeColor, strokeWidth, dashed: 0, strokeOpacity: 100 }); // CHANGE
      }
      graph.getView?.().validate?.();

      if (i < scopeCells.length) {
        requestAnimationFrame(step);
      } else {
        if (typeof graph.refresh === 'function') graph.refresh(); // CHANGE: no transaction or internal flag survives this frame.
      }
    }

    requestAnimationFrame(step);
  }


  function clearMap() {
    ++graph.__ccApplyToken; clearTimeout(graph.__ccApplyTimer); graph.__ccApplyTimer = null; // CHANGE: invalidate both queued frames and debounce work before restoring styles.
    graph.__ccFiltered = []; graph.__ccNavIndex = 0; updateNavUI();
    graph.__ccMode = MODE_NONE;
    for (const cell of mapStyles.keys()) invalidateMapStyle(cell); // CHANGE
    mapStyles.clear(); // CHANGE
    if (!mapDisposed) graph.getView?.().validate?.(); // CHANGE
  }


  function enableMode(mode) {
    if (mapDisposed) return; // CHANGE
    if (graph.__ccMode !== MODE_NONE) clearMap();
    graph.__ccMode = mode;
    scheduleRefreshIfEnabled();
  }

  function toggleMode(mode) {
    if (graph.__ccMode === mode) clearMap();
    else enableMode(mode);
  }

  function refreshIfEnabled() {
    scheduleRefreshIfEnabled();
  }


  // -------------------- Navigation --------------------

  function buildNavList(cellsInRange, mode) {
    const key = modeKey(mode);
    const list = [];
    for (let i = 0; i < cellsInRange.length; i++) {
      const c = cellsInRange[i];
      const ts = getAttrMs(c, key);
      if (ts == null) continue;
      list.push({ cell: c, ts });
    }

    list.sort(function (a, b) {
      return graph.__ccSortOrder === 'oldest' ? (a.ts - b.ts) : (b.ts - a.ts);
    });

    return list;
  }

  function navSelectIndex(idx) {
    if (!graph.__ccFiltered || graph.__ccFiltered.length === 0) return;
    const clamped = Math.max(0, Math.min(graph.__ccFiltered.length - 1, idx));
    graph.__ccNavIndex = clamped;

    const entry = graph.__ccFiltered[clamped];
    if (!entry || !entry.cell) return;

    graph.setSelectionCell(entry.cell);
    if (typeof graph.scrollCellToVisible === 'function') {
      graph.scrollCellToVisible(entry.cell);
    }

    updateNavUI();
  }

  function navPrev() { navSelectIndex(graph.__ccNavIndex - 1); }
  function navNext() { navSelectIndex(graph.__ccNavIndex + 1); }

  // -------------------- UI overlay --------------------

  let panel = null;
  let storageButton = null, historyStorageSummary = null, historyStorageDetails = null; // NEW
  let storagePopover = null, storageDiagramValue = null, storageHistoryValue = null, storageNote = null, storageWarning = null; // NEW
  let storagePopoverPinned = false, storageHovering = false, storageCloseTimer = null; // NEW
  let storagePopup = null, storageRestoringFocus = false; // CHANGE: share native popup presentation without reopening on focus return.

  function formatStorageBytes(value) { // NEW
    if (!Number.isFinite(value)) return 'unavailable';
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KiB';
    return (value / (1024 * 1024)).toFixed(1) + ' MiB';
  }

  /** Compact menu-row readout; the labelled popover shares the existing saved-file statistics. */ // CHANGE
  function refreshStorageDisplay() {
    const stats = graph.__ccHistoryStorage, current = ui.getCurrentFile && ui.getCurrentFile();
    const saved = current && current.fileObject && current.fileObject.path;
    const diagram = saved ? formatStorageBytes(graph.__ccDiagramStorageBytes ?? current.stat?.size ?? stats?.diagramBytes) : 'unsaved'; // CHANGE: saved size remains visible if history statistics fail.
    const history = stats ? formatStorageBytes(stats.historyBytes) : historyStore.warning ? 'error' : 'starting…'; // CHANGE: distinguish initialization from an actual storage failure.
    const label = 'Diagram ' + diagram + ' · History ' + history;
    if (storageButton) {
      storageButton.textContent = diagram + ' / ' + history; // CHANGE
      storageButton.setAttribute('aria-label', label + '. Show storage details.'); // CHANGE
      storageDiagramValue.textContent = diagram; storageHistoryValue.textContent = history; // NEW
      storageNote.textContent = (saved ? 'Diagram size reflects the last saved file.' : 'This diagram has not been saved.') + (current?.isModified?.() ? ' There are unsaved changes.' : '') + ' History includes stored records and reconstruction anchors.'; // NEW
      storageWarning.textContent = historyStore.warning || ''; storageWarning.hidden = !historyStore.warning; // NEW
      layoutStorageButton(); // NEW
    }
    if (historyStorageSummary) historyStorageSummary.textContent = stats ? stats.revisionCount + ' revisions · ' + history + ' / ' + formatStorageBytes(stats.budgetBytes) + (stats.overBudget ? ' · Protected revisions exceed the soft budget.' : '') + (stats.reclamationPending ? ' · Disk reclamation pending.' : '') : 'Storage figures unavailable.';
    if (historyStorageDetails) {
      const shared = graph.__ccSharedHistoryStorage || {};
      historyStorageDetails.textContent = 'Application history database: ' + formatStorageBytes(stats && stats.databaseBytes) + '; WAL: ' + formatStorageBytes(stats && stats.walBytes) + '.\nShared history files: ' + formatStorageBytes(shared.historyBytes) + '.\nCollaboration journal: ' + formatStorageBytes(shared.collaborationBytes) + '; recovery copies: ' + formatStorageBytes(shared.recoveryBytes) + '.\nThese are separate storage figures, not an exact per-diagram disk total.';
    }
  }

  function installStorageFileHooks() { // NEW
    const current = ui.getCurrentFile && ui.getCurrentFile();
    if (!current || current.__trellisHistoryStorageHooks) return;
    current.__trellisHistoryStorageHooks = true;
    if (current.addListener) current.addListener('modifiedChanged', refreshStorageDisplay);
    if (current.addListener) current.addListener('change', refreshStorageDisplay); // NEW: native DrawioFile modification events.
    if (current.fileSaved) {
      const original = current.fileSaved;
      current.fileSaved = function () {
        const result = original.apply(this, arguments);
        if (!ui.getCurrentFile || ui.getCurrentFile() === current) Promise.resolve().then(() => historyStore.refreshStatistics()); // CHANGE
        return result;
      };
    }
  }

  /** Dismiss without re-opening on restored focus; the next hover, focus, or click can explain again. */ // NEW
  function closeStoragePopover(restoreFocus = false) { // NEW
    if (!storagePopover) return; // NEW
    clearTimeout(storageCloseTimer); storagePopoverPinned = false; storageHovering = false; // NEW
    const focusInside = storagePopover.contains(document.activeElement); // NEW
    storagePopup?.hide(); storageButton.setAttribute('aria-expanded', 'false'); // CHANGE: release native top-layer presentation and its listeners.
    if (restoreFocus && focusInside) { // CHANGE
      storageRestoringFocus = true; // CHANGE
      try { storageButton.focus(); } finally { storageRestoringFocus = false; clearTimeout(storageCloseTimer); } // CHANGE
    } // CHANGE
  } // NEW

  /** Menus and status messages take priority: measure natural widths instead of squeezing or wrapping them. */ // NEW
  function layoutStorageButton() { // NEW
    if (!storageButton) return; // NEW
    const host = storageButton.parentNode; storageButton.hidden = false; // NEW
    const style = window.getComputedStyle(host), padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0); // NEW
    const occupied = Array.from(host.children).filter(child => child !== storageButton && child !== storagePopover).reduce((width, child) => width + Math.max(child.scrollWidth, child.getBoundingClientRect().width), 0); // NEW
    const minimum = storageButton.scrollWidth + 24; // NEW
    storageButton.hidden = host.clientWidth > 0 && host.clientWidth - padding - occupied < minimum; // NEW
    if (storageButton.hidden || !host.getClientRects().length) closeStoragePopover(); // NEW
    else storagePopup?.reposition(); // CHANGE: the shared controller owns viewport clamping and live remeasurement.
  } // NEW

  /** Local styles keep this status control independent of the shared blue action-button treatment. */ // NEW
  function installStorageStyles() { // NEW
    const style = document.createElement('style'); // NEW
    style.textContent = [ // NEW
      '.trellis-history-storage-button{flex:0 0 auto;margin:0 14px 0 auto;padding:4px 2px;border:0;border-radius:2px;background:transparent;box-shadow:none;color:light-dark(#62676e,#b9c6c3);font:11px Arial,sans-serif;font-weight:400;white-space:nowrap;cursor:pointer}', // NEW
      '.trellis-history-storage-button:hover{color:light-dark(#30343b,#edf3f1);text-decoration:underline}', // NEW
      '.trellis-history-storage-button:focus-visible,.trellis-history-storage-link:focus-visible{outline:2px solid var(--trellis-focus,#2563eb);outline-offset:2px}', // NEW
      '.trellis-history-storage-button[hidden],.trellis-history-storage-popover[hidden]{display:none!important}', // NEW
      '.trellis-history-storage-popover{position:fixed;box-sizing:border-box;width:272px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;white-space:normal;overflow-wrap:anywhere;padding:14px;border:1px solid var(--trellis-surface-border,#d1d5db);border-radius:6px;background:var(--trellis-surface-base,light-dark(#fff,#2a3335));color:var(--trellis-surface-ink,light-dark(#30343b,#edf3f1));box-shadow:0 4px 14px rgba(0,0,0,.18);font:12px/1.5 Arial,sans-serif}', // CHANGE: native popup promotion escapes dashboard and menubar stacking contexts.
      '.trellis-history-storage-popover h3{margin:0 0 8px;font-size:13px}', // NEW
      '.trellis-history-storage-row{display:flex;justify-content:space-between;gap:16px}', // NEW
      '.trellis-history-storage-note{margin:10px 0;color:var(--trellis-surface-muted,light-dark(#62676e,#b9c6c3))}', // NEW
      '.trellis-history-storage-warning{color:var(--trellis-warning,light-dark(#854d0e,#fde68a));overflow-wrap:anywhere}', // NEW
      '.trellis-history-storage-footer{margin-top:10px;padding-top:8px;border-top:1px solid var(--trellis-surface-border,#d1d5db)}', // NEW
      '.trellis-history-storage-link{border:0;padding:0;background:transparent;color:var(--trellis-blue,light-dark(#1d4ed8,#93c5fd));font:inherit;cursor:pointer;text-decoration:underline}' // NEW
    ].join('\n'); document.head.appendChild(style); // NEW
  } // NEW

  /** Build labelled, live-updated details; opening History remains an explicit action inside the card. */ // NEW
  function createStoragePopover() { // NEW
    storagePopover = document.createElement('div'); storagePopover.className = 'trellis-surfaces trellis-history-storage-popover'; // NEW
    storagePopover.id = 'trellis-history-storage-popover'; storagePopover.hidden = true; // NEW
    storagePopover.setAttribute('role', 'dialog'); storagePopover.setAttribute('aria-label', 'Storage'); // NEW
    storageButton.setAttribute('aria-controls', storagePopover.id); // NEW
    const heading = document.createElement('h3'); heading.textContent = 'Storage'; storagePopover.appendChild(heading); // NEW
    [storageDiagramValue, storageHistoryValue] = ['Diagram', 'History'].map(label => { // NEW
      const row = document.createElement('div'), name = document.createElement('span'), value = document.createElement('span'); // NEW
      row.className = 'trellis-history-storage-row'; name.textContent = label; row.append(name, value); storagePopover.appendChild(row); return value; // NEW
    }); // NEW
    storageNote = document.createElement('p'); storageNote.className = 'trellis-history-storage-note'; storagePopover.appendChild(storageNote); // NEW
    storageWarning = document.createElement('p'); storageWarning.className = 'trellis-history-storage-warning'; storagePopover.appendChild(storageWarning); // NEW
    const footer = document.createElement('div'), link = document.createElement('button'); footer.className = 'trellis-history-storage-footer'; // NEW
    link.type = 'button'; link.className = 'trellis-history-storage-link'; link.textContent = 'View history'; applyChangeMapButtonStyle(link, 'open'); // CHANGE
    link.addEventListener('click', () => { closeStoragePopover(true); showPanel(); historyStore.refreshStatistics(); }); // NEW
    footer.appendChild(link); storagePopover.appendChild(footer); // NEW
  } // NEW

  /** Install only in the actual menu row; a missing/hidden menubar must not move status onto drawing tools. */ // NEW
  function installStorageButton() { // CHANGE
    const host = ui.menubar?.container || ui.menubarContainer?.querySelector('.geMenubar'); // CHANGE
    if (!host || storageButton) return; // CHANGE
    installStorageStyles(); // NEW
    storageButton = document.createElement('button'); storageButton.type = 'button'; // CHANGE
    storageButton.className = 'trellis-history-storage-button'; storageButton.dataset.trellisButtonException = 'status'; // CHANGE
    storageButton.setAttribute('aria-haspopup', 'dialog'); storageButton.setAttribute('aria-expanded', 'false'); // NEW
    createStoragePopover(); // NEW
    host.append(storageButton, storagePopover); // CHANGE: preserve Tab order while the popup controller promotes paint above dashboard controls.
    storagePopup = window.TrellisPopup.create({ // CHANGE: the desktop loads this shared dependency before garden plugins.
      element: storagePopover, owner: storageButton, anchor: storageButton, boundary: document.documentElement, // CHANGE
      requestClose(reason, event) { // CHANGE
        if (reason === 'outside' && event?.type === 'focusin') leave(); // CHANGE: retain delayed focus departure and click pinning.
        else closeStoragePopover(reason === 'escape'); // CHANGE: modals and lost/hidden owners dismiss without stealing focus.
      } // CHANGE
    }); // CHANGE
    function open() { // NEW
      clearTimeout(storageCloseTimer); if (storageButton.hidden || storageRestoringFocus) return; // CHANGE
      if (storagePopup.open() !== false) storageButton.setAttribute('aria-expanded', 'true'); // CHANGE
    } // NEW
    function leave() { // NEW
      clearTimeout(storageCloseTimer); storageCloseTimer = setTimeout(() => { // NEW
        if (!storagePopoverPinned && !storageHovering && document.activeElement !== storageButton && !storagePopover.contains(document.activeElement)) closeStoragePopover(); // NEW
      }, 150); // NEW
    } // NEW
    [storageButton, storagePopover].forEach(surface => { // NEW
      surface.addEventListener('mouseenter', () => { storageHovering = true; open(); }); // NEW
      surface.addEventListener('mouseleave', () => { storageHovering = false; leave(); }); // NEW
      surface.addEventListener('focusin', open); surface.addEventListener('focusout', leave); // NEW
    }); // NEW
    storageButton.addEventListener('click', event => { // NEW
      event.stopPropagation(); if (storagePopoverPinned) closeStoragePopover(); else { storagePopoverPinned = true; open(); } // NEW
    }); // NEW
    window.addEventListener('resize', layoutStorageButton); // CHANGE: the popup owns scrolling, Escape, and outside dismissal while open.
    if (window.ResizeObserver) { // NEW
      const observer = new window.ResizeObserver(layoutStorageButton); observer.observe(host); // NEW
      Array.from(host.children).filter(child => child !== storageButton && child !== storagePopover).forEach(child => observer.observe(child)); // NEW
    } // NEW
    installStorageFileHooks(); refreshStorageDisplay(); // CHANGE
  } // CHANGE
  let modeSelect = null;
  let scopeSelect = null;
  let windowValueInput = null;
  let windowUnitSelect = null;
  let sortSelect = null;
  let userFilterSelect = null;
  let infoLabel = null;
  let prevBtn = null;
  let nextBtn = null;
  let listWrap = null;
  let historyFilterSelect = null;
  let historyRailWrap = null;
  let historyPreview = null;
  let historyStatus = null;
  let skippedActionsWrap = null; // CHANGE
  let historyOlderBtn = null, historyNewerBtn = null, historyPageLabel = null; // NEW
  let returnLatestBtn = null;
  let compareBtn = null;
  let restoreBtn = null;
  let checkpointBtn = null;
  let rightSidebar = null; // CHANGE: one owner for docked Format and History layout.

  graph.__ccPanelVisible = false;

  graph.__ccPanelW = 340;                                                  // (px)
  graph.__ccPanelH = 320;                                                  // (px)

  function applyPanelSize() {
    if (!panel) return;
    panel.style.width = '100%';
    panel.style.height = '100%';
  }

  function clamp(n, a, b) {
    n = Number(n);
    if (!Number.isFinite(n)) return a;
    return Math.max(a, Math.min(b, n));
  }

  function readAndStorePanelSize() {
    if (rightSidebar) return; // CHANGE: the shared resize handle owns docked widths.
    if (!panel) return;
    // getBoundingClientRect is reliable even with box sizing
    const r = panel.getBoundingClientRect();
    const maxW = Math.max(280, (window.innerWidth || 1200) - 40);
    const maxH = Math.max(220, (window.innerHeight || 800) - 40);

    graph.__ccPanelW = clamp(r.width, 320, maxW);
    graph.__ccPanelH = clamp(r.height, 200, maxH);

    // Re-apply clamped values so it doesn't drift beyond bounds
    applyPanelSize();
  }

  function fireFormatWidthChanged() {
    if (!ui || typeof ui.fireEvent !== 'function') return false;
    if (typeof mxEventObject === 'undefined') return false;
    ui.fireEvent(new mxEventObject('formatWidthChanged'));
    return true;
  }

  /** Keep native Format rendering inside its own root, outside persistent sidebar navigation. */ // NEW
  function installRightSidebar() { // NEW
    if (!ui.formatContainer || !ui.format || ui.formatWindow || ui.__trellisRightSidebar) return; // NEW
    const container = ui.formatContainer, nativeFormat = ui.format; // NEW
    const prefs = window.TrellisPreferences?.install(ui); // NEW
    const bucket = () => prefs?.bucket('right-sidebar', [], { global: true, windowLocal: true }); // NEW
    const initialWidth = ui.formatWidth > 0 ? ui.formatWidth : 240; // NEW
    let firstRestore = true; // NEW: seed a pre-existing native width only for the initial owner.
    const legacyWidth = () => prefs ? prefs.bucket('editor', [], { global: true }).read('formatWidth', firstRestore ? initialWidth : 240) : initialWidth; // NEW
    let state, owner = '', lastLegacyWidth, lastPreferenceWidth, layoutRevision = 0, disposed = false, drag = null; // NEW
    const formatHost = makeEl('div', { position: 'relative', flex: '1', minHeight: '0', overflow: 'auto' }); // NEW
    const historyHost = makeEl('div', { position: 'relative', flex: '1', minHeight: '0', overflow: 'auto' }); // NEW
    const tabs = makeEl('div', { display: 'flex', flexShrink: '0', borderBottom: '1px solid #c7c7cc' }); // NEW
    tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Right sidebar'); // NEW
    while (container.firstChild) formatHost.appendChild(container.firstChild); // NEW
    nativeFormat.container = formatHost; // NEW: refresh and clear keep their original implementations.
    container.classList.add('trellis-right-sidebar'); // NEW
    if (!document.getElementById('trellis-sidebar-focus-style')) { // NEW
      const style = document.createElement('style'); style.id = 'trellis-sidebar-focus-style'; // NEW
      style.textContent = '.trellis-right-sidebar [role="tab"]:focus-visible,.trellis-right-sidebar [role="separator"]:focus-visible{outline:2px solid var(--trellis-focus,#2563eb);outline-offset:-2px}'; // NEW
      document.head.appendChild(style); // NEW
    } // NEW
    Object.assign(container.style, { display: 'flex', flexDirection: 'column', overflow: 'hidden' }); // NEW
    container.append(tabs, formatHost, historyHost); // NEW
    const hosts = { format: formatHost, history: historyHost }, buttons = {}; // NEW
    for (const name of ['format', 'history']) { // NEW
      const button = makeEl('button', { flex: '1', padding: '8px', border: '0', cursor: 'pointer', font: '12px Arial,sans-serif' }); // NEW
      button.type = 'button'; button.textContent = name === 'format' ? 'Format' : 'History'; // NEW
      button.id = 'trellis-sidebar-tab-' + name; button.setAttribute('role', 'tab'); button.dataset.trellisButtonException = 'tab'; // CHANGE
      hosts[name].id = 'trellis-sidebar-panel-' + name; hosts[name].setAttribute('role', 'tabpanel'); // NEW
      hosts[name].setAttribute('aria-labelledby', button.id); button.setAttribute('aria-controls', hosts[name].id); // NEW
      button.addEventListener('click', () => select(name)); // NEW
      button.addEventListener('keydown', event => { // NEW
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; // NEW
        event.preventDefault(); const next = event.key === 'Home' ? 'format' : event.key === 'End' ? 'history' : name === 'format' ? 'history' : 'format'; // NEW
        select(next); buttons[next].focus(); // NEW
      }); // NEW
      tabs.appendChild(button); buttons[name] = button; // NEW
    } // NEW
    const handle = makeEl('div', { position: 'absolute', left: '0', top: '0', bottom: '0', width: '5px', cursor: 'col-resize', zIndex: '2', touchAction: 'none' }); // NEW
    handle.setAttribute('role', 'separator'); handle.setAttribute('aria-label', 'Resize sidebar'); // NEW
    handle.setAttribute('aria-orientation', 'vertical'); handle.tabIndex = 0; container.appendChild(handle); // NEW
    handle.addEventListener('keydown', event => { // NEW
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return; // NEW
      event.preventDefault(); resize(state.widths[state.activeTab] + (event.key === 'ArrowLeft' ? 10 : -10)); // NEW
    }); // NEW
    /** Layout never changes the document or camera, including native asynchronous size observers. */ // NEW
    function layout() { // NEW
      if (disposed) return; // NEW
      const revision = ++layoutRevision, view = graph.view, canvas = ui.diagramContainer || graph.container; // NEW
      const camera = { scale: view?.scale, x: view?.translate?.x, y: view?.translate?.y, left: canvas.scrollLeft, top: canvas.scrollTop }; // NEW
      const getPadding = graph.getPagePadding, padding = getPadding?.call(graph); // NEW
      if (padding && view?.translate) { const page = graph.getPageSize?.(); if (page) { padding.x = view.translate.x + (view.x0 || 0) * page.width; padding.y = view.translate.y + (view.y0 || 0) * page.height; } } // NEW
      const visibleHistory = state.open && state.activeTab === 'history'; // NEW
      if (!visibleHistory && graph.__ccPanelVisible) clearHistoryCompareOverlays(); // NEW
      graph.__ccPanelVisible = visibleHistory; // NEW
      if (state.activeTab === 'history' && !panel) createPanel(); // NEW
      if (panel) panel.style.display = visibleHistory ? 'flex' : 'none'; // NEW
      for (const name of ['format', 'history']) { // NEW
        const active = state.activeTab === name; hosts[name].style.display = active ? 'block' : 'none'; // NEW
        buttons[name].setAttribute('aria-selected', String(active)); buttons[name].tabIndex = active ? 0 : -1; // NEW
        buttons[name].style.background = active ? 'light-dark(#eff6ff,#263d58)' : 'transparent'; buttons[name].style.color = active ? 'light-dark(#1d4ed8,#93c5fd)' : 'inherit'; // NEW
      } // NEW
      const available = Math.max(0, (ui.container?.clientWidth || window.innerWidth || 1200) - (ui.hsplitPosition || 0) - (ui.hsplit?.clientWidth || 0) - 40); // NEW
      ui.formatWidth = state.open ? Math.min(state.widths[state.activeTab], available) : 0; // NEW
      lastLegacyWidth = ui.formatWidth; // NEW: native settings notifications are projections, not new user resizes.
      handle.setAttribute('aria-valuemin', String(Math.min(state.activeTab === 'history' ? 320 : 240, available))); // NEW
      handle.setAttribute('aria-valuemax', String(available)); handle.setAttribute('aria-valuenow', String(ui.formatWidth)); // NEW
      function restoreCamera() { // NEW
        if (disposed || revision !== layoutRevision || graph.isMouseDown || graph.isEditing?.()) return; // NEW
        if (view?.translate && Number.isFinite(camera.scale) && (view.scale !== camera.scale || view.translate.x !== camera.x || view.translate.y !== camera.y)) { // NEW
          const translating = graph.autoTranslate; graph.autoTranslate = true; // NEW
          try { view.scaleAndTranslate?.(camera.scale, camera.x, camera.y); } finally { graph.autoTranslate = translating; } // NEW
        } // NEW
        canvas.scrollLeft = camera.left; canvas.scrollTop = camera.top; // NEW
      } // NEW
      try { // NEW
        if (padding) graph.getPagePadding = () => padding; // NEW
        ui.refresh?.(true); container.style.width = ui.formatWidth + 'px'; fireFormatWidthChanged(); // NEW
        if (state.open && state.activeTab === 'format') nativeFormat.refresh(); // NEW
        restoreCamera(); // NEW
      } finally { if (padding) graph.getPagePadding = getPadding; } // NEW
      window.requestAnimationFrame?.(() => window.requestAnimationFrame?.(() => { // NEW
        // A scheduler resize refits the preview between frames. Its camera supersedes the sidebar snapshot.
        if (disposed || revision !== layoutRevision || graph.isMouseDown || graph.isEditing?.() || graph.__trellisSchedulingMode?.isActive()) return;
        if (padding) graph.getPagePadding = () => padding; // NEW
        try { restoreCamera(); } finally { if (padding) graph.getPagePadding = getPadding; } // NEW
      })); // NEW
    } // NEW
    function save() { // NEW
      try { bucket()?.patch({ layout: state }); } catch (_) { /* Unavailable storage or retired owners retain only this window's state. */ } // NEW
    } // NEW
    function select(name, open = true) { // NEW
      state.activeTab = name; state.open = open; layout(); save(); // NEW
      if (name === 'history') { syncPanelFromState(); updateNavUI(); updateHistoryUI(); } // NEW
    } // NEW
    function setVisible(visible) { state.open = !!visible; layout(); save(); } // NEW
    function resize(width) { // NEW
      state.widths[state.activeTab] = clamp(width, state.activeTab === 'history' ? 320 : 240, 4000); layout(); save(); // NEW
    } // NEW
    /** Account/session ownership is captured by TrellisPreferences; old callbacks cannot save as a new person. */ // NEW
    function restore() { // NEW
      const context = prefs?.context(); owner = JSON.stringify([context?.actor, context?.generation, context?.ready]); // NEW
      const saved = bucket()?.read('layout', null), width = Number(legacyWidth()); // NEW
      lastPreferenceWidth = width; // NEW: a restored legacy width must not overwrite the saved selected view.
      firstRestore = false; // NEW
      state = { activeTab: saved?.activeTab === 'history' ? 'history' : 'format', open: typeof saved?.open === 'boolean' ? saved.open : true, // NEW
        widths: { format: clamp(saved?.widths?.format ?? (width > 0 ? width : 240), 240, 4000), history: clamp(saved?.widths?.history ?? 340, 320, 4000) } }; // NEW
      layout(); // NEW: restoration is a read and never rewrites saved desired widths.
    } // NEW
    function applyFormatWidth(width) { // NEW
      const value = Number(width); if (!Number.isFinite(value) || value < 0) return; // NEW
      if (value === lastLegacyWidth) { lastPreferenceWidth = value; if (ui.formatWidth !== value) layout(); return; } // NEW
      if (value === lastPreferenceWidth) { layout(); return; } // NEW: saved tab layout takes precedence over legacy startup width.
      lastPreferenceWidth = value; // NEW
      if (value > 0) state.widths[state.activeTab] = clamp(value, state.activeTab === 'history' ? 320 : 240, 4000); // NEW
      state.open = value > 0; layout(); save(); // NEW
    } // NEW
    const unsubscribe = prefs?.subscribe(reason => { // NEW
      const context = prefs.context(), nextOwner = JSON.stringify([context.actor, context.generation, context.ready]); // NEW
      if (reason.reset || reason.identity && nextOwner !== owner) { drag = null; clearHistoryCompareOverlays(); restore(); } // NEW
    }); // NEW
    const down = event => { if (event.button != null && event.button !== 0) return; drag = { x: mxEvent.getClientX(event), width: ui.formatWidth, owner }; mxEvent.consume(event); }; // NEW
    const move = event => { if (drag && drag.owner === owner) { state.widths[state.activeTab] = clamp(drag.width + drag.x - mxEvent.getClientX(event), state.activeTab === 'history' ? 320 : 240, 4000); layout(); mxEvent.consume(event); } }; // NEW
    const up = event => { if (drag) { move(event); drag = null; save(); } }; // NEW
    if (mxEvent.addGestureListeners) { mxEvent.addGestureListeners(handle, down); mxEvent.addGestureListeners(document, null, move, up); } // NEW
    const onResize = () => layout(); window.addEventListener('resize', onResize); // NEW
    const cancelCameraRestore = () => { ++layoutRevision; }, viewport = ui.diagramContainer || graph.container; // NEW
    for (const event of ['wheel', 'pointerdown', 'keydown']) viewport.addEventListener(event, cancelCameraRestore, { passive: true }); // NEW: deferred layout cannot undo new canvas input.
    const originalToggle = ui.toggleFormatPanel; // NEW
    ui.toggleFormatPanel = function (visible) { setVisible(visible == null ? !state.open : visible); }; // NEW
    const action = ui.actions?.get?.('format'); if (action) action.label = 'Sidebar'; // NEW
    rightSidebar = ui.__trellisRightSidebar = { select, setVisible, resize, restore, applyFormatWidth, historyHost, state: () => JSON.parse(JSON.stringify(state)) }; // NEW
    const destroy = () => { // NEW
      disposed = true; ++layoutRevision; unsubscribe?.(); window.removeEventListener('resize', onResize); // NEW
      for (const event of ['wheel', 'pointerdown', 'keydown']) viewport.removeEventListener(event, cancelCameraRestore); // NEW
      if (mxEvent.removeGestureListeners) mxEvent.removeGestureListeners(document, null, move, up); // NEW
      ui.toggleFormatPanel = originalToggle; // NEW
    }; // NEW
    graph.addListener?.(mxEvent.DESTROY || 'destroy', destroy); // NEW
    restore(); // NEW
  } // NEW


  function isPanelVisible() {
    return !!(panel && panel.style.display !== 'none' && graph.__ccPanelVisible);
  }

  function showPanel() {
    if (rightSidebar) { rightSidebar.select('history'); return; } // CHANGE: every opener selects the shared History tab.
    createPanel();
    if (!panel) return;
    attachPanel();
    panel.style.display = '';
    graph.__ccPanelVisible = true;
    syncPanelFromState();
    updateNavUI();
    updateHistoryUI();
  }

  function hidePanel() {
    if (rightSidebar) { const state = rightSidebar.state(); if (state.activeTab === 'history') rightSidebar.select('format', state.open); return; } // CHANGE
    if (!panel) return;
    panel.style.display = 'none';
    graph.__ccPanelVisible = false;
    clearHistoryCompareOverlays();
  }

  function turnOffChangeMapForFileBoundary() {
    if (graph.__ccApplyTimer) { clearTimeout(graph.__ccApplyTimer); graph.__ccApplyTimer = null; }
    graph.__ccApplyToken++;
    graph.__ccApplyQueued = false;
    graph.__ccHistorySelectedId = null;
    graph.__ccFiltered = [];
    graph.__ccNavIndex = 0;
    if (graph.__ccMode !== MODE_NONE) clearMap();
    clearHistoryCompareOverlays(); // CHANGE: document reset preserves personal sidebar layout.
    if (!rightSidebar) hidePanel(); // CHANGE: retain the floating fallback's document-boundary behavior.
    if (panel) panel.scrollTop = 0; // NEW: scroll belongs to the retired document.
    if (modeSelect) modeSelect.value = MODE_NONE;
    updateNavUI();
    updateHistoryUI();
  }

  function togglePanel() {
    if (isPanelVisible()) hidePanel();
    else showPanel();
  }

  function makeEl(tag, styleObj) {
    const el = document.createElement(tag);
    if (styleObj) Object.assign(el.style, styleObj);
    return el;
  }

  function createPanel() {
    if (panel) return;

    panel = makeEl('div', {
      position: 'relative',
      background: '#ffffff',
      borderLeft: '1px solid #c7c7cc',
      padding: '10px',
      fontFamily: 'Arial, sans-serif',
      fontSize: '12px',
      minWidth: '320px',
      boxShadow: '-2px 0 8px rgba(0,0,0,0.10)',
      display: 'flex',              // ← ADD HERE
      flexDirection: 'column',      // ← ADD HERE
      gap: '6px',
      resize: rightSidebar ? 'none' : 'horizontal', // CHANGE: one docked resize handle for both views.
      overflow: 'auto',
      boxSizing: 'border-box',
      minHeight: '200px',                                                  // NEW (recommended)
    });

    const title = makeEl('div', { fontWeight: '600', marginBottom: '8px' });
    title.textContent = 'ChangeMap History';
    window.TrellisQuickstartCatalog?.bindSurface(panel, 'history', {}, title); // NEW
    panel.appendChild(title);

    panel.appendChild(makeRow('Mode', (modeSelect = makeSelect([
      { value: MODE_NONE, label: 'Off' },
      { value: MODE_CHANGE, label: 'ChangeMap' },
      { value: MODE_CREATE, label: 'CreateMap' }
    ]))));

    panel.appendChild(makeRow('Scope', (scopeSelect = makeSelect([
      { value: SCOPE_DIAGRAM, label: 'Diagram' },
      { value: SCOPE_SELECTION, label: 'Selection' },
      { value: SCOPE_SUBTREE, label: 'Subtree (single selected)' }
    ]))));

    const timeRow = makeEl('div', { display: 'flex', alignItems: 'center', gap: '8px', margin: '6px 0' });
    const timeLab = makeEl('div', { minWidth: '60px' });
    timeLab.textContent = 'Window';
    timeRow.appendChild(timeLab);

    windowValueInput = makeEl('input', { width: '70px', padding: '3px 6px' });
    windowValueInput.type = 'number';
    windowValueInput.min = '0';
    windowValueInput.value = String(graph.__ccWindowValue);

    windowUnitSelect = makeSelect([
      { value: 'minutes', label: 'minutes' },
      { value: 'hours', label: 'hours' },
      { value: 'days', label: 'days' }
    ]);

    timeRow.appendChild(windowValueInput);
    timeRow.appendChild(windowUnitSelect);

    const hint = makeEl('div', { color: '#666', marginTop: '2px', fontSize: '11px' });
    hint.textContent = 'Set window=0 to disable slicing.';
    panel.appendChild(timeRow);
    panel.appendChild(hint);

    panel.appendChild(makeRow('Order', (sortSelect = makeSelect([
      { value: 'newest', label: 'Newest first' },
      { value: 'oldest', label: 'Oldest first' }
    ]))));

    panel.appendChild(makeRow('User', (userFilterSelect = makeSelect(userFilterOptions()))));

    const navRow = makeEl('div', { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' });
    prevBtn = makeEl('button', { padding: '4px 8px', cursor: 'pointer' });
    applyChangeMapButtonStyle(prevBtn, 'open', { compact: true }); // CHANGE: shared History action semantics.
    prevBtn.textContent = 'Prev';
    nextBtn = makeEl('button', { padding: '4px 8px', cursor: 'pointer' });
    applyChangeMapButtonStyle(nextBtn, 'open', { compact: true }); // CHANGE: shared History action semantics.
    nextBtn.textContent = 'Next';
    infoLabel = makeEl('div', { flex: '1', textAlign: 'right', color: '#444' });
    navRow.appendChild(prevBtn);
    navRow.appendChild(nextBtn);
    navRow.appendChild(infoLabel);
    panel.appendChild(navRow);

    listWrap = makeEl('div', {
      borderTop: '1px solid #ddd',
      paddingTop: '6px',
      flex: '0 0 auto',
      overflow: 'auto',
      maxHeight: '150px',
      minHeight: '70px'
    });
    panel.appendChild(listWrap);

    skippedActionsWrap = makeEl('section', { borderTop: '1px solid #ddd', paddingTop: '8px' }); skippedActionsWrap.dataset.trellisSkippedActions = ''; panel.appendChild(skippedActionsWrap); renderSkippedActions(); // CHANGE
    const historyTitle = makeEl('div', { fontWeight: '600', marginTop: '10px', borderTop: '1px solid #ddd', paddingTop: '8px' });
    historyTitle.textContent = 'Persistent History';
    panel.appendChild(historyTitle);

    historyStatus = makeEl('div', { color: '#666', fontSize: '11px', minHeight: '16px' });
    panel.appendChild(historyStatus);
    const historyPages = makeEl('div', {display:'flex',gap:'6px',alignItems:'center',margin:'4px 0'}); // NEW
    historyNewerBtn = makeEl('button'); historyNewerBtn.textContent = 'Newer revisions';
    applyChangeMapButtonStyle(historyNewerBtn, 'open', { compact: true }); // CHANGE: shared History action semantics. // NEW
    historyOlderBtn = makeEl('button'); historyOlderBtn.textContent = 'Older revisions';
    applyChangeMapButtonStyle(historyOlderBtn, 'open', { compact: true }); // CHANGE: shared History action semantics. // NEW
    historyPageLabel = makeEl('span', {fontSize:'11px'}); // NEW
    historyNewerBtn.addEventListener('click', async () => { graph.__ccHistoryOffset = Math.max(0,(graph.__ccHistoryOffset || 0)-100); await refreshHistoryRevisions(); }); // NEW
    historyOlderBtn.addEventListener('click', async () => { graph.__ccHistoryOffset = (graph.__ccHistoryOffset || 0)+100; await refreshHistoryRevisions(); }); // NEW
    historyPages.appendChild(historyNewerBtn); historyPages.appendChild(historyOlderBtn); historyPages.appendChild(historyPageLabel); panel.appendChild(historyPages); // NEW
    historyStorageSummary = makeEl('div', { color: '#555', fontSize: '11px', margin: '4px 0' }); panel.appendChild(historyStorageSummary); // NEW
    const storageDetails = document.createElement('details'), storageHeading = document.createElement('summary'); storageDetails.className = 'trellis-history-storage-details'; // NEW
    storageHeading.textContent = 'Storage details'; storageDetails.appendChild(storageHeading); // NEW
    historyStorageDetails = makeEl('div', { whiteSpace: 'pre-line', fontSize: '11px', padding: '4px 0' }); storageDetails.appendChild(historyStorageDetails); panel.appendChild(storageDetails); // NEW
    storageDetails.addEventListener('toggle', () => { if (storageDetails.open) { if (graph.__trellisSharing && graph.__trellisSharing.refreshHistoryStorage) graph.__trellisSharing.refreshHistoryStorage(); historyStore.refreshStatistics(); } }); refreshStorageDisplay(); // NEW

    panel.appendChild(makeRow('Filter', (historyFilterSelect = makeSelect([{ value: 'all', label: 'All categories' }].concat(HISTORY_CATEGORIES.map(function (category) { return { value: category, label: category }; }))))));

    historyRailWrap = makeEl('div', {
      border: '1px solid #ddd',
      minHeight: '220px',
      flex: '1 1 auto',
      overflow: 'auto',
      padding: '8px',
      background: '#fafafa'
    });
    panel.appendChild(historyRailWrap);
    window.TrellisQuickstartCatalog?.bindControls({ 'history-changes': [modeSelect, scopeSelect, windowValueInput, windowUnitSelect, historyFilterSelect], 'history-detail': [historyRailWrap, prevBtn, nextBtn], 'history-refresh': [historyStatus, historyNewerBtn, historyOlderBtn] }); // NEW: semantic guide targets retain native behavior.

    historyPreview = makeEl('div', { borderTop: '1px solid #ddd', paddingTop: '8px', minHeight: '90px', color: '#333' });
    panel.appendChild(historyPreview);

    const historyActions = makeEl('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' });
    returnLatestBtn = makeEl('button', { padding: '5px 8px', cursor: 'pointer' });
    applyChangeMapButtonStyle(returnLatestBtn, 'open', { compact: true }); // CHANGE: shared History action semantics.
    returnLatestBtn.textContent = 'Return latest';
    returnLatestBtn.title = 'Return to the latest saved diagram.'; // CHANGE // CHANGE: plain-language UI.
    compareBtn = makeEl('button', { padding: '5px 8px', cursor: 'pointer' });
    applyChangeMapButtonStyle(compareBtn, 'open', { compact: true }); // CHANGE: shared History action semantics.
    compareBtn.textContent = 'Compare';
    restoreBtn = makeEl('button', { padding: '5px 8px', cursor: 'pointer' });
    applyChangeMapButtonStyle(restoreBtn, 'add', { compact: true }); // CHANGE: shared History action semantics.
    restoreBtn.textContent = 'Restore';
    checkpointBtn = makeEl('button', { padding: '5px 8px', cursor: 'pointer' });
    applyChangeMapButtonStyle(checkpointBtn, 'add', { compact: true }); // CHANGE: shared History action semantics.
    checkpointBtn.textContent = 'Checkpoint';
    checkpointBtn.title = 'Save a named checkpoint of the current diagram in history.'; // CHANGE
    historyActions.appendChild(returnLatestBtn);
    historyActions.appendChild(compareBtn);
    historyActions.appendChild(restoreBtn);
    historyActions.appendChild(checkpointBtn);
    panel.appendChild(historyActions);

    wirePanelEvents();
    // Persist size after user finishes resizing (mouse/touch release)
    panel.addEventListener('mouseup', readAndStorePanelSize, true);
    panel.addEventListener('touchend', readAndStorePanelSize, true);

    attachPanel();
    panel.style.display = graph.__ccPanelVisible ? '' : 'none';

    applyPanelSize();

    syncPanelFromState();
    updateNavUI();
    updateHistoryUI();
  }

  function makeRow(label, control) {
    const row = makeEl('div', { display: 'flex', alignItems: 'center', gap: '8px', margin: '6px 0' });
    const lab = makeEl('div', { minWidth: '60px' });
    lab.textContent = label;
    row.appendChild(lab);
    row.appendChild(control);
    control.style.flex = '1';
    return row;
  }

  function makeSelect(options) {
    const sel = makeEl('select', { padding: '3px 6px' });
    for (let i = 0; i < options.length; i++) {
      const opt = document.createElement('option');
      opt.value = options[i].value;
      opt.textContent = options[i].label;
      sel.appendChild(opt);
    }
    return sel;
  }

  function userFilterOptions() {
    const options = [{ value: 'all', label: 'All users' }, { value: 'current', label: 'Current user' }];
    const users = usersApi();
    const list = users && typeof users.listUsers === 'function' ? users.listUsers() : [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id) options.push({ value: 'user:' + list[i].id, label: list[i].name || list[i].id });
    }
    return options;
  }

  function refreshSelectOptions(select, options, selectedValue) {
    if (!select) return;
    const value = selectedValue || select.value || 'all';
    select.innerHTML = '';
    for (let i = 0; i < options.length; i++) {
      const opt = document.createElement('option');
      opt.value = options[i].value;
      opt.textContent = options[i].label;
      select.appendChild(opt);
    }
    select.value = options.some(function (option) { return option.value === value; }) ? value : 'all';
  }

  function attachPanel() {
    if (!graph.container || !panel) return;
    if (rightSidebar) { rightSidebar.historyHost.appendChild(panel); return; } // CHANGE: History cannot remove native Format content.
    const parent = graph.container.parentNode || graph.container;
    if (parent && parent.style && (!parent.style.position || parent.style.position === 'static')) parent.style.position = 'relative';
    panel.style.position = 'absolute';
    panel.style.top = '0';
    panel.style.right = '0';
    panel.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL);
    if (panel.parentNode !== parent) parent.appendChild(panel);
  }

  function wirePanelEvents() {
    modeSelect.addEventListener('change', function () {
      const v = modeSelect.value;
      if (v === MODE_NONE) clearMap();
      else enableMode(v);
    });

    scopeSelect.addEventListener('change', function () {
      const mode = graph.__ccMode; if (mode !== MODE_NONE) clearMap(); // CHANGE: retire the previous scope before replacing it.
      graph.__ccScope = scopeSelect.value; // CHANGE
      if (mode !== MODE_NONE) enableMode(mode); // CHANGE
    });

    windowValueInput.addEventListener('change', function () {
      graph.__ccWindowValue = Number(windowValueInput.value || 0);
      refreshIfEnabled();
    });

    windowUnitSelect.addEventListener('change', function () {
      graph.__ccWindowUnit = windowUnitSelect.value;
      refreshIfEnabled();
    });

    sortSelect.addEventListener('change', function () {
      graph.__ccSortOrder = sortSelect.value;
      refreshIfEnabled();
    });

    userFilterSelect.addEventListener('change', function () {
      graph.__ccUserFilter = userFilterSelect.value || 'all';
      refreshIfEnabled();
      updateHistoryUI();
    });

    prevBtn.addEventListener('click', function () { navPrev(); });
    nextBtn.addEventListener('click', function () { navNext(); });
    historyFilterSelect.addEventListener('change', function () {
      graph.__ccHistoryFilter = historyFilterSelect.value;
      updateHistoryUI();
    });
    returnLatestBtn.addEventListener('click', function () {
      graph.__ccHistorySelectedId = null;
      clearHistoryCompareOverlays();
      updateHistoryUI();
    });
    compareBtn.addEventListener('click', function () { compareSelectedRevision(); });
    restoreBtn.addEventListener('click', function () { confirmRestoreSelectedRevision(); });
    checkpointBtn.addEventListener('click', function () { historyRecorder.createCheckpoint('Manual checkpoint'); });
  }

  function syncPanelFromState() {
    modeSelect.value = graph.__ccMode;
    scopeSelect.value = graph.__ccScope;
    windowValueInput.value = String(graph.__ccWindowValue);
    windowUnitSelect.value = graph.__ccWindowUnit;
    sortSelect.value = graph.__ccSortOrder;
    refreshSelectOptions(userFilterSelect, userFilterOptions(), graph.__ccUserFilter || 'all');
    graph.__ccUserFilter = userFilterSelect ? userFilterSelect.value : (graph.__ccUserFilter || 'all');
    if (historyFilterSelect) historyFilterSelect.value = graph.__ccHistoryFilter || 'all';
  }

  function formatTs(ts) {
    try { return new Date(ts).toLocaleString(); } catch (e) { return String(ts); }
  }

  function updateNavUI() {
    if (!panel) return;

    const n = graph.__ccFiltered ? graph.__ccFiltered.length : 0;
    const idx = graph.__ccNavIndex;

    infoLabel.textContent = n === 0 ? '0' : ((idx + 1) + ' / ' + n);

    prevBtn.disabled = (n === 0 || idx <= 0);
    nextBtn.disabled = (n === 0 || idx >= n - 1);
    prevBtn.title = n === 0 ? 'No matching changes in the current window.' : prevBtn.disabled ? 'Already at the first matching change.' : 'Select the previous matching change.'; // CHANGE
    nextBtn.title = n === 0 ? 'No matching changes in the current window.' : nextBtn.disabled ? 'Already at the last matching change.' : 'Select the next matching change.'; // CHANGE

    // Build clickable list
    listWrap.innerHTML = '';
    if (n === 0) {
      const empty = makeEl('div', { color: '#666' });
      empty.textContent = 'No matches in window.';
      listWrap.appendChild(empty);
      return;
    }

    const max = Math.min(NAV_LIST_MAX, n);
    for (let i = 0; i < max; i++) {
      const entry = graph.__ccFiltered[i];
      const row = makeEl('div', {
        padding: '4px 6px',
        cursor: 'pointer',
        borderRadius: '6px',
        marginBottom: '2px',
        background: (i === idx) ? 'rgba(52,199,89,0.12)' : 'transparent'
      });

      const label = entry.cell.value && entry.cell.value.nodeName
        ? (entry.cell.value.getAttribute('label') || entry.cell.id)
        : (entry.cell.id);

      row.textContent = label + '  —  ' + formatTs(entry.ts);

      (function (targetIndex) {
        row.addEventListener('click', function () {
          navSelectIndex(targetIndex);
        });
      })(i);

      listWrap.appendChild(row);
    }
  }

  let historyRefreshGeneration = 0; // NEW: document identity alone cannot order pages requested in the same document.
  async function refreshHistoryRevisions() {
    const token = historyStore.contextToken; // NEW
    const generation = ++historyRefreshGeneration, offset = graph.__ccHistoryOffset; // NEW
    try {
      if (!historyStore.ready) return;
      const revisions = await historyStore.listRevisions(getDiagramHistoryId()); // CHANGE
      if (token !== historyStore.contextToken || generation !== historyRefreshGeneration || offset !== graph.__ccHistoryOffset) return; graph.__ccHistoryRevisions = revisions; // CHANGE
      updateHistoryUI();
    } catch (e) {
      if (token !== historyStore.contextToken || generation !== historyRefreshGeneration || offset !== graph.__ccHistoryOffset) return; // CHANGE
      graph.__ccHistoryWarning = 'History refresh failed: ' + (e && e.message ? e.message : String(e));
      updateHistoryUI();
    }
  }

  function selectedHistoryRevision() {
    const id = graph.__ccHistorySelectedId;
    const list = graph.__ccHistoryRevisions || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function revisionMatchesUserFilter(rev) {
    const userId = resolveUserFilterId();
    if (!userId) return true;
    return !!(rev && rev.actorUserId === userId);
  }

  /** Keep the first explanation visible after a retry. No project content is used as markup. */ // NEW
  function historyFailureDetails(item) { // NEW
    const details = makeEl('details', { marginTop: '4px' }), summary = makeEl('summary'); // NEW
    summary.textContent = 'Why was this blocked?'; details.appendChild(summary); // NEW
    for (const [label, failure] of [['Original', item.original || item], ['Latest', item]]) { // NEW
      const line = makeEl('div', { marginTop: '4px', overflowWrap: 'anywhere' }); // NEW
      const facts = [label + ' ' + failure.direction, failure.item, failure.reason, failure.check, failure.properties?.join(', ')]; // NEW
      if (failure.revision != null) facts.push('Revision ' + failure.revision); // NEW
      if (failure.available != null) facts.push(failure.available ? 'Editing available' : 'Editing unavailable'); // NEW
      if (failure.holds != null) facts.push('Editing holds ' + failure.holds); // NEW
      line.textContent = facts.filter(Boolean).join(' · '); details.appendChild(line); // NEW
    } // NEW
    return details; // NEW
  } // NEW
  /** Session-only skipped reversals remain separate from persistent document revisions. */ // CHANGE
  function renderSkippedActions() { // CHANGE
    if (!skippedActionsWrap) return; // CHANGE
    skippedActionsWrap.replaceChildren(); // CHANGE
    const title = makeEl('div', { fontWeight: '600' }); title.textContent = 'Skipped actions - current session'; skippedActionsWrap.appendChild(title); // CHANGE
    const history = graph.__trellisSessionHistory, items = history?.listSkipped() || []; // CHANGE
    const diagnostics = history?.diagnostics?.();
    const blocked = diagnostics?.activeFailure;
    if (blocked && !items.some(item => item.id === blocked.id)) { // NEW
      const current = makeEl('div', { marginTop: '8px' }); // NEW
      current.textContent = history.explain(blocked);
      current.appendChild(historyFailureDetails(blocked)); skippedActionsWrap.appendChild(current); // NEW
    } // NEW
    if (diagnostics?.recent?.length) {
      const log = makeEl('details', { marginTop: '8px' }), heading = makeEl('summary');
      heading.textContent = 'Recent Undo and Redo notices';
      log.appendChild(heading);
      for (const entry of diagnostics.recent) {
        const row = makeEl('div', { marginTop: '6px', overflowWrap: 'anywhere' });
        row.textContent = [history.explain(entry), entry.check, entry.item, entry.properties?.join(', ')].filter(Boolean).join(' · ');
        log.appendChild(row);
      }
      skippedActionsWrap.appendChild(log);
    }
    if (!items.length) { const empty = makeEl('div', { color: '#666' }); empty.textContent = 'No skipped actions.'; skippedActionsWrap.appendChild(empty); } // CHANGE
    for (const item of items) { // CHANGE
      const row = makeEl('div', { marginTop: '8px' }); row.dataset.skippedActionId = item.id; // CHANGE
      const text = makeEl('div'); text.textContent = [item.direction, item.action, item.item, item.reason].filter(Boolean).join(' · '); row.appendChild(text); // CHANGE
      row.appendChild(historyFailureDetails(item)); // NEW
      const retry = makeEl('button'); retry.textContent = 'Retry ' + item.direction; retry.disabled = history.busy(); applyChangeMapButtonStyle(retry, 'open', { compact: true }); // CHANGE
      retry.addEventListener('click', async () => { retry.disabled = true; try { await history.retrySkipped(item.id); } finally { renderSkippedActions(); } }); // CHANGE
      row.appendChild(retry); skippedActionsWrap.appendChild(row); // CHANGE
    } // CHANGE
  } // CHANGE
  graph.addListener('trellisSessionHistoryChanged', renderSkippedActions); // CHANGE

  function updateHistoryUI() {
    if (!panel || !historyRailWrap || !historyPreview || !historyStatus) return;
    refreshSelectOptions(userFilterSelect, userFilterOptions(), graph.__ccUserFilter || 'all');
    graph.__ccUserFilter = userFilterSelect ? userFilterSelect.value : (graph.__ccUserFilter || 'all');
    const warning = graph.__ccHistoryWarning || historyStore.warning || '';
    refreshStorageDisplay(); renderSkippedActions(); // CHANGE
    historyStatus.textContent = warning || graph.__ccHistoryRestoreStatus || (historyStore.ready ? 'History is recording stable revisions.' : 'History storage is starting.');
    historyRailWrap.innerHTML = '';
    const filter = graph.__ccHistoryFilter || 'all';
    const all = graph.__ccHistoryRevisions || [];
    const offset = graph.__ccHistoryOffset || 0, total = graph.__ccHistoryStorage?.revisionCount || all.length; // NEW
    historyNewerBtn.disabled = offset === 0; historyOlderBtn.disabled = offset+100 >= total; // NEW
    historyPageLabel.textContent = all.length ? String(offset+1)+'–'+String(offset+all.length)+' of '+String(total) : 'No revisions'; // NEW
    const categoryFiltered = filter === 'all' ? all : all.filter(function (rev) { return rev.category === filter || (rev.tags || []).indexOf(filter) >= 0; });
    const revisions = categoryFiltered.filter(revisionMatchesUserFilter);
    if (revisions.length === 0) {
      const empty = makeEl('div', { color: '#666' });
      empty.textContent = historyStore.ready ? 'No revisions match this filter.' : 'Persistent history unavailable.';
      historyRailWrap.appendChild(empty);
    }
    for (let i = 0; i < revisions.length; i++) {
      historyRailWrap.appendChild(createHistoryRevisionRow(revisions[i], i, revisions.length));
    }
    updateHistoryPreview();
  }

  function createHistoryRevisionRow(rev, index, total) {
    const active = rev.id === graph.__ccHistorySelectedId;
    const row = makeEl('div', {
      display: 'grid',
      gridTemplateColumns: '18px 1fr',
      columnGap: '7px',
      alignItems: 'start',
      cursor: 'pointer',
      padding: '4px',
      background: active ? 'rgba(26,115,232,0.10)' : 'transparent',
      borderRadius: '4px'
    });
    const tick = makeEl('div', { width: '10px', height: '10px', borderRadius: '5px', marginTop: '4px', background: rev.checkpoint ? '#f9ab00' : (rev.category === 'History' ? '#1a73e8' : '#5f6368') });
    const label = makeEl('div', { overflow: 'hidden' });
    const title = makeEl('div', { fontWeight: active ? '600' : '400', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
    title.textContent = rev.title || rev.action || 'Revision';
    const meta = makeEl('div', { color: '#666', fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
    meta.textContent = rev.category + ' - ' + formatTs(rev.timestamp) + (rev.actorName ? ' - ' + rev.actorName : '');
    label.appendChild(title);
    label.appendChild(meta);
    row.appendChild(tick);
    row.appendChild(label);
    row.title = (index + 1) + ' / ' + total + ' - ' + rev.category;
    row.addEventListener('click', function () { selectHistoryRevision(rev.id); });
    return row;
  }

  function updateHistoryPreview() {
    const rev = selectedHistoryRevision();
    compareBtn.title = rev ? 'Compare this saved version with the current diagram.' : 'Select a history revision before comparing it.'; // CHANGE // CHANGE: plain-language UI.
    restoreBtn.title = rev ? 'Restore this saved version of the diagram.' : 'Select a history revision before restoring it.'; // CHANGE // CHANGE: plain-language UI.
    if (!rev) {
      historyPreview.textContent = 'Select a revision to preview affected cells, compare, or restore.';
      compareBtn.disabled = true;
      restoreBtn.disabled = true;
      return;
    }
    compareBtn.disabled = false;
    restoreBtn.disabled = false;
    const affected = rev.affectedCellIds || [];
    historyPreview.innerHTML = '';
    const title = makeEl('div', { fontWeight: '600', marginBottom: '4px' });
    title.textContent = rev.title || 'Revision';
    const meta = makeEl('div', { color: '#555', fontSize: '11px', marginBottom: '4px' });
    meta.textContent = rev.category + ' - ' + formatTs(rev.timestamp) + (rev.actorName ? ' - ' + rev.actorName : '');
    const counts = makeEl('div', { color: '#333' });
    counts.textContent = String(affected.length) + ' affected item' + (affected.length === 1 ? '' : 's') + (rev.restoredFromRevisionId ? ' - restored version' : ''); // CHANGE: plain-language UI.
    historyPreview.appendChild(title);
    historyPreview.appendChild(meta);
    historyPreview.appendChild(counts);
    if (rev.pending) { // CHANGE: show only the information needed to compare or restore, retaining the existing safety lock.
      const loading = makeEl('div', { color: '#555', fontSize: '11px', marginTop: '4px' }); loading.textContent = 'Loading this version…'; historyPreview.appendChild(loading); // CHANGE
      compareBtn.disabled = true; restoreBtn.disabled = true; // CHANGE
    } // CHANGE
    const compareSummary = graph.__ccHistoryCompareSummary;
    if (compareSummary && compareSummary.revisionId === rev.id) {
      const diff = makeEl('div', { color: '#333', marginTop: '4px' });
      diff.textContent = 'Compare: ' + compareSummary.added + ' added, ' + compareSummary.changed + ' changed, ' + compareSummary.deleted + ' deleted';
      historyPreview.appendChild(diff);
    }
    const audit = graph.__ccHistoryLastRestoreAudit;
    if (audit && audit.sourceRevisionId === rev.id) {
      const status = makeEl('div', { color: audit.warnings && audit.warnings.length ? '#b06000' : '#188038', marginTop: '4px' });
      status.textContent = audit.warnings && audit.warnings.length ? 'Restore warning: ' + audit.warnings.map(function (entry) { return entry.message; }).join(' ') : 'Graph restored. External Trellis data was not rolled back.';
      historyPreview.appendChild(status);
    }
  }

  function historyBoundsAsRect(bounds) {
    const b = normalizeBounds(bounds);
    if (!b) return null;
    return (typeof mxRectangle !== 'undefined') ? new mxRectangle(b.x, b.y, b.width, b.height) : b;
  }

  function fitHistoryRevisionTarget(rev, cells) {
    const bounds = normalizeBounds(rev && rev.bounds) || boundsForCells(cells);
    const rect = historyBoundsAsRect(bounds);
    if (rect && typeof graph.fitWindow === 'function') { graph.fitWindow(rect, 16); return true; }
    if (rect && typeof graph.scrollRectToVisible === 'function') { graph.scrollRectToVisible(rect); return true; }
    if (cells && cells.length && graph.scrollCellToVisible) { graph.scrollCellToVisible(cells[0], true); return true; }
    return false;
  }

  function selectHistoryRevision(id) {
    graph.__ccHistorySelectedId = id;
    clearHistoryCompareOverlays();
    const rev = selectedHistoryRevision();
    const ids = (rev && rev.affectedCellIds) || [];
    const cells = ids.map(function (cellId) { return model.getCell && model.getCell(cellId); }).filter(Boolean);
    if (cells.length && graph.setSelectionCells) graph.setSelectionCells(cells);
    fitHistoryRevisionTarget(rev, cells);
    updateHistoryUI();
  }

  function clearHistoryCompareOverlays() {
    const overlays = graph.__ccHistoryCompareOverlays || [];
    for (let i = 0; i < overlays.length; i++) {
      const node = overlays[i];
      if (node && node.parentNode) node.parentNode.removeChild(node);
    }
    graph.__ccHistoryCompareOverlays = [];
    graph.__ccHistoryCompareSummary = null;
    fireHistoryLifecycleEvent(HISTORY_EVENT_COMPARE_CLEARED, {});
  }

  function overlayHost() {
    return (graph.container && graph.container.parentNode) || graph.container || document.body;
  }

  function addCompareOverlay(bounds, label, color, dashed) {
    if (!bounds) return;
    const div = makeEl('div', {
      position: 'absolute',
      left: String(Math.round(bounds.x)) + 'px',
      top: String(Math.round(bounds.y)) + 'px',
      width: String(Math.max(8, Math.round(bounds.width))) + 'px',
      height: String(Math.max(8, Math.round(bounds.height))) + 'px',
      border: '2px ' + (dashed ? 'dashed' : 'solid') + ' ' + color,
      background: dashed ? 'rgba(217,48,37,0.08)' : 'rgba(26,115,232,0.08)',
      pointerEvents: 'none',
      zIndex: String(GRAPH_OVERLAY_Z.ANNOTATION),
      boxSizing: 'border-box'
    });
    if (label) div.title = label;
    overlayHost().appendChild(div);
    graph.__trellisOverlayVisibility?.mark(div); // NEW: informational overlays must not obstruct manipulation.
    graph.__trellisOverlayViewport?.track(div, (project, ratio) => {
      const point = project(bounds.x, bounds.y);
      graph.__trellisOverlayViewport.move(div, point.x, point.y);
      div.style.width = Math.max(8, bounds.width * ratio) + 'px';
      div.style.height = Math.max(8, bounds.height * ratio) + 'px';
    });
    graph.__ccHistoryCompareOverlays.push(div);
  }

  function committedBounds(bounds) {
    if (!bounds || !graph.__trellisOverlayViewport) return bounds;
    const viewport = graph.__trellisOverlayViewport;
    return viewport.fromModel(bounds, false);
  }

  function cellBoundsForOverlay(cell) {
    const state = graph.view && graph.view.getState && graph.view.getState(cell);
    if (state) return { x: state.x, y: state.y, width: state.width, height: state.height };
    return committedBounds(cellModelBounds(cell));
  }

  async function compareSelectedRevision() {
    const rev = selectedHistoryRevision();
    if (!rev) return;
    clearHistoryCompareOverlays();
    let snapshot; // CHANGE
    try { snapshot = await historyStore.loadSnapshot(rev.snapshotId); } catch (error) { graph.__ccHistoryWarning = 'History snapshot is unreadable: ' + error.message; updateHistoryUI(); return false; } // NEW
    if (!snapshot) return;
    const historicalXml = decompressSnapshotXml(snapshot);
    if (!historicalXml) { graph.__ccHistoryWarning = 'History snapshot is unreadable.'; updateHistoryUI(); return; }
    const diff = diffSnapshotWithCurrent(historicalXml, serializeActivePageXml());
    graph.__ccHistoryCompareSummary = { revisionId: rev.id, added: diff.added.length, changed: diff.changed.length, deleted: diff.deleted.length };
    for (let i = 0; i < diff.added.length; i++) {
      const cell = activeCellForHistoryKey(diff.added[i]); // CHANGE
      if (cell) addCompareOverlay(cellBoundsForOverlay(cell), 'Added: ' + diff.added[i], '#188038', false);
    }
    for (let i = 0; i < diff.changed.length; i++) {
      const cell = activeCellForHistoryKey(diff.changed[i]); // CHANGE
      if (cell) addCompareOverlay(cellBoundsForOverlay(cell), 'Changed: ' + diff.changed[i], '#1a73e8', false);
    }
    for (let i = 0; i < diff.deleted.length; i++) {
      const ghost = diff.deleted[i];
      addCompareOverlay(committedBounds(ghost.bounds), 'Deleted: ' + ghost.id, '#d93025', true);
    }
    updateHistoryPreview();
  }

  function diffSnapshotWithCurrent(historicalXml, currentXml) {
    const historical = parseXmlCellMap(historicalXml);
    const current = parseXmlCellMap(currentXml);
    const added = [];
    const changed = [];
    const deleted = [];
    historical.forEach(function (oldEntry, id) {
      if (id === '0' || id === '1') return;
      const cur = current.get(id);
      if (!cur) deleted.push({ id, bounds: oldEntry.bounds });
      else if (oldEntry.signature !== cur.signature) changed.push(id);
    });
    current.forEach(function (_entry, id) {
      if (id === '0' || id === '1') return;
      if (!historical.has(id)) added.push(id);
    });
    return { added, changed, deleted };
  }

  /** Compare persisted wrappers with page-qualified keys, independent of XML attribute order. */ // NEW
  function parseXmlCellMap(xml) {
    const out = new Map();
    function signature(node) {
      if (node.nodeType !== 1) return node.nodeValue;
      return [node.nodeName, Array.from(node.attributes).map(item => [item.name, item.value]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0), Array.from(node.childNodes).filter(item => item.nodeType === 1 || item.nodeType === 3 && item.nodeValue.trim()).map(signature)];
    }
    try {
      const doc = mxUtils.parseXml(xml), pages = doc.documentElement.nodeName === 'mxfile' ? Array.from(doc.getElementsByTagName('diagram')) : [doc.documentElement];
      for (const page of pages) {
        const pageId = page.nodeName === 'diagram' ? page.getAttribute('id') : null;
        const key = id => pageId === null ? id : JSON.stringify([pageId, id]);
        for (const cell of Array.from(page.getElementsByTagName('mxCell'))) {
          const wrapper = cell.parentNode && cell.parentNode.nodeName !== 'root' ? cell.parentNode : cell;
          const id = wrapper.getAttribute('id') || cell.getAttribute('id'); if (!id) continue;
          const geo = cell.getElementsByTagName('mxGeometry')[0];
          const localBounds = geo ? normalizeBounds({ x: geo.getAttribute('x') || 0, y: geo.getAttribute('y') || 0, width: geo.getAttribute('width') || 40, height: geo.getAttribute('height') || 24 }) : null;
          out.set(key(id), { id: key(id), cellId: id, pageId, parentId: cell.getAttribute('parent') ? key(cell.getAttribute('parent')) : null, signature: JSON.stringify(signature(wrapper)), localBounds, bounds: localBounds });
        }
      }
      const offsets = new Map(), visiting = new Set();
      function offsetFor(id) {
        if (!id || offsets.has(id) || visiting.has(id)) return offsets.get(id) || { x: 0, y: 0 };
        const entry = out.get(id); if (!entry) return { x: 0, y: 0 };
        visiting.add(id); const parentOffset = offsetFor(entry.parentId), local = normalizeBounds(entry.localBounds); visiting.delete(id);
        const offset = { x: parentOffset.x + (local ? local.x : 0), y: parentOffset.y + (local ? local.y : 0) }; offsets.set(id, offset); return offset;
      }
      out.forEach(function (entry) {
        const local = normalizeBounds(entry.localBounds); if (!local) { entry.bounds = null; return; }
        const parentOffset = offsetFor(entry.parentId); entry.bounds = normalizeBounds({ x: parentOffset.x + local.x, y: parentOffset.y + local.y, width: local.width, height: local.height });
      });
    } catch (_) { /* Invalid historical XML is rejected by the storage reconstruction boundary. */ }
    return out;
  }

  function activeCellForHistoryKey(key) { // NEW
    let id = key;
    if (String(key).startsWith('[')) {
      const pair = JSON.parse(key), currentId = ui.currentPage && (ui.currentPage.getId ? ui.currentPage.getId() : ui.currentPage.node.getAttribute('id'));
      if (pair[0] !== currentId) return null; id = pair[1];
    }
    return model.getCell && model.getCell(id);
  }

  function confirmRestoreSelectedRevision() {
    const rev = selectedHistoryRevision();
    if (!rev) return;
    const message = 'Restore "' + (rev.title || rev.id) + '" from ' + formatTs(rev.timestamp) + '?\n\nThe current state will be saved first and native undo/redo will be cleared.';
    if (typeof window.confirm === 'function' && !window.confirm(message)) return;
    restoreSelectedRevision(rev);
  }

  async function restoreSelectedRevision(rev) {
    const documentId = getDiagramHistoryId(), originalFile = ui.getCurrentFile && ui.getCurrentFile(); // NEW
    const sameDocument = () => getDiagramHistoryId() === documentId && (!ui.getCurrentFile || ui.getCurrentFile() === originalFile); // NEW
    let snapshot, snapshotError = null; // CHANGE
    try { snapshot = await historyStore.loadSnapshot(rev.snapshotId); } catch (error) { snapshotError = error; } // NEW
    if (!sameDocument()) return false; // NEW
    clearHistoryCompareOverlays();
    graph.__ccHistoryWarning = '';
    graph.__ccHistoryRestoreStatus = '';
    const beforeXml = serializeActivePageXml();
    const audit = createRestoreAudit(rev, hashString(beforeXml));
    graph.__ccHistoryLastRestoreAudit = audit;
    if (snapshotError) { addRestoreAuditWarning(audit, 'unreadableSnapshot', 'History snapshot is unreadable: ' + snapshotError.message); audit.completedAt = nowMs(); graph.__ccHistoryWarning = audit.warnings[0].message; updateHistoryUI(); return false; } // NEW
    if (!snapshot) {
      addRestoreAuditWarning(audit, 'missingSnapshot', 'History snapshot is missing.');
      audit.completedAt = nowMs();
      graph.__ccHistoryWarning = 'History snapshot is missing.';
      updateHistoryUI();
      return false;
    }
    const xml = decompressSnapshotXml(snapshot);
    if (!xml) {
      addRestoreAuditWarning(audit, 'unreadableSnapshot', 'History snapshot is unreadable.');
      audit.completedAt = nowMs();
      graph.__ccHistoryWarning = 'History snapshot is unreadable.';
      updateHistoryUI();
      return false;
    }
    const accessReview = await window.Trellis?.users?.reviewTeamMembershipRestore?.(xml); // CHANGE: history replaces the model outside native Undo/Redo, so review membership before any restore effects.
    if (!sameDocument() || accessReview && !accessReview.allowed) return false; // CHANGE
    const captured = await historyRecorder.captureBeforeRestore(); // CHANGE
    if (!sameDocument()) return false; // NEW
    if (!captured) { addRestoreAuditWarning(audit, 'preRestoreFailed', 'The current state could not be saved; restore was cancelled.'); audit.completedAt = nowMs(); graph.__ccHistoryWarning = audit.warnings[0].message; updateHistoryUI(); return false; } // NEW
    if (accessReview?.isCurrent && !accessReview.isCurrent()) { addRestoreAuditWarning(audit, 'membershipChanged', 'Team access changed before restoration. Review the revision again.'); audit.completedAt = nowMs(); graph.__ccHistoryWarning = audit.warnings[0].message; updateHistoryUI(); return false; } // CHANGE
    graph.__ccHistoryRestoring = true;
    fireHistoryLifecycleEvent(HISTORY_EVENT_BEFORE_RESTORE, { revision: rev, audit });
    try {
      if (graph.__trellisSharing && graph.__trellisSharing.restoreHistory) await graph.__trellisSharing.restoreHistory(xml); // NEW: use authorized collaborative save.
      else restoreActivePageXml(xml); // CHANGE
      const currentFile = ui.getCurrentFile && ui.getCurrentFile(); if (currentFile && currentFile.setModified) currentFile.setModified(true); // NEW
      audit.loadedHash = hashString(serializeActivePageXml());
      audit.loadedAt = nowMs();
      const undoManager = ui && ui.editor && ui.editor.undoManager;
      if (undoManager && typeof undoManager.clear === 'function') undoManager.clear();
      else if (undoManager && Array.isArray(undoManager.history)) { undoManager.history.length = 0; undoManager.indexOfNextAdd = 0; }
      if (typeof graph.refresh === 'function') graph.refresh();
      fireHistoryLifecycleEvent(HISTORY_EVENT_AFTER_RESTORE, { revision: rev, audit });
      await waitForHistoryRehydrateTick();
      audit.afterRehydrateHash = hashString(serializeActivePageXml());
      audit.rehydratedAt = nowMs();
      if (audit.loadedHash && audit.afterRehydrateHash && audit.loadedHash !== audit.afterRehydrateHash) {
        addRestoreAuditWarning(audit, 'rehydrationMutatedGraph', 'Plugin rehydration changed the graph after restore.');
      }
      audit.completedAt = nowMs();
      graph.__ccHistoryRestoreStatus = 'Graph restored. External Trellis data was not rolled back.';
      if (audit.warnings && audit.warnings.length) graph.__ccHistoryWarning = audit.warnings.map(function (entry) { return entry.message; }).join(' ');
      await historyRecorder.recordRestore(rev.id, audit);
      updateHistoryUI();
      return true;
    } catch (e) {
      addRestoreAuditWarning(audit, 'restoreFailed', e && e.message ? e.message : String(e));
      audit.completedAt = nowMs();
      graph.__ccHistoryWarning = 'History restore failed: ' + (e && e.message ? e.message : String(e));
      clearHistoryCompareOverlays();
      updateHistoryUI();
      return false;
    } finally {
      graph.__ccHistoryRestoring = false;
    }
  }

  const ChangeMapRenderer = {
    enable: enableMode,
    clear: clearMap,
    refresh: refreshIfEnabled,
    compare: compareSelectedRevision,
    clearCompare: clearHistoryCompareOverlays
  };

  const HistoryRail = {
    show: showPanel,
    hide: hidePanel,
    toggle: togglePanel,
    select: selectHistoryRevision,
    update: updateHistoryUI
  };

  function dedupeTimestampsOnPaste(cells) {
    if (!Array.isArray(cells) || cells.length === 0) return false;

    const tBase = nowMs();
    let bump = 0;
    let did = false;

    model.beginUpdate();
    try {
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        if (!c || !c.id) continue;
        if (!shouldStyleCell(c)) continue;
        if (shouldIgnoreBecauseInTilerGroup(c)) continue;

        ensureXmlValue(c);

        // createdAt: reset only if it conflicts with another cell                             
        const created = getAttrMs(c, ATTR_CREATED);
        if (created != null && hasTimestampConflict(ATTR_CREATED, created, c.id)) {
          stampAttributeIntoEdit(c, ATTR_CREATED, tBase + (bump++), model.currentEdit); // CHANGE: paste bookkeeping belongs to the same reversible native edit.
          did = true;
        }

        // Optional: lastEditedAt can also be duplicated on paste; same rule                    
        const edited = getAttrMs(c, ATTR_EDITED);
        if (edited != null && hasTimestampConflict(ATTR_EDITED, edited, c.id)) {
          stampAttributeIntoEdit(c, ATTR_EDITED, tBase + (bump++), model.currentEdit); // CHANGE
          did = true;
        }
      }
    } finally {
      model.endUpdate();
    }

    return did;
  }

  function hasTimestampConflict(key, ts, excludeId) {
    if (ts == null) return false;
    let conflict = false;
    iterAllCells(function (c) {
      if (conflict) return;
      if (!c || !c.id || c.id === excludeId) return;
      const other = getAttrMs(c, key);
      if (other != null && other === ts) conflict = true;
    });
    return conflict;
  }


  function isWithinPasteWindow() {
    return nowMs() <= (graph.__ccPasteUntil || 0);
  }

  function stampCreatedCells(cells, tNow) {
    if (!Array.isArray(cells) || cells.length === 0) return false;
    let did = false;

    model.beginUpdate();
    try {
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        if (!c || !c.id) continue;
        if (!shouldStyleCell(c)) continue;
        if (shouldIgnoreBecauseInTilerGroup(c)) continue;

        ensureXmlValue(c);
        if (!editContext?.recreated.has(c) && getAttrMs(c, ATTR_CREATED) == null) { // CHANGE
          setAttrMs(c, ATTR_CREATED, tNow);
          stampActor(c, 'created');
          did = true;
        }
      }
    } finally {
      model.endUpdate();
    }

    return did;
  }

  // -------------------- Listen for model changes --------------------
  const DEBUG_CCMAP_CONSOLE = false;

  function debugLogEdit(edit, label) {
    if (!DEBUG_CCMAP_CONSOLE) return;
    try {
      const changes = (edit && edit.changes) || [];
      console.log(`[CCMap] ${label}: ${changes.length} change(s)`);
      for (let i = 0; i < changes.length; i++) {
        const ch = changes[i];
        const name = ch && ch.constructor && ch.constructor.name;
        const cell = ch && (ch.child || ch.cell || ch.previous || ch.terminal || null);
        const id = cell && cell.id;
        const parent = cell ? model.getParent(cell) : null;
        console.log(`  - #${i} ${name}`, { id, parentId: parent && parent.id, ch });
      }
    } catch (e) {
      console.warn('[CCMap] debugLogEdit failed', e);
    }
  }

  model.addListener(mxEvent.CHANGE, function (sender, evt) {
    if (graph.__trellisSharingApplying) return; // NEW: incoming saved diagrams retain original actor attribution.
    if (graph.__ccMapInternalChange || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring || ui.openingFile || editContext?.current()?.kind === 'attribution') return; // CHANGE
    if (graph.__trellisUsersRejecting || graph.__trellisUsersInternalChange) return;

    const edit = evt && evt.getProperty && evt.getProperty('edit');
    if (!edit || !edit.changes) return;
    if (edit.__trellisUsersRejected) return;
    const capturedMetadata = historyRecorder.captureActiveTransactionMetadata();
    const createdStamped = stampCreatedOnInsert(edit); // CHANGE: replay is excluded inside the shared insertion stamper.
    const editedStamped = !edit.undone && !edit.redone && stampEditedContent(edit); // CHANGE: Undo/Redo restores stored attribution rather than creating a new edit time.
    if (createdStamped || editedStamped) scheduleRefreshIfEnabled();
    graph.__trellisObjectAttribution?.render(); // NEW: publish facts after both timestamps and actor IDs have settled.

    Promise.resolve().then(function () {
      if (graph.__ccMapInternalChange) return;
      if (graph.__trellisUsersRejecting || graph.__trellisUsersInternalChange) return;
      if (edit.__trellisUsersRejected) return;

      debugLogEdit(edit, 'CHANGE');
      historyRecorder.recordModelChange(edit, capturedMetadata);
    });
  });

  const selectionModel = graph.getSelectionModel && graph.getSelectionModel();
  if (selectionModel && typeof selectionModel.addListener === 'function') {
    selectionModel.addListener(mxEvent.CHANGE, function () { clearHistoryCompareOverlays(); });
  }

  function installHistoryPublicApi() {
    window.Trellis = window.Trellis || {};
    window.Trellis.history = window.Trellis.history || {};
    window.Trellis.history.run = historyRecorder.run;
    window.Trellis.history.getDiagramId = getDiagramHistoryId; // NEW
    window.Trellis.history.flushForSharing = historyRecorder.flushForSharing; // CHANGE
    window.Trellis.history.applyRemoteBaseline = historyRecorder.applyRemoteBaseline; // NEW
    window.Trellis.history.importShared = async function (entry) { // CHANGE
      if (!entry || entry.version !== 2 || entry.revision.diagramHistoryId !== getDiagramHistoryId()) throw new Error('Invalid shared document history.'); // NEW
      if (!graph.__ccHistoryOffset) graph.__ccHistoryRevisions = [entry.revision].concat((graph.__ccHistoryRevisions || []).slice(0,100).filter(item => item.id !== entry.revision.id)).slice(0, 100); // CHANGE: background import leaves an older browsed page stable.
      updateHistoryUI(); await historyStore.refreshStatistics(); // CHANGE
    };
    window.Trellis.history.refreshStorage = historyStore.refreshStatistics; // NEW
    window.Trellis.history.refresh = async function () { if (!historyStore.ready) await historyRecorder.initializeBaseline(); await refreshHistoryRevisions(); await historyStore.refreshStatistics(); }; // CHANGE: recover initialization rather than refreshing an uninitialized store forever. // NEW
    window.Trellis.history.createCheckpoint = historyRecorder.createCheckpoint;
    window.Trellis.history.list = function () { return (graph.__ccHistoryRevisions || []).slice(); };
    window.Trellis.history.isRestoring = function () { return !!graph.__ccHistoryRestoring; };
    window.Trellis.history.getLastRestoreAudit = function () { return cloneRestoreAudit(graph.__ccHistoryLastRestoreAudit); };
    window.Trellis.history.restore = function (revisionId) {
      const rev = (graph.__ccHistoryRevisions || []).find(function (entry) { return entry.id === revisionId; });
      return rev ? restoreSelectedRevision(rev) : Promise.resolve(false);
    };
    window.Trellis.history.events = {
      beforeRestore: HISTORY_EVENT_BEFORE_RESTORE,
      afterRestore: HISTORY_EVENT_AFTER_RESTORE,
      compareCleared: HISTORY_EVENT_COMPARE_CLEARED
    };
    window.Trellis.history._test = {
      getDiagramHistoryId,
      serializeActivePageXml,
      hashString,
      diffSnapshotWithCurrent,
      computeHistoryViewTarget,
      fitHistoryRevisionTarget,
      recordStableRevision: historyRecorder.recordStableRevision,
      components: {
        ChangeMapRenderer,
        HistoryRecorder: historyRecorder,
        HistoryStore: historyStore,
        HistoryRail
      }
    };
    graph.__trellisHistory = window.Trellis.history;
  }


  const originalAddCells = graph.addCells;

  graph.addCells = function (cells, parent, index, source, target, absolute) {
    const tNow = nowMs();
    model.beginUpdate();
    try {
      // Ensure user object exists + stamp createdAt before actual insertion.                 
      if (Array.isArray(cells)) {
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i];
          if (!c || !c.id) continue;
          if (!shouldStyleCell(c)) continue;
          if (shouldIgnoreBecauseInTilerGroup(c)) continue;

          ensureXmlValue(c);
          if (!editContext?.recreated.has(c) && getAttrMs(c, ATTR_CREATED) == null) { setAttrMs(c, ATTR_CREATED, tNow); stampActor(c, 'created'); } // CHANGE
        }
      }

      return originalAddCells.apply(this, arguments);
    } finally {
      model.endUpdate();
    }
  };

  graph.addListener(mxEvent.CELLS_ADDED, function (sender, evt) {
    if (graph.__ccMapInternalChange) return;

    const cells = (evt && evt.getProperty && (evt.getProperty('cells') || evt.getProperty('added'))) || [];

    // Normal insert stamping (createdAt if missing)                                            
    const didCreate = stampCreatedCells(cells, nowMs());

    // Paste-specific dedupe                                                                    
    const maybePaste = isWithinPasteWindow() ||
      (cells || []).some(c => c && c.id && graph.__ccPasteIds && graph.__ccPasteIds.has(c.id));

    const didDedupe = maybePaste ? dedupeTimestampsOnPaste(cells) : false;

    if (didCreate || didDedupe) scheduleRefreshIfEnabled();
  });


  const originalImportCells = graph.importCells;

  graph.importCells = function (cells, dx, dy, target, evt, mapping) {
    const tNow = nowMs();
    model.beginUpdate();
    try {
      if (Array.isArray(cells)) {
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i];
          if (!c || !c.id) continue;
          if (!shouldStyleCell(c)) continue;
          if (shouldIgnoreBecauseInTilerGroup(c)) continue;

          ensureXmlValue(c);
          if (!editContext?.recreated.has(c) && getAttrMs(c, ATTR_CREATED) == null) { setAttrMs(c, ATTR_CREATED, tNow); stampActor(c, 'created'); } // CHANGE
        }
      }

      const imported = originalImportCells.apply(this, arguments); dedupeTimestampsOnPaste(imported); return imported; // CHANGE: imports own paste deduplication while their transaction is still open.
    } finally {
      model.endUpdate();
    }
  };


  graph.addListener(mxEvent.PASTE || 'paste', function (sender, evt) { // CHANGE: mxEvent.PASTE is absent in mxGraph; undefined registers a wildcard listener and misclassifies every move as a paste.
    const cells = (evt && evt.getProperty && evt.getProperty('cells')) || [];
    graph.__ccPasteIds = new Set((cells || []).map(c => c && c.id).filter(Boolean));
    graph.__ccPasteUntil = nowMs() + PASTE_WINDOW_MS;
  });



  // -------------------- Zoom listener (debounced apply) ---------------- 
  if (graph.view && typeof graph.view.addListener === 'function') {
    graph.view.addListener(mxEvent.SCALE, function () {
      if (graph.__ccMode === MODE_NONE) return;
      updateZoomStrokeMult();
      scheduleRefreshIfEnabled();
    });
  }



  // -------------------- Context eligibility --------------------

  const MODULE_STYLE_KEYS = ['garden_module'];

  function hasStyleFlag(cell, key, expected) {
    if (!cell || !key) return false;
    const st = getStoredStyle(cell);
    const re = new RegExp('(?:^|;)' + key + '=' + expected + '(?:;|$)');
    return re.test(st);
  }

  function hasAttrOrStyleFlag(cell, key, expected) {
    return getAttrStr(cell, key) === expected || hasStyleFlag(cell, key, expected);
  }

  function isModuleCell(cell) {
    if (!cell) return false;

    for (let i = 0; i < MODULE_STYLE_KEYS.length; i++) {
      if (hasAttrOrStyleFlag(cell, MODULE_STYLE_KEYS[i], '1')) return true;
    }

    return false;
  }

  function isDiagramRootContext(cell) {
    if (!cell) return true; // NEW blank-canvas right click
    if (cell === model.getRoot()) return true; // NEW actual mxGraph model root

    const defaultParent = graph.getDefaultParent && graph.getDefaultParent(); // NEW usually the current page/layer
    if (cell === defaultParent) return true;

    return false;
  }

  function shouldShowCcMapContext(cell) {
    return isDiagramRootContext(cell) || isModuleCell(cell);
  }

  function installHistoryAction() {
    if (!ui || !ui.actions || typeof ui.actions.addAction !== 'function') return;
    if (ui.__trellisChangeMapHistoryActionInstalled) return;
    ui.__trellisChangeMapHistoryActionInstalled = true;
    ui.actions.addAction('trellisChangeMapHistory', showPanel); // CHANGE: menu entries directly open History.
    const menus = ui.menus;
    if (menus && typeof menus.get === 'function' && typeof menus.addMenuItems === 'function') {
      const viewMenu = menus.get('view') || menus.get('extras');
      if (viewMenu && !viewMenu.__trellisChangeMapHistoryPatched) {
        const oldFunct = viewMenu.funct;
        viewMenu.funct = function (menu, parent) {
          if (typeof oldFunct === 'function') oldFunct.apply(this, arguments);
          menus.addMenuItems(menu, ['-', 'trellisChangeMapHistory'], parent);
        };
        viewMenu.__trellisChangeMapHistoryPatched = true;
      }
    }
  }

  function installDiagramBoundaryReset() {
    const editor = ui && ui.editor;
    if (!editor || typeof editor.addListener !== 'function') return;
    if (ui.__trellisChangeMapFileBoundaryResetInstalled) return;
    ui.__trellisChangeMapFileBoundaryResetInstalled = true;
    editor.addListener('fileLoaded', function () {
      closeStoragePopover(); // NEW: transient storage UI belongs to the previous document.
      turnOffChangeMapForFileBoundary();
      if (graph.__ccHistoryRestoring) return; // NEW
      historyRecorder.resetForDocument(); graph.__ccDiagramHistoryId = null; graph.__ccHistoryRevisions = []; graph.__ccHistoryOffset = 0; // CHANGE
      historyRecorder.initializeBaseline().catch(error => { graph.__ccHistoryWarning = error.message; updateHistoryUI(); }); // NEW
      installStorageFileHooks(); // NEW
    });
    ['pageRenamed', 'pageMoved', 'pagesPatched'].forEach(name => editor.addListener(name, () => { if (!graph.__ccHistoryRestoring && !graph.__trellisSharingApplying) historyRecorder.recordModelChange(null); })); // NEW
  }



  // -------------------- Context menu --------------------

  function registerTrellisContextMenuContributor(contributor) {
    function finishRegistration() {
      if (!window.TrellisContextMenu) return;
      window.TrellisContextMenu.install(ui);
      window.TrellisContextMenu.register(contributor);
    }

    if (window.TrellisContextMenu) {
      finishRegistration();
    } else if (typeof mxscript === "function") {
      mxscript("plugins/garden_planner_plugins/Trellis_Context_Menu.js", finishRegistration);
    }
  }

  registerTrellisContextMenuContributor({
    id: "createdChangeMap",
    priority: 700,
    addItems: function (menu, cell, evt) {

    if (!shouldShowCcMapContext(cell)) return;

    const panelLabel = 'Show ChangeMap History'; // CHANGE: existing links are direct tab openers.
    menu.addItem(panelLabel, null, function () {
      showPanel(); // CHANGE
    });
    }
  });

  installHistoryPublicApi();
  installHistoryAction();
  installRightSidebar(); // CHANGE: tabs replace the dedicated History toolbar button.
  installStorageButton(); // NEW
  installDiagramBoundaryReset();
  let historyActor = (graph.__trellisUsers || window.Trellis?.users)?.getCurrentUser?.()?.id || ''; // NEW
  window.addEventListener('trellisUsersSessionChanged', () => { // CHANGE: policy revalidation emits this event without changing the actor.
    const actor = (graph.__trellisUsers || window.Trellis?.users)?.getCurrentUser?.()?.id || ''; if (actor === historyActor) return; historyActor = actor; // NEW
    historyRecorder.resetForDocument(); historyRecorder.initializeBaseline().catch(error => { graph.__ccHistoryWarning = error.message; updateHistoryUI(); }); // CHANGE
  }); // NEW
  window.addEventListener('trellisSharingStatusChanged', () => { if (!historyStore.ready) historyStore.init(); }); // NEW: retry on readiness transitions, not a blind polling loop.
  historyRecorder.initializeBaseline();

});
