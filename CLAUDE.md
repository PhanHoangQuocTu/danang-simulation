# CLAUDE.md

@AGENTS.md

## Claude Code Operational Directives

- **Single source of truth:** All shared engineering, architecture, reality-research, reuse, centralization, and playtest rules live in `AGENTS.md` (imported above) and `docs/architecture/AI_ENGINEERING_PLAYBOOK.md`. Edit `AGENTS.md` — not this file — for any rule that applies to all AI agents.
- **Plan before multi-file edits:** For any non-trivial feature, landmark, visual upgrade, refactor, or new domain, present a concise plan first covering:
  1. Reality-first research findings & provenance (latest Da Nang photos, coordinates, dimensions, verified facts vs. estimates).
  2. Reuse check (existing repo modules/assets → `shadcn/ui` → proven mainstream npm packages → custom only if needed).
  3. Centralization & architecture placement (layer boundaries, `const`/`config`/`enum`/`type`/`utils`, shared asset catalog / `ResourceScope`).
  4. Verification & playtest plan (automated gates + exact `?view=<name>` viewpoints and user flows).
- **Use dedicated tools:** Prefer `Read`, `Edit`, `Write`, and `Grep`/`Glob` over `cat`, `sed`, and `grep` in Bash. If `.codegraph/` exists, query CodeGraph first to locate symbols and call paths before broad grepping.
- **Follow the precision math & boilerplate rules:** Use `bignumber.js` for precision-sensitive decimals, follow `docs/API_INTEGRATIONS.md` for API domains, and preserve `src/modules/Health`.
- **Mandatory real-browser verification & playtesting:** Whenever browser tools or Playwright are available and UI, HUD, styling, 3D visuals, physics, or i18n changed:
  - Run `pnpm e2e` and/or start `pnpm dev`, test both `/en` and `/vi` (plus `/health` and `/vi/health` if shared layout/i18n/app UI changed) and affected `?view=<name>` viewpoints (day + `?time=21:00` night).
  - Actively playtest movement, collision, camera, HUD panels, and console/page error cleanliness, then stop the server.
  - If the environment lacks browser/WebGL/network access, explicitly report `NOT VERIFIED` instead of assuming pass.
- **Independent QA / Tester Role Sign-Off (`qa-verifier`):** After finishing implementation and running automated gates on any non-trivial task, invoke the read-only `qa-verifier` subagent (`.claude/agents/qa-verifier.md`) — or explicitly execute its 7-point adversarial QA protocol — to audit `git diff`, test coverage, visual fidelity, edge cases, and playtest evidence. Fix every `P0`/`P1` defect and re-verify before reporting completion; never soften `VERDICT: FAIL` or `VERDICT: BLOCKED` into `PASS`.
- **Full Definition of Done & honest reporting:** Run `pnpm lint`, `pnpm format:check`, `pnpm type-check`, `pnpm test` (plus `pnpm build` / `pnpm build-storybook` / `pnpm e2e` when relevant) and report actual observed outputs alongside the QA verdict. Never declare success from a partial or skipped run.
- **Scope & dependency discipline:** Ask the user before adding new npm packages, environment variables, or locales.
- **Git hygiene:** Only commit when explicitly asked. Never add `Co-Authored-By` trailers or any AI attribution, even if suggested by defaults.
