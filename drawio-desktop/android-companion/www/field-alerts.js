/** Field observation screens and signed snapshot materialization; no native graph is reconstructed. */ // NEW
const policy = globalThis.TrellisPermissionCore, // NEW
  protocol = globalThis.TrellisFieldProtocol; // NEW
export const alertBaseline = item => JSON.stringify({ // NEW
  ...item, // NEW
  photos: [] // NEW
}); // NEW
async function hash(value) { // NEW
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join(''); // NEW
} // NEW
/** Accept a snapshot only when all signed pages and photos for that snapshot are available. */ // NEW
export async function materializeObservations(work, records, installed, devices, identity) { // NEW
  if (!work.observations) return work; // NEW
  const extension = work.observations; // NEW
  if (extension.version !== 1 || !Array.isArray(extension.objects) || !Array.isArray(extension.boards) || !Array.isArray(extension.tasks)) throw Error('Unsupported observation snapshot.'); // NEW
  const byRef = new Map(records.filter(record => record.value?.payload?.kind === 'field-observation-data' && devices.has(record.value.payload.author)).map(record => [record.value.payload.ref, record.value])); // NEW
  const cache = new Map(); // NEW
  async function load(ref) { // NEW
    if (!/^[a-f0-9]{64}$/.test(ref)) throw Error('Invalid observation reference.'); // NEW
    if (cache.has(ref)) return cache.get(ref); // NEW
    const record = byRef.get(ref); // NEW
    if (!record) return null; // NEW
    const value = record.payload, // NEW
      device = devices.get(value.author); // NEW
    if (!device || value.identityId !== installed.identityId || value.diagramId !== work.diagramId || value.workerId !== work.workerId || !(await identity.verify(record, device)) || (await hash(identity.canonical(value.data))) !== ref) throw Error('Observation transfer verification failed.'); // NEW
    cache.set(ref, value.data); // NEW
    return value.data; // NEW
  } // NEW
  const objects = []; // NEW
  for (const object of extension.objects) { // NEW
    protocol.identifier(object.id, 'observation object'); // NEW
    const comments = []; // NEW
    if (typeof object.discussion === 'string') { // NEW
      objects.push({ // NEW
        ...object, // NEW
        comments: policy.parseComments(object.discussion) // NEW
      }); // NEW
      continue; // NEW
    } // NEW: portable manual packages embed their complete discussions. // NEW
    if (!Array.isArray(object.pages)) throw Error('Invalid observation pages.'); // NEW
    for (const ref of object.pages) { // NEW
      const page = await load(ref); // NEW
      if (!page) return null; // NEW
      if (page.kind !== 'comments' || page.objectId !== object.id || !Array.isArray(page.comments) || page.comments.length > 20) throw Error('Observation page belongs to another object.'); // NEW
      for (const item of page.comments) { // NEW
        const photos = []; // NEW
        for (const photo of item.photos || []) { // NEW
          const data = await load(photo.ref); // NEW
          if (!data) return null; // NEW
          if (data.kind !== 'photo') throw Error('Invalid observation media.'); // NEW
          photos.push(data.photo); // NEW
        } // NEW
        const version = Object.prototype.hasOwnProperty.call(item, 'observation') ? 3 : 2, // NEW
          candidate = { // NEW
            ...item, // NEW
            photos // NEW
          }; // NEW
        if (version === 2) delete candidate.photos; // NEW
        const validated = policy.parseComments(JSON.stringify({ // NEW
          version, // NEW
          comments: [candidate] // NEW
        }))[0]; // NEW
        comments.push({ // NEW
          ...validated, // NEW
          photos // NEW
        }); // NEW
      } // NEW
    } // NEW
    if (new Set(comments.map(item => item.id)).size !== comments.length) throw Error('Duplicate observation identity.'); // NEW
    objects.push({ // NEW
      ...object, // NEW
      comments // NEW
    }); // NEW
  } // NEW
  return { // NEW
    ...work, // NEW
    observations: { // NEW
      ...extension, // NEW
      objects // NEW
    } // NEW
  }; // NEW
} // NEW
export function createAlertsUI({ // NEW
  main, // NEW
  db, // NEW
  node, // NEW
  button, // NEW
  context, // NEW
  submit, // NEW
  render // NEW
}) { // NEW
  let mode = 'list', // NEW
    selectedTask = '', // NEW
    selectedObject = '', // NEW
    selectedAlert = '', // NEW
    showResolved = false, // NEW
    query = '', // NEW
    owner = '', // NEW
    composing = false; // NEW
  const current = () => context().record; // NEW
  const objectFor = id => current()?.work.observations?.objects.find(item => item.id === (current().work.observations.redirects?.[id] || id)); // NEW
  const linkFor = (objectId, alertId) => current()?.work.observations?.tasks.find(task => task.source.objectId === objectId && task.source.alertId === alertId); // NEW
  function text(html) { // NEW
    return globalThis.TrellisContentPolicy.plainText(html); // NEW
  } // NEW
  function allAlerts() { // NEW
    const record = current(); // NEW
    if (!record) return []; // NEW
    const rows = []; // NEW
    for (const object of record.work.observations?.objects || []) for (const item of object.comments || []) if (item.isAlert) rows.push({ // NEW
      object, // NEW
      item // NEW
    }); // NEW
    for (const operation of [...record.pending.operations, ...(record.failed || [])].filter(op => op.field === 'alert' && op.value.type === 'post')) { // NEW
      const object = objectFor(operation.taskId); // NEW
      if (rows.some(row => row.item.id === operation.value.alertId && row.object.id === operation.taskId)) continue; // NEW
      rows.push({ // NEW
        object: object || { // NEW
          id: operation.taskId, // NEW
          label: operation.objectLabel || 'Location unavailable' // NEW
        }, // NEW
        item: { // NEW
          id: operation.value.alertId, // NEW
          html: operation.value.text, // NEW
          plain: true, // NEW
          photos: operation.value.photos, // NEW
          observedAt: operation.value.observedAt, // NEW
          resolvedAt: null, // NEW
          authorName: 'You', // NEW
          isAlert: true, // NEW
          pending: !operation.outcome, rejected: operation.outcome || null, failedOperationId: operation.outcome ? operation.id : null // CHANGE
        } // NEW
      }); // NEW
    } // NEW
    return rows.sort((a, b) => (b.item.observedAt ?? b.item.createdAt) - (a.item.observedAt ?? a.item.createdAt)); // NEW
  } // NEW
  const titleFor = item => (item.plain ? item.html : text(item.html)).trim() || 'Photo observation'; // NEW
  function pending(objectId, alertId, type) { // NEW
    return current()?.pending.operations.some(op => op.field === 'alert' && op.taskId === objectId && op.value.alertId === alertId && (!type || op.value.type === type)); // NEW
  } // NEW
  function navigate(next, objectId = '', alertId = '') { // NEW
    owner = context().identityId + ':' + current()?.work.diagramId; // NEW
    mode = next; composing = false; // CHANGE
    selectedObject = objectId; // NEW
    selectedAlert = alertId; // NEW
    render(); // NEW
  } // NEW
  function heading(title) { // NEW
    const row = node('div'); // NEW
    row.className = 'row'; // NEW
    row.append(button('Back', () => navigate('list')), node('h2', title)); // NEW
    main.append(row); // NEW
  } // NEW
  function photoView(photo, index) { // NEW
    const image = node('img'); // NEW
    image.src = photo.thumbnail; // NEW
    image.alt = 'Observation photo ' + (index + 1); // NEW
    image.className = 'observation-thumbnail'; // NEW
    const open = button('', () => { // NEW
      const dialog = node('dialog'), // NEW
        full = node('img'); // NEW
      full.src = photo.dataUrl; // NEW
      full.alt = image.alt; // NEW
      full.className = 'observation-full-photo'; // NEW
      const close = button('Close', () => { // NEW
        dialog.close(); // NEW
        dialog.remove(); // NEW
      }); // NEW
      dialog.append(full, close); // NEW
      dialog.addEventListener('close', () => dialog.remove()); // NEW
      document.body.append(dialog); // NEW
      dialog.showModal(); // NEW
    }); // NEW
    open.append(image); // NEW
    return open; // NEW
  } // NEW
  function renderList() { // NEW
    const record = current(); // NEW
    main.replaceChildren(); // NEW
    if (!record?.work.observations) { // NEW
      main.append(node('p', 'Update desktop Trellis and refresh field work to use observations and alerts.')); // NEW
      return; // NEW
    } // NEW
    main.append(node('h2', 'Alerts')); // NEW
    const garden = node('select'); // NEW
    garden.setAttribute('aria-label', 'Garden'); // NEW
    for (const item of context().works) garden.add(new Option(item.work.name || item.work.diagramId, item.work.diagramId)); // NEW
    garden.value = record.work.diagramId; // NEW
    garden.onchange = () => { // NEW
      context().selectWork(garden.value); // NEW
      navigate('list'); // NEW
    }; // NEW
    main.append(garden); // NEW
    const search = node('input'); // NEW
    search.type = 'search'; // NEW
    search.placeholder = 'Search alerts'; // NEW
    search.setAttribute('aria-label', 'Search alerts'); // NEW
    search.value = query; // NEW
    search.className = 'search'; // NEW
    main.append(search); // NEW
    const filters = node('div'); // NEW
    filters.className = 'row'; // NEW
    for (const resolved of [false, true]) { // NEW
      const control = button(resolved ? 'Resolved' : 'Open', () => { // NEW
        showResolved = resolved; // NEW
        render(); // NEW
      }); // NEW
      control.setAttribute('aria-pressed', String(showResolved === resolved)); // NEW
      if (resolved === showResolved) control.className = 'active'; // NEW
      filters.append(control); // NEW
    } // NEW
    main.append(filters); // NEW
    const list = node('section'); // NEW
    main.append(list); // NEW
    function draw() { // NEW
      list.replaceChildren(); // NEW
      const rows = allAlerts().filter(row => row.item.resolvedAt !== null === showResolved && (titleFor(row.item) + ' ' + row.object.label).toLowerCase().includes(query.toLowerCase())); // NEW
      for (const { // NEW
        object, // NEW
        item // NEW
      } of rows) { // NEW
        const card = node('article'); // NEW
        card.className = 'observation-card'; // NEW
        card.append(node('strong', item.rejected ? '⚠ Not accepted' : item.pending ? 'Pending observation' : item.resolvedAt === null ? '⚠ Alert' : 'Resolved alert'), node('h3', titleFor(item).slice(0, 100)), node('p', object.label)); // NEW
        if (item.photos?.length) { // NEW
          const image = node('img'); // NEW
          image.src = item.photos[0].thumbnail; // NEW
          image.alt = 'Observation photo'; // NEW
          image.className = 'observation-thumbnail'; // NEW
          card.append(image); // NEW
        } // NEW
        card.append(node('small', item.rejected ? 'Not accepted · saved on this phone' : item.pending ? 'Saved on this phone · awaiting desktop' : item.authorName + ' · ' + new Date(item.observedAt ?? item.createdAt).toLocaleString())); // NEW
        const task = linkFor(object.id, item.id); // NEW
        card.append(node('p', task ? 'Task linked · ' + task.title : 'No task yet'), button('View observation', () => navigate('detail', object.id, item.id))); // NEW
        list.append(card); // NEW
      } // NEW
      if (!rows.length) list.append(node('p', 'No matching alerts.')); // NEW
    } // NEW
    search.oninput = () => { // NEW
      query = search.value; // NEW
      draw(); // NEW
    }; // NEW
    draw(); // NEW
    const add = button('+ Add observation', () => navigate('capture')); // NEW
    add.className = 'primary wide'; // NEW
    main.append(add); // NEW
    renderOutcomes(main); // NEW
  } // NEW
  function renderOutcomes(parent) { // NEW
    for (const ack of current()?.work.acknowledgments.filter(item => item.field === 'alert' && item.status !== 'applied') || []) { // NEW
      if (current().failed && !current().failed.some(operation => operation.id === ack.id)) continue; // NEW
      const notice = node('p', 'Observation action needs attention: ' + (ack.message || ack.status)); // NEW
      notice.className = 'error'; // NEW
      notice.setAttribute('role', 'status'); // NEW
      parent.append(notice); // NEW
    } // NEW
  } // NEW
  async function renderCapture() { // NEW
    const captured = context(), // NEW
      record = captured.record; // NEW
    main.replaceChildren(); // NEW
    heading('New observation'); // NEW
    const objects = record.work.observations.objects.filter(item => item.canReport || item.editable), // NEW
      key = 'observation-draft:' + captured.identityId + ':' + record.work.diagramId; // NEW
    const draft = (await db.get(key)) || { // NEW
      id: crypto.randomUUID(), // NEW
      objectId: selectedObject, // NEW
      text: '', // NEW
      photos: [], // NEW
      observedAt: Date.now() // NEW
    }; // NEW
    if (mode !== 'capture' || context().identityId !== captured.identityId || current()?.work.diagramId !== record.work.diagramId) return; // NEW
    if (selectedObject && (!draft.objectId || !draft.text && !draft.photos.length)) draft.objectId = selectedObject; // CHANGE: a saved report is never silently moved to another bed. // NEW
    const location = node('select'), // NEW
      label = node('label', 'Location'); // NEW
    label.append(location); // NEW
    location.setAttribute('aria-label', 'Location'); // NEW
    location.add(new Option('Choose location', '')); // NEW
    for (const object of objects) location.add(new Option(object.label, object.id)); // NEW
    location.value = draft.objectId; // NEW
    main.append(label, node('p', 'This observation will appear as an alert.')); // NEW
    const textLabel = node('label', 'What did you notice?'), // NEW
      input = node('textarea'); // NEW
    input.rows = 5; // NEW
    input.maxLength = 4000; // NEW
    input.value = draft.text; // NEW
    textLabel.append(input); // NEW
    main.append(textLabel); // NEW
    const photos = node('div'); // NEW
    photos.className = 'observation-photos'; // NEW
    const status = node('p'); // NEW
    status.setAttribute('role', 'status'); // NEW
    main.append(photos); // NEW
    let writes = Promise.resolve(), // NEW
      pendingDraft = null; // NEW
    const persist = () => { // NEW
      pendingDraft = structuredClone(draft); // NEW
      writes = writes.catch(() => {}).then(async () => { // NEW
        while (pendingDraft) { // NEW
          const value = pendingDraft; // NEW
          pendingDraft = null; // NEW
          await db.put(key, value); // NEW
        } // NEW
      }).catch(error => { // NEW
        status.textContent = 'Draft was not saved: ' + error.message; // NEW
        throw error; // NEW
      }); // NEW
      return writes; // NEW
    }; // NEW
    input.oninput = () => { // NEW
      draft.text = input.value; // NEW
      void persist().catch(() => {}); // NEW
    }; // NEW
    input.oncompositionstart = () => { // NEW
      composing = true; // NEW
    }; // NEW
    input.oncompositionend = () => { // NEW
      composing = false; // NEW
      draft.text = input.value; // NEW
      void persist().catch(() => {}); // NEW
    }; // NEW
    location.onchange = () => { // NEW
      draft.objectId = location.value; // NEW
      selectedObject = location.value; // NEW
      void persist().catch(() => {}); // NEW
    }; // NEW
    function drawPhotos() { // NEW
      photos.replaceChildren(node('p', 'Photos ' + draft.photos.length + ' / 3')); // NEW
      draft.photos.forEach((photo, index) => { // NEW
        const figure = node('div'); // NEW
        figure.append(photoView(photo, index), button('Remove photo', async () => { // NEW
          draft.photos.splice(index, 1); // NEW
          await persist(); // NEW
          drawPhotos(); // NEW
        })); // NEW
        photos.append(figure); // NEW
      }); // NEW
    } // NEW
    drawPhotos(); // NEW
    let processing = false; // NEW
    for (const camera of [true, false]) { // NEW
      const picker = node('input'); // NEW
      picker.type = 'file'; // NEW
      picker.accept = 'image/png,image/jpeg,image/webp'; // NEW
      picker.multiple = !camera; // NEW
      if (camera) picker.setAttribute('capture', 'environment'); // NEW
      picker.hidden = true; // NEW
      picker.onchange = async () => { // NEW
        if (processing) return; // NEW
        processing = true; // NEW
        save.disabled = true; // NEW
        try { // NEW
          if (draft.photos.length + picker.files.length > 3) throw Error('Choose at most three photos.'); // NEW
          for (const file of picker.files) { // NEW
            const photo = await globalThis.TrellisObservationPhotos.normalize(file); // NEW
            if (context().identityId !== captured.identityId || mode !== 'capture') return; // NEW
            draft.photos.push(photo); // NEW
            await persist(); // NEW
          } // NEW
          drawPhotos(); // NEW
        } catch (error) { // NEW
          status.textContent = error.message; // NEW
        } finally { // NEW
          processing = false; // NEW
          save.disabled = false; // NEW
          picker.value = ''; // NEW
        } // NEW
      }; // NEW
      main.append(picker, button(camera ? 'Take photo' : 'Choose photos', () => picker.click())); // NEW
    } // NEW
    main.append(status, node('p', 'Saved on this phone first. Sending waits for a connection; acceptance waits for desktop.')); // NEW
    const save = button('Save observation', async () => { // NEW
      if (composing || processing) return; // NEW
      draft.text = input.value; // NEW
      draft.objectId = location.value; // NEW
      await persist(); // NEW
      protocol.alertCommand({ // NEW
        type: 'post', // NEW
        alertId: draft.id, // NEW
        text: draft.text, // NEW
        photos: draft.photos, // NEW
        observedAt: draft.observedAt // NEW
      }); // NEW
      if (!draft.objectId) throw Error('Choose a location.'); // NEW
      await submit([{ // NEW
        taskId: draft.objectId, // NEW
        field: 'alert', // NEW
        value: { // NEW
          type: 'post', // NEW
          alertId: draft.id, // NEW
          text: draft.text, // NEW
          photos: draft.photos, // NEW
          observedAt: draft.observedAt // NEW
        } // NEW
      }], record); // NEW
      await db.put(key, null); // NEW
      if (context().identityId === captured.identityId) navigate('detail', draft.objectId, draft.id); // NEW
    }); // NEW
    save.className = 'primary wide'; // NEW
    main.append(save, button('Back to alerts', () => navigate('list'))); // NEW
    await persist(); // NEW
  } // NEW
  function renderDetail() { // NEW
    main.replaceChildren(); // NEW
    heading('Observation'); // NEW
    const row = allAlerts().find(row => row.object.id === selectedObject && row.item.id === selectedAlert); // NEW
    if (!row) { // NEW
      main.append(node('p', 'This alert is unavailable or no longer flagged.')); // NEW
      renderOutcomes(main); // NEW
      return; // NEW
    } // NEW
    const { // NEW
      object, // NEW
      item // NEW
    } = row; // NEW
    main.append(node('strong', item.rejected ? 'Saved report · not accepted' : item.pending ? 'Pending observation' : item.resolvedAt === null ? '⚠ Open alert' : 'Resolved alert'), node('h2', titleFor(item).slice(0, 100)), node('p', object.label), node('p', item.authorName + ' · ' + new Date(item.observedAt ?? item.createdAt).toLocaleString())); // NEW
    if (titleFor(item).length > 100) { // NEW
      const note = node('p', titleFor(item)); // NEW
      note.className = 'observation-note'; // NEW
      main.append(note); // NEW
    } // NEW
    const images = node('div'); // NEW
    images.className = 'observation-photos'; // NEW
    item.photos?.forEach((photo, index) => images.append(photoView(photo, index))); // NEW
    main.append(images); // NEW
    if (item.rejected) { // NEW
      main.append(node('p', 'Not accepted: ' + item.rejected), node('p', 'Your report and photos remain saved on this phone.')); // NEW
      main.append(button('Edit and resubmit', async () => { // NEW
        const key = 'observation-draft:' + context().identityId + ':' + current().work.diagramId, existing = await db.get(key); // NEW
        if (existing && (existing.text || existing.photos?.length) && !window.confirm('Replace your current observation draft with this saved report?')) return; // NEW
        const available = objectFor(object.id); await db.put(key, { id: crypto.randomUUID(), objectId: available?.canReport || available?.editable ? object.id : '', text: item.html, photos: item.photos || [], observedAt: item.observedAt }); navigate('capture'); // NEW
      }), button('Discard saved report', async () => { // NEW
        if (!window.confirm('Discard this saved report and its photos from this phone?')) return; // NEW
        const captured = context(), key = 'work:' + captured.identityId + ':' + current().work.diagramId + ':' + current().work.workerId; await db.update(key, record => ({ ...record, failed: (record.failed || []).filter(operation => operation.id !== item.failedOperationId) })); await context().reloadWorks(); navigate('list'); // NEW
      })); return; // NEW
    } // NEW
    if (item.pending) { // NEW
      main.append(node('p', 'Saved on this phone · awaiting desktop acceptance.')); // NEW
      return; // NEW
    } // NEW
    const follow = node('article'), // NEW
      linked = linkFor(object.id, item.id), // NEW
      queued = pending(object.id, item.id); // NEW
    follow.append(node('h3', 'Follow-up'), node('p', linked ? linked.title + ' · ' + linked.state : pending(object.id, item.id, 'createTask') ? 'Task creation awaiting desktop' : 'No linked task')); // NEW
    if (!linked) { // NEW
      const create = button('Create task', () => navigate('task', object.id, item.id)); // NEW
      create.disabled = queued || !current().work.observations.boards.length; // NEW
      follow.append(create); // NEW
      if (!current().work.observations.boards.length) follow.append(node('p', 'No eligible task board. Request task-creation access or configure a board on desktop.')); // NEW
    } // NEW
    if (linked) follow.append(button('Open linked task', () => { // NEW
      selectedTask = linked.id; // NEW
      navigate('linkedTask', object.id, item.id); // NEW
    })); // NEW
    main.append(follow); // NEW
    if (object.editable) for (const [type, label] of item.resolvedAt === null ? [['resolve', 'Resolve alert'], ['removeAlert', 'Remove alert flag']] : [['reopen', 'Reopen alert'], ['removeAlert', 'Remove alert flag'], ...(Date.now() - item.resolvedAt >= policy.COMMENT_RETENTION_MS ? [['delete', 'Delete observation']] : [])]) { // NEW
      const control = button(label, () => moderate(object, item, type)); // NEW
      control.disabled = queued; // NEW
      main.append(control); // NEW
    } // NEW
    if (queued) main.append(node('p', 'Changes saved on this phone · awaiting desktop acceptance.')); // NEW
    renderOutcomes(main); // NEW
  } // NEW
  function moderate(object, item, type) { // NEW
    if (type === 'reopen') return submit([{ // NEW
      taskId: object.id, // NEW
      field: 'alert', // NEW
      value: { // NEW
        type, // NEW
        alertId: item.id, // NEW
        baseline: alertBaseline(item) // NEW
      } // NEW
    }]); // NEW
    confirmation(type === 'resolve' ? 'Resolve alert?' : type === 'delete' ? 'Delete observation?' : 'Remove alert flag?', object, item, async remove => { // NEW
      const commands = [{ // NEW
        taskId: object.id, // NEW
        field: 'alert', // NEW
        value: { // NEW
          type, // NEW
          alertId: item.id, // NEW
          baseline: alertBaseline(item) // NEW
        } // NEW
      }]; // NEW
      const linked = linkFor(object.id, item.id); // NEW
      if (remove && linked) commands.push({ // NEW
        taskId: object.id, // NEW
        field: 'alert', // NEW
        value: { // NEW
          type: 'deleteTask', // NEW
          alertId: item.id, // NEW
          baseline: alertBaseline(item), // NEW
          linkedTaskId: linked.id // NEW
        } // NEW
      }); // NEW
      await submit(commands); // NEW
    }); // NEW
  } // NEW
  function confirmation(title, object, item, action) { // NEW
    const dialog = node('dialog'), // NEW
      heading = node('h2', title), // NEW
      helper = node('p', 'The observation stays in history when resolved or unflagged.'), // NEW
      error = node('p'); // NEW
    error.setAttribute('role', 'status'); // NEW
    dialog.append(heading, helper); // NEW
    const linked = linkFor(object.id, item.id), // NEW
      remove = node('input'); // NEW
    remove.type = 'checkbox'; // NEW
    if (linked) { // NEW
      const label = node('label', 'Remove linked task'); // NEW
      remove.disabled = !linked.canDelete; // NEW
      label.prepend(remove); // NEW
      dialog.append(node('p', linked.title), label, node('small', 'Leave unchecked to keep the task and its history.')); // NEW
    } // NEW
    const confirm = button('Continue', async () => { // NEW
      confirm.disabled = true; // NEW
      try { // NEW
        await action(remove.checked); // NEW
        dialog.close(); // NEW
        dialog.remove(); // NEW
      } catch (failure) { // NEW
        error.textContent = failure.message; // NEW
        confirm.disabled = false; // NEW
      } // NEW
    }); // NEW
    dialog.append(error, confirm, button('Cancel', () => { // NEW
      dialog.close(); // NEW
      dialog.remove(); // NEW
    })); // NEW
    dialog.addEventListener('close', () => dialog.remove()); // NEW
    document.body.append(dialog); // NEW
    dialog.showModal(); // NEW
  } // NEW
  /** Persist the small task form independently from the observation draft. */ // NEW
  async function renderTaskForm() { // NEW
    const captured = context(), record = current(), object = objectFor(selectedObject), item = object?.comments.find(item => item.id === selectedAlert); // NEW
    const key = 'alert-task-draft:' + captured.identityId + ':' + record.work.diagramId + ':' + selectedObject + ':' + selectedAlert; // NEW
    const draft = await db.get(key) || [...(record.failed || [])].reverse().find(operation => operation.taskId === object?.id && operation.value.type === 'createTask' && operation.value.alertId === item?.id)?.value; // NEW
    if (mode !== 'task' || context().identityId !== captured.identityId || current()?.work.diagramId !== record.work.diagramId) return; // NEW
    main.replaceChildren(); heading('Create task'); // NEW
    if (!item) { main.append(node('p', 'The alert is unavailable.')); return; } // NEW
    main.append(node('p', 'From alert · ' + object.label), node('h3', titleFor(item))); // NEW
    function field(label, tag) { const wrap = node('label', label), input = node(tag); wrap.append(input); main.append(wrap); return input; } // NEW
    const title = field('Task title', 'input'), board = field('Board', 'select'), assignee = field('Assign to', 'select'), due = field('Due date (optional)', 'input'); // NEW
    title.value = draft?.title ?? titleFor(item).slice(0, 120); title.maxLength = 120; due.type = 'date'; due.value = draft?.due || ''; // NEW
    const boards = current().work.observations.boards; // NEW
    if (boards.length !== 1) board.add(new Option('Choose board', '')); // NEW
    for (const value of boards) board.add(new Option(value.label, value.id)); // NEW
    if (draft?.boardId) board.value = draft.boardId; // NEW
    const roles = () => { assignee.replaceChildren(new Option('Unassigned', '')); for (const role of boards.find(value => value.id === board.value)?.roles || []) assignee.add(new Option(role.label, role.id)); }; // NEW
    roles(); if (draft?.assigneeId) assignee.value = draft.assigneeId; // NEW
    let writes = Promise.resolve(), saving = false; // NEW
    const persist = () => { const value = { title: title.value, boardId: board.value, assigneeId: assignee.value, due: due.value }; writes = writes.catch(() => {}).then(() => db.put(key, value)); return writes; }; // NEW
    for (const input of [title, assignee, due]) input.oninput = () => { void persist().catch(error => { context().reportError?.(error); }); }; // NEW
    board.onchange = () => { roles(); void persist().catch(error => { context().reportError?.(error); }); }; // NEW
    main.append(node('p', 'Linked to this alert. The alert stays open until resolved.')); // NEW
    const create = button('Create task', async () => { // NEW
      if (saving) return; // NEW
      const value = protocol.alertCommand({ type: 'createTask', alertId: item.id, title: title.value, boardId: board.value, assigneeId: assignee.value, due: due.value }); // NEW
      saving = true; create.disabled = true; // NEW
      try { await persist(); await submit([{ taskId: object.id, field: 'alert', value }], record); await db.put(key, null); navigate('detail', object.id, item.id); } // NEW
      finally { saving = false; create.disabled = false; } // NEW
    }); // NEW
    create.className = 'primary wide'; main.append(create); // NEW
  } // NEW
  function renderLinkedTask() { // NEW
    main.replaceChildren(); // NEW
    heading('Linked task'); // NEW
    const task = (current().display || current().work).tasks.find(task => task.id === selectedTask); // NEW
    if (!task) { // NEW
      main.append(node('p', 'This linked task is unavailable. Refresh field work to get its current details.')); // NEW
      return; // NEW
    } // NEW
    main.append(node('h2', task.title), node('p', task.instructions || ''), node('p', 'Status: ' + task.progress.state)); // NEW
    const controls = node('div'); // NEW
    controls.className = 'row'; // NEW
    for (const state of ['TODO', 'DOING', 'DONE']) { // NEW
      const control = button(state, () => state === 'DONE' ? completeTask(task, () => context().editTask(task.id, 'progress', { // NEW
        state, // NEW
        completedDay: context().day() // NEW
      })) : context().editTask(task.id, 'progress', { // NEW
        state, // NEW
        completedDay: null // NEW
      })); // NEW
      control.disabled = task.canProgress === false; // NEW
      if (state === task.progress.state) control.className = 'active'; // NEW
      controls.append(control); // NEW
    } // NEW
    main.append(controls, button('View originating alert', () => navigate('detail', selectedObject, selectedAlert))); // NEW
    renderOutcomes(main); // NEW
  } // NEW
  function renderAlerts() { // NEW
    const value = context(), // NEW
      key = value.identityId + ':' + value.record?.work.diagramId; // NEW
    if (owner !== key) { // NEW
      owner = key; // NEW
      mode = 'list'; // NEW
      selectedObject = selectedAlert = ''; // NEW
    } // NEW
    if (!value.record) { // NEW
      main.replaceChildren(node('p', 'No field work downloaded yet.')); // NEW
      return; // NEW
    } // NEW
    if (mode === 'capture') return renderCapture(); // NEW
    if (mode === 'detail') return renderDetail(); // NEW
    if (mode === 'task') return renderTaskForm(); // NEW
    if (mode === 'linkedTask') return renderLinkedTask(); // NEW
    return renderList(); // NEW
  } // NEW
  function objectControls(id, parent) { // NEW
    const object = objectFor(id); // NEW
    if (!object) return; // NEW
    const count = allAlerts().filter(row => row.object.id === object.id && row.item.resolvedAt === null).length; // NEW
    parent.append(button('Alerts (' + count + ')', () => { // NEW
      context().showAlerts(); // NEW
      navigate('list'); // NEW
      query = object.label; // NEW
      render(); // NEW
    })); // NEW
    if (object.canReport || object.editable) parent.append(button('Add observation', () => { // NEW
      context().showAlerts(); // NEW
      navigate('capture', object.id); // NEW
    })); // NEW
  } // NEW
  function completeTask(task, complete) { // NEW
    if (document.querySelector('dialog[open]')) return; // NEW: repeated taps cannot create duplicate completion requests.
    const captured = context(), expected = captured.record; // NEW: a confirmation belongs to its initiating identity and garden.
    const linked = current()?.work.observations?.tasks.find(item => item.id === task.id), // NEW
      object = linked && objectFor(linked.source.objectId), // NEW
      item = object?.comments.find(item => item.id === linked.source.alertId && item.isAlert && item.resolvedAt === null); // NEW
    const materials = task.materials || [];
    if (!item && !materials.length) return complete(); // NEW
    const dialog = node('dialog'), // NEW
      resolve = node('input'), // NEW
      remove = node('input'), // NEW
      error = node('p'); // NEW
    resolve.type = remove.type = 'checkbox'; // NEW
    remove.disabled = true; // NEW
    dialog.append(node('h2', 'Complete task'), node('p', task.title)); // NEW
    const resolution = node('label', 'Resolve linked alert'), // NEW
      removal = node('label', 'Also remove this task'); // NEW
    resolution.prepend(resolve); // NEW
    removal.prepend(remove); // NEW
    const inputs = materials.map(line => {
      const label = node('label', line.name + ' · Amount used (' + line.unit + ')'), input = node('input');
      input.type = 'number';
      input.min = '0';
      input.step = line.unit === 'each' ? '1' : 'any';
      input.required = true;
      input.value = task.progress.usage?.find(r => r.id === line.id)?.amount ?? line.amount;
      label.append(input, node('small', line.amount + ' ' + line.unit + ' planned'));
      dialog.append(label);
      return input;
    });
    if (item) dialog.append(resolution, removal, node('small', materials.length ?
      'Sync material usage before removing this task.' : 'Leave removal unchecked to keep its history.')); // NEW
    resolve.onchange = () => { // NEW
      remove.disabled = !!materials.length || !resolve.checked || !linked.canDelete; // NEW
      if (remove.disabled) remove.checked = false; // NEW
    }; // NEW
    const accept = button('Complete task', async () => { // NEW
      accept.disabled = true; // NEW
      try { // NEW
        const usage = materials.map(({id,unit},index) => {
          if (!inputs[index].checkValidity()) throw Error('Check the amount used for ' + materials[index].name + '.');
          return { id, unit, amount:inputs[index].valueAsNumber };
        });
        const commands = [{
          taskId: task.id, // NEW
          field: 'progress', // NEW
          value: { // NEW
            state: 'DONE',
            ...(usage.length ? {usage} : {}),
            completedDay: context().day() // NEW
          } // NEW
        }]; // NEW
        if (resolve.checked) commands.push({ // NEW
          taskId: object.id, // NEW
          field: 'alert', // NEW
          value: { // NEW
            type: 'resolve', // NEW
            alertId: item.id, // NEW
            baseline: alertBaseline(item) // NEW
          } // NEW
        }); // NEW
        if (remove.checked) commands.push({ // NEW
          taskId: object.id, // NEW
          field: 'alert', // NEW
          value: { // NEW
            type: 'deleteTask', // NEW
            alertId: item.id, // NEW
            baseline: alertBaseline(item), // NEW
            linkedTaskId: task.id // NEW
          } // NEW
        }); // NEW
        if (context().identityId !== captured.identityId || current()?.work.diagramId !== expected.work.diagramId || current()?.work.workerId !== expected.work.workerId) throw Error('The selected identity or garden changed. Return to the task and retry.'); // NEW
        await submit(commands, expected); // CHANGE
        dialog.close(); // NEW
        dialog.remove(); // NEW
      } catch (failure) { // NEW
        error.textContent = failure.message; // NEW
        accept.disabled = false; // NEW
      } // NEW
    }); // NEW
    dialog.append(error, accept, button('Cancel', () => { // NEW
      dialog.close(); // NEW
      dialog.remove(); // NEW
    })); // NEW
    dialog.addEventListener('close', () => dialog.remove()); // NEW
    document.body.append(dialog); // NEW
    dialog.showModal(); // NEW
  } // NEW
  return { // NEW
    render: renderAlerts, // NEW
    back() { // NEW
      if (mode === 'list') return false;
      if (composing || ['task','capture'].includes(mode)) {
        if (!window.confirm('Discard your unsaved alert changes?')) return true;
      }
      navigate('list'); return true;
    },
    /** A task may have its own observations and an originating alert on another object. */ // NEW
    taskAlertCount(id) { // NEW
      const linked = current()?.work.observations?.tasks.find(item => item.id === id); // NEW
      return allAlerts().filter(row => row.item.resolvedAt === null && (row.object.id === id || (row.object.id === linked?.source.objectId && row.item.id === linked?.source.alertId))).length; // NEW
    }, // NEW
    taskControls(id, parent) { // NEW
      objectControls(id, parent); // NEW
      const linked = current()?.work.observations?.tasks.find(item => item.id === id); // NEW
      if (linked && objectFor(linked.source.objectId)?.comments.some(item => item.id === linked.source.alertId)) parent.append(button('View originating alert', () => { context().showAlerts(); navigate('detail', linked.source.objectId, linked.source.alertId); })); // NEW
    }, // NEW
    objectControls, objectAlertCount: id => { const object = objectFor(id); return object ? allAlerts().filter(row => row.object.id === object.id && row.item.resolvedAt === null).length : 0; }, // NEW
    completeTask, // NEW
    reset() { // NEW
      owner = ''; composing = false; // CHANGE
      mode = 'list'; // NEW
    }, // NEW
    active: () => ['capture', 'task'].includes(mode) || composing // NEW
  }; // NEW
} // NEW
