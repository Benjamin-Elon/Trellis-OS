/** Retained subscriber history must not become an ever-growing current transport book. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import {setup} from './helpers/csa-integration.mjs'; // NEW
import {createExchangeVault} from '../src/main/trellis-exchange-vault.js'; // NEW
import {writeImmutable} from '../src/main/trellis-syncthing-service.js'; // NEW
import {canonical,digest} from '../src/main/trellis-share-protocol.js'; // NEW
import path from 'node:path'; // NEW
import {createExchangeArchive} from '../src/main/trellis-exchange-archive.js'; // NEW
/** Disclosed historical fixture uses the production encrypted writer and accepted coordinator queue. */ // NEW
async function retainContacts(f,id,value,count){ // NEW
    const vault=createExchangeVault({canvas:f.alice.canvas,transport:f.alice.transport,writeImmutable}),archive=createExchangeArchive({directory:path.join(f.alice.canvas.folderPath,'.trellis','exchange-archive'),writeImmutable}),requestHash=digest('phase5-retained-contacts-'+count); // CHANGE
    await f.alice.store.commitExchange('phase5-retained-contacts-'+count,requestHash,async state=>{ // NEW
        const {archiveChange,...prior}=state.exchangeRecords[id],preparedPosition={epoch:state.epoch,sequence:state.sequence,hash:state.headHash}; // NEW
        const record={...prior,revision:prior.revision+1,previousDigest:digest(canonical(state.exchangeRecords[id])),requestHash,preparedPosition,archiveChange:{...await archive.prepare(state.exchangeArchiveRoot,id,null),archived:false},...await vault.sealHead(value,id,await vault.load(state))}; // CHANGE: the fixture obeys the same accepted archive-root fencing as production CSA decisions.
        return {type:'batch',requestHash,preparedPosition,records:[record]}; // NEW
    }); // NEW
} // NEW
test('archived CSA identities keep current contact bookkeeping bounded at fixed active work',{timeout:120000},async t=>{ // NEW
    const f=await setup(t);await f.command('publish','csa.publish',f.data);await f.command('request','csa.request',{id:'enrollment',sizeId:'base',count:1,pickupId:'pickup-2026-06-01',offerRevision:1},'bob');await f.command('accept','csa.decide',{enrollmentId:'enrollment',accept:true}); // NEW
    await f.command('close','csa.end',{reason:'Finished fixture',announcement:'The future pickups are cancelled.'});await f.owner.archiveClosed('season'); // NEW
    const state=await f.alice.store.snapshot(),head=Object.values(state.exchangeRecords).find(head=>head.csa?.contacts),base=await f.owner.inspect(head.id),samples=[];assert.ok(head); // NEW
    const originalBytes=Buffer.byteLength(canonical(head)); // NEW
    for(const count of [512,10000]){ // NEW
        const book=structuredClone(base);for(let index=0;index<count;index++)book.entries[digest(canonical([f.entry.id,'retired-member-'+index]))]={communityId:f.entry.id,identityId:'retired-member-'+index}; // NEW
        await retainContacts(f,head.id,book,count);await f.owner.maintainContacts();await f.alice.store.checkpoint();const current=await f.alice.store.snapshot(),contacts=await f.owner.contactEntries(); // CHANGE: measure steady state after production accepted maintenance, retaining the original size limit and deadline.
        const archived=await f.owner.inspect('csa-contact-history-'+digest(head.id));assert.equal(Object.keys(archived.entries).length,count);assert.equal(contacts.length,1);assert.equal(contacts[0].entry.id,f.entry.id); // NEW: compaction retains encrypted historical metadata and the settlement trust anchor.
        samples.push({archivedIdentities:count,currentHeads:Object.keys(current.exchangeRecords).length,currentContactBytes:Buffer.byteLength(canonical(current.exchangeRecords[head.id])),returnedContacts:contacts.length}); // NEW
    } // NEW
    t.diagnostic('PHASE5_CSA_CONTACT_BOUNDS: '+JSON.stringify({fixture:'One production closed season; owner/member authorization fixture; historical accepted contact metadata seeded through the encrypted accepted queue, not 10,000 native identities; no new memberships or delivery claims',originalBytes,samples})); // NEW
    assert.ok(samples.at(-1).currentContactBytes<=originalBytes+4096,'Current CSA contact metadata must use the retained archive rather than embedding every historical identity'); // NEW
}); // NEW
