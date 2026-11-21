/** Shared business readiness derived exclusively from accepted project policy and recent transport health. */ // CHANGE
export function exchangeProjectAvailability(canvas, state, telemetry, coordinatorAvailable = true) { // CHANGE
    const binding = state?.community?.binding; // CHANGE
    if (!coordinatorAvailable || canvas.pending || canvas.paused || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced || telemetry?.paused) return { available: false, newBusiness: false, reason: 'Waiting for the active garden coordinator. Local inventory changes remain pending.' }; // CHANGE
    if (!binding?.communityId) return { available: true, newBusiness: false, reason: 'Join a community before creating new Exchange commitments. Existing obligations remain available for settlement.' }; // CHANGE
    const backup = state.backupConsents?.find(policy => !policy.detached && policy.eligible && policy.approval.payload.communityId === binding.communityId && policy.approval.payload.bindingGeneration === binding.generation && policy.acceptance?.payload.ready === true); // CHANGE
    const connected = backup && (backup.role.deviceId === canvas.coordinatorDeviceId || telemetry?.available && telemetry.connections?.[backup.role.deviceId]?.connected === true); // CHANGE
    return { available: !!connected, newBusiness: !!connected, communityId: binding.communityId, reason: connected ? '' : 'Waiting for the community coordinator backup to connect and verify this project. Local inventory changes remain pending.' }; // CHANGE
} // CHANGE
