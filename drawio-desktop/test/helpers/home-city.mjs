/** Shared catalog city for isolated identity fixtures; production always resolves its own catalog. */ // NEW
export const testHomeCity = Object.freeze({ cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country', latitude: 0, longitude: 0 }); // NEW
export const testLicense = Object.freeze({ version: '2', path: 'personal', contactGuidance: false, name: 'Test user', email: 'test@example.com', organization: '', signature: 'Test user', oathCompletedAt: '2026-11-24T12:00:00.000Z' }); // NEW: isolated fixture acceptance, never a production default.
