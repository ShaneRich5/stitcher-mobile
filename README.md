# Stitcher Mobile

The iPhone (and later Android) version of [Stitcher](https://github.com/ShaneRich5/stitcher):
seamless carousels, Photo in Photo zoom videos, GIFs and collages, edited entirely on-device.
Built with Expo SDK 58 and React Native. The goal is feature parity with the website.

**Status:** harness and core logic in place; no feature screens yet. See [docs/HANDOFF.md](docs/HANDOFF.md).

## Quick start

```bash
nvm use            # Node 22
npm ci             # install exactly what package-lock.json lists
npm run check      # typecheck + lint + tests (what CI runs)
npx expo start     # dev server; open it in a development build on your phone
```

Running on a phone needs a development build once (and again after native changes). See
[docs/expo-practices.md](docs/expo-practices.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run check` | Everything CI runs. Run before every PR |
| `npm run typecheck` | TypeScript, no output files |
| `npm run lint` | ESLint via `expo lint` |
| `npm test` / `npm run test:watch` | Jest: unit tests and media fixtures |
| `npx expo start` | Dev server (press `i` for the iOS simulator, `j` for the debugger) |
| `npx expo install <pkg>` | Add a package at the SDK-compatible version. Never `npm install <pkg>` |
| `npm run check:commits` | Check this branch's commit messages before pushing |
| `npm run doctor` | `expo-doctor`: config and version checks (needs internet) |
| `npm run fixtures:generate` | Rebuild `fixtures/media` (needs `pip install pillow pillow-heif`) |
| `node scripts/check-video.mjs <file.mp4> …` | Verify an exported video (needs ffmpeg) |

## Commits and pull requests

Commit messages and PR titles follow `type(scope): summary #<issue>`:

```
feat(carousel): implement carousel #5
fix(pip): keep windows inside the frame on resize #12
docs(testing): add low-storage steps to the smoke checklist #3
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `style`,
`revert`. Start the summary lowercase, no trailing period. Commits are authored by the repo
owner and never name AI tools (no co-author trailers). A git hook (installed by `npm install`)
and CI both enforce this; the rules live in `scripts/commit-rules.mjs`.

## Layout

```
src/app/          Screens (Expo Router: every file is a route)
src/components/   UI components
src/core/         Pure TypeScript: geometry, timelines, file rules. No React Native. Fully unit-tested.
src/media/        (planned) Native adapters: Photos, files, encoders
fixtures/media/   Synthetic test images + manifest
scripts/          Fixture generator, video checker, commit message rules
docs/             How we work: start with HANDOFF.md
```

## Docs

- [Handoff](docs/HANDOFF.md): current status, gaps and the next milestone
- [Expo practices](docs/expo-practices.md): versions, dev builds, when to rebuild, EAS, App Store
- [React Native for web devs](docs/react-native-for-web-devs.md): what's different from the web app
- [File handling](docs/file-handling.md): photo library vs app files vs exports
- [Security](docs/security.md): the weekly scan and how to read its report
- [Testing](docs/testing/README.md) and the [iPhone smoke checklist](docs/testing/iphone-smoke-checklist.md)
