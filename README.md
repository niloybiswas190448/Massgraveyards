# Bangladesh Army Mass Graveyards — Interactive WebGIS Portal

A pure HTML/CSS/JS research portal (MapLibre GL JS + Chart.js) for exploring
901 documented mass graveyard sites across Bangladesh's districts.

**Data status: already converted and included** — `data/graveyards.geojson`
(901 points, from `All_Graveyards_Merged.shp` — supersedes the earlier
858-point `District_Graveyards.shp`) and `data/districts.geojson` (64
polygons) are ready to use. §2 below is kept for the record / in case you
need to regenerate them from a future updated shapefile.

### Data-quality notes from the conversion

- **District name spelling mismatches (fixed):** 12 of the 901 points used a
  different English transliteration, OCR slip, or stray word than the
  boundary file's `adm2_name` (e.g. `Comilla` vs `Cumilla`, `Bogra` vs
  `Bogura`, `Chottogram` vs `Chattogram`, `Naogoan` vs `Naogaon`, and — new
  in this merged dataset — 11 points labelled `Thakurgaon Graveyeards`
  instead of `Thakurgaon`). These were normalized to the boundary file's
  spelling so every point filters/highlights correctly — full mapping is in
  `DISTRICT_NAME_FIXES` in the conversion script if you want to audit or
  amend it.
- **`DhakaDistrict` and `DhakaMetropoliton` were merged into `Dhaka`** —
  the boundary file only has one Dhaka polygon (no separate metro
  boundary), so both source labels now map to it. If you actually need
  Dhaka District and Dhaka Metropolitan tracked as separate regions, you'd
  need a metro-area boundary polygon added to `districts.geojson` yourself;
  right now they're combined (26 points total under "Dhaka").
- **55 of 64 districts have at least one graveyard point** (up from 50 in
  the previous 858-point dataset — the merge added coverage in a few new
  districts); the remaining 9 will show "0" in the directory and won't
  appear in the top-12 chart. This is expected, not a data-loss bug.
