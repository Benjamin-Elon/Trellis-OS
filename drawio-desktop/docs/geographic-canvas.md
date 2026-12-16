# Geographic canvas

Choose **Diagram**, **Map** or **Aerial** in View options or Settings → User Preferences → Appearance. The setting belongs to the current user on this computer. The two geographic views share the same camera. Return to Diagram to use your local page arrangement and canvas colours.

During setup, **Exact location** lets you search for an address or enter coordinates. Choose **City only** to start at the approximate city center. Check the estimated frost dates or expand **View climate details** for monthly temperatures and growing degree days. Your first garden starts at the project location and uses its climate. You can adjust the garden pin in Explore after saving.

The workspace opens in your saved view, or **Aerial** if you have never chosen one. If setup was interrupted, reopen the same project in **Garden Projects** to finish it.

## Navigating the canvas

Zoom out in Diagram to see the selected garden on the last Map or Aerial view you used. Trellis starts with Aerial if you have never chosen either view. The switch happens below half the zoom needed to fit the garden, its contents and linked Tasks, Team and Roadmap modules in the canvas. Select one garden with a location to use this shortcut.

Zoom in over a garden in the open project to return to Diagram at 65% of that workspace’s fit scale. The gap between the two thresholds keeps small zoom adjustments from switching views repeatedly. Aim the pointer or the midpoint of a pinch at the garden. Zoom buttons and keyboard shortcuts use the canvas centre. Where gardens overlap, the selected garden takes priority, followed by the closest garden centre.

The garden keeps its position on screen and the linked modules reappear in their diagram positions. Automatic changes leave your saved canvas preference alone. Fit, panning and resizing keep the current view. Automatic switching pauses while you place or edit a pin.

Choose **Tasks**, **Team** or **Roadmap** to open the selected garden’s workspace in Diagram. Choose **Garden** to return to the same map position, zoom and bearing. The garden picker focuses another located garden or opens an unlocated garden in Diagram. **Return to Map** or **Return to Aerial** also works when a standalone module is selected. Choosing a canvas view yourself ends the temporary switch.

Click or tap empty space to open the creation menu. Drag to pan. Choose **Create a new garden** to start a pin at the click, or use the dashboard creation button to start at the map centre. Adjust the pin and bearing in Explore, then choose **Continue** to open the garden wizard. **Cancel** discards the draft. Creating a regular module or a standalone team, task or roadmap workspace opens Diagram and places it near the centre of the restored viewport.

In Diagram, Map and Aerial, slide two fingers together to pan in any direction. Spread them apart to zoom in or pinch them together to zoom out. A mouse wheel scrolls the canvas. Hold **Ctrl** while scrolling to zoom at the pointer. These gestures also work over map pins and in the location preview.

Use one finger to drag an editable object or location pin. Adding a second finger cancels the drag and navigates the canvas. Scroll inside Explore or a details panel to read it without moving the map.

## Placing and editing

1. New projects start with **Exact location** selected. Search for an address or enter coordinates to set a shared starting pin for new gardens. Choose **City only** to use a city's climate offline. To change the location later, open **Settings → Project → Project location**. Choose **Show map** to check the pin if street detail is unavailable. Switching back to **City only** removes the shared project address and pin when an administrator clicks **OK**. Existing garden pins stay in place.
2. In the new garden wizard or **Settings → Garden**, choose **Edit in Explore** or **Place in Explore**. A new garden started in Diagram uses the project location by default. A city center is marked approximate. Drag the pin, search for an address or enter coordinates. Bearing is clockwise from true north. **Use this location** returns to the form with the proposed position. **Cancel** or **Escape** returns without changing the draft. Save with **Create Garden** or **OK**. You can also expand **Enter an address or coordinates** directly in the form or choose **Reset to project location**.
3. When you choose **Edit** or **Place** directly in Explore, each drop saves automatically after validation. **Saving…** means the new position is still a preview. If the climate lookup fails, retry or choose the available fallback. **Cancel** discards only an unsaved change. After **Saved** appears, drag again or choose **Done**. Undo reverses one saved move at a time. Use **Save location** for manual edits. Moving a garden leaves the project pin and diagram coordinates unchanged.
4. For a new garden, choose **Continue** after placing the pin. Review the garden details and layout defaults, then select **Create Garden** to return to the new garden in Map or Aerial. Canceling setup restores the prior view.
4. Select the garden in Explore to work on it. Other gardens are read-only representations.
5. Drag empty space to pan or use the middle mouse button. Choose a different project in **Explore** to open it.

