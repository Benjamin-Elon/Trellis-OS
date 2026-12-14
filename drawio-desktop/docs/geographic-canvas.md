# Geographic canvas

Choose **Diagram**, **Map** or **Aerial** in View options or Settings → User Preferences → Appearance. The setting belongs to the current user on this computer. The two geographic views share the same camera. Return to Diagram to use your local page arrangement and canvas colours.

## Placing and editing

1. In **Settings → Project**, search for an address or place, select a result and check the pin. An administrator can set the default for new gardens. Existing pins stay in place. The project city picker also works offline.
2. Open **Settings → Garden** or choose **Place** or **Edit** next to an editable garden in Explore. Use the project address or search for another address. Drag the pin to the centre of the beds. Advanced location settings support latitude, longitude, clockwise bearing from true north and, in Explore, **Use map centre**.
3. Save the location. Select the garden in Explore to work on it. Other gardens are read-only representations. Editing a location can be undone. Local page coordinates are independent of location.
4. Drag empty space to pan or use the middle mouse button. Zoom out to navigate project and community pins. A project opens only on explicit selection in Explore.

One diagram unit represents one centimetre. Existing geometry retains its coordinates. A 90-unit line previously interpreted as 1 metre is now 90 centimetres. Existing calculated areas decrease by 19 percent. Check quantities before purchasing irrigation supplies.

## Growing climate

Searching requires a connection. Trellis sends the text to [Photon](https://github.com/komoot/photon#demo-server) only when you press Enter or Search. Results are based on © OpenStreetMap contributors. The hosted service is intended for occasional searches and may be unavailable. You can always enter coordinates manually.

If you enable local climate lookup for this project on this device, Trellis uses a point rounded to 0.1° for [NASA POWER monthly](https://power.larc.nasa.gov/docs/services/api/temporal/monthly/) and [daily](https://power.larc.nasa.gov/docs/services/api/temporal/daily/) weather requests. No key is needed. The previous ten complete calendar years provide monthly temperatures, growing degree days and historical frost estimates. These are regional estimates and can differ from garden conditions. **View climate data** shows the saved values.

Nearby gardens can use the project climate. A separate location can use a local climate or keep the project climate. You can save a pin offline. If history is unavailable, retry or choose the project or city fallback. Saving updates the default for new plantings. Existing planting dates and their captured climate stay unchanged.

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

Open **Settings → Device → Offline Maps** to enable street or aerial downloads for this project on this computer. Street requests read regional ranges from Protomaps. OpenAerialMap receives tile areas near saved gardens. The cache uses images with supported licences and shows the available credits. Coverage and image dates vary.

Trellis rechecks downloaded tiles after a week and resumes at tile boundaries when you reopen a project. Downloads pause when offline, on metered connections or when disk space is low. Use **Allow unknown connection cost** only if you know the connection is unmetered and your system does not report its cost. Use **Pause**, **Resume** or **Download now** to control the queue.

See [map credits and build instructions](../drawio/src/main/webapp/maps/SOURCES.md).
