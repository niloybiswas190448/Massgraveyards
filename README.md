# Mass Graveyards of the 1971 Liberation War — WebGIS

An interactive web map of **924 mass graveyard sites** from the 1971 Liberation War of Bangladesh, with every location traceable to its source.

**Live map:** https://niloybiswas190448.github.io/Massgraveyards/

## Data

| File | Contents |
|---|---|
| `data/graveyards.geojson` | 924 sites (point) with district, upazila/thana, union/pourashava, village/para and atlas map sheet |
| `data/districts.geojson` | District boundaries used for the map and for the inside-Bangladesh check |
| `data/added_from_atlas.csv` | 86 sites added from the atlas, with grid reference, atlas page and how each was located |
| `data/location_corrections.csv` | 51 corrected locations: old and new coordinates, distance moved and the evidence for each move |

**Source:** Bangladesh Army, *Atlas of Bangladesh Liberation War 1971*. Atlas grid references are in India Zone IIb (Kalianpur 1880, EPSG:24382).

## Method

- Sites missing from the original dataset were added from the atlas tables, converting grid references from EPSG:24382 to WGS 84; where a printed grid reference fell outside its district, the site was digitised from the atlas district map instead.
- Sites more than 5 km from their atlas grid position were checked against the atlas table, the graveyard symbol on the georeferenced atlas district map and OpenStreetMap upazila boundaries. Only confident corrections were applied; each is logged with its evidence.
- Sites falling outside the national boundary are not kept.

## Run locally

It is a static site (MapLibre GL JS, Chart.js, Turf.js). Serve the folder with any web server, for example:

```bash
python -m http.server 8000
# open http://localhost:8000
```

## License and citation

Code: [MIT](LICENSE). Data (`data/`): [CC BY 4.0](data/LICENSE-DATA) — please credit:

> Biswas, N. (2026). *Mass Graveyards of the 1971 Liberation War — WebGIS* [Data set and web map]. https://github.com/niloybiswas190448/Massgraveyards

Basemaps © OpenStreetMap contributors and © Esri.
