/** Authoritative displayed/spoken English instructions and complete narration variants. */ // NEW
(function createCatalog(root, data) { // NEW
    'use strict'; // NEW
    /** Return exact authored text, including intentional suffix spacing. */ // NEW
    function text(id) { // NEW
        if (!Object.prototype.hasOwnProperty.call(data.messages, id)) throw new Error('Unknown narration: ' + id); // NEW
        return data.messages[id]; // NEW
    } // NEW
    function introduction(kind) { return data.intros[kind] ? text(data.intros[kind]) : ''; } // CHANGE
    /** The offline generator records complete sentences that are reused across guidance states. */ // CHANGE
    function entries() { return [...new Set([...Object.values(data.messages).map(value => value.trim()), ...(root.TrellisQuickstartCatalog?.entries() || [])])]; } // CHANGE: contextual sections use the same exact-text recording catalog.
    const api = Object.freeze({ text, entries, introduction }); // CHANGE
    if (typeof module !== 'undefined' && module.exports) module.exports = api; // NEW
    else root.TrellisNarrationCatalog = api; // NEW
})(typeof window !== "undefined" ? window : globalThis, { // NEW
    "messages": { // NEW
        "annual-example": "For this walkthrough, choose an annual crop with room for a successor. After Allocate, you will use Add Turnover to schedule the next crop in the same bed footprint.", // NEW
        "schedule-identity": "The crop and growing method determine planting assumptions and compatible task recipes.", // CHANGE: explain the native dependency or consequence.
        "schedule-timing": "Review the season and planting dates against feasibility and capacity. Add Turnover suggests a start after the source occupancy and may continue into the next year.", // CHANGE: explain the native dependency or consequence.
        "schedule-tasks-review": "Generated tasks follow the selected recipe and timing rules. Check recurrence and equipment requirements against how this planting will be managed.", // CHANGE: explain the native dependency or consequence.
        "schedule-preview": "Choose Preview to inspect projected planting dates, yield and warnings before committing the schedule.", // CHANGE: explain the native dependency or consequence.
        "schedule-commit": "Preview shows projected dates, yield and warnings. Save commits the schedule and tasks; a failed save leaves the draft available for correction.", // CHANGE: explain the native dependency or consequence.
        "succession-needs-source": "Allocate an annual planting with complete occupancy dates into a garden bed first. Use a crop with a feasible successor, then return to this stage.", // NEW
        "succession-select-source": "Select the allocated source planting to show its planting overlay. Use the source selector to choose another eligible allocation.", // NEW
        "succession-add-turnover": "Choose Add Turnover on the source planting, then review and save its successor in the scheduler.", // NEW
        "succession-unavailable": "Add Turnover is unavailable. Review its native explanation, source dates, annual crop and editing permission. If no successor fits, use another suitable annual allocation and retry.", // NEW
        "succession-close-scheduler": "The succession is saved. Close the scheduler to explore the planting views and Occupancy.", // NEW
        "succession-wrong-scheduler": "This scheduler is not creating a turnover for the chosen source. Finish or close it, then use Add Turnover on that source.", // NEW
        "succession-view-cards": "Choose Tasks in the planting overlay to inspect linked tasks. This view is required only when linked tasks make it available.", // CHANGE: match the renamed tab while preserving the narration identifier.
        "succession-view-schedule": "Choose Schedule in the planting overlay to inspect the planting's task dates. Viewing the schedule does not edit its dates.", // NEW
        "succession-view-spacing": "Choose Spacing to inspect spacing and offsets. Apply saves reviewed edits; leaving or cancelling discards a draft. You do not need to change spacing for this lesson.", // NEW
        "succession-occupancy-source": "In Occupancy, select the source planting's row. Read its dated bar and the Today marker; plantings outside its growing period are dimmed.", // NEW
        "succession-occupancy-successor": "In Occupancy, select the successor's row and compare its later dates. Previous and Next also navigate the succession, but this lesson verifies the two Occupancy row selections.", // NEW
        "succession-select-pair": "Select the source or its saved successor to show the planting views and Occupancy. Keep both in the same bed footprint.", // NEW
        "succession-return-garden": "Select the garden to show the next walkthrough controls. Your saved succession and completed viewing lesson are retained.", // NEW
        "succession-select-view": "Select the highlighted planting to show the required view. Tasks is available only when that planting has linked tasks.", // CHANGE: match the renamed tab.
        "succession-controls-loading": "The planting controls are not visible yet. Finish any active mode, expand the garden and check your access, then retry.", // NEW
        "source-create-details": "Name the source and check its connector and size against the bed connection you intend to supply.", // CHANGE: explain the native dependency or consequence.
        "source-create-supply": "Enter available source flow and static pressure, then choose Commit Source. Analysis uses this supply to evaluate the connected layout.", // CHANGE: explain the native dependency or consequence.
        "source-edit-details": "Check the source connector and size against its intended connections before changing the supply.", // CHANGE: explain the native dependency or consequence.
        "source-edit-locked": "The connected source’s connector and size are locked. Choose Next to review its flow and pressure.", // NEW
        "source-edit-supply": "Check available flow and static pressure, then choose Save Source. These values describe the supply available to connected beds.", // CHANGE: explain the native dependency or consequence.
        "bed-layout": "Check row orientation, row count, row spacing and emitter spacing together; these values determine the bed’s irrigation layout.", // CHANGE: explain the native dependency or consequence.
        "bed-supply": "Check inlet and row parts against the intended supply. Selections save when valid; number edits save on leaving the field or pressing Enter.", // CHANGE: explain the native dependency or consequence.
        "bed-repairs": "Complete the highlighted required part or layout field and review the bed’s message.", // NEW
        "share-recipient": "Enter the intended recipient’s email address. A user invitation and approval of another computer have different access consequences.", // CHANGE: explain the native dependency or consequence.
        "share-access": "Choose an access role and review selected areas before creating the invitation. Editing scopes do not make downloaded project content confidential.", // CHANGE: explain the native dependency or consequence.
        "share-access-project": "Choose Visitor, Gardener or Coordinator and review the areas you want to share. Invitations leave ownership unchanged.",
        "share-access-coordination": "Choose a role and review selected areas. Approved computers can support sharing. Garden ownership stays the same.", // CHANGE: explain the native dependency or consequence. // CHANGE: plain-language UI.
        "community-identity": "The community name and home city identify its directory. Community membership remains separate from access inside its gardens.", // CHANGE: explain the native dependency or consequence.
        "community-project": "Check the selected garden project and description before creating the community. This relationship does not replace project permissions.", // CHANGE: explain the native dependency or consequence.
        "community-new-project": "Enter a name for the new garden, optionally add an image and garden description, then choose Create community. Save or cancel an active image crop before continuing.", // CHANGE: images are optional in community creation.
        "community-admission": "Choose the intended garden and description before requesting admission. A new garden needs a name; its image is optional. Pending admission still awaits approval.", // CHANGE: explain the native dependency or consequence.
        "community-bound-project": "Choose this walkthrough’s project to complete its community-sharing stage.", // NEW
        "join-person": "Review the project invitation and continue using your own Trellis identity.", // CHANGE
        "join-device-details": "Review the project and invitation details for this computer before requesting device approval.", // CHANGE: explain the native dependency or consequence.
        "join-submit": "Continue after reviewing the invitation. Your access request and result are delivered automatically.", // CHANGE
        "join-approval": "Your approval request is delivered automatically. Keep Trellis running while waiting for the result.", // CHANGE
        "join-email-reply": "To use email, enter the sender’s address and choose Open reply email. Review and send the draft in your mail app.", // NEW
        "settingsIntro": "Settings separates the shared project location from each garden's units and layout defaults.", // CHANGE
        "planIntro": "In Year Planner, choose crops and plan how much to grow.", // NEW
        "irrigationIntro": "Use design mode to build and inspect a watering network. For the parts catalogue, open Inventories and choose Irrigation.", // NEW
        "allocationIntro": "In Allocate, turn your year plan into plantings.", // NEW
        "projectsIntro": "Garden Projects is where you create, join, and share projects.", // NEW
        "cropPickerIntro": "Use this picker to choose crops for the year plan.", // NEW
        "packagePickerIntro": "Use this picker to add existing crop packages to demand.", // NEW
        "shareIntro": "This window handles sharing and invitations for the project.", // NEW
        "settings-identity": "The Garden tab sets this garden’s identity and defaults; the Project tab sets the shared growing location. Choose a template whose reference definitions suit this garden.", // CHANGE: explain the native dependency or consequence.
        "settings-location": "Choose the shared project city on the Project tab. City-editor Save stores city data; OK activates its climate for future calculations. Existing plantings retain their captured climate.", // CHANGE: explain the native dependency or consequence.
        "settings-dimensions": "Default bed sizes apply to beds added later. Edit existing bed and garden dimensions on the canvas.", // CHANGE: explain the native dependency or consequence.
        "allocation-selection": "Allocation requires a saved year plan with positive demand. Choose a week and crop from the same garden and year.", // CHANGE: explain the native dependency or consequence.
        "allocation-needs-bed": "Add a garden bed before allocating a planting.", // NEW
        "allocation-setup": "The bed needs enough suitable space. Find best bed searches for a placement; complete missing planting defaults before creation.", // CHANGE: explain the native dependency or consequence.
        "allocation-commit": "The preview shows a proposed planting and warnings. Create planting commits it to the bed; changing the preview alone does not allocate space.", // CHANGE: explain the native dependency or consequence.
        "plan-crop-packages": "In Packages, define the crop’s unit, quantity and base before using Manage packages to add self-use or sales demand. Add a price when needed.", // CHANGE: explain the native dependency or consequence.
        "plan-packages-no-crop": "Use Add/Remove crops first, then select the crop to set up its packages.", // NEW
        "plan-demand-no-line": "Go back to Demand setup and use Manage packages to add this crop to demand.", // NEW
        "package-picker-unavailable": "If the package you need is missing, close this picker and add it on the crop’s Packages tab.", // NEW
        "exit-skipped": "This stage is skipped. Close the current mode to continue.", // NEW
        "exit-invitee-plan": "This is the saved year plan. Review its crops and demand, then choose Close.", // NEW
        "package-picker-apply": "Choose Apply changes to update the demand list.", // NEW
        "exit-workflow": "This stage is complete. Close the current window to continue.", // NEW
        "exit-irrigation-analysis": "Analysis shows flow and pressure. Review the connection, then choose Exit.", // NEW
        "irrigation-analysis-build": "Analysis shows flow and pressure. Choose Build to connect a bed.", // NEW
        "exit-irrigation": "Your bed is connected. Choose Exit to continue, or open Analysis to inspect the connection.", // NEW
        "walkthrough-finish": "You’ve reached the end of Quickstart. Choose Finish to close the guide.", // NEW
        "join-start": "Choose Join a garden project to open the invitation form.", // NEW
        "join-invitation": "Open or paste your Trellis invitation link.", // CHANGE
        "join-review": "Choose Continue to review the invitation.", // NEW
        "join-identity": "Sign in or connect your identity to continue.", // NEW
        "join-request": "Review the invitation details and continue using your own identity.", // CHANGE
        "join-waiting": "Your request and result are delivered automatically. You can return through Pending invitations.", // CHANGE
        "join-downloading": "The project is downloading. Return when it is ready to open.", // NEW
        "join-ready": "Choose Open project to finish setting up access.", // NEW
        "join-retry": "Complete the requested access details, then choose Retry finishing join.", // NEW
        "join-expired": "Ask the sender for a fresh invitation and open it here.", // NEW
        "join-revoked": "Ask the sender for a fresh invitation to restore access.", // NEW
        "join-verifying": "Finish confirming access to the invited project.", // NEW
        "invitee-plan-unavailable": "Select the garden to show Plan, or continue without opening the year plan.", // NEW
        "share-add-device": "Choose Add another computer.", // NEW
        "share-manage-sync": "Open Manage syncing to find Add another computer.", // NEW
        "share-sync-unavailable": "This project does not offer computer invitations here. Close this window to return to Quickstart.", // NEW
        "share-device-create": "Choose the person using the other computer, then choose Create invitation.", // NEW
        "share-device-delivery": "Copy the invitation or choose Open invitation email. Close when you’re done.", // NEW
        "share-create": "Enter the recipient email, choose an access role, and select Create invitation.", // NEW
        "share-delivery": "Use the delivery options shown, then choose Done.", // NEW
        "chooseTheGardenYouWantToUse": "Choose the garden you want to use in the Garden selector above.", // NEW
        "createAGardenFirstUseTheHighlighted": "Create a garden first. Use the highlighted Create Garden control, or open Garden Projects to create a project.", // NEW
        "selectYourGardenToShowItsLayout": "Select your garden to show its layout controls.", // NEW
        "finishGardenSettingsFirstThenReturnTo": "Finish Garden Settings first, then return to this step.", // NEW
        "expandThisGardenModuleToRevealIts": "Expand this garden module to reveal its layout and controls, then select it again.", // NEW
        "closeTheActiveModeToShowThe": "Close the active mode to show the garden layout controls.", // NEW
        "thisDiagramIsReadOnlyAskIts": "This diagram is read only. Ask its owner for editing access, or switch to the invitee orientation.", // NEW
        "youDoNotHavePermissionToEdit": "You do not have permission to edit this garden. Use the invitee guide or ask the owner for access.", // NEW
        "settings-source": "Under Start from, choose Trellis defaults or a garden template. When search is available, enter a garden, project or community name.",
        "settings-city": "Choose its city so scheduling uses the right climate.", // NEW
        "settings-units": "Choose the units you use.", // NEW
        "settings-bed-width": "Choose the default bed width.", // NEW
        "settings-bed-length": "Choose the default bed length.", // NEW
        "settings-save": "OK saves pending Garden and Project settings together. Save City stores a city record separately, so cancelling Settings does not undo that city save.", // CHANGE: explain the native dependency or consequence.
        "allocation-week": "Choose an actionable sow/start week.", // NEW
        "allocation-crop": "Choose the crop to allocate.", // NEW
        "allocation-bed": "Select a bed in the garden, or use Find best bed.", // NEW
        "allocation-defaults": "Resolve any missing required defaults using these links.", // NEW
        "allocation-preview": "Inspect the proposed planting and any warnings.", // NEW
        "allocation-create": "Choose Create planting when the existing validation enables it.", // NEW
        "irrigation-source": "A bed needs a source with a compatible connector. Enter the source’s available flow and pressure before evaluating the supply.", // CHANGE: explain the native dependency or consequence.
        "irrigation-bed": "Bed orientation, row spacing and inlet parts determine its irrigation layout. Configure the bed before connecting it to the source.", // CHANGE: explain the native dependency or consequence.
        "irrigation-connect": "Connect the source to the intended bed and inspect connection warnings. Analysis is an optional hydraulic check of the connected layout.", // CHANGE: explain the native dependency or consequence.
        "irrigation-analysis": "Open analysis to inspect the connection. This example does not validate the entire garden irrigation design.", // NEW
        "confirmThePlanningYearThenUseAdd": "The planning year belongs to the selected garden. Demand, allocation and reports must use that same year.", // CHANGE: explain the native dependency or consequence.
        "forTheSelectedCropChooseAVariety": "Growing method, yield assumptions and harvest window determine how demand translates into required plantings.", // CHANGE: explain the native dependency or consequence.
        "chooseTheSelectedCropSHarvestWindow": "Choose a harvest window source. Manual dates need a start and end; this window constrains the crop’s planned harvest availability.", // CHANGE: explain the native dependency or consequence.
        "openSalesDemandAddASalesChannel": "Under Sales demand, add the intended sales channel and use Manage packages. Sales demand is separate from self-use; missing packages must first be defined for the crop.", // CHANGE: explain the native dependency or consequence.
        "openSelfSufficiencyThenUseManagePackages": "Under Self Sufficiency, enable self-use and use Manage packages to add defined crop packages. Sales demand uses separate lines.", // CHANGE: explain the native dependency or consequence.
        "forTheSelectedCropSDemandLine": "Demand needs a positive quantity, the intended unit and a dated window. Self-use and sales use separate demand lines.", // CHANGE: explain the native dependency or consequence.
        "addAMatchingDemandLineInDemand": " Add a matching demand line in Demand setup first.", // NEW
        "reviewPlanCheckReadTheWarningsAnd": "Review Plan Check warnings against the intended demand and growing assumptions before saving.", // CHANGE: explain the native dependency or consequence.
        "saveThePlanWhenPlanCheckAllows": "Allocation reads the saved year plan. Resolve Plan Check issues and save; an unsaved draft is unavailable to allocation.", // CHANGE: explain the native dependency or consequence.
        "useShowFieldsToRevealThisGroup": " Choose Show fields to open this section.", // CHANGE
        "theControlIsNotVisibleYetComplete": " Complete the previous action or reopen the relevant section.", // CHANGE
        "thisControlIsDisabledResolveTheWorkflow": " Check the mode for required information.", // CHANGE
        "thisWorkflowIsForAnotherGardenOr": "This workflow is for another garden or year. Close it to continue here, or explicitly use its context.", // NEW
        "settings-name": "Name this garden.", // NEW
        "settings-width": "Enter the garden width.", // NEW
        "settings-length": "Enter its length.", // NEW
        "missingGarden": "There is no garden on this page yet. Choose Continue without a garden.", // CHANGE
        "missingYearPlan": "There is no saved plan for this year. Choose Continue without a year plan.", // CHANGE
        "finishOrCloseTheOpenWorkflowBefore": "Finish or close the open workflow before continuing this step, or switch to its guidance.", // NEW
        "chooseOneAvailableCropPackageUsingIts": "Choose Add beside a package, then Apply changes.", // CHANGE
        "selectTheCropYouWantToGrow": "Choose a crop, then select Apply changes.", // CHANGE
        "createGardenProject": "Choose Create Garden Project and enter a name.", // CHANGE
        "openTheInvitedProjectFromSharedGarden": "Open the invited project from Shared garden projects, or finish the access request if approval is pending. Then return to its diagram for orientation.", // NEW
        "chooseAddGardenInAnExistingCommunity": "Choose an existing community or create one, then submit this project.", // CHANGE
        "joinSharedCanvasUsingYourInvitationFinish": "Choose Join a garden project and open your invitation." /* CHANGE */, // CHANGE: project terminology.
        "selectYourGardenModuleToRevealIts": "Select the highlighted garden to find its beds.", // CHANGE
        "usePlanYearOrTheGardenDashboard": "Choose Plan to open the saved year plan.", // CHANGE
        "locateTheAllocatedPlantingsInsideTheGarden": "Look for the allocated plantings inside the garden beds.", // CHANGE
        "noAllocatedPlantingsArePresentForThis": "There are no allocated plantings for this year. Choose Continue without plantings.", // CHANGE
        "finishOrCloseTheOpenDialogThen": "Finish or close this dialog to return to Quickstart.", // CHANGE
        "openGardenSettingsToConfigureThisGarden": "Open Garden Settings.", // CHANGE
        "chooseAddGardenBedTheBedUses": "Choose Add Garden Bed to place a bed with your saved dimensions.", // CHANGE
        "enter-irrigation-design": "On the selected garden, choose Enter Irrigation Design Mode to connect a bed.",
        "openPlanYearToCreateASmall": "Choose Plan to start a sales plan.", // CHANGE
        "openPlanYearToCreateASmall2": "Choose Plan to start a self-use plan.", // CHANGE
        "openAllocateAfterSavingTheYearPlan": "Choose Allocate to create a planting from the year plan.", // CHANGE
        "invite-from-hub": "Select the areas to share. Open Member Hub and choose Share selected areas. To add a computer, use Sync.",
        "invite-from-menu": "Select the areas to share. In Project, open Sharing and Sync and choose Share selected areas. To add a computer, use Sync.",
        "openGardenProjectsThenChooseAnExisting": "Open Garden Projects to share with a community.", // CHANGE
        "saveAYearPlanWithPositiveDemand": "Save a year plan with positive demand before allocating. Finish the planning step first.", // NEW
        "ifTheControlIsHiddenSelectThe": " If the control is hidden, select the garden module again. Close another open dialog or mode, then retry.", // NEW
        "thisControlIsDisabledCheckItsTooltip": " This control is disabled. Check its tooltip and finish the displayed prerequisites.", // NEW
        "reopenTheCurrentWorkflowThenChooseRetry": "Reopen the current workflow, then choose Retry to continue.", // NEW
        "oath": "I solemnly affirm, with unnecessary ceremony and full awareness that this button did not appear by accident, that I have answered the Trellis license questions honestly, that I will obtain written permission whenever the license requires it, and that I will not pretend I missed this because the software was too polite." // NEW
    }, // NEW
    "intros": { // NEW
        "settings": "settingsIntro", "plan": "planIntro", "irrigation": "irrigationIntro", "allocation": "allocationIntro", // NEW
        "projects": "projectsIntro", "crop-picker": "cropPickerIntro", "package-picker": "packagePickerIntro", "share": "shareIntro" // NEW
    } // CHANGE
}); // NEW
