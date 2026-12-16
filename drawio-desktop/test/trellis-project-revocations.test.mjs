import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { confirmsRevocation, signRevocation } from '../src/main/trellis-project-revocations.js';

const key=generateKeyPairSync('ed25519');
const canvas={shareId:'share',diagramId:'project',coordinatorDeviceId:'coordinator',
    coordinatorPublicKey:key.publicKey,coordinatorEpoch:'epoch',membershipVersion:4};
const proof=signRevocation(canvas,'target',5,key.privateKey);

test('only the pinned coordinator can withdraw the matching project replica',()=>{
    assert.equal(confirmsRevocation(canvas,'target',proof),true);
    assert.equal(confirmsRevocation(canvas,'another',proof),false);
    for(const change of [{diagramId:'other'},{shareId:'other'},{coordinatorDeviceId:'other'},
        {coordinatorEpoch:'next'},{coordinatorPublicKey:generateKeyPairSync('ed25519').publicKey}])
        assert.equal(confirmsRevocation({...canvas,...change},'target',proof),false);
    assert.equal(confirmsRevocation(canvas,'target',{...proof,payload:{...proof.payload,version:6}}),false);
    assert.equal(confirmsRevocation(canvas,'target',null),false);
});

test('membership replay cannot withdraw a later admission or disturb a pending invitation',()=>{
    for(const change of [{membershipVersion:5},{membershipVersion:6},{joinMembershipVersion:5},
        {pending:true},{backupOnly:true},{departureRequestId:'pending'}])
        assert.equal(confirmsRevocation({...canvas,...change},'target',proof),false);
    assert.deepEqual(Object.keys(proof.payload).sort(),
        ['coordinator','diagramId','epoch','kind','shareId','target','version']);
});
