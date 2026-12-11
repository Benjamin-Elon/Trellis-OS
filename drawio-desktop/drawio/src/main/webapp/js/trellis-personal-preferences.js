/** Personal state ownership. Reads never create document metadata or import retired preference keys. */ // NEW
(function (root) { // NEW
  // NEW
  'use strict'; // NEW
  if (root.TrellisPreferences) return; // NEW: repeated resource loads retain the same owner, drafts and window-local controllers.

  // NEW
  const PREFIX = 'trellis.personal.v1:', // NEW
    controllers = new WeakMap(), // NEW
    roots = new WeakMap(), // NEW
    listeners = new Set(); // NEW
  const globalOwner = {}, // NEW
    memory = new Map(); // NEW
  let sequence = 0, // NEW
    session = null, // NEW
    ready = !root.trellisIdentity?.getSession, // NEW
    generation = 0, // NEW
    pending, // NEW
    nativeBridge; // NEW
  const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value)); // NEW
  function publish(reason) { // NEW
    for (const listener of [...listeners]) listener(reason); // NEW
  } // NEW
  /** Native session generations fence asynchronous forms and repeated logins by the same person. */ // NEW
  function accept(value) { // NEW
    // NEW
    const changed = !ready || session?.identityId !== value?.identityId || session?.generation !== value?.generation; // NEW
    session = value || null; // NEW
    ready = true; // NEW
    if (changed) { // NEW
      if (root.urlParams) root.urlParams.enableSpellCheck = '0'; // NEW: a new owner starts with safe optional native defaults.
      generation++; // NEW
      publish({ // NEW
        identity: true // NEW
      }); // NEW
    } // NEW
  } // NEW
  function bootstrap() { // NEW
    // NEW
    if (nativeBridge !== root.trellisIdentity) { // NEW
      nativeBridge = root.trellisIdentity; // NEW
      session = nativeBridge?.startupSession || null; // NEW
      pending = null; // NEW
      ready = !!session || !nativeBridge?.getSession; // NEW
      nativeBridge?.onStatus?.(value => accept(value.session)); // NEW
      nativeBridge?.onDevicePreferences?.(value => { // NEW
        if (value.identityId === session?.identityId && value.generation === session?.generation && root.urlParams) root.urlParams.enableSpellCheck = value.spellcheck ? '1' : '0'; // NEW
      }); // NEW
    } // NEW: identity may arrive after the editor shell.
    if (!pending) { // NEW
      // NEW
      const version = generation; // NEW
      pending = root.trellisIdentity?.getSession ? Promise.resolve().then(() => root.trellisIdentity.getSession()).then(value => { // NEW
        if (version === generation) accept(value); // NEW
      }).catch(error => { // NEW
        pending = null; // NEW
        publish({ // NEW
          error // NEW
        }); // NEW
      }) : Promise.resolve(); // NEW
    } // NEW
    return pending; // NEW
  } // NEW
  root.addEventListener?.('trellisUsersSessionChanged', () => publish({ // NEW
    profile: true, identity: !root.trellisIdentity // CHANGE: project/profile notifications do not invalidate native-owner editing state.
  })); // NEW
  root.addEventListener?.('storage', event => { // NEW
    // NEW
    if (event.key != null && !event.key.startsWith(PREFIX)) return; // NEW
    if (event.key == null) memory.clear();else memory.delete(event.key); // NEW
    publish({ // NEW
      storage: event.key // NEW
    }); // NEW
  }); // NEW
  function install(ui = globalOwner) { // NEW
    // NEW
    if (controllers.has(ui)) return controllers.get(ui); // NEW
    const buckets = new Map(), // NEW
      subscriptions = new Set(); // NEW
    let disposed = false; // NEW
    function context(options = {}) { // NEW
      // NEW
      if (nativeBridge !== root.trellisIdentity) bootstrap(); // NEW
      const graph = ui.editor?.graph, // NEW
        users = graph?.__trellisUsers || root.Trellis?.users, // NEW
        member = root.trellisIdentity ? null : users?.getCurrentUser?.(); // CHANGE: native ownership never depends on project membership readiness.
      const actor = root.trellisIdentity ? session?.identityId || 'signed-out' : member?.portableIdentityId || 'signed-out'; // CHANGE: a locked native session cannot inherit project membership.
      const cell = options.cell, // NEW
        modelRoot = graph?.getModel?.()?.getRoot?.() || graph || ui; // NEW
      let page = ui.currentPage; // NEW
      if (cell && ui.pages) { // NEW
        let ancestor = cell; // NEW
        while (ancestor?.parent) ancestor = ancestor.parent; // NEW
        page = ui.pages.find(candidate => candidate.root === ancestor) || page; // NEW
      } // NEW
      const pageId = options.pageId ?? page?.getId?.() ?? page?.id ?? page?.node?.getAttribute('id') ?? ''; // NEW
      const parent = graph?.getDefaultParent?.(), // NEW
        documentId = !graph || options.global ? '' : users?.getDiagramKey?.({ // NEW
          create: false // NEW
        }) || parent?.getAttribute?.('trellis_users_diagram_id') || parent?.getAttribute?.('trellis_history_id') || ''; // NEW
      if (modelRoot && !roots.has(modelRoot)) roots.set(modelRoot, 'root-' + ++sequence); // NEW
      return { // NEW
        actor, // NEW
        generation, // NEW
        sessionGeneration: session?.generation, // NEW
        ready, // NEW
        documentId: String(documentId), // NEW
        pageId: String(pageId), // NEW
        rootId: roots.get(modelRoot) // NEW
      }; // NEW
    } // NEW
    /** A bucket captures its owner; a mounted form cannot save as the next logged-in person. */ // NEW
    function bucket(feature, subjects = [], options = {}) { // NEW
      // NEW
      const owner = context(options); // NEW
      const complete = subjects.every(subject => subject != null && String(subject).trim()) && !!owner.documentId.trim() && !!owner.pageId.trim(); // NEW: incomplete subject identifiers are session-only too.
      const scope = options.global ? [owner.actor, feature] : [owner.actor, owner.actor === 'signed-out' || !complete ? owner.rootId : owner.documentId, owner.pageId, feature, ...subjects.map(String)]; // NEW
      const base = PREFIX + JSON.stringify(scope), // NEW
        cacheKey = base + ':' + owner.generation + ':' + owner.ready + ':' + !!options.windowLocal + ':' + (options.global ? '' : owner.rootId); // NEW
      if (buckets.has(cacheKey)) return buckets.get(cacheKey); // NEW
      const current = new Map(), // NEW
        initial = new Map(), // NEW
        failed = new Map(), // NEW
        persistent = owner.ready && owner.actor !== 'signed-out' && (options.global || complete); // NEW
      let warning = ''; // CHANGE: unresolved contexts remain session-local.
      if (options.windowLocal) { // NEW
        // NEW: an active window retains its opening snapshot, including fields it has not displayed yet.
        if (persistent) try { // NEW
          for (let i = 0; i < root.localStorage.length; i++) { // NEW
            const stored = root.localStorage.key(i); // NEW
            if (stored.startsWith(base + ':')) try { // NEW
              initial.set(JSON.parse(stored.slice(base.length + 1)), JSON.parse(root.localStorage.getItem(stored))); // NEW
            } catch (_) {} // NEW
          } // NEW
        } catch (_) {} // NEW
        for (const [stored, value] of memory) if (stored.startsWith(base + ':')) initial.set(JSON.parse(stored.slice(base.length + 1)), copy(value)); // NEW
      } // NEW
      function key(field) { // NEW
        return base + ':' + JSON.stringify(field); // NEW
      } // NEW
      function assertOwner() { // NEW
        // NEW
        const active = context(options); // NEW
        if (disposed || !owner.ready || !active.ready || owner.actor !== active.actor || owner.generation !== active.generation || !options.global && (owner.documentId !== active.documentId || owner.rootId !== active.rootId || owner.pageId !== active.pageId)) throw new Error('The active user or document changed. Reopen this view.'); // NEW
      } // NEW
      function read(field, fallback) { // NEW
        // NEW
        if (failed.has(field)) return copy(failed.get(field)); // NEW
        if (options.windowLocal && current.has(field)) return copy(current.get(field)); // NEW
        const storageKey = key(field); // NEW
        let value = fallback; // NEW
        if (options.windowLocal) value = initial.has(field) ? initial.get(field) : fallback; // NEW
        else if (memory.has(storageKey)) value = memory.get(storageKey); // NEW
        else if (persistent) try { // NEW
          const raw = root.localStorage.getItem(storageKey); // NEW
          if (raw !== null) value = JSON.parse(raw); // NEW
        } catch (error) { // NEW
          warning = 'Personal preferences could not be read: ' + error.message; // NEW
        } // NEW
        current.set(field, copy(value)); // NEW
        return copy(value); // NEW
      } // NEW
      function patch(values, { // NEW
        strict = false // NEW
      } = {}) { // NEW
        // NEW
        assertOwner(); // NEW
        const failures = []; // NEW
        let changed = false; // NEW
        for (const [field, value] of Object.entries(values)) { // NEW
          // NEW
          if (strict && JSON.stringify(read(field, undefined)) === JSON.stringify(value)) continue; // NEW: retry only unsaved fields within the failed section.
          let saved = true; // NEW
          try { // NEW
            if (persistent) root.localStorage.setItem(key(field), JSON.stringify(value)); // NEW
          } // NEW
          catch (error) { // NEW
            saved = false; // NEW
            failures.push(error); // NEW
            if (strict) continue; // NEW
          } // NEW: staged drafts do not become operational defaults after a failed write.
          current.set(field, copy(value)); // NEW
          memory.set(key(field), copy(value)); // NEW
          changed = true; // NEW
          if (!saved) failed.set(field, copy(value));else failed.delete(field); // NEW
        } // NEW
        warning = failures.length ? (strict ? 'Personal defaults could not be saved: ' : 'Personal changes apply in this window but could not be saved: ') + failures[0].message : ''; // NEW
        if (warning) ui.editor?.setStatus?.(warning); // NEW
        if (changed) publish({ // NEW
          changed: base // NEW
        }); // NEW
        if (strict && failures.length) throw new Error(warning); // NEW
        return !failures.length; // NEW
      } // NEW
      /** Delete only explicit overrides; a failed persistent delete retains its working cache. */ // CHANGE
      function remove(fields) { // CHANGE
        assertOwner(); // CHANGE
        const removed = [], failures = []; // CHANGE
        for (const field of fields) { // CHANGE
          try { if (persistent) root.localStorage.removeItem(key(field)); } catch (_) { failures.push(field); continue; } // CHANGE
          current.delete(field); initial.delete(field); failed.delete(field); memory.delete(key(field)); removed.push(field); // CHANGE
        } // CHANGE
        warning = failures.length ? 'Some personal preferences could not be discarded.' : ''; // CHANGE
        if (removed.length) publish({ changed: base }); // CHANGE
        return { removed, failed: failures }; // CHANGE
      } // CHANGE
      function fields() { // NEW
        const prefix = base + ':'; // NEW
        const found = new Set([...current.keys(), ...initial.keys()]); // NEW
        for (const field of failed.keys()) found.add(field); // NEW
        if (options.windowLocal) return [...found]; // NEW
        for (const storageKey of memory.keys()) if (storageKey.startsWith(prefix)) try { // NEW
          found.add(JSON.parse(storageKey.slice(prefix.length))); // NEW
        } catch (_) {} // NEW
        if (persistent) try { // NEW
          for (let i = 0; i < root.localStorage.length; i++) { // NEW
            const storageKey = root.localStorage.key(i); // NEW
            if (storageKey.startsWith(prefix)) try { // NEW
              found.add(JSON.parse(storageKey.slice(prefix.length))); // NEW
            } catch (_) {} // NEW
          } // NEW
        } catch (_) {} // NEW
        return [...found]; // NEW
      } // NEW
      function has(field) { // NEW
        if (failed.has(field) || memory.has(key(field)) || options.windowLocal && initial.has(field)) return true; // NEW
        if (persistent) try { // NEW
          return root.localStorage.getItem(key(field)) !== null; // NEW
        } catch (_) {} // NEW
        return false; // NEW
      } // NEW
      function invalidate(stored) { // NEW
        if (options.windowLocal) return; // NEW
        for (const field of failed.keys()) if (stored == null || key(field) === stored) failed.delete(field); // NEW
      } // NEW
      const api = { // NEW
        read, // NEW
        patch, // NEW
        remove, // CHANGE
        fields, // NEW
        has, // NEW
        invalidate, // NEW
        owner, // NEW
        key, // NEW
        assertOwner, // NEW
        get warning() { // NEW
          return warning; // NEW
        } // NEW
      }; // NEW
      buckets.set(cacheKey, api); // NEW
      return api; // NEW
    } // NEW
    function subscribe(listener) { // NEW
      subscriptions.add(listener); // NEW
      return () => subscriptions.delete(listener); // NEW
    } // NEW
    const receive = reason => { // NEW
      if (reason.reset) buckets.clear(); // NEW
      if ('storage' in reason) for (const bucket of buckets.values()) bucket.invalidate(reason.storage); // NEW
      if (!disposed) for (const listener of [...subscriptions]) listener(reason); // NEW
    }; // NEW
    listeners.add(receive); // NEW
    function dispose() { // NEW
      disposed = true; // NEW
      listeners.delete(receive); // NEW
      subscriptions.clear(); // NEW
      buckets.clear(); // NEW
    } // NEW
    const api = { // NEW
      context, // NEW
      bucket, // NEW
      subscribe, // NEW
      dispose // NEW
    }; // NEW
    controllers.set(ui, api); // NEW
    ui.editor?.graph?.addListener?.(root.mxEvent?.DESTROY || 'destroy', dispose); // NEW
    const graph = ui.editor?.graph, destroyPreferencesGraph = graph?.destroy; // CHANGE
    if (typeof destroyPreferencesGraph === 'function') graph.destroy = function () { dispose(); return destroyPreferencesGraph.apply(this, arguments); }; // CHANGE: native graph destruction does not emit mxWindow's event.
    bootstrap(); // NEW
    return api; // NEW
  } // NEW
  /** Drawing filters are queries; neither native visibility flags nor authored attributes are changed. */ // NEW
  function installGardenView(ui) { // NEW
    // NEW
    const graph = ui.editor.graph; // NEW
    if (graph.__trellisGardenView) return graph.__trellisGardenView; // NEW
    const prefs = install(ui), // NEW
      overrides = new Map(); // NEW
    let filter = () => false, // NEW
      scheduled = null, disposed = false; // CHANGE
    const isGarden = cell => cell?.getAttribute?.('garden_module') === '1' || cell?.getAttribute?.('trellis_garden_module') === '1'; // NEW
    function gardenFor(cell) { // NEW
      // NEW
      for (let node = cell; node; node = node.parent) { // NEW
        // NEW
        if (isGarden(node)) return node; // NEW
        const linked = node.getAttribute?.('trellis_garden_module_id') || node.getAttribute?.('roadmap_garden_module_id') || node.getAttribute?.('garden_module_id'); // NEW
        const garden = linked && graph.getModel().getCell(linked); // NEW
        if (isGarden(garden)) return garden; // NEW
      } // NEW
      return graph.__trellisTaskManager?.gardenForTask?.(cell) || null; // NEW
    } // NEW
    function getYear(garden) { // NEW
      if (!garden?.id) return new Date().getFullYear(); // NEW
      // NEW
      const value = Number(prefs.bucket('garden-view', [garden?.id || ''], { // NEW
        cell: garden, // NEW
        windowLocal: true // NEW
      }).read('year', new Date().getFullYear())); // NEW
      return Number.isInteger(value) && value > 1900 && value < 3000 ? value : new Date().getFullYear(); // NEW
    } // NEW
    function refresh() { // NEW
      if (disposed || scheduled != null) return; // CHANGE // NEW
      scheduled = root.setTimeout(() => { // NEW
        scheduled = null; // NEW
        if (!disposed) graph.refresh(); // CHANGE
      }, 0); // NEW
    } // NEW
    function setYear(garden, year) { // NEW
      // NEW
      if (!garden?.id || !Number.isInteger(year) || year <= 1900 || year >= 3000) return; // NEW
      if (graph.getModel().getCell(garden.id)!==garden) return; // NEW: a retired toolbar cannot change a different page's reopening default.
      prefs.bucket('garden-view', [garden.id], { // NEW
        cell: garden, // NEW
        windowLocal: true // NEW
      }).patch({ // NEW
        year // NEW
      }); // NEW
      refresh(); // NEW
    } // NEW
    function isYearHidden(cell) { // NEW
      // NEW
      const garden = gardenFor(cell), // NEW
        year = overrides.get(cell) ?? (garden ? getYear(garden) : null); // NEW
      return year !== null && filter(cell, year); // NEW
    } // NEW
    const visible = graph.isCellVisible; // NEW
    graph.isCellVisible = function (cell) { // NEW
      return visible.apply(this, arguments) && !isYearHidden(cell); // NEW
    }; // NEW
    const exportVariables = graph.getExportVariables; // NEW
    graph.getExportVariables = function () { // NEW
      return { // NEW
        ...(exportVariables?.apply(this, arguments) || {}), // NEW
        __trellisYearProjection: { // NEW
          [prefs.context().pageId]: Object.values(graph.model.cells || {}).filter(isYearHidden).map(cell => String(cell.id)) // NEW
        } // NEW
      }; // NEW
    }; // NEW
    const api = { // NEW
      getYear, // NEW
      setYear, // NEW
      gardenFor, // NEW
      isYearHidden, // NEW
      setFilter(value) { // NEW
        filter = value; // NEW
        refresh(); // NEW
      }, // NEW
      override(cell, year) { // NEW
        if (year == null) overrides.delete(cell);else overrides.set(cell, year); // NEW
        refresh(); // NEW
      } // NEW
    }; // NEW
    graph.__trellisGardenView = api; // NEW
    const unsubscribeGardenView = prefs.subscribe(reason => { // NEW
      if (reason.identity) overrides.clear(); // NEW
      if (reason.identity || reason.changed?.includes('"garden-view"')) refresh(); // NEW
    }); // CHANGE: unrelated personal controls do not trigger diagram reflow.
    function disposeGardenView() { // CHANGE
      if (disposed) return; disposed = true; unsubscribeGardenView(); // CHANGE
      if (scheduled != null) root.clearTimeout(scheduled); overrides.clear(); // CHANGE
    } // CHANGE
    graph.addListener?.(root.mxEvent?.DESTROY || 'destroy', disposeGardenView); // CHANGE: retain explicit legacy teardown callers.
    const destroyGardenViewGraph = graph.destroy; // CHANGE
    if (typeof destroyGardenViewGraph === 'function') graph.destroy = function () { disposeGardenView(); return destroyGardenViewGraph.apply(this, arguments); }; // CHANGE
    return api; // NEW
  } // NEW
  /** Display conversions share one preference; canonical dimensions always remain centimeters. */ // NEW
  function units(ui) { // NEW
    return install(ui).bucket('display', [], { // NEW
      global: true // NEW
    }).read('units', 'metric') === 'imperial' ? 'imperial' : 'metric'; // NEW
  } // NEW
  function gardenDefaults(ui, garden) { // NEW
    // NEW
    const imperial = units(ui) === 'imperial', // NEW
      bucket = install(ui).bucket('garden-creation', [String(garden?.id || '')], { // NEW
        cell: garden // NEW
      }); // NEW
    const values = { // NEW
      default_bed_width_cm: imperial ? 121.92 : 100, // NEW
      default_bed_length_cm: imperial ? 243.84 : 200 // NEW
    }; // NEW
    ['small', 'medium', 'large'].forEach((name, index) => { // NEW
      values['default_path_' + name + '_width_cm'] = (imperial ? [45.72, 76.2, 121.92] : [45, 75, 100])[index]; // NEW
      values['default_path_' + name + '_enabled'] = '1'; // NEW
    }); // NEW
    for (const key of Object.keys(values)) values[key] = bucket.read(key, values[key]); // NEW
    return values; // NEW
  } // NEW
  /** Inherited editor settings are split by field, with plugin policy retained on the installation. */ // NEW
  function editorRead(defaults = {}) { // NEW
    // NEW
    const bucket = install().bucket('editor', [], { // NEW
        global: true // NEW
      }), // NEW
      values = { // NEW
        ...defaults // NEW
      }; // NEW
    let device = {}; // NEW
    try { // NEW
      device = JSON.parse(root.localStorage.getItem('.drawio-config') || '{}'); // NEW
    } catch (_) {/* Corrupt installation configuration uses shipped plugin defaults. */} // NEW
    const fields = new Set([...Object.keys(defaults), ...editorFields]); // NEW
    const prefix = bucket.key('').slice(0, -2); // NEW
    try { // NEW
      for (let i = 0; i < root.localStorage.length; i++) { // NEW
        const key = root.localStorage.key(i); // NEW
        if (key.startsWith(prefix)) fields.add(JSON.parse(key.slice(prefix.length))); // NEW
      } // NEW
    } catch (_) {} // NEW
    let hasSavedSettings = false; // NEW
    for (const field of fields) if (field !== 'plugins' && (editorPolicy[field] || Object.prototype.hasOwnProperty.call(defaults, field))) { // CHANGE
      const saved = bucket.read(field, undefined); if (saved !== undefined && !['isNew', 'openCounter'].includes(field)) hasSavedSettings = true; // NEW
      values[field] = editorPolicy[field] === 'shell' ? (field === 'ui' ? root.urlParams?.ui || '' : '') : editorPolicy[field] ? (saved == null ? copy(defaults[field]) : saved) : copy(defaults[field]); // CHANGE
    } // NEW
    if (hasSavedSettings) values.isNew = false; // NEW: inherited startup must not recreate first-run libraries/layout for an existing personal configuration.
    values.plugins = Array.isArray(device.plugins) ? device.plugins : defaults.plugins; // NEW
    values.ui = root.urlParams?.ui || ''; values.language = ''; // CHANGE: Init retains its existing operator/system-language fallback.
    values.isRulerOn = false; // CHANGE: retired ruler preferences remain stored but cannot restore a hidden drawing aid.
    return values; // CHANGE
  } // NEW
  const editorFields = ['language', 'ui', 'darkMode', 'highContrast', 'sketchMode', 'formatWidth', 'compactMode', 'pages', 'pagesVisible', 'sidebarTitles', 'search', 'isRulerOn', 'gridColor', 'darkGridColor', 'enableAnimations', 'recentColors', 'customFonts', 'libraries', 'customLibraries', 'createTarget', 'resizeImages', 'defaultEdgeLength', 'unit', 'pageFormat', 'showStartScreen', 'autosave', 'autosaveDelay', 'draftSaveDelay', 'openCounter']; // NEW
  function editorSave(values, previous = {}, expected) { // NEW
    // NEW
    if (applicationDepth) return; // NEW: synchronous restoration must never persist automatically.
    const active = install().context(); // NEW
    if (expected && (active.actor !== expected.actor || active.generation !== expected.generation)) throw new Error('The active user changed. Reopen editor preferences.'); // NEW
    const patch = {}; // NEW
    for (const [field, value] of Object.entries(values)) if (field !== 'isRulerOn' && editorPolicy[field] && !['shell', 'metadata'].includes(editorPolicy[field]) && JSON.stringify(value) !== JSON.stringify(previous[field])) patch[field] = value; // CHANGE: retiring a presentation control does not overwrite its historical preference.
    if (Object.keys(patch).length) install().bucket('editor', [], { // NEW
      global: true // NEW
    }).patch(patch); // NEW
    if (JSON.stringify(values.plugins) !== JSON.stringify(previous.plugins)) { // NEW
      let device = {}; // NEW
      try { // NEW
        device = JSON.parse(root.localStorage.getItem('.drawio-config') || '{}'); // NEW
      } catch (_) {} // NEW
      device.plugins = values.plugins; // NEW
      root.localStorage.setItem('.drawio-config', JSON.stringify(device)); // NEW
    } // NEW
  } // NEW
  /** Reset only local preferences for the authenticated person; recovery and portable metadata have separate stores. */ // NEW
  function resetCurrent(expected) { // NEW
    // NEW
    const active = install().context(); // NEW
    if (expected && (active.actor !== expected.actor || active.generation !== expected.generation)) throw new Error('The active user changed. Reopen preferences.'); // NEW
    const actor = active.actor, // NEW
      prefix = PREFIX + '[' + JSON.stringify(actor) + ',', // NEW
      keys = []; // CHANGE
    for (let i = 0; i < root.localStorage.length; i++) { // NEW
      const key = root.localStorage.key(i); // NEW
      if (key?.startsWith(prefix)) keys.push(key); // NEW
    } // CHANGE
    for (const key of keys) { // NEW
      root.localStorage.removeItem(key); // NEW
      memory.delete(key); // NEW
    } // NEW
    publish({ reset: true }); // CHANGE: resetting preferences is not an identity transition and must not cancel unfinished work.
  } // NEW
  function pathKey(name, expected) { // NEW
    const prefs = install(), // NEW
      active = prefs.context(); // NEW
    if (!active.ready || active.actor === 'signed-out') throw new Error('Log in to use your personal file history and directories.'); // NEW
    if (expected && (expected.actor !== active.actor || expected.generation !== active.generation)) throw new Error('The active user changed. Reopen the native picker.'); // NEW
    return prefs.bucket('native-paths', [], { // NEW
      global: true // NEW
    }).key(name); // NEW
  } // NEW
  /** Classify every inherited field explicitly; unknown personal values stay stored but inactive. */ // NEW
  const editorPolicy = Object.freeze({ // NEW
    language: 'shell', ui: 'shell', plugins: 'installation', version: 'metadata', configVersion: 'metadata', isNew: 'metadata', openCounter: 'metadata', // NEW
    darkMode: 'live', highContrast: 'live', formatWidth: 'live', compactMode: 'live', pages: 'live', pagesVisible: 'live', sidebarTitles: 'live', search: 'live', isRulerOn: 'live', gridColor: 'live', darkGridColor: 'live', enableAnimations: 'live', recentColors: 'live', customFonts: 'resource', libraries: 'live', customLibraries: 'resource', createTarget: 'live', // NEW
    sketchMode: 'future', resizeImages: 'future', defaultEdgeLength: 'future', unit: 'future', pageFormat: 'future', showStartScreen: 'startup', autosave: 'operational', autosaveDelay: 'operational', draftSaveDelay: 'operational' // NEW
  }); // NEW
  const editorApplications = new WeakMap(), applicationStack = []; let applicationDepth = 0; // NEW
  const valueKey = value => JSON.stringify(value); // NEW
  const editorOwner = () => { const owner = install().context(); return JSON.stringify([owner.actor, owner.generation, owner.ready]); }; // NEW
  /** Restoration is synchronous and owner-scoped; never hold a persistence guard across an await. */ // NEW
  function withEditorApplication(ui, current, operation) { // NEW
    if (!current()) return; applicationDepth++; applicationStack.push(ui); // NEW
    try { return operation(); } finally { applicationStack.pop(); applicationDepth--; } // NEW
  } // NEW
  const editorLabels = Object.freeze({ // CHANGE
    darkMode: 'Night mode', highContrast: 'High contrast', formatWidth: 'Formatting panel width', compactMode: 'Compact layout', pages: 'Page tabs', pagesVisible: 'Page visibility', sidebarTitles: 'Sidebar titles', search: 'Shape search', isRulerOn: 'Rulers', gridColor: 'Grid color', darkGridColor: 'Dark grid color', enableAnimations: 'Animations', recentColors: 'Recent colors', customFonts: 'Custom fonts', libraries: 'Shape libraries', customLibraries: 'Custom libraries', createTarget: 'Connection targets', sketchMode: 'Sketch mode', resizeImages: 'Image resizing', defaultEdgeLength: 'Default connector length', unit: 'Drawing units', pageFormat: 'Page format', showStartScreen: 'Start screen', autosave: 'Autosave', autosaveDelay: 'Autosave delay', draftSaveDelay: 'Draft save delay', devicePreferences: 'Device preferences', preferences: 'Editor preferences' // CHANGE
  }); // CHANGE
  /** Describe failures without exposing exception text, resource addresses, or personal values. */ // CHANGE
  function editorPreferenceStatus(ui) { // CHANGE
    const state = editorApplications.get(ui), failed = state ? [...state.failed.keys()] : []; // CHANGE
    const issues = failed.map(field => { // CHANGE
      const invalid = state.invalid?.has(field), discardable = invalid && state.invalidSaved?.has(field) || false; // CHANGE
      const kind = invalid ? 'invalid' : field === 'devicePreferences' ? 'device' : field === 'preferences' && state.failed.get(field) === 'defaults-unavailable' ? 'defaults' : editorPolicy[field] === 'resource' ? 'resource' : 'application'; // CHANGE
      const message = invalid ? (discardable ? 'The saved value is invalid. A working value or default remains active.' : 'The application configuration or defaults supply an invalid value. Change that configuration.') : kind === 'resource' ? 'This resource is unavailable. Retry when it becomes available; the saved choice is retained.' : kind === 'device' ? 'Device preferences could not be read. Defaults remain active; Retry tries again.' : kind === 'defaults' ? 'Application defaults could not be read. Retry tries again.' : 'This preference could not be applied. A working value or default remains active; Retry tries again.'; // CHANGE
      return { field, label: editorLabels[field] || field, kind, message, discardable }; // CHANGE
    }); // CHANGE
    return { applied: state ? [...state.applied.keys()] : [], pending: state ? [...state.pending] : [], failed, issues }; // CHANGE
  } // CHANGE
  /** Share one accessible presentation and identical recovery behavior between the header and Settings. */ // CHANGE
  function createEditorPreferenceStatus(ui, host) { // CHANGE
    const document = host.ownerDocument, summary = document.createElement('p'), list = document.createElement('ul'), explanation = document.createElement('p'), actions = document.createElement('div'), feedback = document.createElement('p'); // CHANGE
    let expectedOwner, ownerKey; host.classList.add('trellis-preference-status'); summary.setAttribute('role', 'status'); feedback.setAttribute('role', 'status'); actions.className = 'trellis-preference-actions'; // CHANGE
    const retry = document.createElement('button'), discard = document.createElement('button'); // CHANGE
    for (const [control, label] of [[retry, 'Retry preferences'], [discard, 'Discard invalid preferences']]) { control.type = 'button'; control.textContent = label; } // CHANGE
    root.Trellis?.ui?.applyButtonStyle?.(retry, 'open'); root.Trellis?.ui?.applyButtonStyle?.(discard, 'danger'); // CHANGE: keep individual construction sites auditable.
    retry.addEventListener('click', () => { feedback.textContent = ''; if (ownerKey !== editorOwner()) return; applyEditorPreferences(ui, null, { retry: true }); }); // CHANGE
    discard.addEventListener('click', () => { // CHANGE
      try { const result = discardInvalidEditorPreferences(ui, expectedOwner); feedback.textContent = result.failed.length ? 'Some invalid preferences could not be discarded. Their saved choices are retained; try Discard again.' : 'Invalid preferences discarded. Defaults are active or waiting for the current interaction to finish.'; feedback.hidden = false; } catch (_) { feedback.textContent = ownerKey !== editorOwner() ? 'The active user changed. Reopen preferences.' : 'Invalid preferences could not be discarded. Reopen preferences and try again.'; feedback.hidden = false; } // CHANGE
    }); // CHANGE
    discard.title = 'Discard only invalid saved preferences for the current owner and apply defaults; valid saved choices remain.'; actions.append(retry, discard); host.append(summary, list, explanation, actions, feedback); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    return { render(status) { // CHANGE
      const nextOwner = editorOwner(); if (ownerKey !== nextOwner) feedback.textContent = ''; ownerKey = nextOwner; expectedOwner = install().context(); // CHANGE
      summary.textContent = status.failed.length ? 'Some personal preferences could not be applied.' : status.pending.length ? 'Some preferences are waiting for the current interaction or optional resources.' : ''; // CHANGE
      list.replaceChildren(...status.issues.map(issue => { const item = document.createElement('li'); item.textContent = issue.label + ': ' + issue.message; return item; })); // CHANGE
      const invalid = status.issues.some(issue => issue.discardable); explanation.textContent = invalid ? 'Retry preserves saved choices. Discard removes all invalid personal overrides on this device and restores their defaults immediately. Settings Cancel does not undo this.' : ''; // CHANGE
      summary.hidden = !summary.textContent; list.hidden = !status.issues.length; explanation.hidden = !invalid; retry.hidden = !status.failed.length; discard.hidden = !invalid; feedback.hidden = !feedback.textContent; actions.hidden = !status.failed.length; // CHANGE
    } }; // CHANGE
  } // CHANGE
  function mountEditorPreferenceStatus(ui, host) { // CHANGE
    const panel = createEditorPreferenceStatus(ui, host); return subscribeEditorPreferences(ui, status => panel.render(status)); // CHANGE
  } // CHANGE
  /** The warning owns a header row, never the native save-status contents or healthy placeholder text. */ // CHANGE
  function publishEditorStatus(ui, state) { // CHANGE
    const status = editorPreferenceStatus(ui), key = valueKey([state.owner, status]); let created = false; // CHANGE
    const host = ui.menubarContainer || ui.footerContainer || ui.statusContainer?.parentNode; // CHANGE
    if (status.failed.length && host?.appendChild && root.document) { // CHANGE
      if (!state.notice) { state.notice = root.document.createElement('section'); state.notice.dataset.personalPreferenceWarning = 'true'; state.notice.setAttribute('aria-label', 'Personal preference problems'); state.noticePanel = createEditorPreferenceStatus(ui, state.notice); created = true; } // CHANGE
      if (state.notice.parentNode !== host) host.appendChild(state.notice); // CHANGE
    } else if (state.notice) { // CHANGE
      const focused = state.notice.contains(root.document?.activeElement); state.notice.remove(); state.notice = state.noticePanel = null; if (focused) ui.diagramContainer?.focus?.({ preventScroll: true }); // CHANGE
    } // CHANGE
    if (created || state.statusKey !== key) state.noticePanel?.render(status); // CHANGE: a header that mounted late still needs its initial contents.
    if (state.statusKey === key) return; state.statusKey = key; // CHANGE
    for (const listener of state.listeners) { try { listener(status); } catch (_) {} } // CHANGE
  } // CHANGE
  function subscribeEditorPreferences(ui, listener) { const state = editorApplication(ui); state.listeners.add(listener); listener(editorPreferenceStatus(ui)); return () => state.listeners.delete(listener); } // NEW
  function cancelEditorJobs(state) { for (const job of state.jobs.values()) job.cancel?.(); state.jobs.clear(); } // NEW
  /** One coordinator owns subscriptions and optional resources for the lifetime of this editor. */ // NEW
  function editorApplication(ui) { // NEW
    if (editorApplications.has(ui)) return editorApplications.get(ui); // NEW
    const state = { owner: null, applied: new Map(), failed: new Map(), pending: new Set(), jobs: new Map(), fonts: new Map(), libraries: new Set(), listeners: new Set(), desired: {}, disposed: false }; editorApplications.set(ui, state); // NEW
    const schedule = () => { if (state.scheduled || state.disposed) return; state.scheduled = true; Promise.resolve().then(() => { state.scheduled = false; if (!state.disposed) applyEditorPreferences(ui); }); }; state.schedule = schedule; // NEW
    const unsubscribe = install(ui).subscribe(reason => { if (reason.identity || reason.reset || reason.profile || 'storage' in reason || reason.changed?.includes('"editor"')) schedule(); }); // NEW
    const afterFile = () => { for (const [field, policy] of Object.entries(editorPolicy)) if (policy === 'operational') state.applied.delete(field); schedule(); }; ui.editor?.addListener?.('fileLoaded', afterFile); // NEW
    const idle = () => { if (state.pending.size) schedule(); }; // NEW
    const preserveInteraction = () => { state.layoutRevision = (state.layoutRevision || 0) + 1; }; for (const event of ['pointerdown', 'wheel', 'keydown']) ui.diagramContainer?.addEventListener?.(event, preserveInteraction); // NEW // NEW
    for (const event of ['pointerup', 'keyup', 'focusout']) root.addEventListener?.(event, idle); // NEW
    function disposeEditorPreferences() { // CHANGE
      if (state.disposed) return; // CHANGE
 state.disposed = true; root.cancelAnimationFrame?.(state.layoutFrame); for (const event of ['pointerdown', 'wheel', 'keydown']) ui.diagramContainer?.removeEventListener?.(event, preserveInteraction); unsubscribe(); cancelEditorJobs(state); root.clearTimeout?.(state.idleTimer); for (const event of ['pointerup', 'keyup', 'focusout']) root.removeEventListener?.(event, idle); for (const font of state.fonts.values()) font?.remove(); ui.editor?.removeListener?.(afterFile); state.notice?.remove(); state.listeners.clear(); editorApplications.delete(ui);  // CHANGE
    } // CHANGE
    ui.editor?.graph?.addListener?.(root.mxEvent?.DESTROY || 'destroy', disposeEditorPreferences); // CHANGE
    const graph = ui.editor?.graph, destroyEditorPreferencesGraph = graph?.destroy; // CHANGE
    if (typeof destroyEditorPreferencesGraph === 'function') graph.destroy = function () { disposeEditorPreferences(); return destroyEditorPreferencesGraph.apply(this, arguments); }; // CHANGE
    return state; // NEW
  } // NEW
  function editorBusy(ui, field) { // NEW
    const graph = ui.editor.graph, active = root.document?.activeElement; // NEW
    return !!(graph.isMouseDown || graph.isEditing?.() || (field === 'customLibraries' && active && ui.sidebar?.container?.contains(active) && active.matches?.('input,textarea,[contenteditable=true]'))); // NEW
  } // NEW
  const booleanEditorFields = new Set(['highContrast', 'compactMode', 'pages', 'pagesVisible', 'sidebarTitles', 'search', 'isRulerOn', 'enableAnimations', 'createTarget', 'autosave', 'sketchMode', 'showStartScreen']); // CHANGE
  const numericEditorFields = new Set(['formatWidth', 'autosaveDelay', 'draftSaveDelay', 'defaultEdgeLength']); // CHANGE
  const arrayEditorFields = new Set(['recentColors', 'customFonts', 'customLibraries']); // CHANGE
  /** Validate stored and effective values alike so operator configuration cannot discard a valid override. */ // CHANGE
  function normalizeEditorField(field, value) { // CHANGE
    if (booleanEditorFields.has(field) && value != null) { if (![true, false, 0, 1, '0', '1'].includes(value)) throw new Error('Invalid toggle.'); return value === true || value === 1 || value === '1'; } // CHANGE
    if (numericEditorFields.has(field) && value != null) { const number = Number(value); if (!Number.isFinite(number) || number < 0) throw new Error('Invalid number.'); return number; } // CHANGE
    if (arrayEditorFields.has(field) && !Array.isArray(value)) throw new Error('Invalid list.'); // CHANGE
    if (field === 'customLibraries') return value.map(id => { if (typeof id !== 'string') throw new Error('Invalid library.'); return encodeURIComponent(decodeURIComponent(id)); }); // CHANGE
    return value; // CHANGE
  } // CHANGE
  function effectiveEditorPreferences() { // NEW
    let inherited = {}, defaultsFailed = false; try { inherited = root.mxSettings?.getDefaults?.() || {}; } catch (_) { defaultsFailed = true; } // NEW: a broken optional defaults provider must still clear the previous owner's presentation.
    const defaults = { darkMode: 'auto', highContrast: false, formatWidth: 240, compactMode: false, pages: true, pagesVisible: true, sidebarTitles: false, search: true, isRulerOn: false, enableAnimations: true, recentColors: [], customFonts: [], customLibraries: [], createTarget: false, autosave: true, autosaveDelay: 1500, draftSaveDelay: 5, defaultEdgeLength: root.Editor?.config?.defaultEdgeLength ?? 80, sketchMode: false, ...inherited }; // NEW
    const values = editorRead(defaults), invalid = new Set(), invalidSaved = new Set(), bucket = install().bucket('editor', [], { global: true }); // CHANGE
    values.darkMode = root.Trellis?.ui?.dialogTheme?.getNightMode() ?? (install().bucket('appearance', [], { global: true }).read('night', false) === true); // NEW: restore and report the authoritative workspace choice rather than a stale legacy editor value.
    for (const field of ['defaultEdgeLength', 'autosaveDelay', 'enableAnimations', 'sidebarTitles']) if (root.Editor?.config?.[field] != null) values[field] = defaults[field] = copy(root.Editor.config[field]); // NEW: explicit installation/operator configuration keeps precedence. // NEW
    for (const field of [...booleanEditorFields, ...numericEditorFields, ...arrayEditorFields]) { // CHANGE
      const saved = bucket.read(field, undefined); if (saved != null) try { normalizeEditorField(field, saved); } catch (_) { invalidSaved.add(field); } // CHANGE
      try { values[field] = normalizeEditorField(field, values[field]); } catch (_) { invalid.add(field); values[field] = arrayEditorFields.has(field) ? defaults[field] || [] : defaults[field]; } // CHANGE
    } // CHANGE
    try { values.customLibraries = [...new Set(normalizeEditorField('customLibraries', [...values.customLibraries, ...(root.urlParams?.clibs || '').split(';').filter(Boolean)]))]; } catch (_) { invalid.add('customLibraries'); values.customLibraries = []; } // CHANGE
    return { values, invalid, invalidSaved, defaults, defaultsFailed }; // CHANGE
  } // NEW
  /** Explicitly discard the current owner's invalid overrides, preserving unavailable resources and valid choices. */ // CHANGE
  function discardInvalidEditorPreferences(ui, expectedOwner) { // CHANGE
    const active = install().context(); // CHANGE
    if (!expectedOwner?.ready || !active.ready || active.actor !== expectedOwner.actor || active.generation !== expectedOwner.generation) throw new Error('The active user changed. Reopen preferences.'); // CHANGE
    const state = editorApplications.get(ui); if (!state || state.disposed) throw new Error('This editor has closed. Reopen preferences.'); // CHANGE
    const { invalid, invalidSaved } = effectiveEditorPreferences(), fields = [...invalid].filter(field => invalidSaved.has(field)); // CHANGE
    const result = install().bucket('editor', [], { global: true }).remove(fields); // CHANGE
    for (const field of result.removed) { state.failed.delete(field); state.applied.delete(field); state.pending.delete(field); } // CHANGE
    applyEditorPreferences(ui); return { discarded: result.removed, failed: result.failed }; // CHANGE
  } // CHANGE
  /** Apply one inherited setter without saving, closing input, or touching the graph model. */ // NEW
  function applyEditorValue(ui, field, value) { // NEW
    const graph = ui.editor.graph; // NEW
    switch (field) { // NEW
      case 'darkMode': ui.setDarkMode?.(root.Trellis?.ui?.dialogTheme?.getNightMode() ?? (install().bucket('appearance', [], { global: true }).read('night', false) === true)); break; // CHANGE: Trellis Night mode owns the whole workspace; legacy editor/OS preferences cannot override it.
      case 'highContrast': ui.setHighContrast?.(value); break; // NEW
      case 'compactMode': ui.setCompactMode?.(value, false, 0, true); break; // NEW
      case 'formatWidth': if (ui.__trellisRightSidebar) ui.__trellisRightSidebar.applyFormatWidth(value); else { ui.formatWidth = value; ui.refresh?.(); } break; // CHANGE: docked tabs own width and visibility restoration.
      case 'pages': ui.setTabContainerVisible?.(value, false); break; // NEW
      case 'pagesVisible': ui.setPagesVisible?.(value); break; // NEW
      case 'sidebarTitles': ui.setSidebarTitles?.(value, false); break; // NEW
      case 'search': ui.sidebar?.showPalette?.('search', value); break; // NEW
      case 'isRulerOn': if (ui.setRulerVisible && ui.isRulerVisible?.()) ui.setRulerVisible(false); break; // CHANGE: rulers are no longer part of the Trellis canvas.
      case 'libraries': ui.sidebar?.showEntries?.(value); break; // NEW
      case 'gridColor': case 'darkGridColor': graph.view[field === 'gridColor' ? 'defaultGridColor' : 'defaultDarkGridColor'] = value; graph.view.gridColor = 'light-dark(' + graph.view.defaultGridColor + ', ' + graph.view.defaultDarkGridColor + ')'; ui.refresh?.(); break; // NEW
      case 'recentColors': if (root.ColorDialog) root.ColorDialog.recentColors = copy(value); break; // NEW
      case 'createTarget': graph.connectionHandler?.setCreateTarget?.(value); break; // NEW
      case 'enableAnimations': if (root.Editor) root.Editor.enableAnimations = value; graph.enableFlowAnimation = value; break; // NEW
      case 'autosave': if (!ui.getCurrentFile?.()?.__trellisDisableDrafts && !ui.getCurrentFile?.()?.__trellisDraftPolicyPending) ui.editor.autosave = value; break; // NEW
      case 'autosaveDelay': { const file = ui.getCurrentFile?.(); if (file && !file.__trellisDisableDrafts && !file.__trellisDraftPolicyPending) file.autosaveDelay = value; break; } // CHANGE: only subsequent scheduling reads this value; in-flight writes are untouched.
      case 'draftSaveDelay': if (root.EditorUi) { root.EditorUi.draftSaveDelay = value * 1000; root.EditorUi.enableDrafts = value > 0; } break; // NEW: inherited settings store seconds.
      case 'sketchMode': ui.doSetSketchMode?.(value); break; // NEW: inherited default styles affect future insertions, not existing cell values.
      case 'defaultEdgeLength': graph.defaultEdgeLength = value; break; // NEW
    } // NEW
  } // NEW
  /** Native resize observers can finish after CSS layout; restore only this owner's untouched camera. */ // NEW
  function restoreEditorViewport(ui, state, current, snapshot, revision) { // NEW
    if (!current() || state.layoutRevision !== revision || editorBusy(ui, 'formatWidth')) return; // NEW
    const graph = ui.editor.graph, view = graph.view, getPadding = graph.getPagePadding, translating = graph.autoTranslate; // NEW
    try { // NEW
      if (snapshot.padding) graph.getPagePadding = () => snapshot.padding; graph.autoTranslate = true; // NEW
      if (view?.translate && (view.scale !== snapshot.scale || view.translate.x !== snapshot.x || view.translate.y !== snapshot.y)) view.scaleAndTranslate?.(snapshot.scale, snapshot.x, snapshot.y); // NEW
      if (snapshot.container) { snapshot.container.scrollLeft = snapshot.left; snapshot.container.scrollTop = snapshot.top; } // NEW
    } finally { graph.getPagePadding = getPadding; graph.autoTranslate = translating; } // NEW
  } // NEW
  /** Batch presentation changes at the existing canvas origin, without graph edits or Undo transactions. */ // NEW
  function applyEditorFields(ui, state, fields, current) { // NEW
    if (!fields.length || !current()) return; // NEW
    const graph = ui.editor.graph, settings = root.mxSettings, container = ui.diagramContainer || graph.container; // NEW
    const scroll = container ? [container.scrollLeft, container.scrollTop] : null, refresh = ui.refresh; const revision = state.layoutRevision = (state.layoutRevision || 0) + 1; // CHANGE
    const getPadding = graph.getPagePadding, padding = getPadding?.call(graph), pageSize = graph.getPageSize?.(); // CHANGE
    if (padding && pageSize && graph.view?.translate) { padding.x = graph.view.translate.x + (graph.view.x0 || 0) * pageSize.width; padding.y = graph.view.translate.y + (graph.view.y0 || 0) * pageSize.height; } // NEW: anchor the actual camera, including a previous live layout's retained origin.
    const camera = { padding, container, left: scroll?.[0], top: scroll?.[1], scale: graph.view?.scale, x: graph.view?.translate?.x, y: graph.view?.translate?.y }, previousValues = new Map(state.applied), layoutFields = new Set(); let needsRefresh = false, applyingField; // CHANGE
    // Native page padding depends on panel height; retain the current origin during this synchronous layout. // NEW
    if (padding) graph.getPagePadding = () => padding; if (refresh) ui.refresh = () => { needsRefresh = true; if (applyingField) layoutFields.add(applyingField); }; // NEW
    try { withEditorApplication(ui, current, () => { // NEW
      for (const field of fields) { // NEW
        const value = state.desired[field]; applyingField = field; // CHANGE
        try { // NEW
          applyEditorValue(ui, field, value); // NEW
          if (settings?.settings) settings.settings[field] = copy(value); // NEW
          state.applied.set(field, valueKey(value)); state.failed.delete(field); state.pending.delete(field); // NEW
        } catch (_) { // NEW
          const previous = state.applied.get(field), fallback = previous === undefined ? state.defaults[field] : JSON.parse(previous); // NEW
          try { if (fallback !== undefined) applyEditorValue(ui, field, fallback); } catch (_) {} // NEW
          state.failed.set(field, valueKey(value)); state.pending.delete(field); // NEW
        } // NEW
      } // NEW
      applyingField = null; // NEW
      if (needsRefresh && current()) { // NEW
        try { refresh?.call(ui, true); } catch (_) { // CHANGE: roll back only layout-dependent fields; unrelated successful preferences remain applied.
          for (const field of layoutFields) { const previous = previousValues.get(field), fallback = previous === undefined ? state.defaults[field] : JSON.parse(previous); try { if (fallback !== undefined) applyEditorValue(ui, field, fallback); } catch (_) {} if (previous === undefined) state.applied.delete(field); else state.applied.set(field, previous); state.failed.set(field, valueKey(state.desired[field])); } // NEW
        } // NEW
      } // NEW
    }); } finally { // NEW
      if (refresh) ui.refresh = refresh; if (padding) graph.getPagePadding = getPadding; // NEW
      if (scroll) { container.scrollLeft = scroll[0]; container.scrollTop = scroll[1]; } // NEW
    } // NEW
    if (needsRefresh && root.requestAnimationFrame) { // NEW
      root.cancelAnimationFrame?.(state.layoutFrame); state.layoutFrame = root.requestAnimationFrame(() => { if (!current() || state.layoutRevision !== revision) return; state.layoutFrame = root.requestAnimationFrame(() => { try { restoreEditorViewport(ui, state, current, camera, revision); } catch (_) { if (current()) { for (const field of fields) { state.applied.delete(field); state.failed.set(field, valueKey(state.desired[field])); } publishEditorStatus(ui, state); } } }); }); // NEW
    } // NEW
  } // NEW
  /** Load one personal font with inherited URL handling, without replacing document-owned font registrations. */ // NEW
  function loadPersonalFont(font, current, job) { // NEW
    if (!font || typeof font.name !== 'string') return Promise.reject(new Error('Invalid personal font.')); // NEW
    if (!font.url || ['arial', 'helvetica', 'sans-serif'].includes(font.name.toLowerCase())) return Promise.resolve(null); // NEW
    if (!root.Graph?.createFontElement || !root.document?.head) return Promise.reject(new Error('Font loading unavailable.')); // NEW
    return new Promise((resolve, reject) => { // NEW
      const node = root.Graph.createFontElement(font.name, font.url); let settled = false; // NEW
      const finish = failure => { if (settled) return; settled = true; root.clearTimeout(timer); node.onload = node.onerror = null; if (!current() || failure) { node.remove(); reject(new Error('Personal font unavailable.')); } else resolve(node); }; // NEW
      const timer = root.setTimeout(() => finish(true), 10000); job.cleanups.push(() => finish(true)); node.onerror = () => finish(true); node.onload = () => finish(false); // NEW
      if (!current()) return finish(true); root.document.head.appendChild(node); // NEW
      if (node.nodeName.toLowerCase() !== 'link') { if (root.document.fonts?.load) root.document.fonts.load('12px "' + font.name.replace(/"/g, '') + '"').then(() => finish(false), () => finish(true)); else finish(false); } // NEW
    }); // NEW
  } // NEW
  /** Detach owned palettes and cached file references without deleting their backing storage. */ // NEW
  function removePersonalLibrary(ui, id) { // NEW
    ui.removeLibrarySidebar?.(id); if (ui.loadedLibraries) delete ui.loadedLibraries[id]; // NEW
    if (ui.openLibraries) ui.openLibraries = ui.openLibraries.filter(library => library.file?.getHash?.() !== id); // NEW
    if (ui.scratchpad?.getHash?.() === id) ui.scratchpad = null; // NEW
  } // NEW
  /** Reorder existing palette nodes according to the configured IDs as independent loads finish. */ // NEW
  function orderPersonalLibraries(ui, ids) { // NEW
    const nodes = ids.flatMap(id => ui.sidebar?.palettes?.[id] || []).filter(node => node?.parentNode); // NEW
    if (!nodes.length) return; const parent = nodes[0].parentNode, owned = new Set(nodes), children = [...parent.childNodes]; // NEW
    const anchor = children.findIndex(node => owned.has(node)), next = children.slice(anchor).find(node => !owned.has(node)) || null; // NEW
    for (const node of nodes) if (node.parentNode === parent) parent.insertBefore(node, next); // NEW
  } // NEW
  /** Resource I/O may finish during a gesture; defer only its UI commit and release it on cancellation. */ // NEW
  function commitEditorResource(ui, field, current, job, operation) { // NEW
    if (!current()) return Promise.reject(new Error('Obsolete preference application.')); // NEW
    if (!editorBusy(ui, field)) return withEditorApplication(ui, current, operation); // NEW
    return new Promise((resolve, reject) => { // NEW
      let timer, settled = false; // NEW
      const cancel = () => { if (settled) return; settled = true; root.clearTimeout(timer); reject(new Error('Obsolete preference application.')); }; job.cleanups.push(cancel); // NEW
      const attempt = () => { // NEW
        if (settled) return; if (!current()) return cancel(); // NEW
        if (editorBusy(ui, field)) { timer = root.setTimeout(attempt, 100); return; } // NEW
        settled = true; try { resolve(withEditorApplication(ui, current, operation)); } catch (error) { reject(error); } // NEW
      }; attempt(); // NEW
    }); // NEW
  } // NEW
  function applyEditorResource(ui, state, field) { // NEW
    const desired = copy(state.desired[field]), owner = state.owner, job = { cleanups: [], cancel() { for (const cleanup of this.cleanups) cleanup(); } }; // NEW
    state.jobs.set(field, job); state.pending.add(field); state.failed.delete(field); // NEW
    const current = () => !state.disposed && state.owner === owner && editorOwner() === owner && state.jobs.get(field) === job && valueKey(state.desired[field]) === valueKey(desired); // NEW
    const finished = failures => { if (!current()) return; state.jobs.delete(field); state.pending.delete(field); if (!failures) state.applied.set(field, valueKey(desired)); if (failures || state.invalid?.has(field)) state.failed.set(field, valueKey(desired)); else state.failed.delete(field); publishEditorStatus(ui, state); if (state.pending.size) state.schedule(); }; // CHANGE: loading a safe fallback does not validate the invalid saved resource choice.
    if (field === 'customLibraries') { // NEW
      if (!ui.sidebar || !ui.loadLibraries) { finished(true); return; } // NEW
      for (const id of state.libraries) if (!desired.includes(id)) { removePersonalLibrary(ui, id); state.libraries.delete(id); } // NEW
      const waitingForFiles = new Set(desired.filter(id => !ui.sidebar.palettes?.[id] && !ui.loadedLibraries?.[id])); // NEW
      const timer = root.setTimeout(() => { if (current() && waitingForFiles.size) { job.cancel(); finished(true); } }, 10000); job.cleanups.push(() => root.clearTimeout(timer)); // NEW
      const loadOptions = { persist: false, isCurrent: current, fetched: id => waitingForFiles.delete(id), apply: operation => commitEditorResource(ui, field, current, job, operation), loaded: id => { if (current()) { state.libraries.add(id); orderPersonalLibraries(ui, desired); } } }; // CHANGE
      job.cleanups.push(() => { for (const id of desired) if (ui.loadedLibraries?.[id] === loadOptions) delete ui.loadedLibraries[id]; }); // NEW
      try { ui.loadLibraries(desired, failures => { root.clearTimeout(timer); if (!current()) return; for (const id of desired) if (!failures?.includes(id)) state.libraries.add(id); orderPersonalLibraries(ui, desired); finished(!!failures?.length); }, loadOptions); } catch (_) { root.clearTimeout(timer); finished(true); } // CHANGE
    } else { // NEW
      for (const [key, node] of state.fonts) if (!desired.some(font => font?.name === JSON.parse(key).name)) { node?.remove(); state.fonts.delete(key); } // CHANGE: keep a same-owner working face until its replacement loads successfully.
      Promise.all(desired.map(font => { const key = valueKey(font); if (state.fonts.has(key)) return Promise.resolve(true); return loadPersonalFont(font, current, job).then(node => { if (current()) { for (const [previous, element] of state.fonts) if (JSON.parse(previous).name === font.name) { element?.remove(); state.fonts.delete(previous); } state.fonts.set(key, node); } else node?.remove(); return true; }, () => false); })).then(results => { if (!current()) return; if (ui.menus) ui.menus.customFonts = desired.flatMap((font, index) => results[index] ? [font] : [...state.fonts.keys()].map(key => JSON.parse(key)).filter(previous => previous.name === font?.name)); finished(results.some(value => !value)); }); // CHANGE
    } // NEW
  } // NEW
  /** Reconcile desired personal state in-place. Optional failures are reported, never thrown into authentication. */ // NEW
  function applyEditorPreferences(ui, expectedOwner, options = {}) { // NEW
    try { return reconcileEditorPreferences(ui, expectedOwner, options); } catch (_) { // NEW: optional presentation failures never become authentication failures.
      if (!ui?.editor?.graph) return { applied: [], pending: [], failed: [], issues: [] }; // CHANGE
      const state = editorApplication(ui); state.failed.set('preferences', 'unavailable'); publishEditorStatus(ui, state); return editorPreferenceStatus(ui); // NEW
    } // NEW
  } // NEW
  function reconcileEditorPreferences(ui, expectedOwner, options) { // NEW
    if (!ui?.editor?.graph || !root.mxSettings) return { applied: [], pending: [], failed: [], issues: [] }; // CHANGE
    if (expectedOwner && root.trellisIdentity && (session?.identityId !== expectedOwner.identityId || session?.generation !== expectedOwner.generation)) return { applied: [], pending: [], failed: [], issues: [] }; // CHANGE
    const state = editorApplication(ui), owner = editorOwner(), changedOwner = state.owner !== owner; // NEW
    if (changedOwner) { // NEW
      cancelEditorJobs(state); for (const font of state.fonts.values()) font?.remove(); state.fonts.clear(); if (ui.menus) ui.menus.customFonts = []; // CHANGE
      for (const id of state.libraries) removePersonalLibrary(ui, id); state.libraries.clear(); // NEW
      state.owner = owner; state.applied.clear(); state.failed.clear(); state.pending.clear(); // NEW
    } // NEW
    state.failed.delete('preferences'); if (options.retry && state.failed.has('devicePreferences')) applyNativeEditorPreferences(ui); // CHANGE
    const { values, invalid, invalidSaved, defaults, defaultsFailed } = effectiveEditorPreferences(); state.desired = values; state.defaults = defaults; state.invalid = invalid; state.invalidSaved = invalidSaved; if (defaultsFailed) state.failed.set('preferences', 'defaults-unavailable'); // CHANGE
    if (root.urlParams?.dark != null) values.darkMode = root.urlParams.dark; if (root.urlParams?.['high-contrast'] === '1') values.highContrast = true; // NEW: operator overrides retain precedence.
    if (root.mxSettings.settings) for (const [field, value] of Object.entries(values)) if (editorPolicy[field] && value !== undefined) root.mxSettings.settings[field] = copy(value); // NEW: readers see this owner's desired values even while an adapter is deferred.
    root.mxSettings.personalOwner = install().context(); root.mxSettings.personalBaseline = copy(root.mxSettings.settings || {}); // NEW: later user edits cannot write back the previous owner's snapshot.
    const current = () => !state.disposed && state.owner === owner && editorOwner() === owner, fields = []; // NEW
    for (const [field, policy] of Object.entries(editorPolicy)) { // NEW
      if (['shell', 'metadata', 'installation'].includes(policy) || values[field] === undefined) continue; // NEW
      const key = valueKey(values[field]); // NEW
      if (state.applied.get(field) === key && !invalid.has(field)) { state.failed.delete(field); state.pending.delete(field); continue; } // CHANGE: a valid value already in effect has recovered, even if its invalid predecessor used the same fallback.
      if (state.failed.get(field) === key && !options.retry && !invalid.has(field)) continue; // NEW
      if (state.jobs.has(field)) { if (state.jobs.get(field).value === key) continue; state.jobs.get(field).cancel(); state.jobs.delete(field); } // NEW
      if (!['future', 'startup', 'operational'].includes(policy) && editorBusy(ui, field)) { state.pending.add(field); continue; } // NEW
      if (invalid.has(field) && !changedOwner) { state.failed.set(field, key); continue; } // NEW
      if (policy === 'resource') { applyEditorResource(ui, state, field); const job = state.jobs.get(field); if (job) job.value = key; } else fields.push(field); // NEW
    } // NEW
    applyEditorFields(ui, state, fields, current); for (const field of invalid) state.failed.set(field, valueKey(values[field])); // NEW
    if (state.pending.size && !state.jobs.size && !state.idleTimer && root.setTimeout) state.idleTimer = root.setTimeout(() => { state.idleTimer = null; state.schedule(); }, 100); // NEW
    publishEditorStatus(ui, state); return editorPreferenceStatus(ui); // NEW
  } // NEW
  /** Parser-time consumers see one application shell, never another identity's language/theme. */ // CHANGE
  function startupRead() { return JSON.stringify(editorRead()); } // CHANGE
  /** Device settings are optional I/O. Neither a stalled read nor its late reply owns authenticated startup. */ // NEW
  function applyNativeEditorPreferences(ui, actual = session) { // NEW
    if (!actual || !root.trellisIdentity?.devicePreferences) return; // NEW
    const state = ui?.editor?.graph ? editorApplication(ui) : null, owner = editorOwner(), token = {}; // NEW
    if (state?.nativeRequest?.owner === owner) return; if (state) state.nativeRequest = { owner, token }; // NEW
    const current = () => editorOwner() === owner && (!state || !state.disposed && state.nativeRequest?.token === token); // NEW
    Promise.resolve().then(() => root.trellisIdentity.devicePreferences(actual)).then(values => { // NEW
      if (!current()) return; if (root.urlParams) root.urlParams.enableSpellCheck = values.spellcheck ? '1' : '0'; // NEW
      if (state) { state.failed.delete('devicePreferences'); publishEditorStatus(ui, state); } // NEW
    }, () => { // NEW
      if (!current()) return; if (root.urlParams) root.urlParams.enableSpellCheck = '0'; // NEW
      if (state) { state.failed.set('devicePreferences', 'unavailable'); publishEditorStatus(ui, state); } // NEW
      else ui.editor?.setStatus?.('Device preferences could not be read. Defaults are active.'); // NEW
    }).finally(() => { if (state?.nativeRequest?.token === token) state.nativeRequest = null; }); // NEW
  } // NEW
  /** Authentication remains mandatory; optional editor preferences never retain the login gate. */ // CHANGE
  async function prepareSession(ui, expected) { // CHANGE
    const actual = await root.trellisIdentity?.getSession?.(); // CHANGE
    if (expected && (actual?.identityId !== expected.identityId || actual?.generation !== expected.generation)) throw new Error('The active identity changed during startup.'); // CHANGE
    accept(actual); const preferences = applyEditorPreferences(ui, expected); applyNativeEditorPreferences(ui, actual); // CHANGE
    return { state: 'ready', preferences }; // CHANGE
  } // CHANGE
  /** Connect native page-aid actions to local state, leaving paper and artwork in the native model. */ // NEW
  function installPageAids(ui) { // NEW
    // NEW
    const graph = ui.editor.graph, // NEW
      prefs = install(ui); // NEW
    if (graph.__trellisPersonalAids) return; // NEW
    graph.__trellisPersonalAids = true; // NEW
    const defaults = { // NEW
      gridEnabled: true, // NEW
      gridSize: 10, // NEW
      guidesEnabled: true, // NEW
      foldingEnabled: true, // NEW
      tooltips: true, // NEW
      connect: true, // NEW
      arrows: true // NEW
    }; // NEW
    let restoring = false, previousOwner = editorOwner(); // CHANGE
    const bucket = () => prefs.bucket('page-aids', [], { // NEW
      windowLocal: true // NEW
    }); // NEW
    function restore() { // NEW
      // NEW
      restoring = true; // NEW
      try { // NEW
        // NEW
        const values = Object.fromEntries(Object.entries(defaults).map(([field, value]) => [field, bucket().read(field, value)])); // NEW
        graph.gridEnabled = values.gridEnabled === true; // NEW
        graph.gridSize = Number(values.gridSize) > 0 ? Number(values.gridSize) : 10; // NEW
        graph.foldingEnabled = values.foldingEnabled === true; // NEW
        if (graph.graphHandler) graph.graphHandler.guidesEnabled = false; // CHANGE: use Grid alone, ignoring retired guide overrides.
        graph.tooltipHandler?.setEnabled(values.tooltips === true); // NEW
        graph.connectionHandler?.setEnabled(true); // CHANGE: hiding connection markers must never disable native connector creation.
        graph.connectionArrowsEnabled = false; // CHANGE: saved arrow preferences cannot restore removed connection affordances.
        root.Trellis?.ui?.applyDrawingControls?.(ui); // CHANGE: also hide live constraint markers and rulers when the cleanup plugin is available.
        graph.refresh(); // NEW
      } finally { // NEW
        restoring = false; // NEW
      } // NEW
    } // NEW
    const controls = { // NEW
      gridEnabledChanged: ['gridEnabled', () => graph.gridEnabled], // NEW
      guidesEnabledChanged: ['guidesEnabled', () => graph.graphHandler.guidesEnabled], // NEW
      foldingEnabledChanged: ['foldingEnabled', () => graph.foldingEnabled], // NEW
      tooltipsEnabledChanged: ['tooltips', () => graph.tooltipHandler.isEnabled()], // NEW
      connectionPointsChanged: ['connect', () => graph.connectionHandler.isEnabled()], // NEW
      connectionArrowsChanged: ['arrows', () => graph.connectionArrowsEnabled] // NEW
    }; // NEW
    for (const [event, [field, read]] of Object.entries(controls)) ui.addListener(event, () => { // NEW
      if (!restoring) bucket().patch({ // NEW
        [field]: read() // NEW
      }); // NEW
    }); // NEW
    graph.addListener('gridSizeChanged', () => { // NEW
      if (!restoring) bucket().patch({ // NEW
        gridSize: graph.gridSize // NEW
      }); // NEW
    }); // NEW
    for (const event of ['pageSelected', 'fileLoaded']) ui.editor.addListener(event, () => { // NEW
      graph.stopEditing?.(true); // NEW
      graph.graphHandler?.reset?.(); // NEW
      graph.connectionHandler?.reset?.(); // NEW
      restore(); // NEW
    }); // NEW
    for (const name of ['grid', 'guides', 'tooltips', 'collapseExpand', 'connectionArrows', 'connectionPoints']) { // NEW
      const action = ui.actions?.get(name); // NEW
      if (action) action.isEnabled = () => !!ui.getCurrentFile?.(); // NEW
    } // NEW
    prefs.subscribe(reason => { // NEW
      // NEW
      if (reason.identity && previousOwner !== editorOwner()) { // CHANGE: same-owner profile publication must preserve gestures and unfinished input.
        previousOwner = editorOwner(); // NEW
        graph.escape?.(); // NEW: cancel native move/resize previews before applying another owner.
        graph.stopEditing?.(true); // NEW
        graph.graphHandler?.reset?.(); // NEW
        graph.connectionHandler?.reset?.(); // NEW
        graph.selectionCellsHandler?.reset?.(); // NEW
        restore(); // NEW
      } // NEW
      if ((reason.identity || 'storage' in reason) && root.mxSettings) { // NEW
        // NEW
        applyEditorPreferences(ui); // CHANGE: the coordinator updates only changed fields without rebuilding the model.
      } // NEW
    }); // NEW
    restore(); // NEW
  } // NEW
  root.TrellisPreferences = Object.freeze({ // NEW
    install, // NEW
    bootstrap, // NEW
    units, // NEW
    gardenDefaults, // NEW
    editorRead, // NEW
    editorSave, // NEW
    resetCurrent, // NEW
    pathKey, // NEW
    startupRead, // NEW
    prepareSession, // NEW
    applyEditorPreferences, editorPreferenceStatus, subscribeEditorPreferences, editorPolicy, // NEW
    discardInvalidEditorPreferences, mountEditorPreferenceStatus, // CHANGE
    isApplyingEditorPreferences: ui => ui ? applicationStack.includes(ui) : applicationDepth > 0, // NEW
    installPageAids, // NEW
    gardenView: installGardenView, // NEW
    global: () => install(), // NEW
    prefix: PREFIX // NEW
  }); // NEW
  bootstrap(); // NEW: start identity discovery before inherited initialization.
})(typeof window !== 'undefined' ? window : globalThis); // NEW
