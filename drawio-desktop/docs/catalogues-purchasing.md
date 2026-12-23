# Supplier catalogues and purchasing

The Grand Exchange now includes **Catalogues** and **Purchasing** for irrigation, seeds and starters. Production rebalancing and supplier API integration remain deferred. <!-- NEW -->

## Choose supplier products

Create a catalogue in **Catalogues**, choose its section, supplier and currency, then add products or import a CSV. Product edits remain a draft until **Save catalogue**. Use accepted crop, variety or irrigation material identities to link products to garden requirements. Product names alone do not establish compatibility. <!-- NEW -->

CSV columns are `id,name,sku,ref,varietyRef,unit,packQuantity,price,availableFrom,availableTo`. The required columns are `id,name,sku,unit,packQuantity`; other columns are optional. Units are `seed` for seeds, `plant` for starters, and `m` or `each` for irrigation. Dates use `YYYY-MM-DD`. Empty pack quantity and price remain unknown. Import validates at most 2,000 products and previews them before saving. <!-- NEW -->

Select project defaults by section, or select a garden to save its overrides. **Use for planning** remembers a product choice for that material and enables its catalogue. The Year Planner, scheduler and irrigation BOM provide shortcuts to these screens. Changing a supplier product does not change planting quantities, saved plans or commercial targets. <!-- NEW -->

Project members can use published project catalogue definitions. Community sharing requires saving community scope and explicitly publishing. Project Owners can edit their project's catalogues. The original publisher stays on the record. Other projects adopt a reviewed revision and review later supplier changes separately. Withdrawing a publication marks retained snapshots as withdrawn and preserves existing orders. <!-- NEW -->

## Check irrigation measurements

In the bed assembly layout, enter **Elevation relative to water source** in the displayed feet or metres. Use a positive number for uphill and a negative number for downhill. A blank value or an older bed with no elevation is level. For chained beds, enter each bed's height relative to the same source. For example, beds at +10 ft and +6 ft have a 4 ft descent between them.

The planner evaluates one timer outlet at a time. A source can also supply a direct zone. Connections determine membership. Editing a zone name preserves its connections. Older manual assignments are ignored. Reports separate configured beds, beds connected to a source, beds meeting hydraulic requirements and completed bed assemblies. Fill in unknown flow and pressure readings and resolve loops or multiple feeds before relying on the pressure estimate.

Shared pipe carries the combined active demand and stays at the upstream elevation. Unbranched pipe shares the rise or fall in proportion to horizontal length. For a 40 ft route with a 10 ft climb, friction uses about 41.23 ft of sloping pipe and elevation reduces pressure by about 4.33 PSI. The BOM and Purchasing allow 50 ft of material, including an 8.77 ft allowance. A descent uses the same material and gains pressure. Check extra terrain changes in the field.

For an older diagram or a route flagged for review, open the irrigation parts list, choose **Refresh pipe measurements** and save the drawing. Check both connections if a pipe still needs review. Purchasing withholds pack recommendations for unresolved pipe quantities. Refreshing or editing a design leaves placed orders intact.

## Review the BOM

Purchasing derives demand from accepted planting inputs and saved irrigation components, bed assemblies and measurable pipe routes. Planting methods determine whether seeds or starters are needed. Unknown methods, missing pack conversions, ambiguous product choices and unmeasured routes require review. The projection does not guess those values. <!-- NEW -->

New projects share one stock count per material across all gardens and pages. Earlier projects keep separate private counts per owner. The shopping list allocates each unit once, starting with the earliest need. Pending earlier-year plantings keep their claim. Filtering to one garden only changes which rows you see.

Enter the total you already have under **Supplies → Shopping list → Project stock** and choose **Save count**. **Allocated here** shows the portion assigned to this garden's requirement. You can also use **Supplies → Stock** to count seeds, starter plants and irrigation materials without an open requirement. A blank field means uncounted. Enter zero to record an empty supply. A first delivery starts from zero if there is no count.

Purchases group by supplier and currency, preserving garden allocations. Identical supplier SKU, material, variety, unit, pack size and price consolidate before rounding to whole packs. Different pack sizes or prices remain separate. Unknown prices are labelled for review. Export the purchasing lines or create a supplier order draft. <!-- NEW -->

## Compare suppliers

Choose **Supplies → Shopping list → Find supplier matches**. Exchange compares
the remaining needs for irrigation, seeds and starters across all your gardens
in the project and planning year. The garden filter only changes which rows
you see in the shopping list.

