const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { spawnSync } = require('node:child_process'); // CHANGE
const test = require('node:test'); // CHANGE

/** Native input, real image decoding and per-monitor density are checked for both formats. */ // CHANGE
for (const variant of ['svg', 'png']) for (const dpr of [1, 2]) { // CHANGE
    test(variant + ' planting artwork preserves native behavior at DPR ' + dpr, { timeout: 180000 }, () => { // CHANGE
        const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
        const output = path.join(__dirname, '../test-results/planting-image-verification-' + variant + '-dpr' + dpr + '.json'); // CHANGE
        const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/planting-image-benchmark.cjs'), '--mode=verify', '--variant=' + variant, '--dpr=' + dpr, '--output=' + output], { env, windowsHide: true, encoding: 'utf8', timeout: 175000 }); // CHANGE
        assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
        assert.match(result.stdout, /PLANTING_IMAGE_RESULT:/, result.stderr); // CHANGE
        const report = JSON.parse(fs.readFileSync(output, 'utf8')); // CHANGE
        assert.equal(report.complete, true); assert.equal(report.variant, variant); assert.equal(report.devicePixelRatio, dpr); // CHANGE
        assert.ok(report.verification.checks.length >= (variant === 'png' ? 55 : 45)); // CHANGE
        assert.ok(report.visual.fraction < .01 && report.visual.meanChannelDifference < .1); assert.equal(report.exports.length, 2); // CHANGE
        assert.equal(report.verification.snapshot.entries, 0); assert.equal(report.verification.snapshot.reservedPixelBytes, 0); // CHANGE
        if (variant === 'png') assert.equal(report.densityChangeVerified, true); // CHANGE
        process.stdout.write(result.stdout.match(/PLANTING_IMAGE_RESULT:[^\r\n]*/)[0] + '\n'); // CHANGE
    }); // CHANGE
} // CHANGE
