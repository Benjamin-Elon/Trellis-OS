/** Transactional offline store: an operation and its counter commit together. // NEW */
export async function openStore() {
    const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('trellis-field-v1', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('records');
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    function transaction(mode, operation) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction('records', mode), records = tx.objectStore('records'); let result;
            tx.oncomplete = () => resolve(result); tx.onerror = tx.onabort = () => reject(tx.error || new Error('Offline write interrupted.'));
            operation(records, value => { result = value; });
        });
    }
    return {
        /** Replace the encrypted library index and its changed records as a single commit. */ // NEW
        commitCommunity(entries, removed) {
            return transaction('readwrite', records => {
                for (const key of removed) records.delete(key);
                for (const [key, value] of entries) records.put(value, key);
            });
        },
        /** Allocate a combined task/alert request atomically; each action receives its own durable outcome. */ // NEW
        recordOperations(counterKey, workKey, createOperations, overlay) { // NEW
            return transaction('readwrite', (records, done) => { // NEW
                const counter = records.get(counterKey), work = records.get(workKey); let received = 0; // NEW
                function apply() { // NEW
                    if (++received !== 2) return; // NEW
                    try { // NEW
                        const previous = counter.result?.counter || 0, operations = createOperations(previous), value = work.result; // NEW
                        if (!value || !operations.length) throw Error('Field work is unavailable.'); // NEW
                        const pending = { ...value.pending, operations: [...value.pending.operations, ...operations] }, updated = { ...value, pending, display: overlay(value.work, pending), lastSaved: Date.now() }; // NEW
                        records.put({ counter: previous + operations.length }, counterKey); records.put(updated, workKey); done(updated); // NEW
                    } catch (_) { records.transaction.abort(); } // NEW
                } // NEW
                counter.onsuccess = apply; work.onsuccess = apply; // NEW
            }); // NEW
        }, // NEW
        get(key) { return transaction('readonly', (records, done) => { const request = records.get(key); request.onsuccess = () => done(request.result); }); },
        put(key, value) { return transaction('readwrite', (records, done) => { records.put(value, key); done(value); }); },
        update(key, transform) { return transaction('readwrite', (records, done) => { const request = records.get(key); request.onsuccess = () => { try { const value = transform(request.result); records.put(value, key); done(value); } catch (_) { records.transaction.abort(); } }; }); },
        /** Commit counter allocation and its operation atomically, including rapid taps. */ // NEW
        recordOperation(counterKey, workKey, createOperation, overlay) { // NEW
            return transaction('readwrite', (records, done) => {
                const counter = records.get(counterKey), work = records.get(workKey);
                let received = 0;
                function apply() {
                    if (++received !== 2) return;
                    try {
                        const next = (counter.result?.counter || 0) + 1, operation = createOperation(next), value = work.result;
                        const pending = { ...value.pending, operations: [...value.pending.operations, operation] };
                        const updated = { ...value, pending, display: overlay(value.work, pending), lastSaved: Date.now() };
                        records.put({ counter: next }, counterKey); records.put(updated, workKey); done(updated);
                    } catch (_) { records.transaction.abort(); }
                }
                counter.onsuccess = apply; work.onsuccess = apply;
            });
        }
    };
}
