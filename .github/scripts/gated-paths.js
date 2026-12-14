#!/usr/bin/env node
/**
 * Print the files changed between BASE and HEAD that need Koen's review. Prints nothing if none.
 *   node gated-paths.js [base-ref=origin/main] [head-ref=HEAD]
 *
 * A file needs review if it matches a pattern in .github/CODEOWNERS, or if it is a newly
 * added file under app/api/ (new API routes need review, per CLAUDE.md).
 *
 * SECURITY: CODEOWNERS is read from BASE (git show), never from the working tree, so a PR
 * can't un-gate itself by editing CODEOWNERS. Callers must likewise run the BASE copy of
 * this script (`git show origin/main:.github/scripts/gated-paths.js > /tmp/g.js`).
 *
 * Supports the subset of CODEOWNERS syntax we use: /exact/path, /dir/ prefixes, * globs.
 */
const { execFileSync } = require('child_process');

const base = process.argv[2] || 'origin/main';
const head = process.argv[3] || 'HEAD';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);

const changed = lines(git('diff', '--name-only', `${base}...${head}`));
const added = lines(git('diff', '--name-only', '--diff-filter=A', `${base}...${head}`));

let codeowners = '';
try {
  codeowners = git('show', `${base}:.github/CODEOWNERS`);
} catch {
  // No CODEOWNERS on base: treat everything as gated rather than nothing.
  if (changed.length) console.log(changed.join('\n'));
  process.exit(0);
}

const patterns = codeowners
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(/\s+/)[0]);

const escape = (s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
const toRegex = (p) => {
  const anchored = p.startsWith('/');
  let body = escape(anchored ? p.slice(1) : p).replace(/\*/g, '[^/]*');
  body = p.endsWith('/') ? `${body}.*` : `${body}(/.*)?`;
  return new RegExp(`${anchored ? '^' : '(^|/)'}${body}$`);
};
const regexes = patterns.map(toRegex);

const gated = new Set([
  ...changed.filter((f) => regexes.some((r) => r.test(f))),
  ...added.filter((f) => f.startsWith('app/api/')),
]);
if (gated.size) console.log([...gated].join('\n'));
