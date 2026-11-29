# Astro Session Manager

Desktop application for managing astrophotography imaging sessions and master calibration libraries. Built with Tauri (Rust backend + React frontend).

## Agent Rules

- **Commit locally, never push.** Making git commits is fine. The user reviews every commit locally and pushes it themselves — never push, tag, or open a PR unless explicitly asked.
- **One commit per feature.** Intermediate commits while implementing are fine, but when the implementation is finished, squash all of that feature's commits into a single commit (`git reset --soft <last commit before your work>` followed by one new commit) so the user reviews and pushes one commit. Separate concerns stay separate commits.
- **Do not create git branches or worktrees** on your own. Work on whatever branch is currently checked out.
- **Never use destructive git operations** (`reset --hard`, `push --force`, `branch -D`, `stash drop`, etc.) without an explicit request for that exact operation. The only sanctioned exception is `git reset --soft` over your own unpushed commits for the squash above.
- **Do not add compatibility shims or dead code** "for later removal." If a refactor leaves the tree temporarily broken mid-task, keep going to finish it — don't patch around partial state with stubs.

## Tech Stack

**Frontend:** React 19.2, TypeScript 6.0 (typescript-eslint does not support 7.x yet), Vite 8 (rolldown), Zustand 5 (state), React Router DOM 7 (hash routing), Lucide React 1.x (icons), `d3-celestial` (SkyMap), `leaflet` (Weather map), `astronomy-engine` (Planner ephemerides), React Compiler via `@rolldown/plugin-babel` + `babel-plugin-react-compiler` (`reactCompilerPreset` in `vite.config.ts`), custom CSS with CSS variables (dark/light themes via `data-theme` attribute).

