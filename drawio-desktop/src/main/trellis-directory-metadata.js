/** A disposable display index consumes authenticated pages; it never supplies authorization, source keys or project permissions. */ // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { nearestDistance } from './trellis-project-summary.js'; // NEW
import { parseJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { proofError } from './trellis-proof-store.js'; // NEW

const normalized = text => String(text || '').normalize('NFKC').toLowerCase(); // NEW
/** Database is the existing native SQLite constructor; tests may inject Node's SQLite implementation. */ // NEW
export function createDirectoryMetadataIndex({ Database, filename, secret = crypto.randomBytes(32), assertActive = () => {} }) { // NEW
    const db = new Database(filename); let reference = null, viewer = null, removed = new Set(), closed = false; // NEW
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS directory_roots (scope TEXT PRIMARY KEY, root TEXT NOT NULL, expected INTEGER NOT NULL, seen INTEGER NOT NULL, cursor TEXT, complete INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS directory_rows (scope TEXT NOT NULL, root TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, classification TEXT NOT NULL, name TEXT NOT NULL, search TEXT NOT NULL, cities TEXT NOT NULL, metadata TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(scope,id)); CREATE INDEX IF NOT EXISTS directory_rows_root ON directory_rows(scope,root);'); // NEW
    db.function('garden_distance', value => nearestDistance(reference, JSON.parse(value))); // NEW
    db.function('garden_removed', id => removed.has(id) ? 1 : 0);
    db.function('garden_joined', value => !viewer || JSON.parse(value).members?.some(member => member.identityId === viewer) ? 1 : 0); // NEW
    const active = () => { assertActive(); if (closed) throw proofError('ABORT_ERR', 'Directory index is closed.'); }; // NEW
    function transaction(operation) { db.exec('BEGIN IMMEDIATE'); try { const result = operation(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; } } // NEW
    function insert(scope, root, row, kind, communityName = '') { // NEW
        const text = canonical(row); if (Buffer.byteLength(text) > LIMITS.metadata) throw proofError('INPUT_LIMIT', 'Directory display metadata exceeds its byte limit.'); // NEW
        const search = normalized([row.name, row.description, communityName, ...(row.moduleCities || []).map(city => [city.name, city.region, city.country].join(' '))].join(' ')); // NEW
        db.prepare('INSERT INTO directory_rows VALUES (?,?,?,?,?,?,?,?,?,?)').run(scope, root, row.diagramId, kind, row.classification || (kind === 'community' ? 'shared' : 'private'), normalized(row.name), search, canonical(row.moduleCities || []), text, digest(text)); // NEW
    } // NEW
    /** Advance a bounded number of verified pages. No incomplete population is returned as a complete search result. */ // NEW
    async function advance(source, readPage, { maximumPages = 2 } = {}) { // NEW
        active(); if (!Number.isInteger(maximumPages) || maximumPages < 1 || maximumPages > 8) throw proofError('INPUT_LIMIT', 'Invalid directory indexing step.'); // NEW
        const root = source.cacheRoot || source.root?.hash || 'empty'; let state = db.prepare('SELECT * FROM directory_roots WHERE scope=?').get(source.id); // NEW
        if (!state || state.root !== root) { transaction(() => { db.prepare('DELETE FROM directory_rows WHERE scope=?').run(source.id); db.prepare('INSERT OR REPLACE INTO directory_roots VALUES (?,?,?,?,?,?)').run(source.id, root, source.count, 0, null, source.count === 0 ? 1 : 0); }); state = db.prepare('SELECT * FROM directory_roots WHERE scope=?').get(source.id); } // NEW
        if (state.expected !== source.count) throw proofError('PROOF_CONTRADICTION', 'Directory count changed beneath its authenticated root.'); // NEW
        for (let step = 0; !state.complete && step < maximumPages; step++) { // NEW
            const page = await readPage(state.cursor ? JSON.parse(state.cursor) : null); active(); if (canonical(page.root) !== canonical(source.root)) throw proofError('PROOF_ROOT_CHANGED', 'Directory changed while indexing. Restart pagination.'); // NEW
            transaction(() => { // NEW
                for (const record of page.records) { const row = record.value.value; if (record.value.field !== 'gardenSummaries' || row.diagramId !== record.value.key) throw proofError('INVALID_PROOF', 'Invalid directory display metadata.'); insert(source.id, root, { ...row, communityId: source.communityId, communityName: source.name }, 'community', source.name); } // NEW
                const seen = state.seen + page.records.length; if (seen > source.count || !page.next && seen !== source.count || page.next && !page.records.length) throw proofError('INVALID_PROOF', 'Directory display index is incomplete or repeated.'); // NEW
                db.prepare('UPDATE directory_roots SET seen=?,cursor=?,complete=? WHERE scope=?').run(seen, page.next ? canonical(page.next) : null, page.next ? 0 : 1, source.id); // NEW
            }); state = db.prepare('SELECT * FROM directory_roots WHERE scope=?').get(source.id); // NEW
        } return { complete: !!state.complete, indexed: state.seen, total: state.expected }; // NEW
    } // NEW
    /** Local catalog summaries join the same global ordering, without opening unrelated project documents or images. */ // NEW
    function replaceLibrary(rows, community) { // NEW
        active(); const root = digest(canonical(rows)), id = community ? 'community:' + community.id : 'library'; if (db.prepare('SELECT root FROM directory_roots WHERE scope=?').get(id)?.root === root) return { id, root: { hash: root }, count: rows.length }; // NEW
        transaction(() => { db.prepare('DELETE FROM directory_rows WHERE scope=?').run(id); for (const row of rows) insert(id, root, row, community ? 'community' : 'library', community?.name); db.prepare('INSERT OR REPLACE INTO directory_roots VALUES (?,?,?,?,?,?)').run(id, root, rows.length, rows.length, null, 1); }); return { id, root: { hash: root }, count: rows.length }; // NEW
    } // NEW
    function query(sources, { removedIds = [], accessFilter = 'all', sort = 'access', reveal = false, search = '', view = 'all', referenceCity = null, viewerIdentityId = null, accessibleOnly = false, ownedOnly = false, cursor = null, countOnly = false } = {}) { // NEW
        active(); if (typeof search !== 'string' || search.length > 1000 || !['all', 'private', 'shared', 'communities'].includes(view) && !/^community:[A-Za-z0-9_-]{1,160}$/.test(view)) throw proofError('INVALID_PROOF', 'Invalid directory query.'); // NEW
        if (!['all', 'accessible', 'owner', 'coordinator', 'gardener', 'visitor', 'none'].includes(accessFilter) ||
            !['access', 'nearest', 'name'].includes(sort)) throw proofError('INVALID_PROOF', 'Invalid access filter or project order.');
        search = search.trim();
        reveal = !!search && reveal === true;
        removed = new Set(removedIds);
        const roots = sources.map(source => [source.id, source.cacheRoot || source.root?.hash || 'empty', source.count]).sort((a, b) => a[0].localeCompare(b[0])), root = digest(canonical([roots, removedIds])), queryHash = digest(canonical([normalized(search), view, referenceCity, viewerIdentityId, accessibleOnly, ownedOnly, accessFilter, sort, reveal])); reference = referenceCity; viewer = viewerIdentityId; // NEW
        let offset = 0; // NEW
        if (cursor) { const { mac, ...payload } = cursor; if (payload.root !== root || payload.queryHash !== queryHash || !Number.isSafeInteger(payload.offset) || payload.offset < 0 || Object.keys(payload).some(key => !['root', 'queryHash', 'offset'].includes(key)) || typeof mac !== 'string' || mac !== crypto.createHmac('sha256', secret).update(canonical(payload)).digest('hex')) throw proofError('PROOF_ROOT_CHANGED', 'The directory or query changed. Restart pagination.'); offset = payload.offset; } // NEW
        const progress = roots.map(([id, hash, count]) => { const state = db.prepare('SELECT * FROM directory_roots WHERE scope=?').get(id); return { id, indexed: state?.root === hash ? state.seen : 0, total: count, complete: state?.root === hash && !!state.complete }; }); // NEW
        if (progress.some(source => !source.complete)) return { status: 'indexing', root, progress, gardens: [], next: null }; // NEW
        db.exec('CREATE TEMP TABLE IF NOT EXISTS selected_roots (scope TEXT PRIMARY KEY, root TEXT); DELETE FROM selected_roots;'); for (const [id, hash] of roots) db.prepare('INSERT INTO selected_roots VALUES (?,?)').run(id, hash); // NEW
        const scope = view.startsWith('community:') ? "kind='community' AND scope=?" : view === 'communities' ? "kind='community'" : view === 'private' || view === 'shared' ? "kind='library' AND classification=?" : '1=1'; // NEW
        // Join only this identity's private projection to the selected, authenticated
        // community rows. A publication without membership cannot inherit local details.
        const parameters = [normalized(search), ...(scope.includes('?') ? [view] : [])];
        const included = accessFilter === 'all' ? '1' : accessFilter === 'accessible'
            ? "joined AND (role IS NOT NULL OR COALESCE(json_extract(metadata,'$.projectOwnership'),json_extract(personal,'$.projectOwnership'),0)<>1)"
            : 'role=?';
        const cte = `WITH candidates AS (
            SELECT r.*, ROW_NUMBER() OVER (PARTITION BY r.id ORDER BY CASE r.kind WHEN 'community' THEN 0 ELSE 1 END, r.scope) AS chosen,
                CASE WHEN r.kind='library' THEN 1 ELSE garden_joined(r.metadata) END AS member,
                MAX(CASE WHEN r.kind='library' THEN r.metadata END) OVER (PARTITION BY r.id) AS personal
            FROM directory_rows r JOIN selected_roots s ON r.scope=s.scope AND r.root=s.root
        ), membership AS (
            SELECT *, CASE WHEN garden_removed(id)=1 THEN 0 WHEN member=1 OR (
                json_extract(personal,'$.shareId')=json_extract(metadata,'$.shareId') AND
                json_extract(personal,'$.roleMembership') > json_extract(metadata,'$.membershipVersion')
            ) THEN 1 ELSE 0 END AS joined
            FROM candidates WHERE chosen=1
        ), eligible AS (
            SELECT *, CASE WHEN joined=0 THEN 'none'
                WHEN json_extract(personal,'$.shareId')=json_extract(metadata,'$.shareId') OR kind='library'
                    THEN json_extract(personal,'$.accessRole') END AS role
            FROM membership WHERE instr(search,?)>0 AND ${scope}
                ${accessibleOnly ? 'AND joined=1' : view === 'all' ? "AND (joined=1 OR json_extract(metadata,'$.projectOwnership')=1)" : ''}
                ${ownedOnly ? 'AND personal IS NOT NULL AND joined=1' : ''}
        ), matches AS (
            SELECT *, ${included} AS included
            FROM eligible
        ) `;
        if (!['all', 'accessible'].includes(accessFilter)) parameters.push(accessFilter);
        const counts = db.prepare(cte + 'SELECT COUNT(*) AS hits, COUNT(CASE WHEN included THEN 1 END) AS filtered FROM matches').get(...parameters);
        const total = reveal ? counts.hits : counts.filtered, otherMatches = search ? counts.hits - counts.filtered : 0;
        if (countOnly) return { status: 'ready', root, total };
        const rank = "CASE role WHEN 'owner' THEN 0 WHEN 'coordinator' THEN 1 WHEN 'gardener' THEN 2 WHEN 'visitor' THEN 3 WHEN 'none' THEN 5 ELSE 4 END";
        const order = (sort === 'access' ? rank + ',' : '') + (sort === 'name' ? '' : 'distance IS NULL,distance,') + 'name,id,scope';
        const rows = db.prepare(cte + 'SELECT metadata,hash,role,joined,garden_distance(cities) AS distance FROM matches ' +
            (reveal ? '' : 'WHERE included ') + 'ORDER BY ' + order + ' LIMIT 30 OFFSET ?').all(...parameters, offset);
        const gardens = [];
        let bytes = 0;
        for (const row of rows) {
            const size = Buffer.byteLength(row.metadata);
            if (gardens.length && bytes + size > LIMITS.metadata) break;
            if (digest(row.metadata) !== row.hash) throw proofError('PROOF_HASH', 'Directory display cache is corrupt.');
            bytes += size;
            const { roleMembership, ...garden } = parseJson(row.metadata, LIMITS.metadata);
            gardens.push({ ...garden, ...(viewer ? { joined: !!row.joined } : {}), ...(row.role && (row.role !== 'none' || garden.projectOwnership === 1)
                ? { accessRole: row.role, projectOwnership: 1 } : {}), distanceKm: row.distance });
        }
        let next = null; if (offset + gardens.length < total) { const payload = { root, queryHash, offset: offset + gardens.length }; next = { ...payload, mac: crypto.createHmac('sha256', secret).update(canonical(payload)).digest('hex') }; } // NEW
        return { status: 'ready', root, gardens, total, otherMatches, next }; // NEW
    } // NEW
    return { advance, replaceLibrary, query, close() { if (!closed) { closed = true; db.close(); } } }; // NEW
} // NEW
