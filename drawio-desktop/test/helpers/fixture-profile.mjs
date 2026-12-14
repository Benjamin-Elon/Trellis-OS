/** Opt-in, disjoint wall-time phases for test fixtures; never logs fixture contents. */ // CHANGE
const disabled = Object.freeze({ mark() {}, ready() {}, finish() {} }); // CHANGE

/** Bracket fixture-owned teardown hooks. Call ready after registering cleanup and completing setup. */ // NEW
export function profileSetup(t, fixture) {
    if (process.env.TRELLIS_TEST_PROFILE !== '1') return disabled.ready;
    const profile = fixtureProfile(t, fixture);
    t.after(() => profile.mark('application-and-assertions'));
    return () => {
        profile.mark('setup');
        t.after(() => { profile.mark('cleanup'); profile.finish(); });
    };
}
export function fixtureProfile(t, fixture) { // CHANGE
    if (process.env.TRELLIS_TEST_PROFILE !== '1') return disabled; // CHANGE
    const phases = []; let previous = performance.now(); // CHANGE
    function mark(phase) { // CHANGE
        const current = performance.now(); phases.push({ phase, durationMs: current - previous }); previous = current; // CHANGE
    } // CHANGE
    return { // CHANGE
        mark, // CHANGE
        ready() { previous = performance.now(); }, // CHANGE
        finish() { console.log('FIXTURE_PROFILE:' + JSON.stringify({ version: 1, fixture, test: t.fullName || t.name, phases })); } // CHANGE
    }; // CHANGE
} // CHANGE
