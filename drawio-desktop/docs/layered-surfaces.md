# Trellis layered surfaces

Trellis dialogs and floating panels share an explicit surface hierarchy. Section builders retain ownership of spacing, scrolling, disclosure state, focus, dragging, and stacking. Shared CSS supplies theme-dependent colors, borders, radii, and card elevation. Warm Parchment favors a continuous canvas and quiet header bands; Midnight retains its existing layered appearance. <!-- CHANGE -->

## Applying roles

Add `trellis-surfaces` to the component's palette owner, then set `data-trellis-surface` on existing elements. Assign roles by meaning in the builder; DOM depth alone does not describe section hierarchy.

| Role | Use | Appearance |
| --- | --- | --- |
| `canvas` | Scroll body or background between sections | Opaque `surface-canvas` <!-- CHANGE --> |
| `group` | Structural wrapper, community or membership group | Canvas, no border, radius or shadow <!-- NEW --> |
| `section` | Distinct content card | Base, neutral border, 8px radius; shadow only in Midnight <!-- CHANGE --> |
| `header` | Existing group or table heading | Quiet `surface-header` band <!-- CHANGE --> |
| `inset` | Nested group | Parchment: canvas, no border/radius; Midnight: existing inset fill, border and 6px radius <!-- CHANGE --> |
| `entry` | Individual record or compact content surface | Base and neutral border color; existing border width remains |

Direct headers inside Parchment insets use the quiet header band; Midnight retains its inset-shade headings. Header corners inherit the parent radius without introducing clipping. Roles do not set padding, margins, positioning, z-index, overflow, animation, or text color. Tables, selected rows, warnings, status chips, previews, and controls retain their semantic treatments. Floating surfaces remain opaque and keep their own shadows. <!-- CHANGE -->

`Trellis.ui.ensureSurfaceStyles(document)` installs the stylesheet once per document. The shared plugin invokes it before editor installation; callers rendering into another document can invoke it with that document. Reloading the plugin does not duplicate styles.

Remove conflicting inline surface declarations at adoption sites. Keep local fallbacks where useful for standalone plugin hosts. Do not resolve precedence with global selectors or additional `!important` rules.

## Dialog tabs <!-- NEW -->

Add `trellis-dialog-tabs` to an existing dialog navigation row and `trellis-dialog-tab` only to its navigation buttons. Main and nested tabs share 12px Arial, 8px by 12px padding, 4px gaps, rounded top corners, and a bold blue-underlined selection with a pale blue fill. Rows wrap, and labels wider than a row can wrap within their button. Colors use the existing Parchment and Midnight variables. <!-- NEW -->

Selection comes from the existing `aria-selected="true"`, `aria-current="page"`, `aria-pressed="true"`, or `data-active="true"` state. Builders still own activation, keyboard navigation, persistence, and draft guards. The narrowly scoped tab rules override semantic button inline paint so repeated button styling cannot replace the tab appearance; remove obsolete local tab rules when migrating. Action buttons sharing a navigation row do not receive the tab class. <!-- NEW -->

This contract applies to the project library, Year Planner, Scheduler, Equipment, Task Recipes, and Exchange/CSA dialogs, including nested tabs. The Home splash, floating Object Details panels, on-canvas controls, and native draw.io tabs keep their own styles. Library tabs retain their fixed Parchment palette, tablist keyboard navigation, and existing selection state. Year Planner measures its sticky tab bar with a session-owned `ResizeObserver` and updates field reveal offsets when rows change. <!-- CHANGE -->

## Palette ownership

The startup stylesheet and shared fallback palette use the same Warm Parchment values: base `#FFFDFA`, canvas/inset `#FAF7F0`, header `#F2ECE2`, border `#E2D9CC`, ink `#3D352C`, and muted ink `#6B6054`. Card elevation is separate from floating-surface shadows. Theme-dependent structural properties are documented in [Dialog appearance](dialog-appearance.md). <!-- CHANGE -->

Override base and ink on the palette owner to preserve an existing palette. Quickstart retains `#F5F0E6` beige. Projects and splash/license cards retain warm off-white. Inventories retain their existing editor-variable fallbacks.

Only forms that already inherit the editor palette use `data-trellis-surface-theme="editor"`. Their light/dark base and ink follow the host color scheme and existing editor variables. Fixed-light forms remain light. No new theme preference or status/control recoloring is introduced.

## Adoption audit

| Component family | Surface mapping |
| --- | --- |
| Year Plan and package/crop pickers | Scroll/strip bodies: canvas; strips/summary: section; channels/editor panes: inset; demand/self/package rows: entry; headings: header |
| Planting Scheduler and crop editor | Tab/editor canvas; main sections and task recipe/timeline: section; Advanced, recipe groups, task editor: inset; headings: header |
| Equipment | Editor canvas; cards: section; disclosure groups: inset; grouped fields: entry; headings: header |
| Irrigation dialogs and HUDs | Catalog canvas; catalog form, completed BOM, HUD sections: section; catalog list: inset; headings: header |
| Allocate | HUD canvas, neutral header, inset draft summary; semantic warnings retain their colors |
| Quickstart | Beige palette owner; header band and compact body; existing floating/companion placement |
| Object details, comments, alerts | Panel header; comments canvas; resolved/unresolved groups: section; private composer: inset; posted comments: entry |
| People/access/team permissions | Main people sections: section; user/subject groups: inset; labels: header |
| Sharing/activity and incoming reviews | Existing shells; technical/recovery disclosures: inset; incoming groups: section; before/after: inset |
| Projects, identity, invitations | Library section/community/membership/join/access-request wrappers: group; project cards retain their outlines; identity forms: inset <!-- CHANGE --> |
| Splash/license/support | Warm information/license/contact cards: section; headings: header; source and shipped bundle aligned |
| Guide, inventories, references, API keys, task hours, planting overlays, Updates & Links | Existing groups receive roles appropriate to their current structure |
| Roadmap, garden settings, city manager | Simple forms keep one surface; city monthly normals and existing planting-overlay groups receive nested roles |
| Database restore, module rename, structure discard, link/image dialogs, uncommitted-change decisions, other simple prompts | Audited as single-surface UI; no artificial sections |

Native draw.io dialogs and graph annotations, including succession mini-rails, have no shared surface role and are unaffected. Existing working-tree changes to editing, saving, docking, and collaboration remain separate.

## Verification

Run `node --test test/trellis-surfaces-electron.test.cjs` for installation across documents, production collapse/disable rebuilds, and Chromium checks of hierarchy, CSS precedence, native-style isolation, highlights, narrow/zoom layouts, light/dark editor modes, and production floating panels. Review `.test-artifacts/layered-surfaces` for screenshots.

Existing suites cover interaction and persistence. Native Quickstart dragging/companion ownership and Equipment keyboard selection load shared styles in their Electron helpers. Run `npm run test:plugins` for the complete regression suite.
