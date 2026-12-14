/** Presentation-only messages shared by desktop and phone; never rewrite an error or infer a successful operation. */ // CHANGE
(function (root) { // CHANGE
    'use strict'; // CHANGE
    const pending = 'Confirmation pending. Check status before retrying.'; // CHANGE
    const messages = Object.freeze({ // CHANGE
        PEER_PENDING: pending, COORDINATOR_HANDOFF_PENDING: pending, // CHANGE
        JOURNAL_CONFLICT: 'This post changed elsewhere. Review the latest version.', // CHANGE
        JOURNAL_ACCESS_REMOVED: 'Your access to this journal was removed.', // CHANGE
        JOURNAL_IDENTITY_CHANGED: 'Your account changed. Reopen the journal.' // CHANGE
    }); // CHANGE
    /** Keep actionable validation messages; replace implementation failures with the action owner's concise fallback. */ // CHANGE
    function errorMessage(error, fallback = '') { // CHANGE
        if (Object.hasOwn(messages, error?.code)) return messages[error.code]; // CHANGE
        let text = String(typeof error === 'string' ? error : error?.message || '').trim(); // CHANGE
        text = text.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '').replace(/^Error:\s*/, ''); // CHANGE: Electron's transport wrapper is not part of the user's problem.
        if (!text) return fallback; // CHANGE
        if (['TypeError', 'ReferenceError', 'SyntaxError'].includes(error?.name)) return fallback || 'Could not complete this action. Your changes have not been confirmed.'; // CHANGE: native exception messages can expose implementation details without naming their exception class.
        if (text === 'Could not confirm this change yet. Trellis will retry the original change in the background.') return 'Confirmation pending. Trellis will keep trying.'; // CHANGE
        if (/^The Grand Exchange is awaiting qualified coordinator\b/.test(text)) return 'Exchange is not connected yet.'; // CHANGE
        const technicalContext = /\b(?:schema|payload|manifest|protocol|checkpoint|epoch|signature)\b/i.test(text); // CHANGE
        const invalidTechnicalState = technicalContext && /\b(?:invalid|mismatch|unsupported|missing|unauthorized|stale|expired)\b/i.test(text); // CHANGE
        const implementationFailure = /hash mismatch|\b(?:SQLITE_[A-Z_]+|TypeError|ReferenceError|SyntaxError)\b|^Cannot (?:read|set) properties of (?:undefined|null)\b/i.test(text); // CHANGE: also recognize native messages whose exception type was removed by transport.
        if (invalidTechnicalState || implementationFailure) return fallback || 'Could not complete this action. Your changes have not been confirmed.'; // CHANGE: preserve the original error and actionable validation while omitting implementation mechanics.
        return text; // CHANGE
    } // CHANGE
    root.TrellisUIMessages = Object.freeze({ errorMessage }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis); // CHANGE
