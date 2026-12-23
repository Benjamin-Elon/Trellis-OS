/** Shared contextual sections. Targets describe existing controls; guidance never owns domain writes. */ // NEW
(function (root) {
    'use strict';
    const sections = Object.create(null); // CHANGE: only authored section identifiers resolve.
    /** Stable identifiers retain progress when a title or instruction changes. */ // NEW
    function section(key, title, group, steps, standalone = true) { // CHANGE: internal child guidance is separate from standalone help eligibility.
        sections[key] = Object.freeze({ key, title, group, standalone, steps: Object.freeze(steps.map(([text, target]) => Object.freeze({ text, target }))) }); // CHANGE
    }

    section('settings', 'Garden settings', 'Garden', [
        ["Name this garden and choose its defaults. Use Edit in Explore to position its pin, then Use this location to return. OK saves the new position. The Project tab sets the shared growing location.", '[data-trellis-quickstart="settings-name"]'],
        ["Default bed sizes apply to beds added later. Edit existing bed and garden dimensions on the canvas.", '[data-trellis-quickstart="settings-units"]'], // CHANGE: explain decisions and consequences.
        ["OK saves pending Garden and Project settings together. Save City stores a city record separately, so cancelling Settings does not undo that city save.", '[data-trellis-quickstart="settings-save"]'] // CHANGE: explain decisions and consequences.
    ]);
    section('irrigation', 'Irrigation', 'Garden', [
        ["A bed needs a source with a compatible connector. Enter the source’s available flow and pressure before evaluating the supply.", '[data-trellis-quickstart="irrigation-source"]'], // CHANGE: explain decisions and consequences.
        ["Bed orientation, row spacing and inlet parts determine its irrigation layout. Configure the bed before connecting it to the source."], // CHANGE: explain decisions and consequences.
        ["Connect the source to the intended bed and inspect connection warnings. Analysis is an optional hydraulic check of the connected layout."] // CHANGE: explain decisions and consequences.
    ]);
    section('plan', 'Year planning', 'Planning', [
        ["The planning year belongs to the selected garden. Demand, allocation and reports must use that same year.", '[data-trellis-quickstart="plan-add-crops"]'], // CHANGE: explain decisions and consequences.
        ["Growing method, yield assumptions and harvest window determine how demand translates into required plantings.", '[data-year-plan-field="method"]'], // CHANGE: explain decisions and consequences.
        ["Define package units on the crop’s Packages tab before choosing them for self-use or sales demand."], // CHANGE: explain decisions and consequences.
        ["Demand needs a positive quantity, the intended unit and a dated window. Self-use and sales use separate demand lines.", '[data-trellis-quickstart="plan-review"]'], // CHANGE: explain decisions and consequences.
        ["Allocation reads the saved year plan. Resolve Plan Check issues and save; an unsaved draft is unavailable to allocation.", '[data-trellis-quickstart="plan-save"]'] // CHANGE: explain decisions and consequences.
    ]);
    section('crop-picker', 'Crop selection', 'Planning', [
        ["Choose the crop or variety for this plan. Applying the selection returns to the planner’s growing details.", '[data-trellis-quickstart="plan-crop-add"]'], // CHANGE: explain decisions and consequences.
        ["Apply the selected crops to the planner draft, or cancel to keep its previous crop selection.", '[data-trellis-quickstart="plan-crop-apply"]'] // CHANGE: explain decisions and consequences.
    ]);
    section('package-picker', 'Crop packages', 'Planning', [
        ["This picker uses package units already defined for the selected crop. Add missing definitions on that crop’s Packages tab first.", '[data-trellis-quickstart="plan-package-add"]'], // CHANGE: explain decisions and consequences.
        ["Apply the package choice, then set its demand quantity and dates in the parent planner.", '[data-trellis-quickstart="plan-package-apply"]'] // CHANGE: explain decisions and consequences.
    ]);
    section('allocation', 'Allocate plantings', 'Planning', [
        ["Allocation requires a saved year plan with positive demand. Choose a week and crop from the same garden and year."], // CHANGE: explain decisions and consequences.
        ["The bed needs enough suitable space. Find best bed searches for a placement; complete missing planting defaults before creation."], // CHANGE: explain decisions and consequences.
        ["The preview shows a proposed planting and warnings. Create planting commits it to the bed; changing the preview alone does not allocate space."] // CHANGE: explain decisions and consequences.
    ]);
    section('scheduler', 'Planting schedules', 'Planning', [
        ["The crop and growing method determine planting assumptions and compatible task recipes."], // CHANGE: explain decisions and consequences.
        ["Generated tasks follow the selected recipe and timing rules. Check recurrence and equipment requirements against how this planting will be managed."], // CHANGE: explain decisions and consequences.
        ["Preview shows projected dates, yield and warnings. Save commits the schedule and tasks; a failed save leaves the draft available for correction."] // CHANGE: explain decisions and consequences.
    ]);
    section('succession', 'Bed succession', 'Planning', [
        ["Occupancy follows the selected planting’s bed or overlapping cluster, rather than every planting in the garden."], // CHANGE: explain decisions and consequences.
        ["Dated bars show growing periods against the Today marker. The selected period and overlapping periods remain fully visible; other periods are dimmed."], // CHANGE: explain decisions and consequences.
        ["Select an Occupancy row, or use Previous and Next, to inspect another planting. Navigation changes selection without changing dates."] // CHANGE: explain decisions and consequences.
    ]);
    section('manual-succession', 'Create a succession', 'Planning', [ // NEW
        ["Add Turnover starts a successor from an annual planting’s occupied footprint. The source needs complete occupancy dates."], // CHANGE: explain decisions and consequences.
        ["The suggested start follows the source occupancy and may continue into the next year. Check the successor’s crop, timing, capacity and tasks before saving."], // CHANGE: explain decisions and consequences.
        ["Use Occupancy to compare source and successor periods. Inspect Schedule and Spacing to check the saved sequence and shared footprint."] // CHANGE: explain decisions and consequences.
    ]); // NEW
    section('planting-overlay', 'Planting views', 'Planning', [ // NEW
        ["Tasks shows linked tasks when available; Schedule shows their timing. These views inspect the same saved planting."], // CHANGE: match the renamed Tasks tab.
        ["Spacing edits remain a draft until Apply. Leaving or cancelling discards the draft, so apply reviewed spacing and offsets before switching away."], // CHANGE: explain decisions and consequences.
        ["Add Turnover creates a successor for an annual planting with complete occupancy dates. Its scheduler checks crop availability and capacity before creation."] // CHANGE: explain decisions and consequences.
    ]); // NEW

    section('team', 'Teams and roles', 'Modules', [
        ["A role card describes responsibility and can link a Trellis user. Its title alone does not grant editing or management access."], // CHANGE: explain decisions and consequences.
        ["Primary and secondary team membership affect team-based assignments and permission grants. Check membership before assigning shared work."], // CHANGE: explain decisions and consequences.
        ["People & Access shows effective permissions, including inherited and team grants. Change permissions there rather than relying on a role card’s name."] // CHANGE: explain decisions and consequences.
    ]);
    section('tasks', 'Task boards', 'Modules', [
        ["Planting schedules and Roadmap objects create tasks linked to their source. Check the board’s date range before treating a missing card as missing work."], // CHANGE: explain decisions and consequences.
        ["Edit Card offers corrections such as notes, available start dates and seed quantities. Generated titles and scheduling fields can remain read-only."], // CHANGE: explain decisions and consequences.
        ["For recurring work, choose This occurrence or Series deliberately. Series planning changes follow the source rule and preserve completed work."] // CHANGE: explain decisions and consequences.
    ]);

    section('recipes', 'Task recipes', 'Planning', [
        ["Select a garden and choose Task recipes beside Garden Settings. In This Garden, duplicate a recipe to make a variation without changing the original."], // CHANGE: explain decisions and consequences.
        ["Compatible growing methods and grown-for stages determine where a recipe can be used. Timing and recurrence must fit the intended planting."], // CHANGE: explain decisions and consequences.
        ["Recipe changes apply to future use. Existing plantings keep their saved recipe. Review required items when importing from another project."] // CHANGE: explain decisions and consequences. // CHANGE: plain-language UI.
    ]);

    section('equipment', 'Equipment planning', 'Tools', [
        ["An equipment definition describes capabilities and availability. Adding one does not add owned inventory stock."], // CHANGE: explain decisions and consequences.
        ["Crew requirements, work-time rules, maintenance and cost assumptions affect planning. Match the definition to the tasks where it will be used."], // CHANGE: explain decisions and consequences.
        ["A suggested tool is advisory until applied. Resolve the editor’s warnings before saving the definition you intend to use."] // CHANGE: explain decisions and consequences.
    ]);
    // CHANGE: the retired References manager has no standalone Quickstart surface.


    section('accounts', 'Accounts and devices', 'Projects', [
        ["Account & devices identifies the active Trellis identity and its approved computers. Check the identity before pairing or changing credentials."], // CHANGE: explain decisions and consequences.
        ["Pairing approves another computer through an invitation and approval exchange. Complete the requested approval before treating it as connected."], // CHANGE: explain decisions and consequences.
        ["Removing a device changes its approval; project access and synchronization have their own status. Check required authority confirmations before considering the change complete."] // CHANGE: explain decisions and consequences.
    ]);
    section('access', 'Join a project', 'Projects', [
        ["An invitation identifies its project and sender. Check both before completing identity and access steps."], // CHANGE: explain decisions and consequences.
        ["A submitted request can remain pending. Wait for confirmed approval rather than treating the request as permission to open or manage the project."], // CHANGE: explain decisions and consequences.
        ["After access is confirmed, open the project’s local copy. The invitee walkthrough helps locate its garden, saved plan and allocated plantings."] // CHANGE: explain decisions and consequences.
    ]);
    section('people', 'People and sharing', 'Projects', [
        ["Choose the intended recipient and included areas. A user invitation and approval of another computer solve different access needs."], // CHANGE: explain decisions and consequences.
        ["Roles control editing. Members can see downloaded project content. Review access and sharing support before inviting someone."], // CHANGE: explain decisions and consequences. // CHANGE: plain-language UI.
        ["Delivery and approval are separate states. Follow the invitation’s status and any requested reply before assuming the recipient has access."] // CHANGE: explain decisions and consequences.
    ]);
    section('community', 'Community sharing', 'Projects', [
        ["Community membership and access inside a garden are separate. Joining a community does not grant permission to edit its gardens."], // CHANGE: explain decisions and consequences.
        ["Admission submits the selected project and garden description for review. Check that it is the project you intend to share before sending."], // CHANGE: explain decisions and consequences.
        ["A pending admission awaits the community’s response. Use the accepted status before treating the garden as admitted."] // CHANGE: explain decisions and consequences.
    ]);
    section('sync', 'Garden project sync', 'Projects', [
        ["Local save status describes this computer’s copy. Synchronization describes exchange with approved computers; check both when work appears missing elsewhere."], // CHANGE: explain decisions and consequences.
        ["Approve a new computer through Account & devices before relying on synchronization. A project invitation alone does not confirm device pairing."], // CHANGE: explain decisions and consequences.
        ["Follow the shown recovery action if a computer is offline. Check pending changes before retrying."] // CHANGE: explain decisions and consequences. // CHANGE: plain-language UI.
    ]);
    section('exchange-overview', 'Request seeds', 'Projects', [
        ["Open Seeds and choose Find seeds. Choose your community and check the crop, quantity and terms before requesting seeds."],
        ["The grower must accept your request. Check My exchanges for the agreed quantities and your next step."],
        ["Activity separates Your action needed from Waiting on others. Record handover or receipt only after it happens; an unread badge does not confirm an agreement operation."] // CHANGE: explain decisions and consequences.
    ]);
    section('csa-overview', 'CSA subscriptions', 'Projects', [
        ["Before enrolling, compare pickup dates, prices and collection arrangements with the subscription you need."], // CHANGE: explain decisions and consequences.
        ["In Farm shares, open My subscriptions for upcoming pickups and requests awaiting approval. Producers can open Manage farm shares to review requests and confirm pickups."],
        ["Open the intended pickup and check its status before recording collection or sending a private message. Activity shows whether the next action belongs to you or someone else."] // CHANGE: explain decisions and consequences.
    ]);

    section('management', 'Management', 'Management', [
        ["Choose a confirmed responsibility below. Project and community administration, garden access and business ownership grant different authority; each area retains its own permitted actions."] // CHANGE: explain decisions and consequences.

    ]);
    section('manage-access', 'Manage people and access', 'Management', [
        ["Effective access combines direct, inherited and team grants. Select the exact area before deciding which grant needs to change."], // CHANGE: explain decisions and consequences.
        ["Removing a direct grant may leave inherited access in place. Review remaining effective permissions after changing user or team grants."], // CHANGE: explain decisions and consequences.
        ["Access requests arrive in Messages. Check the requested area and preset before approving or denying; a pending request grants no access."], // CHANGE: explain decisions and consequences.
        ["Project Owners manage every garden and the shared inventory. Use Make Project Owner to give a member the same authority. Older projects keep their separate administrator and garden owner roles."] // CHANGE: explain decisions and consequences.
    ]);
    section('manage-community', 'Manage a community', 'Management', [
        ["Community administrators manage community details and its directory, rather than permissions inside each garden."], // CHANGE: explain decisions and consequences.
        ["Garden admissions need review of the submitted project and description. Community acceptance does not grant members access inside that garden."], // CHANGE: explain decisions and consequences.
        ["Changing administrators or detaching a garden affects the community relationship. Existing project permissions are managed separately."] // CHANGE: explain decisions and consequences.
    ]);
    section('inventory', 'Owner inventories', 'Management', [
        ["New projects share one inventory across all gardens and Project Owners. Earlier projects keep each garden owner's stock separate."], // CHANGE: explain decisions and consequences. // CHANGE: plain-language UI.
        ["Use the intended crop, variety and stock unit for quantity. Protected and reserved amounts constrain stock available for other commitments."], // CHANGE: explain decisions and consequences.
        ["Check the accepted save result before making commitments against changed stock. A pending or rejected operation has not confirmed the new quantity."] // CHANGE: explain decisions and consequences.
    ]);
    section('exchange', 'Seed trading', 'Management', [
        ["Project Owners manage trades for all gardens in a new project. In earlier projects, the garden owner manages trades. Each approval records who made it."], // CHANGE: explain decisions and consequences.
        ["Choose Offer seeds or Ask for seeds. Check your garden and stock, then review the community and public listing preview before publishing."],
        ["My exchanges shows terms and the next required action. Check quantities before approval. Open Activity to see who needs to act."],
        ["Record handover and receipt only after they happen. Use amendment or cancellation when terms change, and inspect pending status before submitting again."] // CHANGE: explain decisions and consequences.
    ]);
    section('csa', 'CSA management', 'Management', [
        ["Publishing uses the saved year plan. Check the pickup dates and available quantities before offering a season."], // CHANGE: explain decisions and consequences.
        ["Pending enrollment requests do not reserve capacity. Compare remaining capacity for the requested dates before accepting a subscriber."], // CHANGE: explain decisions and consequences.
        ["Collection belongs to a specific pickup date and subscriber. Record it only after collection and check the accepted result rather than relying on an unread badge."], // CHANGE: explain decisions and consequences.
        ["Use revision and correction controls when commitments change. Published commitments and past pickups have their own validation; a pending operation still needs confirmation."] // CHANGE: explain decisions and consequences.
    ]);

    section('messages', 'Messages and conversations', 'Projects', [ // CHANGE
        ["Open Messages in Member Hub. Choose the intended project or community before opening a conversation or request. Requests have their own review controls."], // CHANGE: explain decisions and consequences.
        ["Shared conversations include current members; private conversations keep selected participants. Muting changes attention, rather than visible unread history."], // CHANGE: explain decisions and consequences.
        ["An uncertain edit retains its draft and uses Confirm edit. Check sending and confirmation status before submitting the same change again."] // CHANGE: explain decisions and consequences.
    ]); // NEW
    section('seed-listing', 'Publish a seed listing', 'Management', [ // NEW
        ["The community, listing type, owned garden and crop identify the offer. Verify the source before committing its seed quantity."], // CHANGE: explain decisions and consequences.
        ["Title, general area and description are public. Keep private pickup details out of those fields and enter a whole seed quantity."], // CHANGE: explain decisions and consequences.
        ["Enter zero to offer free seeds, or set a price for the full quantity and confirm its currency. Choose Swap to request seeds in return."], // CHANGE: explain decisions and consequences.
        ["The public preview is the offer others will see. After publishing, check for an accepted or pending result before trying again."] // CHANGE: explain decisions and consequences.
    ]); // NEW
    section('csa-publication', 'Publish a CSA season', 'Management', [ // NEW
        ["Preview the saved CSA plan for the owned garden and year. Its dated pickup capacity must support the season intended."], // CHANGE: explain decisions and consequences.
        ["Timezone and collection window determine pickup arrangements. Check them together with the season dates before publication."], // CHANGE: explain decisions and consequences.
        ["Share sizes and multipliers determine how subscriptions consume capacity; per-pickup prices determine offered terms. Review currency before confirming prices."], // CHANGE: explain decisions and consequences.
        ["Compare the final preview with intended commitments before publishing. Check confirmation and pending status before submitting publication again."] // CHANGE: explain decisions and consequences.
    ]); // NEW
    sections['seed-listing'] = Object.freeze({ ...sections['seed-listing'], authority: 'exchange' }); sections['csa-publication'] = Object.freeze({ ...sections['csa-publication'], authority: 'csa' }); // NEW
    /** Nested forms reuse their parent's authored essentials and keep independent review positions. */ // NEW
    for (const [key, title, parent, indices] of [['irrigation-source', 'Water source', 'irrigation', [0]], ['irrigation-bed', 'Irrigated bed setup', 'irrigation', [1, 2]], ['share-delivery', 'Invitation delivery', 'people', [2]], ['sync-device', 'Add another computer', 'accounts', [1, 2]]]) sections[key] = Object.freeze({ ...sections[parent], key, title, steps: Object.freeze(indices.map(index => sections[parent].steps[index])) });
    // CHANGE: child definitions support active parent guidance without independent entry points.
    for (const key of ['crop-picker', 'package-picker', 'share-delivery', 'sync-device']) sections[key] = Object.freeze({ ...sections[key], standalone: false }); // NEW
    const surfaces = Object.freeze({ share: 'people', 'source-create': 'irrigation-source', 'source-edit': 'irrigation-source', 'bed-setup': 'irrigation-bed', 'share-invite': 'people', 'community-create': 'community', 'community-admit': 'community', 'join-request': 'access', 'join-waiting': 'access', delivery: 'share-delivery', device: 'sync-device', sync: 'sync' }); // CHANGE
    /** Both entry points use these exact native task groups; dynamic validators only append corrections. */ // NEW
    const workflows = Object.freeze({ // NEW
        settings: [['settings-source', 'settings-source'], ['settings-identity', 'settings-name'], ['settings-location', 'settings-city'], ['settings-dimensions', 'settings-units', 'settings-bed-width', 'settings-bed-length'], ['settings-save', 'settings-save']], // CHANGE: project location and garden identity live on different tabs.
        scheduler: [['schedule-identity', 'schedule-crop', 'schedule-method'], ['schedule-timing', 'schedule-dates', 'schedule-season'], ['schedule-tasks-review', 'schedule-tasks', 'schedule-recipe'], ['schedule-preview', 'schedule-preview'], ['schedule-commit', 'schedule-save']], // NEW: contextual help and the succession journey use the same native groups.
        allocation: [['allocation-selection', 'allocation-week', 'allocation-crop'], ['allocation-setup', 'allocation-bed', 'allocation-defaults'], ['allocation-commit', 'allocation-preview', 'allocation-create']], // NEW
        irrigation: [['irrigation-source', 'irrigation-source'], ['irrigation-bed', 'irrigation-bed'], ['irrigation-connect', 'irrigation-connect']], // NEW
        'source-create': [['source-create-details', 'source-label', 'source-connector', 'source-size'], ['source-create-supply', 'source-flow', 'source-pressure', 'source-commit']], // NEW
        'source-edit': [['source-edit-details', 'source-label', 'source-connector', 'source-size'], ['source-edit-supply', 'source-flow', 'source-pressure', 'source-commit']], // NEW
        'bed-setup': [['bed-layout', 'bed-orientation', 'bed-rows', 'bed-rowSpacing', 'bed-spacing'], ['bed-supply', 'bed-inletPart', 'bed-rowPart', 'bed-summary']], // NEW
        'share-invite': [['share-recipient', 'share-create'], ['share-access', 'share-role', 'share-coordination', 'share-areas', 'share-submit', 'share-status']], // NEW
        'community-create': [['community-identity', 'community-name', 'community-description', 'community-location'], ['community-project', 'community-garden', 'community-newName', 'projects-image', 'community-gardenDescription', 'community-submit', 'community-status']], // CHANGE
        'community-admit': [['community-admission', 'community-garden', 'community-newName', 'projects-image', 'community-gardenDescription', 'community-submit', 'community-status']], // CHANGE
        'join-request': [['join-person', 'join-details', 'join-name'], ['join-submit', 'join-sender', 'join-request']], // NEW
        'join-waiting': [['join-approval', 'join-progress']] // NEW
    }); // NEW
    const planGroups = Object.freeze(['year-crops', 'growing', 'harvest', 'crop-packages', 'demand-setup', 'demand-values', 'review', 'save']); // NEW
    /** Essential groups refer to explicitly registered native controls, never translated button labels. */ // NEW
    const controls = { // NEW
        'crop-picker': [['selection', 'plan-crop-search', 'plan-crop-add'], ['apply', 'plan-crop-apply']], // NEW
        'package-picker': [['selection', 'plan-package-add'], ['apply', 'plan-package-apply']], // NEW
        scheduler: [['planting', 'schedule-crop', 'schedule-method', 'schedule-dates'], ['tasks', 'schedule-tasks', 'schedule-recipe'], ['save', 'schedule-save']], // NEW
        'manual-succession': [['source', 'planting-add-turnover'], ['schedule', 'schedule-save'], ['navigate', 'succession-edit']], // NEW
        'planting-overlay': [['views', 'planting-view-cards', 'planting-view-schedule'], ['spacing', 'planting-view-spacing'], ['turnover', 'planting-add-turnover']], // NEW
        messages: [['review', 'message-list'], ['audience', 'message-list', 'message-composer'], ['response', 'message-status', 'message-list']], // CHANGE
        'seed-listing': [['source', 'listing-source'], ['details', 'listing-details'], ['terms', 'listing-terms'], ['publish', 'listing-publish']], // NEW
        'csa-publication': [['source', 'csa-source'], ['details', 'csa-details'], ['prices', 'csa-prices'], ['publish', 'csa-confirm', 'csa-submit']], // NEW
        succession: [['bed', 'succession-bed'], ['windows', 'succession-windows'], ['edit', 'succession-edit']], // NEW
        team: [['roles', 'team-add', 'team-roles'], ['membership', 'team-members'], ['access', 'team-access']], // NEW
        tasks: [['board', 'tasks-board'], ['details', 'tasks-edit'], ['progress', 'tasks-progress']], // NEW
        recipes: [['choose', 'recipes-tabs', 'recipes-search', 'recipes-new'], ['definition', 'recipes-definition', 'recipes-schedule'], ['save', 'recipes-save']], // NEW
        equipment: [['choose', 'equipment-choose'], ['rules', 'equipment-rules'], ['save', 'equipment-save']], // NEW
        // CHANGE: the retired References surface has no guide-control registration.
        accounts: [['identity', 'account-identity'], ['pairing', 'account-devices'], ['security', 'account-security']], // NEW
        access: [['invitation', 'join-text', 'join-continue'], ['approval', 'join-continue', 'join-request'], ['open', 'join-open']], // NEW
        people: [['recipient', 'share-create'], ['access', 'share-role', 'share-areas'], ['delivery', 'share-submit', 'share-status']], // NEW
        community: [['community', 'community-sharing'], ['garden', 'community-garden'], ['status', 'community-status']], // NEW
        sync: [['status', 'share-manage-sync'], ['device', 'share-add-device', 'share-create'], ['recovery', 'share-manage-sync']], // NEW
        'exchange-overview': [['views', 'exchange-tabs'], ['browse', 'exchange-browse'], ['activity', 'exchange-activity']], // NEW
        'csa-overview': [['seasons', 'csa-seasons'], ['subscriptions', 'csa-subscriptions'], ['pickups', 'csa-pickups']], // NEW
        management: [['responsibilities']], // NEW: explanation-only groups route through the confirmed responsibility list.
        'manage-access': [['area', 'access-area'], ['grants', 'access-grants'], ['requests', 'access-requests'], ['accounts', 'access-accounts']], // NEW
        'manage-community': [['details', 'community-details'], ['reviews', 'community-reviews'], ['administrators', 'community-admins']], // NEW
        inventory: [['workspace', 'inventory-workspace'], ['stock', 'inventory-stock'], ['save', 'inventory-save']], // NEW
        exchange: [['listings', 'exchange-listings'], ['publish', 'exchange-publish'], ['agreements', 'exchange-agreements'], ['handover', 'exchange-handover']], // NEW
        csa: [['publication', 'csa-publish'], ['enrollment', 'csa-enrollment'], ['pickup', 'csa-manage-pickups'], ['revisions', 'csa-revisions']] // NEW
    }; // NEW
    for (const [key, groups] of Object.entries(controls)) sections[key] = Object.freeze({ ...sections[key], groups: Object.freeze(groups.map(([id, ...targets], index) => Object.freeze({ id, targets: Object.freeze(targets), text: sections[key].steps[index].text, explanationOnly: !targets.length }))) }); // NEW
    for (const key of ['settings', 'allocation', 'irrigation', 'scheduler']) sections[key] = Object.freeze({ ...sections[key], groups: Object.freeze(workflows[key].map(([id, ...targets]) => Object.freeze({ id, targets: Object.freeze(targets), message: id, explanationOnly: false }))) }); // CHANGE
    const planMessages = ['confirmThePlanningYearThenUseAdd', 'forTheSelectedCropChooseAVariety', 'chooseTheSelectedCropSHarvestWindow', 'plan-crop-packages', 'openSelfSufficiencyThenUseManagePackages', 'forTheSelectedCropSDemandLine', 'reviewPlanCheckReadTheWarningsAnd', 'saveThePlanWhenPlanCheckAllows']; // NEW
    sections.plan = Object.freeze({ ...sections.plan, groups: Object.freeze(planGroups.map((id, index) => Object.freeze({ id, message: planMessages[index], targets: Object.freeze([]), dynamic: true, explanationOnly: false }))) }); // NEW
    for (const [key, parent, indices] of [['irrigation-source', 'irrigation', [0]], ['irrigation-bed', 'irrigation', [1, 2]], ['share-delivery', 'people', [2]]]) if (sections[parent].groups) sections[key] = Object.freeze({ ...sections[key], groups: Object.freeze(indices.map(index => sections[parent].groups[index])) }); // CHANGE: child topics share native groups without duplicated standalone topics.
    sections['sync-device'] = Object.freeze({ ...sections['sync-device'], groups: Object.freeze([['device', 'share-add-device', 'share-create', 'account-devices'], ['recovery', 'share-manage-sync', 'account-security']].map(([id, ...targets], index) => Object.freeze({ id, targets: Object.freeze(targets), text: sections['sync-device'].steps[index].text, explanationOnly: false }))) }); // CHANGE: Accounts wording preserves existing child group identifiers.
    /** Completion policies describe teaching tasks, not a second set of business rules. */ // NEW
    const taskPolicies = { // NEW
        settings: { 'settings-source': 'fields', 'settings-identity': 'fields', 'settings-location': 'fields', 'settings-dimensions': 'fields', 'settings-save': 'action:settings-saved' }, // NEW
        plan: { 'year-crops': 'action:crops-applied', growing: 'fields', harvest: 'fields', 'crop-packages': 'fields', 'demand-setup': 'action:demand-added', 'demand-values': 'fields', review: 'inspect', save: 'action:plan-committed' }, // NEW
        allocation: { 'allocation-selection': 'fields', 'allocation-setup': 'inspect', 'allocation-commit': 'action:planting-created' }, // NEW
        irrigation: { 'irrigation-source': 'inspect', 'irrigation-bed': 'inspect', 'irrigation-connect': 'action:irrigation-connected' }, // NEW
        scheduler: { 'schedule-identity': 'fields', 'schedule-timing': 'fields', 'schedule-tasks-review': 'inspect', 'schedule-preview': 'action:schedule-previewed', 'schedule-commit': 'action:schedule-saved' }, // NEW
        'irrigation-source': { 'irrigation-source': 'inspect' }, 'irrigation-bed': { 'irrigation-bed': 'inspect', 'irrigation-connect': 'action:irrigation-connected' }, // NEW
        'crop-picker': { selection: 'inspect', apply: 'action:crops-applied' }, 'package-picker': { selection: 'inspect', apply: 'action:packages-applied' }, // NEW
        'seed-listing': { source: 'fields', details: 'fields', terms: 'fields', publish: 'action:listing-published' }, // NEW
        'csa-publication': { source: 'inspect', details: 'fields', prices: 'fields', publish: 'action:season-published' }, // NEW
        inventory: { workspace: 'inspect', stock: 'fields', save: 'action:inventory-saved' }, // NEW
        recipes: { choose: 'inspect', definition: 'fields', save: 'action:recipe-saved' }, equipment: { choose: 'inspect', rules: 'fields', save: 'action:equipment-saved' }, // NEW
        succession: { bed: 'explanation', windows: 'explanation', edit: 'inspect' }, // NEW
        'manual-succession': { source: 'inspect', schedule: 'action:schedule-saved', navigate: 'inspect' }, // NEW
        'planting-overlay': { views: 'inspect', spacing: 'explanation', turnover: 'explanation' } // NEW
    }; // NEW
    /** Consequence/caution groups remain explanations; they never require a real trade or authority change. */ // NEW
    for (const [key, definition] of Object.entries(sections)) sections[key] = Object.freeze({ ...definition, groups: Object.freeze((definition.groups || []).map(group => { // NEW
        const [kind, action] = (taskPolicies[key]?.[group.id] || 'explanation').split(':'); // NEW
        return Object.freeze({ ...group, completion: Object.freeze({ kind, ...(action ? { action } : {}) }) }); // NEW
    })) }); // NEW
    const formPolicies = { // NEW
        'source-create': { 'source-create-details': 'fields', 'source-create-supply': 'action:source-saved' }, 'source-edit': { 'source-edit-details': 'fields', 'source-edit-supply': 'action:source-saved' }, // NEW
        'bed-setup': { 'bed-layout': 'fields', 'bed-supply': 'fields', 'bed-repairs': 'fields' }, // NEW
        'share-invite': { 'share-recipient': 'fields', 'share-access': 'action:invitation-delivered' }, // NEW
        'community-create': { 'community-identity': 'fields', 'community-project': 'action:community-submitted' }, 'community-admit': { 'community-admission': 'action:community-submitted' }, // NEW
        'join-request': { 'join-person': 'explanation', 'join-submit': 'action:join-submitted' }, 'join-waiting': { 'join-approval': 'explanation' } // NEW
    }; // NEW
    function completionFor(section, group, form) { // NEW
        const policy = formPolicies[form]?.[group] || taskPolicies[section]?.[group] || 'explanation'; // NEW
        const [kind, action] = policy.split(':'); return { kind, ...(action ? { action } : {}) }; // NEW
    } // NEW
    // Short, written prompts share the teaching identifiers with the full, narrated instructions.
    const hints = {
        settings: { 'settings-source': 'Choose how to set up this garden.', 'settings-identity': 'Give your garden a name.', 'settings-location': 'Set the project location.', 'settings-dimensions': 'Choose units and default bed dimensions.', 'settings-save': 'Save your garden settings.' },
        plan: {
            'year-crops': 'Add a crop to begin planning your growing season.',
            growing: 'Choose a growing method for the selected crop.',
            harvest: 'Set the harvest window and expected yield.',
            'crop-packages': 'Choose how to package this crop.',
            'demand-setup': 'Add a demand line for this crop.',
            'demand-values': 'Enter the quantity and dates you need.',
            review: 'Review the warnings in Plan Check.',
            save: 'Save your plan for the year.'
        },
        'crop-picker': { selection: 'Choose the crops you want to grow.', apply: 'Apply your selection to the plan.' },
        'package-picker': { selection: 'Choose packages for this crop.', apply: 'Apply your package choices.' },
        allocation: { 'allocation-selection': 'Choose a week and crop to allocate.', 'allocation-setup': 'Choose a bed and review planting defaults.', 'allocation-commit': 'Check the preview and create your planting.' },
        scheduler: { 'schedule-identity': 'Choose a crop and planting method.', 'schedule-timing': 'Set the planting dates for this season.', 'schedule-tasks-review': 'Review the tasks for this planting.', 'schedule-preview': 'Preview the planting schedule.', 'schedule-commit': 'Save your planting schedule.' },
        irrigation: { 'irrigation-source': 'Choose a water source for your garden.', 'irrigation-bed': 'Set up irrigation for a bed.', 'irrigation-connect': 'Connect the bed to its water supply.' },
        'source-create': { 'source-create-details': 'Name your water source and choose a connector.', 'source-create-supply': 'Check flow and pressure before saving.' },
        'source-edit': { 'source-edit-details': 'Review the water source and connector.', 'source-edit-supply': 'Check flow and pressure before saving.' },
        'bed-setup': { 'bed-layout': 'Set the row direction and spacing.', 'bed-supply': 'Choose the inlet and row fittings.', 'bed-repairs': 'Correct the highlighted irrigation settings.' },
        succession: { bed: 'Review the plantings in this bed.', windows: 'Look for gaps between plantings.', edit: 'Inspect the planting you want to adjust.' },
        'manual-succession': { source: 'Choose a planting to follow.', schedule: 'Schedule the next planting.', navigate: 'Review the linked plantings.' },
        'planting-overlay': { views: 'Choose a planting view.', spacing: 'Check the spacing between plants.', turnover: 'Review when the bed will be available.' },
        team: { roles: 'Review team roles.', membership: 'Check who belongs to each team.', access: 'Review what each member can access.' },
        tasks: { board: 'Choose a task board.', details: 'Review the assignment and due date.', progress: 'Check the status of your tasks.' },
        recipes: { choose: 'Choose a task recipe.', definition: 'Set up the tasks in this recipe.', save: 'Save your task recipe.' },
        equipment: { choose: 'Choose a piece of equipment.', rules: 'Set the equipment rules.', save: 'Save your equipment settings.' },
        accounts: { identity: 'Check which account you are using.', pairing: 'Review your linked devices.', security: 'Check your account security settings.' },
        access: { invitation: 'Review the project invitation.', approval: 'Check the status of your request.', open: 'Open your shared project.' },
        'join-request': { 'join-person': 'Review the invitation and your details.', 'join-submit': 'Send your request to join.' },
        'join-waiting': { 'join-approval': 'Check whether your request has been approved.' },
        people: { recipient: 'Choose who to invite.', access: 'Review the access you want to grant.', delivery: 'Check how to deliver the invitation.' },
        'share-invite': { 'share-recipient': 'Choose who to invite.', 'share-access': 'Check permissions before sending the invitation.' },
        community: { community: 'Choose a community.', garden: 'Choose a garden to share.', status: 'Check the status of your submission.' },
        'community-create': { 'community-identity': 'Name and describe your community.', 'community-project': 'Choose a garden for the community.' },
        'community-admit': { 'community-admission': 'Review the garden before submitting it.' },
        sync: { status: 'Check the project sync status.', device: 'Review devices connected to this project.', recovery: 'Review the available recovery options.' },
        'exchange-overview': { views: 'Choose an exchange view.', browse: 'Browse available seeds.', activity: 'Review your seed requests.' },
        'csa-overview': { seasons: 'Browse available CSA seasons.', subscriptions: 'Check your subscriptions.', pickups: 'Review your next pickup.' },
        management: { responsibilities: 'Check which areas you manage.' },
        'manage-access': { area: 'Choose an area to manage.', grants: 'Review current permissions.', requests: 'Check pending access requests.', accounts: 'Review the linked accounts.' },
        'manage-community': { details: 'Review the community details.', reviews: 'Check pending garden submissions.', administrators: 'Review community administrators.' },
        inventory: { workspace: 'Choose an inventory.', stock: 'Enter the stock on hand.', save: 'Save your inventory changes.' },
        exchange: { listings: 'Review your seed listings.', publish: 'Check the listing before publishing.', agreements: 'Review your trading agreements.', handover: 'Check the handover details.' },
        csa: { publication: 'Review your CSA season.', enrollment: 'Check enrollment for this season.', pickup: 'Review pickup arrangements.', revisions: 'Check the latest subscription changes.' },
        messages: { review: 'Choose a conversation.', audience: 'Check who can read your message.', response: 'Review your reply before sending.' },
        'seed-listing': { source: 'Choose seed stock to list.', details: 'Describe the seeds you are offering.', terms: 'Set the terms of the exchange.', publish: 'Review and publish your listing.' },
        'csa-publication': { source: 'Choose a source for the season.', details: 'Set the season and pickup details.', prices: 'Enter the share prices.', publish: 'Review and publish your CSA season.' }
    };
    function hintFor(section, group, form) {
        const parent = { 'irrigation-source': 'irrigation', 'irrigation-bed': 'irrigation', 'share-delivery': 'people', 'sync-device': 'sync' }[section];
        return hints[form]?.[group] || hints[parent || section]?.[group];
    }
    const registrations = new WeakMap();
    /** Dynamic canvas surfaces keep their resolvers after question-mark launchers are removed. */ // NEW
    function registerSurface(host, section, context = {}) { // NEW
        if (!host) return; registrations.set(host, { section, context }); host.dataset.quickstartRegistered = '1'; // NEW
    } // NEW
    function resolveRegistration(host) { // NEW
        const entry = registrations.get(host); if (!entry) return null; // NEW
        return { section: typeof entry.section === 'function' ? entry.section() : entry.section, context: typeof entry.context === 'function' ? entry.context() : entry.context }; // NEW
    } // NEW
    const resolveSurface = key => sections[key] ? key : Object.prototype.hasOwnProperty.call(surfaces, key) ? surfaces[key] : undefined; // CHANGE
    const journeys = Object.freeze({ // CHANGE: journey stage identifiers remain independent of standalone eligibility.
        creator: Object.freeze([['settings', 'Garden and settings'], ['layout', 'Create your layout'], ['irrigation', 'Connect one irrigated bed', true], ['plan', 'Plan your year'], ['allocation', 'Allocate a planting'], ['manual-succession', 'Create and explore a succession'], ['people', 'Share with a user or device', true], ['community', 'Share with a community', true]]), // CHANGE
        invitee: Object.freeze([['access', 'Join and open the project'], ['orientation', 'Find your garden and layout'], ['view-plan', 'Find the year plan'], ['view-plantings', 'Find allocated plantings']])
    });
    /** Incomplete reads preserve the last confirmed baseline; acknowledgements belong to exact authority keys. */ // NEW
    function reconcile(previous, rows, complete, confirmed = []) {
        if (!complete) return previous || { initialized: false, keys: [], pending: [] };
        const old = previous || { initialized: false, keys: [], pending: [] }, keys = new Set(rows.map(row => row.key)), before = new Set(old.keys);
        const added = rows.filter(row => !before.has(row.key) && !row.selfCreated && !row.coveredBy?.some(key => before.has(key)) && (old.initialized || confirmed.includes(row.key)));
        return { initialized: true, keys: [...keys], pending: [...new Set([...(old.pending || []).filter(key => keys.has(key)), ...added.map(row => row.key)])] };
    }
    /** Register native DOM ownership before or after Quickstart initializes, without model metadata. */ // NEW
    function bindSurface(host, key, context = {}, heading) {
        if (!host || typeof key !== 'string' || !key) return; // CHANGE: retired topics retain native ownership boundaries without receiving help.
        host.dataset.quickstartSection = key;
        for (const [field, suffix] of Object.entries({ projectId: 'Project', pageId: 'Page', gardenId: 'Garden', year: 'Year', objectId: 'Object', communityId: 'Community', agreementId: 'Agreement' })) if (context[field] != null) host.dataset['quickstart' + suffix] = String(context[field]);
        if (heading) heading.dataset.quickstartHeader = '1';
    }
    const recovery = Object.freeze({ revoked: 'Your current authority does not permit this management workflow. Return to Management to review available responsibilities.', closed: 'This workflow has closed. Reopen it and choose Help → Quickstart to continue.', changed: 'This workflow now refers to a different object. Choose Help → Quickstart to follow the current context.' }); // CHANGE
    /** A control may participate in several essential groups without changing its native behavior. */ // NEW
    function bindControls(bindings) { // NEW
        for (const [key, value] of Object.entries(bindings)) for (const node of Array.isArray(value) ? value : [value]) if (node?.setAttribute) node.setAttribute('data-quickstart-controls', [...new Set([...(node.getAttribute('data-quickstart-controls') || '').split(' ').filter(Boolean), key])].join(' ')); // NEW
    } // NEW
    /** Browser categories describe presentation only; section.group continues to govern authority checks. */ // NEW
    const businessTopics = new Set(['exchange-overview', 'csa-overview', 'inventory', 'exchange', 'csa', 'seed-listing', 'csa-publication']); // NEW
    const browserCategories = Object.freeze([ // NEW
        ['Garden', 'Set up your garden'], // NEW
        ['Planning', 'Plan your growing'], // NEW
        ['Modules', 'Teams, tasks, and organization'], // NEW
        ['Projects', 'Projects and sharing'], // NEW
        ['Business', 'Exchange and CSA'], // NEW
        ['Tools', 'Tools and support'], // NEW
        ['Management', 'Management'] // NEW
    ].map(([key, title]) => Object.freeze({ key, title, sections: Object.freeze(Object.values(sections).filter(section => section.standalone && (businessTopics.has(section.key) ? 'Business' : section.group) === key).map(section => section.key)) }))); // NEW
    root.TrellisQuickstartCatalog = Object.freeze({ sections: Object.freeze(sections), browserCategories, workflows, planGroups, journeys, reconcile, bindSurface, bindControls, registerSurface, resolveRegistration, resolveSurface, completionFor, hintFor, recovery, entries: () => [...new Set([...Object.values(sections).flatMap(value => value.steps.map(step => step.text)), ...Object.values(recovery)])] }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis);
