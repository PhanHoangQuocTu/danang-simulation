# AGENTS.md

Single source of truth for **all** AI coding agents (Claude Code, Codex, Antigravity, Copilot, Cursor, and others) working in this repository.
Claude Code loads `CLAUDE.md`, which imports `@AGENTS.md`. Keep shared engineering rules here so every agent follows the exact same standard.

---

## 1. Mission & Quality Bar

**Da Nang 3D Open World** is a browser-based interactive 3D digital twin of Da Nang, Vietnam, built on a production Next.js frontend foundation (`Next.js 16`, `React 19`, `TypeScript 7` strict, `Tailwind v4`, `shadcn/ui`, `next-intl` `en`/`vi`, `TanStack Query`, `Zustand`, `Three.js` + `postprocessing` + `three-mesh-bvh`, `Storybook 11`, `Vitest 5`, `Playwright`, `Biome 2.6`, `gltf-transform`).

Every AI agent must operate at a **Senior Software Engineer** bar:

- **Real-world accuracy first:** Visuals, proportions, architecture, road geometry, lighting, and place facts must match real, up-to-date Da Nang references — never guessed or fabricated.
- **Playable, stable, smooth experience:** Visual polish, camera feel, movement/collision, day/night/weather atmosphere, and HUD ergonomics are top-priority acceptance criteria, targeting smooth 60 fps.
- **Zero-slop architecture:** Modular, strictly typed, centralized configuration and reusable assets — no god-files, no copy-pasted logic, no magic numbers, no quick hacks.
- **Zero errors, zero warnings:** Every automated gate and the real browser console must be clean before declaring work complete.

Preserve `src/modules/Health` as operational boilerplate functionality. API domain patterns live in `docs/API_INTEGRATIONS.md`. Full operational checklists and templates live in `docs/architecture/AI_ENGINEERING_PLAYBOOK.md`.

---

## 2. Mandatory 7-Stage AI Development Workflow

Do **not** jump straight into editing files. Follow all seven stages in order for every non-trivial task:

### Stage 1 — Reality-First Research (Mandatory BEFORE any Da Nang visual/spatial work)

Before designing, modeling, placing, or styling any Da Nang landmark, bridge, street, intersection, waterfront, park, building, vehicle, or environment detail:

1. **Gather current real-world references first:** Search for and inspect the latest real photos, street-level/aerial views, OpenStreetMap/WGS84 coordinates, real metric dimensions (span, width, lane count, height, elevation), architectural materials/colors, night LED/lighting patterns, and signage for that exact location.
2. **State provenance explicitly:** Separate **verified real-world facts** (coordinates, dimensions, official names, observed layouts) from **visual estimates** or **synthetic fallbacks**. Never label synthetic geometry or fallback values as surveyed/verified data.
3. **Use real metric scale and coordinates:** `1 world unit = 1 meter`, ENU frame (`+X East, +Y Up, -Z North`) via Phase 12 georeferencing (`src/worlds/danang/georeference.ts`). Never invent arbitrary scales or fabricate observations/weather defaults.

### Stage 2 — Reuse-First & Ecosystem Discovery

Always evaluate solutions in this strict priority order before writing new code:

1. **Reuse existing repository modules first:** Check `src/components/`, `src/world-assets/`, `src/engine/`, `src/world-core/`, `src/worlds/danang/`, `src/hooks/`, and `src/utils/`. Extend or parameterize existing prefabs/components rather than duplicating them.
2. **Check `shadcn/ui` for UI primitives:** For dialogs, drawers, popovers, selects, sliders, tabs, tooltips, command palettes, etc., install via `pnpm dlx shadcn@latest add <name> --overwrite` and wrap in `src/components/` rather than hand-building accessible primitives.
3. **Check proven, mainstream npm packages:** If a genuinely needed capability is missing (e.g., 3D post-processing, BVH raycasting, glTF optimization), prefer widely adopted, actively maintained, zero-vulnerability libraries used in production Three.js/Next.js projects. **Ask the user before adding new dependencies, environment variables, or locales.**
4. **Write custom code last:** Only build custom implementations when existing repo code, `shadcn/ui`, and proven packages do not cleanly fit.

### Stage 3 — Senior Architecture & Centralization Design

Before editing multiple files, design the change against the repository's 5-layer architecture (`docs/architecture/BASE_ARCHITECTURE_BLUEPRINT.md`):

