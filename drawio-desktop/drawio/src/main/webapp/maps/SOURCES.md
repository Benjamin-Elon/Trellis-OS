# Offline geographic canvas assets

The desktop renderer uses bundled assets and the strict-CSP MapLibre build. It does not contact a remote style or glyph server. The regional cache contacts USDA NAIP, OpenAerialMap, ESA WorldCover on AWS and Protomaps only for enabled layers. Street data comes from [Protomaps daily builds](https://docs.protomaps.com/basemaps/downloads) with © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) attribution under ODbL. OpenAerialMap imagery is selected from individual catalogue items with supported licences. Repository builds include the browser PMTiles distribution with a one-line Node export for the desktop range reader.

## Credits and redistribution

- The decorative sky, stardust, Moon and Mars in `atlas/` are original AI-generated illustrations from the Trellis globe design study, encoded as WebP. The inscription is a separate SVG. These illustrations and their relative scales are decorative.

- [USDA National Agriculture Imagery Program](https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer) supplies natural-color US imagery from the current public mosaic. Acquisition dates and resolution vary. [USDA public domain information](https://www.fpacbc.usda.gov/geospatial-services/customer-services).
- [ESA WorldCover Sentinel-2 RGBNIR annual composite](https://registry.opendata.aws/esa-worldcover-vito-composites/), approximately 10 m. © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Trellis extracts visible bands, adjusts colors, reprojects to Web Mercator and tiles the result. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The imagery is downloaded by byte range from the public ESA WorldCover S2 bucket. No imagery from these two providers ships in the application.

- NASA Earth Observatory, Blue Marble Next Generation, July 2004, topography and bathymetry. [Global imagery](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) and [NASA Earth reuse guidance](https://science.nasa.gov/earth/faq/). This is a historical composite reprojected and downsampled by Trellis. NASA does not endorse Trellis.
- Natural Earth country polygons at 1:110m and major road lines at 1:10m. [Public domain terms](https://www.naturalearthdata.com/about/terms-of-use/). These generalised lines are for overview only.
- MapLibre GL JS 5.15.0 from the maplibre-gl npm distribution. See MapLibre-LICENSE.txt and LICENSE.txt for licences and third-party notices.
- PMTiles JavaScript 4.3.0 from the pmtiles npm distribution. See PMTiles-LICENSE.txt.
- [OpenAerialMap contributors](https://docs.imagery.hotosm.org/usage/using-imagery/) supply optional regional imagery. Availability varies. The desktop bundle contains no OpenAerialMap imagery. Imported files remain on the device.

## Offline locality lookup

The derived `localities.json.gz` combines Natural Earth 1:10m [countries](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) and [states and provinces](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/) with [GeoNames cities1000](https://download.geonames.org/export/dump/) © GeoNames, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The builder rounds boundaries to four decimal places, removes unused attributes, filters historical places and city subdivisions, and assigns localities by point-in-polygon. The nearest place is an estimate.

From drawio-desktop, save [Natural Earth v5.1.2 regions](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_1_states_provinces.geojson) and [countries](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson) as `.cache/regions.json` and `.cache/countries.json`. Extract [cities1000.zip](https://download.geonames.org/export/dump/cities1000.zip) to `.cache/places/` and run `node scripts/build-map-localities.cjs`. The GeoNames export changes daily. The bundled build used ZIP SHA-256 `b0ebcae250ab8d7601cef60d6256a06b3b388124047f6521ae2e3c9ca52fcdb9`.

## Rebuilding

Place the following inputs under the desktop project's .cache directory and run `node scripts/build-map-overview.cjs` with FFmpeg including libwebp available on PATH.

| Name | Input |
| --- | --- |
| trellis-earth.jpg | [NASA Blue Marble 21600 × 10800](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg) |
| trellis-countries.json | [Natural Earth admin 0](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson) |
| trellis-roads.json | [Natural Earth roads](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_roads.geojson) |

The raster pyramid has 512-pixel tiles. Zoom 0 through 5 use row-major filenames. Web Mercator clips the polar caps. All generated data and runtime files reside in the existing packaged webapp tree.
