This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint (npm run check runs typecheck + lint + tests)
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Stitcher conventions

Read `docs/HANDOFF.md` first: it says what's done, what's next and what's unverified.

- **Parity with the web app.** The website is `ShaneRich5/stitcher`. Its DOM-free logic in
  `src/lib/` is the reference. When a feature exists there, port its pure logic (and its tests)
  into `src/core/` rather than re-deriving it, and note the source file at the top.
- **`src/core/` is pure TypeScript.** No React, React Native or Expo imports (ESLint enforces
  it). Geometry, timelines, file naming and lifecycle rules live here, with a `*.test.ts` beside
  each file.
- **Native code goes in `src/media/`** behind small interfaces that follow `src/core/files.ts`.
- **Media fixtures** are synthetic only (`scripts/generate-fixtures.py` + `fixtures/media/manifest.json`).
  Never commit personal photos, credentials or `.env` files.
- **Native changes need a rebuild.** If a change adds a native package or edits native config in
  `app.json`, say "Needs new dev build" in the PR description (see `docs/expo-practices.md`).
- **Done means:** `npm run check` passes; new logic has tests; `docs/HANDOFF.md` is updated
  (status, gaps, next milestone). Device behavior is only "verified" with a filled-in results
  log from `docs/testing/iphone-smoke-checklist.md`; never claim it from CI or the simulator.
- The owner is learning React Native: explain RN/Expo-specific choices in PR descriptions and
  code comments where a web React developer would be surprised.
- **Commit messages and PR titles:** `type(scope): summary #<issue>`, e.g.
  `feat(carousel): implement carousel #5`. Types: `feat`, `fix`, `docs`, `test`, `refactor`,
  `perf`, `build`, `ci`, `chore`, `style`, `revert`. Lowercase summary, no trailing period.
- **No AI attribution.** Commits are authored and committed as the repo owner
  (Shane Richards <shane.richards121@gmail.com>): no AI tool names in messages, authors or
  co-author trailers. Before committing in a fresh clone, set `git config user.name` and
  `user.email` to the owner's.
- Dependabot PRs (`chore(deps): …`) are the only commits allowed without `#<issue>`. Never
  merge one that bumps `react`, `react-native` or an SDK package's minor/major: close it and use
  `npx expo install --fix` (see `docs/expo-practices.md#dependabot`).
- Both rules are enforced by `.githooks/commit-msg` (installed by `npm install`) and by CI on
  every PR (`scripts/check-commits.mjs`). Check a branch before pushing with `npm run check:commits`.
- **Security:** a weekly scan reports on the "Weekly security report" issue (`docs/security.md`).
  Never answer a finding with `npm audit fix --force`; SDK packages move with `npx expo install --fix`.
- **Pull requests:** one ticket per branch and PR. Open the PR as a **draft** while work is in
  progress. When the ticket's "Done when" is met, CI is green and `docs/HANDOFF.md` is updated,
  mark it **ready for review**. If something in the ticket can't be done yet (for example it
  needs a physical iPhone), say so in the PR description, and leave the PR as a draft unless the
  ticket's "Done when" is still met without it.
