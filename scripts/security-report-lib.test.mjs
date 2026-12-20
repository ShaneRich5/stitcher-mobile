// Tests for the weekly security report. Run with `npm run test:scripts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildReport, summarizeAudit, summarizeSemgrep } from './security-report-lib.mjs';

const audit = (counts, vulnerabilities = {}) => ({
  auditReportVersion: 2,
  vulnerabilities,
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, ...counts } },
});

/** Everything ran and found nothing. */
const clean = () => ({
  date: '2026-12-21',
  owner: 'ShaneRich5',
  prodAudit: audit({}),
  allAudit: audit({}),
  signatures: { ok: true },
  gitleaks: 'success',
  semgrep: { results: [], errors: [] },
  expoDoctor: { ok: true },
  expoCheck: { ok: true },
  sdk: { installed: '58.1.4', latest: '58.2.0' },
  outdated: {},
});

test('a clean week is clean, and says so', () => {
  const r = buildReport(clean());
  assert.equal(r.status, 'clean');
  assert.equal(r.title, 'Weekly security report: clean (2026-12-21)');
  assert.match(r.markdown, /Nothing found this week/);
  assert.doesNotMatch(r.markdown, /@ShaneRich5/);
});

test('moderate vulnerabilities are worth watching, not failing (today’s baseline)', () => {
  const r = buildReport({ ...clean(), prodAudit: audit({ moderate: 3 }), allAudit: audit({ moderate: 22 }) });
  assert.equal(r.status, 'watch');
  assert.match(r.markdown, /0 critical, 0 high, 3 moderate, 0 low/);
});

test('high or critical anywhere, a leaked secret, a bad signature or a high code finding needs action', () => {
  const cases = [
    { prodAudit: audit({ high: 1 }) },
    { allAudit: audit({ critical: 1 }) },
    { gitleaks: 'failure', gitleaksFindings: [{ RuleID: 'generic-api-key' }] },
    { signatures: { ok: false } },
    { semgrep: { results: [{ check_id: 'x', path: 'src/a.ts', start: { line: 3 }, extra: { severity: 'ERROR' } }] } },
  ];
  for (const patch of cases) {
    const r = buildReport({ ...clean(), ...patch });
    assert.equal(r.status, 'action', JSON.stringify(patch));
    assert.match(r.markdown, /@ShaneRich5 something needs fixing/);
  }
});

test('a scanner that didn’t run is never reported as clean', () => {
  for (const patch of [{ prodAudit: null }, { prodAudit: { error: { code: 'ENOAUDIT' } } }, { gitleaks: null }, { semgrep: null }, { sdk: {} }, { outdated: null }]) {
    const r = buildReport({ ...clean(), ...patch });
    assert.equal(r.status, 'watch', JSON.stringify(patch));
    assert.match(r.markdown, /didn't run/);
  }
});

test('flags a newer Expo SDK and drifted packages as watch', () => {
  const r = buildReport({ ...clean(), sdk: { installed: '58.1.4', latest: '60.0.1' }, expoCheck: { ok: false } });
  assert.equal(r.status, 'watch');
  assert.match(r.markdown, /on SDK 58, SDK 60 is out \(2 behind\)/);
  assert.match(r.markdown, /npx expo install --fix/);
});

test('lists vulnerable packages, worst first, with how to fix them', () => {
  const s = summarizeAudit(
    audit({ moderate: 1, high: 1 }, {
      'a-mod': { name: 'a-mod', severity: 'moderate', isDirect: false, fixAvailable: true },
      'z-high': { name: 'z-high', severity: 'high', isDirect: true, fixAvailable: { name: 'expo', version: '59.0.0', isSemVerMajor: true } },
    }),
  );
  assert.deepEqual(s.packages.map((p) => p.name), ['z-high', 'a-mod']);
  assert.equal(s.packages[0].fix, "npm suggests expo@59.0.0, a major change: don't, see below");
  const r = buildReport({ ...clean(), prodAudit: audit({ high: 1 }, { 'z-high': { name: 'z-high', severity: 'high', isDirect: true, fixAvailable: false } }) });
  assert.match(r.markdown, /\| `z-high` \| high \| yes \| no fix yet \|/);
});

test('reads both Semgrep severity styles', () => {
  const s = summarizeSemgrep({
    results: [
      { check_id: 'a', path: 'p', start: { line: 1 }, extra: { severity: 'WARNING' } },
      { check_id: 'b', path: 'p', start: { line: 2 }, extra: { severity: 'HIGH' } },
      { check_id: 'c', path: 'p', start: { line: 3 }, extra: { severity: 'INFO' } },
    ],
  });
  assert.deepEqual(s.counts, { high: 1, medium: 1, low: 1 });
});

test('counts leaked secrets without showing them', () => {
  const r = buildReport({ ...clean(), gitleaks: 'failure', gitleaksFindings: [{ RuleID: 'a', Secret: 'REDACTED' }, { RuleID: 'b', Secret: 'REDACTED' }] });
  assert.match(r.markdown, /2 found: see the run \(values are redacted\)/);
});