**Backend:** Tauri 2.12 (pinned `~2.12` with `@tauri-apps/api`/`cli` at `~2.12` — Tauri 2.13 moved to gtk 0.19 while `tauri-plugin-dialog` 2.8's `rfd` still links gtk 0.18, so the two cannot resolve together; lift the pins once the dialog plugin follows), Rust edition 2021 (MSRV 1.90.0 — informational, tracks the highest dep requirement; CI builds on stable). Key crates:
- `rustafits` 1.10 (`default-features = false`: the default `cli` feature only adds clap/indicatif for its binary) — FITS/XISF reading, preview pipeline, star analysis and JPEG encoding (`encode_jpeg`, pure-Rust libjpeg-turbo — no cmake/nasm needed). Imported as `astroimage` — this is the crate's `[lib] name`, not a separate dep. `image` is only a dev-dependency (JPEG decoding in tests).
- `lru` 0.19 — bounded preview cache
- `rawler` 0.8 + `nom-exif` 3 — DSLR raw decoding (CR2/CR3/ARW) and EXIF
- `tokio` 1 (sync + time features), `rayon` 1 — async + parallel
- `walkdir`, `regex`, `chrono`, `base64`, `trash`
- `serde` / `serde_json`
- `tauri-plugin-log`, `tauri-plugin-dialog`, `tauri-plugin-opener`

**Build:** Vite dev server on port 5173, ESLint 10 flat config, TypeScript strict mode, React compiler enabled.

**CI/CD:** GitHub Actions — auto-tag + cross-platform release builds (macOS ARM64/Intel, Windows NSIS, Linux DEB/AppImage).

## Project Structure

```
src/                          # Frontend (React + TypeScript)
  routes/                     # Dashboard, ProjectView, FitsDetailView,
                              # MastersLibrary, Settings, SkyMap, Weather,
                              # Converter, Planner, PlannerDetail
  components/layout/          # AppShell, TopBar (+ TopBarSlot), Sidebar, StatusBar, OperationsPopover
  components/astroweather/    # WeatherForecast, SeasonalDaylightChart,
                              # LightPollutionMap, HorizonEditor, SatelliteCheck
  components/skymap/          # ClassicSkyView, PlannerSkyView,
                              # PlannerTimeToolbar, PlannerTargetPanel,
                              # SkyObjectCard (click-to-select card)
  components/export/          # WbppExportDialog, ExportTree, ExportSettingsPanel
  components/import/          # AsiairImportDialog
  components/calculators/     # BortleCalculator, FilterCalculator (+ FilterCharts, FilterExplainer),
                              # SubExposureCalculator (+ CameraPicker, SubExposureChart)
  components/ui/              # Checkbox (tri-state wrapper over the global style)
  store/appStore.ts           # Zustand store (scan state, analysis, queues,
                              # import batch + scan/analysis progress,
                              # previewQueue slice mirrored from backend)
  context/ThemeContext.tsx    # Theme provider
  types/                      # TypeScript interfaces
  hooks/                      # Custom hooks (useProjects, useImportQueue, useMinorBodies, etc.)
  lib/                        # Utilities (constants, formatters, previewQueue listener, hips,
                              # orbits, mpc, movingTargets, skyHit, subExposure, cameraCatalog,
                              # userCameras, subAnalysis, nightDate)
  styles/                     # Global CSS + variables

src-tauri/src/                # Backend (Rust)
  commands.rs                 # Tauri command handlers (~30 commands)
  scanner.rs                  # Directory scanning (Project → Filter → Session → Lights/Flats)
  analyzer.rs                 # Sub-frame analysis (FWHM, stars, eccentricity, verdict) via rustafits star_measure
  fits_parser.rs              # FITS header parsing with keyword aliases
  fits_writer.rs              # FITS file writing (used by DSLR converter)
  xisf_parser.rs              # XISF format parsing
  fits_preview.rs             # FITS → JPEG preview generation + bounded LRU cache
  preview_queue.rs            # Persistent priority queue + worker loop for previews
  masters.rs                  # Master frames library (darks/biases/flats matching)
  dslr_parser.rs              # DSLR raw (.cr2/.cr3/.arw) header + EXIF parsing
  converter.rs                # DSLR raw → FITS conversion command
  wbpp_export.rs              # WBPP export: preflight links + fresh-folder placement
  import_source.rs            # Import-source scan (ASIAIR share / USB): lights + flats with headers
  settings.rs                 # Persistent key-value settings
  minor_bodies.rs             # Storage of downloaded MPC comet/asteroid files
  cache.rs                    # Filesystem-based header cache
  cancellation.rs             # Global atomic cancel flags (scan/analyze/import/convert)
  types.rs                    # Shared Rust types (crossed the IPC boundary)
  lib.rs                      # Tauri builder, plugin registration, background sweeper
  main.rs                     # Entry point
```

## Build & Run

```sh
yarn              # install frontend deps
yarn tauri dev    # dev mode (Vite + Rust)
yarn tauri build  # production build
cargo test --lib  # Rust unit tests (from src-tauri/)
yarn tsc -b       # frontend typecheck (root tsconfig.json is references-only;
                  # `tsc --noEmit` against it silently checks 0 files — always use -b)
yarn lint         # frontend lint
yarn test:web     # frontend unit tests (node:test via tsx)
yarn sync:filtercalc  # regenerate docs/filtercalc/js from src/lib/fbsc*.ts
yarn generate:cameras # regenerate public/catalogs/cameras.json from astrodes.com
yarn sync:subcalc     # regenerate docs/subcalc/js (+ cameras.json) from src/lib
```

## Versioning

- The app version lives **only** in `package.json` — `tauri.conf.json` points at
  it, and `src-tauri/Cargo.toml`'s `version` is unused. Never edit those two.
- When finishing a user-visible change, bump `package.json`: **minor** for new
  features or behavior changes, **patch** for bug fixes. Skip the bump for
  refactors, docs, or CI-only changes.
- On push to `main`, CI reads the version, and if tag `v<version>` doesn't exist
  yet, creates it and builds a cross-platform release — so a merged bump ships.

## Key Patterns

- Frontend calls Rust via Tauri IPC commands (defined in `commands.rs`, registered in `lib.rs`). Tauri runs a non-`async` command on the main thread, so any command doing file I/O is `async` and wraps its work in `blocking(...)` (`commands.rs`); the cache file is guarded by a mutex in `cache.rs` because saves are read-merge-write.
- Code splitting: every route except the Dashboard is `React.lazy` in `App.tsx` (one `<Suspense>` around the `<Outlet>` in `AppShell`), and the Dashboard lazy-loads the ASIAIR import dialog. Keep what the store imports light — `src/lib/nightDate.ts` is import-free on purpose, because `appStore` → `sharedFlats` reaches it and anything it pulled in (ephemeris, the 74 kB timezone table) would land in the start-up chunk.
- Long operations emit progress events via Tauri window events; the preview queue emits state snapshots (`preview:queue_state`) while holding its mutex so events are ordered.
- FITS parsing handles keyword aliases for N.I.N.A., ASIAIR, SGPro, SharpCap.
- Page headers: pages have no in-page title row. The TopBar's last
  breadcrumb is the page title (`buildBreadcrumbs` in `TopBar.tsx` must
  cover every route), and a page's header controls go in
  `<TopBarActions>` (`components/layout/TopBarSlot.tsx`), which portals
  them into the TopBar. Group them in `.topbar-group`; wrap button text in
  `.btn-label` (hidden on a narrow TopBar, so give the button a `title`).
- Status bar: `src/lib/operations.ts` (pure, unit-tested) turns the import
  queue, scan and analysis progress into one `Operation[]` list; the bar shows
  only the first (running import > scan > analysis > first queued) with one
  progress bar plus `op N/M · K queued · +N running`, and clicking it opens
  `OperationsPopover` with stop (running) / skip (queued) / Cancel all.
  `importBatch` counts jobs since the queue was last empty. Scan/analysis
  progress lives in the store (`useOperationProgress`); `setScanProgress` is
  ignored unless `isScanning`, because the post-import `scan_single_project`
  emits `scan:progress` too.
- Checkboxes and tables: every `input[type=checkbox]` is styled app-wide by
  one `:where()` rule in `global.css` (soft tile, `--check-size` 22 px, 18 px in
  compact toolbars via `.check-compact` or a scoped override; tokens
  `--check-bg/-mark/-halo` per theme). `components/ui/Checkbox.tsx` only adds
  the `indeterminate` DOM property for group select-all; `groupCheckState`
  (`src/lib/groupCheck.ts`) gives all/some/none. The ASIAIR import and the WBPP
  export tree render as a `.data-grid` table (sticky headers, cell borders,
  shaded `.data-grid-group` rows per night / filter).
- Preview generation (`fits_preview.rs`): rustafits `ImageConverter::read_raw` → `process_data` → `encode_jpeg` (max 1920×1080, quality 90). For FITS the metadata's `flip_vertical` is cleared before processing so previews stay in raw pixel space (rustafits ≥ 1.0 would flip files without `ROWORDER` bottom-up) and line up with the star overlay from `analyzer.rs`, which never flips; XISF is left as rustafits reads it. A unit test pins this. Results are cached by file path in a bounded LRU (default 500 MB, 30 min TTL, runtime-adjustable concurrency). rustafits' full-resolution VNG debayer is deliberately not used here — previews are downscaled anyway and the super-pixel path inside `process_data` is the cheaper fit.
- Preview/star-analysis prefetch uses a persistent global queue (`preview_queue.rs`): navigating frames calls `enqueue_prefetch_window`, which replaces pending work with the selected frame ±3 (preview job per path, plus star-detail job when heatmap/tilt overlays are on). Direct `get_fits_preview` / `analyze_stars_detail` commands hold a foreground guard that pauses new queue admissions so the visible frame renders first; per-path single-flight (`single_flight.rs`) prevents duplicate concurrent generation.
- Sub analysis: `analyzer.rs` measures a frame with rustafits'
  `star_measure::analysis_mode` at its defaults (`read_raw_frame` →
  `measure_raw_frame` → `FrameSummary`: 6 σ matched filter, Moffat β = 4, the
  brightest 500 good stars; a Bayer mosaic on its green sites). A batch runs two
  files at a time on one shared pool (a measurement is parallel inside and
  memory-heavy) and also fills the stars-detail cache. Star positions are in file
  row order, the pixel space of the preview. A frame judged trailed, defocused
  or without stars carries a `verdict` and zero medians — `frameMetrics` /
  `meanMetrics` (`src/lib/subAnalysis.ts`, pure, unit-tested) keep those out of
  averages and charts, and a WBPP quality cutoff removes them. Every result
  carries `version` (`ANALYSIS_VERSION`, in `analyzer.rs` and `subAnalysis.ts`;
  a web test keeps the two equal and a Rust test pins rustafits'
  `MEASURE_VERSION` as the reminder to bump). The store splits what it is given:
  `subAnalysis` holds current-version results only, `outdatedSubAnalysis` the
  rest — never shown, kept in the cache file so ProjectView can say "N subs need
  reanalysis" and count them as pending for Analyze Subs.
- Masters matching: by exposure (±0.5 s), temperature (configurable tolerance), resolution. Darkflats (`masterDarkFlat_*`, checked before the `masterDark` prefix) match the session's first raw flat the same way, except the temperature may match either the flat's or the lights' (flats often run warmer before the cooler settles) — the scan reads that flat's header alongside the first light; a library cached without `darkFlats` is ignored until the next masters scan.
- Shared flats: a session with no flats of its own borrows another session's
  set when both resolve to the same observing night (`nightDateFor`, earliest
  `DATE-OBS` − 12 h) and the same optical train — `INSTRUME` and
  resolution required and exact, `FILTER` exact with a missing one counting
  as its own value (OSC cameras without a filter wheel write none), binning / `FOCALLEN` / `FOCRATIO` compared
  when both sides report them (2 % tolerance). `FILTER` comes from the header
  only, never the folder name, so mosaic panels pair. `src/lib/sharedFlats.ts`
  is pure and unit-tested; `applySharedFlats` runs over *all* projects
  whenever the store's project list changes, since the index is global. The
  session view shows "Flats (shared)" instead of "No flats"; the WBPP export
  offers them as the `sharedFlat` kind, off by default, placed in the
  borrowing night's `Flats/NIGHT_<date>/FILTER_<f>/`. `buildPlan` dedupes per
  destination folder so one set can serve several nights.
- New Night (ProjectView) asks which subfolders to create (`lights` / `flats` /
  `darks` / `biases`, default `lights`) and remembers the last choice in the
  `newNightSubfolders` setting; `create_session` takes an explicit list.
- Supported formats: FITS (`.fits`, `.fit`, `.fts`), XISF (`.xisf`), DSLR RAW (`.cr2`, `.cr3`, `.arw`).
- Error handling: `Result<T, String>` across the IPC boundary — Rust errors become plain strings for the frontend.
- Async: `tauri::async_runtime::spawn_blocking` for CPU-intensive work; `tokio::spawn` for I/O-bound or long-running tasks (e.g. preview worker, background cache sweeper).
- Cancellation: `cancellation::request_cancel("scan" | "analyze" | "import" | "convert")` — global atomic booleans polled by cooperating jobs.
- Custom horizon: the observing site's skyline is stored as an azimuth/altitude
  profile (`src/lib/horizon.ts`), imported from and exported to N.I.N.A.'s
  `.hrz` format, and applied to the Planner's altitude charts (terrain fill),
  list flags, and the Sky Map planner mode's ground. Persisted via the
  `horizonProfile` setting.
- Planner search: two bundled, committed catalogs — `public/catalogs/dso.json`
  (OpenNGC) and `public/catalogs/stars.json` (HYG v4.1: every star with a
  HIP/HD/HR number, ~118k rows, ~6 MB), both CC BY-SA 4.0 and regenerated by
  `scripts/generate-*-catalog.mjs` (network only at generation time).
  `src/lib/catalogSearch.ts` and `src/lib/starSearch.ts` are pure and
  unit-tested; `objectSearch.ts` merges them into one ranked list;
  `plannerTargets.ts` is the single place that builds a `PlannerTarget` from
  a hit or from typed RA/Dec (`coords.ts`). Target ids are designations
  (`NGC 7000`, `HD 172167`, else `HIP n`) or `custom-<ms>` for coordinates;
  names are user-editable in the Planner list (`updatePlannerTarget`).
  `ObjectSearch` also finds planets, the Moon, and (once downloaded) comets
  and asteroids by designation or name.
- Moving targets: a `PlannerTarget` with `mover` (`{kind:'planet', body}` or
  `{kind:'comet'|'asteroid', elements}`) moves against the stars; its stored `ra`/`dec`
  are only a snapshot. **Every consumer must call `targetPosition(t, date)`
  (`src/lib/movingTargets.ts`)** — never read a target's `ra`/`dec` directly
  (charts, trajectories, list flags, sky map, detail view all do). Planets and
  the Moon use geocentric `astronomy-engine` vectors (aberration on, no
  topocentric parallax — up to ~1° for the Moon). Likewise the displayed
  magnitude comes from `targetMagnitude(t, date)` (same file), not `t.mag`,
  which is only the value at add time.
- MPC minor bodies: comets (`Soft00Cmt.txt`) and asteroids (bright-asteroid
  file) are fetched by the **webview, on user request only** (Settings
  "Comets and asteroids" card, `useMinorBodies`); Rust (`minor_bodies.rs`)
  just stores the raw text under `<app_data_dir>/minor-bodies/`. `mpc.ts`
  parses the fixed-width lines; `orbits.ts` propagates osculating elements
  with plain two-body Kepler motion (no perturbations, no light-time), so
  positions drift as elements age (arcminutes within ~1-2 years of epoch,
  worse near Jupiter/Earth). Downloading refreshes the stored elements of
  existing minor-body targets.
- Sky Map modes: the SkyMap route hosts two exclusive views — the classic
  equatorial map and a Stellarium-like Planner mode (`skymapMode` setting)
  with a ground-fixed alt-az view (`src/lib/altAzView.ts`), a simulated
  clock (`useSimTime`), Sun/Moon + sky-brightness overlays, and Planner
  targets with night trajectories (`src/lib/trajectory.ts`). PlannerDetail
  deep-links into it via `/skymap?target=<id>`. Both views detach
  d3-celestial's own drag/wheel (it fights the pinned roll) and take mouse
  input through `src/lib/skyPointer.ts`; a drag re-centres with
  `grabbedCentre` (`src/lib/skyPan.ts`) so the grabbed point stays under the
  cursor with the view level — the Planner feeds it negated azimuths, since
  azimuth grows to the right on screen where RA grows to the left.
  Planner-mode additions: a HiPS survey overlay (`plannerHips` setting),
  planets + Moon (`plannerPlanets`) and asteroids <= mag 12 + comets <= mag 15
  (`plannerMinorBodies`) as toggles in `PlannerLayerRail`, an icon column
  floating in the render window (with the grids and Flat horizon); an `ObjectSearch` box that adds/selects
  targets; click-to-select — `skyPointer` reports a click (not a drag) and
  `skyHit.ts` (pure, unit-tested) picks the nearest object for
  `SkyObjectCard`; an editable simulated time (`PlannerTimeToolbar`) plus a
  Tonight button (`tonightStart`). The sky starts directly under the TopBar
  border (no gap).
- Settings `extra`: `AppSettings` has a `#[serde(flatten)] extra` map, so
  frontend-only setting keys (e.g. `plannerHips`) persist through
  `set_setting` without needing a Rust field.
- Weather forecast: Open-Meteo with `models=chmi_aladin_seamless,ecmwf_ifs025,icon_eu`.
  The four cloud rows show an accuracy-weighted blend (ALADIN 0.32 / ECMWF 0.44 /
  ICON-EU 0.24, per-hour renormalization over non-null models — weights from the
  2026-08-08 audit, see the `weather-model-audit` skill); all other variables come
  from ALADIN. Cloud cells open a per-model breakdown popover; a collapsible
  "Satellite check" card (EUMETSAT `msg_fes:ir108` WMS + current-hour model values)
  sits above the table. The logic is duplicated in `src/lib/weather.ts` (app) and
  `docs/astroweather/js/weather.js` (gh-pages); every weather change goes in both
  files, and `tests/web/weather.test.mjs` covers the gh-pages module.
- Filter bandpass calculator: `src/lib/fbsc.ts` (pure, unit-tested) follows
  Baader's "Narrowband Filters on Astronomical Telescopes": the tilt shift
  λ·√(1 − (sin θ / n_eff)²) summed over 120 area-weighted aperture rings from
  the obstruction to the edge, with a flat-top Gaussian band. Only the focal
  ratio and the obstruction as a share of the diameter enter the math, so the
  UI switches between aperture + focal length and a plain focal ratio.
  `src/lib/fbscCharts.ts` builds the three pictures as pixel-space models. The
  website copy (`docs/filtercalc/`) runs the same two modules, transpiled by
  `yarn sync:filtercalc` into `docs/filtercalc/js/` (a test fails when they are
  stale); only the page around them (`js/app.js`, `styles.css`) is written
  twice, so UI text and layout changes go in both.
- Sub-exposure calculator: `src/lib/subExposure.ts` (pure, unit-tested) is
  Robin Glover's method, `t = C·RN_eff² / (sky + dark)` — `C` from the
  accepted extra noise (2/5/10 %), `RN_eff` adding the ADC's quantisation
  noise, sky rate from SQM, pixel size, focal ratio, QE, mono/colour and the
  filter's share of the background, dark current doubling with sensor
  temperature. The sky-flux constant `SKY_FLUX_K = 1.0e9` is derived from a
  300 nm visual-band photon flux and pixel geometry, then checked (not
  fitted) against Robin Glover's own published sky-rate estimate for a
  comparable rig (SharpCap forum, 2022) — within 2%; results still run
  several to ten times shorter than AstroSubCalc's own calculator for
  broadband skies. The camera database
  (`public/catalogs/cameras.json`, generated by
  `scripts/generate-camera-catalog.mjs`) comes from AstroSubCalc
  (astrodes.com), used with the author's permission for the data and the
  idea, not its code; `src/lib/cameraCatalog.ts` groups its per-gain-mode
  rows into one entry per camera model and matches a FITS `INSTRUME` value
  tolerantly (vendor prefix, case, punctuation ignored; longest match wins),
  falling back to the model token for unlisted variants (`ASI2600MC Duo` →
  `ASI2600MC Pro`) unless the candidates disagree on mono/colour.
  `src/lib/userCameras.ts` aggregates the scanned library's own cameras (by
  `INSTRUME`, latest session's `GAIN`/`CCD-TEMP`/`FOCRATIO`/`FOCALLEN`/
  `FILTER`/`XPIXSZ`) so the calculator offers and pre-fills from a camera
  the user actually shoots with first. State (selected camera/mode, sensor
  overrides per camera, conditions, compare list) persists in the
  frontend-only `subExposureCalc` setting. The website copy (`docs/subcalc/`)
  runs the same `bortle`, `cameraCatalog`, `subExposure`, `subExposureChart`
  and `userCameras` modules, transpiled by `yarn sync:subcalc` together with
  a copy of `cameras.json` (a test fails when they are stale); only
  `js/app.js` and `styles.css` are written twice, so UI text and layout
  changes go in both. Every calculator has such a page — see the
  `adding-a-feature` skill.
