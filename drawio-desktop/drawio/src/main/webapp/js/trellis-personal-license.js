/** Shared normalization for signed desktop and phone personal acceptance. */ // NEW
(function(root) {
/** Normalize personal acceptance; retain signed v2 records without granting project coverage. */ // CHANGE
function licenseRecord(value) { // NEW
    const paths = { personal: false, education: false, commercial: true, unsure: true }; // NEW
    const personal = value?.version === '3' && value.termsVersion === '2'; // NEW: storage format changes without changing the terms already accepted.
    if (!personal && (!value || value.version !== '2' || !Object.hasOwn(paths, value.path) || value.contactGuidance !== paths[value.path])) throw new Error('Complete the license and oath before continuing.'); // CHANGE
    const result = personal ? { version: '3', termsVersion: '2' } : { version: '2', path: value.path, contactGuidance: paths[value.path] }; // CHANGE
    for (const key of personal ? ['name', 'email', 'signature', 'oathCompletedAt'] : ['name', 'email', 'organization', 'signature', 'oathCompletedAt']) { // CHANGE
        const text = typeof value[key] === 'string' ? value[key].trim() : ''; // NEW
        if (text.length > 1000 || key !== 'organization' && !text) throw new Error('The license record is incomplete. Review the license fields.'); // NEW
        result[key] = text; // NEW
    } // NEW
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email) || !Number.isFinite(Date.parse(result.oathCompletedAt)) || result.contactGuidance && !result.organization) throw new Error('The license record is incomplete. Review the license fields.'); // NEW
    return result; // NEW
} // NEW

root.TrellisPersonalLicense = Object.freeze({ licenseRecord });
})(globalThis); // NEW
