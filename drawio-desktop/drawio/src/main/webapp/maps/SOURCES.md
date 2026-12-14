# Offline geographic canvas assets

The desktop renderer uses bundled assets and the strict-CSP MapLibre build. It does not contact a remote style or glyph server. The regional cache contacts OpenAerialMap or Protomaps only for enabled layers. Street data comes from [Protomaps daily builds](https://docs.protomaps.com/basemaps/downloads) with © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) attribution under ODbL. OpenAerialMap imagery is selected from individual catalogue items with supported licences. Repository builds include the browser PMTiles distribution with a one-line Node export for the desktop range reader.

## Credits and redistribution

- NASA Earth Observatory, Blue Marble Next Generation, July 2004, topography and bathymetry. [Global imagery](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) and [NASA Earth reuse guidance](https://science.nasa.gov/earth/faq/). This is a historical composite reprojected and downsampled by Trellis. NASA does not endorse Trellis.
- Natural Earth country polygons at 1:110m and major road lines at 1:10m. [Public domain terms](https://www.naturalearthdata.com/about/terms-of-use/). These generalised lines are for overview only.
- MapLibre GL JS 5.15.0 from the maplibre-gl npm distribution. See MapLibre-LICENSE.txt and LICENSE.txt for licences and third-party notices.
- PMTiles JavaScript 4.3.0 from the pmtiles npm distribution. See PMTiles-LICENSE.txt.
- [OpenAerialMap contributors](https://docs.imagery.hotosm.org/usage/using-imagery/) supply optional regional imagery. Availability varies. The desktop bundle contains no OpenAerialMap imagery. Imported files remain on the device.

## Rebuilding

Place the following inputs under the desktop project's .cache directory and run `node scripts/build-map-overview.cjs` with FFmpeg including libwebp available on PATH.

| Name | Input |
| --- | --- |
| trellis-earth.jpg | [NASA Blue Marble 21600 × 10800](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg) |
| trellis-countries.json | [Natural Earth admin 0](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson) |
| trellis-roads.json | [Natural Earth roads](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_roads.geojson) |

The raster pyramid has 512-pixel tiles. Zoom 0 through 5 use row-major filenames. Web Mercator clips the polar caps. All generated data and runtime files reside in the existing packaged webapp tree.
