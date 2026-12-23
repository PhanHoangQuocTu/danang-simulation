# Phase 17 — Known Issues

**Status at implementation:** 2026-11-20, uncommitted, HEAD `986baab`.

## Open / NOT VERIFIED

1. **Browser QA (P17-19) — RESOLVED / PASS on 2026-12-23** (`docs/audit/verification-2026-12-23/VERIFICATION_REPORT.md`). Full 12/12 viewport × mode QA passed with 0 console/page/request errors, live weather 25 °C at 12/12, init 0.58–1.35 s incl. 844×390, verified jump arc (`+1.81–1.84 m`, landed) on GIS terrain, and verified WebGL context-loss & restore (`context-lost` → `ready`, walk `2.649 m` after restore, 0 errors) after fixing the harness to retain the `WEBGL_lose_context` handle before losing context. Also fixed and verified short-landscape `844×390` HUD overlap. *(Historical 2026-11-20 status was NOT VERIFIED.)*
2. **Geographic accuracy NOT VERIFIED.** OSM positional accuracy is
   unknown; no surveyed GCPs, no independent checkpoints, no RMSE.
   The georeferencing checks are math-consistency (Python vs TS),
   not ground truth.
3. **FPS 60 / Hardware GPU / Docker — RESOLVED / PASS on 2026-12-23; Physical mobile phone still NOT VERIFIED.** Measured on NVIDIA GeForce RTX 3050 Laptop GPU (`docs/audit/verification-2026-12-23/`): 60.01–60.02 FPS (p95 16.7 ms, 0 hitches) across 60 s runs (synthetic, DEM, DEM+GIS 1920×1080 and 390×844) and 180 s Docker nginx soak (0 GPU/heap leaks); Docker Compose build/healthcheck/runtime + CI smoke check verified. Physical mobile phone (iOS/Android touch, TalkBack/VoiceOver) remains NOT VERIFIED.
4. **No authoritative Vietnamese dataset.** MONRE/DONRE have no public
   download route (see `GIS_SOURCE_RESEARCH.md`). A formal data
   request is the only route to authoritative geometry.

## Documented limitations (by design, not defects)

5. **All road widths are estimated.** 0 of 1,830 runs have a measured
   width; every width is a class default. Widths must never be quoted
   as measurements.
6. **410 of 418 buildings are footprint-only.** Only 1 height is
   known and 7 are levels-derived estimates. The pilot city is
   therefore mostly flat footprints — honest, but visually sparse.
7. **Bridge/tunnel/oneway are stored, not rendered as behaviour.**
   Bridge decks are flat ribbons at terrain height; tunnels are flat
   ribbons (no cut-through); oneway does not affect movement. The
   flags exist in the data for a future phase.
8. **Roofs are flat.** `roof:shape` is recorded in the schema but no
   building in the pilot carries the tag, and the extruder always
   builds a flat roof.
9. **Junctions cover coincident endpoints only.** A road ending
   mid-segment of another road (a T-junction with no shared node) gets
   no disc; the crossing ribbons cover it visually, but the guarantee
   is the coincident-endpoint rule only.
10. **Asset is 209,657 bytes, ~5% over the < 200 KB target.** The
    payload is 192,783 bytes; the rest is the TS provenance header and
    formatting. No data was dropped to hit the number.
11. **`canRender` still denies everything.** The registry's render
    gate returns `scene-integration-not-implemented` for all sources
    (Phase 13). The GIS layer is integrated in the scene, but the
    registry gate was not changed in this phase — it is a separate
    governance decision.
12. **Standalone 127.0.0.1 redirect loop still FAIL** (upstream Next.js
    #94745, standing from Phases 15–16). Use `localhost` / `0.0.0.0`.
    This affects browser QA setup, not the GIS code.

## Fixed during this phase

- **Decimetre-collapse duplicates:** the first ingest produced road
  centrelines with consecutive duplicate points after 0.1 m rounding
  (distinct metre vertices collapsing to one cell). Fixed by
  quantizing-then-deduping in the ingest script; the decoder test
  now passes on the regenerated asset.
- **Nested-ternary lint errors (3):** fixed in `decode.ts` and
  `gis-diagnostics.ts` (helper + if/else), not suppressed.
- **Stale test expectations (4 files):** checks chip 35/35 → 43/43,
  registry `canIngest`/permittedUses, overpass denial source,
  no-evidence escalation source — all moved to the new approved state,
  none weakened.
