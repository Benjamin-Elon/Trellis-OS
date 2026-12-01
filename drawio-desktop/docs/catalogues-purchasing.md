# Supplier catalogues and purchasing

The Grand Exchange now includes **Catalogues** and **Purchasing** for irrigation, seeds and starters. Production rebalancing and supplier API integration remain deferred. <!-- NEW -->

## Choose supplier products

Create a catalogue in **Catalogues**, choose its section, supplier and currency, then add products or import a CSV. Product edits remain a draft until **Save catalogue**. Use accepted crop, variety or irrigation material identities to link products to garden requirements. Product names alone do not establish compatibility. <!-- NEW -->

CSV columns are `id,name,sku,ref,varietyRef,unit,packQuantity,price,availableFrom,availableTo`. The required columns are `id,name,sku,unit,packQuantity`; other columns are optional. Units are `seed` for seeds, `plant` for starters, and `m` or `each` for irrigation. Dates use `YYYY-MM-DD`. Empty pack quantity and price remain unknown. Import validates at most 2,000 products and previews them before saving. <!-- NEW -->

Select project defaults by section, or select a garden to save its overrides. **Use for planning** remembers a product choice for that material and enables its catalogue. The Year Planner, scheduler and irrigation BOM provide shortcuts to these screens. Changing a supplier product does not change planting quantities, saved plans or commercial targets. <!-- NEW -->

Project members can use published project catalogue definitions. Community sharing requires saving community scope and explicitly publishing. Only the publisher edits a catalogue. Other owners adopt a reviewed revision; subsequent supplier changes require another explicit adoption. Withdrawing a publication marks retained snapshots as withdrawn and preserves existing orders. <!-- NEW -->

## Review the BOM

Purchasing derives demand from accepted planting inputs and saved irrigation components, bed assemblies and measurable pipe routes. Planting methods determine whether seeds or starters are needed. Unknown methods, missing pack conversions, ambiguous product choices and unmeasured routes require review. The projection does not guess those values. <!-- NEW -->

The BOM covers all gardens owned by the current identity in the selected project. Recorded stock is allocated once, in need-date order; pending earlier-year planting demand retains its claim. An explicitly entered zero is authoritative. When a stock record has never been entered, a requirement can use manual availability instead. When moving from manual availability to recorded stock, review the old manual offsets. <!-- NEW -->

Purchases group by supplier and currency, preserving garden allocations. Identical supplier SKU, material, variety, unit, pack size and price consolidate before rounding to whole packs. Different pack sizes or prices remain separate. Unknown prices are labelled for review. Export the purchasing lines or create a supplier order draft. <!-- NEW -->

## Orders and starter inventory

Orders are private records for manual purchasing. Creating a draft does not place an external order or cover demand. Draft pack quantities can be edited before placing the order. **Mark ordered** records that the user placed it with the supplier. Outstanding placed quantities then cover compatible garden demand once. Cancelling an order releases its remaining coverage. <!-- NEW -->

Record deliveries cumulatively in material units, including partial deliveries. Recording a delivery does not increase inventory. Update the corresponding seed or starter stock, or manual availability, then explicitly reconcile the delivery. Until reconciliation, affected purchase suggestions require review so delivered goods cannot trigger duplicate purchases. Complete the order once its deliveries are received and reconciled. <!-- NEW -->

Starter inventory records plants on hand by accepted crop and variety. Accepted transplant task completion deducts stock once; reopening restores it, and quantity corrections apply reversibly. Existing completed tasks are baselined when a stock record is first introduced. Outstanding tasks appear as reservations. Nonzero stock records must be reduced to zero before removal. <!-- NEW -->

## Household needs and CSA availability

Household food shortfalls remain separate from the purchasing BOM. CSA discovery can compare private crop/date shortfalls with producer-published availability locally. This is an overlap suggestion, not a quantity guarantee or a purchase. Private household quantities are not published. <!-- NEW -->

Producers may build an availability draft from offered pickups, edit its crop/date intervals, preview it, then publish the reviewed summary. The chart preserves gaps and shows pickup markers. Public summaries contain only crop identities, names and availability periods; private recipes, yields and production quantities remain private. No production rebalancing is performed. <!-- NEW -->

## Storage and verification

Owner workspace schema version 3 adds purchasing and starter records, with an explicit migration from version 2. Private records use the existing encrypted owner workspace and signed acceptance path. Public owner heads contain catalogue definitions, default selections and selected revision snapshots. Peers require the `procurement:1` coordinator capability when this data is present. <!-- NEW -->

Native order creation derives lines from the reviewed accepted BOM, rejects stale revisions and changed-content identity reuse, and resolves exact retries to the existing order. Catalogue adoption similarly requires the reviewed published revision. Supplier APIs, automatic order submission and individual produce trades are outside this implementation. <!-- NEW -->

Run `node scripts/verify-exchange-foundation.mjs --dev --group procurement` for domain, projection, owner acceptance, UI and hidden Chromium coverage. Chromium screenshots use disclosed fixture services; signed-store tests exercise native accepted persistence and private order workflows. These checks do not replace full peer packaging or release qualification. <!-- NEW -->
