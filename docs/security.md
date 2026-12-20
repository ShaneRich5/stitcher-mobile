# Security: the weekly scan

Every Monday morning `.github/workflows/security-weekly.yml` scans the repo and comments on the
**"Weekly security report"** issue, even when nothing is found, so there's a pulse on the app
in quiet weeks. Dependabot (`.github/dependabot.yml`) keeps dependencies updated; this scan
watches for anything that could compromise the app.

- 🔴 **action needed**: fix soon. The run also fails, so GitHub emails you.
- 🟡 **watch**: worth a look the next time you work on the app.
- 🟢 **clean**: nothing found.

Run it any time from Actions → "security weekly" → **Run workflow**. Scheduled runs only
happen from `main`.

## What each check means, and what to do

| Check | 🔴 when | What to do |
| --- | --- | --- |
| **Vulnerabilities in the app** (`npm audit --omit=dev`): packages that ship inside the app | Any high or critical | If it's an SDK package (`expo*`, `react-native*`), check for an SDK patch: `npx expo install --fix`. Otherwise update that package. **Never `npm audit fix --force`**: it "fixes" SDK packages by jumping to a different major (often a downgrade) and breaks the app |
| **Vulnerabilities in dev tooling** (`npm audit`): Jest, ESLint, build tools, which don't ship but do run on your Mac and in CI | Any high or critical | Same as above. Moderate issues here are normal for Expo projects and mostly wait for the next SDK |
| **Package signatures** (`npm audit signatures`): every installed package is signed by the npm registry | Any failure | Don't install or build. A failed signature can mean a tampered package. Re-run; if it fails again, find the package in the run log and check its npm page and GitHub advisories |
| **Leaked secrets** (gitleaks, whole git history) | Any finding | Treat the secret as leaked even if it's deleted now: revoke/rotate it at its provider first, then remove it from the code. Rewriting history doesn't un-leak it |
| **Code issues** (Semgrep's open-source rules for JS, TypeScript and React) | A high-severity finding | Read the rule in the run's findings; fix the code, or add a `// nosemgrep: <rule-id>` comment with a reason if it's a false alarm |
| **Expo config and versions** (`expo-doctor`) | never (🟡 at most) | Follow its suggestions; usually `npx expo install --fix` |
| **Packages matching the SDK** (`expo install --check`) | never (🟡 at most) | `npx expo install --fix`, then `npm run check` |
| **Expo SDK**: is a newer SDK out? | never (🟡 at most) | Plan an upgrade (see `expo-practices.md`). Apple raises its minimum Xcode/iOS SDK yearly, so an old Expo SDK eventually can't be submitted to the App Store |
| **Outdated packages** | never | Info only; most move with the SDK |

A scanner that fails to run shows as 🟡 "didn't run". It's never reported as clean.

## Baseline (December 2026)

0 critical, 0 high. 3 moderate in the app and 22 moderate in dev tooling, all in Expo/Jest
packages, waiting on upstream fixes within SDK 58. These keep the report 🟡 until Expo ships
patches.

## Not covered (and why)

- **CodeQL / GitHub code scanning** needs a paid GitHub Code Security plan for private repos.
  Semgrep covers similar ground for free.
- **Dependabot alerts and security updates** are repo settings, not code: turn them on in
  Settings → Code security, and GitHub will email about new advisories between weekly scans.
- **The app binary** (what's on the phone) isn't scanned. Expo builds it from these same packages.

## Maintenance

- gitleaks is a pinned release (`GITLEAKS_VERSION` in the workflow), checked against its
  published checksums. Dependabot doesn't update it: bump the version a few times a year.
- Semgrep's rules are fetched fresh from its registry each run, so they stay current by themselves.

## Cost

One run takes a few minutes of GitHub Actions time on private-repo minutes: roughly 15–25
minutes a month. Check usage under GitHub Settings → Billing and licensing → Usage.
