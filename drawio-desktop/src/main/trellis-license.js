/** Normalize the existing v2 oath record before signing identity metadata. */ // NEW
export function licenseRecord(value) { // NEW
    const paths = { personal: false, education: false, commercial: true, unsure: true }; // NEW
    if (!value || value.version !== '2' || !Object.hasOwn(paths, value.path) || value.contactGuidance !== paths[value.path]) throw new Error('Complete the license and oath before continuing.'); // NEW
    const result = { version: '2', path: value.path, contactGuidance: paths[value.path] }; // NEW
    for (const key of ['name', 'email', 'organization', 'signature', 'oathCompletedAt']) { // NEW
        const text = typeof value[key] === 'string' ? value[key].trim() : ''; // NEW
        if (text.length > 1000 || key !== 'organization' && !text) throw new Error('The license record is incomplete. Review the license fields.'); // NEW
        result[key] = text; // NEW
    } // NEW
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email) || !Number.isFinite(Date.parse(result.oathCompletedAt)) || result.contactGuidance && !result.organization) throw new Error('The license record is incomplete. Review the license fields.'); // NEW
    return result; // NEW
} // NEW
