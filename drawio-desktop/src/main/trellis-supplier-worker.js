import { parentPort, workerData } from 'node:worker_threads';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Supplier_Matching_Core.js';

parentPort.postMessage(globalThis.TrellisSupplierMatchingCore.match(workerData));