- **Respect strict dependency boundaries** (enforced automatically by `src/world-core/__tests__/architecture-boundaries.test.ts`):
  - `src/engine/` → pure Three.js / math / physics / rendering runtime. **Must NEVER import React, Next.js, or `src/worlds/*`.**
  - `src/world-core/` → generic contracts (`WorldDefinition`, `ZoneModule`, `SimulationSystem`), registries (`PrefabRegistry`, `AssetSwapRegistry`, `ImageryRegistry`), reusable `SystemPipeline`, `SurfaceResolver`, `WorldEventBus`, `WorldAssetManager`. **Must NEVER import React, Next.js, or `src/worlds/*`.**
  - `src/world-assets/` → centralized, versatile, reusable 3D props, geometry/material catalogs, LOD builders, and shared prefabs.
  - `src/worlds/danang/` → Da Nang composition, DEM/GIS loaders, city systems, surfaces, asset manifest/mounts, exposed to UI strictly through the barrel `@/worlds/danang`.
  - `src/modules/WorldExplorer/` → thin React/Zustand HUD + runtime bridge. **Zero deep imports into `src/worlds/danang/*`; import only from `@/worlds/danang`.**
- **Keep modules small, cohesive, and SOLID:** Decompose simulation loops into `SimulationSystem` units registered in `SystemPipeline`, walk/drive surface checks into `SurfaceResolver`, cross-module notifications into `WorldEventBus`, and HUD UI into focused widgets backed by `createWorldHudStore`. Avoid god-files.

### Stage 4 — Implementation, Style System & Asset Engineering

- **Centralized configuration (zero scattered magic numbers):** Put constants in `const.ts`, configs in `config/`, enums in `enum.ts`, types in `type.ts`, and pure shared helpers in `utils/`. Never duplicate math, thresholds, or layout constants across files (see Section 5 & `docs/architecture/CONFIG_OWNERSHIP.md`).
- **Design & Style System (`DESIGN.md`, `docs/architecture/STYLE_ARCHITECTURE.md`):**
  - WorldExplorer HUD uses scoped dark-glass tokens in `src/styles/world-tokens.css` and `src/styles/world-explorer.css`. **Zero hardcoded hex colors** in `world-explorer.css` — add a semantic token first.
  - App/Health/shadcn UI uses `src/styles/tokens.css` and Tailwind v4. Do not bleed WorldExplorer styles into Health or vice versa.
  - Enforce WCAG >= 4.5:1 text contrast over bright sky, touch targets >= 32px desktop / >= 40px mobile, `prefers-reduced-motion`, and `prefers-reduced-transparency`.
- **Centralized, Versatile 3D Assets (`docs/architecture/ASSET_UPGRADE_WORKFLOW.md`, `docs/architecture/REUSABLE_ELEMENT_SYSTEM.md`):**
  - Shared catalogs own GPU geometries/materials; instances borrow them (flyweight + `InstancedMesh` + LOD). Register all owned GPU resources in `ResourceScope` before attaching to scenes and dispose cleanly on teardown.
  - Prefer procedural-to-`.glb` hot-swap via `public/assets/danang/manifest.json` and `AssetSwapRegistry` (`WorldAssetManager` handles Draco + KTX2 + BVH automatically). Optimize `.glb` assets with `pnpm assets:optimize`.
  - Keep dense terrain/structural raycasts accelerated via `three-mesh-bvh`, and use selective bloom (`PostProcessingPipeline`) for night/fire highlights without washing out daytime contrast.

### Stage 5 — Automated Verification Gates (Zero Errors, Zero Warnings)

Run and read the **full** output of:

1. `pnpm lint` (`biome lint . --error-on-warnings`)
2. `pnpm format:check` (`biome format .`)
3. `pnpm type-check` (`next typegen && tsc --noEmit --incremental false`)
4. `pnpm test` (Vitest dual `node` + `dom` projects, including `architecture-boundaries.test.ts`)
5. `pnpm build` when routes, config, metadata, env, or runtime bundles changed
6. `pnpm build-storybook` when any UI component or `*.stories.tsx` changed
7. `pnpm audit --prod` when dependencies changed

Or run `pnpm check` / `pnpm verify`. **Zero errors and zero warnings** is mandatory — code that "works" with warnings is **NOT done**.

