/** Accepted project input reused by source and packaged production worker checks. */ // NEW
import { digest } from '../../src/main/trellis-share-protocol.js'; // NEW
const escape = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;'); // NEW
export function fieldWorkerJob() { // NEW
    const store = { version: 1, usersEnabled: true, users: [{ id: 'worker', name: 'Field tester', admin: true, portableIdentityId: 'identity', disabled: false }], invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="diagram" trellis_history_id="diagram" trellis_users_json="' + escape(JSON.stringify(store)) + '"><mxCell parent="0"/></object><object id="role" trellis_role_user_id="worker" role_title="Garden care"><mxCell parent="1" vertex="1"><mxGeometry width="100" height="50" as="geometry"/></mxCell></object><object id="board" board_key="KANBAN_BOARD"><mxCell parent="1" vertex="1"><mxGeometry x="50" y="50" width="600" height="600" as="geometry"/></mxCell></object><object id="task" trellis_field_object_id="task" kanban_card="1" title="Water seedlings" task_assignee_role_ids_json="[&quot;role&quot;]" workflow_state="TODO"><mxCell parent="board" vertex="1"><mxGeometry x="50" y="50" width="150" height="80" as="geometry"/></mxCell></object></root></mxGraphModel>'; // NEW
    return { version: 1, id: 'job', identityId: 'identity', workerId: 'worker', diagramId: 'diagram', deviceId: 'processor', xml, acceptedHash: digest(xml), packages: [] }; // NEW
} // NEW
