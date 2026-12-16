# TrellisOS licensing review

This release note records the repository review for the [license](../LICENSES.md), [permissions policy and approval template](../PERMISSIONS.md) and [service terms](../SERVICES.md). It is not a legal opinion or a grant of rights.

## Provenance and limits

The source review checked Git history, file names, embedded notices and existing packaging rules. The scoped Git shortlog for the plugin directory, Trellis desktop and browser modules, Android, branding and deployment showed Benjamin Elon as the recorded author. Authorship in Git alone does not establish ownership, assignment of rights or permission to relicense every component.

| Area | Evidence and treatment |
| --- | --- |
| Garden plugins | The previous terms specifically named this directory. Preserve earlier grants and exclude third-party material. Apply the license only to releases carrying it. |
| Desktop, browser and Android | Identify stand-alone Trellis modules and original interface expression. Continue treating modifications to upstream draw.io and Electron files under their existing terms, including integration code in shared files. |
| Hosting | Include the original operator scripts and deployment configuration. Exclude container base images, dependencies, infrastructure tools and Syncthing. |
| Art and marks | The icon build notes identify mark and wordmark sources. The splash directory documents its packaged backgrounds. Confirm the source rights for each image, including generated or commissioned work, and authority to license the names and marks. |
| Narration | The narration notice records Kokoro, the voice and model revision. Keep the tool notices and distinguish the original text and recording from the model. |
| Other bundled materials | Retain draw.io, map, QR, ZXing and Syncthing notices and licenses. The project license does not cover third-party code or data by proximity. |

## Before publication

Have a specialist in software licensing review ownership and authority to grant rights, legacy distributions and agreements, the worldwide public-company and control definitions, the reach of the reimplementation and hosting clauses, online acceptance, remedies and jurisdictional limits. Confirm the service provider, actual prices, settlement, cancellation and refund disclosures before offering paid services. Record the first release carrying these terms and retain earlier release notices.

## Release checks

Run `node scripts/prepare-terms.mjs` after changes to the three documents. Use `node scripts/prepare-terms.mjs --check` to verify the generated desktop and Android copies. Refresh the Android web assets with `node android-companion/scripts/prepare-web.mjs`. Use the existing narration generator and runtime updater for changes to the oath or splash dialog. The license rollout tests compare the actual release files and Android audio with the desktop catalog and check installer inclusion.

For the scenarios in the permissions policy, verify that independent users can select ordinary use, that a representative still seeking permission cannot complete acceptance and that a representative with a written grant can sign. A private organization that comes under public control must reassess its use before continuing. The application relies on honest declarations. It does not query corporate registries or enforce changes of control automatically.
