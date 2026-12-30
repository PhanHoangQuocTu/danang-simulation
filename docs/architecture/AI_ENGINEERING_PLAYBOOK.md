# AI Engineering Playbook — Da Nang 3D Open World

Companion operational guide to `AGENTS.md` and `CLAUDE.md`. Use these templates, decision trees, budgets, and pass gates on every non-trivial feature, visual upgrade, landmark build, or refactor.

---

## 1. Reality-First Research Protocol (Before Any Da Nang Visual/Spatial Work)

Never invent Da Nang geometry, colors, proportions, road markings, or place facts from memory alone. Before writing code for any real-world location (bridge, street, junction, park, waterfront, building, landmark, transit, signage):

### Mandatory Research Brief (include in your plan or PR description)
1. **Target location & coordinates:** Official Vietnamese & English names, WGS84 `(lat, lon)` bounds or anchor, and local ENU mapping (`+X East, +Y Up, -Z North` via `src/worlds/danang/georeference.ts`).
2. **Latest visual references consulted:** Date/year of the latest photos, street-level imagery, aerial/satellite views, or official city/architectural references checked.
3. **Key real-world measurements (metric, `1 unit = 1m`):**
   - Overall footprint, height, deck elevation, clearance, span length, arch/pylon height.
   - Road width, lane count, median/sidewalk width, railing/bollard/lamp spacing.
4. **Visual & material fidelity notes:**
   - Daytime material palette (concrete tone, painted steel color, pavement finish, foliage species, water color).
   - Nighttime appearance (architectural LEDs, bridge light choreography, streetlamp warmth, signage glow, fire/water show timings where applicable).
5. **Explicit Provenance Tagging:**
   - **Verified:** Directly backed by OSM/DEM/GIS data or documented real-world references.
   - **Estimated:** Proportions/details visually estimated from reference photos (state tolerance/assumptions).
   - **Synthetic fallback:** Temporary placeholder clearly labeled as non-surveyed.

---

## 2. Reuse-First Decision Tree (Components, 3D Assets, Packages)

Follow this strict order before writing custom code:

```text
Need a UI component, 3D prop, utility, or capability?
 ├─ 1. Exists in repo?
 │     ├─ UI: src/components/ui/, src/components/, src/modules/WorldExplorer/components/
 │     ├─ 3D: src/world-assets/, src/worlds/danang/assets.ts, public/assets/danang/manifest.json
 │     ├─ Engine/Core: src/engine/, src/world-core/
 │     └─ Utils/Hooks: src/utils/, src/hooks/
 │     → YES: Reuse or cleanly extend/parameterize it (zero copy-paste).
 │
 ├─ 2. UI primitive needed and not installed yet?
 │     → Check shadcn/ui catalog first: `pnpm dlx shadcn@latest add <name> --overwrite`
 │     → Fix imports (`@/lib/utils`), format with Biome, wrap in `src/components/` if app-specific, add `*.stories.tsx`.
 │
 ├─ 3. Non-trivial capability missing (3D math, physics, loaders, charts, forms, etc.)?
 │     → Check battle-tested, mainstream npm packages widely adopted in Next.js/Three.js production projects.
 │     → Verify: active maintenance, TypeScript types, tree-shakeable bundle impact, 0 prod vulnerabilities, pnpm 12 compatible.
 │     → Ask user approval before installing new packages.
 │
 └─ 4. None fits cleanly?
       → Implement a small, cohesive, well-typed module in the proper architectural layer with unit tests.
```

---

## 3. Centralized Asset System & Real-Time Performance Budgets

Every 3D addition must protect the **60 fps** target and stay modular for future `.glb`/photogrammetry upgrades (`docs/architecture/ASSET_UPGRADE_WORKFLOW.md`).