## Exploring pins

Map and Aerial share six levels. Zoom in from **country → region or state → city → community → project → garden**. Each badge counts the pins one step below it, even when there is only one. A green garden pin has no badge.

A city shows blue community groups and brown independent projects together. For example, **5** can mean **2 communities · 3 independent projects**. Choosing a community reveals its projects. Choosing an independent project goes directly to its gardens. If a community or project spans multiple cities, each city counts only the gardens mapped there.

Hover or focus a pin to preview its details. Click or tap to keep them open. Choose **Zoom to** to reveal the next level, then **Zoom to garden** on an individual garden to focus it. Pins at the same spot spread apart with lines back to their locations. Pan to see surrounding pins at the same level. Zoom manually to resume automatic level changes. Click the pin again, click outside the details or press Escape to dismiss them.

The map uses the open project's live positions, permitted saved positions from other downloaded projects and verified community publications. Other projects remain read-only. Only placed gardens contribute to counts. Approximate published locations stay approximate. No local positions are published by browsing.

**Near** identifies the closest catalogued locality within the mapped region. The lookup uses bundled administrative boundaries and GeoNames places offline. It estimates the locality, especially in rural areas and near borders. **Unassigned** keeps unmatched locations accessible. These labels do not change project climate settings or community home cities.

One diagram unit represents one centimetre. Existing geometry retains its coordinates. A 90-unit line previously interpreted as 1 metre is now 90 centimetres. Existing calculated areas decrease by 19 percent. Check quantities before purchasing irrigation supplies.

## Growing climate

