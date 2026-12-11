/** Restricted field delivery: public project authority, device-targeted encryption, and accepted-position monotonicity. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    const identity = root.TrellisIdentityProtocol, encoder = new TextEncoder(); // NEW
    const canonical = value => identity.canonical(value); // NEW
    const context = value => canonical(['trellis-field', 1, value.shareId, value.identityId, value.targetDeviceId, value.id]); // NEW
    async function verifyEd(record, pem) { // NEW
        try { const bytes = identity.un64(pem.replace(/-----[^-]+-----|\s/g, '')), key = await crypto.subtle.importKey('spki', bytes, { name: 'Ed25519' }, false, ['verify']); return await crypto.subtle.verify('Ed25519', key, identity.un64(record.signature), encoder.encode(canonical(record.payload))); } catch (_) { return false; } // NEW
    } // NEW
    /** Precompute crypto only; the shared native reducer still makes every eligibility and handoff decision. */ // NEW
    async function authority(evidence, anchor, trustedStart) { // CHANGE
        if (!evidence || !Array.isArray(evidence.ancestry) || evidence.ancestry.length > 256 || encoder.encode(JSON.stringify(evidence)).length > 8 * 1024 * 1024) throw Error('Field authority exceeds its verification limit.'); // NEW
        const signatures = new Map(), hashes = new Map(), signed = async (record, key) => { const text = canonical(record); hashes.set(text, await identity.fingerprint(record)); signatures.set(canonical([record, key]), await verifyEd(record, key)); }; // NEW
        let key = trustedStart?.publicKey || anchor.genesisCoordinatorPublicKey || anchor.coordinatorPublicKey; // CHANGE: only an identity-authorized route may supply the verified continuation pin.
        for (const frame of evidence.ancestry) { // NEW
            const transition = frame.transition?.payload; await signed(frame.authority, key); // NEW
            if (transition?.authority) await signed(transition.authority, key); // NEW
            await signed(frame.transition, transition?.mode === 'planned' ? key : transition?.successorPublicKey); // NEW
            await signed(transition?.readiness, transition?.successorPublicKey); key = transition?.successorPublicKey; // NEW
        } // NEW
        await signed(evidence.authority, key); // NEW
        const rules = root.TrellisAuthorityRules.create({ canonical, digest: text => { if (!hashes.has(text)) throw Error('Unverified field authority hash.'); return hashes.get(text); }, safeId: value => { if (!/^[A-Za-z0-9_-]{1,160}$/.test(value || '')) throw Error('Invalid field authority identifier.'); return value; }, verifyRecord: (record, publicKey) => signatures.get(canonical([record, publicKey])) === true }); // NEW
        return rules.verifyProjectAuthorityChain(evidence, anchor, trustedStart); // CHANGE
    } // NEW
    async function seal(value, targetKey) { // NEW
        const ephemeral = await identity.keyPair('ECDH'), shared = await identity.sharedKey(ephemeral.privateKey, targetKey); // NEW
        try { return { version: 1, exchangeKey: ephemeral.publicKey, envelope: await identity.seal(value.body, shared, context(value)) }; } finally { shared.fill(0); } // NEW
    } // NEW
    async function open(value, privateKey) { // NEW
        if (value.delivery?.version !== 1) throw Error('Unsupported automatic field delivery.'); // NEW
        const shared = await identity.sharedKey(privateKey, value.delivery.exchangeKey); // NEW
        try { return await identity.open(value.delivery.envelope, shared, context(value)); } finally { shared.fill(0); } // NEW
    } // NEW
    /** Same-position refreshes are valid; conflicting hashes and returns to a known older epoch are rejected. */ // NEW
    function checkPosition(previous, next, evidence) { // NEW
        if (!previous) return; // NEW
        if (previous.epoch === next.epoch) { if (next.sequence < previous.sequence || next.sequence === previous.sequence && next.hash !== previous.hash) throw Error('Field delivery regressed or forked its accepted position.'); return; } // NEW
        const epochs = evidence.ancestry.map(frame => frame.authority.payload.parent.epoch).concat(evidence.authority.payload.parent.epoch); // NEW
        if (epochs.indexOf(previous.epoch) < 0 || epochs.indexOf(next.epoch) <= epochs.indexOf(previous.epoch)) throw Error('Field delivery does not descend from the cached project authority.'); // NEW
    } // NEW
    root.TrellisFieldDelivery = Object.freeze({ authority, verifyEd, seal, open, checkPosition, context }); // NEW
})(globalThis); // NEW