### Asset Architecture Rules
- **Centralized ownership:** Reusable props, materials, and procedural fallbacks live in `src/world-assets/` and `src/worlds/danang/assets.ts`. External `.glb` models live in `public/assets/danang/` and mount via `public/assets/danang/manifest.json` + `AssetSwapRegistry` without hardcoding asset paths in scene logic.
- **Flyweight & Instancing:** Repeated objects (trees, lamp posts, benches, bollards, railings, cars, buildings, windows) MUST share geometries/materials from a catalog and use `InstancedMesh` or merged static batches. Never allocate per-frame `THREE.Vector3`, `THREE.Matrix4`, geometries, or materials inside `update(dt)`.
- **Memory lifecycle:** Every owned `BufferGeometry`, `Material`, `Texture`, or `RenderTarget` MUST be registered in `ResourceScope` before attaching to the scene and cleanly disposed on teardown/hot-swap.
- **Optimization pipeline:** Compress `.glb` assets with `pnpm assets:optimize <in.glb> <out.glb>` (Draco geometry + WebP/KTX2 textures). Keep local decoders in `public/draco/` and `public/basis/`.
- **Collision & raycast speed:** Build BVH (`three-mesh-bvh`) on dense static terrain/landmark meshes and register walkable/drivable decks in `SurfaceResolver` (`src/worlds/danang/surfaces.ts`).

### Target Budgets (Guidelines)
| Metric | Target Budget | Notes |
| --- | --- | --- |
| Frame time (desktop WebGL) | <= 16.6 ms (60 fps) | No frame-spike allocations in `update()` |
| Active draw calls (corridor view) | <= 250–350 | Use `InstancedMesh` & static merging |
| Hero landmark `.glb` (LOD0) | <= 15k–40k tris, <= 2 MB compressed | Provide LOD1/LOD2 or procedural fallback |
| Repeating prop (lamp, tree, bench) | <= 500–2,000 tris | Shared catalog + instanced |
| Textures | <= 1024–2048px (hero), <= 512px (props) | Power-of-two, WebP or KTX2 |

---

## 4. Code & Configuration Centralization Standards

Think and refactor like a senior engineer reviewing a mission-critical codebase:

- **No magic numbers:** Elevations, bridge spans, road widths, speeds, fog distances, bloom thresholds, and UI breakpoints belong in named constants (`const.ts`, `surfaces.ts`, `world-tokens.css`) with units in the identifier (e.g., `DRAGON_DECK_HEIGHT_METERS`, `CAMERA_MIN_DISTANCE_METERS`, `REQUEST_TIMEOUT_MS`).
- **No copy-pasted logic:** Extract shared math, interpolation, coordinate transforms, surface sampling, and formatting into pure functions in `src/utils/` or `src/engine/` with unit tests.
- **Keep files focused:** Prefer small, single-responsibility files (typically 100–350 lines). Split large scenes, systems, or components by domain responsibility before they become monoliths.
- **Strict typing & exhaustive unions:** Prefer discriminated unions, `readonly` data structures, and Zod validation at external boundaries (API, manifest JSON, query params, env). Ban unjustified `any` and silent `catch {}` blocks that swallow real errors.
- **Layer purity (enforced by tests):** Run `src/world-core/__tests__/architecture-boundaries.test.ts`. Never bypass the `@/worlds/danang` facade from `src/modules/WorldExplorer/`.

---

## 5. Mandatory Visual & Real Playtest Acceptance Matrix

A visual, 3D, physics, HUD, or i18n task is **NOT PASS** until the applicable rows below are directly verified in a real browser:

| Gate | How to Verify | Pass Condition |
| --- | --- | --- |
| **1. Playwright E2E** | `pnpm e2e` | All tests pass; 0 console errors, 0 page errors |
| **2. Visual Fidelity (Day)** | Open `/vi?view=<relevant>` (see `src/modules/WorldExplorer/qa-views.ts`) | Matches real-world reference proportions, colors, alignment; no floating meshes, holes, z-fighting, or inverted normals |
| **3. Visual Fidelity (Night & FX)** | Open `/vi?view=<relevant>&time=21:00` | Night lighting, LEDs, reflections, and selective bloom look crisp without blown-out highlights or washed-out UI |
| **4. Movement & Collision Playtest** | Walk (`WASD`), sprint (`Shift`), jump (`Space`), cross bridge decks, ramps, sidewalks, underpass, waterfront | Smooth ground/surface following via `SurfaceResolver`; no falling through terrain/decks, no stuck collisions, no camera clipping inside solid geometry |
| **5. Camera & Controls** | Drag/orbit, zoom, reset, vehicle mount/ride (if touched), touch controls on mobile viewport | Responsive, jitter-free camera follow; HUD never blocks pointer/movement unexpectedly |
| **6. Weather, Time & Landmarks** | Switch time/weather presets, open Landmark search panel (`?panel=landmarks`), fly to a landmark | Smooth transitions, accurate attribution, honest synthetic/bounds disclosure |
| **7. Design System & Responsive** | Inspect desktop (1440×900) and mobile (390×844) + `prefers-reduced-motion` | Contrast >= 4.5:1, zero hex leaks in `world-explorer.css`, touch targets >= 40px on mobile, no overlapping panels |
| **8. i18n Parity** | Visit `/en` and `/vi` (and `/health`, `/vi/health` if shared UI changed) | Zero missing keys, natural Vietnamese & English copy, no truncated buttons/labels |
| **9. Console & Lifecycle** | Open DevTools Console; switch `/vi` ↔ `/vi?terrain=synthetic` ↔ `/health` | **0 console errors, 0 uncaught page errors, 0 WebGL warnings**, clean GPU resource disposal |

> **Honesty Rule:** If browser/GPU/network access is unavailable in the current sandbox, explicitly mark unchecked rows as `NOT VERIFIED (environment limitation)` and list exact repro URLs. Never claim a visual or playtest pass without observing it.

---

## 6. Independent QA / Test Engineer Role (`qa-verifier`) Protocol

Implementation and verification are **two distinct roles**. After writing code (Builder hat), every AI agent MUST switch to the **Independent Senior QA & Playtest Engineer role** (or invoke `.claude/agents/qa-verifier.md` / `.github/agents/qa-verifier.agent.md`) to adversarially verify the work before declaring done.

### Separation of Duties
- **Builder role:** Researches real Da Nang references, reuses existing modules/packages, implements clean centralized code, writes unit/E2E tests, and fixes reported defects.
- **QA / Tester role (`qa-verifier`):** Read-only adversarial verifier. Does **not** trust the builder's summary, does **not** edit production code during verification, actively tries to break the change, and emits an objective `PASS` / `FAIL` / `BLOCKED` verdict.

### Test Pyramid Requirements
| Layer | Location | What Must Be Tested |
| --- | --- | --- |
| **1. Pure Unit & Math (`node`)** | `src/**/__tests__/*.test.ts` | Georeferencing, surface heights/colliders, pipeline scheduling, event bus, asset manifest parsing, weather normalization, utils (`bignumber.js`), SEO, i18n parity |
| **2. Architecture Guardrails (`node`)** | `src/world-core/__tests__/architecture-boundaries.test.ts` | Zero cross-layer leaks, zero deep imports from `WorldExplorer` into `worlds/danang/*` |
| **3. Component & Runtime (`dom`)** | `src/**/__tests__/*.test.tsx` + `domOnlyTsTests` | HUD state/semantics, a11y attributes, retry/error states, imagery lifecycle, landmark search/tour, synthetic/DEM scene wiring |
| **4. Browser E2E (`Playwright`)** | `e2e/*.spec.ts` | Real WebGL canvas mount, default corridor + night QA viewpoints, 0 console/page errors, major user flows |
| **5. Direct Interactive Playtest** | Real browser (`pnpm dev` / `pnpm start`) | Real-world visual fidelity (day & night), movement/collision/camera feel, responsive mobile + desktop, `/en` & `/vi`, live console/GPU stability |