Searching requires a connection. Trellis sends the text to [Photon](https://github.com/komoot/photon#demo-server) only when you press Enter or Search. Results are based on © OpenStreetMap contributors. The hosted service is intended for occasional searches and may be unavailable. You can always enter coordinates manually.

When you select or move an exact location, Trellis automatically looks up weather history using coordinates rounded to 0.1° for [NASA POWER monthly](https://power.larc.nasa.gov/docs/services/api/temporal/monthly/) and [daily](https://power.larc.nasa.gov/docs/services/api/temporal/daily/) requests. Trellis reuses matching local history and skips lookup when you reopen settings. The previous ten complete calendar years provide monthly temperatures, growing degree days and historical frost estimates. These are regional estimates and can differ from garden conditions. **View climate data** shows the values.

Nearby gardens can use the project climate. To save a pin offline or skip a slow lookup, choose **Use city climate** and select a project city, or **Use project climate** for an individual garden. If history is unavailable, you can also choose **Retry**. Saving updates the default for new plantings. Existing planting dates and their captured climate stay unchanged.

## Privacy

Locations are stored in the project and shared with its authorised members. A local diagram file contains the locations, so share that file only with intended recipients. The garden owner can choose **Community location** in Explore to share an approximate point on a 0.1° grid or an exact location with the project's current community. The pin follows future saved moves. Only the owner can move a published pin. The owner or a project administrator can withdraw it. After detachment, joining again requires fresh approval. Signed history and copies that have already been shared can retain earlier positions.

### Published locations while offline

Trellis keeps the last verified published pins on this device for the signed-in identity. **Offline** and the last sync time appear in the map and Explore. If a sync fails, **Update unavailable** identifies retained data. A first visit without a verified directory shows **Locations unavailable offline**. On reconnection, **Updating locations…** appears until Trellis finishes checking the directory.

An offline member may still see an exact pin after the owner moves it or withdraws permission. The device replaces its retained view when it receives the verified change. A pin alone cannot open a private project, authorise an edit or grant imagery downloads. Joining a community again requires new approval before sharing a previously detached project's locations.

### Saving during a membership check

When access is being checked, a save can wait up to five seconds. If verification times out, keep the draft open and retry after access returns. Trellis checks the saved proposal when retrying the same submission. Verify the active identity and project before retrying if either has changed.

## Offline maps

The globe uses historical NASA imagery and generalised Natural Earth geography. Polar caps extend outside the Mercator editing range. Use regional maps for local detail. The flat software fallback supports geographic navigation on computers without WebGL.

Open **Explore → Offline maps** in a saved project to import raster PMTiles v3 or MBTiles files. Vector archives can supply roads and boundaries using Protomaps or OpenMapTiles layer names. File copies and downloads are stored per signed-in identity and project identity on this computer. **Clear maps** removes these copies for that project. Original imports and bundled maps are unaffected.

**Regional streets** and **Aerial & satellite imagery** download automatically for saved gardens with a location. New projects created on this device start with a **10 km** street radius and **500 m** imagery radius. Existing projects and projects first opened from another device keep **Garden only** until you change the coverage. This includes the garden and a margin of at least 25 m. Radii are measured from each garden’s centre, and whole tiles may extend beyond them.

Imported raster maps take priority. Trellis uses USDA NAIP in the contiguous US, then eligible OpenAerialMap imagery, then the 2021 ESA WorldCover Sentinel-2 satellite composite for gaps. Both commercial and non-commercial projects use this order. The bundled NASA overview remains underneath. You do not need an account or API key for these providers.

Sentinel-2 shows the surrounding landscape at approximately 10 m per pixel. Individual garden beds may be too small to see. Zooming in enlarges the same pixels. Tile counts can decrease after coverage checks because one satellite tile can serve many closer views. Credits identify the sources saved on this device. Automatic retries keep usable imagery while a provider is unavailable.

Trellis waits for the first successful save before starting automatic downloads. Streets and imagery download together, starting at garden centres and working outward. When you zoom in, saved imagery may look soft until sharper detail arrives. The bundled overview fills uncovered areas. If imagery is unavailable, choose **Switch to Map** to show street data instead.

Use **Settings → Device → Offline Maps** or **Explore → Offline maps**. Each checkbox controls automatic downloads for one layer. Choose a radius to preview the tile count and estimated additional storage, then select **Apply coverage**. Trellis removes downloaded tiles outside the new area. Overlapping gardens share tiles. If a garden needs more than 4,096 tiles across enabled layers, choose a smaller radius or import a regional archive. Trellis remembers these choices for this account and project on this computer. **Clear maps** removes local copies and turns off both automatic downloads.

**Download now** runs once for all enabled layers, even when automatic downloads are paused. Trellis keeps your automatic download preference after the transfer. **Pause** stops the current transfer and keeps completed tiles. **Resume** turns automatic downloads back on and continues from the saved tiles.

On Windows, Trellis checks the system connection cost. Changes in connection speed do not restart a transfer when the network remains unmetered. If a recheck is inconclusive, Trellis holds new tile requests while it checks again. When the cost is unknown, **Download now** offers a one-time confirmation for the current transfer. This permission expires when the download ends, the connection changes or the project closes. If Trellis cannot verify that the connection is the same, it asks again on the next manual download. **Allow automatic downloads when Trellis can’t tell if the connection is metered** applies to future unknown connections too. Leave it off if you have a data cap or pay for data.

Downloads pause when you’re offline, the connection is metered or disk space is low. Trellis rechecks saved tiles after a week. Estimates use the average size of saved tiles for each layer and remain unavailable until Trellis has samples. Empty provider responses count as checked tiles and use no map data on disk.

Protomaps receives requests for portions of its street archive. USDA receives the bounds of requested US imagery tiles. OpenAerialMap receives the bounds of the tile containing each garden centre for imagery discovery and requests for tiles in the selected area. ESA WorldCover’s public AWS storage receives requests for byte ranges of satellite files. These requests may reveal approximate garden locations. Map downloads and their source records stay on this device and do not sync with the project. Coverage and imagery dates vary by location.

See [map credits and build instructions](../drawio/src/main/webapp/maps/SOURCES.md).
