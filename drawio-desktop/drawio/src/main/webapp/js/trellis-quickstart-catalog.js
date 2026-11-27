/** Shared contextual sections. Targets describe existing controls; guidance never owns domain writes. */ // NEW
(function (root) {
    'use strict';
    const sections = Object.create(null); // CHANGE: only authored section identifiers resolve.
    /** Stable identifiers retain progress when a title or instruction changes. */ // NEW
    function section(key, title, group, steps) {
        sections[key] = Object.freeze({ key, title, group, steps: Object.freeze(steps.map(([text, target]) => Object.freeze({ text, target }))) });
    }
    section('garden', 'Garden overview', 'Garden', [
        ['Select a garden to see its planning year and available tools. Its neighboring Team, Task and Roadmap modules organize the same garden.', '[data-trellis-quickstart="settings"]'],
        ['Use Garden Settings for location and layout defaults, then create beds and structures before planning plantings.', '[data-trellis-quickstart="add-bed"]'],
        ['Choose the year you want to work on. Plan, Allocate and the garden reports follow that year.', '[data-trellis-quickstart="plan"]']
    ]);
    section('settings', 'Garden settings', 'Garden', [
        ['Use the Garden tab for the garden name and layout defaults, and the Project tab for the shared growing location.', '[data-trellis-quickstart="settings-name"]'], // CHANGE
        ['Check the garden units and default bed sizes. Change garden dimensions on the canvas.', '[data-trellis-quickstart="settings-units"]'], // CHANGE
        ['Review the settings before using the native save control. Reading this guide does not save changes.', '[data-trellis-quickstart="settings-save"]']
    ]);
    section('layout', 'Beds and layout', 'Garden', [
        ['Select the intended garden, then use its bed controls to add and arrange growing space.', '[data-trellis-quickstart="add-bed"]'],
        ['Check bed dimensions and labels before adding plantings. Use the move handles to arrange objects within their garden.'],
        ['Use the existing undo and redo controls to review layout changes. The guide does not move or create objects.']
    ]);
    section('structures', 'Structures', 'Garden', [
        ['Review the selected structure’s name. Use Edit Footprint to adjust its shape and position in the intended garden.'], // CHANGE
        ['Use the footprint controls to adjust dimensions and position. Side lengths remain visible while editing.'],
        ['Review the footprint before confirming it. View options can show structure side lengths outside editing.']
    ]);
    section('irrigation', 'Irrigation', 'Garden', [
        ['Start with a water source. Check its connector, flow and pressure before connecting a bed.', '[data-trellis-quickstart="irrigation-source"]'],
        ['Configure the bed layout and inlet, then connect the source to the bed using the irrigation controls.'],
        ['Review native validation messages and optionally run Analysis. A committed source-to-bed connection completes the walkthrough milestone.']
    ]);
    section('plan', 'Year planning', 'Planning', [
        ['Choose the planning year and add the crops you intend to grow.', '[data-trellis-quickstart="plan-add-crops"]'],
        ['Review each crop’s method, yield assumptions and harvest window before estimating demand.', '[data-year-plan-field="method"]'],
        ['Configure crop package units before adding package-based self-use or sales demand.'],
        ['Set positive demand with the intended quantities, units and dates. Review the resulting plan before saving.', '[data-trellis-quickstart="plan-review"]'],
        ['Save through the Year Planner. Drafts and previews do not complete the practical planning milestone.', '[data-trellis-quickstart="plan-save"]']
    ]);
    section('crop-picker', 'Crop selection', 'Planning', [
        ['Search the available crops and select the crop or variety you intend to grow.', '[data-trellis-quickstart="plan-crop-add"]'],
        ['Review the selected crops before applying the picker. Cancelling leaves the parent form unchanged.', '[data-trellis-quickstart="plan-crop-apply"]']
    ]);
    section('package-picker', 'Crop packages', 'Planning', [
        ['Choose an existing package unit for the selected crop. Configure missing package units on the crop’s Packages tab.', '[data-trellis-quickstart="plan-package-add"]'],
        ['Review the package choice before applying it. Demand quantities and dates remain in the parent planner.', '[data-trellis-quickstart="plan-package-apply"]']
    ]);
    section('allocation', 'Allocate plantings', 'Planning', [
        ['Choose the week and crop from a saved year plan with positive demand.'],
        ['Select the intended bed and review the planting defaults and available space.'],
        ['Review the preview and native validation before creating the planting. A preview alone does not complete allocation.']
    ]);
    section('scheduler', 'Planting schedules', 'Planning', [
        ['Choose the crop, growing method and planting dates for this planting.'],
        ['Review the generated tasks or select a compatible task recipe. Check timing, recurrence and equipment assumptions.'],
        ['Review the schedule before saving. Existing tasks and completed work follow the scheduler’s native update rules.']
    ]);
    section('succession', 'Bed succession', 'Planning', [
        ['Select a planting to inspect Occupancy above its bed or overlapping planting cluster.'], // CHANGE
        ['Read the dated bars and Today marker. The selected planting and plantings sharing its growing period remain fully visible; other periods are dimmed.'], // CHANGE
        ['Select an Occupancy row to switch plantings. Previous and Next also navigate the succession; these viewing controls do not change planting dates.'] // CHANGE
    ]);
    section('manual-succession', 'Create a succession', 'Planning', [ // NEW
        ['Select an allocated annual planting, then use Add Turnover to schedule a successor in the same bed footprint.'], // NEW
        ['Review the crop, growing method, timing and tasks, then Preview and Save. The successor may continue into the next year.'], // NEW
        ['Open every available planting view and select both plantings through Occupancy to complete the walkthrough lesson.'] // NEW
    ]); // NEW
    section('planting-overlay', 'Planting views', 'Planning', [ // NEW
        ['Cards shows linked tasks when available. Schedule shows their timing; selecting either view leaves saved planting data unchanged.'], // NEW
        ['Spacing shows planting spacing and offsets. Apply commits reviewed edits; leaving or cancelling a draft discards it. Viewing this lesson requires no spacing edit.'], // NEW
        ['Use Add Turnover on an annual planting with complete occupancy dates to create its succession. The scheduler checks available crops and capacity.'] // NEW
    ]); // NEW
    section('project-settings', 'Project settings', 'Tools', [ // NEW
        ['The Project tab contains the shared growing city and project-use declaration. Project administrators control these settings.'], // NEW
        ['Save City saves catalog data separately. OK in Settings activates the reviewed city climate for future calculations; existing plantings retain their captured climate.'], // NEW
        ['OK saves pending Project and Garden settings together. Cancel discards those pending settings but retains city records already saved by the city editor.'] // NEW
    ]); // NEW
    section('preferences', 'User Preferences', 'Tools', [ // NEW
        ['Open Settings, then User Preferences for personal appearance, contextual help, Quickstart offers and narration. These switches save immediately, including when Settings is cancelled.'], // NEW
        ['Save reference city sets your personal location for nearby-project discovery. It does not change the shared growing city.'], // NEW
        ['My profile has its own Save profile action. All populated personal details follow your linked role cards across projects.'] // NEW
    ]); // NEW
    section('profile', 'Personal profile', 'Projects', [ // NEW
        ['Add an optional photo, display name, About me and contact details. Save or cancel the photo crop before saving the profile.'], // NEW
        ['Save profile updates your identity and linked projects, including downloaded projects that are closed. Project titles and notes stay separate.'], // NEW
        ['Project setup uses My profile automatically. Pending project updates retry at your next session, or use Retry pending updates in My profile.'] // NEW
    ]); // NEW
    section('team', 'Teams and roles', 'Modules', [
        ['Add a team, then use Add Role Card to create a role. Name it and, when permitted, link the intended Trellis user.'], // CHANGE
        ['Review primary and secondary team membership before assigning work or team-based permissions.'],
        ['Use People & Access to inspect effective permissions. A role card’s title alone does not grant authority.']
    ]);
    section('tasks', 'Task boards', 'Modules', [
        ['Choose the intended task board and date range. Planting schedules and linked Roadmap work create tasks connected to their source.'], // CHANGE
        ['Use Full or Week view, column controls and date navigation to inspect work. Open Edit Card for the available note, date and seed-quantity corrections.'], // CHANGE
        ['Review the visible board lanes before updating task progress through its native controls. Check the occurrence or series choice before changing recurring work.'] // CHANGE
    ]);
    section('task-guide', 'Task instructions', 'Modules', [
        ['Task Guide contains instructions for performing the selected garden task. Quickstart explains how to use that editor.'],
        ['Read inherited instructions or customize this task’s text. The editor shows whether its changes have saved.'],
        ['Use the native recipe actions for future reuse. Updating instructions does not change task scheduling rules.']
    ]);
    section('recipes', 'Task recipes', 'Planning', [
        ['Choose This Garden to create, duplicate or edit a reusable task schedule for a crop.'], // CHANGE
        ['Review compatible methods, grown-for stages and each task’s instructions, timing and recurrence.'],
        ['Save explicitly. import recipes browses locally available projects by community, project and crop, with dependency review before importing. Existing plantings retain their snapshots.'] // CHANGE
    ]);
    section('roadmap', 'Roadmaps', 'Modules', [
        ['Use roadmap boards and processes to organize objects and goals. Select an object to see its available actions.'],
        ['Review dependencies, status and progress before changing the plan. Linked tasks remain connected to their source object.'],
        ['Use Create Task when the object is eligible, then manage that work in its Task module.']
    ]);
    section('module', 'Modules and organization', 'Modules', [
        ['Choose Add Module to create a regular module, then name and select it to move, fold or organize its contents.'], // CHANGE
        ['Use submodules and links to organize related work. Garden companion modules remain part of their garden cluster.'],
        ['Review native delete confirmations before removing content. Garden clusters are deleted from their Garden module.']
    ]);
    section('equipment', 'Equipment planning', 'Tools', [
        ['Choose a built-in preset or custom tool, then review availability and the task types it helps with.'],
        ['Check crew requirements, work-time rules, maintenance and costs. Suggested tools remain advisory until applied.'],
        ['Review warnings and save through the native editor. Adding an equipment definition does not claim ownership of stock.']
    ]);
    section('references', 'Garden references', 'Tools', [
        ['Choose the intended garden before editing its crops, growing methods, task types and other reference definitions.'],
        ['Review each definition and its dependencies. Similar names do not establish a shared identity when copying between gardens.'],
        ['Use the native save and dependency-review controls. Permission or validation failures retain the draft for correction.']
    ]);
    section('details', 'Details and comments', 'Tools', [
        ['Choose Add details or Edit details from an object’s context menu, then enter its information. The selected object determines the editing permission.'], // CHANGE
        ['Use the comments tab for discussion and replies. Review the intended recipients before submitting a comment.'],
        ['Follow the native save status and recovery controls. Opening Quickstart does not submit text or discard a draft.']
    ]);
    section('view', 'View options', 'Tools', [
        ['View options contains personal display choices. These settings do not edit the shared diagram.'],
        ['Show help shows or hides contextual question-mark buttons. Help → Quickstart remains available when those buttons are hidden.'],
        ['Choose the overlays and appearance you prefer. Each option retains its existing user and device scope.']
    ]);
    section('history', 'History and changes', 'Tools', [
        ['Use history to review committed changes and their attribution. Local save status and synchronization status describe different stages.'],
        ['Inspect the selected change before using native restore or undo controls. Reading history does not apply a change.'],
        ['If a newer version or editing conflict is reported, follow the existing refresh and recovery controls before continuing.']
    ]);
    section('api-keys', 'API keys', 'Tools', [
        ['API keys belong to the active Trellis identity on this device. Choose the intended provider before entering a key.'],
        ['Save or remove a key using the native controls. The guide never reads or records credential values.'],
        ['Check the provider status after saving. Locking or changing identity clears private editor state.']
    ]);
    section('updates', 'Updates and support', 'Tools', [
        ['Check the installed application version and available update information before following release links.'],
        ['Use the existing download, support and documentation links for the action you intend. Opening this guide does not install an update.']
    ]);
    section('database', 'Local database tools', 'Tools', [
        ['These controls maintain the local built-in database. Garden reference editing uses the garden’s own reference controls.'],
        ['Read the backup and replacement explanation before starting a restore.'],
        ['Wait for the native operation to finish and review its status. Quickstart never starts a restore.']
    ]);
    section('projects', 'Garden projects', 'Projects', [
        ['Choose a garden project or use Create and Join. A project image is optional; save or cancel an active image crop before creating the project. Review your personal details before sharing them with the project.'], // CHANGE: guidance follows optional creation images.
        ['Review the project identity, access and local availability before opening or downloading it.'],
        ['Use the project’s native rename, copy and removal controls. Read each confirmation before changing stored projects.']
    ]);
    section('accounts', 'Accounts and devices', 'Projects', [
        ['Use Account & devices to check the active identity and approved computers. Project users and portable identities have distinct roles.'],
        ['Use the existing pairing controls to approve another computer. Share only the invitation and approval information requested by the workflow.'],
        ['Review the consequences before removing a device or changing credentials. Follow the native status if other authorities must confirm the change.']
    ]);
    section('access', 'Join a project', 'Projects', [
        ['Open the invitation through the native join workflow and review the project and sender.'],
        ['Complete the identity and approval steps requested by the invitation. Pending approval does not yet establish management authority.'],
        ['Open the project after access is confirmed. Use the invitee walkthrough to find its garden, plan and plantings.']
    ]);
    section('people', 'People and sharing', 'Projects', [
        ['Choose the intended people or device and review the areas included in the invitation.'],
        ['Check the access preset and any coordination options. Editing scopes do not make downloaded project content confidential.'],
        ['Submit through the native sharing controls and review delivery or approval status. Reading this guide does not send an invitation.']
    ]);
    section('community', 'Community sharing', 'Projects', [
        ['Choose an existing community or create one using a garden you administer. A new community needs a name and home city; a new garden needs a name and can optionally include an image.'], // CHANGE: community creation does not require a garden image.
        ['Review the selected project and garden description before submitting an admission request.'],
        ['Track the native approval status. Community membership alone does not grant garden access.']
    ]);
    section('sync', 'Garden project sync', 'Projects', [
        ['Check local save status separately from synchronization status and the list of approved computers.'],
        ['Use Add another computer and the native approval workflow when connecting a device.'],
        ['Follow the native refresh, conflict and recovery instructions when a peer or coordinator is unavailable.']
    ]);
    section('exchange-overview', 'The Grand Exchange', 'Projects', [
        ['The Grand Exchange separates Seed Library, CSA and Activity. Each view retains its own browsing and agreement controls.'],
        ['Browse public listings and seasons before opening their details. Personal agreements and subscriptions have separate private views.'],
        ['Use Activity to find the next confirmed action. Owner management guidance is available only for responsibilities you actually hold.']
    ]);
    section('csa-overview', 'CSA subscriptions', 'Projects', [
        ['Discover seasons in the selected community and review their dates, prices and pickup arrangements.'],
        ['Use My subscriptions for your own enrollment and pickup calendar. Producers use the separate Manage seasons view.'],
        ['Open the intended pickup before recording collection or sending a private message. Review native confirmation and pending status.']
    ]);
    section('activity', 'Exchange activity', 'Projects', [
        ['Activity groups agreements into Your action needed, Waiting on others and Updates. Open an agreement to review its next action.'],
        ['Read the agreement before acknowledging updates. Read progress and desktop notification preferences have their own native controls.'],
        ['Refresh when activity is incomplete. An unread badge is not proof that a pending transaction has completed.']
    ]);
    section('management', 'Management', 'Management', [
        ['Management guidance follows your actual project, community and owner permissions. Choose an available responsibility below.'],
        ['Review the named area before changing people, community settings, inventories or agreements. Administrator and coordinator status do not grant business ownership.']
    ]);
    section('manage-access', 'Manage people and access', 'Management', [
        ['Select the area you manage and open People & Access. Review its owner, effective access and inherited grants.'],
        ['Review direct user and team grants before changing or removing access. Removing a direct grant may leave inherited access in place.'],
        ['Use Messages to review incoming access requests. Check the requested area and preset before approving or denying.'],
        ['Project administrators can also manage accounts and administrator status. Use only controls permitted for your current role; garden ownership is fixed.']
    ]);
    section('manage-community', 'Manage a community', 'Management', [
        ['Open Manage community for the intended community. Review its details and current administrators.'],
        ['Review garden admission requests and directory changes using their native review controls. Community administration does not grant access inside gardens.'],
        ['Check the effects before changing administrators or detaching a garden. Existing garden access follows its separate project permissions.']
    ]);
    section('inventory', 'Owner inventories', 'Management', [
        ['Open your private inventory and choose the intended owner workspace. Administrative and coordination roles do not grant inventory access.'],
        ['Select the crop and variety, choose the stock unit and enter the current quantity. Review protected and reserved amounts before saving. Equipment definitions and owned stock are distinct.'], // CHANGE
        ['Save with the native controls and review the accepted result. Unavailable authority does not make an unconfirmed change successful.']
    ]);
    section('exchange', 'Seed trading', 'Management', [
        ['Use Seed Library to browse seeds and manage your own listings. Only the current garden owner may trade for that garden.'],
        ['Review the source inventory, quantities and public preview before publishing a listing or submitting a seed request.'],
        ['Use My agreements to review terms and the next required action. Check accepted quantities before approving.'],
        ['Record physical handover and receipt only after they happen. Use the native amendment, cancellation and recovery controls when circumstances change.']
    ]);
    section('csa', 'CSA management', 'Management', [
        ['Choose a saved year plan for the intended owner and garden. Review the pickup calendar, capacity and publication preview before publishing from Manage seasons.'], // CHANGE
        ['Review enrollment requests against the remaining dated capacity before accepting them. Pending requests do not reserve capacity.'],
        ['Choose the pickup date and subscriber before recording collection. Inspect the accepted result and any pending operation.'],
        ['Use native revision and correction controls for changes. Published commitments and past pickups retain their own validation rules.']
    ]);
    section('task-card', 'Edit a task card', 'Modules', [ // NEW
        ['Check the task identity before editing. Generated task titles and inherited scheduling details may be read-only.'], // NEW
        ['Edit the note and any available start date or seed quantity together. The end date follows the task’s native scheduling rules.'], // NEW
        ['Review validation, then use Save to commit the task edit. Guide navigation leaves these draft values unchanged.'] // NEW
    ]); // NEW
    section('access-request', 'Request access to an area', 'Projects', [ // NEW
        ['Check the named area and choose the access preset you need. Add an optional note explaining the request.'], // NEW
        ['Use Send Request when ready. A pending request does not grant access; review the native response before continuing.'] // NEW
    ]); // NEW
    section('messages', 'Messages and conversations', 'Projects', [ // CHANGE
        ['Messages combines conversations, access requests, reference proposals and Exchange activity. Choose the intended project or community; Expand opens the larger workspace.'], // CHANGE
        ['Review the audience before sending text. Shared conversations include current members; private conversations keep their selected participants. Muting affects attention, not visible unread history.'], // NEW
        ['Follow native sending, edit and confirmation status. Uncertain edits retain their draft and use Confirm edit; workflow requests open their own review controls.'] // CHANGE
    ]); // NEW
    section('seed-listing', 'Publish a seed listing', 'Management', [ // NEW
        ['Choose the community, listing type, owned garden and crop or variety for this listing.'], // NEW
        ['Enter the whole seed quantity and public title, general area and description. Keep private pickup details out of these public fields.'], // NEW
        ['Review the advertised terms and any original price and currency. Confirm the currency only after checking it.'], // NEW
        ['Read the public preview, then use Publish listing when ready. Review its accepted or pending result before submitting again.'] // NEW
    ]); // NEW
    section('csa-publication', 'Publish a CSA season', 'Management', [ // NEW
        ['Choose your owned garden and saved plan year, then preview the saved CSA plan. Review the available pickup dates and capacity.'], // NEW
        ['Enter the season details and private pickup arrangements, including the timezone and collection window.'], // NEW
        ['Configure share sizes, multipliers and per-pickup prices. Review the original currency before confirming the prices.'], // NEW
        ['Review the preview and confirmation, then publish through the native control. Reading these steps does not publish a season.'] // NEW
    ]); // NEW
    sections['seed-listing'] = Object.freeze({ ...sections['seed-listing'], authority: 'exchange' }); sections['csa-publication'] = Object.freeze({ ...sections['csa-publication'], authority: 'csa' }); // NEW
    /** Nested forms reuse their parent's authored essentials and keep independent review positions. */ // NEW
    for (const [key, title, parent, indices] of [['irrigation-source', 'Water source', 'irrigation', [0]], ['irrigation-bed', 'Irrigated bed setup', 'irrigation', [1, 2]], ['share-delivery', 'Invitation delivery', 'people', [2]], ['sync-device', 'Add another computer', 'sync', [1, 2]]]) sections[key] = Object.freeze({ ...sections[parent], key, title, steps: Object.freeze(indices.map(index => sections[parent].steps[index])) });
    for (const [key, title, parent] of [['orientation', 'Find your garden and layout', 'garden'], ['view-plan', 'Find the year plan', 'plan'], ['view-plantings', 'Find allocated plantings', 'allocation']]) sections[key] = Object.freeze({ ...sections[parent], key, title }); // NEW: invitee milestones also have direct contextual entry points.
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
        'join-waiting': [['join-approval', 'join-reply-text', 'join-reply'], ['join-email-reply', 'join-reply-sender', 'join-email']] // NEW
    }); // NEW
    const planGroups = Object.freeze(['year-crops', 'growing', 'harvest', 'crop-packages', 'demand-setup', 'demand-values', 'review', 'save']); // NEW
    /** Essential groups refer to explicitly registered native controls, never translated button labels. */ // NEW
    const controls = { // NEW
        garden: [['overview', 'settings'], ['layout', 'add-bed'], ['year', 'plan']], // NEW
        layout: [['beds', 'add-bed'], ['dimensions'], ['history']], // NEW
        structures: [['type', 'structure-name'], ['footprint', 'structure-dimensions'], ['review', 'structure-commit']], // NEW
        'crop-picker': [['selection', 'plan-crop-search', 'plan-crop-add'], ['apply', 'plan-crop-apply']], // NEW
        'package-picker': [['selection', 'plan-package-add'], ['apply', 'plan-package-apply']], // NEW
        scheduler: [['planting', 'schedule-crop', 'schedule-method', 'schedule-dates'], ['tasks', 'schedule-tasks', 'schedule-recipe'], ['save', 'schedule-save']], // NEW
        'manual-succession': [['source', 'planting-add-turnover'], ['schedule', 'schedule-save'], ['navigate', 'succession-edit']], // NEW
        'planting-overlay': [['views', 'planting-view-cards', 'planting-view-schedule'], ['spacing', 'planting-view-spacing'], ['turnover', 'planting-add-turnover']], // NEW
        'project-settings': [['project', 'settings-city'], ['city', 'settings-city'], ['save']], // NEW: the shared footer remains outside this tab's owner.
        preferences: [['switches', 'preferences-switches'], ['location', 'preferences-location'], ['profile', 'preferences-profile']], // NEW
        profile: [['details', 'profile-fields'], ['save', 'profile-save'], ['review']], // NEW: sharing consent is explained without demanding a second, unrelated form.
        'task-card': [['identity', 'task-card-identity'], ['fields', 'task-card-fields'], ['save', 'task-card-save']], // NEW
        'access-request': [['area', 'request-area', 'request-fields'], ['send', 'request-send']], // NEW
        messages: [['review', 'message-list'], ['audience', 'message-list', 'message-composer'], ['response', 'message-status', 'message-list']], // CHANGE
        'seed-listing': [['source', 'listing-source'], ['details', 'listing-details'], ['terms', 'listing-terms'], ['publish', 'listing-publish']], // NEW
        'csa-publication': [['source', 'csa-source'], ['details', 'csa-details'], ['prices', 'csa-prices'], ['publish', 'csa-confirm', 'csa-submit']], // NEW
        succession: [['bed', 'succession-bed'], ['windows', 'succession-windows'], ['edit', 'succession-edit']], // NEW
        team: [['roles', 'team-add', 'team-roles'], ['membership', 'team-members'], ['access', 'team-access']], // NEW
        tasks: [['board', 'tasks-board'], ['details', 'tasks-edit'], ['progress', 'tasks-progress']], // NEW
        'task-guide': [['instructions', 'guide-editor'], ['editing', 'guide-editor', 'guide-status'], ['recipes', 'guide-recipes']], // NEW
        recipes: [['choose', 'recipes-tabs', 'recipes-search', 'recipes-new'], ['definition', 'recipes-definition', 'recipes-schedule'], ['save', 'recipes-save']], // NEW
        roadmap: [['objects', 'roadmap-objects'], ['progress', 'roadmap-status'], ['tasks', 'roadmap-task']], // NEW
        module: [['organize', 'module-add'], ['contents'], ['remove']], // NEW
        equipment: [['choose', 'equipment-choose'], ['rules', 'equipment-rules'], ['save', 'equipment-save']], // NEW
        references: [['choose', 'references-tabs'], ['definition', 'references-editor'], ['save', 'references-save']], // NEW
        details: [['information', 'details-editor'], ['comments', 'details-comments'], ['status', 'details-status']], // NEW
        view: [['display', 'view-options'], ['help', 'view-help'], ['overlays', 'view-overlays']], // NEW
        history: [['changes', 'history-changes'], ['inspect', 'history-detail'], ['recovery', 'history-refresh']], // NEW
        'api-keys': [['provider', 'keys-provider'], ['credentials', 'keys-value', 'keys-save'], ['status', 'keys-status']], // NEW
        updates: [['version', 'updates-version'], ['links', 'updates-links']], // NEW
        database: [['database', 'database-status'], ['backup', 'database-backup'], ['restore', 'database-restore']], // NEW
        projects: [['choose', 'projects-list', 'create-project', 'join-start', 'projects-image'], ['availability', 'projects-status'], ['manage', 'projects-actions']], // CHANGE
        accounts: [['identity', 'account-identity'], ['pairing', 'account-devices'], ['security', 'account-security']], // NEW
        access: [['invitation', 'join-text', 'join-continue'], ['approval', 'join-continue', 'join-request'], ['open', 'join-open']], // NEW
        people: [['recipient', 'share-create'], ['access', 'share-role', 'share-areas'], ['delivery', 'share-submit', 'share-status']], // NEW
        community: [['community', 'community-sharing'], ['garden', 'community-garden'], ['status', 'community-status']], // NEW
        sync: [['status', 'share-manage-sync'], ['device', 'share-add-device', 'share-create'], ['recovery', 'share-manage-sync']], // NEW
        'exchange-overview': [['views', 'exchange-tabs'], ['browse', 'exchange-browse'], ['activity', 'exchange-activity']], // NEW
        'csa-overview': [['seasons', 'csa-seasons'], ['subscriptions', 'csa-subscriptions'], ['pickups', 'csa-pickups']], // NEW
        activity: [['agreements', 'activity-items'], ['updates', 'activity-read'], ['refresh', 'activity-refresh']], // NEW
        management: [['responsibilities'], ['boundaries']], // NEW: explanation-only groups route through the confirmed responsibility list.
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
    for (const [key, parent, indices] of [['irrigation-source', 'irrigation', [0]], ['irrigation-bed', 'irrigation', [1, 2]], ['share-delivery', 'people', [2]], ['sync-device', 'sync', [1, 2]], ['orientation', 'garden'], ['view-plan', 'plan'], ['view-plantings', 'allocation']]) if (sections[parent].groups) sections[key] = Object.freeze({ ...sections[key], groups: Object.freeze(indices ? indices.map(index => sections[parent].groups[index]) : sections[parent].groups) }); // NEW
    const resolveSurface = key => sections[key] ? key : Object.prototype.hasOwnProperty.call(surfaces, key) ? surfaces[key] : undefined; // CHANGE
    const journeys = Object.freeze({ // NEW: full walkthroughs and contextual help share their section identifiers.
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
        if (!host || !sections[key]) return;
        host.dataset.quickstartSection = key;
        for (const [field, suffix] of Object.entries({ projectId: 'Project', pageId: 'Page', gardenId: 'Garden', year: 'Year', objectId: 'Object', communityId: 'Community', agreementId: 'Agreement' })) if (context[field] != null) host.dataset['quickstart' + suffix] = String(context[field]);
        if (heading) heading.dataset.quickstartHeader = '1';
    }
    const recovery = Object.freeze({ revoked: 'Your current authority does not permit this management workflow. Return to Management to review available responsibilities.', closed: 'This workflow has closed. Reopen it and use its help button to continue.', changed: 'This workflow now refers to a different object. Use its help button to follow the current context.' }); // CHANGE
    /** A control may participate in several essential groups without changing its native behavior. */ // NEW
    function bindControls(bindings) { // NEW
        for (const [key, value] of Object.entries(bindings)) for (const node of Array.isArray(value) ? value : [value]) if (node?.setAttribute) node.setAttribute('data-quickstart-controls', [...new Set([...(node.getAttribute('data-quickstart-controls') || '').split(' ').filter(Boolean), key])].join(' ')); // NEW
    } // NEW
    /** Browser categories describe presentation only; section.group continues to govern authority checks. */ // NEW
    const businessTopics = new Set(['exchange-overview', 'csa-overview', 'activity', 'inventory', 'exchange', 'csa', 'seed-listing', 'csa-publication']); // NEW
    const browserCategories = Object.freeze([ // NEW
        ['Garden', 'Set up your garden'], // NEW
        ['Planning', 'Plan your growing'], // NEW
        ['Modules', 'Teams, tasks, and organization'], // NEW
        ['Projects', 'Projects and sharing'], // NEW
        ['Business', 'Exchange and CSA'], // NEW
        ['Tools', 'Tools and support'], // NEW
        ['Management', 'Management'] // NEW
    ].map(([key, title]) => Object.freeze({ key, title, sections: Object.freeze(Object.values(sections).filter(section => (businessTopics.has(section.key) ? 'Business' : section.group) === key).map(section => section.key)) }))); // NEW
    root.TrellisQuickstartCatalog = Object.freeze({ sections: Object.freeze(sections), browserCategories, workflows, planGroups, journeys, reconcile, bindSurface, bindControls, resolveSurface, recovery, entries: () => [...new Set([...Object.values(sections).flatMap(value => value.steps.map(step => step.text)), ...Object.values(recovery)])] }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis);
