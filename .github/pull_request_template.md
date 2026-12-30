## What changed and why?

<!-- Summarize the problem, solution, and architectural decisions. -->

## Reality Research & Provenance (required for Da Nang spatial/visual changes)

- **References checked (photos / maps / OSM / docs):** <!-- Links or dates of latest references -->
- **Verified facts vs. visual estimates:** <!-- Clearly distinguish surveyed/OSM data from visual estimates or synthetic fallbacks -->

## Reuse & Architecture Check

- [ ] Reused existing repo components, `src/world-assets/`, engine/core modules, `shadcn/ui`, or proven packages before writing custom code
- [ ] Centralized constants, configs, enums, types, shared helpers, and design tokens (no scattered magic numbers or hardcoded HUD hex colors)
- [ ] Respected 5-layer architecture boundaries (no deep `worlds/danang/*` imports from `WorldExplorer`; GPU resources registered in `ResourceScope`)

## Verification & Real Playtest Gate

- [ ] `pnpm lint`, `pnpm format:check`, `pnpm type-check`, and `pnpm test` passed with **0 errors and 0 warnings**
- [ ] `pnpm build` passed (if routes, config, metadata, env, or runtime bundles changed)
- [ ] `pnpm build-storybook` passed (if UI components or `*.stories.tsx` changed)
- [ ] `pnpm e2e` (Playwright) passed (if 3D runtime, HUD, or routes changed)
- [ ] **Direct browser visual & playtest verification completed** (day + `?time=21:00` night QA viewpoints, movement/collision/camera stability, desktop + mobile, **0 browser console/WebGL errors**) — or explicitly marked `NOT VERIFIED` with reason
- [ ] **Independent QA / Tester Role (`qa-verifier`) sign-off completed** (diff audit, edge-case probing, regression test coverage, 0 open P0/P1 defects) — Verdict: `PASS` / `BLOCKED`
- [ ] Translations updated with matching ICU placeholders for all supported locales (`en` and `vi`), if applicable

## Related issue
