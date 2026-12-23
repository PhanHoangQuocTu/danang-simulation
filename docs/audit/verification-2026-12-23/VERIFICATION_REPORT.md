# Verification Report — 2026-12-23 (Phase 17 Browser QA, Hardware GPU 60 FPS, Soak & Docker)

**Date:** 2026-12-23.
**Base commit:** `fcd8bb7` (`main`) + local fixes recorded in §1.
**Host environment:** Linux x86_64, Node `v22.22.3`, pnpm `12.14.0`, Google Chrome (hardware WebGL via ANGLE on **NVIDIA GeForce RTX 3050 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2**), Docker Desktop `4.100.1` (Engine `29.9.3`, Compose v2).

---

## 1. Code fixes & cleanups completed

1. **Short landscape HUD overlap fix (`844×390`):** During visual inspection of `qa-gis-844x390.png`, expanded `TimeWeather` overlapped `CharacterStatus` on a mouse-only `844×390` viewport because `useWorldExplorer.ts` only checked `window.innerWidth < 600`. Updated to check `window.innerWidth < 600 || window.innerHeight < 500` (`src/modules/WorldExplorer/hooks/useWorldExplorer.ts`), added unit regression test in `src/modules/WorldExplorer/__tests__/hud-state.test.tsx`, and visually re-verified zero overlap in `qa-gis-844x390.png`.
2. **Carried-over dead code cleanup (Phase 15/16 §20 #8):** Removed unused `GAME_CONFIG.worldBoundaryRadius` (`src/engine/core/const.ts`) and unused `'unsupported-crs'` status union member (`src/engine/terrain/type.ts`).
3. **CI Docker smoke check (`DOCKER_CHECKLIST.md` §4):** Updated `.github/workflows/ci.yml` `docker` job to load the built image (`danang-simulation:ci`), boot a container, verify `HTTP 200` on `/api/health` and `/`, and remove the container on completion (`if: always()`).

---

## 2. Phase 17 Browser QA (P17-19: NOT VERIFIED → PASS)

Evidence: `browser-qa-2026-12-23.json` + screenshots `qa-*.png`.
Server: production standalone (`HOSTNAME=localhost PORT=3100`, `.next/static` + `public` synced).

- **12/12 viewport × mode combos PASS:** `1920×1080`, `1366×768`, `1024×768`, `768×1024`, `390×844`, `844×390` × synthetic (`/`) and GIS (`/?terrain=dem&gis=real`).
  - Initialization: `0.58–1.35 s` across all 12 combos (including `844×390` at `0.58 s` synthetic / `0.68 s` GIS).
  - Canvases: `2` in all 12 combos; `overflowX: false` in all 12 combos.
  - F3 diagnostics: **Geo 16/16**, **Terrain 10/10**, **GIS 8/8**, **Checks 43/43** in all 12 combos.
  - Live weather: **LIVE (`25°C`, WMO #3 Overcast, Open-Meteo HTTP 200)** in all **12/12** combos.
  - Movement (`KeyW`): `2.64–2.72 m` horizontal walk in all 12 combos.
  - **Jump arc (`Space` with canvas focused, 40 ms sampling):** **PASS** in all 12 combos — on GIS/DEM terrain: airborne `JUMP`/`FALL` captured, peak `+1.81–1.84 m` above ground, landed cleanly back on DEM surface.
  - Errors: **0 console errors, 0 page errors, 0 failed network requests** across all 12 combos.
- **`?gis=real` alone no-op check: PASS** — `spawnY = 0`, `TER-09 = SYNTHETIC TERRAIN — synthetic-danang-phase-10`.
- **WebGL Context Loss & Restore (`1024×768`, `/?terrain=dem&gis=real`): PASS.**
  - Root cause of the earlier 2026-11-20 inconclusive result: the previous QA harness called `gl.getExtension('WEBGL_lose_context')` a second time *after* context loss (which returns `null` per the WebGL spec). Retaining the extension handle before calling `loseContext()` allows a valid `restoreContext()` call.
  - Verified sequence: `ready` (`qa-context-before.png`) → `loseContext()` → `context-lost` recovery overlay rendered (`qa-context-lost.png`) → `restoreContext()` → `ready`, 2 canvases intact, `Checks: 43/43`, scene resumed rendering (`qa-context-restored.png`) → `KeyW` walk moved **`2.649 m`**, **0 console errors, 0 page errors**.

---

## 3. Hardware GPU 60 FPS & 180s Soak (P17-18: PARTIAL → PASS; Phase 16 P16-20 hardware FPS verified)

Renderer on all runs: `ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3050 Laptop GPU/PCIe/SSE2, OpenGL ES 3.2)` (`softwareRenderer: false`).

| Scenario | Viewport | Duration (+Warmup) | Mean FPS | p50 / p95 / p99 | 1% Low FPS | Hitches (>50 / >100 / >250 ms) | Console Errors | Verdict | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Synthetic (`/`) | 1920×1080 | 60 s (+10 s) | **60.01** | 16.7 / **16.7** / 16.8 ms | **59.52** | **0 / 0 / 0** | 0 | **PASS** | `fps-synthetic-1920x1080.json` |
| Real DEM (`?terrain=dem`) | 1920×1080 | 60 s (+10 s) | **60.01** | 16.7 / **16.7** / 16.8 ms | **59.52** | **0 / 0 / 0** | 0 | **PASS** | `fps-dem-1920x1080.json` |
| Real DEM + GIS (`?terrain=dem&gis=real`) | 1920×1080 | 60 s (+10 s) | **60.02** | 16.7 / **16.7** / 16.8 ms | **59.52** | **0 / 0 / 0** | 0 | **PASS** | `fps-gis-1920x1080.json` |
| Real DEM + GIS (`?terrain=dem&gis=real`) | 390×844 | 60 s (+10 s) | **60.01** | 16.7 / **16.7** / 16.8 ms | **59.52** | **0 / 0 / 0** | 0 | **PASS** | `fps-gis-390x844.json` |
| Docker nginx DEM + GIS Soak (`:8080`) | 1920×1080 | **180 s** (3×60 s, +20 s) | **60.02** | 16.7 / **16.7** / 16.8 ms | **59.52** | **0 / 0 / 0** | 0 | **PASS** | `soak-docker-gis-1920x1080-180s.json` |

- **GPU resource stability (180 s soak):** `geometries: 84`, `textures: 5` identical across all 3 buckets (0 leaks).
- **JS heap stability (180 s soak):** `35.15 MB` → `31.69 MB` → `23.08 MB` → `26.38 MB` (`-24.95%` net growth, bounded GC sawtooth).
- **FPS degradation across 3 buckets:** `60.02` → `60.01` → `60.02` (`0.00%` degradation).

---

## 4. Docker Build & Runtime Verification (`DOCKER_CHECKLIST.md`: NOT VERIFIED → PASS)

Evidence: `docker-runtime.log`, `soak-docker-gis-1920x1080-180s.json`.

- **Host:** Docker Desktop `4.100.1`, Engine `29.9.3`, Client `29.10.2`, Linux x86_64.
- **Images built:** `danang-simulation-frontend:latest` (`76f927ff9b3e`, 305 MB), `danang-simulation-nginx:latest` (`621cafa04976`, 102 MB).
- **Health & Proxy:** `danang-simulation-frontend-1` reached `healthy` in 6 s; `GET http://localhost:8080/api/health` returned `200 OK` (`{"status":"ok",...,"environment":"production"}`); `GET http://localhost:8080/` returned `200 OK` via `nginx`; `GET http://localhost:8080/api/weather` returned `200 OK` live Open-Meteo data (`24.8°C`).
- **Container stats during 180 s soak:** `frontend` `56.78 MiB → 59.30 MiB` (`0.00–0.05%` CPU), `nginx` `25.36 MiB → 25.44 MiB` (`0.00%` CPU).
- **Clean shutdown:** `docker compose down` removed both containers and network cleanly.

---

## 5. Production Security Audit & Next.js 16.5.3 Loopback Probe

- **Security audit (`pnpm audit --prod`: 4 vulnerabilities → 0 vulnerabilities):**
  - Updated direct dependencies `axios` (`1.20.0 → 1.22.0`), `recharts` (`3.10.1 → 3.11.3`), `sharp` (`0.35.5 → 0.35.6`), and `next` (`16.4.6 → 16.5.3`).
  - Added version-scoped security overrides in `pnpm-workspace.yaml` for transitive `es-toolkit@<1.53.1` (`>=1.53.1`, GHSA-mc5p-3gj7-h877) and `semver` (`>=6.3.2` / `>=7.8.6`, GHSA-rfgr-cjwv-66j6).
  - Verified `pnpm audit --prod` exits `0` (`No known vulnerabilities found`).
- **Next.js `16.5.3` standalone `HOSTNAME=127.0.0.1` probe:** Tested `GET /` on `HOSTNAME=127.0.0.1 PORT=3105 node .next/standalone/server.js`. Still returns `307 Temporary Redirect` (`x-middleware-rewrite: http://localhost:3105/en`, `location: /`), while `/vi` and `/api/health` return `200 OK`. Upstream Next.js issue `#94745` remains unfixed in `16.5.3`; continue using `HOSTNAME=localhost` or `HOSTNAME=0.0.0.0` (Docker already uses `0.0.0.0`).

---

## 6. Independent Vertical Accuracy Validation — NASA ICESat-2 ATL08 (Phase 16 `P16-19`: NOT VERIFIED → PARTIAL)

Independent spaceborne laser altimetry checkpoints were acquired anonymously from the official public NASA Earthdata Cloud **OpenAltimetry API** (`https://openaltimetry.earthdatacloud.nasa.gov/data/api/icesat2/atl08`, US Government public domain data) for ICESat-2 Reference Ground Track `659` intersecting the exact Da Nang 3 km × 3 km pilot bbox (`lon 108.188181–108.216217`, `lat 16.040844–16.067955`).

Archived raw payloads (`docs/audit/verification-2026-12-23/icesat2/`):

| Acquisition Date | Track | Points (`n`) | Raw HTTP Response SHA-256 | Archived File SHA-256 (Biome-formatted, JSON identical) |
| --- | --- | --- | --- | --- |
| `2021-11-04` | RGT 659 | 47 | `6cd39d6a256e89dd0371b30a6454215c2de6ec2c199de66adc5c18cbb84d7b8c` | `d3411a3932c107b3974887e286c9b6337794b5b94e79e652eee6692ccde0c2c1` |
| `2022-02-03` | RGT 659 | 44 | `06374206d6ee5a91c4a247cee26c25c8492485cb9b0df2f9b659c54b7f3f424b` | `e73ce9718c919adace5a2fbf356d9f2c3039f7b2b4927364c775a412334f1ac6` |
| `2023-05-03` | RGT 659 | 13 | `3ac60f9452898a740fba0c087b7cf9bbb92fca1ee0780d501019e02e3c4c4467` | `f064f1b0dcd9851facdaac5023e49d5814c5e09edb41bbc831b14007378c5404` |

Every point (`n = 104`) was evaluated directly through the production TypeScript stack (`geoToWorld`, `ellipsoidalToOrthometricMeters` using verified NGA EGM2008 undulation `src/engine/geospatial/egm2008.ts`, and `GridDemProvider(danangDemPilotGridInput())`) in automated regression test `src/worlds/danang/data/__tests__/icesat2-validation.test.ts`:

| Subset | `n` | Mean Bias (DEM − ATL08) | MAE | **Vertical RMSE** | Median \|Error\| | LE90 | Min / Max Residual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **All beams** | **104** | **+1.339 m** | **2.010 m** | **2.672 m** | **1.513 m** | **4.535 m** | −6.244 m / +8.024 m |
| **Strong beams only** | **63** | **+1.687 m** | **2.186 m** | **2.932 m** | **1.451 m** | **5.131 m** | −6.244 m / +8.024 m |

**Interpretation & honest boundary:**
- The `+1.34 m` to `+1.69 m` positive bias is physically expected when comparing Copernicus GLO-30 (a 30 m urban **DSM** including roofs and trees) against ICESat-2 ATL08 (100 m along-track **bare-earth terrain** segments).
- The `2.672 m` vertical RMSE independently confirms both the Copernicus GLO-30 elevation grid and the EGM2008 undulation transformation (`N ≈ -10.80 m`) against independent NASA laser measurements.
- **Why `P16-19` is `PARTIAL` (not full `PASS`):** 1D vertical altimetry validates elevation only; it does **not** certify 2D horizontal planimetric accuracy (OSM road/building alignment or Sentinel-2 sub-metre pixel parity), which still requires surveyed horizontal GCPs.

---

## 7. Remaining external / non-local items (honestly NOT VERIFIED)

These require external data, third-party upstream fixes, or separate physical hardware not present in this Linux laptop environment:

1. **Horizontal planimetric GCPs & pixel-parity certification:** Surveyed 2D ground control points from MONRE/DONRE are still required to certify horizontal RMSE and Sentinel-2/OSM alignment.
2. **Authoritative Vietnamese GIS dataset:** MONRE/DONRE has no public download route (formal request/fee required).
3. **Physical mobile device QA (iOS / Android):** Native touchscreen gestures, safe-area cutouts, low-power mode, and TalkBack / VoiceOver screen-reader pass (`IMG-55`) require physical phone hardware.
4. **Standalone `HOSTNAME=127.0.0.1` redirect loop:** Upstream Next.js issue `#94745` still present in `16.5.3`; use `HOSTNAME=localhost` or `HOSTNAME=0.0.0.0` (Docker already uses `0.0.0.0`).
