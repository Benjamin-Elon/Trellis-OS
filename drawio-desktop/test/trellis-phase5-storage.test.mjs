/** Exercise the production encrypted index with retained history and fixed point queries. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import {createExchangeKeyIndex} from '../src/main/trellis-exchange-key-index.js'; // NEW
import {canonical,digest} from '../src/main/trellis-share-protocol.js'; // NEW
test('ten thousand historical encryption keys retain bounded verified access without enumeration',{timeout:120000},async t=>{ // NEW
 const nodes=new Map(),counts={keyNodeReads:0,writes:0,remoteRequests:0,enumerations:0}; // NEW
 const archive={readKeyNode:async address=>{counts.keyNodeReads++;assert.ok(nodes.has(address));return nodes.get(address);},storeKeyNode:async node=>{counts.writes++;const address=digest(canonical(node));nodes.set(address,node);return address;}}; // NEW
 const index=createExchangeKeyIndex({archive,shareId:'phase5'});let root=null,oldRoot;const rows=[]; // NEW
 for(let n=0;n<10000;n++){const key=Buffer.from(digest('key-'+n),'hex').toString('base64'),id=digest(Buffer.from(key,'base64'));rows.push({id,key});root=await index.insert(root,id,key);if(n===127)oldRoot=root;} // NEW
 const samples=[];for(const n of [0,127,5000,9999]){const before={...counts};assert.equal(await index.lookup(root,rows[n].id),rows[n].key);const reads=counts.keyNodeReads-before.keyNodeReads;assert.ok(reads<=65);assert.equal(counts.writes,before.writes);samples.push({identity:n,keyNodeReads:reads,writes:0,remoteRequests:0});} // NEW
 assert.equal(await index.lookup(oldRoot,rows[9999].id),null);assert.equal(await index.lookup(oldRoot,rows[0].id),rows[0].key); // NEW
 t.diagnostic('PHASE5_STORAGE: '+JSON.stringify({fixture:'in-memory immutable archive adapter; real encrypted key nodes and production index; no filesystem or network latency qualification',identities:10000,retainedNodes:nodes.size,activeRootFields:Object.keys(root).length,samples,...counts})); // NEW
}); // NEW
