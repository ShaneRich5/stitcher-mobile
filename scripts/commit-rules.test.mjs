// Tests for the commit rules. Run with `npm run test:scripts` (Node's built-in test runner).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { attributionProblems, cleanMessage, commitProblems, isBot, titleProblems } from './commit-rules.mjs';

test('accepts the documented format', () => {
  for (const t of [
    'feat(carousel): implement carousel #5',
    'fix(pip): keep windows inside the frame on resize #12',
    'ci(checks): make expo-doctor a blocking check #3',
    'docs(agents): document commit message format #3',
    'chore(deps): upgrade to expo sdk 59 #40',
  ]) {
    assert.deepEqual(titleProblems(t), [], t);
  }
});

test('rejects titles without a type, scope or issue number', () => {
  for (const t of [
    'Add carousel',
    'feat: implement carousel #5',
    'feat(carousel): implement carousel',
    'feat(carousel) implement carousel #5',
    'feature(carousel): implement carousel #5',
    'feat(Carousel): implement carousel #5',
    'feat(carousel): implement carousel (#5)',
  ]) {
    assert.notDeepEqual(titleProblems(t), [], t);
  }
});

test('wants a lowercase summary without a trailing period', () => {
  assert.match(titleProblems('feat(carousel): Implement carousel #5').join(), /lowercase/);
  assert.match(titleProblems('feat(carousel): implement carousel. #5').join(), /period/);
});

test('rejects AI tool names in messages, authors and trailers', () => {
  assert.notDeepEqual(attributionProblems('author', 'Claude <noreply@anthropic.com>'), []);
  assert.notDeepEqual(attributionProblems('message', 'feat(x): y #1\n\nCo-Authored-By: Claude <noreply@anthropic.com>'), []);
  assert.notDeepEqual(attributionProblems('message', 'Generated with Codex'), []);
  assert.notDeepEqual(attributionProblems('message', 'written with ChatGPT'), []);
});

test('allows the CLAUDE.md file name and ordinary words', () => {
  assert.deepEqual(attributionProblems('message', 'docs(agents): point CLAUDE.md at AGENTS.md #3'), []);
  assert.deepEqual(attributionProblems('message', 'fix(pip): codec check for h264 #9'), []);
  assert.deepEqual(attributionProblems('author', 'Shane Richards <shane@example.com>'), []);
});

test('checks a whole commit, allowing fixups only locally', () => {
  const ok = { message: 'feat(carousel): implement carousel #5', author: 'Shane Richards <s@example.com>' };
  assert.deepEqual(commitProblems(ok), []);
  assert.notDeepEqual(commitProblems({ ...ok, author: 'Claude <noreply@anthropic.com>' }), []);
  assert.deepEqual(commitProblems({ message: 'fixup! feat(carousel): implement carousel #5' }, { local: true }), []);
  assert.notDeepEqual(commitProblems({ message: 'fixup! feat(carousel): implement carousel #5' }), []);
});

test('ignores git comment lines in the hook message file', () => {
  const raw = 'feat(carousel): implement carousel #5\n\n# Please enter the commit message\n# On branch x\n';
  assert.equal(cleanMessage(raw), 'feat(carousel): implement carousel #5');
});

test('accepts Dependabot commits and PR titles without an issue number', () => {
  const author = 'dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>';
  assert.equal(isBot(author), true);
  assert.equal(isBot('dependabot[bot]'), true);
  for (const message of [
    'chore(deps): bump expo-image from 58.0.19 to 58.0.20',
    'chore(deps-dev): bump the dev-tools group with 3 updates',
    'ci(deps): bump actions/checkout from 4 to 5',
  ]) {
    assert.deepEqual(commitProblems({ message, author }), [], message);
    assert.deepEqual(titleProblems(message, { bot: true }), [], message);
  }
  // Upstream release notes in the body may name AI tools; that's not attribution.
  assert.deepEqual(commitProblems({ message: 'chore(deps): bump openai from 4.1.0 to 4.2.0\n\nAdds ChatGPT models.', author }), []);
});

test('still wants the type(scope) prefix from Dependabot, and the issue number from people', () => {
  const author = 'dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>';
  assert.notDeepEqual(commitProblems({ message: 'Bump expo-image from 58.0.19 to 58.0.20', author }), []);
  assert.notDeepEqual(commitProblems({ message: 'chore(deps): bump expo-image', author: 'Shane Richards <s@example.com>' }), []);
  assert.equal(isBot('dependabot-impostor <x@example.com>'), false);
});

test('lets git merge, pull and revert messages through the local hook only', () => {
  for (const message of [
    "Merge branch 'main' into feat/issue-7-carousel",
    "Merge remote-tracking branch 'origin/main'",
    'Merge pull request #20 from ShaneRich5/feat/issue-7-carousel',
    "Merge tag 'v1.0.0'",
    'Revert "feat(carousel): add a home screen with a route per tool #7"',
  ]) {
    assert.deepEqual(commitProblems({ message, author: 'Shane Richards <s@example.com>' }, { local: true }), [], message);
    assert.notDeepEqual(commitProblems({ message }), [], `CI should still reject: ${message}`);
  }
  // Still checked for AI attribution.
  assert.notDeepEqual(commitProblems({ message: "Merge branch 'x'\n\nCo-Authored-By: Claude <noreply@anthropic.com>" }, { local: true }), []);
  // Not a free pass for anything starting with "Merge".
  assert.notDeepEqual(commitProblems({ message: 'Merge stuff' }, { local: true }), []);
});