- WBPP export: `src/lib/wbppExport.ts` (pure, unit-tested) turns a project into
  a Filter → Night → frame tree (per-frame DATE-OBS, Moon separation via
  `ephemeris.ts`, FWHM/ecc from `subAnalysis`) and a plan of `{src, relDst}` in
  WBPP keyword folders (`Lights/NIGHT_<date>/FILTER_<f>/`, `Flats/…`, `Darks/`
  (also the matched master darkflat, for nights exporting raw flats), `Bias/`;
  master bias is off by default). `wbpp_export.rs` creates a fresh folder outside the root and places
  each file by symlink → hard link → copy (`create_new`). It never overwrites,
  and never moves, renames or deletes a source. Master matching lives in
  `src/lib/calibration.ts`.
- ASIAIR import: the Dashboard's "Import from ASIAIR" reads a folder path
  (`importSourcePath` setting — a mounted SMB share, USB stick or SD card;
  no network code). `import_source.rs` lists lights/flats with headers
  (dot-files skipped — macOS AppleDouble). `src/lib/asiairImport.ts` (pure,
  unit-tested) drops subs already in the library (filename + size), groups
  the rest by night / FILTER / exposure / temperature (optional) / 0.5° /
  rig, proposes a project folder per group from each folder's latest
  first-light header (within 1°, then exposure, then FILTER), names it
  `Night <max+1>`, and sends each night's flats to one chosen session so
  the others borrow them via shared flats. A new session gets `flats/` only
  when this import copies flats into it. Groups matching no project are
  only counted. `copy_to_directory` copies via `.<name>.part` + size check
  + rename and never overwrites; failures reach the StatusBar
  (`importNotice`). After each job the target project (`projectForPath`,
  separator-aware) is rescanned via `rescanProject` (`src/lib/projectRescan.ts`):
  one at a time in order, merged into the store and written to the scan
  cache. The Dashboard's `init` loads that cache only once per app run, so
  remounting it never overwrites newer scans.

## Documentation Conventions

- Design specs and implementation plans live in `docs/plans/` as `YYYY-MM-DD-<topic>-design.md` and `YYYY-MM-DD-<topic>-plan.md`.
- Superpowers-style brainstorming / writing-plans flow is the default for non-trivial changes. When unsure, brainstorm first.
