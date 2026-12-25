# Industrial Camera Catalogue

A static, read-only website for finding and sizing industrial cameras (2D area scan,
line scan, smart cameras, 3D sensors, code readers) across many brands.
Plain HTML/CSS/JS, no backend. Only the owner edits data, on their PC, then publishes.

**Live site:** https://mansaf2022.github.io/Industrial-Camera-Catalogue/

**Status:** all 6 build steps done and published on GitHub Pages (deployed on every push to `main`).
6. Data: 2,449 current cameras from 41 brands (data/*.csv), researched from manufacturer pages and
   datasheets. Rows with an inferred or second-hand value have verify=true with the reason in notes.
   `pixel_um` is optional for smart cameras and code readers (many don't publish it); the calculator
   then skips only the lens estimate. Brand colours are shown in a contrast-adjusted version per theme
   (util.js `accentFor`), the published colour stays in brands.csv.

Step 5:
5. The build also writes a static page per camera (`public/camera/<id>.html`, with title,
   description, Open Graph tags and schema.org JSON-LD), `cameras.html` (all cameras),
   `404.html`, `robots.txt` and, once `site.url` is set, `sitemap.xml` and canonical URLs.
   Link-preview image: `public/og-image.png`, rendered from `scripts/og-image.html` with
   `powershell -File scripts/og-image.ps1`.

### Publishing to GitHub Pages (set up)
Repo: https://github.com/mansaf2022/Industrial-Camera-Catalogue (Pages source: **GitHub Actions**;
`site.url` and `site.issues_url` are set in `settings.json`).
To publish a data change: edit `data/*.csv`, run `npm run build` and `npm test`, then commit and push to `main`.
Every push to `main` runs `.github/workflows/deploy.yml`: build + validate + tests, then deploy.
   Any data error or failing test stops the deploy, so the live site keeps the last good version.

Step 4:
4. Compare tray (up to 4, localStorage, shareable `#/compare?ids=…`), one-page print view,
   About page (`about.html`). (The public CSV download was removed; the source CSVs stay in `data/`.)

Earlier steps:
1. Data format, build and validation, 10 sample cameras.
2. Finder: category tabs, filters, sortable/searchable table, brand accents, light/dark, mobile drawer.
3. Calculations (`public/js/calc.js`, unit tested), requirements wizard, camera pages with live SVG diagrams.

## Commands (no dependencies, Node 18+ and Python 3)
```
npm run build      # validate data and write public/data/
npm test           # calculation unit tests
npm run serve      # http://127.0.0.1:8765
```

## Calculations
All formulas are in `public/js/calc.js` and depend on the camera **category**, never the brand.
Thresholds (pixels per feature, PPM, reads per pass, blur, lens list, wizard defaults) are in
`settings.json`; the build copies it to `public/data/settings.json`.

| Application | Checks |
|---|---|
| 2D inspection | smallest feature = object pixel × px per feature; motion blur if speed and exposure given; rolling-shutter caution when moving |
| Code reading | pixels per module (2D ≥ 2, good ≥ 3) or per narrow bar (1D ≥ 1.5, good ≥ 2); reads per pass = (FOV along travel − code length) ÷ speed × fps ≥ 3 |
| Line scan | smallest feature; line rate = speed ÷ object pixel ≤ camera max |
| 3D | part inside working range; part fits FOV at its top; worst XY and Z at its bottom (linear between near and far); profiler scan rate = speed ÷ profile spacing ≤ full-range rate; snapshot cameras need a still part |

Status per camera: **Meets** (all pass), **Meets, with a caution** (a warning such as rolling
shutter), **Can't tell** (a needed spec isn't published), **Doesn't meet** (any check fails).
Focal length uses `f ≈ sensor width × WD ÷ FOV` and is labelled approximate.

## Questionnaire ("Find a camera")
- `public/js/find/questions.js`: steps, questions, and which industry or task makes a question matter.
- `public/js/find/engine.js`: the selection rules (pure functions, tested in `tests/find.test.mjs`). Sizing comes from `calc.js`.
- `public/js/ui/find.js`: the pages.
- Only a miss or a wrong camera type removes a camera. A missing value shows as "ask the maker".
- Two facts are read from text because the data has no column for them: the IP rating (from `notes`) and special
  sensors such as SWIR, UV and polarisation (from the model, sensor and `notes`). Keep those phrases when editing.

## Routes
- `#/finder?cat=…&b=…&q=…&s=…` – browse and filter
- `#/find/<step>?…`, `#/find/result?…` – questionnaire ("Find a camera") and its shortlist, answers in the link
- `#/wizard?app=2d|code|line|3d&…` – requirement in, ranked cameras out
- `#/camera/<id>?app=…&…` – one camera with live calculation

The requirement is kept in the URL (shareable) and in sessionStorage (carried between pages).

## Finder URL state
Filters live in the URL hash so links can be shared, e.g.
`#/finder?cat=area&b=basler,cognex&q=imx&s=fps.desc`
(`cat` category, `b` brand ids, `q` search, `s` sort column + `asc`/`desc`).
Sliders and checkboxes are not stored in the link.

## Folders
| Path | What |
|---|---|
| `data/` | **Source of truth.** `brands.csv` + one `<brand>.csv` per brand. Files starting with `_` are ignored (`_template.csv`). |
| `schema.json` | Field definitions and rules for one camera row. |
| `scripts/validate.mjs` | Checks the CSVs. `node scripts/validate.mjs` |
| `scripts/build.mjs` | Validates, then writes `public/data/*.json` and the static pages. `node scripts/build.mjs` |
| `public/` | The only folder that gets published. `public/data/` is generated: don't hand-edit it. |

## Adding or fixing a camera
1. Open `data/<brand>.csv` (copy `data/_template.csv` for a new brand, and add the brand to `brands.csv`).
2. One row per camera. Leave a cell empty if it doesn't apply or isn't published.
3. Run `node scripts/build.mjs`. It stops with a clear message if something is wrong.

### Column rules
- **Units are in the column name** (`_mm`, `_um`, `_px`, `_khz`). Numbers only, no units in cells.
- **Lists use `|`**: `mono|color`, `USB 3.0|GigE`, `13|17`.
- `id`: lowercase slug starting with the brand id, never changed once published (`basler-a2a1920-160umbas`).
- `category`: `area` | `line` | `smart` | `3d-profiler` | `3d-area` | `code-reader`.
- `status`: `current` | `legacy`. `shutter`: `global` | `rolling`.
- `fps_max`: full-resolution max, mono if both exist (put the colour value in `notes`).
- `line_rate_khz`: line scan max line rate; for 3D profilers the **full-range** scan rate.
- 3D: `clearance_mm` = sensor to top of range (3D area: near working distance), `range_mm` = depth of range.
  `fov_near_mm`/`fov_far_mm`: profiler `width`; 3D area `width|length`.
  `res_x_um`, `res_z_um`: `near|far` or one constant value. `z_repeat_um`: repeatability / point precision as published.
- `source_url` (required): the datasheet/manual the numbers came from. `checked`: date you checked it (`YYYY-MM-DD`).
- `verify`: `true` if any value is inferred, scaled, or second-hand. Explain in `notes`.

Required by category: area/smart/code-reader need `res_h_px`, `res_v_px`, `pixel_um`;
line needs `res_h_px`, `pixel_um`, `line_rate_khz`; 3D needs `clearance_mm`, `range_mm`,
`fov_near_mm`, `fov_far_mm`; code readers also need `symbologies`.

### What the build checks
- **Fails on:** schema errors, unknown columns, duplicate ids, missing `source_url`, brand not in
  `brands.csv`, row in the wrong brand file, id not starting with the brand.
- **Warns on:** `pixel_um` outside 1–30, far FOV smaller than near, implausible fps or line rate,
  area camera with no fps, `checked` older than 18 months or in the future.
- Prints a coverage table: rows per brand and category, % marked verify, oldest checked date.

## Run locally
```
node scripts/build.mjs
python -m http.server 8765 --bind 127.0.0.1 --directory public
```

## Licence
Data, website and code: [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) (see `LICENSE`).
Non-commercial use with credit is allowed; commercial use needs written permission.

## Notes
- Brand colours in `brands.csv` are **provisional** until each is checked against the brand's site.
  Each brand has its own colour so chips and table borders can be told apart.
- Pending brands (no data yet): Teledyne e2v, Mikrotron, Photonfocus. Their `brands.csv` rows are kept
  locally in `notes/pending-brands.csv`; add the row back together with the brand's CSV.
- No logos are used, only brand names and colours. Data is collected by hand, not scraped.
