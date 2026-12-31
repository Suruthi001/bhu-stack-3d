# Bhu-Stack 3D: 3D ULPIN and Vertical Property Mapping

A browser prototype of a volumetric cadastre. No server or build step.

## Features
- 3D registry of apartments, parking, air rights, utilities, metro and elevated corridors
- 3D ULPIN: `<14-char parcel ID>-<type>-<level>-<serial>-<check>`
- Point cloud pipeline: terrain filter, building extraction, floor segmentation, unit split
- Topology validation: volume overlap, encroachment, bad geometry, duplicate IDs
- GeoJSON parcel import; GeoJSON and CityJSON 2.0 export

## Run locally
    npm start      # then open http://localhost:8000
    npm test       # Node 20 or newer

Opening `index.html` directly from disk will not work; browsers block modules over `file://`.

## Publish on GitHub Pages
1. Create a repository and push these files to the `main` branch, including the hidden `.github` folder.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. In the **Actions** tab, run the workflow (or push again). The site appears at `https://<user>.github.io/<repo>/`.

## Limits
- IDs are a proposed extension. Parcel IDs generated here are placeholders, not official ULPINs.
- Extraction is rule based, **not a trained AI/ML model**. Footprints are convex hulls.
- Drone imagery, floor plan, DEM/DSM file and GNSS/CORS ingestion are not implemented.
- Data lives in browser memory and is lost on reload; export to keep it.
- Sample data and owners are fictional.

Three.js (MIT) is bundled in `vendor/`; see `vendor/THREE-LICENSE`.
