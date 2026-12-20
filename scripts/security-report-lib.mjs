/**
 * Turns the weekly security scan's raw outputs into one status and a Markdown report.
 * Used by scripts/security-report.mjs (in .github/workflows/security-weekly.yml) and tested
 * by security-report-lib.test.mjs. Pure functions: no files, no network.
 *
 * Status:
 *   action  Something to fix now: the run fails and GitHub emails the owner.
 *   watch   Worth knowing, not urgent: listed in the report, the run stays green.
 *   clean   Nothing found.
 */

const RANK = { clean: 0, watch: 1, action: 2 };
const worst = (...levels) => levels.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'clean');

/** `npm audit --json` → counts and the most severe packages. `null` when the audit didn't run. */
export function summarizeAudit(json) {
  if (!json || json.error || !json.metadata?.vulnerabilities) return null;
  const counts = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, ...json.metadata.vulnerabilities };
  const order = ['critical', 'high', 'moderate', 'low', 'info'];
  const packages = Object.values(json.vulnerabilities ?? {})
    .map((v) => ({
      name: v.name,
      severity: v.severity,
      direct: Boolean(v.isDirect),
      // npm's "fix" for SDK packages is often a different major (even a downgrade, e.g. expo 52
      // on SDK 58). Say so, so nobody runs `npm audit fix --force` on it.
      fix:
        v.fixAvailable === true
          ? 'npm audit fix'
          : v.fixAvailable && typeof v.fixAvailable === 'object'
            ? v.fixAvailable.isSemVerMajor
              ? `npm suggests ${v.fixAvailable.name}@${v.fixAvailable.version}, a major change: don't, see below`
              : `update ${v.fixAvailable.name} to ${v.fixAvailable.version}`
            : 'no fix yet',
    }))
    .sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || a.name.localeCompare(b.name));
  return { counts, packages };
}

function auditLevel(summary) {
  if (!summary) return 'watch';
  if (summary.counts.critical + summary.counts.high > 0) return 'action';
  if (summary.counts.moderate + summary.counts.low > 0) return 'watch';
  return 'clean';
}

/** Semgrep JSON → findings by level. Handles both ERROR/WARNING/INFO and HIGH/MEDIUM/LOW. */
export function summarizeSemgrep(json) {
  if (!json || !Array.isArray(json.results)) return null;
  const level = (s) => {
    const v = String(s ?? '').toUpperCase();
    if (v === 'ERROR' || v === 'HIGH' || v === 'CRITICAL') return 'high';
    if (v === 'WARNING' || v === 'MEDIUM') return 'medium';
    return 'low';
  };
  const findings = json.results.map((r) => ({
    level: level(r.extra?.severity),
    rule: r.check_id,
    where: `${r.path}:${r.start?.line ?? '?'}`,
  }));
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.level]++;
  return { counts, findings, errors: Array.isArray(json.errors) ? json.errors.length : 0 };
}

/** `npm outdated --json` → packages with a newer version. */
export function summarizeOutdated(json) {
  if (!json || typeof json !== 'object') return null;
  return Object.entries(json).map(([name, v]) => ({ name, current: v.current, latest: v.latest }));
}

const major = (version) => Number(String(version ?? '').split('.')[0]);

/**
 * Everything the workflow collected → { status, title, markdown }.
 * `ok` fields are booleans from step exit codes; `null`/`undefined` means the step didn't run.
 */
