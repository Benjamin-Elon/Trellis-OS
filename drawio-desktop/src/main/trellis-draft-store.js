import '../../drawio/src/main/webapp/js/trellis-reference-core.js'; // NEW: private recovery verifies the same canonical reference addresses as publication.
/** Private author/session checkpoints, independent of the content journal and its queue. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { digest, canonical } from './trellis-share-protocol.js'; // CHANGE
import { readBounded, LIMITS } from './trellis-input-policy.js'; // NEW

export function createDraftStore({ profile, canvas, writeAtomic, now = Date.now }) { // NEW
    const directory = path.join(profile, 'drafts-v3', canvas.shareId), writers = new Map(), retainWrites = new Map(), completionWrites = new Map(); // CHANGE
    const filename = (userId, sessionId) => path.join(directory, digest(JSON.stringify([userId, sessionId])) + '.json'); // NEW
    const editorId = editor => digest(canonical([editor.kind, editor.targets, editor.recovery?.adapter || '', editor.recovery?.context || {}])); // NEW
    async function completion(file, hash) { // NEW
        try { const value = await readBounded(file + '.resolved', LIMITS.record); if (value === hash) return { hash, all: true, editors: [] }; const marker = JSON.parse(value); return marker.hash === hash && Array.isArray(marker.editors) ? marker : { hash, editors: [] }; } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return { hash, editors: [] }; throw error; } // NEW
    } // NEW
    function validate(input) { // NEW
        if (typeof input.xml !== 'string' || typeof input.baseXml !== 'string' || Buffer.byteLength(input.xml) > LIMITS.diagram || Buffer.byteLength(input.baseXml) > LIMITS.diagram || !Number.isSafeInteger(input.revision) || input.revision < 0) throw new Error('Invalid private recovery checkpoint.'); // NEW
        if (!Array.isArray(input.editorDrafts || []) || (input.editorDrafts || []).some(editor => !editor || !['planting', 'year-planner', 'inventory', 'details', 'label', 'object-form'].includes(editor.kind) || !Array.isArray(editor.targets))) throw new Error('Invalid private editor recovery data.'); // CHANGE
        for (const editor of input.editorDrafts || []) if (editor.recovery?.version === 1 && (typeof editor.recovery.adapter !== 'string' || editor.recovery.adapter.length > 100 || !editor.recovery.opening || typeof editor.recovery.opening !== 'object' || !editor.recovery.values || typeof editor.recovery.values !== 'object' || typeof editor.recovery.baseline?.baseXml !== 'string' || typeof editor.recovery.baseline?.draftXml !== 'string')) throw new Error('Invalid versioned editor recovery data.'); // NEW
        const size = Buffer.byteLength(JSON.stringify(input.editorDrafts || [])); if (size > LIMITS.diagram) throw new Error('Editor recovery data is too large.'); // NEW
        if (input.references) { if (typeof input.references !== 'object' || Array.isArray(input.references) || Buffer.byteLength(JSON.stringify(input.references)) > LIMITS.diagram) throw new Error('Invalid private reference recovery data.'); for (const [hash, value] of Object.entries(input.references)) if (!/^[a-f0-9]{64}$/.test(hash) || digest(globalThis.TrellisReferenceCore.canonical(value)) !== hash) throw new Error('Private reference recovery failed verification.'); } // CHANGE: private preservation stays independent of the content queue and grants no publication authority.
    } // NEW
    function checkpoint(userId, sessionId, input) { // NEW
        validate(input); const key = JSON.stringify([userId, sessionId]); // NEW
        let writer = writers.get(key); // NEW
        if (!writer) { writer = { active: false, pending: null, waiters: [], revision: -1, sequence: 0 }; writers.set(key, writer); } // CHANGE
        if (input.revision < writer.revision) return Promise.reject(new Error('Stale recovery checkpoint.')); // NEW
        writer.revision = input.revision; // NEW
        const ticket = ++writer.sequence; // NEW: unapplied editor entries may change without a committed model revision.
        writer.pending = { ticket, record: { schema: 1, diagramId: canvas.diagramId, userId, sessionId, revision: input.revision, xml: input.xml, baseXml: input.baseXml, editorDrafts: input.editorDrafts || [], ...(input.references ? { references: input.references } : {}), at: now() } }; // CHANGE
        const promise = new Promise((resolve, reject) => writer.waiters.push({ ticket, resolve, reject })); // CHANGE
        if (!writer.active) { // NEW
            writer.active = true; // NEW
            void (async () => { // NEW
                try { while (writer.pending) { // NEW
                    const captured = writer.pending; writer.pending = null; // NEW
                    await writeAtomic(filename(userId, sessionId), JSON.stringify(captured.record)); // CHANGE
                    const completed = writer.waiters.filter(waiter => waiter.ticket <= captured.ticket); writer.waiters = writer.waiters.filter(waiter => waiter.ticket > captured.ticket); // CHANGE
                    completed.forEach(waiter => waiter.resolve({ ok: true, revision: captured.record.revision })); // CHANGE
                } } catch (error) { writer.pending = null; writer.waiters.splice(0).forEach(waiter => waiter.reject(error)); } // NEW
                finally { writer.active = false; } // NEW
            })(); // NEW
        } // NEW
        return promise; // NEW
    } // NEW
    /** Retained losses are immutable and independent of replaceable checkpoints and their discard operation. */ // CHANGE
    function retain(userId, sessionId, input) { // CHANGE
        validate(input); // CHANGE
        if (typeof input.lossId !== 'string' || !input.lossId || input.lossId.length > 256 || typeof input.reason !== 'string' || input.reason.length > 4096) throw new Error('Invalid retained draft identity.'); // CHANGE
        const payload = { schema: 1, retained: true, diagramId: canvas.diagramId, userId, sessionId, lossId: input.lossId, revision: input.revision, xml: input.xml, baseXml: input.baseXml, editorDrafts: input.editorDrafts || [], ...(input.references ? { references: input.references } : {}), reason: input.reason }; // CHANGE
        const contentHash = digest(JSON.stringify(payload)), file = path.join(directory, digest(JSON.stringify([userId, sessionId, input.lossId])) + '.retained.json'); // CHANGE
        const task = (retainWrites.get(file) || Promise.resolve()).catch(() => {}).then(async () => { // CHANGE
            const existing = await readBounded(file, LIMITS.diagram * 4).then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
            if (existing && existing.contentHash !== contentHash) throw new Error('This retained draft identity already contains different work.'); // CHANGE
            const record = existing || { ...payload, contentHash, at: now() }; if (!existing) await writeAtomic(file, JSON.stringify(record)); // CHANGE
            return { ok: true, retained: true, lossId: input.lossId, draftId: path.basename(file), draftHash: digest(JSON.stringify(record)), editors: (record.editorDrafts || []).map(editor => ({ id: editorId(editor), targets: editor.targets, adapter: editor.recovery?.adapter, context: editor.recovery?.context || {} })) }; // CHANGE
        }).finally(() => { if (retainWrites.get(file) === task) retainWrites.delete(file); }); // CHANGE
        retainWrites.set(file, task); return task; // CHANGE
    } // CHANGE
    async function restore(userId) { // NEW
        const names = await fs.readdir(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // NEW
        if (names.length > 4096) throw new Error('Too many private recovery checkpoints.'); // NEW
        const records = []; // NEW
        for (const name of names.filter(name => /^[a-f0-9]{64}(?:\.retained)?\.json$/.test(name))) { // CHANGE
            try { // CHANGE
                const record = JSON.parse(await readBounded(path.join(directory, name), LIMITS.diagram * 4)); // NEW
                if (record.schema === 1 && record.diagramId === canvas.diagramId && record.userId === userId) { // NEW
                    validate(record); const draftHash = digest(JSON.stringify(record)), marker = await completion(path.join(directory, name), draftHash); // NEW
                    const editorDrafts = (record.editorDrafts || []).map(editor => ({ ...editor, recoveryId: editorId(editor), resolved: !!marker.all || marker.editors.includes(editorId(editor)) })); // NEW
                    records.push({ ...record, editorDrafts, draftId: name, draftHash, resolved: !!marker.all || editorDrafts.length > 0 && editorDrafts.every(editor => editor.resolved) }); // NEW
                } // NEW
            } // NEW
            catch (_) { /* A damaged session must not hide other valid author checkpoints. */ } // NEW
        } // NEW
        return { ok: true, drafts: records.sort((a, b) => b.at - a.at || b.revision - a.revision) }; // NEW
    } // NEW
    async function discard(userId, sessionId, revision) { // NEW
        if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid discarded checkpoint revision.'); // NEW
        const writer = writers.get(JSON.stringify([userId, sessionId])); // NEW
        if (writer?.active) await new Promise((resolve, reject) => writer.waiters.push({ ticket: writer.sequence, resolve, reject })); // CHANGE: a queued checkpoint cannot recreate a deliberately discarded draft.
        const file = filename(userId, sessionId); // NEW
        const record = await fs.readFile(file, 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (record && record.revision <= revision) await fs.rm(file, { force: true }); // NEW
        return { ok: true }; // NEW
    } // NEW
    /** Archive completed recovery without deleting its immutable original entries. */ // NEW
    async function complete(userId, draftId, draftHash, recoveredEditorId) { // CHANGE
        if (!/^[a-f0-9]{64}(?:\.retained)?\.json$/.test(draftId || '')) throw new Error('Invalid completed recovery draft.'); // NEW
        const file = path.join(directory, draftId), task = (completionWrites.get(file) || Promise.resolve()).catch(() => {}).then(async () => { // NEW
            const record = JSON.parse(await readBounded(file, LIMITS.diagram * 4)); // NEW
            if (record.diagramId !== canvas.diagramId || record.userId !== userId) throw new Error('This recovery draft belongs to another author.'); // NEW
            validate(record); if (digest(JSON.stringify(record)) !== draftHash) return { ok: false, superseded: true }; // NEW
            if (recoveredEditorId && !record.editorDrafts.some(editor => editorId(editor) === recoveredEditorId)) throw new Error('Unknown recovered editor.'); // NEW
            const marker = await completion(file, draftHash); if (recoveredEditorId) marker.editors = [...new Set([...marker.editors, recoveredEditorId])]; else marker.all = true; // NEW
            await writeAtomic(file + '.resolved', JSON.stringify(marker)); return { ok: true }; // NEW
        }).finally(() => { if (completionWrites.get(file) === task) completionWrites.delete(file); }); completionWrites.set(file, task); return task; // NEW
    } // NEW
    return { checkpoint, retain, restore, discard, complete }; // CHANGE
} // NEW
