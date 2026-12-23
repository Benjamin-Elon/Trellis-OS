/** Locate controls in the live gate, excluding the inert startup overlay. */
function gateButton(screen, label) {
    return `[...document.querySelectorAll('.trellis-identity-gate [data-onboarding-screen="${screen}"] button')].find(button=>button.textContent===${JSON.stringify(label)} && !button.disabled && !button.closest("[inert]"))`;
}

/** Re-enter login after creating a disposable identity through IPC. Startup
 * can independently authenticate the editor while the gate is changing. */
async function resumeIdentity(run, until, ui) {
    const authenticated = `(!!window.${ui} && TrellisIdentityGate.isReady(window.${ui}))`;
    for (const [screen, label] of [['login', 'Connect existing identity'], ['connection', 'Back to log in']]) {
        const control = gateButton(screen, label);
        await until(authenticated + ' || !!' + control, screen + ' actions');
        await run('if (!' + authenticated + ') ' + control + '?.click(); void 0;', label);
    }
    await until(authenticated, 'authenticated editor callback');
}

// A signed-out gate may exist while the startup splash still owns keyboard input.
const loginReady = `(() => {
    const password = document.querySelector('.trellis-identity-gate [data-onboarding-screen="login"] input[type="password"]:enabled');
    return !!password && !password.closest('[inert]') && !document.querySelector('#geInfo.trellis-startup-splash');
})()`;

module.exports = { gateButton, loginReady, resumeIdentity };
