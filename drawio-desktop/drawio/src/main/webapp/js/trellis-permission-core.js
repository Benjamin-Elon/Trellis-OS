/** Pure Users policy. Inputs are plain snapshots; decisions never read sessions, clocks, DOM, storage, or activity. */ // NEW
(function (root) { // NEW
  'use strict'; // NEW

  const COMMENT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // NEW
  /** Validate embedded normalized raster attachments without accepting HTML image markup. */ // NEW
  function commentPhotos(value) { // NEW
    if (!Array.isArray(value) || value.length > 3) throw new Error('Choose at most three photos.'); // NEW
    return value.map(photo => { // NEW
      if (!photo || Object.keys(photo).sort().join(',') !== 'dataUrl,thumbnail') throw new Error('Invalid observation photo.'); // NEW
      for (const [key, maximum] of [['dataUrl', 2 * 1024 * 1024], ['thumbnail', 128 * 1024]]) { // NEW
        const data = photo[key]; // NEW
        if (typeof data !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > Math.ceil(maximum * 4 / 3) + 32) throw new Error('Observation photo exceeds its limit.'); // NEW
        if (root.TrellisContentPolicy?.rasterInfo) { // NEW
          const raw = data.slice(data.indexOf(',') + 1), bytes = root.Buffer ? new Uint8Array(root.Buffer.from(raw, 'base64')) : Uint8Array.from(root.atob(raw), c => c.charCodeAt(0)); // NEW
          const info = root.TrellisContentPolicy.rasterInfo(bytes); // NEW
          if (info.mime !== 'image/jpeg' || Math.max(info.width, info.height) > (key === 'thumbnail' ? 480 : 2048)) throw new Error('Invalid observation photo dimensions.'); // NEW
        } // NEW
      } // NEW
      return { dataUrl: photo.dataUrl, thumbnail: photo.thumbnail }; // NEW
    }); // NEW
  } // NEW
  /** Canonical defaults permit upgrading legacy records without changing their meaning. */ // NEW
  function observationComment(item) { return { ...item, photos: item.photos || [], observedAt: item.observedAt ?? null, observation: item.observation === true }; } // NEW
  function encodeComments(comments, raw = '') { // NEW
    if (!comments.length) return ''; // NEW
    const version = raw && JSON.parse(raw).version === 3 || comments.some(item => item.observation || item.photos?.length) ? 3 : 2; // NEW
    return JSON.stringify({ version, comments: version === 3 ? comments.map(observationComment) : comments }); // NEW
  } // NEW
  function parseComments(raw) { // NEW
    if (!raw) return []; // CHANGE
    const value = JSON.parse(raw), // NEW
      ids = new Set(); // CHANGE
    if (!value || Object.keys(value).length !== 2 || ![1, 2, 3].includes(value.version) || !Array.isArray(value.comments)) throw new Error('Unsupported or damaged comments data.'); // CHANGE
    return value.comments.map(record => { // NEW
      const timestamp = number => Number.isSafeInteger(number) && number >= 0; // CHANGE
      const keys = ['id', 'authorUserId', 'authorName', 'html', 'createdAt', 'updatedAt', 'resolvedAt', 'resolvedByUserId', 'resolvedByName']; // CHANGE
      if (value.version >= 2) keys.push('isAlert'); if (value.version === 3) keys.push('photos', 'observedAt', 'observation'); // CHANGE // CHANGE: version 1 remains readable without rewriting saved discussion.
      if (!record || Object.keys(record).length !== keys.length || !keys.every(key => Object.prototype.hasOwnProperty.call(record, key)) || // NEW
      !['id', 'authorUserId', 'authorName', 'html'].every(key => typeof record[key] === 'string' && record[key].trim()) || ids.has(record.id) || // NEW
      !timestamp(record.createdAt) || !timestamp(record.updatedAt) || record.updatedAt < record.createdAt || value.version >= 2 && typeof record.isAlert !== 'boolean' || // NEW
      !(record.resolvedAt === null && record.resolvedByUserId === null && record.resolvedByName === null || // NEW
      timestamp(record.resolvedAt) && record.resolvedAt >= record.updatedAt && typeof record.resolvedByUserId === 'string' && record.resolvedByUserId && typeof record.resolvedByName === 'string' && record.resolvedByName)) throw new Error('Unsupported or damaged comments data.'); // CHANGE
      if (value.version === 3) { commentPhotos(record.photos); if (typeof record.observation !== 'boolean' || !(record.observedAt === null || timestamp(record.observedAt))) throw new Error('Invalid observation metadata.'); } // NEW
      ids.add(record.id); // NEW
      return { // NEW
        ...Object.fromEntries(keys.map(key => [key, record[key]])), // NEW
        isAlert: value.version >= 2 ? record.isAlert : false // NEW
      }; // CHANGE
    }); // CHANGE
  } // CHANGE

  /** A single policy shared by the UI and Users model guard; history replay remains the host's responsibility. */ // CHANGE
  function commentsChangeAllowed(beforeRaw, afterRaw, actor, now, normalizeHtml, maximumAge = 60000) { // NEW
    try { // NEW
      if (!actor || !actor.enabled || !(actor.editable || actor.canReport) || !actor.user || !actor.user.id) return false; // CHANGE
      const before = parseComments(beforeRaw).map(observationComment), // CHANGE // NEW
        after = parseComments(afterRaw).map(observationComment), // CHANGE // NEW
        previous = new Map(before.map(item => [item.id, item])); // CHANGE
      if (beforeRaw && afterRaw && JSON.parse(beforeRaw).version > JSON.parse(afterRaw).version) return false; // CHANGE: old writers must not downgrade alert-aware discussion.
      const moderator = item => item.authorUserId === actor.user.id || actor.user.admin || actor.ownerUserId === actor.user.id; // CHANGE
      const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right); // CHANGE
      const recent = time => time <= now && now - time < maximumAge; // CHANGE: allow synchronous model listeners to run milliseconds after the command timestamp.
      let changes = 0; // CHANGE
      for (const item of after) { // NEW
        const old = previous.get(item.id); // NEW
        previous.delete(item.id); // CHANGE
        if (old && equal(old, item)) continue; // CHANGE
        changes++; // CHANGE
        if (!actor.editable && (old || !item.observation || !item.isAlert)) return false; // NEW: reporting cannot moderate or rewrite existing content.
        if (item.html !== normalizeHtml(item.html)) return false; // CHANGE
        if (!old) { // NEW
          if (item.authorUserId !== actor.user.id || item.authorName !== actor.user.name || !recent(item.createdAt) || item.updatedAt !== item.createdAt || item.resolvedAt !== null) return false; // CHANGE
          continue; // CHANGE
        } // CHANGE
        if (item.observation !== old.observation || item.observedAt !== old.observedAt || JSON.stringify(item.photos) !== JSON.stringify(old.photos)) return false; // NEW: attachment editing requires a separate explicit workflow.
        if (item.authorUserId !== old.authorUserId || item.authorName !== old.authorName || item.createdAt !== old.createdAt) return false; // CHANGE
        if (item.html !== old.html) { // NEW
          if (old.authorUserId !== actor.user.id || !recent(item.updatedAt) || item.updatedAt < old.updatedAt || item.resolvedAt !== null) return false; // CHANGE
        } else if (item.isAlert !== old.isAlert) { // NEW
          if (!moderator(old) || !equal({ // NEW
            ...old, // NEW
            isAlert: item.isAlert // NEW
          }, item)) return false; // CHANGE: moderation cannot change text, timestamps or resolution alongside a flag.
        } else { // NEW
          if (!moderator(old) || item.updatedAt !== old.updatedAt) return false; // CHANGE
          if (old.resolvedAt === null) { // NEW
            if (!recent(item.resolvedAt) || item.resolvedByUserId !== actor.user.id || item.resolvedByName !== actor.user.name) return false; // CHANGE
          } else if (item.resolvedAt !== null) return false; // CHANGE
        } // CHANGE
      } // CHANGE
      for (const old of previous.values()) { // NEW
        changes++; // NEW
        if (!actor.editable || !moderator(old) || old.resolvedAt === null || now - old.resolvedAt < COMMENT_RETENTION_MS) return false; // NEW
      } // CHANGE
      return changes === 1; // CHANGE: one user action cannot smuggle unrelated comment changes.
    } catch (_) { // NEW
      return false; // NEW
    } // CHANGE
  } // CHANGE

  const OWNER = 'trellis_owner_user_id', // NEW
    GRANTS = 'trellis_access_grants_json', // NEW
    STORE = 'trellis_users_json'; // NEW
  /** @typedef {{key:string,id:string,pageId:string,parent:string|null,attributes:Object,style:string,root?:boolean,layer?:boolean,vertex?:boolean,edge?:boolean}} PermissionCell Plain facts produced by a host adapter. */ // NEW
  /** @typedef {{store:Object,cells:PermissionCell[],memberships?:Object,provisionalUsers?:Object[]}} SnapshotInput The host supplies proven session context separately from stored policy. */ // NEW
  const CAPABILITIES = Object.freeze(['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details', 'manage_scope_content', 'manage_access', 'manage_seed_exchange', 'manage_csa']); // CHANGE // NEW
  const PRESETS = Object.freeze({ // NEW
    visitor: [], // NEW
    gardener: CAPABILITIES.slice(0, 4), // NEW
    coordinator: CAPABILITIES.slice(0, 6) // CHANGE: Exchange grants are explicitly delegated.
  }); // NEW
  const INVITE_ROLES = Object.freeze(Object.keys(PRESETS)); // CHANGE: ordered by human access, independent of device eligibility.
  const COORDINATE = 'coordinate_collaboration'; // CHANGE
  const ACCESS = new Set(['trellis_access_user_ids_json', GRANTS, 'trellis_access_open']); // NEW
  const PROTECTED = new Set([STORE, OWNER, ...ACCESS, 'trellis_role_user_id', 'trellis_role_garden_module_id', 'trellis_role_team_module_id', 'trellis_role_archived_user_id', 'trellis_role_inactive', 'trellis_team_module_id', 'trellis_garden_module_id', 'trellis_team_role_archive_json', 'trellis_team_section', 'trellis_team_id', 'trellis_team_archived', 'trellis_team_unassigned']); // NEW
  const ROLE_ASSOCIATION = new Set(['trellis_role_user_id', 'trellis_role_garden_module_id', 'trellis_role_team_module_id', 'trellis_role_archived_user_id', 'trellis_role_inactive']); // CHANGE
  const TASK_DETAILS = new Set(['trellis_seed_quantity', 'trellis_seed_mix_json', 'label', 'title', 'notes', 'card_note', 'task_instruction_override', 'trellis_details_html', 'trellis_comments_json', 'start', 'end', 'due', 'assigned_day', 'task_estimated_hours', 'task_type_id', 'task_equipment_ids', 'task_planning_override_json', 'task_quantity_basis', 'task_quantity_value', 'task_equipment_estimate_note', 'scheduler_dates_locked']); // NEW
  const TASK_WORKFLOW = new Set(['trellis_material_usage_json', 'workflow_state', 'assigned_day', 'completed', 'incomplete_day', 'manual_staged', 'scheduler_dates_locked', 'status']); // NEW
  const AUDIT = new Set(['lastEditedByUserId', 'trellis_actor_name', 'trellis_actor_role']); // NEW
  const PRESENTATION = new Set(['lod_collapsed', 'lod_layout_snapshot_v1', 'lod_layout_snapshot_at', 'plant_count', 'plant_count_capacity', 'plant_count_actual', 'planting_expected_yield_kg']); // NEW
  const decision = (allowed, reason = 'This action is not permitted.') => ({ // NEW
    allowed: !!allowed, // NEW
    reason: allowed ? '' : reason // NEW
  }); // NEW
  const equal = (a, b) => a === b || canonical(a) === canonical(b); // CHANGE: immutable facts are shared across incremental snapshots.
  const encodings = new WeakMap(); // CHANGE: only deeply frozen snapshots enter the encoding cache.
  const immutableFacts = new WeakSet(); // CHANGE
  function immutable(value) { if (!value || typeof value !== 'object') return true; if (immutableFacts.has(value)) return true; if (!Object.isFrozen(value) || !Object.values(value).every(immutable)) return false; immutableFacts.add(value); return true; } // CHANGE: shallow freezing never qualifies for structural sharing.
  function canonical(value) { // NEW
    if (value && typeof value === 'object' && immutable(value) && encodings.has(value)) return encodings.get(value); // CHANGE
    const result = JSON.stringify(value, function (_key, item) { // CHANGE
      return item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item; // NEW
    }); // NEW
    if (value && typeof value === 'object' && immutable(value)) encodings.set(value, result); return result; // CHANGE
  } // NEW
  function freeze(value) { // NEW
    if (value && typeof value === 'object' && !Object.isFrozen(value)) { // NEW
      Object.values(value).forEach(freeze); // NEW
      Object.freeze(value); // NEW
    } // NEW
    return value; // NEW
  } // NEW
  function parse(value, fallback) { // NEW
    if (!value) return fallback; // NEW
    return JSON.parse(value); // NEW
  } // NEW
  function preset(value) { // NEW
    const name = String(value || 'visitor').toLowerCase().trim(); // NEW
    return { // NEW
      viewer: 'visitor', // NEW
      grower: 'gardener', // NEW
      task: 'gardener', // NEW
      manager: 'coordinator' // NEW
    }[name] || (Object.hasOwn(PRESETS, name) ? name : 'visitor'); // NEW
  } // NEW
  /** Presets are the renderer's existing source of capability semantics; derived mirrors are never grants. */ // NEW
  function grants(cell) { // NEW
    const values = parse(cell?.attributes[GRANTS], []); // NEW
    if (!Array.isArray(values)) throw new Error('Invalid permission grants.'); // NEW
    return values.filter(value => value && value.derived !== true && value.derived !== '1').map(value => ({ // NEW
      ...value, // NEW
      capabilities: value.preset === undefined ? Array.isArray(value.capabilities) ? value.capabilities.filter(cap => CAPABILITIES.includes(cap)) : [] : grantCapabilities(value.preset, value.capabilities) // CHANGE
    })); // NEW
  } // NEW
  /** The optional device permission is stored with the grant and never counted as an editing capability. */ // CHANGE
  function grantCapabilities(role, capabilities) { // CHANGE
    const normalized = preset(role); // CHANGE
    const extras = Array.isArray(capabilities) ? capabilities : []; // CHANGE
    return [...new Set([...PRESETS[normalized], ...extras.filter(cap => ['manage_seed_exchange', 'manage_csa'].includes(cap) || normalized === 'gardener' && cap === COORDINATE)])].sort(); // CHANGE
  } // CHANGE
  const wholeGarden = cell => cell?.attributes.garden_module === '1'; // CHANGE: use the same classification for the dialog and the accepted device roster.
  function coordinatingGrant(grant) { // CHANGE
    if (!grant?.userId || grant.subjectType === 'team' || grant.derived === true || grant.derived === '1') return false; // CHANGE
    return preset(grant.preset) === 'coordinator' || preset(grant.preset) === 'gardener' && !!grant.capabilities?.includes(COORDINATE); // CHANGE
  } // CHANGE
  const projectModule = (snapshot, cell) => snapshot.store.projectOwnership === 1 &&
    (flag(cell, 'garden_module') || type(cell, 'module') && !!(cell.attributes.trellis_garden_module_id || cell.attributes.roadmap_garden_module_id));
  function canManageCoordination(snapshot, actor, key, at) { // CHANGE
    const account = user(snapshot, actor, at), cell = snapshot.cells[key]; // CHANGE
    return !!account && wholeGarden(cell) && (account.admin || !projectModule(snapshot, cell) && cell.attributes[OWNER] === actor); // CHANGE
  } // CHANGE
  function coordinationGrantees(cell) { // CHANGE
    return wholeGarden(cell) ? [...new Set(grants(cell).filter(coordinatingGrant).map(grant => grant.userId))].sort() : []; // CHANGE
  } // CHANGE
  /** Companion workspaces copy human access only. */ // CHANGE
  function companionGrants(value) { // CHANGE
    if (!value || !value.includes(COORDINATE)) return value; // CHANGE
    const entries = parse(value, []); // CHANGE
    return JSON.stringify(entries.map(grant => grant?.capabilities?.includes(COORDINATE) ? { ...grant, capabilities: grant.capabilities.filter(cap => cap !== COORDINATE) } : grant)); // CHANGE
  } // CHANGE
  function flag(cell, name) { // NEW
    return !!cell && (name === 'garden_module' ? ['garden_module', 'trellis_garden_module'] : [name]).some(key => cell.attributes[key] === '1' || new RegExp('(?:^|;)' + key + '=1(?:;|$)').test(cell.style || '')); // CHANGE: both native garden flags share the same fixed-owner boundary.
  } // NEW
  function type(cell, name) { // NEW
    if (!cell) return false; // NEW
    if (name === 'module') return flag(cell, 'module') || ['garden_module', 'team_module', 'task_module'].some(key => flag(cell, key)); // NEW
    if (name === 'bed') return ['garden_bed', 'gardenBed', 'is_garden_bed'].some(key => flag(cell, key)); // NEW
    if (name === 'board') return ['KANBAN_BOARD', 'MAIN_KANBAN_BOARD'].includes(cell.attributes.board_key) || cell.attributes.roadmap_type === 'board'; // NEW
    if (name === 'planting') return flag(cell, 'tiler_group'); // NEW
    if (name === 'task') return flag(cell, 'kanban_card'); // NEW
    if (name === 'tile') return flag(cell, 'plant_tiler') && (flag(cell, 'auto') || !!cell.attributes.tile_r || !!cell.attributes.tile_c); // NEW
    if (name === 'summary') return flag(cell, 'lod_summary'); // NEW
    return flag(cell, name); // NEW
  } // NEW
  function chain(snapshot, key) { // NEW
    const result = [], // NEW
      seen = new Set(); // NEW
    for (let cell = snapshot.cells[key]; cell; cell = snapshot.cells[cell.parent]) { // NEW
      if (seen.has(cell.key)) throw new Error('Cyclic permission ancestry.'); // NEW
      seen.add(cell.key); // NEW
      result.push(cell); // NEW
    } // NEW
    return result; // NEW
  } // NEW
  const nearest = (snapshot, key, name) => chain(snapshot, key).find(cell => type(cell, name)); // NEW
  const owner = (snapshot, key) => chain(snapshot, key).find(cell => cell.attributes[OWNER] && !projectModule(snapshot, cell)); // NEW
  const owns = (snapshot, key, actor, access = false) => { // NEW
    const cell = owner(snapshot, key); // NEW
    return !!cell && cell.attributes[OWNER] === actor && (!access || !type(cell, 'planting')); // NEW
  }; // NEW
  const links = cell => String(cell?.attributes.linkedTo || '').split(',').map(id => id.trim()).filter(Boolean); // NEW
  const related = (snapshot, cell, id) => snapshot.cells[JSON.stringify([cell.pageId || '', id])] || Object.values(snapshot.cells).find(candidate => candidate.pageId === cell.pageId && candidate.id === id); // NEW
  /** Membership is derived only from active role cards and active teams on the same page. */ // NEW
  function activeTeams(snapshot, actor) { // NEW
    const cells = Object.values(snapshot.cells), // NEW
      roles = cells.filter(cell => type(cell, 'role_card') && cell.attributes.trellis_role_user_id === actor && cell.attributes.trellis_role_inactive !== '1'); // NEW
    return cells.filter(cell => flag(cell, 'trellis_team_section') && !flag(cell, 'trellis_team_archived') && !flag(cell, 'trellis_team_unassigned') && roles.some(role => role.pageId === cell.pageId && (role.parent === cell.key || links(role).includes(cell.id) && links(cell).includes(role.id)))).map(cell => cell.attributes.trellis_team_id || cell.id); // NEW
  } // NEW
  /** Resolve the physical companion, rather than trusting a role's editable garden identifier. */ // CHANGE
  function membershipGarden(state, cell) { // CHANGE
    const module = cell && nearest(state, cell.key, 'team_module'); // CHANGE
    return module && related(state, module, module.attributes.trellis_garden_module_id) || cell && nearest(state, cell.key, 'garden_module'); // CHANGE
  } // CHANGE
  /** Index active and archived identities together; presentation and board links are not memberships. */ // CHANGE
  function roleMemberships(state) { // CHANGE
    const roles = new Map(), identities = new Set(), teamIds = new Set(); // CHANGE
    const sections = Object.values(state.cells).filter(cell => flag(cell, 'trellis_team_section')); // CHANGE
    for (const section of sections) { // CHANGE
      const id = section.attributes.trellis_team_id || section.id; // CHANGE
      if (teamIds.has(id)) throw new Error('Each team must have a unique identity.'); // CHANGE
      teamIds.add(id); // CHANGE
    } // CHANGE
    for (const role of Object.values(state.cells).filter(cell => type(cell, 'role_card'))) { // CHANGE
      const module = nearest(state, role.key, 'team_module'), garden = membershipGarden(state, role); // CHANGE
      const attrs = role.attributes, userId = attrs.trellis_role_user_id || attrs.trellis_role_archived_user_id || ''; // CHANGE
      if (garden && !flag(garden, 'garden_module') || module?.attributes.trellis_garden_module_id && !garden || attrs.trellis_role_garden_module_id && attrs.trellis_role_garden_module_id !== garden?.id || attrs.trellis_role_team_module_id && attrs.trellis_role_team_module_id !== module?.id || garden?.attributes.trellis_team_module_id && module && garden.attributes.trellis_team_module_id !== module.id) throw new Error('The role card does not match its garden and team module.'); // CHANGE
      if (attrs.trellis_role_user_id && attrs.trellis_role_archived_user_id && attrs.trellis_role_user_id !== attrs.trellis_role_archived_user_id) throw new Error('A role card cannot represent two users.'); // CHANGE
      if (userId && garden) { // CHANGE
        const identity = canonical([garden.key, userId]); // CHANGE
        if (identities.has(identity)) throw new Error('Only one role card per user per garden is allowed.'); // CHANGE
        identities.add(identity); // CHANGE
      } // CHANGE
      const teams = sections.filter(section => section.pageId === role.pageId && (role.parent === section.key || links(role).includes(section.id) && links(section).includes(role.id))); // CHANGE
      if (teams.some(section => nearest(state, section.key, 'team_module')?.key !== module?.key)) throw new Error('A role card can only join teams in its own team module.'); // CHANGE
      roles.set(role.key, { key: role.key, userId, activeUserId: attrs.trellis_role_inactive === '1' ? '' : attrs.trellis_role_user_id || '', gardenKey: garden?.key || '', moduleKey: module?.key || '', parent: role.parent, teams: teams.map(section => ({ key: section.key, label: section.attributes.label || section.id, active: !flag(section, 'trellis_team_archived') && !flag(section, 'trellis_team_unassigned'), id: section.attributes.trellis_team_id || section.id })).sort((a, b) => a.key.localeCompare(b.key)) }); // CHANGE
    } // CHANGE
    return roles; // CHANGE
  } // CHANGE
  // A browse label only. Ownership of a planting or assignment to a sync device
  // does not make a person the coordinator of an area.
  /** Project ownership overlays ordinary grants. Preview the same membership
   * policy without that overlay before the owner approves a change. */
  function ownershipReview(state, subject, at) {
    const member = state.store.users.find(entry => entry.id === subject);
    if (!member || state.store.projectOwnership !== 1) return null;
    const projected = { ...state, store:{ ...state.store, users:state.store.users.map(entry =>
      entry.id === subject ? {...entry, admin:false} : entry) } };
    const scopes = [];
    for (const cell of Object.values(projected.cells)) {
      if (cell.root || cell.layer || !cell.attributes) continue;
      if (!(type(cell,'module') || type(cell,'bed') || type(cell,'board') || grants(cell).length ||
          cell.attributes[OWNER] === subject || flag(cell,'trellis_access_open'))) continue;
      const sources = accessSources(projected,subject,cell.key,at);
      if (!sources.length) continue;
      const { label,capabilities } = membershipAccess(projected,subject,cell.key,at);
      scopes.push({ name:cell.attributes.garden_name || cell.attributes.label || cell.attributes.title || cell.id,
        role:label, capabilities, sources });
    }
    return { scopes, role:projectRole(projected,subject,at), remainingOwners:state.store.users.filter(u =>
      u.admin && u.id !== subject && !u.disabled && !u.pending).map(u => u.name) };
  }
  function projectRole(state, actor, at) {
    if (state.store.projectOwnership !== 1) return null;
    const account = state.store.users?.find(entry => entry.id === actor && !entry.disabled && !entry.pending);
    if (!account) return null;
    if (account.admin === true) return 'owner';
    let highest = null;
    for (const cell of Object.values(state.cells)) {
      if (cell.root || cell.layer || type(cell, 'planting') || !(type(cell, 'module') || type(cell, 'bed') || type(cell, 'board') ||
          grants(cell).length || flag(cell, 'trellis_access_open') || cell.attributes.trellis_access_user_ids_json)) continue;
      const { label } = membershipAccess(state, actor, cell.key, at);
      if (label === 'Coordinator') return 'coordinator';
      if (label === 'Gardener') highest = 'gardener';
      if (label === 'Visitor' && !highest) highest = 'visitor';
    }
    return highest;
  }

  /** Compare actual access, including Visitor/None, without mistaking a different source for a permission change. */ // CHANGE
  function membershipAccess(state, subject, key, at) { // CHANGE
    const account = user(state, subject, at), capabilities = effectiveCapabilities(state, subject, key, at); // CHANGE
    const present = !!account && (!state.store.usersEnabled || accessSources(state, subject, key, at).length > 0); // CHANGE
    return { present, capabilities, label: !present && !capabilities.length ? 'None' : capabilities.includes('manage_access') ? 'Coordinator' : capabilities.length ? 'Gardener' : 'Visitor' }; // CHANGE
  } // CHANGE
  /** Team names explain a preview but renaming one is not a membership mutation. */ // CHANGE
  function membershipIdentity(role) { // CHANGE
    return role && { ...role, teams: role.teams.map(({ label, ...team }) => team) }; // CHANGE
  } // CHANGE
  /** Apply only the proposal's actual fields to current authority; stale displayed grants cannot hide access changes. */ // CHANGE
  function membershipPolicyProjection(before, after, policy, effects) { // CHANGE
    const cells = new Map(Object.values(policy.cells).map(cell => [cell.key, cell])); // CHANGE
    for (const cell of Object.values(after.cells)) if (!cells.has(cell.key)) cells.set(cell.key, cell); // CHANGE: pending native creations still participate, without supplying authority.
    const humanGrants = cell => grants(cell).map(grant => ({ subjectType: grant.subjectType || 'user', userId: grant.userId || '', teamId: grant.teamId || '', preset: preset(grant.preset), capabilities: [...grant.capabilities].sort() })).sort((a, b) => canonical(a).localeCompare(canonical(b))); // CHANGE
    for (const effect of effects) { // CHANGE
      if (!effect.after) { cells.delete(effect.key); continue; } // CHANGE
      if (!effect.before) { cells.set(effect.key, effect.after); continue; } // CHANGE
      const cell = { ...(cells.get(effect.key) || effect.before) }, attributes = { ...cell.attributes }; // CHANGE
      for (const name of changedAttributes(effect.before, effect.after)) { // CHANGE
        if (name === GRANTS && equal(humanGrants(effect.before), humanGrants(effect.after))) continue; // CHANGE: mirror normalization must not overwrite newer accepted human grants.
        if (Object.hasOwn(effect.after.attributes, name)) attributes[name] = effect.after.attributes[name]; else delete attributes[name]; // CHANGE
      } // CHANGE
      for (const name of new Set([...Object.keys(effect.before), ...Object.keys(effect.after)])) if (name !== 'attributes' && !equal(effect.before[name], effect.after[name])) cell[name] = effect.after[name]; // CHANGE
      cells.set(effect.key, { ...cell, attributes }); // CHANGE
    } // CHANGE
    const store = equal(before.store, after.store) ? { ...policy.store, users: [...(policy.store.users || []), ...(after.store.users || []).filter(account => !(policy.store.users || []).some(current => current.id === account.id))] } : after.store; // CHANGE
    return snapshot({ store, cells: [...cells.values()], provisionalUsers: after.provisionalUsers }); // CHANGE
  } // CHANGE
  /** Pure preview and authorization shared by native commands, publication and replay. Prior policy alone grants authority. */ // CHANGE
  function teamMembershipMessage(policy) {
    return policy.store.projectOwnership === 1 ? 'Only Project Owners and area coordinators can manage this team.' :
      'Only project admins and this garden’s owners or managers may change team membership.';
  }
  function analyzeMembershipTransition(before, after, actor, at, options = {}) { // CHANGE
    try { // CHANGE
      const effects = changes(before, after), policy = options.policy || before; // CHANGE
      const relevant = effects.some(effect => [effect.before, effect.after].some(cell => type(cell, 'role_card') || flag(cell, 'trellis_team_section') || flag(cell, 'team_module') || flag(cell, 'garden_module'))); // CHANGE
      if (!relevant) return { ...decision(true), memberships: [], accessChanges: [] }; // CHANGE
      const prior = roleMemberships(before), next = roleMemberships(after), requested = [...new Set([...prior.keys(), ...next.keys()])].filter(key => !equal(membershipIdentity(prior.get(key)), membershipIdentity(next.get(key)))); // CHANGE
      if (!requested.length) return { ...decision(true), memberships: [], accessChanges: [] }; // CHANGE
      const projected = requested.length && !equal(policy, before) ? membershipPolicyProjection(before, after, policy, effects) : after, currentRoles = roleMemberships(policy), projectedRoles = roleMemberships(projected); // CHANGE
      const memberships = requested.map(key => ({ key, before: currentRoles.get(key) || prior.get(key) || null, after: projectedRoles.get(key) || null })); // CHANGE
      if (!memberships.length) return { ...decision(true), memberships, accessChanges: [] }; // CHANGE
      const context = transitionContext(before, after, actor, at, options), account = user(policy, actor, at); // CHANGE
      const automatic = context.setup && memberships.every(change => context.roleSynchronization(after.cells[change.key] || before.cells[change.key]) && ![change.before, change.after].some(role => role?.activeUserId && role.teams.some(team => team.active))); // CHANGE: invitation synchronization cannot smuggle the recipient into a named team.
      const subjects = new Set(memberships.flatMap(change => [change.before?.userId, change.after?.userId]).filter(subject => subject && !equal([...(policy.memberships?.[subject] || [])].sort(), [...(projected.memberships?.[subject] || [])].sort()))), accessChanges = []; // CHANGE: automatic Unassigned-card synchronization does not itself change team-derived access.
      const scopes = new Map([...Object.values(policy.cells), ...Object.values(projected.cells)].filter(cell => policy.cells[cell.key] && projected.cells[cell.key] && !cell.root && !cell.layer && (type(cell, 'module') || type(cell, 'bed') || type(cell, 'board') || grants(cell).length || flag(cell, 'trellis_access_open'))).map(cell => [cell.key, cell])); // CHANGE: creating or deleting a resource is not a membership-caused change to an existing permission scope.
      for (const subject of subjects) for (const [key, cell] of scopes) { // CHANGE
        const previous = membershipAccess(policy, subject, key, at), current = membershipAccess(projected, subject, key, at); // CHANGE
        if (!equal(previous, current)) accessChanges.push({ userId: subject, userName: (projected.store.users || []).find(entry => entry.id === subject)?.name || (policy.store.users || []).find(entry => entry.id === subject)?.name || subject, key, label: cell.attributes.label || cell.attributes.garden_name || cell.id, before: previous, after: current }); // CHANGE
      } // CHANGE
      let result = decision(true); // CHANGE
      if (policy.store.usersEnabled && !automatic && !account?.admin) { // CHANGE
        if (!account) result = decision(false, 'Log in as an active project user.'); // CHANGE
        for (const change of memberships) for (const role of [change.before, change.after].filter(Boolean)) { // CHANGE
          if (result.allowed && (!role.gardenKey || !authorize(policy, actor, 'manageAccess', role.gardenKey, at).allowed)) result = decision(false, teamMembershipMessage(policy)); // CHANGE
        } // CHANGE
        for (const change of accessChanges) if (result.allowed && !authorize(policy, actor, 'manageAccess', change.key, at).allowed) result = decision(false, 'You must be allowed to manage access to ' + change.label + ' before changing this membership.'); // CHANGE
      } // CHANGE
      return { ...result, memberships, accessChanges, automatic }; // CHANGE
    } catch (error) { return { ...decision(false, error.message || 'Invalid team membership.'), memberships: [], accessChanges: [] }; } // CHANGE
  } // CHANGE
  /** Copy and freeze caller data. A snapshot contains no mutable references to its graph/XML source. */ // NEW
  function snapshot(input) { // NEW
    const data = { ...JSON.parse(JSON.stringify({ ...input, cells: undefined })), cells: (input.cells || []).map(cell => immutable(cell) ? cell : JSON.parse(JSON.stringify(cell))) }, // CHANGE: trusted immutable facts remain caller-immutable; mutable inputs retain defensive copying.
      cells = Object.create(null); // NEW
    for (const cell of data.cells || []) { // NEW
      if (!cell.key || Object.hasOwn(cells, cell.key)) throw new Error('Duplicate permission object.'); // NEW
      cells[cell.key] = immutable(cell) && cell.attributes && typeof cell.style === 'string' ? cell : { // CHANGE: retain unchanged fact identity across transaction projections.
        ...cell, // NEW
        attributes: cell.attributes || {}, // NEW
        style: cell.style || '' // NEW
      }; // NEW
      grants(cells[cell.key]); // NEW
    } // NEW
    const result = { // NEW
      store: data.store || {}, // NEW
      plotAccess: data.plotAccess !== false,
      cells, // NEW
      memberships: data.memberships || null, // NEW
      provisionalUsers: data.provisionalUsers || [] // NEW
    }; // NEW
    for (const key of Object.keys(cells)) chain(result, key); // NEW
    if (!result.memberships) result.memberships = Object.fromEntries([...(result.store.users || []), ...(result.store.pendingUsers || []), ...result.provisionalUsers].map(account => [account.id, activeTeams(result, account.id)])); // NEW: membership is evaluated once per immutable snapshot. // NEW
    return freeze(result); // NEW
  } // NEW
  /** Resolve a proven provisional invite without accepting caller-supplied administrator privileges. */ // NEW
  function user(snapshot, actor, at) { // NEW
    const stored = (snapshot.store.users || []).find(entry => entry.id === actor); // NEW
    if (stored) return stored.disabled ? null : stored; // NEW
    const invitation = (snapshot.store.invites || []).find(entry => entry.pendingUserId === actor && entry.status === 'pending' && entry.expiresAt > at); // NEW
    return invitation ? snapshot.provisionalUsers.find(entry => entry.id === actor && !entry.admin && !entry.disabled) || null : null; // NEW
  } // NEW
  function directCapabilities(snapshot, actor, key) { // NEW
    const teams = new Set(snapshot.memberships?.[actor] || activeTeams(snapshot, actor)), // NEW
      result = new Set(); // NEW
    for (const cell of chain(snapshot, key)) for (const grant of grants(cell)) if (grant.userId === actor || grant.subjectType === 'team' && teams.has(grant.teamId)) grant.capabilities.forEach(cap => { if (cap !== COORDINATE && (!['manage_seed_exchange', 'manage_csa'].includes(cap) || flag(cell, 'garden_module') && nearest(snapshot, key, 'garden_module')?.key === cell.key)) result.add(cap); }); // CHANGE: device eligibility never enters inherited human permissions.
    if (result.has('manage_scope_content')) CAPABILITIES.slice(0, 4).forEach(cap => result.add(cap)); // NEW
    return [...result].sort(); // NEW
  } // NEW
  function effectiveCapabilities(snapshot, actor, key, at) { // NEW
    const account = user(snapshot, actor, at); // NEW
    if (!snapshot.store.usersEnabled || account && (account.admin || owns(snapshot, key, actor, true))) return [...CAPABILITIES].sort(); // NEW
    return account ? directCapabilities(snapshot, actor, key) : []; // NEW
  } // NEW
  /** Compute the roles the sender can grant on every selected, pre-existing area. */ // CHANGE
  /** Explain current sources; derived mirrors never independently confer authority. */ // NEW
  function accessSources(snapshot, actor, key, at) { // NEW
    const account = user(snapshot, actor, at); if (!account || !snapshot.cells[key]) return []; // NEW
    const result = [], teams = new Set(snapshot.memberships?.[actor] || activeTeams(snapshot, actor)); // NEW
    if (account.admin) result.push({ kind: 'administrator', label: snapshot.store.projectOwnership === 1 ? 'Project Owner' : 'Project administrator' }); // NEW
    const owned = owner(snapshot, key); // NEW
    if (owned?.attributes[OWNER] === actor) result.push({ kind: 'ownership', key: owned.key, label: owned.attributes.label || owned.attributes.garden_name || owned.id }); // NEW
    for (const cell of chain(snapshot, key)) { // NEW
      const source = { key: cell.key, label: cell.attributes.label || cell.attributes.garden_name || cell.id }; // NEW
      if (flag(cell, 'trellis_access_open')) result.push({ ...source, kind: 'open' }); // NEW
      const direct = grants(cell); // NEW
      for (const grant of direct) if (grant.subjectType === 'team' ? teams.has(grant.teamId) : grant.userId === actor) result.push({ ...source, kind: grant.subjectType === 'team' ? 'team' : cell.key === key ? 'individual' : 'inherited', ...(grant.subjectType === 'team' ? { teamId: grant.teamId } : {}), preset: preset(grant.preset), capabilities: grant.capabilities }); // NEW
      if (parse(cell.attributes.trellis_access_user_ids_json, []).includes(actor) && !direct.some(grant => grant.userId === actor)) result.push({ ...source, kind: cell.key === key ? 'individual' : 'inherited', preset: 'visitor', capabilities: [] }); // NEW
    } // NEW
    return result; // NEW
  } // NEW
  /** Only applicable work actions affect presentation; activity and freshness remain separate. */ // NEW
  function workAccess(snapshot, actor, key, at) { // NEW
    const cell = snapshot.cells[key]; if (!cell || cell.root || cell.layer) return { canWork: false, actions: [], sources: [] }; // NEW
    const actions = ['edit', 'move', 'delete']; // NEW
    if (type(cell, 'module') || type(cell, 'bed') || type(cell, 'board')) actions.push('add', 'manageScopeGrants'); // NEW
    if (type(cell, 'module') || type(cell, 'bed')) actions.push('createPlanting'); // NEW
    if (wholeGarden(cell)) actions.push('manage_inventory'); // NEW
    const permitted = actions.filter(action => authorize(snapshot, actor, action, key, at).allowed); // NEW
    return { canWork: permitted.length > 0, actions: permitted, sources: accessSources(snapshot, actor, key, at) }; // NEW
  } // NEW
  /** Bind restoration to retained authority and a fresh review generation, independent of clocks. */ // NEW
  function reactivationReview(snapshot, actor, subject, at) { // NEW
    const reviewer = user(snapshot, actor, at), account = (snapshot.store.users || []).find(entry => entry.id === subject); // NEW
    if (!reviewer?.admin || !account?.disabled) return null; // NEW
    const enabled = { ...snapshot, store: { ...snapshot.store, users: snapshot.store.users.map(entry => entry.id === subject ? { ...entry, disabled: false } : entry) } }; // NEW
    const scopes = Object.values(snapshot.cells).filter(cell => !cell.root && !cell.layer && (type(cell, 'module') || type(cell, 'bed') || type(cell, 'board') || cell.attributes[OWNER] === subject || grants(cell).some(grant => grant.userId === subject || grant.subjectType === 'team' && (snapshot.memberships?.[subject] || []).includes(grant.teamId)))).map(cell => ({ key: cell.key, label: cell.attributes.label || cell.attributes.garden_name || cell.id, ...workAccess(enabled, subject, cell.key, at) })).filter(scope => scope.sources.length).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0); // NEW
    const authority = canonical({ member: { id: account.id, identityId: account.portableIdentityId || '', name: account.name, admin: !!account.admin }, teams: [...(snapshot.memberships?.[subject] || [])].sort(), scopes }); // NEW
    return { version: 1, generation: (Number(account.reactivationReview?.generation) || 0) + 1, reviewerId: actor, userId: subject, authority }; // NEW
  } // NEW
  function invitationOptions(snapshot, actor, keys, at) { // CHANGE
    const account = (snapshot.store.users || []).find(entry => entry.id === actor && !entry.disabled); // CHANGE
    const cells = keys.map(key => snapshot.cells[key]); // CHANGE
    const unavailable = !cells.length || cells.some(cell => !cell || cell.root || cell.layer || !['module', 'bed', 'board'].some(kind => type(cell, kind))); // CHANGE
    if (!account || unavailable) return { roles: [], wholeGarden: false, allowCoordination: false, reason: unavailable ? 'One or more selected areas are no longer available.' : 'Log in as an active project user.' }; // CHANGE
    const gardens = cells.filter(wholeGarden); // CHANGE
    const allowCoordination = snapshot.store.projectOwnership !== 1 && gardens.length > 0 && gardens.every(cell => canManageCoordination(snapshot, actor, cell.key, at)); // CHANGE
    const ceiling = Math.min(...cells.map(cell => { // CHANGE
      if (account.admin || owns(snapshot, cell.key, actor, true)) return INVITE_ROLES.length; // CHANGE
      const caps = directCapabilities(snapshot, actor, cell.key); // CHANGE
      if (caps.includes('manage_access') || caps.includes('manage_scope_content')) return 2; // CHANGE
      return PRESETS.gardener.some(cap => caps.includes(cap)) ? 1 : 0; // CHANGE
    })); // CHANGE
    const roles = INVITE_ROLES.slice(0, ceiling).filter(role => role !== 'coordinator' || !gardens.length || snapshot.store.projectOwnership === 1 || allowCoordination); // CHANGE
    return { roles, wholeGarden: gardens.length > 0, allowCoordination, reason: roles.length ? '' : 'You can only invite someone to a role below yours in every selected area.' }; // CHANGE
  } // CHANGE
  function invitationKeys(snapshot, ids) { // CHANGE
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return []; // CHANGE
    const index = new Map(ids.map(id => [id, []])); // CHANGE
    for (const cell of Object.values(snapshot.cells)) index.get(cell.id)?.push(cell.key); // CHANGE
    return ids.every(id => index.get(id)?.length === 1) ? ids.map(id => index.get(id)[0]) : []; // CHANGE
  } // CHANGE
  /** Recompute an invitation's authority using the sender's current accepted access. */ // CHANGE
  function invitationAuthority(snapshot, invite, at) { // CHANGE
    const keys = invitationKeys(snapshot, invite.scopeCellIds), options = invitationOptions(snapshot, invite.createdBy, keys, at); // CHANGE
    const role = preset(invite.preset), coordination = invite.capabilities?.includes(COORDINATE); // CHANGE
    if (!options.roles.includes(role)) return decision(false, options.reason || 'The sender can no longer grant this role to all selected areas.'); // CHANGE
    if (coordination && (role !== 'gardener' || !options.allowCoordination)) return decision(false, snapshot.store.projectOwnership === 1 ? 'Only Project Owners can grant collaboration coordination.' : 'Only the garden owner or a project admin may grant collaboration coordination.'); // CHANGE
    const expected = grantCapabilities(role, coordination ? [COORDINATE] : []); // CHANGE
    if (!equal(grantCapabilities(role, invite.capabilities), expected)) return decision(false, 'The invitation contains permissions outside the selected role.'); // CHANGE
    return decision(true); // CHANGE
  } // CHANGE
  const personalGrant = (grant, id) => grant?.userId === id && grant.subjectType !== 'team'; // CHANGE
  const emailKey = value => typeof value === 'string' ? value.trim().toLowerCase() : ''; // CHANGE
  /** Bind a pending invitation to exactly one new account and its selected grants. */ // CHANGE
  function invitationGrantsMatch(snapshot, invite) { // CHANGE
    const keys = invitationKeys(snapshot, invite.scopeCellIds); // CHANGE
    const recipient = invite.pendingUserId, email = emailKey(invite.email); // CHANGE
    if (!keys.length || !recipient || !email || (snapshot.store.users || []).some(entry => entry.id === recipient || emailKey(entry.email) === email)) return false; // CHANGE
    const people = (snapshot.store.pendingUsers || []).filter(entry => entry.id === recipient || emailKey(entry.email) === email); // CHANGE
    if (people.length !== 1 || people[0].id !== recipient || emailKey(people[0].email) !== email || people[0].invitedBy !== invite.createdBy || people[0].disabled) return false; // CHANGE
    if ((snapshot.store.invites || []).some(entry => entry.id !== invite.id && entry.status === 'pending' && (entry.pendingUserId === recipient || emailKey(entry.email) === email))) return false; // CHANGE
    const selected = new Set(keys), role = preset(invite.preset); // CHANGE
    for (const cell of Object.values(snapshot.cells)) { // CHANGE
      const matches = grants(cell).filter(grant => personalGrant(grant, recipient)); // CHANGE
      if (!selected.has(cell.key)) { if (matches.length) return false; continue; } // CHANGE
      const allowed = (invite.capabilities || []).filter(cap => cap !== COORDINATE || wholeGarden(cell)); // CHANGE
      if (matches.length !== 1 || matches[0].preset === undefined || preset(matches[0].preset) !== role || !equal(matches[0].capabilities, grantCapabilities(role, allowed))) return false; // CHANGE
    } // CHANGE
    return true; // CHANGE
  } // CHANGE
  function validatePendingInvitation(snapshot, invite, at) { // CHANGE
    const authority = invitationAuthority(snapshot, invite, at); // CHANGE
    return authority.allowed && !invitationGrantsMatch(snapshot, invite) ? decision(false, 'The pending invitation no longer matches its recipient and selected access.') : authority; // CHANGE
  } // CHANGE
  /** Existing access managers retain invite management, and the sender can always cancel. */ // CHANGE
  function canManageInvitation(snapshot, actor, invite, at) { // CHANGE
    const account = (snapshot.store.users || []).find(entry => entry.id === actor && !entry.disabled); // CHANGE
    if (!account || !invite) return false; // CHANGE
    if (account.admin || invite.createdBy === actor) return true; // CHANGE
    const keys = invitationKeys(snapshot, invite.scopeCellIds); // CHANGE
    const appointsDevice = preset(invite.preset) === 'coordinator' || invite.capabilities?.includes(COORDINATE); // CHANGE
    return keys.length > 0 && keys.every(key => authorize(snapshot, actor, 'manageAccess', key, at).allowed && (!appointsDevice || !wholeGarden(snapshot.cells[key]) || canManageCoordination(snapshot, actor, key, at))); // CHANGE
  } // CHANGE
  const inviteCleanup = (old, next) => old.status === 'pending' && ['revoked', 'expired'].includes(next.status); // CHANGE
  /** Validate invitation lifecycle changes against the sender's prior access. */ // CHANGE
  function invitationRosterAllowed(before, after, actor, at) { // CHANGE
    const account = (before.store.users || []).find(entry => entry.id === actor && !entry.disabled); // CHANGE
    const prior = new Map((before.store.invites || []).map(invite => [invite.id, invite])); // CHANGE
    const pending = new Set(); // CHANGE
    let accepting = false; // CHANGE
    for (const invite of after.store.invites || []) { // CHANGE
      const old = prior.get(invite.id); prior.delete(invite.id); // CHANGE
      if (equal(old, invite)) continue; // CHANGE
      if (old?.status === 'pending' && invite.status === 'accepted' && invite.pendingUserId === actor && !account && old.expiresAt > at && equal({ ...invite, status: 'pending' }, old) && validatePendingInvitation(before, old, at).allowed) { accepting = true; continue; } // CHANGE
      if (!canManageInvitation(before, actor, old || invite, at)) return false; // CHANGE
      const recipient = invite.pendingUserId; pending.add(recipient); // CHANGE
      if (!old) { // CHANGE
        if (invite.createdBy !== actor || invite.status !== 'pending' || !(invite.expiresAt > at) || !invitationAuthority(before, invite, at).allowed) return false; // CHANGE
        if ((before.store.pendingUsers || []).some(entry => entry.id === recipient || emailKey(entry.email) === emailKey(invite.email))) return false; // CHANGE
        continue; // CHANGE
      } // CHANGE
      if (inviteCleanup(old, invite)) { // CHANGE
        if (invite.status === 'expired' && old.expiresAt > at || !equal({ ...invite, status: old.status }, old)) return false; // CHANGE
        if ((after.store.pendingUsers || []).some(entry => entry.id === recipient)) return false; // CHANGE
        continue; // CHANGE
      } // CHANGE
      if (old.status !== 'pending' || invite.status !== 'pending' || !(old.expiresAt > at) || !(invite.expiresAt > at)) return false; // CHANGE
      if (!equal({ ...invite, codeSalt: old.codeSalt, codeHash: old.codeHash, expiresAt: old.expiresAt }, old) || !invitationAuthority(before, invite, at).allowed) return false; // CHANGE
      if (!equal((before.store.pendingUsers || []).find(entry => entry.id === recipient), (after.store.pendingUsers || []).find(entry => entry.id === recipient))) return false; // CHANGE
    } // CHANGE
    const withoutManaged = store => (store.pendingUsers || []).filter(entry => !pending.has(entry.id)); // CHANGE
    return !prior.size && (accepting || equal(withoutManaged(before.store), withoutManaged(after.store))); // CHANGE
  } // CHANGE
  /** Identify only the grant writes coupled to a validated invitation or its cleanup. */ // CHANGE
  function invitationGrantEffects(before, after) { // CHANGE
    const oldInvites = new Map((before.store.invites || []).map(invite => [invite.id, invite])); // CHANGE
    const effects = new Map(); // CHANGE
    for (const invite of after.store.invites || []) { // CHANGE
      const old = oldInvites.get(invite.id); // CHANGE
      if (equal(old, invite)) continue; // CHANGE
      if (invite.status === 'pending' && !invitationGrantsMatch(after, invite)) return null; // CHANGE
      if (old && !inviteCleanup(old, invite)) continue; // CHANGE
      const source = old ? before : after; // CHANGE
      for (const cell of Object.values(source.cells)) { // CHANGE
        if (!grants(cell).some(grant => personalGrant(grant, invite.pendingUserId))) continue; // CHANGE
        if (old && grants(after.cells[cell.key]).some(grant => personalGrant(grant, invite.pendingUserId))) return null; // CHANGE
        const recipients = effects.get(cell.key) || new Set(); recipients.add(invite.pendingUserId); effects.set(cell.key, recipients); // CHANGE
      } // CHANGE
    } // CHANGE
    return effects; // CHANGE
  } // CHANGE
  /** Cleanup removes its own pending grants after access is lost and cannot authorize other edits. */ // CHANGE
  function invitationCleanupAllowed(before, after, actor, at) { // CHANGE
    const prior = new Map((before.store.invites || []).map(invite => [invite.id, invite])); // CHANGE
    const altered = (after.store.invites || []).filter(invite => !equal(prior.get(invite.id), invite)); // CHANGE
    if (!altered.length || altered.some(invite => !prior.has(invite.id) || !inviteCleanup(prior.get(invite.id), invite))) return false; // CHANGE
    if (!equal({ ...after.store, invites: before.store.invites, pendingUsers: before.store.pendingUsers }, before.store) || !rosterChangeAllowed(before, after, actor, at)) return false; // CHANGE
    const writes = invitationGrantEffects(before, after); // CHANGE
    return !!writes && changes(before, after).every(effect => { // CHANGE
      const recipients = writes.get(effect.key); // CHANGE
      if (!recipients || !effect.before || !effect.after) return false; // CHANGE
      const withoutInviteGrants = cell => { // CHANGE
        const attributes = { ...cell.attributes }; // CHANGE
        attributes[GRANTS] = canonical(parse(attributes[GRANTS], []).filter(grant => ![...recipients].some(id => personalGrant(grant, id)))); // CHANGE
        return { ...cell, attributes }; // CHANGE
      }; // CHANGE
      return equal(withoutInviteGrants(effect.before), withoutInviteGrants(effect.after)); // CHANGE
    }); // CHANGE
  } // CHANGE
  // A garden stores beds and plantings as siblings. Only accepted grants on a
  // physical bed confer cultivation rights. Never infer a grant from authorship.
  const PLOT = 'trellis_planting_bed';
  const plotIndexes = new WeakMap();
  function plotIndex(state) {
    let index = plotIndexes.get(state);
    if (index) return index;
    index = { beds: new Map(), tiles: new Map(), resolved: new Map() };
    for (const cell of Object.values(state.cells)) {
      const map = type(cell, 'bed') ? index.beds : type(cell, 'tile') ? index.tiles : null;
      if (map) {
        if (!map.has(cell.parent)) map.set(cell.parent, []);
        map.get(cell.parent).push(cell);
      }
    }
    plotIndexes.set(state, index);
    return index;
  }
  function bedGrant(policy, actor, bed) {
    if (!bed || !type(bed, 'bed') || !wholeGarden(policy.cells[bed.parent]) || policy.plotAccess === false) return false;
    const teams = policy.memberships?.[actor] || [];
    return grants(bed).some(g => preset(g.preset) === 'gardener' &&
      (g.subjectType === 'team' ? teams.includes(g.teamId) : g.userId === actor));
  }
  // Renderer facts contain mxGeometry JSON, coordinator facts normalized XML.
  function frame(cell) {
    const g = typeof cell?.geometry === 'string' ? parse(cell.geometry, null) : cell?.geometry?.attributes || cell?.geometry;
    if (!g || g.relative === true || g.relative === '1') return null;
    const x = Number(g.x ?? 0), y = Number(g.y ?? 0), w = Number(g.width), h = Number(g.height);
    const angle = Number(/(?:^|;)rotation=([^;]+)/.exec(cell.style || '')?.[1] || 0) * Math.PI / 180;
    if (![x,y,w,h,angle].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    return { x, y, w, h, cx: x+w/2, cy: y+h/2, cos: Math.cos(angle), sin: Math.sin(angle) };
  }
  function contains(b, x, y) {
    const dx = x-b.cx, dy = y-b.cy;
    return Math.abs(dx*b.cos+dy*b.sin) <= b.w/2+1e-6 && Math.abs(dy*b.cos-dx*b.sin) <= b.h/2+1e-6;
  }
  function plantingBed(state, group, ignoreLink = false) {
    if (!type(group, 'planting')) return null;
    const cache = plotIndex(state).resolved;
    if (!cache.has(group.key)) cache.set(group.key, resolveFootprint(state, group));
    const bed = cache.get(group.key);
    return ignoreLink || !group.attributes[PLOT] || group.attributes[PLOT] === bed?.key ? bed : null;
  }
  function resolveFootprint(state, group) {
    const index = plotIndex(state), beds = index.beds.get(group.parent);
    if (!beds?.length || !wholeGarden(state.cells[group.parent])) return null;
    const g = frame(group);
    if (!g) return null;
    const points = [];
    for (const tile of index.tiles.get(group.key) || []) {
      const t = frame(tile);
      if (!t) return null;
      const dx = t.cx-g.w/2, dy = t.cy-g.h/2;
      // Tiles are stored in visual coordinates, already rotated around the group.
      if (Math.abs(dx*g.cos+dy*g.sin) > g.w/2+1e-6 || Math.abs(dy*g.cos-dx*g.sin) > g.h/2+1e-6) return null;
      points.push([g.x+t.cx, g.y+t.cy]);
    }
    if (!points.length) {
      // Dense plantings can persist as a single summary. Use the authored
      // planting frame, excluding the tiler's label, padding and permitted
      // circle overhang. Manual tiles are saved in unrotated local space.
      const a = group.attributes;
      let inset = 0, band = 0;
      if (a.lod_collapsed === '1') {
        const font = Math.max(10, Math.min(18, Math.round(12 * Math.sqrt(g.w*g.h) / 240)));
        band = Math.ceil(font * 1.25 + 6);
        const diameter = Number(a.veg_diameter_cm || 0), percent = Number(a.allowed_overhang_pct || 30);
        if (!(diameter >= 0 && percent >= 0 && percent <= 50)) return null;
        inset = 4 + diameter * percent / 100;
        if (2*inset >= g.w || 2*inset+band >= g.h) return null;
      }
      function addLocal(dx,dy) {
        points.push([g.cx+dx*g.cos-dy*g.sin, g.cy+dx*g.sin+dy*g.cos]);
      }
      for (const dx of [inset-g.w/2,g.w/2-inset]) for (const dy of [inset+band-g.h/2,g.h/2-inset]) addLocal(dx,dy);
      if (a.lod_collapsed === '1' && a.lod_layout_snapshot_v1) {
        let layout;
        try { layout = JSON.parse(a.lod_layout_snapshot_v1); } catch (_) { return null; }
        if (layout?.v !== 1 || !Array.isArray(layout.tiles)) return null;
        for (const tile of layout.tiles) {
          if (![tile?.x,tile?.y,tile?.w,tile?.h].every(Number.isFinite)) return null;
          addLocal(tile.x + (tile.w-g.w)/2, tile.y + (tile.h-g.h)/2);
        }
      }
    }
    let match = null;
    for (const bed of beds) {
      const b = frame(bed);
      if (!b || bed.pageId !== group.pageId) continue;
      const inside = points.filter(([x,y]) => contains(b,x,y)).length;
      if (!inside) continue;
      if (inside !== points.length || match) return null;
      match = bed;
    }
    return match;
  }
  function assigned(policy, actor, bed) {
    const accepted = bed && policy.cells[bed.key];
    return accepted && accepted.parent === bed.parent && bedGrant(policy, actor, accepted) &&
      equal(frame(accepted),frame(bed));
  }
  function boardGarden(state, board) {
    const parent = state.cells[board?.parent];
    if (wholeGarden(parent)) return parent;
    if (!flag(parent, 'task_module')) return null;
    const garden = related(state, parent, parent.attributes.trellis_garden_module_id);
    return wholeGarden(garden) && garden.attributes.trellis_task_module_id === parent.id ? garden : null;
  }
  function plotTask(policy, actor, state, card) {
    if (!type(card, 'task') || card.edge || !card.vertex || card.source || card.target) return false;
    const lane = state.cells[card.parent], board = lane && state.cells[lane.parent];
    if (!lane?.attributes.lane_key || !type(board, 'board') || !policy.cells[lane.key]?.attributes.lane_key ||
        !type(policy.cells[board.key], 'board') || !['KANBAN_BOARD','MAIN_KANBAN_BOARD'].includes(board.attributes.board_key)) return false;
    const garden = boardGarden(policy, policy.cells[board.key]);
    if (!garden || policy.cells[lane.key].parent !== board.key || board.parent !== policy.cells[board.key].parent) return false;
    const sources = links(card);
    return sources.length > 0 && sources.every(id => {
      const source = related(state, card, id);
      if (!source || source.parent !== garden.key) return false;
      if (type(source, 'bed')) return assigned(policy, actor, source);
      return links(source).includes(card.id) && assigned(policy, actor, plantingBed(state, source));
    });
  }
  function plotAccess(policy, actor, state, cell) {
    if (!cell || !policy.store.users?.some(member => member.id === actor && !member.disabled)) return false;
    if (type(cell, 'task')) return plotTask(policy, actor, state, cell);
    const group = nearest(state, cell.key, 'planting');
    return !!group && (cell === group || cell.parent === group.key && (type(cell,'tile') || type(cell,'summary'))) &&
      !!assigned(policy, actor, plantingBed(state, group));
  }
  // Evaluate both sides against current grants. A proposed link, ownership stamp
  // or parent edit cannot acquire an existing object for a new plot.
  function plotChange(context, old, next) {
    const { policy, before, after, actor, can } = context;
    const item = old || next, accepted = policy.cells[item.key];
    const prior = old && nearest(before, old.key, 'planting');
    const proposed = next && nearest(after, next.key, 'planting');
    const group = prior || proposed;
    if (group) {
      const parent = group.parent;
      if (!wholeGarden(policy.cells[parent])) return true;
      const independent = can('manageContent', parent) ||
        can('createPlanting', parent) && (!prior || prior.attributes[OWNER] === actor);
      if (independent) return true;
      if (!group.attributes[PLOT] && !plotIndex(policy).beds.get(parent)?.length) return true;
      if (prior && !plotAccess(policy,actor,before,old) || proposed && !plotAccess(policy,actor,after,next)) return false;
      if (accepted && !plotAccess(policy,actor,policy,accepted)) return false;
      if (next && (!proposed || !next.vertex || next.edge || next.source || next.target || type(next,'module') ||
          type(next,'bed') || type(next,'task') || type(next,'board') || type(next,'role_card'))) return false;
      // Undo of an older group's first edit may restore its original unlinked
      // value. Both geometric placements have already passed authorization.
      if (!prior && proposed && proposed === next && !proposed.attributes[PLOT]) return false;
      if (next && next === proposed) {
        const sourceId = next.attributes.derived_source_group_id;
        if (sourceId && !plotAccess(policy,actor,after,related(after,next,sourceId))) return false;
        for (const id of links(old)) {
          const source = related(before,old,id);
          if (!links(next).includes(id) && type(source,'task') && !plotTask(policy,actor,before,source)) return false;
        }
        for (const id of links(next)) {
          if (old && links(old).includes(id)) continue;
          const target = related(after,next,id);
          if (!target || !plotAccess(policy,actor,after,target) || acceptedTargetDenied(target)) return false;
        }
      }
    }
    function acceptedTargetDenied(target) {
      return policy.cells[target.key] && !plotAccess(policy,actor,policy,policy.cells[target.key]);
    }
    if (type(item,'task') && !can('manageContent',item.parent)) {
      const was = old && plotTask(policy,actor,before,old), now = next && plotTask(policy,actor,after,next);
      if (was || now || accepted && plotTask(policy,actor,policy,accepted)) {
        if (old && !was || next && !now || accepted && acceptedTargetDenied(accepted)) return false;
        if (old && next && before.cells[old.parent]?.parent !== after.cells[next.parent]?.parent) return false;
        if (next && (type(next,'module') || type(next,'board') || type(next,'bed') || type(next,'role_card') ||
            type(next,'planting') || next.attributes.lane_key || next.attributes[OWNER])) return false;
      }
    }
    return true;
  }
  function ownTask(snapshot, actor, cell) { // NEW
    const plantings = links(cell).map(id => related(snapshot, cell, id)).filter(candidate => type(candidate, 'planting') && links(candidate).includes(cell.id)); // NEW
    return plantings.some(planting => planting.attributes[OWNER] === actor) || !plantings.length && cell.attributes.createdByUserId === actor; // NEW
  } // NEW
  /** Action permissions exclude freshness, activity reservations, document locks and UI state. */ // NEW
  function authorize(snapshot, actor, action, key, at, legacyInventoryAuthority = false) { // NEW
    try { // NEW
      if (!['reportObservation', 'edit', 'move', 'add', 'delete', 'createPlanting', 'managePlanting', 'moveTask', 'editTaskDetails', 'manageContent', 'manageAccess', 'manageScopeGrants', 'manageTeamMembership', 'transferOwnership', 'configureCircleLimits', 'manage_inventory', 'manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(action)) return decision(false, 'Unknown permission action.'); // CHANGE
      const accessAction = ['manageAccess', 'transferOwnership', 'manageScopeGrants'].includes(action); // NEW
      if (!snapshot.store.usersEnabled) return decision(!accessAction && !['manage_inventory', 'manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(action)); // NEW
      const account = user(snapshot, actor, at), // NEW
        cell = snapshot.cells[key]; // NEW
      if (!account) return decision(false, 'Log in as an active project user.'); // NEW
      if (action === 'add' && (!cell || cell.root || cell.layer)) return decision(true); // NEW
      if (!cell || cell.root || ['move', 'delete'].includes(action) && cell.layer) return decision(false); // NEW
      if (action === 'reportObservation') return decision(!cell.layer && accessSources(snapshot, actor, key, at).length > 0, 'Garden access is required to report an observation.'); // NEW
      if (action === 'manageTeamMembership') { // CHANGE
        const garden = membershipGarden(snapshot, cell); // CHANGE
        return decision(account.admin || garden && flag(garden, 'garden_module') && authorize(snapshot, actor, 'manageAccess', garden.key, at).allowed, teamMembershipMessage(snapshot)); // CHANGE
      } // CHANGE
      const caps = new Set(effectiveCapabilities(snapshot, actor, key, at)), // NEW
        has = cap => caps.has(cap), // NEW
        unowned = chain(snapshot, key).some(candidate => type(candidate, 'module') && !projectModule(snapshot, candidate) && !candidate.attributes[OWNER]); // NEW
      if (legacyInventoryAuthority && ['manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(action)) return decision(flag(cell, 'garden_module') && (account.admin || cell.attributes[OWNER] === actor || action !== 'publish_csa' && has(action))); // CHANGE: verification of already signed historical decisions only.
      if (['manage_inventory', 'manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(action)) return snapshot.store.projectOwnership === 1
        ? decision(flag(cell, 'garden_module') && account.admin === true, 'Only Project Owners can manage inventory, Exchange and farm shares.')
        : decision(flag(cell, 'garden_module') && cell.attributes[OWNER] === actor, 'Only the current garden owner may manage inventories, Exchange and CSA.'); // CHANGE: coordination and administrator roles confer no business authority.
      if (action === 'configureCircleLimits') return decision(flag(cell, 'garden_module') && (account.admin || cell.attributes[OWNER] === actor)); // NEW
      if (action === 'transferOwnership') return decision(!flag(cell, 'garden_module') && !projectModule(snapshot, cell) && (account.admin || owns(snapshot, key, actor, true)), 'Garden ownership is fixed. Grant garden access to collaborate.'); // CHANGE: shared owner workspaces cannot be reassigned by moving a physical garden.
      if (action === 'manageAccess' || action === 'manageScopeGrants') return decision((action !== 'manageScopeGrants' || !cell.layer && (type(cell, 'module') || type(cell, 'board') || type(cell, 'bed'))) && (account.admin || owns(snapshot, key, actor, true) || has('manage_access'))); // NEW
      if (action === 'delete' && type(cell, 'module')) return decision(account.admin || !projectModule(snapshot, cell) && cell.attributes[OWNER] === actor); // NEW
      if (account.admin) return decision(true); // NEW
      if (['managePlanting','edit','move','delete','moveTask','editTaskDetails'].includes(action)) {
        const group = nearest(snapshot, key, 'planting');
        if (group && (group.attributes[PLOT] || plotIndex(snapshot).beds.has(group.parent))) {
          // A creator stamp cannot keep an expired plot assignment alive.
          if (owns(snapshot, group.parent, actor) || has('manage_scope_content') ||
              has('manage_own_plantings') && group.attributes[OWNER] === actor) return decision(true);
          if (!plantingBed(snapshot, group))
            return decision(false, 'Ask an organizer to confirm which bed contains this planting.');
          return decision(plotAccess(snapshot, actor, snapshot, cell));
        }
        if (type(cell,'task') && action !== 'managePlanting' && plotTask(snapshot, actor, snapshot, cell)) return decision(true);
      }
      if (action === 'createPlanting') return decision(owns(snapshot, key, actor) || has('create_plantings')); // NEW
      if (action === 'managePlanting') { // NEW
        const planting = nearest(snapshot, key, 'planting'); // NEW
        return decision(planting && (owns(snapshot, planting.key, actor) || has('manage_scope_content') || planting.attributes[OWNER] === actor && has('manage_own_plantings'))); // NEW
      } // NEW
      if (action === 'moveTask' || action === 'editTaskDetails') return decision(owns(snapshot, key, actor) || has('manage_scope_content') || nearest(snapshot, key, 'board') && has(action === 'moveTask' ? 'move_tasks' : 'edit_task_details') && ownTask(snapshot, actor, cell)); // NEW
      if (action === 'manageContent') return decision(owns(snapshot, key, actor, true) || has('manage_scope_content')); // NEW
      if (action === 'add') return decision(type(cell, 'module') && !projectModule(snapshot, cell) && !cell.attributes[OWNER] || owns(snapshot, key, actor) || has('manage_scope_content')); // NEW
      if (action === 'delete') return decision(unowned || owns(snapshot, key, actor) || authorize(snapshot, actor, 'managePlanting', key, at).allowed || has('manage_scope_content')); // NEW
      if (action === 'edit' || action === 'move') { // NEW
        if (unowned || owns(snapshot, key, actor)) return decision(true); // NEW
        if (type(cell, 'task')) return authorize(snapshot, actor, action === 'move' ? 'moveTask' : 'editTaskDetails', key, at); // NEW
        if (nearest(snapshot, key, 'planting')) return authorize(snapshot, actor, 'managePlanting', key, at); // NEW
        return decision(has('manage_scope_content')); // NEW
      } // NEW
      return decision(false, 'Unknown permission action.'); // NEW
    } catch (_) { // NEW
      return decision(false, 'Invalid permission data.'); // NEW
    } // NEW
  } // NEW
  /** Coordination rank is intentionally broader than authorization of a particular content change. */ // NEW
  function authority(snapshot, actor, key, at) { // NEW
    const account = user(snapshot, actor, at) || (snapshot.store.invites || []).some(invite => invite.pendingUserId === actor && invite.status === 'pending' && invite.expiresAt > at) && { // NEW
      id: actor // NEW
    }; // NEW
    if (!account) return 0; // NEW
    if (account.admin) return 4; // NEW
    if (key === '*') return 0; // NEW
    const target = snapshot.cells[key];
    if (type(target,'planting') && (target.attributes[PLOT] || plotIndex(snapshot).beds.has(target.parent)) &&
        !authorize(snapshot,actor,'managePlanting',key,at).allowed) return 0;
    if (target && (type(target,'planting') || type(target,'task')) && plotAccess(snapshot,actor,snapshot,target)) return 1;
    // Shared parents are reserved for inserts. Holding a container does not grant content access.
    const board = target && (type(target,'board') ? target : target.attributes.lane_key && snapshot.cells[target.parent]);
    const garden = wholeGarden(target) ? target : board && boardGarden(snapshot,board);
    if (garden && !owns(snapshot,key,actor) && !directCapabilities(snapshot,actor,key).length &&
        plotIndex(snapshot).beds.get(garden.key)?.some(bed => bedGrant(snapshot,actor,bed))) return 1;
    if (owns(snapshot, key, actor)) return 3; // NEW
    const caps = directCapabilities(snapshot, actor, key); // NEW
    if (caps.includes('manage_scope_content')) return 2; // NEW
    const cell = snapshot.cells[key]; // NEW
    return caps.some(cap => CAPABILITIES.slice(0, 4).includes(cap)) || chain(snapshot, key).some(candidate => type(candidate, 'module') && !projectModule(snapshot, candidate) && !candidate.attributes[OWNER]) || cell && !cell.vertex && !cell.edge ? 1 : 0; // NEW
  } // NEW
  const changedAttributes = (before, after) => [...new Set([...Object.keys(before?.attributes || {}), ...Object.keys(after?.attributes || {})])].filter(name => before?.attributes[name] !== after?.attributes[name]); // NEW
  /** Compute actual object effects instead of trusting a command label or an internal-change flag. */ // NEW
  function changes(before, after) { // NEW
    return [...new Set([...Object.keys(before.cells), ...Object.keys(after.cells)])].map(key => ({ // NEW
      key, // NEW
      before: before.cells[key], // NEW
      after: after.cells[key] // NEW
    })).filter(change => !equal(change.before, change.after)); // NEW
  } // NEW
  /** Validate roster transitions using prior authority, including the narrow invitation bootstrap. */ // NEW
  function rosterChangeAllowed(before, after, actor, at) { // NEW
    const a = before.store, // NEW
      b = after.store; // NEW
    if (equal(a, b)) return true; // NEW
    if (!invitationRosterAllowed(before, after, actor, at)) return false;
    if (a.projectOwnership !== b.projectOwnership) return false;
    if (a.usersEnabled && !b.usersEnabled) return false; // CHANGE: managed membership cannot be switched off through a roster edit.
    const identities = new Set(), previous = new Map((a.users || []).map(entry => [entry.id, entry])); // CHANGE
    if ((a.users || []).some(entry => entry.portableIdentityId && !(b.users || []).some(next => next.id === entry.id && next.portableIdentityId === entry.portableIdentityId))) return false; // CHANGE: retain verified bindings, including suspended members.
    for (const entry of b.users || []) { // CHANGE
      if (entry.projectProfile !== undefined) { try { if (!root.TrellisPersonalProfile || !equal(entry.projectProfile, root.TrellisPersonalProfile.snapshot(entry.projectProfile))) return false; } catch (_) { return false; } } // NEW: shared snapshots cannot smuggle private image sources or invalid contact values.
      const prior = previous.get(entry.id), core = root.TrellisPersonalProfile; // NEW
      if (prior?.disabled && !entry.disabled) { // NEW
        const expected = reactivationReview(before, actor, entry.id, at), suspended = { ...after, store: { ...b, users: (b.users || []).map(value => value.id === entry.id ? { ...value, disabled: true, reactivationReview: prior.reactivationReview } : value) } }; // NEW
        if (!expected || !equal(entry.reactivationReview, expected) || !equal(reactivationReview(suspended, actor, entry.id, at), expected)) return false; // NEW
      } // NEW
      if (entry.projectProfileRevision !== undefined) { // NEW
        try { if (!equal(entry.projectProfileRevision, core.revision(entry.projectProfileRevision))) return false; } catch (_) { return false; } // NEW
        if (!entry.projectProfile) return false; // NEW
      } // NEW
      if (prior && (!equal(prior.projectProfile, entry.projectProfile) || !equal(prior.projectProfileRevision, entry.projectProfileRevision))) { // NEW
        if (entry.id !== actor || prior.disabled) return false; // NEW
        if (entry.projectProfileRevision !== undefined && core.compareRevisions(entry.projectProfileRevision, prior.projectProfileRevision) < 0) return false; // NEW
        if (prior.projectProfileRevision !== undefined && (entry.projectProfileRevision === undefined || core.compareRevisions(entry.projectProfileRevision, prior.projectProfileRevision) === 0 && !equal(entry.projectProfile, prior.projectProfile))) return false; // NEW
      } // NEW
      if (!previous.has(entry.id) && (typeof entry.portableIdentityId !== 'string' || !entry.portableIdentityId.trim()) || previous.has(entry.id) && String(previous.get(entry.id).portableIdentityId || '') !== String(entry.portableIdentityId || '')) return false; // CHANGE
      if (entry.portableIdentityId && identities.has(entry.portableIdentityId)) return false; // CHANGE
      if (entry.portableIdentityId) identities.add(entry.portableIdentityId); // CHANGE
    } // CHANGE // CHANGE
    if ((a.users || []).some(entry => entry.id === actor && entry.admin && !entry.disabled)) return !(a.users || []).some(entry => entry.admin && !entry.disabled) || (b.users || []).some(entry => entry.admin && !entry.disabled); // NEW
    const fields = new Set(['users', 'pendingUsers', 'invites', 'accessRequests', 'accessMessages']), // NEW
      other = store => Object.fromEntries(Object.entries(store).filter(([key]) => !fields.has(key))); // NEW
    if (!equal(other(a), other(b))) return false; // NEW
    const invite = (a.invites || []).find(entry => entry.pendingUserId === actor && entry.status === 'pending' && entry.expiresAt > at); // NEW
    if (invite && !(a.users || []).some(entry => entry.id === actor)) { // NEW
      const added = (b.users || []).find(entry => entry.id === actor), // NEW
        accepted = (b.invites || []).find(entry => entry.id === invite.id); // NEW
      return !!added && !added.admin && !added.disabled && added.email === invite.email && equal((b.users || []).filter(entry => entry.id !== actor), a.users || []) && equal(b.pendingUsers || [], (a.pendingUsers || []).filter(entry => entry.id !== actor)) && equal((b.invites || []).filter(entry => entry.id !== invite.id), (a.invites || []).filter(entry => entry.id !== invite.id)) && !!accepted && accepted.status === 'accepted' && equal({ // NEW
        ...accepted, // NEW
        status: invite.status // NEW
      }, invite); // NEW
    } // NEW
    // CHANGE: existing members cannot claim or reassign identity bindings.
    const self = (a.users || []).find(entry => entry.id === actor), updatedSelf = (b.users || []).find(entry => entry.id === actor); // NEW
    if (self && !self.disabled && self.projectProfile === undefined && updatedSelf?.projectProfile && equal(updatedSelf, { ...self, projectProfile: updatedSelf.projectProfile }) && equal({ ...b, users: (b.users || []).map(entry => entry.id === actor ? self : entry) }, a)) return true; // CHANGE: sharing cannot alter the member's name, email, disabled state or authority.
    if (self && !self.disabled && self.projectProfile && updatedSelf?.projectProfile && equal(updatedSelf, { ...self, projectProfile: updatedSelf.projectProfile }) && equal({ ...updatedSelf.projectProfile, avatar: self.projectProfile.avatar }, self.projectProfile) && equal({ ...b, users: (b.users || []).map(entry => entry.id === actor ? self : entry) }, a)) return true; // NEW: later self updates may change only the public avatar, never reviewed text or authority.
    if (self && !self.disabled && updatedSelf?.projectProfile && updatedSelf.projectProfileRevision !== undefined && equal(updatedSelf, { ...self, projectProfile: updatedSelf.projectProfile, projectProfileRevision: updatedSelf.projectProfileRevision }) && equal({ ...b, users: (b.users || []).map(entry => entry.id === actor ? self : entry) }, a)) return true; // NEW: full self-profile publication cannot change other membership fields.
    if (!equal(a.users || [], b.users || [])) return false; // NEW
    for (const field of ['accessRequests', 'accessMessages']) { // NEW
      const old = new Map((a[field] || []).map(entry => [entry.id, entry])); // NEW
      if ((b[field] || []).some(entry => !equal(old.get(entry.id), entry) && entry.requesterUserId !== actor && !Object.values(before.cells).some(cell => cell.id === entry.scopeCellId && (user(before, actor, at)?.admin || owns(before, cell.key, actor, true))))) return false; // NEW
      if ((a[field] || []).some(entry => !(b[field] || []).some(next => next.id === entry.id) && entry.requesterUserId !== actor)) return false; // NEW
    } // NEW
    return true; // NEW
  } // NEW
  function invitationAcceptance(before, after, actor, at) { // NEW
    return !(before.store.users || []).some(entry => entry.id === actor) && (before.store.invites || []).some(entry => entry.pendingUserId === actor && entry.status === 'pending' && entry.expiresAt > at) && rosterChangeAllowed(before, after, actor, at); // NEW
  } // NEW
  /** Permission queries derive expiry without performing persistent cleanup. */ // NEW
  function invitationStatus(invite, at) { // NEW
    return invite.status === 'pending' && invite.expiresAt <= at ? 'expired' : invite.status; // NEW
  } // NEW
  /** Validate a whole proposal. All authorization uses the prior snapshot; new grants never authorize sibling effects. */ // NEW
  const transitionEffects = new WeakMap(); // NEW: immutable object effects are independent of actor and time; authorization is still recomputed.
  function transitionContext(before, after, actor, at, options) { // NEW
    let effects; // CHANGE
    if (immutable(before) && immutable(after)) { // NEW
      let targets = transitionEffects.get(before); if (!targets) transitionEffects.set(before, targets = new WeakMap()); // NEW
      effects = targets.get(after); if (!effects) { effects = freeze(changes(before, after)); targets.set(after, effects); } // NEW
    } else effects = changes(before, after); // NEW: mutable callers can never reuse stale effects.
    const policy = options.policy || before, // CHANGE
      account = user(policy, actor, at), // NEW
      setup = !equal(before.store, after.store) && invitationAcceptance(policy, after, actor, at); // NEW
    const created = new Set(), // NEW
      creating = new Set(), // NEW
      can = (action, key) => authorize(policy, actor, action, key, at, options.legacyInventoryAuthority === true).allowed; // NEW
    function createAllowed(key) { // NEW
      if (before.cells[key]) return can('add', key); // NEW
      if (created.has(key)) return true; // NEW
      if (creating.has(key)) return false; // NEW
      const cell = after.cells[key]; // NEW
      if (!cell) return false; // NEW
      creating.add(key); // NEW
      const parent = before.cells[cell.parent], // NEW
        container = after.cells[cell.parent]; // NEW
      const permitted = parent ? can(type(cell, 'planting') ? 'createPlanting' : 'add', parent.key) ||
        (type(cell,'planting') || type(cell,'task')) && plotAccess(policy,actor,after,cell)
        : container ? (!type(container,'task') || account?.admin || can('add',container.parent)) && createAllowed(container.key)
          : !before.store.usersEnabled || !!account?.admin;
      creating.delete(key); // NEW
      if (permitted) created.add(key); // NEW
      return permitted; // NEW
    } // NEW
    const createdPlantings = new Set(effects.filter(effect => !effect.before && type(effect.after, 'planting') && createAllowed(effect.key)).map(effect => effect.key)); // NEW
    const presentationGardens = new Set(); // NEW
    for (const effect of effects) if (effect.before && effect.after) { // NEW
      const fields = changedAttributes(effect.before, effect.after), // NEW
        garden = nearest(before, effect.key, 'garden_module'); // NEW
      const budget = can('configureCircleLimits', effect.key) && fields.some(name => /^plant_circle_max_/.test(name)); // NEW
      const layout = type(effect.before, 'planting') && can('managePlanting', effect.key) && (!equal(effect.before.geometry, effect.after.geometry) || fields.some(name => /^(spacing_|plant_count|plant_circle_detail_mode$|disabled_|layout_)/.test(name))); // NEW
      if (garden && (budget || layout)) presentationGardens.add(garden.key); // NEW
    } // NEW
    const derivedPlanting = planting => { // NEW
      const garden = planting && nearest(before, planting.key, 'garden_module'); // NEW
      return !!garden && presentationGardens.has(garden.key) && (!plotIndex(policy).beds.get(garden.key)?.some(bed => bedGrant(policy,actor,bed)) || can('managePlanting', planting.key));
    }; // NEW
    const invitation = setup && (policy.store.invites || []).find(invite => invite.pendingUserId === actor && invite.status === 'pending' && invite.expiresAt > at); // NEW
    const invitedScope = id => !!invitation && (invitation.scopeCellIds || []).includes(id); // NEW
    const gardenFor = id => Object.values(policy.cells).find(cell => cell.id === id && flag(cell, 'garden_module')); // NEW
    function roleSynchronization(cell) { // NEW
      const role = cell && chain(after.cells[cell.key] ? after : before, cell.key).find(item => type(item, 'role_card')); // NEW
      if (!role) return false; // NEW
      const oldRole = before.cells[role.key], // NEW
        identity = role.attributes.trellis_role_user_id || oldRole?.attributes.trellis_role_user_id || role.attributes.trellis_role_archived_user_id; // NEW
      const gardenId = role.attributes.trellis_role_garden_module_id || oldRole?.attributes.trellis_role_garden_module_id, // NEW
        garden = gardenFor(gardenId); // NEW
      if (!garden || !identity) return false; // NEW
      if (setup && identity === actor && invitedScope(gardenId)) return true; // NEW
      return can('manageScopeGrants', garden.key) && effects.some(effect => effect.key === garden.key && changedAttributes(effect.before, effect.after).includes(GRANTS) && [...grants(effect.before), ...grants(effect.after)].some(grant => grant.userId === identity)); // NEW
    } // NEW
    function companionSynchronization(cell) { // NEW
      if (!type(cell, 'module')) return false; // NEW
      const garden = gardenFor(cell.attributes.trellis_garden_module_id || cell.attributes.roadmap_garden_module_id); // NEW
      if (!garden || !(setup && invitedScope(garden.id) || effects.some(effect => effect.key === garden.key && changedAttributes(effect.before, effect.after).some(name => name === GRANTS || name === OWNER) && can('manageScopeGrants', garden.key)))) return false; // NEW
      const nextGarden = after.cells[garden.key]; // NEW
      return !!nextGarden && cell.attributes[OWNER] === nextGarden.attributes[OWNER] && equal(parse(cell.attributes[GRANTS], []), parse(companionGrants(nextGarden.attributes[GRANTS]), [])); // CHANGE
    } // NEW
    // A history cancellation must pass the forward creation rules against accepted authority. // NEW
    // Reconstruct only missing insertions. Never grant deletion rights on an accepted object. // NEW
    const cancellations = new Set(); // NEW
    if (options.pendingHistoryKeys?.size) { // NEW
      // Reconstruct pending ancestors only in the forward permission check.
      // They remain untouched in the proposed undo and confer no authority.
      const pending = options.pendingHistoryKeys;
      const prior = snapshot({ ...after, cells: Object.values(after.cells).filter(cell => !pending.has(cell.key) || policy.cells[cell.key]) });
      const creation = transitionContext(prior, before, actor, at, { policy });
      const valid = new Map();
      function verified(cell) {
        if (!valid.has(cell.key)) {
          const retained = after.cells[cell.key];
          valid.set(cell.key, pending.has(cell.key) && !cell.root && !cell.layer &&
            (!retained || equal(retained, cell)) &&
            (!cell.attributes[OWNER] || cell.attributes[OWNER] === actor) &&
            validateObjectChange(creation, { key: cell.key, after: cell }).allowed);
        }
        return valid.get(cell.key);
      }
      for (const { key, before: cell, after: retained } of effects) {
        if (!cell || retained || !pending.has(key) || policy.cells[key]) continue;
        const ancestry = chain(before, key), accepted = ancestry.findIndex(parent => policy.cells[parent.key]);
        if (accepted > 0 && ancestry.slice(0, accepted).every(verified)) cancellations.add(key);
      } // NEW
    } // NEW
    const removed = new Set(effects.filter(effect => effect.before && !effect.after && (cancellations.has(effect.key) || can('delete', effect.key))).map(effect => effect.before.id)); // CHANGE
    return { // NEW
      before, // NEW
      after, // NEW
      actor, // NEW
      at, // NEW
      options, // NEW
      effects, // NEW
      policy, // NEW
      account, // NEW
      setup, // NEW
      can, // NEW
      createAllowed, cancellations, // CHANGE
      createdPlantings, // NEW
      derivedPlanting, // NEW
      removed, // NEW
      roleSynchronization, // NEW
      companionSynchronization // NEW
    }; // NEW
  } // NEW

  /** Inspect one object's actual fields; independent concerns cannot bypass each other's checks. */ // NEW
  function validateObjectChange(context, effect) { // NEW
    const { // NEW
      before, // NEW
      after, // NEW
      actor, // NEW
      at, // NEW
      options, // NEW
      effects, // NEW
      policy, // NEW
      account, // NEW
      setup, // NEW
      can, // NEW
      createAllowed, // NEW
      createdPlantings, // NEW
      derivedPlanting, // NEW
      removed, // NEW
      roleSynchronization, // NEW
      companionSynchronization // NEW
    } = context; // NEW
    const { // NEW
        key, // NEW
        before: old, // NEW
        after: next // NEW
      } = effect, // NEW
      cell = old || next, // NEW
      names = changedAttributes(old, next); // NEW
    // NEW: The project transaction is the only writer of per-garden publication consent.
    const sharing='trellis_geographic_publication', anchor='trellis_geographic_anchor';
    if (names.includes(sharing) || names.includes(anchor) && old?.attributes[sharing]) {
      const owner=policy.store.projectOwnership === 1 ? (account?.admin ? actor : null) : old?.attributes[OWNER];
      if (!old || !flag(old,'garden_module') || !owner || !account || !policy.store.usersEnabled)
        return decision(false,'Publish only from an existing owned garden.');
      if (next && names.includes(anchor) && old.attributes[sharing] && actor!==owner)
        return decision(false,'Only the owner can move a published garden. Withdraw its pin first.');
      const raw=next?.attributes[sharing];
      if (raw) {
        const value=JSON.parse(raw), point=JSON.parse(next.attributes[anchor]);
        // Moving a pin does not issue a new publication grant. Only an unchanged
        // grant in a shared project can retain a different owner's attribution.
        const retained = policy.store.projectOwnership === 1 && raw === old.attributes[sharing] &&
          policy.store.users.some(user => user.id === value.owner);
        if (actor!==owner || (!retained && value.owner!==owner) || value.v!==1 || !value.communityId || typeof value.communityId!=='string' ||
            !['number','string'].includes(typeof value.generation) || !['approximate','exact'].includes(value.visibility) ||
            ![point.lat,point.lng,point.bearing].every(Number.isFinite) || point.v!==1 || Math.abs(point.lat)>85.05112878 || Math.abs(point.lng)>180)
          return decision(false,'Only the current owner can publish a valid garden location.');
      } else if (actor!==owner && !account.admin) return decision(false,'Only the owner or an administrator can withdraw a pin.');
    }
    const ordinary = names.filter(name => !AUDIT.has(name) && name !== STORE && name !== 'createdByUserId'); // NEW
    const invitationRecipients = context.inviteEffects?.get(key); // CHANGE
    if (names.includes(GRANTS) || wholeGarden(old) !== wholeGarden(next)) { // CHANGE
      const nextGrants = grants(next), oldGrants = grants(old); // CHANGE
      if (nextGrants.some(grant => grant.capabilities.includes(COORDINATE) && (!wholeGarden(next) || !grant.userId || grant.subjectType === 'team'))) return decision(false, 'Collaboration coordination requires a personal grant on a whole garden.'); // CHANGE
      const prior = coordinationGrantees(old), later = coordinationGrantees(next); // CHANGE
      if (!equal(prior, later) && !canManageCoordination(policy, actor, key, at) && !(account?.admin && !old)) { // CHANGE
        const changed = [...prior, ...later].filter(id => prior.includes(id) !== later.includes(id)); // CHANGE
        if (!changed.every(id => invitationRecipients?.has(id) && !later.includes(id))) return decision(false, policy.store.projectOwnership === 1 ? 'Only Project Owners can change collaboration coordination.' : 'Only the garden owner or a project admin may change collaboration coordination.'); // CHANGE
      } // CHANGE
      if (next && !companionSynchronization(next)) { // CHANGE
        for (const id of context.pendingRecipients || []) if (!invitationRecipients?.has(id) && !equal(oldGrants.filter(grant => personalGrant(grant, id)), nextGrants.filter(grant => personalGrant(grant, id)))) return decision(false, 'Pending invitation grants can only change through their invitation.'); // CHANGE
      } // CHANGE
    } // CHANGE
    if (old?.attributes.trellis_managed_project_json !== next?.attributes.trellis_managed_project_json) return decision(false, 'Managed-project provenance can change only through project setup, restore or duplication.'); // CHANGE: saving/exporting a copy cannot erase its managed boundary.
    if (old?.attributes.trellis_project_location_json !== next?.attributes.trellis_project_location_json && !account?.admin) return decision(false, policy.store.projectOwnership === 1 ? 'Only Project Owners can change the project city.' : 'Only an administrator may change the project city.'); // NEW
    if (old?.attributes.trellis_project_city_catalog_json !== next?.attributes.trellis_project_city_catalog_json && !account?.admin) return decision(false, policy.store.projectOwnership === 1 ? 'Only Project Owners can edit project city data.' : 'Only an administrator may edit project city data.'); // NEW
    if (old?.attributes.trellis_project_name !== next?.attributes.trellis_project_name && !account?.admin) return decision(false, policy.store.projectOwnership === 1 ? 'Only Project Owners can rename the project.' : 'Only an administrator may rename the project.'); // NEW
    if (old?.attributes.trellis_project_license_json !== next?.attributes.trellis_project_license_json && !account?.admin) return decision(false, policy.store.projectOwnership === 1 ? 'Only Project Owners can change project use.' : 'Only an administrator may change project use.'); // NEW
    if (next && old?.attributes.trellis_comments_json !== next.attributes.trellis_comments_json && (old?.attributes.trellis_comments_json || next.attributes.trellis_comments_json)) { // NEW
      const editable = old ? can('edit', key) : createAllowed(key), // NEW
        nearestOwner = old && owner(before, key); // NEW
      if (!options.commentsChangeAllowed || !options.commentsChangeAllowed(old?.attributes.trellis_comments_json || '', next?.attributes.trellis_comments_json || '', { // NEW
        enabled: !!policy.store.usersEnabled, // NEW
        user: account, // NEW
        editable, canReport: !!old && can('reportObservation', key), // CHANGE
        ownerUserId: nearestOwner?.attributes[OWNER] || '' // NEW
      }, at)) return decision(false, 'The comment change is not permitted.'); // NEW
    } // NEW
    const inventoryFields = names.filter(name => ['trellis_seeds_json', 'equipment_inventory_json'].includes(name)); // CHANGE
    if (!options.legacyInventoryAuthority && !old && next && inventoryFields.length && (!flag(next, 'garden_module') || next.attributes[OWNER] !== actor)) return decision(false, 'Only the garden owner may initialize inventory.'); // CHANGE
    if (!policy.store.usersEnabled) return decision(options.legacyInventoryAuthority || !inventoryFields.some(name => name !== 'trellis_seeds_json' || options.seedChangeAllowed?.(old, next, [name]) !== true), 'Choose an active garden owner before editing inventory.'); // CHANGE
    if (!account && !setup) return decision(false, 'Log in as an active project user.'); // NEW
    if (!account?.admin && !context.cancellations.has(key) && !plotChange(context, old, next))
      return decision(false, 'This change needs access to every affected bed. Ask an organizer to review the plot boundaries and task links.');
    if (!old) { // NEW
      if (cell.attributes.trellis_material_plan_json && (!account?.admin || policy.store.projectOwnership !== 1 || !type(cell,'task')))
        return decision(false, 'Only Project Owners can link material requirements.');
      if (!account?.admin && ['plant_circle_max_per_planting', 'plant_circle_max_total'].some(name => cell.attributes[name] != null && cell.attributes[name] !== (name === 'plant_circle_max_per_planting' ? '200' : '1000'))) return decision(false, 'New gardens may initialize only factory circle limits.'); // NEW
      const planting = nearest(after, key, 'planting'), // NEW
        generated = (type(cell, 'tile') || type(cell, 'summary')) && planting && cell.parent === planting.key && cell.vertex && !cell.edge && !cell.source && !cell.target && (createdPlantings.has(planting.key) || can('managePlanting', planting.key) || derivedPlanting(planting)); // NEW
      const invitedRole = roleSynchronization(cell), // NEW
        companion = companionSynchronization(cell); // CHANGE: generated setup is tied to a validated invitation or authorized garden grant change. // NEW
      const roleGarden = type(cell, 'role_card') && membershipGarden(after, cell); // CHANGE
      const managedRole = roleGarden && can('manageAccess', roleGarden.key) && names.every(name => !PROTECTED.has(name) || ROLE_ASSOCIATION.has(name) || name === OWNER); // CHANGE: a manager may initialize an association, never arbitrary access metadata on a role card.
      if (!generated && !invitedRole && !companion && !createAllowed(key)) return decision(false, 'You cannot create this object.'); // NEW
      if (names.some(name => PROTECTED.has(name) && name !== OWNER) && !account?.admin && !invitedRole && !companion && !managedRole && !(type(cell, 'module') && (!cell.attributes[OWNER] || cell.attributes[OWNER] === actor))) return decision(false, 'New object access metadata is not authorized.'); // CHANGE
      if (flag(cell, 'garden_module') && policy.store.projectOwnership === 1)
        return decision(account?.admin === true && !cell.attributes[OWNER], 'Only Project Owners can create gardens. Gardens belong to the project.');
      if (flag(cell, 'garden_module') && cell.attributes[OWNER] !== actor) return decision(false, 'New gardens must belong to their creator.'); // CHANGE: administrator authority cannot initialize another owner's workspace.
      if (cell.attributes[OWNER] && cell.attributes[OWNER] !== actor && !account?.admin && !invitedRole && !companion) return decision(false, 'New objects cannot claim another user as owner.'); // NEW
      return decision(true); // NEW
    } // NEW
    if (!next) { // NEW
      if (flag(old, 'garden_module') && (policy.store.projectOwnership === 1 ? !account.admin : old.attributes[OWNER] !== actor)) return decision(false, 'Only the garden owner may remove a garden.'); // CHANGE: deletion cannot indirectly remove another owner's workspace obligations.
      if (!options.legacyInventoryAuthority && ['trellis_seeds_json', 'equipment_inventory_json'].some(name => old.attributes[name]) && !can('manage_inventory', key)) return decision(false, 'Only the garden owner may remove inventory.'); // CHANGE: deleting a cell cannot bypass the stock-management boundary.
      if ((type(old, 'tile') || type(old, 'summary')) && derivedPlanting(nearest(before, key, 'planting'))) return decision(true); // NEW
      if (!context.cancellations.has(key) && !can('delete', key)) return decision(false, 'You cannot delete this object.'); // CHANGE
      return decision(true); // NEW
    } // NEW
    const selfClaim = type(old, 'module') && !projectModule(policy, old) && !policy.cells[key]?.attributes[OWNER] && next.attributes[OWNER] === actor; // NEW
    if (policy.store.projectOwnership === 1 && (flag(old, 'garden_module') !== flag(next, 'garden_module') ||
        flag(old, 'garden_module') && names.includes(OWNER))) return decision(false, 'Gardens belong to the project.');
    if (flag(old, 'garden_module') && old.attributes[OWNER] && old.attributes[OWNER] !== next.attributes[OWNER]) return decision(false, 'Garden ownership is fixed. Grant garden access to collaborate.'); // CHANGE: also fence direct saves and removal of the owner attribute.
    const roleSync = roleSynchronization(next) && names.every(name => /^trellis_role_/.test(name) || name === 'linkedTo' || AUDIT.has(name)); // NEW
    const companionSync = companionSynchronization(next) && names.every(name => ACCESS.has(name) || name === OWNER || AUDIT.has(name)); // NEW
    const invitationLinks = setup && contentLinksAllowed(old, next); // NEW
    function contentLinksAllowed(oldCell, nextCell) { // NEW
      return names.every(name => name === 'linkedTo' || name === 'trellis_team_module_id' || AUDIT.has(name)) && links(oldCell).every(id => links(nextCell).includes(id)) && links(nextCell).filter(id => !links(oldCell).includes(id)).every(id => { // NEW
        const linked = related(after, nextCell, id); // NEW
        return linked && (roleSynchronization(linked) || companionSynchronization(linked)); // NEW
      }) && (!names.includes('trellis_team_module_id') || companionSynchronization(related(after, nextCell, nextCell.attributes.trellis_team_module_id))); // NEW
    } // NEW
    for (const name of names.filter(name => PROTECTED.has(name) && name !== STORE && !roleSync && !companionSync && !invitationLinks)) { // NEW
      if (name === GRANTS && invitationRecipients) { // CHANGE
        const other = item => parse(item?.attributes[GRANTS], []).filter(grant => ![...invitationRecipients].some(id => personalGrant(grant, id))); // CHANGE
        if (equal(other(old), other(next))) continue; // CHANGE
      } // CHANGE
      if (name === OWNER ? !selfClaim && !can('transferOwnership', key) : name === 'trellis_role_user_id' ? !can('manageTeamMembership', key) : ACCESS.has(name) ? !can('manageScopeGrants', key) : !can('manageAccess', key)) return decision(false, 'Ownership and access changes are not authorized.'); // CHANGE
      if (name === OWNER && next.attributes[OWNER] && !(after.store.users || []).some(entry => entry.id === next.attributes[OWNER] && !entry.disabled)) return decision(false, 'The new owner must be active.'); // NEW
    } // NEW
    if (names.some(name => name === 'plant_circle_max_per_planting' || name === 'plant_circle_max_total') && !can('configureCircleLimits', key)) return decision(false, policy.store.projectOwnership === 1 ? 'Only Project Owners can configure circle limits.' : 'Only the garden owner or an administrator may configure circle limits.'); // NEW
    if (names.includes('createdByUserId') && !can('manageContent', key)) return decision(false, 'You cannot change task authorship.'); // NEW
    const content = ordinary.filter(name => !PROTECTED.has(name)); // NEW
    const structure = ['style', 'geometry', 'source', 'target', 'collapsed', 'visible', 'order', 'vertex', 'edge', 'root', 'layer', 'model', 'modelContent', 'valueContent'].some(name => !equal(old[name], next[name])); // NEW
    const moved = old.parent !== next.parent; // NEW
    if (moved && !(type(old, 'task') ? can('moveTask', key) : can('delete', key) && (before.cells[next.parent] ? can('add', next.parent) : createAllowed(next.parent)))) return decision(false, 'You cannot move this object between these scopes.'); // NEW
    // Object badges describe restored content; the signed proposal identifies its current author. // CHANGE
    if (names.some(name => AUDIT.has(name)) && !content.length && !structure && !can('edit', key) && !derivedPlanting(nearest(before, key, 'planting')) && equal(before.store, after.store) && !roleSync && !companionSync && !invitationLinks) return decision(false, 'Actor metadata cannot authorize an otherwise forbidden edit.'); // NEW
    if (!content.length && !structure || !structure && (roleSync || companionSync || invitationLinks)) return decision(true); // CHANGE // NEW
    const planting = nearest(before, key, 'planting'); // NEW
    const navigationCleanup = content.length > 0 && content.every(name => name === 'linkedTo' && links(next).every(id => links(old).includes(id)) && links(old).every(id => links(next).includes(id) || removed.has(id)) || name === 'roadmap_task_ids_json' && parse(next.attributes[name], []).every(id => parse(old.attributes[name], []).includes(id)) && parse(old.attributes[name], []).every(id => parse(next.attributes[name], []).includes(id) || removed.has(id)) || ['roadmap_source_object_id', 'roadmap_source_board_id'].includes(name) && !next.attributes[name] && removed.has(old.attributes.roadmap_source_object_id)); // NEW
    const sourceObject = related(before, old, old.attributes.roadmap_source_object_id), // NEW
      nextSource = sourceObject && after.cells[sourceObject.key]; // NEW
    const oldBoard = sourceObject && nearest(before, sourceObject.key, 'board'), // NEW
      nextBoard = nextSource && nearest(after, nextSource.key, 'board'); // NEW
    const movedSource = sourceObject && effects.some(move => move.before && move.after && move.before.parent !== move.after.parent && chain(before, sourceObject.key).some(ancestor => ancestor.key === move.key) && can('delete', move.key) && can('add', move.after.parent)); // NEW
    const navigationTransfer = content.length === 1 && content[0] === 'roadmap_source_board_id' && oldBoard && nextBoard && oldBoard.key !== nextBoard.key && oldBoard.parent === nextBoard.parent && old.attributes.roadmap_source_board_id === oldBoard.id && next.attributes.roadmap_source_board_id === nextBoard.id && movedSource; // NEW
    const membershipLink = type(old, 'role_card') && content.length === 1 && content[0] === 'linkedTo' && links(old).every(id => links(next).includes(id)) && links(next).filter(id => !links(old).includes(id)).every(id => { // NEW
      const board = related(before, old, id), // NEW
        nextBoard = board && after.cells[board.key]; // NEW
      return type(board, 'board') && can('manageAccess', board.key) && links(nextBoard).includes(old.id); // NEW
    }); // NEW
    if (content.includes('trellis_material_usage_json') && (!type(old,'task') || policy.store.projectOwnership !== 1 ||
        (!old.attributes.trellis_material_plan_json && !next.attributes.trellis_material_plan_json)))
      return decision(false, 'Link a project material to the task before recording usage.');
    if (content.includes('trellis_material_plan_json') && (!account?.admin || policy.store.projectOwnership !== 1 || !type(old,'task')))
      return decision(false, 'Only Project Owners can link material requirements.');
    if (!structure && content.length && options.seedChangeAllowed?.(old, next, content) === true) return decision(true); // NEW: independently verified sowing effects only.
    if (!options.legacyInventoryAuthority && content.some(name => name === 'equipment_inventory_json' || name === 'trellis_seeds_json' && options.seedChangeAllowed?.(old, next, [name]) !== true) && !can('manage_inventory', key)) return decision(false, 'Only the current garden owner may edit inventory.'); // CHANGE: derived sowing accounting above remains independently validated.
    if (!structure && content.length && options.referenceChangeAllowed?.(old, next, content) === true) return decision(true); // NEW: the host independently validates these exact domain fields.
    if (!structure && (navigationTransfer || membershipLink)) return decision(true); // NEW
    const derived = planting && derivedPlanting(planting) && content.every(name => PRESENTATION.has(name)) && !structure; // CHANGE
    const generatedStructure = ['parent', 'source', 'target', 'collapsed', 'visible', 'order', 'vertex', 'edge', 'root', 'layer', 'model', 'modelContent', 'valueContent'].every(name => equal(old[name], next[name])); // NEW: generated presentation cannot alter relationships, object types or hidden payloads.
    if ((type(old, 'tile') || type(old, 'summary')) && planting && old.parent === planting.key && generatedStructure && derivedPlanting(planting)) return decision(true); // CHANGE: only direct generated children may receive derived value/style/geometry changes.
    if (!structure && (navigationCleanup || derived)) return decision(true); // NEW
    if (type(old, 'task') && plotTask(policy,actor,policy,old) && plotTask(policy,actor,after,next) &&
        content.every(name => TASK_DETAILS.has(name) || TASK_WORKFLOW.has(name) ||
          ['linkedTo','badge','badges_html','base_start','base_end','task_assignee_role_ids_json','task_assignee_team_ids_json'].includes(name))) return decision(true);
    if (!structure && type(old, 'task') && content.length && content.every(name => TASK_WORKFLOW.has(name)) && can('moveTask', key)) return decision(true); // NEW: completion and reopening use the existing task-movement permission.
    if (!structure && type(old, 'task') && content.length && content.every(name => TASK_WORKFLOW.has(name) && can('moveTask', key) || TASK_DETAILS.has(name) && can('editTaskDetails', key))) return decision(true); // NEW: quantity corrections and completion may share one save; each field still requires its existing permission.
    if (content.length && !(content.every(name => name === 'trellis_comments_json') && can('reportObservation', key) || (type(old, 'task') ? content.every(name => TASK_DETAILS.has(name)) && can('editTaskDetails', key) || can('manageContent', key) : planting ? can('managePlanting', key) : can('edit', key)))) return decision(false, 'You cannot change this object content.'); // NEW
    if (structure && !can('move', key)) return decision(false, 'You cannot change this object structure.'); // NEW

    return decision(true); // NEW
  } // NEW

  /** Profile publication may refresh only canonical personal labels on the author's existing linked cards. */ // NEW
  function profileLabelChange(before, after, actor, effect) { // NEW
    const old = effect.before, next = effect.after, core = root.TrellisPersonalProfile; if (!old || !next || !core) return false; // NEW
    const role = flag(old, 'role_card') ? old : before.cells[old.parent], member = after.store.users?.find(user => user.id === actor && !user.disabled); // NEW
    if (!role || role.attributes.trellis_role_user_id !== actor || member?.projectProfileRevision === undefined) return false; // NEW
    const key = Object.entries(core.fields).find(([field]) => flag(old, field))?.[1]; // NEW
    const raw = cell => cell?.attributes?.label ?? cell?.model?.value ?? ''; // NEW
    const title = Object.values(before.cells).find(cell => cell.parent === role.key && flag(cell, 'role_title')); // NEW
    const expected = key ? core.label(member.projectProfile[key]) : old === role ? core.roleSummary(member.projectProfile.displayName, core.plainLabel(raw(title))) : null; if (expected === null || raw(next) !== expected) return false; // NEW
    const strip = cell => ({ ...cell, attributes: Object.fromEntries(Object.entries(cell.attributes).filter(([name]) => name !== 'label')), model: Object.fromEntries(Object.entries(cell.model || {}).filter(([name]) => name !== 'value')) }); // NEW
    return equal(strip(old), strip(next)); // NEW
  } // NEW
  /** Borrow policy hold authority only for one active member's complete profile publication. */ // NEW
  function selfProfilePublication(before, after, actor, at = 0) { // NEW
    const self = before.store.users?.find(user => user.id === actor && !user.disabled), next = after.store.users?.find(user => user.id === actor); // NEW
    if (!self || !next?.projectProfile || next.projectProfileRevision === undefined || !rosterChangeAllowed(before, after, actor, at)) return false; // NEW
    if (!equal(next, { ...self, projectProfile: next.projectProfile, projectProfileRevision: next.projectProfileRevision }) || !equal({ ...after.store, users: after.store.users.map(user => user.id === actor ? self : user) }, before.store)) return false; // NEW
    return changes(before, after).every(effect => profileLabelChange(before, after, actor, effect)); // NEW
  } // NEW

  /** Orchestrate whole-proposal authorization; a failed object rejects every effect. */ // NEW
  function validateTransition(before, after, actor, at, options = {}) { // NEW
    try {
      const alertLinks = new Set(); // NEW
      for (const cell of Object.values(after.cells)) { // NEW
        const raw = cell.attributes.trellis_alert_source_json; if (!raw) continue; // NEW
        const source = JSON.parse(raw); // NEW
        if (!type(cell, 'task') || Object.keys(source).sort().join(',') !== 'alertId,objectId' || ![source.alertId, source.objectId].every(value => typeof value === 'string' && value.length > 0 && value.length <= 160) || alertLinks.has(JSON.stringify([source.objectId, source.alertId]))) return decision(false, 'An alert may have only one linked task.'); // NEW
        alertLinks.add(JSON.stringify([source.objectId, source.alertId])); // NEW
      } // NEW // NEW
      const context = transitionContext(before, after, actor, at, options); // NEW
      const storeChanged = !equal(before.store, after.store); // CHANGE
      if (storeChanged && !rosterChangeAllowed(context.policy, after, actor, at)) return decision(false, 'The roster change is not authorized.'); // CHANGE
      context.inviteEffects = storeChanged ? invitationGrantEffects(before, after) : new Map(); // CHANGE
      if (!context.inviteEffects) return decision(false, 'The invitation and its selected grants must match.'); // CHANGE
      context.pendingRecipients = new Set([...(before.store.invites || []), ...(after.store.invites || [])].filter(invite => invite.status === 'pending').map(invite => invite.pendingUserId)); // CHANGE
      const membership = analyzeMembershipTransition(before, after, actor, at, options); // CHANGE
      if (!membership.allowed) return decision(false, membership.reason); // CHANGE
      if (!membership.automatic && membership.accessChanges.length) options.onMembershipReview?.(membership); // NEW: surface the validated proposal without rescanning the graph.
      for (const effect of context.effects) { // NEW
        if (options.removedReviewPageContainer?.(effect)) continue; // NEW: the trusted XML adapter limits this exception to mechanical containers of fully removed pages in audited administrator reversals.
        const field = effect.before, owner = field && before.cells[field.parent], key = field && Object.entries(root.TrellisPersonalProfile?.fields || {}).find(([name]) => flag(field, name))?.[1]; // NEW
        const member = owner && after.store.users?.find(user => user.id === owner.attributes.trellis_role_user_id); // NEW
        if (key && member?.projectProfileRevision !== undefined && effect.after && (field.attributes.label !== effect.after.attributes.label || field.model?.value !== effect.after.model?.value) && !profileLabelChange(before, after, actor, effect)) return decision(false, 'Linked personal details can change only through their owner profile.'); // NEW
        const result = profileLabelChange(before, after, actor, effect) ? decision(true) : validateObjectChange(context, effect); // CHANGE // NEW
        if (!result.allowed) return { ...result, key: effect.key, properties: [...new Set([...Object.keys(effect.before || {}), ...Object.keys(effect.after || {})])].filter(name => !equal(effect.before?.[name], effect.after?.[name])) }; // CHANGE: diagnostics expose property names, never private values.
      } // NEW
      return decision(true); // NEW
    } catch (_) { // NEW
      return decision(false, 'Invalid permission data or proposal.'); // NEW
    } // NEW
  } // NEW
  /** Preflight only new native objects, using prior parent authority. Final whole-transaction validation remains mandatory. */ // NEW
  const pendingContexts = new WeakMap(); // NEW
  function authorizePendingCreation(before, after, actor, action, key, at, options = {}) { // NEW
    try { // NEW
      const policy = options.policy || before; // NEW
      const taskInitialization = ['moveTask', 'editTaskDetails'].includes(action) && type(after.cells[key], 'task'); // CHANGE: generated task reflow is initialization until its creation is accepted.
      const plantingManagement = action === 'managePlanting' && !!nearest(after, key, 'planting'); // CHANGE: scheduling requires a real planting, including when querying generated descendants.
      const plantingCreation = action === 'createPlanting' && after.cells[key] && flag(after.cells[key], 'garden_module'); // NEW: only an actual garden can host new plantings.
      const plantingAction = plantingManagement || plantingCreation; // NEW
      if ((!taskInitialization && !plantingAction && !['edit', 'move', 'add', 'transferOwnership', 'manageAccess', 'manageScopeGrants', 'manageTeamMembership', 'configureCircleLimits', 'manage_inventory', 'manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(action)) || before.cells[key] || policy.cells[key] || !after.cells[key]) return decision(false); // CHANGE
      if (action === 'manageTeamMembership' && policy.store.usersEnabled) { // CHANGE
        const account = user(policy, actor, at), garden = membershipGarden(after, after.cells[key]); // CHANGE
        if (!account || !account.admin && (!garden || !authorize(policy, actor, 'manageAccess', garden.key, at).allowed)) return decision(false, teamMembershipMessage(policy)); // CHANGE: creation authority cannot substitute for membership authority.
      } // CHANGE
      let context; // CHANGE
      if (immutable(before) && immutable(after) && immutable(policy) && Object.keys(options).every(name => name === 'policy')) { // NEW: callbacks may depend on arbitrary time and never enter this cache.
        let cached = pendingContexts.get(after); // NEW
        if (!cached || cached.before !== before || cached.policy !== policy || cached.actor !== actor || at < cached.at || at >= cached.expires) { // NEW
          const expires = [before, after, policy].flatMap(snapshot => snapshot.store.invites || []).reduce((next, invite) => Number.isFinite(invite.expiresAt) && invite.expiresAt > at ? Math.min(next, invite.expiresAt) : next, Infinity); // NEW: invitation expiry is the only time boundary in callback-free creation checks.
          cached = { before, policy, actor, at, expires, context: transitionContext(before, after, actor, at, Object.freeze({ policy })) }; pendingContexts.set(after, cached); // NEW: caller-owned option objects cannot mutate cached validation rules.
        } // NEW
        context = cached.context; // NEW: reuse structural provenance, never a renderer assertion of authority.
      } else context = transitionContext(before, after, actor, at, options); // NEW
      const pendingAncestry = []; // CHANGE: collect only the new objects whose actual creation was validated below.
      for (const cell of chain(after, key)) { // NEW
        if (before.cells[cell.key] || policy.cells[cell.key]) break; // NEW
        const result = validateObjectChange(context, { key: cell.key, after: cell }); // NEW
        if (!result.allowed) return result; // NEW
        if (plantingAction) { // CHANGE: pending grants never supply creation or management authority.
          const attributes = { ...cell.attributes }; delete attributes[GRANTS]; // CHANGE
          pendingAncestry.push({ ...cell, attributes }); // CHANGE
        } // CHANGE
      } // NEW
      if (plantingAction) { // CHANGE: validateObjectChange above binds a new garden to its authenticated creator.
        if (plantingCreation && !policy.cells[pendingAncestry[pendingAncestry.length - 1]?.parent]) return decision(false); // NEW: detached gardens lack an accepted insertion point.
        if (plantingManagement && plotAccess(policy,actor,after,after.cells[key])) return decision(true);
        const projected = snapshot({ ...policy, cells: [...Object.values(policy.cells), ...pendingAncestry] }); // CHANGE: accepted accounts, memberships and existing ancestry remain authoritative.
        return plantingCreation || nearest(projected, key, 'planting') ? authorize(projected, actor, action, key, at) : decision(false); // CHANGE: apply the saved object's normal policy.
      } // CHANGE
      return decision(true); // NEW
    } catch (_) { return decision(false, 'Invalid pending creation.'); } // NEW
  } // NEW
  root.TrellisPermissionCore = Object.freeze({ // NEW
    CAPABILITIES, // NEW
    COMMENT_RETENTION_MS, parseComments, commentPhotos, observationComment, encodeComments, // CHANGE // NEW
    commentsChangeAllowed, // NEW
    snapshot, // NEW
    authorize, // NEW
    authorizePendingCreation, // NEW
    PLOT, plantingBed, bedGrant, plotAccess, boardGarden,
    effectiveCapabilities, // NEW
    accessSources, membershipAccess, projectRole, ownershipReview, workAccess, reactivationReview, // NEW
    directCapabilities, // NEW
    COORDINATE, grantCapabilities, wholeGarden, coordinatingGrant, coordinationGrantees, canManageCoordination, companionGrants, invitationOptions, canManageInvitation, validatePendingInvitation, invitationCleanupAllowed, // CHANGE
    activeTeams, // NEW
    analyzeMembershipTransition, // CHANGE
    authority, // NEW
    changes, // NEW
    validateTransition, // NEW
    rosterChangeAllowed, selfProfilePublication, // CHANGE
    invitationAcceptance, // NEW
    invitationStatus, // NEW
    type, // NEW
    changedAttributes // NEW
  }); // NEW
})(typeof window !== 'undefined' ? window : globalThis); // NEW
