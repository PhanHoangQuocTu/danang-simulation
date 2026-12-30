# GitHub Copilot Instructions

Follow `AGENTS.md` as the single source of truth for all engineering, architecture, reality-research, reuse, centralization, style, verification, and playtest standards in this repository.

Consult `docs/architecture/AI_ENGINEERING_PLAYBOOK.md` for:
- The mandatory **Reality-First Research Brief** before implementing any Da Nang landmark, street, bridge, or visual detail.
- The **Reuse-First Decision Tree** (existing repo modules/assets → `shadcn/ui` → proven mainstream packages → custom last).
- **3D Asset Centralization & Real-Time Performance Budgets** (`ResourceScope`, `InstancedMesh`, Draco/KTX2/WebP, `AssetSwapRegistry`, `three-mesh-bvh`, selective bloom).
- The **Visual & Real Browser Playtest Acceptance Matrix** (`pnpm e2e`, QA viewpoints `?view=<name>` day & `?time=21:00` night, movement/collision/HUD stability, 0 console/WebGL errors).
- The **Independent QA / Tester Role (`qa-verifier`)** protocol (`.github/agents/qa-verifier.agent.md`): after implementation, adversarially verify the diff, test depth, edge cases, and playtest evidence and report an explicit `VERDICT: PASS | FAIL | BLOCKED`.

Key non-negotiable rules:
- Respect the 5-layer architecture enforced by `src/world-core/__tests__/architecture-boundaries.test.ts` (zero deep imports from `src/modules/WorldExplorer` into `src/worlds/danang/*`; zero React/Next/city imports in `src/engine/` or `src/world-core/`).
- Zero hardcoded user-visible strings (update both `src/messages/en/` and `src/messages/vi/`), zero hardcoded hex colors in `src/styles/world-explorer.css`, and zero scattered magic numbers.
- Run `pnpm lint`, `pnpm format:check`, `pnpm type-check`, and `pnpm test` with **zero errors and zero warnings** before finishing.
- Never add `Co-Authored-By` trailers or AI attribution to commits, PRs, or code.
