#!/usr/bin/env node
/**
 * Build the weekly security report from the files the workflow wrote into a reports folder.
 *
 *   node scripts/security-report.mjs reports/ > report.md
 *
 * Writes `status` and `title` to $GITHUB_OUTPUT when run in GitHub Actions. Missing or broken
 * files count as "didn't run" (never as clean). Exit code is always 0; the workflow decides
 * whether to fail from `status`.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildReport } from './security-report-lib.mjs';

const dir = process.argv[2] ?? 'reports';
const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim() : null);
const json = (name) => {
  try {
    const text = read(name);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};
/** A step's exit code file → true (0), false (non-zero) or null (missing). */
const ok = (name) => {
  const code = read(name);
  return code === null || code === '' ? null : { ok: Number(code) === 0 };
};

const report = buildReport({
  date: new Date().toISOString().slice(0, 10),
  owner: process.env.GITHUB_REPOSITORY_OWNER,
  runUrl: process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : undefined,
  prodAudit: json('npm-audit-prod.json'),
  allAudit: json('npm-audit-all.json'),
  signatures: ok('signatures.exit'),
  // gitleaks runs with --exit-code 2: 0 = clean, 2 = leaks found, anything else = it errored.
  gitleaks: { 0: 'success', 2: 'failure' }[read('gitleaks.exit') ?? ''] ?? null,
  gitleaksFindings: json('gitleaks.json'),
  semgrep: json('semgrep.json'),
  expoDoctor: ok('expo-doctor.exit'),
  expoCheck: ok('expo-check.exit'),
  sdk: json('sdk.json') ?? undefined,
  outdated: json('outdated.json'),
});

process.stdout.write(report.markdown);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `status=${report.status}\ntitle=${report.title}\n`);
}
