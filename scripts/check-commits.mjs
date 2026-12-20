#!/usr/bin/env node
/**
 * Enforce the commit message rules in scripts/commit-rules.mjs.
 *
 *   node scripts/check-commits.mjs origin/main..HEAD     # every commit in a range (CI, or before pushing)
 *   node scripts/check-commits.mjs --title "<PR title>" [--author <login>]  # a pull request title (CI)
 *   node scripts/check-commits.mjs --message-file <f>    # one message (the commit-msg git hook)
 *
 * Exit code 1 lists every problem found.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { cleanMessage, commitProblems, EXAMPLE, isBot, titleProblems } from './commit-rules.mjs';

const args = process.argv.slice(2);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const failures = [];

if (args[0] === '--title') {
  const author = args[2] === '--author' ? args[3] : '';
  for (const p of titleProblems(args[1] ?? '', { bot: isBot(author) })) failures.push(`PR title "${args[1]}": ${p}`);
} else if (args[0] === '--message-file') {
  const message = cleanMessage(readFileSync(args[1], 'utf8'));
  let author = '';
  try {
    author = git('var', 'GIT_AUTHOR_IDENT');
  } catch {
    // Not in a repo with an identity: only the message can be checked.
  }
  for (const p of commitProblems({ message, author }, { local: true })) failures.push(p);
} else if (args[0]) {
  const SEP = '\u001e';
  const log = git('log', '--no-merges', `--format=%H%x1f%an <%ae>%x1f%cn <%ce>%x1f%B${SEP}`, args[0]);
  for (const entry of log.split(SEP).map((e) => e.trim()).filter(Boolean)) {
    const [sha, author, committer, message] = entry.split('\u001f');
    for (const p of commitProblems({ message: message.trim(), author, committer })) {
      failures.push(`${sha.slice(0, 7)} "${message.split('\n')[0]}": ${p}`);
    }
  }
} else {
  console.error('Usage: check-commits.mjs <range> | --title "<title>" | --message-file <file>');
  process.exit(2);
}

if (failures.length) {
  console.error(`Commit message check failed:\n  ${failures.join('\n  ')}\n\nExample: ${EXAMPLE}`);
  console.error('To fix a pushed branch: git rebase -i, reword the commits, then git push --force-with-lease.');
  process.exit(1);
}
// Keep a successful hook quiet; say something in CI.
if (args[0] !== '--message-file') console.log('Commit messages OK.');
