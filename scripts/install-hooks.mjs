#!/usr/bin/env node
/**
 * Runs on `npm install` / `npm ci` (the "prepare" script): points git at .githooks/ so the
 * commit-msg hook checks every commit. Does nothing outside a git checkout (EAS builds, CI
 * caches), so it can never break an install.
 */
import { execFileSync } from 'node:child_process';

try {
  execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' });
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // Not a git checkout: nothing to install.
}
