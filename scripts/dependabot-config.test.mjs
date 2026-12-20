// Keeps .github/dependabot.yml in step with the installed Expo SDK. Run with `npm run test:scripts`.
//
// Expo pins some packages to an exact version (no `~` range) in expo/bundledNativeModules.json.
// Any bump of those, even a patch, fails expo-doctor, so Dependabot must ignore them entirely.
// When the SDK is upgraded, this test lists any newly pinned package that needs adding.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const bundled = require('expo/bundledNativeModules.json');
const yaml = readFileSync(new URL('.github/dependabot.yml', root), 'utf8');

/** Ignore entries in the npm section: name → whether every update is ignored (no update-types). */
export function ignoredDependencies(text) {
  const npm = text.split(/\n\s*- package-ecosystem:/).find((block) => /^\s*npm\b/.test(block) || /package-ecosystem:\s*npm/.test(block)) ?? '';
  const lines = npm.split('\n').map((l) => l.replace(/#.*$/, '').trimEnd()).filter((l) => l.trim());
  const result = new Map();
  lines.forEach((line, i) => {
    const m = /^\s*- dependency-name:\s*["']?([^"'\s]+)["']?\s*$/.exec(line);
    if (!m) return;
    const next = lines[i + 1] ?? '';
    result.set(m[1], !/^\s+update-types:/.test(next));
  });
  return result;
}

const exactlyPinned = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
  (name) => bundled[name] && !/^[~^]/.test(bundled[name]),
);

test('finds the exactly pinned SDK packages we depend on', () => {
  assert.ok(exactlyPinned.includes('react-native'), 'react-native should be exactly pinned by the SDK');
});

test('Dependabot ignores every update to packages the SDK pins exactly', () => {
  const ignored = ignoredDependencies(yaml);
  const missing = exactlyPinned.filter((name) => ignored.get(name) !== true);
  assert.deepEqual(missing, [], `Add these to the fully ignored list in .github/dependabot.yml: ${missing.join(', ')}`);
});

test('the parser tells full ignores from partial ones', () => {
  const sample = `
  - package-ecosystem: npm
    ignore:
      - dependency-name: react
      - dependency-name: expo
        update-types: ["version-update:semver-major"]
  - package-ecosystem: github-actions
    ignore:
      - dependency-name: actions/checkout
`;
  assert.deepEqual([...ignoredDependencies(sample)], [['react', true], ['expo', false]]);
});
