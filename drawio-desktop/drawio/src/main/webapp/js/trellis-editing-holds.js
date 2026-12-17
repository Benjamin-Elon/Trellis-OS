/** Request-driven editor lifetimes and the non-modal handoff countdown. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const intersects = (a, b) => a.includes('*') || b.includes('*') || a.some(key => b.includes(key)); // NEW
    /** Freeze the original surface without disabling text selection or allowing its event handlers to submit. */ // CHANGE
    function freezeElement(element, reason) { // CHANGE
        if (!element) return null; // CHANGE
        if (element.__trellisFrozenView) return element.__trellisFrozenView; // CHANGE
        element.dataset.trellisFrozen = 'true'; // CHANGE
        const alert = element.ownerDocument.createElement('div'); alert.setAttribute('role', 'alert'); alert.dataset.trellisFrozenAlert = ''; alert.style.cssText = 'flex-shrink:0;padding:10px;margin:6px 0;border:2px solid #a65b00;background:#fff4d6;color:#452700;white-space:normal;font:13px/1.4 system-ui'; // CHANGE
        const message = element.ownerDocument.createElement('span'), detail = element.ownerDocument.createElement('div'), actions = element.ownerDocument.createElement('div'), failure = element.ownerDocument.createElement('div'); // CHANGE
        actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px'; failure.setAttribute('role', 'status'); alert.append(message, detail, actions, failure); // CHANGE
        const original = new Map(), controls = new Map(); let busy = false, disposed = false; // CHANGE
        if (element.matches('input,textarea,[contenteditable]')) element.parentElement.insertBefore(alert, element); else element.prepend(alert); // CHANGE
        const allowed = control => control?.closest?.('[data-trellis-review-allow]') || control?.closest?.('button,[role="button"]')?.textContent.trim().match(/^(?:close|cancel|copy(?: all)?|export(?: draft)?|retry preservation)$/i); // CHANGE
        function protect() { // CHANGE
            for (const field of [element, ...element.querySelectorAll('input,textarea,select,button,[contenteditable],[role="button"]')]) { // CHANGE
                if (alert.contains(field) || allowed(field)) continue; // CHANGE
                if (!original.has(field)) original.set(field, { readOnly: field.readOnly, disabled: field.disabled, editable: field.getAttribute('contenteditable') }); // CHANGE
                if (field.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"]),textarea')) { if (!field.readOnly) field.readOnly = true; } // CHANGE
                else if (field.matches('button,input,select') && !field.disabled) field.disabled = true; // CHANGE
                if (field.hasAttribute('contenteditable') && field.getAttribute('contenteditable') !== 'false') { field.contentEditable = 'false'; field.setAttribute('contenteditable', 'false'); } // CHANGE
            } // CHANGE
        } // CHANGE
        const block = event => { // CHANGE
            if (alert.contains(event.target) || allowed(event.target)) return; // CHANGE
            const copy = (event.ctrlKey || event.metaKey) && ['c', 'a'].includes(event.key?.toLowerCase()); // CHANGE
            if (event.type === 'keydown' && (copy || ['Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Shift', 'Control', 'Meta'].includes(event.key))) { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopImmediatePropagation(); return; } // CHANGE
            if (event.type === 'click' && !event.target.closest('button,[role="button"],a,input[type="checkbox"],input[type="radio"]')) { event.stopImmediatePropagation(); return; } // CHANGE
            event.preventDefault(); event.stopImmediatePropagation(); // CHANGE
        }; // CHANGE
        const events = ['beforeinput', 'input', 'change', 'compositionstart', 'compositionend', 'paste', 'cut', 'drop', 'submit', 'blur', 'focusout', 'keydown', 'click', 'dblclick']; // CHANGE
        for (const type of events) element.addEventListener(type, block, true); // CHANGE
        protect(); const observer = root.MutationObserver ? new root.MutationObserver(protect) : null; observer?.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'readonly', 'contenteditable'] }); // CHANGE
        const view = { element, reason, // CHANGE
            update(saved = false, error, retry) { // CHANGE
                message.textContent = reason + ' Editing is blocked.' + (error ? ' ' + error : ''); // CHANGE
                if (retry) view.setActions([{ id: 'retry', label: 'Retry', run: retry }], undefined, true); // CHANGE
            }, // CHANGE
            /** Keyed controls preserve keyboard focus while preservation and activity updates arrive. */ // CHANGE
            setActions(next, description, merge = false) { // CHANGE
                if (disposed) return; if (description !== undefined) detail.textContent = description; // CHANGE
                const seen = new Set(); // CHANGE
                for (const action of next) { // CHANGE
                    seen.add(action.id); let control = controls.get(action.id); // CHANGE
                    if (!control) { // CHANGE
                        control = element.ownerDocument.createElement('button'); control.type = 'button'; control.className = 'geBtn'; control.dataset.trellisRecoveryAction = action.id; control.dataset.trellisReviewAllow = ''; // CHANGE
                        control.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); control.click(); } }); // CHANGE
                        control.addEventListener('click', async event => { // CHANGE
                            event.preventDefault(); event.stopPropagation(); if (busy || disposed || control.disabled) return; // CHANGE
                            busy = true; failure.textContent = ''; for (const item of controls.values()) item.disabled = true; // CHANGE
                            try { await control.__action.run(); } catch (error) { if (!disposed) failure.textContent = error.message || String(error); } // CHANGE
                            finally { busy = false; if (!disposed) for (const item of controls.values()) item.disabled = item.__action.enabled === false; } // CHANGE
                        }); actions.appendChild(control); controls.set(action.id, control); // CHANGE
                    } // CHANGE
                    control.__action = action; control.textContent = action.label; control.disabled = busy || action.enabled === false; root.Trellis?.ui?.applyButtonStyle?.(control, action.destructive ? 'danger' : 'neutral', { compact: true }); // CHANGE: recovery actions share destructive/utility semantics. // CHANGE
                } // CHANGE
                if (!merge) for (const [id, control] of controls) if (!seen.has(id)) { const focused = control === element.ownerDocument.activeElement; control.remove(); controls.delete(id); if (focused) actions.querySelector('button')?.focus(); } // CHANGE
            }, // CHANGE
            focus() { alert.scrollIntoView?.({ block: 'nearest' }); actions.querySelector('button:not(:disabled)')?.focus(); }, // CHANGE
            /** Restore original control policy, rather than enabling controls the domain had disabled. */ // CHANGE
            thaw() { // CHANGE
                view.dispose(); delete element.dataset.trellisFrozen; // CHANGE
                for (const [field, state] of original) { if (state.readOnly !== undefined) field.readOnly = state.readOnly; if (state.disabled !== undefined) field.disabled = state.disabled; if (state.editable === null) field.removeAttribute('contenteditable'); else field.setAttribute('contenteditable', state.editable); } // CHANGE
            }, // CHANGE
            dispose() { disposed = true; observer?.disconnect(); for (const type of events) element.removeEventListener(type, block, true); alert.remove(); delete element.__trellisFrozenView; }, // CHANGE
        }; // CHANGE
        element.__trellisFrozenView = view; view.update(); return view; // CHANGE
    } // CHANGE
    function create(ui, options) { // NEW
        const document = root.document, entries = new Set(), rows = new Map(), expiring = new Set(), drafts = new Map(), recoveryNotices = new Map(); // CHANGE
        let popup = null, drag = null, position = null, holds = [], sessionId = null, generation = 0; // NEW
        const note = (parent, text) => { const node = document.createElement('div'); node.textContent = text; parent.appendChild(node); return node; }; // NEW
        const targetsOf = entry => [...new Set([...(typeof entry.targets === 'function' ? entry.targets() : entry.targets).map(key => options.logicalTarget ? options.logicalTarget(key) : key), ...(entry.heldTargets || [])])]; // CHANGE: normalize bound child editors while preserving already-observed claim identities.
        /** A nested form keeps its owning draft; unrelated editors still resolve normally. */ // CHANGE
        const entryFor = handle => [...entries].find(entry => entry.handle === handle); // CHANGE
        const ancestors = entry => { const result = []; for (let parent = entry?.parent; parent; parent = parent.parent) result.push(parent); return result; }; // CHANGE
        const childFirst = list => list.sort((a, b) => ancestors(b).length - ancestors(a).length); // CHANGE
        function matching(targets) { return childFirst([...entries].filter(entry => [entry, ...ancestors(entry)].some(owner => intersects(targetsOf(owner), targets)))); } // CHANGE: invalidating a parent also invalidates its children.
        let transitionTask = null, resolving = null, nextEditorId = 0, closeDecision = null, inputRevision = 0; // CHANGE: one dirty section owns the window, independently of registration and persistence.
        const elementOf = entry => typeof entry.element === 'function' ? entry.element() : entry.element; // CHANGE
        const snapshot = entry => JSON.parse(JSON.stringify(entry.capture?.() || {})); // CHANGE
        const dirty = entry => !entry.frozen && (entry.isDirty ? !!entry.isDirty() : entry.baseline != null ? JSON.stringify(snapshot(entry)) !== JSON.stringify(entry.baseline) : entry.changed); // CHANGE
        /** Keep the model baseline until an actual Commit; a tab refresh cannot bless stale controls. */ // CHANGE
        function checkpoint(entry, refreshTarget = false) { // CHANGE
            try { // CHANGE
                entry.baseline = snapshot(entry); // CHANGE
                if (refreshTarget || !entry.targetState) { // CHANGE
                    const targets = typeof entry.targets === 'function' ? entry.targets() : entry.targets; // CHANGE
                    entry.targetState = new Map((targets || []).map(key => [key, options.targetState?.(key)])); // CHANGE
                    if (entry.recovery && options.recoverySource) { const recovery = recoveryOf(entry); entry.recoverySource = readRecoverySource(recovery, false); entry.recoveryKey = recovery.key; } // CHANGE: snapshot the current year and the domain's actual persistence source.
                } // CHANGE
                entry.changed = false; // CHANGE
                entry.recovery?.checkpoint?.(); // CHANGE: domain-only unfinished input follows the acknowledged checkpoint.
            } catch (_) { entry.baseline = null; } // CHANGE: lazy editors explicitly checkpoint after mounting their controls.
        } // CHANGE
        /** Recovery is private to this window generation; only detached values outlive a closed editor. */ // CHANGE
        function recoveryOf(entry) { const adapter = entry.recovery, descriptor = typeof adapter.descriptor === 'function' ? adapter.descriptor() : adapter.descriptor; return { ...adapter, descriptor, key: typeof adapter.key === 'function' ? adapter.key(descriptor) : adapter.key }; } // CHANGE
        function readRecoverySource(candidate, verify) { return candidate.source ? candidate.source(verify, candidate.descriptor, options.recoverySource) : options.recoverySource(verify, candidate.descriptor); } // CHANGE
        /** Keep older drafts private until the newest interrupted editor is resolved. */ // CHANGE
        function publishRecovery() { // CHANGE
            const views = [...recoveryNotices.values()], latest = views.at(-1); // CHANGE
            for (const view of views) { view.node.hidden = view !== latest; view.node.style.display = view === latest ? 'inline-flex' : 'none'; } // CHANGE
            options.renderRecovery?.(latest?.node || null); // CHANGE
        } // CHANGE
        function removeRecovery(key) { // CHANGE
            const view = recoveryNotices.get(key), focused = view?.node.contains(document.activeElement); drafts.delete(key); view?.node.remove(); recoveryNotices.delete(key); publishRecovery(); // CHANGE
            if (focused) [...recoveryNotices.values()].at(-1)?.node.querySelector('button:not(:disabled):not([hidden])')?.focus(); // CHANGE
        } // CHANGE
        function recoveryNotice(candidate) { // CHANGE
            let view = recoveryNotices.get(candidate.key); if (view) return view; // CHANGE
            const node = document.createElement('section'), message = document.createElement('div'), actions = document.createElement('div'), restore = document.createElement('button'), discard = document.createElement('button'); // CHANGE
            node.dataset.trellisDraftRecovery = candidate.key; node.className = 'trellis-surfaces'; node.setAttribute('role', 'status'); // CHANGE
            node.style.cssText = 'display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px;max-width:100%;white-space:normal;font:13px/1.4 Arial'; // CHANGE
            if (!options.renderRecovery) node.style.cssText += ';position:fixed;top:8px;left:8px;right:8px;z-index:2147483100;background:var(--trellis-surface-base,#fff)'; // CHANGE: standalone hosts also use a top recovery region.
            actions.style.cssText = 'display:inline-flex;gap:4px;align-items:center'; restore.type = discard.type = 'button'; restore.className = discard.className = 'geBtn'; restore.textContent = 'Checking…'; discard.textContent = '×'; restore.disabled = true; // CHANGE
            const label = candidate.label || 'Scheduler'; restore.title = 'Checking whether the unfinished edit can be resumed: ' + label; restore.setAttribute('aria-label', 'Resume editing: ' + label); discard.title = 'Discard unfinished edit: ' + label; discard.setAttribute('aria-label', discard.title); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            root.Trellis?.ui?.applyButtonStyle?.(restore, 'open'); root.Trellis?.ui?.applyButtonStyle?.(discard, 'danger'); // CHANGE
            discard.onclick = () => { if (candidate.generation === generation && recoveryNotices.get(candidate.key) === view) removeRecovery(candidate.key); }; restore.onclick = () => { void (candidate.conflict ? openCurrentRecovery(candidate) : restoreRecovery(candidate)); }; // CHANGE
            for (const type of ['pointerdown', 'mousedown', 'click', 'keydown']) node.addEventListener(type, event => event.stopPropagation()); // CHANGE
            actions.append(restore, discard); node.append(message, actions); if (!options.renderRecovery) document.body.appendChild(node); view = { node, message, restore, discard }; recoveryNotices.set(candidate.key, view); publishRecovery(); return view; // CHANGE
        } // CHANGE
        function recoveryConflict(candidate, reason, canOpen = true) { // CHANGE
            if (drafts.get(candidate.key) !== candidate) return; // CHANGE
            drafts.delete(candidate.key); candidate.conflict = true; candidate.draft = null; const view = recoveryNotice(candidate); view.message.textContent = reason; view.restore.textContent = 'Open current version'; view.restore.title = 'Open current version: ' + (candidate.label || 'Scheduler'); view.restore.setAttribute('aria-label', view.restore.title); view.restore.hidden = !canOpen; view.restore.disabled = false; view.discard.disabled = false; view.discard.title = 'Dismiss recovery notice'; view.discard.setAttribute('aria-label', view.discard.title); publishRecovery(); // CHANGE
        } // CHANGE
        /** A live ownership check and accepted source read are both required; the displayed graph may be stale. */ // CHANGE
        async function checkRecovery(candidate) { // CHANGE
            const source = await readRecoverySource(candidate, true); // CHANGE
            if (candidate.generation !== generation || drafts.get(candidate.key) !== candidate) return false; // CHANGE
            if (source.exists === false) { recoveryConflict(candidate, 'This object was deleted. Your previous edit can’t be resumed.', false); return false; } // CHANGE
            if (source.allowed === false) { recoveryConflict(candidate, 'Editing access was removed. Your previous edit can’t be resumed.', false); return false; } // CHANGE
            const local = candidate.fingerprint(source.localXml, candidate.draft, candidate.descriptor), accepted = candidate.fingerprint(source.acceptedXml, candidate.draft, candidate.descriptor); // CHANGE
            if (local == null || accepted == null) { recoveryConflict(candidate, 'This object was deleted. Your previous edit can’t be resumed.', false); return false; } // CHANGE
            if (candidate.expected.local !== local || accepted !== candidate.expected.accepted && accepted !== candidate.expected.local) { recoveryConflict(candidate, 'This object or its dependencies changed. Your previous edit can’t be resumed.'); return false; } // CHANGE: persistence of this window's unchanged source is compatible with recovery.
            if (source.blocked) throw new Error(source.blocked); // CHANGE: a competing hold is temporary and does not destroy unchanged entries.
            return true; // CHANGE
        } // CHANGE
        async function refreshRecovery(candidate) { // CHANGE
            if (candidate.pending || candidate.checking || !candidate.ready || drafts.get(candidate.key) !== candidate) return; // CHANGE
            const focused = recoveryNotices.get(candidate.key)?.restore === document.activeElement; // CHANGE
            const view = recoveryNotice(candidate); candidate.checking = true; view.restore.textContent = 'Checking…'; view.restore.disabled = true; view.restore.title = 'Checking whether the unfinished edit can be resumed: ' + (candidate.label || 'Scheduler'); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            try { if (await checkRecovery(candidate)) { view.message.textContent = ''; view.restore.textContent = 'Resume editing'; view.restore.disabled = false; view.restore.title = 'Resume editing: ' + (candidate.label || 'Scheduler'); } } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            catch (error) { if (drafts.get(candidate.key) === candidate) { view.message.textContent = error.message; view.restore.disabled = false; view.restore.textContent = 'Retry'; view.restore.title = 'Retry resuming the unfinished edit: ' + error.message; } } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            finally { candidate.checking = false; publishRecovery(); if (focused && view.node.isConnected && !view.restore.disabled && !view.restore.hidden && document.activeElement === document.body) view.restore.focus(); } // CHANGE
        } // CHANGE
        /** A conflict action starts fresh through the renderer's existing incoming-update flow. */ // CHANGE
        async function openCurrentRecovery(candidate) { // CHANGE
            if (candidate.generation !== generation) return; // CHANGE
            const view = recoveryNotices.get(candidate.key); if (!view || candidate.pending) return; // CHANGE
            const current = () => candidate.generation === generation && recoveryNotices.get(candidate.key) === view; // CHANGE
            view.restore.disabled = view.discard.disabled = true; view.restore.title = view.discard.title = 'Wait for unfinished-edit recovery to finish.'; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            const task = (async () => { try { // CHANGE
                const source = await readRecoverySource(candidate, true); if (!current()) return; // CHANGE
                if (source.exists === false || source.allowed === false) { view.restore.hidden = true; view.message.textContent = source.exists === false ? 'This object was deleted.' : 'Editing access was removed.'; return; } // CHANGE
                if (source.blocked) throw new Error(source.blocked); // CHANGE
                const open = async (descriptor, valid) => { const opened = await candidate.open(descriptor, valid); if (current() && opened !== false) removeRecovery(candidate.key); return opened; }; // CHANGE: the incoming review continuation retires the notice only after opening succeeds.
                const opened = options.openCurrentRecovery ? await options.openCurrentRecovery(candidate.descriptor, open, current) : await open(candidate.descriptor, current); // CHANGE
                if (current() && opened !== false) removeRecovery(candidate.key); // CHANGE
            } catch (error) { if (current()) view.message.textContent = error.message; } finally { if (current()) { view.restore.disabled = view.discard.disabled = false; view.restore.title = 'Open current version: ' + (candidate.label || 'Scheduler'); view.discard.title = 'Dismiss recovery notice'; } } })(); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            candidate.pending = task; await task; candidate.pending = null; // CHANGE
        } // CHANGE
        /** Rebuild through the domain's normal opening path, claim a new generation, then revalidate after every asynchronous stage. */ // CHANGE
        function restoreRecovery(candidate) { // CHANGE
            if (!candidate.ready || drafts.get(candidate.key) !== candidate) return Promise.resolve(false); // CHANGE
            if (candidate.pending) return candidate.pending; // CHANGE
            const view = recoveryNotice(candidate); view.restore.disabled = view.discard.disabled = true; view.restore.title = view.discard.title = 'Wait for unfinished-edit recovery to finish.'; view.restore.textContent = 'Resuming…'; view.restore.title = view.discard.title = 'Wait for this unfinished edit to resume.'; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            const current = () => candidate.generation === generation && drafts.get(candidate.key) === candidate; // CHANGE
            const task = (async () => { // CHANGE
                let entry; const previousEditors = new Set(entries); // CHANGE
                try { // CHANGE
                    if (!await checkRecovery(candidate)) return false; // CHANGE
                    entry = [...entries].find(item => !item.frozen && item.recovery && recoveryOf(item).key === candidate.key); // CHANGE
                    if (entry && dirty(entry)) throw new Error('Finish the current edit before resuming this draft.'); // CHANGE
                    if (!entry) { await candidate.open(candidate.descriptor, current); if (!current()) return false; entry = [...entries].find(item => !item.frozen && item.recovery && recoveryOf(item).key === candidate.key); } // CHANGE
                    if (!entry || drafts.get(candidate.key) !== candidate) throw new Error('The editor could not be opened. Try again.'); // CHANGE
                    entry.restoringRecovery = true; await entry.handle.acquire(); // CHANGE
                    if (!entry.handle.active() || !await checkRecovery(candidate)) throw new Error('The editor or its scheduling data changed during restoration.'); // CHANGE
                    await entry.recovery.restore(JSON.parse(JSON.stringify(candidate.draft))); // CHANGE
                    if (!entry.handle.active() || !await checkRecovery(candidate)) throw new Error('The editor or its scheduling data changed during restoration.'); // CHANGE
                    entry.changed = true; inputRevision++; removeRecovery(candidate.key); return true; // CHANGE: the fresh saved baseline stays intact; resuming never submits work.
                } catch (error) { // CHANGE
                    if (!entry) entry = [...entries].find(item => !previousEditors.has(item) && item.recovery && recoveryOf(item).key === candidate.key); // CHANGE
                    if (entry && (entry.restoringRecovery || !previousEditors.has(entry)) && entry.generation === candidate.generation && candidate.generation === generation && entries.has(entry)) { entry.handle.dispose(true); entry.discard?.(); } // CHANGE: clean up partial openings without closing an existing dirty editor.
                    if (drafts.get(candidate.key) === candidate) { view.message.textContent = error.message; view.restore.textContent = 'Retry'; view.restore.title = 'Retry resuming the unfinished edit: ' + error.message; } return false; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                } finally { if (entry) entry.restoringRecovery = false; if (drafts.get(candidate.key) === candidate) { view.restore.disabled = false; view.discard.disabled = false; view.restore.title = view.restore.textContent === 'Retry' ? 'Retry resuming the unfinished edit.' : 'Resume editing: ' + (candidate.label || 'Scheduler'); view.discard.title = 'Discard unfinished edit: ' + (candidate.label || 'Scheduler'); } publishRecovery(); } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            })().finally(() => { if (candidate.pending === task) candidate.pending = null; }); candidate.pending = task; return task; // CHANGE
        } // CHANGE
        function retainRecovery(entry, losses) { // CHANGE
            if (!entry.recovery || !entry.recoverySource || entry.restoringRecovery || !dirty(entry) || !losses.some(loss => ['SESSION_OFFLINE', 'HANDOFF_EXPIRED'].includes(loss.code) && targetsOf(entry).includes(loss.key))) return; // CHANGE
            try { // CHANGE
                const recovery = recoveryOf(entry), { key, descriptor, fingerprint, open } = recovery, draft = JSON.parse(JSON.stringify(recovery.capture())); // CHANGE
                const expected = { local: fingerprint(entry.recoverySource.localXml, draft, descriptor), accepted: fingerprint(entry.recoverySource.acceptedXml, draft, descriptor) }; // CHANGE
                removeRecovery(key); const candidate = { key, descriptor: JSON.parse(JSON.stringify(descriptor)), draft, expected, fingerprint, open, source: recovery.source, label: typeof recovery.label === 'function' ? recovery.label(descriptor) : recovery.label || entry.title, targets: targetsOf(entry), generation, ready: false, pending: null }; drafts.set(key, candidate); // CHANGE
                recoveryNotice(candidate); // CHANGE
            } catch (error) { options.status('The unfinished edit could not be retained: ' + error.message); } // CHANGE
        } // CHANGE
        /** The prompt never submits or discards a draft merely because focus changed. */ // CHANGE
        function decide(entry) { // CHANGE
            if (options.decide) return options.decide({ kind: entry.kind, title: entry.title, targets: targetsOf(entry) }); // CHANGE
            const loading = ui.__trellisSchedulerLoading; void loading?.pauseForInput('editor-transition'); // NEW
            const decision = new Promise(resolve => { // CHANGE
                const previous = entry.lastFocus?.isConnected ? entry.lastFocus : document.activeElement, selection = previous && 'selectionStart' in previous ? [previous.selectionStart, previous.selectionEnd] : null, panel = document.createElement('section'); panel.dataset.trellisEditDecision = ''; panel.classList.add('trellis-surfaces'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Uncommitted changes'); // CHANGE
                panel.style.cssText = 'position:fixed;z-index:2147483200;left:50%;top:30%;transform:translateX(-50%);max-width:430px;padding:18px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#172033);border:1px solid var(--trellis-control-border,#888);border-radius:8px;box-shadow:0 0 0 100vmax #0005;font:13px Arial'; // CHANGE
                const backdrop = document.createElement('div'); backdrop.dataset.trellisEditDecisionBackdrop = ''; backdrop.style.cssText = 'position:fixed;inset:0;z-index:2147483199;background:#0005'; // CHANGE
                backdrop.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); }); // CHANGE
                note(panel, 'Commit or discard changes to ' + (entry.title || entry.kind || 'this editor') + ' before continuing.'); // CHANGE
                let settled = false; const finish = choice => { if (settled) return; settled = true; closeDecision = null; panel.remove(); backdrop.remove(); if (previous?.isConnected) { previous.focus?.(); if (selection) try { previous.setSelectionRange(...selection); } catch (_) { /* Non-text controls do not expose a text selection. */ } } resolve(choice); }; closeDecision = () => finish('stay'); // CHANGE // CHANGE
                for (const [choice, label] of [['commit', 'Commit changes'], ['discard', 'Discard changes'], ['stay', 'Stay here']]) { const button = document.createElement('button'); button.type = 'button'; button.className = 'geBtn'; button.textContent = label; root.Trellis?.ui?.applyButtonStyle?.(button, choice === 'commit' ? 'add' : choice === 'discard' ? 'danger' : 'close'); button.onclick = () => finish(choice); panel.appendChild(button); } // CHANGE
                panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); finish('stay'); } if (event.key === 'Tab') { const buttons = [...panel.querySelectorAll('button')], index = buttons.indexOf(document.activeElement); event.preventDefault(); buttons[(index + (event.shiftKey ? 2 : 1)) % 3].focus(); } event.stopPropagation(); }); // CHANGE
                for (const type of ['pointerdown', 'mousedown', 'click', 'input', 'change']) panel.addEventListener(type, event => event.stopPropagation()); // CHANGE
                document.body.append(backdrop, panel); panel.querySelector('button:last-child').focus(); // CHANGE
                root.TrellisLoading?.requireInput(panel, 'editor-transition'); // NEW
            }); // CHANGE
            return loading ? decision.finally(() => loading.resume()) : decision; // NEW
        } // CHANGE
        function activeTargets() { return [...new Set([...entries].filter(entry => !entry.frozen && entry.editing).flatMap(targetsOf))]; } // CHANGE
        /** Wait for an in-flight claim and release only when no newer editor owns its targets. */ // CHANGE
        function finish(entry, applied = true, refreshTarget = true) { // CHANGE
            if (applied && entry.recovery) { removeRecovery(entry.recoveryKey); entry.recoveryKey = recoveryOf(entry).key; removeRecovery(entry.recoveryKey); } // CHANGE: a bed-first commit also clears its former recovery target.
            entry.editing = false; if (applied) checkpoint(entry, refreshTarget); // CHANGE
            const epoch = ++entry.epoch, pending = entry.pending, initialTargets = targetsOf(entry); // CHANGE
            const release = async () => { // CHANGE
                if (pending) { try { await pending; } catch (_) { /* A refused claim cannot create a hold to release. */ } } // CHANGE
                if (entry.frozen || entry.handingOff || entry.epoch !== epoch || entry.generation !== generation) return; // CHANGE
                const targets = [...new Set([...initialTargets, ...entry.heldTargets])], claims = new Map(entry.heldClaims); entry.held = false; entry.heldTargets = []; entry.heldClaims.clear(); // CHANGE
                if (!targets.length || !claims.size) return; // CHANGE
                await options.release(targets, { automatic: true, claims, shouldRelease: key => entry.epoch === epoch && !activeTargets().includes(key) }); // CHANGE
            }; // CHANGE
            return release().catch(error => options.status(error.message)); // CHANGE: persistence failure retains the renderer's pending hold and modified data.
        } // CHANGE
        /** Resolve a dirty section before any tab or object transition; repeated requests share one decision. */ // CHANGE
        function transition(next, operation, sectionChange = false) { // CHANGE
            if (resolving) return Promise.resolve(operation?.()); // CHANGE: a Commit command may acquire its own editor without recursively prompting.
            if (transitionTask) return transitionTask; // CHANGE
            const epoch = generation; // CHANGE
            const run = async () => { // CHANGE
                for (const entry of childFirst([...entries])) { // CHANGE
                    if (entry.frozen || !sectionChange && (entry === next || ancestors(next).includes(entry)) || !dirty(entry)) continue; // CHANGE: entering a child never commits or discards its parent.
                    if (entry.composing) { options.status('Finish composing text before changing editors.'); return false; } // CHANGE // CHANGE
                    // A save may already be waiting for an in-editor confirmation.
                    if (entry.committing) {
                        if (!await entry.committing || epoch !== generation || entry.frozen) return false;
                        continue;
                    }
                    const choice = await decide(entry); if (epoch !== generation || !entries.has(entry) || entry.frozen || choice === 'stay') return false; // CHANGE
                    resolving = entry; // CHANGE
                    try { // CHANGE
                        if (choice === 'commit') { if (await entry.handle.commit({ closeAfter: false }) === false) return false; } // CHANGE
                        else if (choice === 'discard') { if (!entry.restore) { options.status('This editor cannot discard in place. Cancel it before continuing.'); return false; } await entry.restore(entry.baseline); } // CHANGE
                        else return false; // CHANGE
                        if (choice === 'discard') void finish(entry, true, false); // CHANGE: Commit already completed; navigation never waits for the quiet queue.
                    } finally { resolving = null; } // CHANGE
                } // CHANGE
                if (epoch !== generation) return false; // CHANGE
                return operation ? await operation() : true; // CHANGE
            }; // CHANGE
            const task = run().catch(error => { options.status(error.message); return false; }).finally(() => { if (transitionTask === task) transitionTask = null; }); transitionTask = task; return task; // CHANGE // CHANGE
        } // CHANGE
        /** Registration describes an editor; actual edit activity, rather than an open panel, pins targets. */ // CHANGE
        // Optional recovery adapters provide a stable key/descriptor, detached capture/restore, pure source fingerprint, and a DOM-free opener. // CHANGE
        // recoverySource(false) is synchronous at checkpoint; recoverySource(true) verifies accepted data, access and ownership before restoration. // CHANGE
        // Adapters may supply dynamic keys/descriptors/labels, a source reader for private storage, and a checkpoint callback for raw input. // CHANGE
        // renderRecovery mounts the newest trusted notice; openCurrentRecovery may defer opening through incoming-change review. // CHANGE
        function register(config) { // CHANGE
            if (!['planting', 'year-planner', 'inventory', 'details', 'label', 'object-form'].includes(config.kind)) throw new Error('Unsupported collaborative editor.'); // CHANGE
            const parent = config.parentEditor ? entryFor(config.parentEditor) : null; // CHANGE
            if (config.parentEditor && !parent?.handle.active()) throw new Error('The parent editor is closed or frozen.'); // CHANGE
            const entry = { ...config, parent, recoveryKey: config.recovery?.key, id: ++nextEditorId, generation, epoch: 0, changed: false, editing: false, pending: null, held: false, heldTargets: [], heldClaims: new Map(), handingOff: false, frozen: false }; entries.add(entry); checkpoint(entry); // CHANGE
            const registered = () => entries.has(entry) && entry.generation === generation, active = () => registered() && !entry.frozen && (!parent || parent.handle.active()); // CHANGE
            if (entry.element && typeof entry.element !== 'function') entry.element.dataset.trellisCollaborativeEditor = config.kind; // CHANGE
            async function acquire() { // CHANGE
                if (!active()) throw new Error(entry.frozen ? 'This editor is blocked. Open the latest saved version to continue.' : 'This editor is closed.'); // CHANGE
                if (!resolving && [...entries].some(other => other !== entry && !ancestors(entry).includes(other) && dirty(other))) { const permitted = await transition(entry); if (permitted === false) throw new Error('Finish the current edit before continuing.'); } // CHANGE
                if (!active()) throw new Error('The editor changed before editing could begin.'); // CHANGE
                if (!entry.editing && options.targetState && [...(entry.targetState || [])].some(([key, state]) => targetsOf(entry).includes(key) && state !== options.targetState(key))) throw new Error('This object changed while the editor was clean. Reopen it before editing.'); // CHANGE
                if (!entry.editing) { entry.editing = true; entry.epoch++; } // CHANGE
                const editingEpoch = entry.epoch; // CHANGE
                if (!options.isCollaborative()) return true; // CHANGE
                if (options.validate) await options.validate(targetsOf(entry)); // CHANGE: a clean panel cannot resume against stale incoming objects.
                if (!active() || entry.epoch !== editingEpoch) throw new Error('The editor changed before editing access arrived.'); // CHANGE
                if (entry.held) { // CHANGE
                    let live = holds.filter(hold => hold.sessionId === sessionId && targetsOf(entry).includes(hold.key)); // CHANGE
                    const missing = () => entry.heldTargets.some(key => !live.some(hold => hold.key === key && hold.claimId === entry.heldClaims.get(key) && (!Number.isFinite(hold.expiresAt) || hold.expiresAt > Date.now()))); // CHANGE
                    if (missing() && options.refresh) { await options.refresh(); if (!active()) throw new Error('This editor is closed or frozen.'); live = holds.filter(hold => hold.sessionId === sessionId && targetsOf(entry).includes(hold.key)); } // CHANGE
                    if (missing()) { await options.lose(targetsOf(entry), 'The editing hold ended.', entry.heldClaims); throw new Error('The editing hold ended.'); } // CHANGE
                    if (targetsOf(entry).every(key => live.some(hold => hold.key === key))) return true; // CHANGE
                } // CHANGE
                if (!entry.pending) entry.pending = (async () => { // CHANGE
                    const requested = targetsOf(entry), result = await options.claim(requested); // CHANGE
                    if (!result?.ok) { if (active()) await options.lose(requested, result?.reason || 'Editing access was refused.'); throw new Error(result?.reason || 'Editing access was refused.'); } // CHANGE
                    if (!active() || entry.epoch !== editingEpoch) { // CHANGE
                        const claims = new Map((result.collaboration?.holds || holds).filter(hold => hold.sessionId === sessionId && requested.includes(hold.key)).map(hold => [hold.key, hold.claimId])); // CHANGE
                        void options.release(requested, { automatic: true, claims, shouldRelease: key => !activeTargets().includes(key) }).catch(error => options.status(error.message)); // CHANGE
                        throw new Error('The editor changed before editing access arrived.'); // CHANGE
                    } // CHANGE
                    entry.held = true; entry.heldTargets = requested; entry.heldClaims = new Map(holds.filter(hold => hold.sessionId === sessionId && requested.includes(hold.key)).map(hold => [hold.key, hold.claimId])); // CHANGE
                    if (!active() || entry.epoch !== editingEpoch) { void finish(entry, false); throw new Error('The editor changed before editing access arrived.'); } return true; // CHANGE
                })().finally(() => { entry.pending = null; }); // CHANGE
                return entry.pending; // CHANGE
            } // CHANGE
            entry.handle = { // CHANGE
                /** Domain validation/application succeeds before the editor becomes clean. */ // CHANGE
                commit: saveOptions => { // CHANGE: button, navigation and handoff share the same in-flight submission.
                    if (entry.committing) return entry.committing; // CHANGE
                    const task = Promise.resolve().then(async () => { // CHANGE
                        try { // CHANGE
                            await acquire(); // CHANGE
                            if (!active()) throw new Error('This editor is closed or frozen.'); // CHANGE
                            if (entry.prepare) { // CHANGE: prepared domain editors use the shared graph owner.
                                const context = ui.editor.graph.__trellisEditContext || root.TrellisEditContext.install(ui); // CHANGE
                                const outcome = await context.commit({ editor: entry.handle, id: 'editor:' + entry.id, capture: () => snapshot(entry), isCurrent: active, prepare: input => entry.prepare(input, saveOptions || {}) }); // CHANGE
                                entry.outcome = outcome; if (!['applied', 'unchanged'].includes(outcome.status)) throw outcome.error; // CHANGE
                            } else { const result = await entry.save(saveOptions || {}); if (result === false || result?.draftRetained) return false; } // CHANGE: successful older work cannot mark newer fields clean or close their editor.
                            if (entry.editing) void finish(entry); return true; // CHANGE
                        } catch (error) { options.status(error.message); return false; } // CHANGE
                    }).finally(() => { if (entry.committing === task) entry.committing = null; }); // CHANGE
                    entry.committing = task; return task; // CHANGE
                }, // CHANGE
                outcome: () => entry.outcome, // CHANGE: a local commit outcome is never a durable-save acknowledgement.
                freeze: reason => freeze(targetsOf(entry), reason), // CHANGE: failed compensation uses the existing recoverable frozen surface.
                acquire, active, element: () => elementOf(entry), frozen: () => entry.frozen, dirty: () => dirty(entry), checkpoint: () => checkpoint(entry, true), complete: () => finish(entry), // CHANGE
                transition: operation => transition(entry, operation, true), // CHANGE
                touch() { if (!active() || entry.restoringRecovery) return; if (entry.recovery) removeRecovery(recoveryOf(entry).key); inputRevision++; entry.changed = true; acquire().catch(error => { if (entry.changed || entry.editing || dirty(entry)) options.status(error.message); }); }, // CHANGE: a fresh edit retires only the matching recovery draft.
                dispose(release = false) { // CHANGE: close child surfaces before releasing their owner.
                    if (!registered()) return; // CHANGE
                    for (const child of childFirst([...entries].filter(candidate => ancestors(candidate).includes(entry)))) { if (!entries.has(child)) continue; child.handle.dispose(release); child.discard?.(); } // CHANGE
                    entries.delete(entry); entry.frozenView?.dispose(); if (release && !entry.frozen && !entry.handingOff) void finish(entry, false); // CHANGE
                }, // CHANGE
            }; return entry.handle; // CHANGE
        } // CHANGE
        /** Adapt known object-bound forms to baseline restoration without serializing unrelated dialogs. */ // CHANGE
        function registerForm(config) { // CHANGE
            const fields = () => [...config.element.querySelectorAll('input,textarea,select,[contenteditable="true"]')].filter(field => !['password', 'file', 'hidden'].includes(field.type) && !/password|secret|token|credential/i.test(field.name + ' ' + field.id)); // CHANGE
            const handle = register({ ...config, kind: 'object-form', capture: config.capture || (() => ({ controls: fields().map(field => ({ value: field.value ?? field.innerHTML, checked: field.checked })) })), restore: config.restore || (draft => { // CHANGE
                draft?.controls.forEach((saved, index) => { const field = fields()[index]; if (!field) return; if ('value' in field) field.value = saved.value; else field.innerHTML = saved.value; field.checked = saved.checked; field.dispatchEvent(new root.Event('change', { bubbles: true })); }); // CHANGE
            }) }); // CHANGE
            const touch = () => handle.touch(); config.element.addEventListener('input', touch); config.element.addEventListener('change', touch); // CHANGE
            const dispose = handle.dispose; handle.dispose = release => { config.element.removeEventListener('input', touch); config.element.removeEventListener('change', touch); dispose(release); }; return handle; // CHANGE
        } // CHANGE
        /** Resolve before focus/blur can submit another panel; toolbar actions stay within their editor. */ // CHANGE
        function guardEditorFocus(event) { // CHANGE
            if (resolving || event.target.closest?.('[data-trellis-edit-decision]')) return; // CHANGE
            const next = [...entries].find(entry => elementOf(entry)?.contains(event.target)); // CHANGE
            if (!next || ![...entries].some(entry => entry !== next && !ancestors(next).includes(entry) && dirty(entry))) return; // CHANGE
            event.preventDefault(); event.stopImmediatePropagation(); // CHANGE
            void transition(next, () => { event.target.focus?.(); if (event.target.matches?.('button,[role="button"]')) event.target.click(); }).catch(error => options.status(error.message)); // CHANGE
        } // CHANGE
        function rememberFocus(event) { // CHANGE: Stay restores the actual field/caret rather than a tab button.
            if (!event.target.matches?.('input,textarea,select,[contenteditable="true"]')) return; // CHANGE
            for (const entry of entries) if (elementOf(entry)?.contains(event.target)) entry.lastFocus = event.target; // CHANGE
        } // CHANGE
        function guardKeyboardFocus(event) { // CHANGE: keyboard navigation must resolve a draft before its blur handler can write.
            if (resolving) return; // CHANGE
            const current = [...entries].find(entry => elementOf(entry)?.contains(event.target)), next = [...entries].find(entry => elementOf(entry)?.contains(event.relatedTarget)); // CHANGE
            if (!current || !next || current === next || ancestors(next).includes(current) || !dirty(current)) return; // CHANGE
            event.stopImmediatePropagation(); void transition(next, () => event.relatedTarget?.focus?.()); // CHANGE
        } // CHANGE
        document.addEventListener('focusin', rememberFocus, true); document.addEventListener('blur', guardKeyboardFocus, true); // CHANGE
        document.addEventListener('pointerdown', guardEditorFocus, true); // CHANGE
        root.addEventListener('beforeunload', () => { document.removeEventListener('pointerdown', guardEditorFocus, true); document.removeEventListener('focusin', rememberFocus, true); document.removeEventListener('blur', guardKeyboardFocus, true); }); // CHANGE
        const composition = event => { for (const entry of entries) if (elementOf(entry)?.contains(event.target)) entry.composing = event.type === 'compositionstart'; }; // CHANGE
        document.addEventListener('compositionstart', composition, true); document.addEventListener('compositionend', composition, true); // CHANGE
        /** Freeze blocks programmatic commits after failed compensation; nothing is serialized. */ // CHANGE
        function freeze(targets, reason) { // CHANGE
            for (const entry of matching(targets)) { // CHANGE
                if (entry.frozen) continue; entry.frozen = true; entry.epoch++; // CHANGE
                entry.frozenView = freezeElement(elementOf(entry), reason); entry.freeze?.(reason); // CHANGE
            } // CHANGE
        } // CHANGE
        /** Save only dirty editors when the user explicitly chooses Save on exit. */ // CHANGE
        async function commitOpenEditors() { // CHANGE
            const epoch = generation; // CHANGE
            for (const entry of childFirst([...entries])) { // CHANGE: children may make a previously clean parent dirty during this save.
                if (!dirty(entry)) continue; // CHANGE
                if (generation !== epoch || !entries.has(entry) || entry.composing) throw new Error('Finish editing before closing the garden.'); // CHANGE
                resolving = entry; // CHANGE
                try { if (await entry.handle.commit({ closeAfter: false }) === false) throw new Error('An open editor could not save its changes.'); } // CHANGE
                finally { resolving = null; } // CHANGE
            } // CHANGE
        } // CHANGE
        /** Invalidate callbacks synchronously, then reset or close affected domain surfaces. */ // CHANGE
        function discard(targets, { losses = [] } = {}) { // CHANGE
            const discarded = matching(targets); // CHANGE
            discarded.forEach(entry => retainRecovery(entry, losses)); // CHANGE: capture unfinished fields before baseline restoration or callback invalidation.
            for (const entry of discarded) { entry.handle.dispose(); entry.frozen = true; entry.epoch++; } // CHANGE
            if (discarded.length) inputRevision++; // CHANGE: an outstanding close approval must be revalidated.
            return Promise.all(discarded.map(async entry => { // CHANGE
                try { entry.freeze?.(); if (entry.baseline && entry.restore) await entry.restore(entry.baseline); } // CHANGE: invalidate domain callbacks before asynchronous cleanup.
                finally { entry.discardDraft?.(); entry.discard?.(); } // CHANGE
            })); // CHANGE
        } // CHANGE
        async function handoff(targets) { // NEW
            const capturedGeneration = generation, editors = matching(targets); // NEW
            const claims = new Map(holds.filter(hold => hold.sessionId === sessionId && targets.includes(hold.key)).map(hold => [hold.key, hold.claimId])); // CHANGE
            if (editors.some(entry => entry.frozen)) throw new Error('This editor is blocked. Open the latest saved version to continue.'); // CHANGE
            editors.forEach(entry => { entry.handingOff = true; }); // NEW
            try { // NEW
                for (const entry of editors) { if (entry.frozen) throw new Error('This editor is blocked. Open the latest saved version to continue.'); if (await entry.save() === false) throw new Error('Finish or correct the affected editor before releasing.'); } // CHANGE
                if (generation !== capturedGeneration) return; // NEW
                if (editors.some(entry => entry.frozen)) throw new Error('This editor is blocked. Open the latest saved version to continue.'); // CHANGE
                await options.release(targets, { automatic: false, claims }); // CHANGE: an explicit handoff flushes edits and releases only the captured generation.
                if (generation !== capturedGeneration) return; // NEW
                for (const entry of editors) if (entries.has(entry)) { entries.delete(entry); entry.discard(); } // NEW
            } finally { editors.forEach(entry => { entry.handingOff = false; }); } // NEW
        } // NEW
        function clamp(x, y) { // NEW
            const box = popup.getBoundingClientRect(); // NEW
            position = { x: Math.max(8, Math.min(x, Math.max(8, root.innerWidth - box.width - 8))), y: Math.max(8, Math.min(y, Math.max(8, root.innerHeight - box.height - 8))) }; // NEW
            popup.style.left = position.x + 'px'; popup.style.top = position.y + 'px'; // NEW
        } // NEW
        function finishDrag(cancelled = false) { // NEW
            if (!drag) return; const previous = drag; drag = null; previous.cleanup(); // NEW
            if (cancelled && popup) clamp(previous.x, previous.y); // NEW
        } // NEW
        /** Same small move-image button and document gesture ownership as module/Quickstart handles. */ // NEW
        function installHandle(header) { // NEW
            const handle = document.createElement('button');
            handle.dataset.trellisButtonException = 'drag-handle'; // CHANGE: preserve the documented drag-handle control geometry.
            handle.type = 'button'; handle.dataset.trellisHoldDragHandle = '1'; // CHANGE
            handle.title = 'Drag to move; arrow keys move the countdown'; handle.setAttribute('aria-label', 'Move editing countdown'); // NEW
            handle.style.cssText = 'flex:0 0 auto;width:18px;height:18px;padding:0;border:1px solid var(--trellis-control-border,#9ca3af);border-radius:4px;background:var(--trellis-surface-base,#fff);box-shadow:0 1px 4px #0003;cursor:move;display:flex;align-items:center;justify-content:center;touch-action:none'; // NEW
            if (root.Editor?.moveImage) { const icon = document.createElement('img'); icon.src = root.Editor.moveImage; icon.alt = ''; icon.style.cssText = 'width:16px;height:16px;pointer-events:none'; handle.appendChild(icon); } else handle.textContent = '+'; // NEW
            const begin = event => { // NEW
                if (drag || event.button != null && event.button !== 0 || event.isPrimary === false || event.touches?.length > 1) return; // NEW
                const box = popup.getBoundingClientRect(), x = event.clientX ?? event.touches?.[0]?.clientX, y = event.clientY ?? event.touches?.[0]?.clientY; // NEW
                const matches = next => event.pointerId == null || next.pointerId === event.pointerId; // NEW
                const move = next => { if (!popup || !drag || !matches(next)) return; clamp(box.left + (next.clientX ?? next.touches?.[0]?.clientX) - x, box.top + (next.clientY ?? next.touches?.[0]?.clientY) - y); next.preventDefault(); next.stopPropagation(); }; // NEW
                const end = next => { if (matches(next)) { finishDrag(); next.preventDefault(); next.stopPropagation(); } }; // NEW
                const cancel = () => finishDrag(true), escape = next => { if (next.key === 'Escape') { next.preventDefault(); next.stopPropagation(); cancel(); } }; // NEW
                drag = { x: box.left, y: box.top, cleanup() { // NEW
                    for (const type of ['pointermove', 'mousemove', 'touchmove']) document.removeEventListener(type, move, true); // CHANGE
                    for (const type of ['pointerup', 'mouseup', 'touchend']) document.removeEventListener(type, end, true); // NEW
                    root.removeEventListener('blur', cancel); document.removeEventListener('pointercancel', cancel, true); document.removeEventListener('touchcancel', cancel, true); document.removeEventListener('keydown', escape, true); // NEW
                } }; // NEW
                for (const type of ['pointermove', 'mousemove', 'touchmove']) document.addEventListener(type, move, { capture: true, passive: false }); // CHANGE: capture release before popup/modal event isolation consumes it.
                for (const type of ['pointerup', 'mouseup', 'touchend']) document.addEventListener(type, end, true); // NEW
                root.addEventListener('blur', cancel); document.addEventListener('pointercancel', cancel, true); document.addEventListener('touchcancel', cancel, true); document.addEventListener('keydown', escape, true); // NEW
                event.preventDefault(); event.stopPropagation(); // NEW
            }; // NEW
            if (root.mxEvent?.addGestureListeners) root.mxEvent.addGestureListeners(handle, begin); else { handle.addEventListener('pointerdown', begin); handle.addEventListener('mousedown', begin); } // NEW
            handle.addEventListener('keydown', event => { // NEW
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return; // NEW
                const box = popup.getBoundingClientRect(); clamp(box.left + (event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0), box.top + (event.key === 'ArrowUp' ? -16 : event.key === 'ArrowDown' ? 16 : 0)); event.preventDefault(); event.stopPropagation(); // NEW
            }); header.appendChild(handle); // NEW
        } // NEW
        function removePopup() { finishDrag(); popup?.remove(); popup = null; rows.clear(); } // NEW
        function ensurePopup() { // NEW
            if (popup) return; popup = document.createElement('section'); popup.dataset.trellisHoldCountdown = '1'; // NEW
            popup.classList.add('trellis-surfaces'); popup.setAttribute('role', 'dialog'); popup.setAttribute('aria-label', 'Editing release requested'); // NEW
            popup.style.cssText = 'position:fixed;z-index:2147483100;box-sizing:border-box;width:350px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;padding:12px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#172033);border:1px solid #b56a00;border-radius:8px;box-shadow:0 4px 18px #0003;font:13px/1.4 Arial,sans-serif'; // NEW
            const header = document.createElement('header'); header.style.cssText = 'display:flex;gap:8px;align-items:center'; installHandle(header); note(header, 'Editing release requested').style.fontWeight = '700'; popup.appendChild(header); // NEW
            note(popup, 'Save before the timer runs out. Remaining unsaved edits will be discarded.').setAttribute('role', 'status'); // NEW
            for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keypress', 'keyup']) popup.addEventListener(type, event => event.stopPropagation()); // NEW
            document.body.appendChild(popup); clamp(position?.x ?? root.innerWidth - 374, position?.y ?? 90); // NEW
        } // NEW
        function render() { // NEW
            const groups = new Map(); // NEW
            for (const hold of holds) if (hold.sessionId === sessionId && hold.requested && Number.isFinite(hold.expiresAt)) { const group = groups.get(hold.claimId) || []; group.push(hold); groups.set(hold.claimId, group); } // NEW
            if (!groups.size) { removePopup(); return; } ensurePopup(); // NEW
            for (const [id, row] of rows) if (!groups.has(id)) { row.element.remove(); rows.delete(id); } // NEW
            for (const [id, group] of groups) { // NEW
                const targets = group.map(hold => hold.key), deadline = Math.min(...group.map(hold => hold.requestDeadline ?? hold.expiresAt)); // CHANGE: ownership expires only at a requested handoff deadline.
                let row = rows.get(id); // NEW
                if (!row) { // NEW
                    const element = document.createElement('div'); element.style.cssText = 'margin-top:10px;padding-top:8px;border-top:1px solid var(--trellis-surface-border,#ddd)'; popup.appendChild(element); // NEW
                    const names = note(element, ''), timer = note(element, ''), error = note(element, ''); error.setAttribute('role', 'status'); // NEW
                    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Save & release'; button.className = 'geBtn'; root.Trellis?.ui?.applyButtonStyle?.(button, 'add'); element.appendChild(button); // NEW
                    row = { element, names, timer, error, button, targets }; rows.set(id, row); // NEW
                    button.addEventListener('click', async () => { // NEW
                        button.disabled = true; button.title = 'Wait for these edits to be saved and released.'; error.textContent = ''; // NEW // CHANGE: P2 tooltip scope and prerequisites.
                        try { await handoff(row.targets); } catch (failure) { error.textContent = failure.message; } finally { if (button.isConnected) { button.disabled = false; button.title = 'Save the current edits and release these objects to the requesting editor.'; } } // NEW // CHANGE: P2 tooltip scope and prerequisites.
                    }); // NEW
                } row.targets = targets; // NEW
                const requesters = [...new Set(group.flatMap(hold => hold.requesters || []).map(person => person.name || person.userId))]; // NEW
                row.button.title = expiring.has(id) ? 'Wait for these edits to be saved and released.' : 'Save the current edits for ' + [...new Set(group.map(hold => hold.objectLabel || 'this object'))].join(', ') + ', then release them to the requesting editor.'; row.names.textContent = (requesters.join(', ') || 'Another editor') + ' requested ' + [...new Set(group.map(hold => hold.objectLabel || 'this object'))].join(', '); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); row.timer.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + ' remaining'; // NEW
                if (!seconds && !expiring.has(id)) { // NEW
                    expiring.add(id); row.button.disabled = true; // NEW
                    Promise.resolve(options.lose(targets, 'The requested editing deadline ended.', new Map(group.map(hold => [hold.key, hold.claimId])))).catch(error => { row.error.textContent = error.message; }).finally(() => { expiring.delete(id); }); // CHANGE
                } // NEW
            } // NEW
        } // NEW
        const timer = root.setInterval(render, 1000), resize = () => { if (popup) { const box = popup.getBoundingClientRect(); clamp(box.left, box.top); } }; // NEW
        root.addEventListener('resize', resize); // NEW
        function reset() { generation++; for (const key of recoveryNotices.keys()) removeRecovery(key); drafts.clear(); closeDecision?.(); transitionTask = null; resolving = null; for (const entry of childFirst([...entries])) if (entry.frozen || entry.parent) { entry.frozenView?.dispose(); entry.discard(); entry.frozenView?.element.remove(); } entries.clear(); holds = []; sessionId = null; expiring.clear(); removePopup(); } // CHANGE
        root.addEventListener('beforeunload', () => { reset(); root.clearInterval(timer); root.removeEventListener('resize', resize); }); // NEW
        return { register, registerForm, freeze, discard, handoff, commitOpenEditors, hasUncommittedEditors: () => [...entries].some(dirty), editorRevision: () => inputRevision, // CHANGE
            recoveryReady(targets) { let retained = false; for (const candidate of drafts.values()) if (intersects(candidate.targets, targets)) { retained = true; if (!candidate.ready) { candidate.ready = true; void refreshRecovery(candidate); } } return retained; }, // CHANGE
            setBlockedActions(targets, actions, description) { for (const entry of matching(targets)) entry.frozenView?.setActions(actions, description); }, // CHANGE
            frozenTargets: () => [...new Set([...entries].filter(entry => entry.frozen).flatMap(targetsOf))], pinnedTargets: activeTargets, // CHANGE
            transition: (operation, navigation = {}) => { // CHANGE: only an explicitly registered owner may retain its draft during nested navigation.
                const parent = navigation.parentEditor ? entryFor(navigation.parentEditor) : null; // CHANGE
                if (navigation.parentEditor && !parent?.handle.active()) return Promise.resolve(false); // CHANGE
                return transition(parent, operation); // CHANGE
            }, activeTargets, // CHANGE
            update(next, session) { holds = next || []; sessionId = session; render(); for (const candidate of drafts.values()) if (candidate.ready) void refreshRecovery(candidate); }, reset }; // CHANGE
    } // NEW
    root.TrellisEditingHolds = { create, freezeElement }; // CHANGE: no persisted recovery adapters.
})(typeof window !== 'undefined' ? window : globalThis); // NEW