### Stage 6 — Mandatory Visual Inspection & Real Playtest Gate (PASS Criteria)

For **any** change affecting 3D visuals, terrain, landmarks, lighting, shaders, physics, collision, vehicles, camera, HUD, styling, or i18n:

1. **Automated browser E2E:** Run `pnpm e2e` (Playwright WebGL QA in `e2e/world-explorer.spec.ts`), and add/update E2E assertions when adding major viewpoints or user flows.
2. **Direct visual & interactive playtest in a real browser:** Launch `pnpm dev` (or `pnpm start`), open the real app, and verify:
   - **Visual fidelity vs. real references:** Inspect the affected QA viewpoints (`?view=<name>` from `src/modules/WorldExplorer/qa-views.ts`), both **daytime** and **nighttime** (`?time=21:00`), checking silhouette, proportions, materials, lighting, bloom, and z-fighting/clipping.
   - **Playability & stability:** Actively move/sprint/jump, orbit/zoom camera, test collisions/ramps/bridges/underpasses, test vehicle riding if touched, switch weather/time/landmarks, toggle HUD panels/minimap, and test both `/en` and `/vi` (plus desktop and mobile viewports for UI changes).
   - **Runtime cleanliness:** **0 browser console errors, 0 uncaught page errors, 0 WebGL/shader warnings**, smooth responsiveness, and clean disposal on route/mode switches (e.g., default DEM/GIS vs `?terrain=synthetic`).
   - Stop any dev server you started afterwards.
3. **Honest verification reporting:** Never fake or infer a visual/playtest pass. If the current execution environment blocks browser/WebGL/network access, explicitly mark the visual/playtest gate as **`NOT VERIFIED (environment blocked)`** and list the exact URLs/viewpoints the user or CI must verify.

### Stage 7 — Independent QA / Tester Role Sign-Off (Adversarial Verification Gate)

Never rubber-stamp your own implementation. Before declaring any non-trivial task complete, **switch into the independent Senior QA & Playtest Engineer role** (or delegate to the dedicated read-only `qa-verifier` agent in `.claude/agents/qa-verifier.md` / `.github/agents/qa-verifier.agent.md`):

1. **Adversarial mindset:** Act as a separate QA engineer trying to **break** the change, not confirm it works. Audit the actual `git diff` (not your memory/summary) for regressions, edge cases, architecture leaks, GPU disposal bugs, missing tests, and real-world Da Nang mismatches.
2. **Verify test depth, not just green ticks:** Ensure new or changed logic has real behavioral unit/regression tests (happy path, boundary values, invalid/error states) and Playwright E2E coverage for major user flows or viewpoints. Reject tautological mocks.
3. **Hunt edge cases:** Actively probe rapid UI toggles, mid-flight landmark cancellation, weather API error fallbacks, bridge/ramp/tunnel boundary collisions, extreme camera angles, keyboard-only navigation (`Tab`/`Enter`/`Esc`), mobile viewports (`390×844`), `prefers-reduced-motion`, and mode switching (`/vi` ↔ `/vi?terrain=synthetic` ↔ `/health`).
4. **Emit a strict QA verdict (see `docs/architecture/AI_ENGINEERING_PLAYBOOK.md` Section 6):**
   - `VERDICT: PASS` — All applicable automated gates AND required real-browser/playtest checks ran cleanly with **0 errors, 0 warnings, and 0 P0/P1 defects**.
   - `VERDICT: FAIL` — Any gate failed or any P0/P1 defect was found → **loop back to Stage 4**, fix every defect, and re-run verification before finishing.
   - `VERDICT: BLOCKED` — Code/automated gates passed, but required browser/WebGL/network playtest could not execute in the current environment → report `BLOCKED` honestly with exact URLs/viewpoints for the user or CI (never downgrade `BLOCKED` to `PASS`).

---

## 3. Commands & Runtime Environment

Package manager is **pnpm 12** (`pnpm@12.14.0`, pinned in `package.json`, enable with `corepack enable`). Runtime is **Node 26.x** (`.nvmrc`: `26.14.0`).

