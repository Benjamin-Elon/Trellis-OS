/** Prepare private editor recovery without publishing a proposal or trusting renderer ownership. */ // NEW
import { applyChanges, changedEditingInputs, diffObjects, envelope, objects, revertDraftChanges } from './trellis-collaboration-protocol.js'; // NEW
import { incomingGroups } from './trellis-object-views.js'; // NEW
import { validatePermissionChanges } from './trellis-permission-policy.js'; // NEW
import { canonical, diagramDocument, inspectDiagram } from './trellis-share-protocol.js'; // CHANGE

/** Native loading materializes model defaults; recovery always adopts the current saved model settings. */ // NEW
function currentEnvelope(xml, acceptedXml) { // NEW
    const shape = value => JSON.parse(envelope(value)).map(({ id, page }) => ({ id, page })); // NEW
    if (canonical(shape(xml)) !== canonical(shape(acceptedXml))) throw new Error('The project structure changed. Review it before continuing.'); // NEW
    const document = diagramDocument(xml), accepted = diagramDocument(acceptedXml); // NEW
    document.pages.forEach((page, index) => { // NEW
        const model = page.doc.documentElement, current = accepted.pages[index].doc.documentElement; // NEW
        for (const attribute of Array.from(model.attributes)) model.removeAttribute(attribute.name); // NEW
        for (const attribute of Array.from(current.attributes)) model.setAttribute(attribute.name, attribute.value); // NEW
    }); // NEW
    return document.serialize(); // NEW
} // NEW

/** Select dependency-complete accepted updates and restore only verified, never-saved creations. */ // NEW
export function prepareEditorRecovery(input, acceptedXml, userId, at) { // NEW
    const { targets, actions = [], scope = 'object' } = input; // CHANGE
    const baseXml = currentEnvelope(input.baseXml, acceptedXml), draftXml = currentEnvelope(input.draftXml, acceptedXml), viewXml = currentEnvelope(input.viewXml, acceptedXml); // NEW
    if (!inspectDiagram(acceptedXml).store.users?.some(user => user.id === userId && !user.disabled)) throw new Error('Log in with an active project user before recovering unfinished work.'); // NEW
    if (!Array.isArray(targets) || !targets.length || targets.includes('*') || !Array.isArray(actions) || actions.some(keys => !Array.isArray(keys))) throw new Error('Review this editor before continuing.'); // NEW
    const before = objects(baseXml), draft = objects(draftXml), accepted = objects(acceptedXml); // NEW
    const rolledBack = revertDraftChanges(baseXml, draftXml, targets, actions), keys = new Set([...targets, ...rolledBack.targets, ...rolledBack.discardedKeys]); // NEW
    const creations = diffObjects(baseXml, draftXml).changes.filter(change => !before.has(change.key) && change.xml && keys.has(change.key)); // NEW
    for (const key of targets) { // NEW
        if (before.has(key) && !accepted.has(key)) throw new Error('This saved object was deleted. Your entries remain available for copying.'); // NEW
        if (!before.has(key) && !creations.some(change => change.key === key)) throw new Error('The creation draft is unavailable. Your entries remain available for copying.'); // NEW
    } // NEW
    for (const change of creations) if (accepted.has(change.key) && accepted.get(change.key).hash !== draft.get(change.key).hash) throw new Error('An object with this identifier already exists. Review the creation before continuing.'); // NEW
    // A source change refreshes its complete incoming group, including derived effects. // NEW
    const existingTargets = targets.filter(key => before.has(key)); // NEW
    if (existingTargets.length) for (const key of changedEditingInputs(baseXml, acceptedXml, existingTargets, [], scope)) keys.add(key); // NEW
    let expanded = true; const groups = incomingGroups(viewXml, { xml: acceptedXml, records: [], accepted: [] }), selected = new Set(); // NEW
    while (expanded) { // NEW
        expanded = false; // NEW
        for (const group of groups) if (!selected.has(group) && [...group.keys, ...group.targets].some(key => keys.has(key))) { selected.add(group); for (const key of [...group.keys, ...group.targets]) keys.add(key); expanded = true; } // NEW
    } // NEW
    const refreshedBase = applyChanges(viewXml, [...selected].flatMap(group => group.changes)); // NEW
    const additions = creations.filter(change => !accepted.has(change.key)); // NEW
    const candidate = applyChanges(acceptedXml, additions); // NEW
    if (additions.length) { // NEW
        const permission = validatePermissionChanges(acceptedXml, candidate, userId, at); // NEW
        if (!permission.allowed) throw new Error(permission.reason || 'Your access to create this object changed.'); // NEW
    } // NEW
    const index = objects(refreshedBase); // NEW
    for (const change of additions) if (index.has(change.key)) throw new Error('The current view contains a different unfinished creation. Review it before continuing.'); // NEW
    const candidateIndex = objects(candidate); // NEW
    return { baseXml: refreshedBase, xml: applyChanges(refreshedBase, additions), targets: [...keys].filter(key => candidateIndex.has(key)), creationKeys: additions.map(change => change.key), changed: [...selected].flatMap(group => group.keys) }; // CHANGE
} // NEW
