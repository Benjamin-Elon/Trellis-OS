# Testing The Grand Exchange without other growers

From `drawio-desktop`, run `npm run dev:populate` and sign in with your usual development identity. This starts the desktop app. If it is already open, the normal development restart asks you to save any unfinished edits. Use `npm.cmd` if PowerShell blocks `npm`.

The first signed-in identity gets three additional communities in Garden Projects and The Grand Exchange. Subsequent `npm start` launches reuse its records. Running `dev:populate` again preserves edits. Other identities keep their own data.

## Try a complete workflow

1. In Garden Projects, search for **Willow Cottage** and open it. Change a bed, a plan or the seed inventory and save. The two garden modules share the project's stock. All 99 generated projects are editable, including the growers' gardens. Your other trading projects are **Cedar Kitchen Garden** and **Riverbank Plot**.
2. Open **The Grand Exchange → Seeds → Find seeds** and select **Willow Creek Growers**. Search for **Foxglove Gate** to find a grower well beyond the first page. Change the filters or use **More listings**. Try requesting seed or posting your own offer. New requests wait for the other party.
3. Open **Activity** for requests awaiting your approval, seeds ready to receive, handovers, subscriber approvals and farm share pickups. Check the garden shown before confirming. Finished agreements move to the closed history.
4. Try **Supplies → Orders** to record a partial receipt. Under **Catalogues**, select a community to review supplier versions. Try the shopping list's supplier matches and save a draft order.
5. Browse **Events & courses**, update a roster or contact an organiser. In **Settings**, change receiving preferences or a generated farm's pickup options. In **Contributions**, review a sale or statement. The development contribution ledger and checkout run locally and never move money.

The starting data includes 96 fictional growers, 198 garden modules, two years of plans, 1,440 listings, 21 farm share seasons, 24 scheduled events and course offerings, and 36 supplier catalogues. Additional seed offers and orders use crop references from eligible existing gardens. A garden must be available to its signed-in owner with inventory and trading permissions and readable crop definitions. Outgoing examples also require unreserved surplus. Restart after downloading an existing project to include it.

## Persistence and stock

**Confirming a receipt, correcting a supplier receipt or recording a handover for an existing garden changes its actual inventory.** These are ordinary owner workspace edits and can sync to your other devices. Opening the app, browsing, requesting and approving do not change the seed count. If a transfer is interrupted, retry the original action to finish it without counting the seeds twice.

Generated documents, conversations, orders and agreements are stored by identity in `development-exchange` under the desktop app's user data directory. Their participants do not send live replies. Existing projects and real communities still use their normal services. To keep a new listing or request local, choose one of **Willow Creek Growers**, **Cedar Valley Farms** or **Riverside Garden Collective**. Packaged builds and background launches do not enable the development data.

Run `npm run dev:reset-exchange` to start again with fresh examples for the first signed-in identity. **Reset replaces generated projects and their edits. It leaves actual inventory changes in place.** Finish any interrupted stock transfer first.

## Automated checks

Run `npm run test:development-exchange` in `drawio-desktop`. The desktop fixture uses a temporary profile. The signed inventory test uses a separate disposable project and simulates a lost acknowledgement and retry.
