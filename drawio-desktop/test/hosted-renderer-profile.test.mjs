import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('hosted renderer only adds masked Chromium namespace rules to the pinned Docker baseline', async () => {
    const profile = JSON.parse(await readFile(new URL('../deploy/hosted-renderer-seccomp.json', import.meta.url)));
    const additions = profile.syscalls.splice(-2);
    assert.equal(createHash('sha256').update(JSON.stringify(profile)).digest('hex'),
        '840fa11a410d9815df611cd20d3ab39b5c24025f358fac11e8a19687ed4e9803');
    const namespaces = 0x10000000 | 0x20000000 | 0x40000000;
    assert.deepEqual(additions, ['clone', 'unshare'].map(name => ({
        names: [name], action: 'SCMP_ACT_ALLOW',
        args: [{ index: 0, value: ((name === 'clone' ? 0x7e020000 : 0xffffffff) & ~namespaces) >>> 0,
            valueTwo: 0, op: 'SCMP_CMP_MASKED_EQ' }]
    })));
    const services = await readFile(new URL('../deploy/compose.hosted-local.yml', import.meta.url), 'utf8');
    assert.match(services, /no-new-privileges:true/);
    assert.doesNotMatch(services, /--no-sandbox|SYS_ADMIN|privileged:\s*true|unconfined/i);
});
