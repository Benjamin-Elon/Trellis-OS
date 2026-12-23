/** Projected only from accepted, owner-authorised diagram attributes. Never forward raw anchors. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-spatial.js';
export function publishedGardenPoints(state,binding,members) {
    const points=[], S=globalThis.TrellisSpatial;
    if (!binding?.communityId || binding.generation==null) return points;
    for (const {node} of state.cells) {
        const raw=node.getAttribute('trellis_geographic_publication');
        if (!raw || node.getAttribute('garden_module')!=='1') continue;
        let grant;
        try { grant=JSON.parse(raw); } catch { continue; }
        if (grant?.v!==1 || grant.communityId!==binding.communityId || grant.generation!==binding.generation ||
            (state.store?.projectOwnership === 1 ? !state.store.users.some(user=>user.admin && !user.disabled && user.id===grant.owner) : grant.owner!==node.getAttribute('trellis_owner_user_id')) || !members.some(member=>member.userId===grant.owner)) continue;
        const point=S.preview(S.anchor(node.getAttribute(S.key)),grant.visibility);
        if (point) points.push(point);
    }
    return points;
}
