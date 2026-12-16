# Botanical crop illustrations

[View the full reference sheet](crop-art-reference.png) · [Generate or update a crop](crop-generation.md#botanical-illustrations)

## Catalog

The [current catalogue report](global-catalogue.md) covers all 100 crops. The initial pilot release contained 31 crops and 124 transparent 128 × 128 WebPs (1,397,354 bytes). Each variety shares its parent plant's images. The six pilot crops were tomato, lettuce, carrot, radish, basil and blackberry. The catalog expanded after the initial 30-sample Electron pilot passed. A subsequent run exposed variability in the 300-plant drag measurements. The final check below includes the change that preserves growth calculations on moves and skips redundant badge text updates.

## Electron pilot

Run from the desktop directory with `node_modules/electron/dist/electron.exe test/helpers/crop-art-pilot.cjs 40`. The process exits with code 2 if the rollout thresholds are missed. Results and a light/dark preview are under `.test-artifacts/crop-art`.

The fixture loads the desktop Electron runtime, mxGraph and the planting and scheduler scripts into an isolated offscreen window at device scale 1. It places four plants in each expanded group, cycling through the six crops. Undated groups exercise the growing artwork. The check counts actual SVG images, compares the model XML and undo state, verifies labeled-circle exports and zoom fallback, and loads all pilot stages and thumbnails for the preview.

Each garden size runs in four fresh windows in the order circles, illustrations, illustrations, circles. After four warm-ups, each window contributes 40 measurements per action. Times include the programmatic action and wait for the next animation frame. Drag uses a committed one-unit group move. The results measure this renderer on one machine and do not measure end-to-end pointer latency or a full production garden with other plugins and active synchronization.

All three garden sizes passed. **Illustrated plants** is enabled by default. Each cell shows the median and 95th percentile in milliseconds across 80 samples. Both must be at most 110% of the corresponding labeled-circle value.

| Plants | View | Pan | Zoom | Selection | Drag |
| ---: | --- | ---: | ---: | ---: | ---: |
| 100 | Circles | 83.0 / 101.4 | 83.2 / 114.8 | 80.5 / 99.5 | 91.9 / 120.9 |
| 100 | Illustrated | 63.5 / 88.2 | 65.7 / 82.4 | 65.9 / 80.9 | 73.8 / 106.0 |
| 300 | Circles | 218.1 / 295.3 | 236.0 / 275.6 | 239.1 / 283.5 | 240.8 / 302.1 |
| 300 | Illustrated | 109.1 / 199.3 | 118.7 / 194.7 | 80.7 / 187.8 | 76.4 / 112.2 |
| 1000 | Circles | 318.4 / 525.8 | 282.0 / 464.9 | 257.6 / 505.6 | 252.7 / 501.9 |
| 1000 | Illustrated | 232.7 / 369.6 | 210.3 / 275.2 | 231.6 / 353.3 | 223.3 / 408.1 |

Cold times include fixture creation through the first verified paint in each fresh window. They do not include app startup or clear the operating system file cache. Memory is mean private renderer memory after the interactions. At 1,000 plants the increase must be at most 32 MiB.

| Plants | Circles cold (ms) | Illustrated cold (ms) | Circles (MiB) | Illustrated (MiB) | Change (MiB) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 700 / 664 | 784 / 777 | 205.45 | 209.85 | +4.40 |
| 300 | 2112 / 977 | 2151 / 944 | 263.90 | 276.10 | +12.20 |
| 1000 | 8413 / 2961 | 5527 / 5412 | 430.55 | 442.50 | +11.95 |

Machine load varied substantially between windows, particularly at 300 plants. Treat these results as a rollout check on this machine. The amount of improvement may differ on other systems.

## Art direction and preparation

The original transparent sheets were made with built-in image generation using the Botanical plan mockup as a visual reference. Pilot sheets used three rows each. Subsequent sheets used five rows. The four columns move from seedling through harvest, followed by the harvested thumbnail. The desktop editor and seeder both use the [versioned single-crop specification](../drawio/src/main/webapp/js/trellis-crop-art-v1.json), which rearranges these roles into a square for one paid request.

To prepare a catalog sheet, run Electron with `scripts/prepare-crop-sheet.cjs`, the transparent PNG path and one catalog slug per row. Run `scripts/review-crop-art.cjs` with Electron to rebuild the visual reference. Check the actual-size silhouettes in both themes before release.

### Five-row sheet prompt

Create a TRANSPARENT portrait 4:5 botanical sprite atlas, precisely 4 equal columns x 5 equal rows. Exactly TWENTY isolated botanical illustrations, no text, no rules, no background or white backing, no diagram or grid lines. Reference is for watercolor technique and plant perspective only. A light, exquisitely detailed landscape architect’s botanical planting plan in transparent watercolor with delicate olive ink edges, soft pools of sage and fresh leaf green, a few restrained vermilion and gold accents, precise fine veins, natural irregular leaf contours. Clean, airy, elegant, translucent. Four icons per crop across. All 20 icons must be equally sized in their own square, with abundant transparent margin of 12% on each side, precisely centered at x 12.5%,37.5%,62.5%,87.5% and y 10%,30%,50%,70%,90%. All first three columns show the plant as seen by a landscape architect from STRAIGHT OVERHEAD looking vertically down on the leaves, no visible ground or roots. First column young plant with 4-6 leaves, second column fuller plant growing, last before maturation, third column mature plant in harvest with distinct crop color accents. Column 4 is an isolated, bold, simple SIDE portrait icon of harvested produce for tiny thumbnail. Each drawing separate and fully in frame, no cast shadows. Exactly 5 horizontal rows, from top to bottom:

**kale · spinach · swiss-chard · cabbage · cauliflower**

1. Curly kale with blue-green ruffles, last icon kale leaf. 2. Spinach pointed deep green smooth leaves, last icon spinach bunch. 3. Swiss chard striking crimson stems and broad crinkled green leaves, last icon one red stemmed chard leaf. 4. Green cabbage with pale dense round center. 5. Cauliflower with cream white florets in mature column only, final icon white cauliflower head.

**onion · leek · garlic · turnip · parsnip**

1. Onion with tubular leaves, mature golden shoulders, last icon golden onion bulb. 2. Leek with fan of broad blue-green strap leaves, last icon white stalk green leek. 3. Garlic, narrow blades and curved scape, last icon white garlic bulb. 4. Purple top turnip, green rosette and visible purple shoulder, last icon violet and white bulb. 5. Parsnip, lobed green leaves, last icon ivory tapered parsnip root.

**pea · broad-bean · pole-bean · potato · brussels-sprouts**

1. Garden peas with tendrils and green pods at harvest, last icon open pod of peas. 2. Broad bean, blue-green rounded paired leaves, big pods, last icon thick broad bean pod with pale green beans. 3. Pole bean, pointed trifoliate climbing leaves with slender green beans, last icon cluster of slender green beans. 4. Potato, oval compound leaves and white flowers, last icon three golden potatoes. 5. Brussels sprouts, blue green round leaves, small green sprouts, last icon three miniature Brussels sprouts.

**cucumber · zucchini · pumpkin · celery · dill**

1. Cucumber, pointed yellow flowered vine, mature dark green cucumbers, last icon bumpy cucumber. 2. Zucchini, broad jagged silver streaked leaves, squash blossoms and dark zucchini, last icon green zucchini with yellow blossom. 3. Pumpkin vine, large lobed leaves, orange pumpkin at maturity, last icon orange pumpkin. 4. Celery with upright pale green stalks and leafy tops, last icon celery stalk bunch. 5. Dill with feathery fine foliage and yellow umbels, last icon feathery dill sprig.

**cilantro · parsley · sage · currant · plum**

1. Cilantro delicate rounded lobed leaves, last icon bunch of coriander. 2. Curled parsley, tightly curled emerald foliage, last icon curly parsley sprig. 3. Sage silvery green fuzzy oval leaves, last icon sage sprig. 4. Currant, rounded lobed leaves, mature full green shrub canopy no berries, last icon string of ripe RED currants. 5. Plum, first small leafy sapling, growing pink blossom tree, mature round dense green tree canopy WITHOUT fruit, last icon ripe purple plum with one leaf.