- **Reprojection verified numerically**, not just by trusting the `.prj`:
  the converted points fall inside Bangladesh's known lon/lat bounds
  (88.11°–92.41°E, 21.96°–26.47°N), and a spot-checked point landed inside
  its own stated district. BUTM2010 was confirmed from your `.prj` as
  `+proj=tmerc +lat_0=0 +lon_0=90 +k=0.9996 +x_0=500000 +y_0=0 +ellps=WGS84`
  (no datum shift needed — it's WGS84-based, not the older Gulshan 303 TM).
- **`districts.geojson` is ~9 MB** (Bangladesh's riverine/coastal borders are
  vertex-dense; coordinates are already rounded to 5 decimal places, ~1 m
  precision, to keep this down from the shapefile's full precision). It'll
  load fine locally/on Netlify/GitHub Pages but is the one file worth
  simplifying further (e.g. with `mapshaper -simplify 10%`) if you want a
  snappier first load — see §6.

---

## 1. Folder structure

```
webgis-portal/
├── index.html          ← page shell (header, sidebar, map, modal, footer)
├── css/
│   └── style.css        ← design tokens, layout, dark mode, responsive, print
├── js/
│   └── app.js            ← map init, layers, filtering, chart, stats, CSV export
├── data/
│   ├── districts.geojson  ← you generate this (see §2)
│   └── graveyards.geojson ← you generate this (see §2)
└── README.md
```

Open `index.html` with a local server (see §4) — the app will not run by
double-clicking the file, because browsers block `fetch()` of local files
under the `file://` protocol.

---

## 2. Converting your shapefiles to GeoJSON

You need **GDAL** installed (`ogr2ogr` command). Easiest ways to get it:
- **QGIS** ships GDAL — open the "OSGeo4W Shell" (Windows) or run from the
  QGIS Python console.
- Or install standalone: `conda install -c conda-forge gdal` or
  `winget install OSGeo.GDAL`.

### 2a. District boundaries (already WGS84 — no reprojection needed)

```bash
ogr2ogr -f GeoJSON -t_srs EPSG:4326 ^
  "data/districts.geojson" ^
  "D:\GIS Data\bgd_admin_boundaries.shp\bgd_admin2.shp"
```
(Use `\` line-continuation instead of `^` on macOS/Linux.)

### 2b. Graveyard points — reproject BUTM2010 → WGS84 (EPSG:4326)

Your points are in **BUTM2010** (Bangladesh Transverse Mercator 2010, on the
WGS84 ellipsoid — ESRI code `102954`, not to be confused with the older
Gulshan 303–based "Bangladesh Transverse Mercator", EPSG:9678). Reproject
explicitly rather than trusting the .prj file blindly:

```bash
ogr2ogr -f GeoJSON -s_srs "ESRI:102954" -t_srs EPSG:4326 ^
  "data/graveyards.geojson" ^
  "D:\GIS Data\Army mass grave\District Graveyards.shp"
```

If your GDAL/PROJ version doesn't recognize `ESRI:102954`, supply the
projection manually as a proj4 string instead of `-s_srs "ESRI:102954"`:

```
-s_srs "+proj=tmerc +lat_0=0 +lon_0=90 +k=0.9996 +x_0=500000 +y_0=0 +ellps=WGS84 +units=m +no_defs"
```

**Verify the result before moving on:** open `graveyards.geojson` in a text
editor or QGIS and confirm coordinates look like `[90.xx, 23.xx]` (longitude
first, then latitude, both under 3 digits) — not six/seven-digit easting/
northing values. If they're still 6+ digit numbers, the reprojection did not
run.

### 2c. Field name check

`js/app.js` expects these exact property names (edit the `CONFIG.fields`
block at the top of the file if your fields differ):

| Layer | Expected field | Meaning |
|---|---|---|
| graveyards.geojson | `District` | must match `districts.geojson`'s `adm2_name` spelling |
| graveyards.geojson | `Thana_Upaz`, `Union_Pour`, `Village_Pa`, `Map_Sheet` | shown in the popup |
| districts.geojson | `adm2_name`, `adm1_name`, `adm2_pcode`, `area_sqkm` | district identity |

District names are matched by **exact string equality** between the two
files. If spellings differ (e.g. "Chittagong" vs "Chattogram"), the
filter/highlight/fly-to for that district will silently fail — run a quick
diff of unique `District` values against `adm2_name` values before deploying,
and normalize any mismatches in QGIS or a spreadsheet first.

### 2d. Place the files

Copy both outputs into `webgis-portal/data/`, named exactly:
- `data/districts.geojson`
- `data/graveyards.geojson`

---

## 3. Main logic, explained

**Basemaps** — `buildStyle()` in `app.js` constructs a minimal MapLibre style
(one raster source + layer) per basemap choice, so switching Light/Dark/
OSM/Satellite is a `map.setStyle()` call. Because `setStyle()` wipes
custom sources/layers, `addLayers()` is re-run on the `styledata` event
after every switch.

**Graveyard points** — the `graveyards` source renders every point
individually (no clustering) as amber circles with a hover-grow effect via
`feature-state`; clicking one opens the attribute popup.

**District filtering** — `setDistrictFilter()` rebuilds the GeoJSON
`FeatureCollection` to only the selected district's points and pushes it
with `source.setData()`. The district polygon layer gets a second outline layer
(`districts-selected-outline`) whose `filter` is updated to highlight just
that polygon, and `turf.bbox()` + `map.fitBounds()` flies the camera to it.
Clicking the same district again (from the list, chart, or map) clears the
filter — the chip's ✕ or the "Reset" link do the same.

**Stats & chart** — counts are pre-aggregated once into a `Map` keyed by
district name (`computeCounts()`). The sidebar cards animate via
`requestAnimationFrame` easing. The Chart.js panel shows the top 12
districts by count (labelled "Top 12 of N" so it's honest about not
showing all 64 in a small sidebar); clicking a bar calls the same
`setDistrictFilter()` used by the map/list, so all three stay in sync.

**CSV export** — re-uses the same filtered `FeatureCollection` the map is
currently showing, flattens it to rows (including decimal lat/lng pulled
from the point geometry), and triggers a client-side download — no server
needed.

**Print / Export map** — the toolbar button calls `window.print()`; the
print stylesheet (`@media print` block in `style.css`) hides the sidebar,
header actions, floating map controls and footer, and expands the map to
fill the page, so the browser's native "Save as PDF" gives a clean export.

---

## 4. Running locally

Any static file server works, e.g. from the `webgis-portal/` folder:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

or with Node: `npx serve .` — or just drag the folder into VS Code and use
the "Live Server" extension.

## 5. Deploying

Push the `webgis-portal/` folder to a GitHub repo and enable **GitHub
Pages** (Settings → Pages → deploy from branch), or drag-and-drop the
folder into **Netlify Drop** (app.netlify.com/drop). No build step needed.

---

## 6. Suggested future improvements

- **Vector tiles** for the district layer if you later add more attributes
  (population, casualty estimates, etc.) — keeps payload small at scale.
- **Temporal filter** if graveyard documentation dates become available
  (a year/date slider alongside the district filter).
- **Server-side geocoding validation pass** to catch any points that fall
  outside their stated district polygon (a simple `turf.booleanPointInPolygon`
  QA script — worth running once over all 901 points).
- **Choropleth mode** on the district layer (graduated fill by count) as an
  alternative to the individual-point view, toggled from the legend panel.
- **Shareable URL state** — encode the active district filter and basemap
  in the URL query string so a specific view can be linked or cited.
- **Accessible data table view** as a fallback for screen-reader users
  alongside the map (a plain HTML table of the currently filtered rows).
