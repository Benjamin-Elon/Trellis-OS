# Seller contributions · desktop pilot

Open **Member hub → Contributions** or **The Grand Exchange → Contributions**. A seller can choose a private rate between 0% and 10% in 0.1 percentage point increments. Dragging the slider previews an example. Only saving the rate changes the ledger. Choose 0% explicitly if you want to track sales without contributing. You can close setup and continue to use commercial tools without enrolling.

## Choosing a currency

Open **Settings → User Preferences → Currency**. Automatic uses the country of your saved personal reference city. No location permission or IP lookup is needed. To override it, search by currency code or name, select the currency and choose **Save currency**. Select **Automatic** and save again to follow home city changes. If the country cannot be identified, choose a currency manually.

The override syncs in signed private identity metadata across your linked desktops. It supplies the starting currency for new seed offers, CSA seasons, events, course offerings, contribution examples and Exchange display estimates. You can change the currency on an individual offer. Saving a preference leaves existing agreements, receipts, refunds and statements in their original currencies. An Exchange estimate is for display only.

## Confirming sales

Use **Confirm sales**, a completed seed agreement, or **Farm shares → Manage farm shares → Subscribers**. Confirm only money received. Pickups, inventory receipts, published prices, plans and accepted enrollments alone never generate a contribution. Enter each installment and its payment processing fees separately, including zero fees for a cash payment. The suggested amount comes from the latest accepted terms, including prospective CSA increases. The pilot limits receipts to the remaining agreed amount.

Each confirmation records the current rate and the net amount. Contributions round to the nearest minor unit for each receipt, with ties rounded up. A stale form must be refreshed before confirmation. A completed seed sale must identify you as its outgoing seller. CSA payments require the producer's owner view. Only the paid seed subtotal counts toward a seed sale. Free seeds, swaps, shipping and delivery fees are excluded.

Open a statement and expand its categories for details. To correct a payment, record a refund against the original entry and confirm any replacement separately. Refunds reverse the original rate in the current month. Unused credits carry forward within the same currency. Downloaded CSV files contain private sales information and are stored outside the encrypted ledger.

## Statements and devices

The first rate saves the contribution desktop's system time zone. Statement groups are calculated from the private journal whenever you open them, including after missed months. Months without entries are omitted. Each currency has its own statement. The current month is a preview. **Pay later** keeps a closed statement available without interest, reminders or restrictions.

The original identity desktop starts as the writer. Approved desktops can submit signed requests over identity sync while the writer is signed in and reachable. The writer serializes changes and rechecks the sale, rate revision and permissions. A disconnected device can read its last complete synced history. If a request times out, refresh to check its outcome before retrying. A connection indicator alone does not establish that the other user session is unlocked.

Use **History → Contribution desktop** on the writer to transfer responsibility to another connected desktop. Wait for the destination to display itself as the writer before retiring the previous computer. There is no automatic takeover if the writer is lost. Back up the complete identity, including the encrypted contribution journal, credentials and device-local checkpoint. Preserve both copies of any conflict for recovery. Do not delete ledger entries to clear sync errors.

## Stripe sandbox setup

The seller pays TrellisOS in the original statement currency. There is no buyer checkout, automatic billing, live payment mode or connection to the LifeCycler store. The desktop works without checkout credentials.

The operator service reads the configured test account and its [country specification](https://docs.stripe.com/api/country_specs/object). It caches the available currency rules for five minutes and exposes them at `GET /currencies`. The desktop sends no seller information to retrieve that list. A missing or unavailable service leaves statements available for review and export.

[Stripe minimums](https://docs.stripe.com/currencies) depend on settlement currency. The desktop checks known minimums locally. For other currencies Stripe checks the equivalent minimum during checkout. **Pay combined** includes all closed, unpaid statements in that currency. Review the months and total before proceeding. An unsupported currency, an amount below the minimum or an amount that cannot be represented exactly stays unpaid. This pilot caps each payment at eight Stripe amount digits and only submits three-decimal totals in multiples of ten minor units. TrellisOS never rounds a statement to make it payable.

1. Run the operator service with Node.js 22.13 or newer with SQLite support. Use an isolated test account, private persistent storage and a dedicated operator process. Set `TRELLIS_CHECKOUT_DB` to an absolute SQLite filename outside the project and any shared folders.
2. Set `TRELLIS_CONTRIBUTION_ORIGIN` to the service origin, without a trailing slash. Use `http://127.0.0.1:8791` for local testing or an HTTPS reverse proxy for a shared pilot. The server binds loopback on `TRELLIS_CHECKOUT_PORT`, default 8791.
3. Set `STRIPE_TEST_SECRET_KEY` and `STRIPE_TEST_WEBHOOK_SECRET` only in the operator process. Register `POST /webhook` for test `checkout.session.completed` and `checkout.session.expired` events or forward those events with the Stripe CLI. Use the matching endpoint signing secret. Forward the raw bytes and the Stripe signature header.
4. From `drawio-desktop` run `node scripts/contribution-checkout.mjs`. Configure only `TRELLIS_CONTRIBUTION_ORIGIN` on each participating desktop and restart TrellisOS. Keep API keys out of all clients.
5. Review a closed statement, choose **Pay contribution** and open the Stripe test checkout. Use [Stripe test data](https://docs.stripe.com/testing). Return to TrellisOS and use **Check payment**. A verified payment produces a receipt. **Resume checkout** reuses the pending session. A verified expiration unlocks the statement for a new attempt.

The operator receives a random payment reference, a separate verification secret, currency and total. Stored checkout records contain a hash of the verification secret. Neither the individual sale records nor the selected rate are sent. Never log checkout request bodies, session links, API keys or webhook contents. Restrict access and rate-limit the pilot at the reverse proxy.

## Verification and live rollout

Run `node --test test/trellis-exchange-rates.test.mjs test/trellis-garden-library.test.mjs test/trellis-settings.test.cjs test/trellis-contributions.test.mjs test/trellis-contribution-checkout.test.mjs test/trellis-contributions-electron.test.cjs`. The desktop tests use isolated identities, a simulated identity transport and a hidden Electron renderer. The API tests run against an in-memory database and a simulated Stripe endpoint.

Before a live release, verify on two real linked desktops, test a complete sandbox checkout and deliberate interruption, and compare the desktop receipt, operator database and Stripe event. Reconcile unresolved attempts before switching endpoints. If a session creation has an uncertain outcome older than 23 hours, investigate the provider record by reference. Do not create a new charge as a recovery shortcut.

Live collection requires a separate implementation and deployment. Keep test journals, endpoints and receipts isolated from production. Confirm supported currencies and settlement limits, processing costs, refund and reversal handling, service disclosures, backups, retention and operator support. Validate account controls, monitor failed webhook verification and pending attempts, and pause new checkout creation on reconciliation errors. Keep payment status reads available during recovery. Community funding totals and voting are deferred. Publishing a seller's rate or individual sales is outside this pilot.