export function buildReport(input) {
  const { date, runUrl, owner } = input;
  const prod = summarizeAudit(input.prodAudit);
  const all = summarizeAudit(input.allAudit);
  const semgrep = summarizeSemgrep(input.semgrep);
  const outdated = summarizeOutdated(input.outdated);
  const rows = [];
  const add = (check, level, result) => rows.push({ check, level, result });
  const fmt = (c) => `${c.critical} critical, ${c.high} high, ${c.moderate} moderate, ${c.low} low`;

  add('Vulnerabilities in the app (`npm audit --omit=dev`)', auditLevel(prod), prod ? fmt(prod.counts) : "didn't run");
  // Dev tooling doesn't ship to phones, but runs on your machine and in CI, so high still matters.
  add('Vulnerabilities in dev tooling (`npm audit`)', auditLevel(all), all ? fmt(all.counts) : "didn't run");

  const sig = input.signatures?.ok;
  add('Package signatures (`npm audit signatures`)', sig === true ? 'clean' : sig === false ? 'action' : 'watch', sig === true ? 'all verified' : sig === false ? 'verification failed' : "didn't run");

  const leaks = input.gitleaks;
  const leakCount = Array.isArray(input.gitleaksFindings) ? input.gitleaksFindings.length : null;
  add(
    'Leaked secrets (gitleaks, full history)',
    leaks === 'success' ? 'clean' : leaks === 'failure' ? 'action' : 'watch',
    leaks === 'success' ? 'none found' : leaks === 'failure' ? `${leakCount ?? 'some'} found: see the run (values are redacted)` : "didn't run",
  );

  add(
    'Code issues (Semgrep)',
    !semgrep ? 'watch' : semgrep.counts.high ? 'action' : semgrep.counts.medium + semgrep.counts.low ? 'watch' : 'clean',
    semgrep ? `${semgrep.counts.high} high, ${semgrep.counts.medium} medium, ${semgrep.counts.low} low` : "didn't run",
  );

  const doctor = input.expoDoctor?.ok;
  add('Expo config and versions (`expo-doctor`)', doctor === true ? 'clean' : 'watch', doctor === true ? 'all checks passed' : doctor === false ? 'issues found: see the run' : "didn't run");

  const drift = input.expoCheck?.ok;
  add('Packages matching the SDK (`expo install --check`)', drift === true ? 'clean' : 'watch', drift === true ? 'all match' : drift === false ? 'some packages drifted: run `npx expo install --fix`' : "didn't run");

  const { installed, latest } = input.sdk ?? {};
  const behind = major(latest) - major(installed);
  add(
    'Expo SDK',
    !installed || !latest ? 'watch' : behind > 0 ? 'watch' : 'clean',
    !installed || !latest ? "didn't run" : behind > 0 ? `on SDK ${major(installed)}, SDK ${major(latest)} is out (${behind} behind)` : `on the latest SDK (${major(installed)})`,
  );

  add('Outdated packages (info only)', outdated ? 'clean' : 'watch', outdated ? `${outdated.length} with newer versions (most move with the SDK)` : "didn't run");

  const status = worst(...rows.map((r) => r.level));
  const label = { action: 'action needed', watch: 'watch', clean: 'clean' }[status];
  const icon = { action: '🔴', watch: '🟡', clean: '🟢' };
  const lines = [
    `## Weekly security report: ${label} (${date})`,
    '',
    status === 'action' && owner ? `@${owner} something needs fixing. See the 🔴 rows.` : status === 'watch' ? 'Nothing urgent. The 🟡 rows are worth a look when you next work on the app.' : 'Nothing found this week.',
    '',
    '| | Check | Result |',
    '| --- | --- | --- |',
    ...rows.map((r) => `| ${icon[r.level]} | ${r.check} | ${r.result} |`),
  ];

  const vulnerable = (prod?.packages ?? []).concat((all?.packages ?? []).filter((p) => !prod?.packages.some((q) => q.name === p.name)));
  if (vulnerable.length) {
    lines.push('', '<details><summary>Vulnerable packages</summary>', '', '| Package | Severity | Direct dependency | Fix |', '| --- | --- | --- | --- |');
    for (const p of vulnerable.slice(0, 30)) lines.push(`| \`${p.name}\` | ${p.severity} | ${p.direct ? 'yes' : 'no'} | ${p.fix} |`);
    lines.push('', 'Most of these come from Expo/React Native tooling. Fix SDK packages with `npx expo install --fix` or an SDK upgrade, not `npm audit fix --force`.', '</details>');
  }
  if (semgrep?.findings.length) {
    lines.push('', '<details><summary>Code findings</summary>', '');
    for (const f of semgrep.findings.slice(0, 30)) lines.push(`- **${f.level}** \`${f.rule}\` at \`${f.where}\``);
    lines.push('</details>');
  }
  if (runUrl) lines.push('', `[Full run](${runUrl}) · What each check means: \`docs/security.md\``);

  return { status, title: `Weekly security report: ${label} (${date})`, markdown: lines.join('\n') + '\n' };
}
