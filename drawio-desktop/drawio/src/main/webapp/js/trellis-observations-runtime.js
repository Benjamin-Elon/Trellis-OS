/** Object alerts orchestrate existing comment policy, native edit ownership and task commands. */ // NEW
(function (root) { // NEW
  'use strict'; // NEW

  const ATTR = 'trellis_comments_json', // NEW
    ID = 'trellis_field_object_id', // NEW
    SOURCE = 'trellis_alert_source_json'; // NEW
  const attr = (cell, name) => cell?.getAttribute?.(name) || cell?.value?.getAttribute?.(name) || ''; // NEW
  const baseline = item => JSON.stringify({ // NEW
    ...item, // NEW
    photos: [] // NEW
  }); // NEW
  function install(ui) { // NEW
    const graph = ui.editor.graph; // NEW
    if (graph.__trellisObservations) return graph.__trellisObservations; // NEW
    const model = graph.getModel(), // NEW
      policy = () => graph.__trellisUsers || root.Trellis?.users, // NEW
      core = () => root.TrellisDetailsCore; // NEW
    const cells = () => Object.values(model.cells || {}), // NEW
      find = id => cells().find(cell => attr(cell, ID) === id); // NEW
    const commands = () => root.Trellis?.taskCommands; // NEW
    function readable(cell) { // NEW
      const access = policy()?.getAccessSummary(cell); // NEW
      return !!cell && !!(policy()?.isAdmin?.() || access?.effectiveOpen || access?.inheritedAccessGrant || access?.effectiveCapabilities?.length); // NEW
    } // NEW
    function target(cell) { // NEW
      return graph.__trellisPlantingLinking?.normalizeSelection?.(cell) || cell; // NEW
    } // NEW
    function identify(cell) { // NEW
      if (!attr(cell, ID)) { // NEW
        const value = cell.value?.cloneNode?.(true) || mxUtils.createXmlDocument().createElement('object'); // NEW
        if (!cell.value?.cloneNode) value.setAttribute('label', String(cell.value || '')); // NEW
        value.setAttribute(ID, root.crypto.randomUUID()); // NEW
        model.setValue(cell, value); // NEW
      } // NEW
      return attr(cell, ID); // NEW
    } // NEW
    function linkedTask(objectId, alertId, includeHidden = false) { // CHANGE
      const task = cells().find(cell => attr(cell, SOURCE) === JSON.stringify({ objectId, alertId })); // NEW
      return task && (includeHidden || readable(task)) ? task : undefined; // NEW
    } // NEW
    function actor(cell) { // NEW
      return { // NEW
        enabled: policy()?.isEnabled?.(), // NEW
        user: policy()?.getCurrentUser?.(), // NEW
        editable: !!policy()?.canEditCell?.(cell) && graph.isEnabled() && !graph.isCellLocked(cell), // NEW
        canReport: !!policy()?.canReportObservation?.(cell) && graph.isEnabled() && !graph.isCellLocked(cell), // NEW
        ownerUserId: policy()?.getAccessSummary(cell)?.ownerUserId || '' // NEW
      }; // NEW
    } // NEW
    function reject(message, status = 'permission-rejected') { // NEW
      throw Object.assign(Error(message), { // NEW
        observationRejected: true, // NEW
        status // NEW
      }); // NEW
    } // NEW
    /** Capture only readable objects; native publication verifies each discussion against saved XML. */ // NEW
    function snapshot() { // NEW
      const objects = []; // NEW
      for (const cell of cells().filter(cell => cell.vertex && attr(cell, ID) && readable(cell))) { // NEW
        const canonical = target(cell); // NEW
        if (canonical !== cell) continue; // NEW
        let garden = cell; // NEW
        while (garden && attr(garden, 'garden_module') !== '1') garden = model.getParent(garden); // NEW
        const value = actor(cell); // NEW
        objects.push({ // NEW
          id: attr(cell, ID), // NEW
          label: attr(cell, 'title') || attr(cell, 'plant_name') || attr(cell, 'label') || cell.id, // NEW
          gardenId: attr(garden, ID), // NEW
          discussion: attr(cell, ATTR), // NEW
          canReport: !!value.canReport, // NEW
          editable: !!value.editable, // NEW
          ownerUserId: value.ownerUserId // NEW
        }); // NEW
      } // NEW
      const boards = (commands()?.getAlertTaskBoards?.() || []).filter(entry => readable(entry.cell) && policy()?.canAddCell(entry.cell)).map(entry => ({ // NEW
        id: attr(entry.cell, ID), // NEW
        label: attr(entry.cell, 'label') || 'Task board', // NEW
        roles: entry.roles.map(role => ({ // NEW
          id: role.id, // NEW
          label: [role.roleTitle, role.name].filter(Boolean).join(' · ') // NEW
        })) // NEW
      })).filter(board => board.id); // NEW
      const tasks = cells().filter(cell => attr(cell, SOURCE) && readable(cell)).map(cell => ({ // NEW
        id: attr(cell, ID), // NEW
        source: JSON.parse(attr(cell, SOURCE)), // NEW
        title: attr(cell, 'title'), // NEW
        state: attr(cell, 'workflow_state'), // NEW
        canDelete: !!policy()?.canDeleteCell(cell) // NEW
      })); // NEW
      const redirects = Object.fromEntries(cells().filter(cell => attr(cell, ID) && readable(cell) && target(cell) !== cell && attr(target(cell), ID)).map(cell => [attr(cell, ID), attr(target(cell), ID)])); // NEW
      return { // NEW
        version: 1, // NEW
        objects, // NEW
        boards, // NEW
        tasks, // NEW
        redirects // NEW
      }; // NEW
    } // NEW
    /** A command is idempotent by comment identity or source association, never by display name. */ // NEW
    async function apply(objectId, input) { // NEW
      const command = root.TrellisFieldProtocol.alertCommand(input), // NEW
        cell = find(objectId); // NEW
      if (!cell) reject('The original object no longer exists.', 'missing-object'); // NEW
      if (!graph.isEnabled() || graph.isCellLocked(cell)) throw Error('The object is temporarily locked. Retry when its editor is available.'); // NEW
      if (!readable(cell)) reject('You can no longer view this object.'); // NEW
      if (!core()) throw Error('Object details are still loading. Retry when ready.'); // NEW
      const raw = attr(cell, ATTR), // NEW
        records = core().parseComments(raw), // NEW
        alert = records.find(item => item.id === command.alertId), // NEW
        value = actor(cell); // NEW
      if (!['post', 'deleteTask'].includes(command.type) && !alert) reject('The original alert no longer exists.', 'missing-object'); // NEW
      if (command.type === 'createTask') { // NEW
        if (!alert.isAlert) reject('This comment is no longer an alert.', 'superseded'); // NEW
        const existing = linkedTask(objectId, alert.id, true); // NEW
        if (existing && !readable(existing)) reject('The existing follow-up task is unavailable. Ask a garden manager to review it.'); // NEW
        if (existing) return { // NEW
          linkedTaskId: attr(existing, ID) // NEW
        }; // NEW
        const board = find(command.boardId); // NEW
        if (!board || !policy()?.canAddCell(board)) reject('You cannot create tasks on this board.'); // NEW
        const created = await commands()?.createAlertTask?.(board, cell, alert, command); // NEW
        if (!created || !readable(created)) throw Error('Task creation has not been accepted.'); // NEW
        return { // NEW
          linkedTaskId: attr(created, ID) // NEW
        }; // NEW
      } // NEW
      if (command.type === 'deleteTask') { // NEW
        const task = linkedTask(objectId, command.alertId, true); // NEW
        if (!task || attr(task, ID) !== command.linkedTaskId) return { // NEW
          alreadyRemoved: true // NEW
        }; // NEW
        if (!readable(task) || !policy()?.canDeleteCell(task)) reject('You cannot delete the linked task.'); // NEW
        const remove = () => graph.removeCells([task], true); // NEW
        const context = graph.__trellisEditContext; // NEW
        await (context?.apply ? context.apply({ // NEW
          cells: [task], // NEW
          manualSources: [task], // NEW
          includeAncestors: false // NEW
        }, remove) : remove()); // NEW
        if (model.getCell(task.id)) throw Error('Task removal has not been accepted.'); // NEW
        return { // NEW
          removedTaskId: command.linkedTaskId // NEW
        }; // NEW
      } // NEW
      if (command.type !== 'post' && !value.editable) reject('Object-edit access is required to manage this alert.'); // NEW
      if (command.type === 'post' && !value.canReport && !value.editable) reject('You cannot report on this object.'); // NEW
      let action; // NEW
      if (command.type === 'post') { // NEW
        const text = root.document.createElement('div'); // NEW
        text.textContent = command.text || 'Photo observation'; // NEW
        action = { // NEW
          type: 'post', // NEW
          id: command.alertId, // NEW
          html: '<p>' + text.innerHTML.replace(/\n/g, '<br>') + '</p>', // NEW
          isAlert: true, // NEW
          observation: true, // NEW
          observedAt: command.observedAt, // NEW
          photos: command.photos // NEW
        }; // NEW
        if (alert) { // NEW
          if (alert.authorUserId === value.user?.id && alert.html === core().normalizeHtml(action.html) && JSON.stringify(alert.photos || []) === JSON.stringify(command.photos) && alert.observedAt === command.observedAt) return {}; // NEW
          reject('Observation identity is already in use.', 'superseded'); // NEW
        } // NEW
      } else { // NEW
        if (command.type === 'resolve' && alert.resolvedAt !== null || command.type === 'removeAlert' && !alert.isAlert) return {}; // NEW
        if (baseline(alert) !== command.baseline) reject('The alert changed. Review the latest version before retrying.', 'superseded'); // NEW
        action = { // NEW
          type: command.type, // NEW
          id: alert.id, // NEW
          baseline: JSON.stringify(alert) // NEW
        }; // NEW
      } // NEW
      let next; // NEW
      try { // NEW
        next = core().changeComments(raw, action, value); // NEW
      } catch (error) { // NEW
        reject(error.message); // NEW
      } // NEW
      const write = () => { // NEW
        if (attr(cell, ATTR) !== raw) reject('The discussion changed before saving.', 'superseded'); // NEW
        const node = cell.value.cloneNode(true); // NEW
        if (next) node.setAttribute(ATTR, next);else node.removeAttribute(ATTR); // NEW
        model.setValue(cell, node); // NEW
      }; // NEW
      const context = graph.__trellisEditContext; // NEW
      await (context?.apply ? context.apply({ // NEW
        cells: [cell], // NEW
        manualSources: [cell], // NEW
        includeAncestors: false // NEW
      }, write) : write()); // NEW
      if (attr(cell, ATTR) !== next) throw Error('The observation change has not been accepted.'); // NEW
      return {}; // NEW
    } // NEW
    /** A compact accessible desktop form; native task commands remain the mutation owner. */ // NEW
    function dialog(title, build) { // NEW
      const prior = root.document.activeElement, // NEW
        element = root.document.createElement('dialog'), // NEW
        heading = root.document.createElement('h2'), // NEW
        message = root.document.createElement('p'); // NEW
      element.className = 'trellis-observation-dialog'; // NEW
      element.style.cssText = 'max-width:440px;width:calc(100% - 48px);padding:24px;background:var(--trellis-surface-base,#fffdf6);color:var(--trellis-surface-ink,#203d2d);border:1px solid #a9bba1;border-radius:10px;font:14px system-ui;'; // NEW
      heading.textContent = title; // NEW
      message.setAttribute('role', 'status'); // NEW
      element.append(heading); // NEW
      const close = () => { // NEW
        element.close(); // NEW
        element.remove(); // NEW
        prior?.focus?.(); // NEW
      }; // NEW
      const add = (tag, text) => { // NEW
        const item = root.document.createElement(tag); // NEW
        if (text) item.textContent = text; // NEW
        element.append(item); // NEW
        return item; // NEW
      }; // NEW
      const button = (label, action, tooltip) => { // NEW // CHANGE: P2 tooltip scope and prerequisites.
        const item = add('button', label); // NEW
        item.type = 'button'; if (tooltip) item.title = tooltip; // NEW // CHANGE: P2 tooltip scope and prerequisites.
        item.style.cssText = 'padding:10px;margin:8px 8px 0 0;min-height:44px;'; // NEW
        item.onclick = async () => { // NEW
          item.disabled = true; // NEW
          try { // NEW
            await action(); // NEW
          } catch (error) { // NEW
            message.textContent = error.message; // NEW
          } finally { // NEW
            item.disabled = false; // NEW
          } // NEW
        }; // NEW
        return item; // NEW
      }; // NEW
      build({ // NEW
        add, // NEW
        button, // NEW
        close, // NEW
        message // NEW
      }); // NEW
      element.append(message); // NEW
      button('Cancel', close); // NEW
      element.addEventListener('close', () => { // NEW
        element.remove(); // NEW
        prior?.focus?.(); // NEW
      }); // NEW
      root.document.body.append(element); // NEW
      element.showModal(); // NEW
      return element; // NEW
    } // NEW
    function openTask(cell, alert) { // NEW
      cell = target(cell); // NEW
      const id = identify(cell), // NEW
        existing = linkedTask(id, alert.id); // NEW
      if (existing) { // NEW
        graph.setSelectionCell(existing); // NEW
        graph.scrollCellToVisible(existing); // NEW
        return; // NEW
      } // NEW
      for (const entry of commands()?.getAlertTaskBoards?.() || []) if (policy()?.canAddCell(entry.cell)) identify(entry.cell); // NEW
      const available = snapshot().boards; // NEW
      dialog('Create task', ({ // NEW
        add, // NEW
        button, // NEW
        close // NEW
      }) => { // NEW
        add('p', 'From alert · ' + (attr(cell, 'label') || cell.id)); // NEW
        function field(label, tag) { // NEW
          const wrap = add('label', label), // NEW
            input = root.document.createElement(tag); // NEW
          wrap.style.display = 'block'; // NEW
          input.style.cssText = 'display:block;width:100%;box-sizing:border-box;padding:10px;margin:6px 0 12px;'; // NEW
          wrap.append(input); // NEW
          return input; // NEW
        } // NEW
        const title = field('Task title', 'input'), // NEW
          board = field('Board', 'select'), // NEW
          assignee = field('Assign to', 'select'), // NEW
          due = field('Due date (optional)', 'input'); // NEW
        due.type = 'date'; // NEW
        title.maxLength = 120; // NEW
        const text = root.document.createElement('div'); // NEW
        text.innerHTML = core().normalizeHtml(alert.html); // NEW
        title.value = (text.textContent || 'Follow up observation').slice(0, 120); // NEW
        if (available.length !== 1) board.add(new Option('Choose board', '')); // NEW
        for (const item of available) board.add(new Option(item.label, item.id)); // NEW
        const roles = () => { // NEW
          assignee.replaceChildren(new Option('Unassigned', '')); // NEW
          for (const role of available.find(item => item.id === board.value)?.roles || []) assignee.add(new Option(role.label, role.id)); // NEW
        }; // NEW
        board.onchange = roles; // NEW
        roles(); // NEW
        const create = button('Create task', async () => { // NEW
          await apply(id, { // NEW
            type: 'createTask', // NEW
            alertId: alert.id, // NEW
            title: title.value, // NEW
            boardId: board.value, // NEW
            assigneeId: assignee.value, // NEW
            due: due.value // NEW
          }); // NEW
          close(); // NEW
        }); // NEW
        if (!available.length) { // NEW
          create.disabled = true; // NEW
          add('p', 'No eligible board. Configure a task board or request task-creation access.'); // NEW
        } // NEW
      }); // NEW
    } // NEW
    function offerRemoval(cell, alert, action) { // NEW
      const id = identify(cell), // NEW
        task = linkedTask(id, alert.id); // NEW
      if (!task) return action(); // NEW
      dialog('Update alert', ({ // NEW
        add, // NEW
        button, // NEW
        close, // NEW
        message // NEW
      }) => { // NEW
        add('p', 'Also remove the linked task? Keep it to retain its history.'); // NEW
        const label = add('label'), // NEW
          remove = root.document.createElement('input'); // NEW
        remove.type = 'checkbox'; // NEW
        remove.disabled = !policy()?.canDeleteCell(task); label.title = remove.disabled ? 'You do not have permission to delete this linked task.' : 'Also remove this alert’s linked task; keep it to retain its history.'; remove.title = label.title; // NEW // CHANGE: P2 tooltip scope and prerequisites.
        label.append(remove, root.document.createTextNode('Remove linked task')); // NEW
        button('Continue', async () => { // NEW
          const failures = []; // NEW
          try { if (await action() === false) failures.push('The alert change was not accepted.'); } catch (error) { failures.push(error.message); } // NEW
          if (remove.checked) { // NEW
            try { // NEW
              await apply(id, { // NEW
                type: 'deleteTask', // NEW
                alertId: alert.id, // NEW
                baseline: baseline(alert), // NEW
                linkedTaskId: attr(task, ID) // NEW
              }); // NEW
            } catch (error) { // NEW
              failures.push('Task not removed: ' + error.message); // NEW
            } // NEW
          } // NEW
          if (failures.length) { message.textContent = failures.join(' '); return; } // NEW
          close(); // NEW
        }, "Apply the alert change and remove the linked task only if selected."); // NEW // CHANGE: P2 tooltip scope and prerequisites.
      }); // NEW
      return true; // NEW
    } // NEW
    function confirmCompletion(tasks, complete) { // NEW
      const links = tasks.map(task => { // NEW
        try { // NEW
          const source = JSON.parse(attr(task, SOURCE)); // NEW
          const cell = find(source.objectId), // NEW
            alert = cell && core().parseComments(attr(cell, ATTR)).find(item => item.id === source.alertId && item.isAlert && item.resolvedAt === null); // NEW
          return alert ? { // NEW
            task, // NEW
            cell, // NEW
            alert // NEW
          } : null; // NEW
        } catch (_) { // NEW
          return null; // NEW
        } // NEW
      }).filter(Boolean); // NEW
      if (!links.length) return false; // NEW
      dialog('Complete task', ({ // NEW
        add, // NEW
        button, // NEW
        close, // NEW
        message // NEW
      }) => { // NEW
        const choices = links.map(link => { // NEW
          const label = add('label'), // NEW
            resolve = root.document.createElement('input'), // NEW
            remove = root.document.createElement('input'); // NEW
          resolve.type = remove.type = 'checkbox'; // NEW
          label.append(resolve, root.document.createTextNode('Resolve linked alert: ' + (attr(link.cell, 'label') || link.cell.id))); // NEW
          const removal = add('label'); // NEW
          removal.style.display = 'block'; // NEW
          removal.append(remove, root.document.createTextNode('Also remove this task')); // NEW
          remove.disabled = true; removal.title = remove.title = 'Select Resolve linked alert before removing its task.'; // NEW // CHANGE: P2 tooltip scope and prerequisites.
          resolve.onchange = () => { // NEW
            remove.disabled = !resolve.checked || !policy()?.canDeleteCell(link.task); removal.title = remove.title = !resolve.checked ? 'Select Resolve linked alert before removing its task.' : !policy()?.canDeleteCell(link.task) ? 'You do not have permission to delete this linked task.' : 'Also remove the task linked to this resolved alert.'; // NEW // CHANGE: P2 tooltip scope and prerequisites.
            if (remove.disabled) remove.checked = false; // NEW
          }; // NEW
          return { // NEW
            ...link, // NEW
            resolve, // NEW
            remove // NEW
          }; // NEW
        }); // NEW
        button('Complete task', async () => { // NEW
          const errors = []; // NEW
          try { if (!await complete()) errors.push('Task completion was not accepted.'); } catch (error) { errors.push(error.message); } // NEW
          for (const choice of choices.filter(item => item.resolve.checked)) { // NEW
            const id = attr(choice.cell, ID); // NEW
            try { // NEW
              await apply(id, { // NEW
                type: 'resolve', // NEW
                alertId: choice.alert.id, // NEW
                baseline: baseline(choice.alert) // NEW
              }); // NEW
            } catch (error) { // NEW
              errors.push('Alert: ' + error.message); // NEW
            } // NEW
            if (choice.remove.checked) try { // NEW
              await apply(id, { // NEW
                type: 'deleteTask', // NEW
                alertId: choice.alert.id, // NEW
                baseline: baseline(choice.alert), // NEW
                linkedTaskId: attr(choice.task, ID) // NEW
              }); // NEW
            } catch (error) { // NEW
              errors.push('Task removal: ' + error.message); // NEW
            } // NEW
          } // NEW
          if (errors.length) { // NEW
            message.textContent = errors.join(' '); // NEW
            return; // NEW
          } // NEW
          close(); // NEW
        }, "Complete the task and apply the selected linked-alert resolution and task-removal choices."); // NEW // CHANGE: P2 tooltip scope and prerequisites.
      }); // NEW
      return true; // NEW
    } // NEW
    return graph.__trellisObservations = { // NEW
      snapshot, // NEW
      apply, // NEW
      openTask, // NEW
      offerRemoval, // NEW
      confirmCompletion, // NEW
      linkedTask, // NEW
      identify, // NEW
      baseline, // NEW
      target // NEW
    }; // NEW
  } // NEW
  root.TrellisObservationsRuntime = Object.freeze({ // NEW
    install, // NEW
    baseline // NEW
  }); // NEW
})(globalThis); // NEW
