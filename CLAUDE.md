# CLAUDE.md — working on SAARAH ZOO

## Commands
- `npm run dev` — dev server (exposes `window.__SZ` test hook automatically)
- `npm run build` — `tsc --noEmit` + Vite production build into `dist/`
- `npm run test:unit` — Vitest simulation tests (`tests/unit`)
- `npm run build && npm run test:e2e` — Playwright gameplay suite against `vite preview` on port 4174; writes `docs/test-report.md` and `docs/screenshots/`. Takes ~4 min under SwiftShader.

## Architecture rules
- `src/sim/*` must stay **engine-free** (no Babylon imports). All gameplay rules, tuning and missions live there and are unit-tested. Time: 1 real second = 1 game minute at time-scale 1.
- Numbers that tune gameplay go in `src/sim/tuning.ts`; data tables in `species.ts`, `layout.ts`, `missions.ts`.
- `src/game.ts` is the only place that connects sim ↔ world ↔ UI. UI (`src/ui/hud.ts`) is presentation only; state comes in as arguments, actions go out through callbacks.
- Missions advance only through `emit(GameEvent)` → pure `applyEvent`. New interactions should emit an event rather than poke mission state.
- Animal lookups (habitat, sources, shelter, cleanliness) use `a.home`, not the species' default zone (the rescue calf lives in `rescue`).
- Physics is a custom 2D collider set (`Colliders` in `src/world/terrain.ts`) and steering inside habitat rectangles — not Havok/Recast (see DEVELOPMENT_STATUS.md).

## Conventions
- The `typescript-patterns-enforcer` hook rejects magic numbers, loops, `switch`, param reassignment, nested ternaries, `.then()` and uncommented regexes. Prefer named constants / Record lookups / `async`-`await`. Data-heavy or geometry files carry a file-level `/* eslint-disable ts-patterns/<rule> -- reason */`; keep the reason honest.
- Every user-facing string that matters goes through `t()` in `src/ui/i18n.ts` with both `en` and `ml`.
- E2E tests must drive gameplay through real input; `window.__SZ` is for reading state, travelling and time control only.

## Assets
- All current art and audio is procedural placeholder. Never describe it as final.
- Any external asset must be added to `ASSET_LICENSES.md` (source URL, licence, author, date verified) and referenced through `public/assets/manifest.json`.
- No paid assets, paid APIs or deployments without the owner's authorisation.