| Task | Command |
| --- | --- |
| Install | `pnpm install` |
| Dev server | `pnpm dev` (<http://localhost:3000>, copy `.env.example` to `.env.local` first) |
| Lint / format | `pnpm lint`, `pnpm format:check` (fix: `pnpm lint:fix`, `pnpm format:fix`) |
| Types | `pnpm type-check` |
| Unit / boundary tests | `pnpm test` (single file: `pnpm exec vitest run path/to/file.test.ts`) |
| Quick gate | `pnpm check` (`lint` + `format:check` + `type-check` + `test`) |
| Full verify | `pnpm verify` (`check` + `build`) |
| Production build & start | `pnpm build` (`node scripts/run-framework.mjs next build`), `pnpm start` (`node scripts/start-standalone.mjs`) |
| Storybook | `pnpm storybook` (port 6006), `pnpm build-storybook` |
| Browser E2E (Playwright) | `pnpm e2e` |
| 3D Asset optimization | `pnpm assets:optimize <in.glb> <out.glb>` (`gltf-transform` Draco + WebP) |

Run commands non-interactively. Always stop background servers before finishing.

---

## 4. Architecture Map

```text
src/app/                 Thin App Router routes only: layouts, pages, metadata, API route handlers, SEO/OG
src/api/                 Axios clients (request, requestInternal, requestAuth) + domain folders
src/components/ui/       shadcn/ui primitives (generated) + co-located *.stories.tsx
src/components/          App-owned wrappers & shared UI: form-field, layouts, providers, seo, common, utilities
src/config/              Site/SEO config (site.ts), fonts (fonts.ts)
src/constants/           const.ts, env.ts (Zod-validated), routes.ts
src/enums/enum.ts        Shared enums
src/types/               Shared types (type.ts, translation.ts)
src/hooks/               Generic React hooks (barrel `@/hooks`; never export server hooks here)
src/i18n/                routing.ts, request.ts, navigation.ts
src/lib/                 cn(), seo.ts, og-image.tsx, theme.ts, cookies, validation
src/messages/            index.ts (registry + strict locale parity) + <locale>/<namespace>.json
src/stores/              Global Zustand stores (session, modal)
src/styles/              globals.css, tokens.css (app/shadcn), world-tokens.css & world-explorer.css (HUD)
src/utils/               Pure helpers: number, date, string, object, array, api-error, common
src/proxy.ts             next-intl locale negotiation (Next 16 proxy convention)

src/engine/              Generic 3D engine (Three.js runtime, camera, controls, physics, rendering, imagery) — NO React/Next/city
src/world-core/          Generic world contracts, SystemPipeline, SurfaceResolver, WorldEventBus, AssetManager, Registries — NO React/Next/city
src/world-assets/        Centralized reusable 3D prefabs, geometry/material catalogs, LOD & prop builders
src/worlds/danang/       Da Nang digital twin composition, DEM/GIS loaders, systems/, surfaces.ts, asset-manifest.ts, public barrel `index.ts`
src/modules/WorldExplorer/ Immersive homepage viewport, decomposed HUD widgets, hooks/, store/useWorldHudStore.ts, runtime/, qa-views.ts
src/modules/Health/      Operational health page (preserve intact)

public/assets/danang/    Versioned .glb/.ktx2/.webp assets + manifest.json (hot-swap registry)
public/data/danang/      Externalized static DEM/GIS JSON payloads (dem-pilot.json, gis-pilot.json)
public/{draco,basis}/    Local Draco & Basis/KTX2 transcoder binaries
e2e/                     Playwright WebGL & UX end-to-end tests
docs/architecture/       Blueprints, playbooks, asset workflow, config/style/imagery ownership docs
```

---

## 5. Centralization Ownership Matrix

Never scatter constants, types, assets, or utility math across feature files. Place them in their single owner (see `docs/architecture/CONFIG_OWNERSHIP.md`):

| Concern | Single Owner | Rule |
| --- | --- | --- |
| App constants / env / routes | `src/constants/{const,env,routes}.ts` | Read env strictly via `env`; no direct `process.env` in app code |
| Site metadata & fonts | `src/config/{site,fonts}.ts` | No world physics or runtime logic |
| Shared enums & types | `src/enums/enum.ts`, `src/types/type.ts` | Feature-local types stay in `<feature>/type.ts` |
| Pure shared functions | `src/utils/*.ts` | Unit-tested in `src/utils/__tests__/`; use `bignumber.js` for exact decimals |
| Engine physics / camera / raster defaults | `src/engine/core/const.ts`, `src/engine/imagery/const.ts` | Pure engine only; no city or React imports |
| Da Nang coordinates, solar, bridges, terrain | `src/worlds/danang/{const,georeference,surfaces,data-sources}.ts` | Single city source; never duplicate bridge/road heights in HUD or systems |
| Reusable 3D props, materials & `.glb` mounts | `src/world-assets/`, `src/worlds/danang/asset-manifest.ts`, `public/assets/danang/manifest.json` | Shared catalogs own GPU memory; instances borrow via prefabs/instancing |
| HUD design tokens & styles | `src/styles/world-tokens.css`, `src/styles/world-explorer.css` | 0 hardcoded hex colors; scoped under `.world-explorer` |
| App/shadcn design tokens | `src/styles/tokens.css`, `src/styles/globals.css` | Shared Tailwind v4 + shadcn semantic tokens |
| QA camera viewpoints | `src/modules/WorldExplorer/qa-views.ts` | Single source for `?view=<name>` visual QA & Playwright tests |

---

## 6. Coding Conventions & Framework Rules

### General TypeScript & Next.js
- Alias `@/*` maps to `src/*`. Single quotes, 2 spaces, 120 columns, formatted by **Biome 2.6** (not Prettier/ESLint).
- Naming: Components `PascalCase.tsx`, hooks `useCamelCase.ts`, utilities `lowercase.ts`, tests in `__tests__/`.
- Pages in `src/app/` stay thin (metadata + render from `src/modules/`). Locale resolves centrally via `next/root-params` in `src/i18n/request.ts`.
- Prefer Server Components; add `'use client'` only where state, effects, or browser/WebGL APIs are needed.
- Never leave debug `console.log`, dead/commented-out code, or unjustified `any`.
- Next.js 16 has breaking changes vs older training data — consult `node_modules/next/dist/docs/` before writing unfamiliar Next.js APIs.

### Translations (Strictly Typed)
- Use `useTranslations` from `@/hooks` in Client Components and `useTranslationsServer` from `@/hooks/useTranslationsServer` on the server (pass `locale` inside `generateMetadata`, Route Handlers, and Server Actions). Never import `useTranslations`/`getTranslations` directly from `next-intl` (Biome blocks it).
- Never hardcode user-visible strings. Update `src/messages/en/<ns>.json` **and** `src/messages/vi/<ns>.json` (and any future locales) together with matching ICU placeholders. Missing/extra keys break `pnpm type-check`.
- Register new namespaces/locales in `src/messages/index.ts` (and `src/i18n/routing.ts` for new locales).
- Use `Link`, `useRouter`, `usePathname` from `@/i18n/navigation`, never `next/navigation`.
- Never export `useTranslationsServer` from `@/hooks`.

### API Layer & Environment
- Browser never calls the real backend directly: browser uses `getApiRequestClient()` (`/api/*` BFF); server uses `request` (`requestInternal` / `requestAuth` as documented in `docs/API_INTEGRATIONS.md`). Live weather uses the fixed `/api/weather` BFF with strict live validation before normalization — never display fabricated defaults as observations.
- New domain pattern: `src/api/<domain>/{keys,requests,queries,mutations,type,index}.ts` + mirroring `src/app/api/<domain>/route.ts`. Errors normalize to `IApiError`.
- Only three env vars exist (`NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`), validated in `src/constants/env.ts`. `NEXT_PUBLIC_API_URL` may be empty (direct backend calls fail before network). Never commit `.env*` except `.env.example`.

### SEO, shadcn/ui & Storybook
- Every page exports `generateMetadata` returning `buildMetadata({ locale, path, title, description, noIndex? })` from `src/lib/seo.ts`. Add indexable routes to `INDEXABLE_ROUTES` in `src/constants/routes.ts`; operational/private pages pass `noIndex: true`.
- After `pnpm dlx shadcn@latest add <name> --overwrite`, run `pnpm exec biome lint . --write --unsafe && pnpm exec biome format . --write`, replace any `from "cn"` with `@/lib/utils`, ensure no `cn` package enters `package.json`, and preserve `useTheme` from `@/components/providers/ThemeProvider` in `src/components/ui/sonner.tsx`.
- Wrap `src/components/ui/` primitives in `src/components/` for app behavior instead of hand-editing generated primitives. Every new UI component gets a co-located `*.stories.tsx` (split presentational views for async Server Components).
- Keep `useSwitchLanguage` performing a full page load intentionally (avoids React 19 script warning).

### Precision Math, Dependencies & Tooling Gotchas
- Use `bignumber.js` for precision-sensitive decimal arithmetic (especially currency/exact ratios). Construct from decimal strings, use `BigNumber.clone` for domain settings (never mutate global config), and guard division by zero.
- TypeScript 7 incremental mode misses JSON translation edits — never remove `--incremental false` from `type-check`.
- `pnpm 12` enforces release-age checks and `allowBuilds` in `pnpm-workspace.yaml`. `@types/node` tracks the runtime Node major (`26`).
- Do not widen Biome relaxations (`src/components/ui/**`, `src/app/**`, `src/lib/**`). Keep `useTailwindSortedClasses` and CSS specificity clean.
- `next build` may touch `tsconfig.json` if drifted; keep the committed `tsconfig.json` clean.
- Never kill background processes with `pkill -f <pattern>` when your own command matches `<pattern>`; kill by PID or port.

### Simulation Integration Specifics
- Homepage renders the full-bleed `WorldExplorer` viewport (never wrap in `MainLayout`). Default entry loads the Bach Dang – Dragon Bridge – Han River Bridge DEM/GIS corridor; `?terrain=synthetic` switches to the synthetic fallback.
- Preserve `history/code/da_nang_3d_open_world_simulation_phase_10.tsx` and Phase 12 immutable georeference contracts unchanged.
- Reuse `EngineRuntime`, `SystemPipeline`, `SurfaceResolver`, `WorldEventBus`, `WorldAssetManager`, `ResourceScope`, `PrefabRegistry`, and `AssetSwapRegistry`.

---

## 7. Testing & Git Rules

### Testing
- **Vitest 5** runs two projects (`vitest.config.mts`): pure `.test.ts` files run in fast `node` mode; DOM/canvas `.test.ts` files live in `domOnlyTsTests` and `.test.tsx` files run in `dom` (`jsdom` + Testing Library).
- Put unit tests in `__tests__/` next to code. Pure logic (utils, engine math, surface resolvers, hooks, interceptors, SEO, translations, architecture boundaries) must have tests. Test type-level contracts with `@ts-expect-error`.
- Put browser/WebGL smoke & visual regression tests in `e2e/` (`pnpm e2e`).

### Git
- **Conventional Commits** (enforced by commitlint): `type(scope): subject` — lowercase, imperative, < 100 chars, English, no trailing period (`feat`, `fix`, `docs`, `chore`, `style`, `refactor`, `ci`, `test`, `revert`, `perf`, `release`).
- **NEVER add `Co-Authored-By` trailers or any AI attribution** ("Generated with ...") to commits, PRs, or code.
- **Do not commit, push, amend, or rewrite history unless the user explicitly asks.** Never bypass Husky hooks with `--no-verify`.
- Default branch is `main`. Never touch `legacy-main` or the `gitlab` remote.

---

## 8. Key Reference Docs

- `docs/architecture/AI_ENGINEERING_PLAYBOOK.md` — Detailed reality-research template, reuse decision tree, 3D performance budgets, playtest pass matrix, `qa-verifier` QA role protocol, and senior self-review checklist.
- `.claude/agents/qa-verifier.md` & `.github/agents/qa-verifier.agent.md` — Independent read-only QA & Playtest Engineer subagent role definitions.
- `docs/architecture/BASE_ARCHITECTURE_BLUEPRINT.md` — 5-layer architecture & design patterns.
- `docs/architecture/ASSET_UPGRADE_WORKFLOW.md` — glTF/Draco/KTX2 asset pipeline & zero-code hot-swap manifest.
- `docs/architecture/CONFIG_OWNERSHIP.md` — Configuration single-owner map.
- `docs/architecture/STYLE_ARCHITECTURE.md` & `DESIGN.md` — Scoped HUD tokens, contrast, responsive & a11y rules.
- `docs/architecture/REUSABLE_ELEMENT_SYSTEM.md` — Prefab & shared GPU catalog contract.
- `docs/architecture/IMAGERY_ALIGNMENT.md` — Geospatial alignment & trust rules.
- `PRODUCT.md` — Product vision, truth/provenance principles, and 60 fps target.
- `docs/API_INTEGRATIONS.md` — BFF & Axios domain conventions.
