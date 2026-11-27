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
        "schedule-identity": "Choose the crop and variety, then review its growing method. Keep suitable existing choices.", // NEW
        "schedule-timing": "Review the season and planting dates. When using Add Turnover, the suggested start follows the source occupancy and may continue into the next year. Follow the native feasibility and capacity messages.", // NEW
        "schedule-tasks-review": "Open Tasks and review the selected recipe and generated task rules. You may keep the existing tasks; editing this guide does not save them.", // NEW
        "schedule-preview": "Choose Preview and review the projected planting dates, yield and warnings. Preview does not save a planting.", // NEW
        "schedule-commit": "Choose Save to commit the planting schedule and its tasks. A failed save retains the draft for correction or retry.", // NEW
        "succession-needs-source": "Allocate an annual planting with complete occupancy dates into a garden bed first. Use a crop with a feasible successor, then return to this stage.", // NEW
        "succession-select-source": "Select the allocated source planting to show its planting overlay. Use the source selector to choose another eligible allocation.", // NEW
        "succession-add-turnover": "Choose Add Turnover on the source planting, then review and save its successor in the scheduler.", // NEW
        "succession-unavailable": "Add Turnover is unavailable. Review its native explanation, source dates, annual crop and editing permission. If no successor fits, use another suitable annual allocation and retry.", // NEW
        "succession-close-scheduler": "The succession is saved. Close the scheduler to explore the planting views and Occupancy.", // NEW
        "succession-wrong-scheduler": "This scheduler is not creating a turnover for the chosen source. Finish or close it, then use Add Turnover on that source.", // NEW
        "succession-view-cards": "Choose Cards in the planting overlay to inspect linked tasks. This view is required only when linked tasks make it available.", // NEW
        "succession-view-schedule": "Choose Schedule in the planting overlay to inspect the planting's task dates. Viewing the schedule does not edit its dates.", // NEW
        "succession-view-spacing": "Choose Spacing to inspect spacing and offsets. Apply saves reviewed edits; leaving or cancelling discards a draft. You do not need to change spacing for this lesson.", // NEW
        "succession-occupancy-source": "In Occupancy, select the source planting's row. Read its dated bar and the Today marker; plantings outside its growing period are dimmed.", // NEW
        "succession-occupancy-successor": "In Occupancy, select the successor's row and compare its later dates. Previous and Next also navigate the succession, but this lesson verifies the two Occupancy row selections.", // NEW
        "succession-select-pair": "Select the source or its saved successor to show the planting views and Occupancy. Keep both in the same bed footprint.", // NEW
        "succession-return-garden": "Select the garden to show the next walkthrough controls. Your saved succession and completed viewing lesson are retained.", // NEW
        "succession-select-view": "Select the highlighted planting to show the required view. Cards is available only when that planting has linked tasks.", // NEW
        "succession-controls-loading": "The planting controls are not visible yet. Finish any active mode, expand the garden and check your access, then retry.", // NEW
        "source-create-details": "Name the source and check its connector and size.", // NEW
        "source-create-supply": "Enter the source flow and static pressure, then choose Commit Source.", // NEW
        "source-edit-details": "Check the source connector and size.", // NEW
        "source-edit-locked": "The connected source’s connector and size are locked. Choose Next to review its flow and pressure.", // NEW
        "source-edit-supply": "Check the source flow and static pressure, then choose Save Source.", // NEW
        "bed-layout": "Check row orientation, row count, row spacing, and emitter spacing. Keep suitable defaults.", // NEW
        "bed-supply": "Check the inlet and row parts. Selections save when valid. Number edits save when you leave the field or press Enter.", // NEW
        "bed-repairs": "Complete the highlighted required part or layout field and review the bed’s message.", // NEW
        "share-recipient": "Enter the recipient’s email address.", // NEW
        "share-access": "Choose an access role and review any selected areas, then choose Create invitation.", // NEW
        "share-access-coordination": "Choose an access role and review the selected areas. Optionally allow this computer to coordinate collaboration, then choose Create invitation.", // NEW
        "community-identity": "Enter the community name, choose its home city and optionally add a description.", // CHANGE
        "community-project": "Check the garden project and add an optional garden description, then choose Create community.", // NEW
        "community-new-project": "Enter a name for the new garden, optionally add an image and garden description, then choose Create community. Save or cancel an active image crop before continuing.", // CHANGE: images are optional in community creation.
        "community-admission": "Choose the garden and optionally add a description. A new garden needs a name; its image is optional. Save or cancel an active image crop before choosing Request admission.", // CHANGE
        "community-bound-project": "Choose this walkthrough’s project to complete its community-sharing stage.", // NEW
        "join-person": "Review the project and invitation details, then check your display name.", // NEW
        "join-device-details": "Review the project and invitation details for this computer.", // NEW
        "join-submit": "Optionally enter the sender’s email, then choose Request to join.", // NEW
        "join-approval": "Copy the approval reply and send it to the person who invited you.", // NEW
        "join-email-reply": "To use email, enter the sender’s address and choose Open reply email. Review and send the draft in your mail app.", // NEW
        "settingsIntro": "Settings separates the shared project location from each garden's units and layout defaults.", // CHANGE
        "planIntro": "In Year Planner, choose crops and plan how much to grow.", // NEW
        "irrigationIntro": "In Irrigation, build and inspect a watering network.", // NEW
        "allocationIntro": "In Allocate, turn your year plan into plantings.", // NEW
        "projectsIntro": "Garden Projects is where you create, join, and share projects.", // NEW
        "cropPickerIntro": "Use this picker to choose crops for the year plan.", // NEW
        "packagePickerIntro": "Use this picker to add existing crop packages to demand.", // NEW
        "shareIntro": "This window handles sharing and invitations for the project.", // NEW
        "settings-identity": "Enter a name for this garden on the Garden tab.", // CHANGE
        "settings-location": "Choose the shared project city on the Project tab. City-editor Save stores city data; OK in Settings activates it for future calculations.", // NEW
        "settings-dimensions": "Choose Units, then check the default bed width and length.", // NEW
        "allocation-selection": "Choose a sow or start week, then choose a crop.", // NEW
        "allocation-needs-bed": "Add a garden bed before allocating a planting.", // NEW
        "allocation-setup": "Select a bed or choose Find best bed. If required defaults are missing, use Edit plant defaults.", // NEW
        "allocation-commit": "Review the planting preview and warnings, then choose Create planting.", // NEW
        "plan-crop-packages": "In Packages, keep a usable package or choose Add package. Enter its unit, quantity and base. Add a price if needed.", // NEW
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
        "join-invitation": "Paste the invitation email, or choose Open invitation file.", // NEW
        "join-review": "Choose Continue to review the invitation.", // NEW
        "join-identity": "Sign in or connect your identity to continue.", // NEW
        "join-request": "Review the invitation details, then choose Request to join.", // NEW
        "join-waiting": "Send the approval reply to the sender. You can return through Pending invitations.", // NEW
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
        "settings-source": "Under Start from, choose Local defaults or a garden template.", // CHANGE
        "settings-city": "Choose its city so scheduling uses the right climate.", // NEW
        "settings-units": "Choose the units you use.", // NEW
        "settings-bed-width": "Choose the default bed width.", // NEW
        "settings-bed-length": "Choose the default bed length.", // NEW
        "settings-save": "Choose OK to save Garden Settings.", // CHANGE
        "allocation-week": "Choose an actionable sow/start week.", // NEW
        "allocation-crop": "Choose the crop to allocate.", // NEW
        "allocation-bed": "Select a bed in the garden, or use Find best bed.", // NEW
        "allocation-defaults": "Resolve any missing required defaults using these links.", // NEW
        "allocation-preview": "Inspect the proposed planting and any warnings.", // NEW
        "allocation-create": "Choose Create planting when the existing validation enables it.", // NEW
        "irrigation-source": "In Build, create or select a water source.", // CHANGE
        "irrigation-bed": "Select a garden bed and create its irrigation assembly.", // CHANGE
        "irrigation-connect": "Select a source output and a bed input. Use the connection control to join them.", // CHANGE
        "irrigation-analysis": "Open analysis to inspect the connection. This example does not validate the entire garden irrigation design.", // NEW
        "confirmThePlanningYearThenUseAdd": "Check the planning year. Choose Add/Remove crops, select a crop, then choose Apply changes.", // CHANGE
        "forTheSelectedCropChooseAVariety": "Check the planting method and choose a variety if you need one.", // CHANGE
        "chooseTheSelectedCropSHarvestWindow": "Choose a harvest window source. If you choose Manual dates, enter the start and end.", // CHANGE
        "openSalesDemandAddASalesChannel": "Under Sales demand, add a sales channel if needed. Use Manage packages, then Apply changes.", // CHANGE
        "openSelfSufficiencyThenUseManagePackages": "Under Self Sufficiency, enable self-use if needed. Use Manage packages, then Apply changes.", // CHANGE
        "forTheSelectedCropSDemandLine": "Check the package unit, then enter a positive quantity, frequency, and demand dates.", // CHANGE
        "addAMatchingDemandLineInDemand": " Add a matching demand line in Demand setup first.", // NEW
        "reviewPlanCheckReadTheWarningsAnd": "Open Plan Check and resolve any issues that block saving.", // CHANGE
        "saveThePlanWhenPlanCheckAllows": "Choose Save or Save & Close when Plan Check allows it.", // CHANGE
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
        "createAPrivateGardenProjectUsingThe": "Choose Create New Private Garden Project and enter a name.", // CHANGE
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
        "openIrrigationToConnectOneBedYou": "Open Irrigation to connect one bed.", // CHANGE
        "openPlanYearToCreateASmall": "Choose Plan to start a sales plan.", // CHANGE
        "openPlanYearToCreateASmall2": "Choose Plan to start a self-use plan.", // CHANGE
        "openAllocateAfterSavingTheYearPlan": "Choose Allocate to create a planting from the year plan.", // CHANGE
        "chooseShareToInviteAUserOr": "Choose Share to invite someone, or Garden project sync to add a computer." /* CHANGE */, // CHANGE: project terminology.
        "openGardenProjectsThenChooseAnExisting": "Open Garden Projects to share with a community.", // CHANGE
        "saveAYearPlanWithPositiveDemand": "Save a year plan with positive demand before allocating. Finish the planning step first.", // NEW
        "ifTheControlIsHiddenSelectThe": " If the control is hidden, select the garden module again. Close another open dialog or mode, then retry.", // NEW
        "thisControlIsDisabledCheckItsTooltip": " This control is disabled. Check its tooltip and finish the displayed prerequisites.", // NEW
        "reopenTheCurrentWorkflowThenChooseRetry": "Reopen the current workflow, then choose Retry to continue.", // NEW
        "oath": "I solemnly affirm, with unnecessary ceremony and full awareness that this button did not appear by accident, that I have answered the Trellis license questions honestly, that I understand commercial use requires contacting the project owner, and that I will not pretend I missed this because the software was too polite." // NEW
    }, // NEW
    "intros": { // NEW
        "settings": "settingsIntro", "plan": "planIntro", "irrigation": "irrigationIntro", "allocation": "allocationIntro", // NEW
        "projects": "projectsIntro", "crop-picker": "cropPickerIntro", "package-picker": "packagePickerIntro", "share": "shareIntro" // NEW
    } // CHANGE
}); // NEW
