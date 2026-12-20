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
 */
export const TYPES = ['feat', 'fix', 'docs', 'test', 'refactor', 'perf', 'build', 'ci', 'chore', 'style', 'revert'];

const TITLE = new RegExp(`^(${TYPES.join('|')})\\(([a-z0-9][a-z0-9-]*)\\): (\\S.*) #(\\d+)$`);
const AI_NAMES = /\b(claude|codex|anthropic|openai|chatgpt|gpt-?\d|copilot|gemini)\b/i;
/** Repo file names that contain a tool name but aren't attribution. */
const ALLOWED_MENTIONS = /\bCLAUDE\.md\b|\.claude\//g;

export const EXAMPLE = 'feat(carousel): implement carousel #5';

/** Problems with a commit or PR title; empty when it's fine. */
export function titleProblems(title) {
  const problems = [];
  const match = TITLE.exec(title);
  if (!match) {
    problems.push(`title must look like "${EXAMPLE}" (types: ${TYPES.join(', ')})`);
    return problems;
  }
  const summary = match[3];
  if (/^[A-Z]/.test(summary)) problems.push('summary should start lowercase');
  if (/\.$/.test(summary)) problems.push('summary should not end with a period');
  if (title.length > 100) problems.push(`title is ${title.length} characters; keep it under 100`);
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
  return [
    ...titleProblems(title),
    ...attributionProblems('message', message),
    ...attributionProblems('author', author),
    ...attributionProblems('committer', committer),
  ];
}
