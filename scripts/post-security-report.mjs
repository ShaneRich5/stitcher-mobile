#!/usr/bin/env node
/**
 * Post the weekly report as a comment on the one "Weekly security report" issue (label
 * `security-report`), creating the label and issue the first time, keeping the issue open and
 * its title showing the latest status. Needs `gh` and GH_TOKEN (the workflow's GITHUB_TOKEN with
 * `issues: write`).
 *
 *   node scripts/post-security-report.mjs report.md "<title>"
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [file, title] = process.argv.slice(2);
const repo = process.env.GITHUB_REPOSITORY;
if (!file || !title || !repo) {
  console.error('Usage: GITHUB_REPOSITORY=owner/repo post-security-report.mjs <report.md> "<title>"');
  process.exit(2);
}
const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8' });
const LABEL = 'security-report';

try {
  gh(`repos/${repo}/labels`, '-f', `name=${LABEL}`, '-f', 'color=b60205', '-f', 'description=Weekly security scan results');
} catch {
  // Already exists.
}

const existing = JSON.parse(gh(`repos/${repo}/issues?labels=${LABEL}&state=all&per_page=1&sort=created&direction=asc`));
let number = existing[0]?.number;
if (!number) {
  const body = [
    'Every Monday the **weekly security scan** (`.github/workflows/security-weekly.yml`) comments here with what it found.',
    '',
    '- 🔴 **action needed**: fix soon. The run also fails, so GitHub emails you.',
    '- 🟡 **watch**: worth a look when you next work on the app.',
    '- 🟢 **clean**: nothing found.',
    '',
    'How to read each check: `docs/security.md`. Keep this issue open; it is the history of every scan.',
  ].join('\n');
  number = JSON.parse(gh(`repos/${repo}/issues`, '-f', `title=${title}`, '-f', `body=${body}`, '-f', `labels[]=${LABEL}`)).number;
}

gh(`repos/${repo}/issues/${number}/comments`, '-F', `body=@${file}`);
gh('-X', 'PATCH', `repos/${repo}/issues/${number}`, '-f', `title=${title}`, '-f', 'state=open');
console.log(`Posted to ${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repo}/issues/${number}`);
