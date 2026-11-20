/** Exercise the actual four-sample profiler and native V8 artifact writer without application fixtures. */ // CHANGE
const test = require('node:test'); // CHANGE
test('profiling infrastructure sample', async t => { // CHANGE
    const { fixtureProfile } = await import('../helpers/fixture-profile.mjs'); // CHANGE
    const profile = fixtureProfile(t, 'profiling-infrastructure'); // CHANGE
    profile.mark('setup'); profile.ready(); // CHANGE
    t.after(() => { profile.mark('scenario'); profile.mark('cleanup'); profile.finish(); }); // CHANGE
}); // CHANGE
