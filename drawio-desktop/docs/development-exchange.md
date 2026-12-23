# Testing The Grand Exchange without other growers

From `drawio-desktop`, run `npm run dev:populate` and sign in with your usual development identity. This starts the desktop app. If it is already open, the normal development restart asks you to save any unfinished edits. Use `npm.cmd` if PowerShell blocks `npm`.

The first signed-in identity gets three additional communities in Garden Projects and The Grand Exchange. Subsequent `npm start` launches reuse its records. Run `node start.mjs --populate-exchange` (or `npm run dev:populate`) once on an older profile to add the new gardens. Repeating the command preserves edits, trades and pending requests without adding duplicates. Other identities keep their own data.

## Which gardens can I open?

The community directory contains **199 generated projects**. Only the 99 joined projects appear in **All gardens** and Inventories. The other 100 show up under **Available to join** in their communities. You can search for these gardens and trade seeds with their growers. Their diagrams, plans and private inventories stay inaccessible.

| Community | Joined | Available to join | Total |
| --- | ---: | ---: | ---: |
| Willow Creek Growers | 33 | 34 | 67 |
| Cedar Valley Farms | 33 | 33 | 66 |
| Riverside Garden Collective | 33 | 33 | 66 |

In **Garden Projects**, select **Willow Creek Growers** and search for **Sycamore Hill Garden**. Choose **Request access**, select a role, optionally add a note and send the request. The garden and **Requests** show one pending request, even after a restart. It stays on this device, sends nothing to a real grower and never grants access. You can still respond to the garden's seed listings.

## Try a complete workflow

1. In Garden Projects, search for **Willow Cottage** and open it. Change a bed, a plan or the seed inventory and save. The two garden modules share the project's stock. All 99 joined projects are editable, including the growers' gardens. Your other trading projects are **Cedar Kitchen Garden** and **Riverbank Plot**.
2. Open **The Grand Exchange → Seeds → Find seeds** and select **Willow Creek Growers**. Search for **Sycamore Hill Garden** to find the same grower well beyond the first page. Change the filters or use **More listings**. Try requesting seed or responding to a seed request with an offer from your own garden. New requests wait for the other party.
3. Open **Activity** for requests awaiting your approval, seeds ready to receive, handovers, subscriber approvals and farm share pickups. Check the garden shown before confirming. Finished agreements move to the closed history.
4. Try **Supplies → Orders** to record a partial receipt. Under **Catalogues**, select a community to review supplier versions. Try the shopping list's supplier matches and save a draft order.
5. Browse **Events & courses**, update a roster or contact an organiser. In **Settings**, change receiving preferences or a generated farm's pickup options. In **Contributions**, review a sale or statement. The development contribution ledger and checkout run locally and never move money.

The starting data includes 196 fictional growers, 198 editable garden modules, two years of plans, 2,940 seed listings, 21 farm share seasons, 24 scheduled events and course offerings, and 36 supplier catalogues. Each unjoined garden contributes 11 offers and four requests. Additional seed offers and orders use crop references from eligible existing gardens. A garden must be available to its signed-in owner with inventory and trading permissions and readable crop definitions. Outgoing examples also require unreserved surplus. Restart after downloading an existing project to include it.

## Persistence and stock

**Confirming a receipt, correcting a supplier receipt or recording a handover for an existing garden changes its actual inventory.** These are ordinary owner workspace edits and can sync to your other devices. Opening the app, browsing, requesting and approving do not change the seed count. If a transfer is interrupted, retry the original action to finish it without counting the seeds twice.

Generated documents, conversations, orders and agreements are stored by identity in `development-exchange` under the desktop app's user data directory. Their participants do not send live replies. Existing projects and real communities still use their normal services. To keep a new listing or request local, choose one of **Willow Creek Growers**, **Cedar Valley Farms** or **Riverside Garden Collective**. Packaged builds and background launches do not enable the development data.

Run `npm run dev:reset-exchange` to start again with fresh examples for the first signed-in identity. **Reset replaces generated projects and their edits. It leaves actual inventory changes in place.** Finish any interrupted stock transfer first.

## Automated checks

Run `npm run test:development-exchange` in `drawio-desktop`. The desktop fixture uses a temporary profile. The signed inventory test uses a separate disposable project and simulates a lost acknowledgement and retry.
