**TrellisOS — Build Systems That Grow.** A visual garden planning and management workspace that turns diagrams into coordinated, data-rich plans. <!-- CHANGE: TrellisOS branding and restored tagline. -->

**Licensing.** Under the [TrellisOS License](drawio-desktop/LICENSES.md), ordinary personal and commercial use is permitted. Publicly traded companies, their controlled entities and anyone acting for them need prior written permission for all covered use, including evaluation. Reuse, redistribution and hosting have specific limits. See the [values and permissions policy](drawio-desktop/PERMISSIONS.md), [service terms](drawio-desktop/SERVICES.md) and [licensing contact](mailto:Benjaminyelon@gmail.com?subject=TrellisOS%20licensing). Upstream and third-party rights remain separate.

**Features:**

- Create comprehensive yearly business/garden plans.
- Draw full garden layout
- Drag crops into place and generate schedules.
- Design irrigation systems and zones.
- Plan multi-crop turnovers and companions.
- Manage and coordinate tasks with Automated, linked Kanban boards.
- Build multi-person workflows and ownership.
- Run [project-based courses and community events](drawio-desktop/docs/events-courses.md), with reusable teaching outlines, private participant lists and explicit chat announcements. <!-- NEW -->
- Track and visualize diagram edits, exploring change history directly on the canvas.
- Built on a fast, responsive graphical canvas with local-first document support.

**Who This Is For**

- Home gardeners
- Market gardeners
- School garden programs and teachers
- Urban agriculture projects
- Designers seeking visual + computational diagrams
- Anyone who dislikes juggling spreadsheets and calendar apps
- Ecological Landscapers
- Plant Nurseries

**Run TrellisOS locally**

Use Node.js 22.12 or newer with npm 10. From the repository root, run

```powershell
cd drawio-desktop
npm ci
npm run electron:install
npm start
```

Run both installation commands after a fresh checkout or a lockfile update.
On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

`npm start` opens a fresh development session. If the editor or
tray is already running from the same checkout, Trellis restarts it with the usual
prompts for unsaved changes and sharing. Cancel keeps the existing session open.
The new session opens Home unless you pass a file, for example
`npm start -- "My Garden.drawio"`.

Press Ctrl+C in the launch terminal or close the editor with X to quit the
development session, including background sharing. Installed builds retain their
usual tray behavior. If an older instance cannot respond to a restart request,
select **Quit TrellisOS** from its tray menu once, then run the start command again.

**Test and release**

From `drawio-desktop`, run `node scripts/audit-product.mjs A` for the focused data safety checks.

See the [shared architecture guide](drawio-desktop/docs/shared-architecture.md) for code ownership, build checks and rollback steps.

The [product audit report](drawio-desktop/docs/product-risk-audit.md) lists the other campaigns and the remaining release checks.

See the [development guide](drawio-desktop/DEVELOPMENT.md) for tests and local packaging. Reserve `npm run release:prepare` for maintainers preparing a release. It can commit both version files, create a tag and push both the branch and tag. Use `npm run release:prepare -- --help` to review its options.


**Getting started:**

1. Install or build TrellisOS and open **Home**.
2. Open **Garden Projects** and follow the [Garden Quickstart](drawio-desktop/docs/garden-quickstart.md) to create your first garden.
3. Right-click a garden or planting to see its available actions.

Built-in plugins load automatically with fresh or empty settings. To restore a plugin in a custom configuration, open **Settings → Extensions & Libraries → Plugins**.

I have big plans for this project.

Upcoming features:
-Allocate Mode: a Year Plan to garden placement mode.
-Guide Mode: get the information you need to successfully garden, exactly when you need it.
-Labor Mode: spacially visualize what it will take to get the garden growing.

-v3.0 for equipment
-Database for all common crops


Eventually, I would like this to become a community-level coordination and planning environment.

Collaborative peer-networked diagramming, always local first.  