### Adversarial "Try to Break It" Checklist
1. **Physics & Geometry Stress:** Walk/sprint/jump across seams (road → sidewalk → ramp → bridge deck → underpass → riverbank), test steep slopes, tight corners, and camera orbit near solid walls/arches for clipping or z-fighting.
2. **State & Lifecycle Stress:** Rapidly toggle HUD panels, open/close dialogs with `Esc`, start a landmark flight and immediately cancel with `WASD`/drag, switch `/vi` ↔ `/vi?terrain=synthetic` ↔ `/health` repeatedly to catch disposal leaks or stale listeners.
3. **Failure & Degraded States:** Verify empty `NEXT_PUBLIC_API_URL`, failed `/api/weather` response (must show honest failure/unavailable state, never fabricated live weather), and failed DEM/GIS fetch retry path.
4. **Input, Responsive & A11y:** Test keyboard-only flow (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Esc`), mobile viewport (`390×844`) touch targets >= 40px, and `prefers-reduced-motion` / `prefers-reduced-transparency`.
5. **Test Quality Audit:** Reject tests that only assert mocks were called without verifying real behavior, or bug fixes shipped without a regression test that fails before the fix.

### Mandatory QA Sign-Off Report Format
```text
VERDICT: PASS | FAIL | BLOCKED

1. Gate Matrix
   - Lint (--error-on-warnings): PASS / FAIL
   - Format: PASS / FAIL
   - Type-check (--incremental false): PASS / FAIL
   - Unit & Boundary Tests (vitest): PASS / FAIL (X/X files, Y/Y tests)
   - Build / Storybook / Audit: PASS / FAIL / SKIPPED (N/A)
   - Playwright E2E: PASS / FAIL / BLOCKED / SKIPPED (N/A)
   - Direct Browser Visual & Playtest: PASS / FAIL / BLOCKED / SKIPPED (N/A)

2. Defects (P0 Blocker / P1 Major / P2 Minor)
   - [Severity] Location | Repro | Actual vs Expected | Required Fix

3. Test Coverage Gaps
   - Missing unit, boundary, regression, or E2E tests

4. Unverified / Blocked Items
   - Exact URLs / ?view=<name> viewpoints / scenarios not verified and why
```

> **Loop Rule:** Any `P0` or `P1` defect forces `VERDICT: FAIL`. The builder fixes all findings and triggers a fresh verification pass. `VERDICT: BLOCKED` is reported transparently to the user — never converted to `PASS`.

---

## 7. Senior Code Review Self-Audit (Reject Before Finishing If Any Trigger)

Before presenting your final response, audit your own diff and **fix immediately** if any of these exist:

- [ ] **Unresearched real-world guesswork:** Landmark/road/bridge geometry or Da Nang facts invented without consulting real references.
- [ ] **Architecture leak:** `src/engine/` or `src/world-core/` imports React/Next/city code, or `WorldExplorer` deep-imports `src/worlds/danang/*`.
- [ ] **Reinvented wheel:** Custom modal/select/slider/helper written when the repo, `shadcn/ui`, or an existing dependency already provides it.
- [ ] **Scattered config / magic numbers:** Repeated literals, hardcoded hex colors in `world-explorer.css`, or hardcoded UI strings outside `src/messages/{en,vi}/`.
- [ ] **GPU leak or per-frame GC:** Unregistered Three.js geometry/material/texture (missing `ResourceScope`) or object allocations inside render/update loops.
- [ ] **Partial verification:** Skipped `lint` (`--error-on-warnings`), `format:check`, `type-check`, `test`, `build`, `build-storybook`, or real browser playtest without explicitly flagging what was blocked.
- [ ] **Hidden regressions:** Broke `/health`, Storybook stories, `?terrain=synthetic`, or existing Playwright/Vitest tests.
