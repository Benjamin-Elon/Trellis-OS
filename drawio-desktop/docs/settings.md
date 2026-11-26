# Settings <!-- NEW -->

The shared **Settings** dialog has **Project**, **Garden**, and **User Preferences** tabs. The blue **Project Settings…** action appears above **Add Module** on the module toolbar. Existing garden settings actions open Garden; missing project-city setup opens Project. Without a selected garden, Garden is unavailable rather than choosing one implicitly. <!-- NEW -->

## Project and Garden <!-- NEW -->

Project groups use, organisation, and licence guidance under **General**, and shared location under **Garden project**. Garden contains its name, creation template, units, bed/path defaults, external margin, and plant-circle limits. Each keeps its existing permissions and ownership. Tab changes preserve mounted controls and drafts. Validation and guided help reveal the appropriate tab. <!-- NEW -->

**OK** commits pending Project and Garden changes together in the existing undoable settings transaction. **Cancel** discards those pending changes. Required initial setup retains its existing completion, retry, and persistence guards. <!-- NEW -->

## City editor save boundary <!-- NEW -->

**Save City** commits city records to this project's catalog in a separate undoable edit. It does not activate a climate snapshot, edit garden reference catalogs, or publish local defaults. **OK in Settings**, after reviewing the Project tab, activates the selected city's saved climate for future calculations, including edits that retain the same city ID. Existing plantings keep their captured climate versions. Cancelling Settings preserves city records already saved by the editor, while retaining the previously active climate. <!-- NEW -->

The Project tab identifies the active city and reports saved climate awaiting administrator activation. Nonadministrators can save their permitted Garden changes while retaining that active climate. <!-- NEW -->

The catalog uses `trellis_project_city_catalog_json` on one document identity metadata record, with the established reference-store format. Older projects prepare it in memory from city/weather defaults plus their captured project city; opening Settings never migrates or dirties the document. Catalog writes require project administration in both renderer and main-process validation. SQL contexts bind the actual project metadata owner, account, and document; garden drafts remain separate. <!-- NEW -->

## User Preferences <!-- NEW -->

Appearance contains Night mode; Help contains contextual-help visibility and Quickstart offer suppression; Narration contains read-aloud; Location contains the personal reference city used for nearby-project discovery. Existing controllers, storage keys, identity boundaries, and completed walkthrough state remain authoritative. View-options and guide shortcuts use the same values. <!-- NEW -->

Personal toggles save immediately. The reference city retains its own **Save reference city** action and identity-bound asynchronous save. The tab explicitly states that Settings Cancel does not undo these personal changes. No personal preference writes to document XML or creates a diagram undo/history entry. <!-- NEW -->

The account's existing **User settings** entry opens this tab in the same dialog, including without an open project. Account openings do not implicitly edit a selected garden or activate unreviewed project climate. No separate preferences window is introduced. <!-- NEW -->

## Integration and verification <!-- NEW -->

`TrellisSettings.open(ui, {tab, garden})` routes account openings to the shared shell and project openings to `graph.__trellisSettings.open({tab, garden})`. Tab values are `project`, `garden`, and `preferences`. Existing starter-settings entry points remain supported. Quickstart exposes narrow personal preference getters/setters that preserve its other progress fields. <!-- NEW -->

Regression coverage includes project-only openings, tab keyboard navigation, hidden-field validation, setup/template transactions, administrator/stale-data guards, city-editor Save versus Settings OK/Cancel, retained planting snapshots, and immediate preference saves without diagram changes. The native layout fixture captures each tab and checks its viewport bounds. <!-- NEW -->
