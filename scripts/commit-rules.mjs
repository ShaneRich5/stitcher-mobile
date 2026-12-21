/**
 * The commit message rules, shared by the git hook, CI and their tests.
 *
 *   type(scope): summary #<issue>        e.g. feat(carousel): implement carousel #5
 *
 * - type: one of TYPES
 * - scope: lowercase letters, digits and dashes
 * - summary: starts lowercase (or with a digit/symbol), no trailing period
 * - ends with the issue number: ` #123`
 * - no AI tool names anywhere in the message or the author/committer (CLAUDE.md the file is fine)
 *
 * Dependabot can't reference an issue, so its commits and PRs ("chore(deps): bump x from 1 to 2")
 * need the type(scope) prefix but not the issue number, and their bodies (upstream release
 * notes) aren't checked for tool names.
 */
export const TYPES = ['feat', 'fix', 'docs', 'test', 'refactor', 'perf', 'build', 'ci', 'chore', 'style', 'revert'];

const TITLE = new RegExp(`^(${TYPES.join('|')})\\(([a-z0-9][a-z0-9-]*)\\): (\\S.*) #(\\d+)$`);
const BOT_TITLE = new RegExp(`^(${TYPES.join('|')})\\(([a-z0-9][a-z0-9-]*)\\): (\\S.*)$`);
const AI_NAMES = /\b(claude|codex|anthropic|openai|chatgpt|gpt-?\d|copilot|gemini)\b/i;
/** Repo file names that contain a tool name but aren't attribution. */
const ALLOWED_MENTIONS = /\bCLAUDE\.md\b|\.claude\//g;

export const EXAMPLE = 'feat(carousel): implement carousel #5';

/** Titles git generates for merges and reverts. Allowed in the local hook only. */
const GIT_GENERATED = /^(Merge (branch|branches|remote-tracking branch|tag|commit) .+|Merge pull request #\d+ from .+|Revert ".+")$/;

/** Bots allowed to open PRs without an issue number. Matches a login or a git identity. */
const BOTS = /^dependabot\[bot\]|<\d+\+dependabot\[bot\]@users\.noreply\.github\.com>$/;

export function isBot(identity) {
  return BOTS.test(String(identity ?? '').trim());
}

/** Problems with a commit or PR title; empty when it's fine. `bot` relaxes the issue number. */
export function titleProblems(title, { bot = false } = {}) {
  const problems = [];
  const match = (bot ? BOT_TITLE : TITLE).exec(title);
  if (!match) {
    problems.push(`title must look like "${EXAMPLE}" (types: ${TYPES.join(', ')})`);
    return problems;
  }
  const summary = match[3];
  if (!bot && /^[A-Z]/.test(summary)) problems.push('summary should start lowercase');
  if (/\.$/.test(summary)) problems.push('summary should not end with a period');
  if (!bot && title.length > 100) problems.push(`title is ${title.length} characters; keep it under 100`);
  return problems;
}

/** Problems with any text that must not credit an AI tool (message body, author, committer). */
export function attributionProblems(label, text) {
  const cleaned = String(text ?? '').replace(ALLOWED_MENTIONS, '');
  const hit = AI_NAMES.exec(cleaned);
  return hit ? [`${label} mentions "${hit[0]}": commits are authored by the repo owner, without AI tool names or co-author trailers`] : [];
}

/** Strip git's comment lines and the scissors section from a commit message file. */
export function cleanMessage(raw) {
  const scissors = raw.indexOf('# ------------------------ >8 ------------------------');
  const body = scissors >= 0 ? raw.slice(0, scissors) : raw;
  return body
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
}

/**
 * Check one commit. `local` allows fixup!/squash! commits (they're squashed before review);
 * CI doesn't.
 */
export function commitProblems({ message, author = '', committer = '' }, { local = false } = {}) {
  const title = message.split('\n')[0] ?? '';
  if (local && /^(fixup|squash|amend)! /.test(title)) return attributionProblems('message', message);
  // Git writes these itself (`git merge`, `git pull`, `git revert`). CI never sees merges
  // (`git log --no-merges`); locally they'd otherwise block every merge and pull.
  if (local && GIT_GENERATED.test(title)) return attributionProblems('message', message);
  if (isBot(author)) return titleProblems(title, { bot: true });
  return [
    ...titleProblems(title),
    ...attributionProblems('message', message),
    ...attributionProblems('author', author),
    ...attributionProblems('committer', committer),
  ];
}