- The first comparison uses enabled catalogues and garden overrides. Clear
  **Lock saved product choices** to try alternatives for this comparison.
  **Search more suppliers** also checks other project and accessible community
  catalogues. The search keeps garden quantities and allocations on this device.
- Exchange combines compatible requirements before counting whole packs.
  For 15 fittings it can recommend a 10-pack and a 5-pack from one supplier.
  Tubing is measured by total length. Check that individual runs fit the rolls
  you plan to buy.
- **Fewest suppliers** shows the cheapest basket using the fewest suppliers.
  **Lowest total** shows the cheapest alternative for the same covered needs.
  Expand a basket to see individual packs, surplus, garden allocations and
  charges. Check any uncovered requirements separately. A search that reaches
  its calculation limit shows the best combinations found so far.
- The comparison applies delivery minimums, pickup preferences and shipping
  thresholds per order. **Products only** excludes fees across the whole
  comparison when some arrangements need confirmation. Converted prices are
  estimates. Each order retains its original currency. Prices without an
  available conversion appear separately.

Review any new catalogue versions and choose **Create order drafts**. Exchange
checks the basket again and saves all the drafts together. Each supplier,
currency and set of fulfillment terms has its own draft. This leaves saved
product choices and catalogue selections unchanged. Check for existing drafts
before creating more. Place the orders directly with the suppliers.

## Orders and inventory

Orders are private records for manual purchasing. Creating a draft does not place an external order or cover demand. Draft pack quantities can be edited before placing the order. **Mark ordered** records that the user placed it with the supplier. Outstanding placed quantities then cover compatible garden demand once. Cancelling an order releases its remaining coverage. <!-- NEW -->

In **Orders**, enter **Total received to date** in seeds, plants, pieces or metres. For two deliveries of 30 and 50 seeds, enter 30 for the first and 80 for the second. Check the preview of the old and new counts and how much remains on order, then choose **Record receipt**. Trellis adds just the difference to project stock in the same save. Extra units from a whole pack remain in stock. Once every line is delivered, **Complete received order** closes the order.

To fix an overstatement, enter the lower total and choose **Correct receipt**. Changing 100 to 80 removes 20 from stock, puts 20 back on order and reopens a completed order. Trellis blocks corrections that would take stock already used or protected for another commitment. Cancelling an order keeps the quantities already delivered.

Irrigation stock matches accepted part specifications across gardens, independently of local names and prices. The irrigation planner and Supplies use the same balance. The planner converts lengths for display and stores them in metres. See [Irrigation stock](garden-references.md#irrigation-stock) for installation and disassembly.

Starter inventory records plants on hand by accepted crop and variety. Accepted transplant task completion deducts stock once; reopening restores it, and quantity corrections apply reversibly. Existing completed tasks are baselined when a stock record is first introduced. Outstanding tasks appear as reservations. Nonzero stock records must be reduced to zero before removal. <!-- NEW -->

## Household needs and CSA availability

Household food shortfalls remain separate from the purchasing BOM. CSA discovery can compare private crop/date shortfalls with producer-published availability locally. This is an overlap suggestion, not a quantity guarantee or a purchase. Private household quantities are not published. <!-- NEW -->

Producers may build an availability draft from offered pickups, edit its crop/date intervals, preview it, then publish the reviewed summary. The chart preserves gaps and shows pickup markers. Public summaries contain only crop identities, names and availability periods; private recipes, yields and production quantities remain private. No production rebalancing is performed. <!-- NEW -->

## Storage and verification

Owner workspace schema version 3 adds purchasing and starter records, with an explicit migration from version 2. Private records use the existing encrypted owner workspace and signed acceptance path. Public owner heads contain catalogue definitions, default selections and selected revision snapshots. Peers require the `procurement:1` coordinator capability when this data is present. <!-- NEW -->

Native order creation derives lines from the reviewed accepted BOM, rejects stale revisions and changed-content identity reuse, and resolves exact retries to the existing order. Catalogue adoption similarly requires the reviewed published revision. Supplier APIs, automatic order submission and individual produce trades are outside this implementation. <!-- NEW -->

Run `node scripts/verify-exchange-foundation.mjs --dev --group procurement` for domain, projection, owner acceptance, UI and hidden Chromium coverage. Chromium screenshots use disclosed fixture services; signed-store tests exercise native accepted persistence and private order workflows. These checks do not replace full peer packaging or release qualification. <!-- NEW -->
