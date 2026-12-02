import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
/** Phase 5 exercises authority changes at the encrypted publication boundary. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import {channelFixture} from './helpers/exchange-integration.mjs'; // NEW
import {createSeedChannelPolicy} from '../src/main/trellis-exchange-channel-policy.js'; // NEW
import {announceActivityEndpoint,publishActivityViews} from '../src/main/trellis-exchange-activity-transport.js'; // NEW
import {digest,signRecord} from '../src/main/trellis-share-protocol.js'; // NEW
import {writeAtomic} from '../src/main/trellis-syncthing-service.js'; // NEW

test('revocation accepted during Activity encryption prevents a new recipient ciphertext',async t=>{ // NEW
 const f=await channelFixture(t);let revoked=false; // NEW
 const authority=async anchor=>{const source=Object.values(f.gardens).find(row=>row.anchor.shareId===anchor.shareId);let evidence=await source.evidence();if(revoked&&source===f.bob)evidence=signRecord({...evidence.payload,revision:evidence.payload.revision+1,members:[],exchangeScopes:[]},source.keys.privateKey);return {evidence,position:projectAuthorityRecord(evidence.payload.coordination).payload.parent,coordinatorEndpoint:await source.transport.endpoint()};}; // NEW
 const policy=createSeedChannelPolicy({agreement:f.agreement,authority,transport:f.alice.transport,isOnline:()=>true}); // NEW
 await announceActivityEndpoint(f.directory,f.bob.transport,writeAtomic,async()=>{}); // NEW
 const filename=path.join(f.directory,'activity/views',digest(f.bob.deviceId)+'.json'); // NEW
 await publishActivityViews({directory:f.directory,agreement:f.agreement,origin:f.getOrigin(),readPolicy:nonce=>policy.read(nonce),transport:{...f.alice.transport,seal:async(value,recipients,channel)=>{const sealed=await f.alice.transport.seal(value,recipients,channel);if(recipients[0].payload.deviceId===f.bob.deviceId)revoked=true;return sealed;}},writeAtomic,publish:async()=>{},isOnline:()=>true,now:Date.now}); // NEW
 assert.equal(revoked,true);await assert.rejects(fs.access(filename),{code:'ENOENT'}); // NEW
}); // NEW
